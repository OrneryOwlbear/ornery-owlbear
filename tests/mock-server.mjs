// A stand-in for Supabase: real Postgres (PGlite) + the Hearthsheet schema,
// auth by email/password, RPC as the signed-in user, and realtime over SSE
// with row-level security checks. Serves the app with a fake supabase-js.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { makeDb, rpc, asUser } from './db.mjs';

const APP = new URL('..', import.meta.url).pathname;
const PORT = Number(process.env.PORT || 9900);
const db = await makeDb();
// test-only: broadcast row changes
await db.exec(`
create or replace function public.mock_notify() returns trigger language plpgsql as $$
declare n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end; o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
begin
  if tg_table_name = 'characters' and n is not null and length(n::text) > 6000 then n := n - 'data'; end if;
  if tg_table_name = 'characters' and o is not null then o := o - 'data'; end if;
  perform pg_notify('hs_changes', jsonb_build_object('table', tg_table_name, 'type', tg_op, 'new', n, 'old', o)::text);
  return coalesce(new, old);
end $$;
`);
for (const t of ['characters', 'campaigns', 'campaign_members', 'encounters', 'campaign_events'])
  await db.exec(`drop trigger if exists mock_${t} on public.${t}; create trigger mock_${t} after insert or update or delete on public.${t} for each row execute function public.mock_notify();`);

const clients = new Map(); // clientKey -> { uid, res, subs: [{ch, id, table, event, filter}] }
const PK = { campaign_members: (r) => ['campaign_id = $1 and user_id = $2', [r.campaign_id, r.user_id]] };
function matches(sub, ev) {
  if (sub.table !== ev.table) return false;
  if (sub.event !== '*' && sub.event !== ev.type) return false;
  if (!sub.filter) return true;
  const row = ev.new || ev.old || {};
  const m = sub.filter.match(/^(\w+)=(eq|in)\.(.*)$/); if (!m) return false;
  const v = row[m[1]]; if (v == null) return false;
  if (m[2] === 'eq') return String(v) === m[3];
  return m[3].replace(/^\(|\)$/g, '').split(',').includes(String(v));
}
async function visible(uid, ev) {
  if (ev.type === 'DELETE') return true;
  const r = ev.new; const [where, params] = PK[ev.table] ? PK[ev.table](r) : ['id = $1', [r.id]];
  try { const res = await asUser(db, uid, `select 1 from public.${ev.table} where ${where}`, params); return res.rows.length > 0; } catch (e) { return false; }
}
db.listen('hs_changes', async (payload) => {
  const ev = JSON.parse(payload);
  for (const [key, c] of clients) {
    for (const s of c.subs) {
      if (!matches(s, ev)) continue;
      if (!(await visible(c.uid, ev))) continue;
      const data = { sub: s.id, payload: { schema: 'public', table: ev.table, eventType: ev.type, new: ev.new || {}, old: ev.old || {}, commit_timestamp: new Date().toISOString() } };
      try { c.res.write(`data: ${JSON.stringify(data)}\n\n`); } catch (e) {}
    }
  }
});

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const body = (req) => new Promise((r) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { try { r(JSON.parse(b || '{}')); } catch { r({}); } }); });
const json = (res, o, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
const uidOf = (req) => ((req.headers.authorization || '').replace(/^Bearer\s+/, '') || null);

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'); const p = url.pathname;
  try {
    if (p === '/mock/auth/signup') {
      const b = await body(req);
      const exists = await db.query('select id from auth.users where email = $1', [b.email.toLowerCase()]);
      if (exists.rows.length) return json(res, { error: { message: 'User already registered' } }, 400);
      const r = await db.query(`insert into auth.users (email, password, raw_user_meta_data) values ($1, $2, $3) returning id, email`, [b.email.toLowerCase(), b.password, JSON.stringify({ display_name: b.name || '' })]);
      return json(res, { user: r.rows[0], session: { access_token: r.rows[0].id, user: r.rows[0] } });
    }
    if (p === '/mock/auth/signin') {
      const b = await body(req);
      const r = await db.query('select id, email from auth.users where email = $1 and password = $2', [String(b.email).toLowerCase(), b.password]);
      if (!r.rows.length) return json(res, { error: { message: 'Invalid login credentials' } }, 400);
      return json(res, { user: r.rows[0], session: { access_token: r.rows[0].id, user: r.rows[0] } });
    }
    if (p.startsWith('/mock/rpc/')) {
      const name = p.slice(10); const args = await body(req);
      try { return json(res, { data: await rpc(db, uidOf(req), name, args) }); }
      catch (e) { return json(res, { error: { message: e.message, code: e.code } }, 400); }
    }
    if (p === '/mock/realtime') {
      const key = url.searchParams.get('key'); const uid = url.searchParams.get('uid');
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' }); res.write(': ok\n\n');
      clients.set(key, { uid, res, subs: (clients.get(key) || {}).subs || [] });
      req.on('close', () => { if (clients.get(key) && clients.get(key).res === res) clients.delete(key); });
      return;
    }
    if (p === '/mock/realtime/subs') {
      const b = await body(req); const c = clients.get(b.key) || { uid: b.uid, res: { write() {} }, subs: [] };
      c.uid = b.uid; c.subs = b.subs; clients.set(b.key, c); return json(res, { ok: true });
    }
    // --- app files (with mock config + fake supabase-js)
    if (p === '/js/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(`window.HS_CONFIG = { supabaseUrl: 'http://localhost:${PORT}', supabaseAnonKey: 'mock', contentUrls: [] };`); }
    if (p === '/js/vendor/supabase.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(await readFile(new URL('./fake-supabase.js', import.meta.url))); }
    let f = normalize(decodeURIComponent(p)).replace(/^(\.\.[/\\])+/, ''); if (f.endsWith('/')) f += 'index.html';
    const data = await readFile(join(APP, f)); res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(data);
  } catch (e) { res.writeHead(404); res.end('Not found'); }
}).listen(PORT, () => console.log('mock supabase + app on http://localhost:' + PORT));
