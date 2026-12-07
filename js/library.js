/* =====================================================================
   Rules Library — the app side.
   Data: manifest + versions (cached on the phone), the library content pack, version-pinned
         character views, character migration, update detection, progression history.
   Screens: Admin/DM library (Library · Import · History · Checks), entry details, import preview,
            player update review, ruleset review, progression history, level-up preview, picker.
   ===================================================================== */
(function () {
  'use strict';
  const H = window.Hearthsheet; const E = window.Engine; const LC = window.LibraryCore;
  const Cl = () => window.Cloud;
  const { S, A, esc } = H;
  const I = H.I;
  const flash = (m) => H.flash(m);
  const LBL = LC.LABEL;
  const AUTO = { full: ['Automated', 'moss'], partial: ['Partly automated', 'gold'], manual: ['Track by hand', 'ember'], info: ['Rules text', ''] };
  const autoPill = (lvl) => (AUTO[lvl] && lvl !== 'info' ? `<span class="pill ${AUTO[lvl][1]}">${AUTO[lvl][0]}</span>` : '');
  const rulesPill = (r, assumed) => `<span class="pill ${r === '2014' ? 'sky' : 'violet'}" title="Ruleset">${r}${assumed ? '?' : ''}</span>`;
  const when = (t) => { if (!t) return ''; const d = new Date(t * 1000); return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) + ' ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); };
  const busy = async (fn) => { try { return await fn(); } catch (e) { flash(e.message || String(e)); return undefined; } };
  const rpc = (n, a) => Cl().rpc(n, a);

  // ------------------------------------------------------------------
  // Phone cache (IndexedDB): manifest + every version ever fetched (versions never change)
  // ------------------------------------------------------------------
  const IDB = (() => {
    let dbp = null;
    const open = () => dbp || (dbp = new Promise((res) => {
      try { if (!window.indexedDB) return res(null); const r = indexedDB.open('owlbear-library', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch (e) { res(null); }
    }));
    const run = async (mode, fn) => { const db = await open(); if (!db) return null; return new Promise((res) => { try { const t = db.transaction('kv', mode); const req = fn(t.objectStore('kv')); t.oncomplete = () => res(req && 'result' in req ? req.result : null); t.onerror = () => res(null); } catch (e) { res(null); } }); };
    return { get: (k) => run('readonly', (s) => s.get(k)), set: (k, v) => run('readwrite', (s) => s.put(v, k)), clear: () => run('readwrite', (s) => s.clear()) };
  })();

  // ------------------------------------------------------------------
  // State
  // ------------------------------------------------------------------
  const L = { ready: false, manifest: null, items: [], byId: {}, byKey: {}, sources: {}, versions: {}, viewCache: new Map(), refreshing: null, missing: new Set() };
  const vkey = (id, v) => id + '@' + v;
  const itemRows = (pick) => L.items.map((it) => { const v = pick ? pick(it) : it.current; const data = L.versions[vkey(it.id, v)]; return data ? { item: it, version: v, data } : null; }).filter(Boolean);

  function apply() {
    const m = L.manifest || { items: [], sources: [], revs: {} };
    L.items = m.items || []; L.byId = {}; L.byKey = {}; L.sources = {};
    for (const it of L.items) { L.byId[it.id] = it; L.byKey[[it.kind, it.rules, it.parent, it.key].join('|')] = it; }
    for (const s of m.sources || []) L.sources[s.id] = s;
    const rows = itemRows();
    const pack = rows.length ? LC.toPack(rows) : null;
    L.viewCache.clear();
    L.ready = true;
    H.setLibPack(pack);
  }

  async function boot() {
    const u = Cl() && Cl().user; if (!u) return;
    const who = await IDB.get('user');
    if (who && who !== u.id) await IDB.clear();
    const [m, v] = await Promise.all([IDB.get('manifest'), IDB.get('versions')]);
    if (m) { L.manifest = m; L.versions = v || {}; apply(); }
    E.setViewResolver(viewFor);
  }

  async function refresh() {
    if (!Cl() || !Cl().user) return;
    if (L.refreshing) return L.refreshing;
    L.refreshing = (async () => {
      try {
        const m = await rpc('content_manifest');
        const same = L.manifest && JSON.stringify(L.manifest) === JSON.stringify(m);
        L.manifest = m;
        await ensureVersions(m.items.map((it) => [it.id, it.current]).concat(pinnedRefs()));
        IDB.set('manifest', m); IDB.set('user', Cl().user.id);
        L.lastRefresh = Date.now(); L.fresh = true;
        if (!same || !L.ready) { apply(); H.render(); }
      } catch (e) { console.warn('library refresh failed', e); }
      finally { L.refreshing = null; }
    })();
    return L.refreshing;
  }
  // versions any loaded character is pinned to (they may be older than current)
  function pinnedRefs() { const out = []; for (const c of S.chars || []) for (const [id, p] of Object.entries(c.content || {})) if (p && p.v) out.push([id, p.v]); return out; }
  async function ensureVersions(refs) {
    const need = []; const seen = new Set();
    for (const [id, v] of refs) { const k = vkey(id, v); if (!L.versions[k] && !seen.has(k)) { seen.add(k); need.push([id, v]); } }
    for (let i = 0; i < need.length; i += 800) {
      const got = await rpc('content_fetch', { p_refs: need.slice(i, i + 800) });
      for (const r of got || []) L.versions[vkey(r.item, r.version)] = r.data;
    }
    if (need.length) { IDB.set('versions', L.versions); L.viewCache.clear(); L.missing.clear(); }
    return need.length;
  }
  async function signOut() { L.fresh = false; L.manifest = null; L.items = []; L.byId = {}; L.versions = {}; L.ready = false; L.viewCache.clear(); await IDB.clear(); H.setLibPack(null); }

  // ------------------------------------------------------------------
  // Version views: calculate a character with the versions it is pinned to
  // ------------------------------------------------------------------
  function viewFor(ch) {
    if (!L.ready || !ch || !ch.content) return null;
    const diffs = [];
    for (const [id, p] of Object.entries(ch.content)) { const it = L.byId[id]; if (it && p && p.v && p.v !== it.current && it.kind !== 'extra') diffs.push(vkey(id, p.v)); }
    if (!diffs.length) return null;
    const key = diffs.sort().join(',');
    if (L.viewCache.has(key)) return L.viewCache.get(key);
    const pins = {}; for (const k of diffs) { const [id, v] = k.split('@'); pins[id] = Number(v); }
    const missing = Object.entries(pins).filter(([id, v]) => !L.versions[vkey(id, v)]);
    if (missing.length) { // fetch, then re-render; meanwhile use current versions (and say so)
      const tag = missing.map(([id, v]) => vkey(id, v)).join(',');
      if (!L.missing.has(tag)) { L.missing.add(tag); ensureVersions(missing).then(() => H.render()).catch(() => {}); }
      return null;
    }
    const rows = itemRows((it) => (pins[it.id] ? pins[it.id] : it.current));
    const db = E.buildDB(H.contentPacks().concat([LC.toPack(rows)]));
    L.viewCache.set(key, db);
    return db;
  }

  // ------------------------------------------------------------------
  // Which library entries a character uses (relational tracking happens on save)
  // ------------------------------------------------------------------
  function usedItems(ch) {
    const out = new Map(); const DB = E.DB;
    const add = (o, role) => { if (o && o._lib && o._lib.item && L.byId[o._lib.item] && !out.has(o._lib.item)) out.set(o._lib.item, role); };
    for (const cid of new Set(ch.levels || [])) {
      const k = DB.idx.classes[cid]; add(k, 'class');
      const sid = (ch.subclasses || {})[cid]; if (k && sid) add((k.subclasses || []).find((x) => x.id === sid), 'subclass');
    }
    add(DB.idx.species[ch.species], 'species'); add(DB.idx.backgrounds[ch.background], 'background');
    const ctx = E.walk(ch);
    for (const f of ctx.features) add(f, 'feature');
    for (const c of ctx.choices) {
      const v = c.value; if (v === undefined || v === null) continue;
      const vals = Array.isArray(v) ? v : [v];
      if (c.def.type === 'feat') vals.forEach((id) => add(DB.idx.feats[id], 'feat'));
      if (c.def.type === 'asiOrFeat' && v.feat) add(DB.idx.feats[v.feat], 'feat');
      if (c.def.type === 'spell') vals.forEach((id) => add(DB.idx.spells[id], 'spell'));
      if (c.def.type === 'option') vals.forEach((id) => add((c.options || []).find((o) => o.id === id) || (DB.optionSets[c.def.optionSet] || []).find((o) => o.id === id), 'option'));
    }
    for (const rec of Object.values(ch.spells || {})) for (const id of [...(rec.cantrips || []), ...(rec.prepared || [])]) add(DB.idx.spells[id], 'spell');
    for (const g of ctx.spellGrants) add(DB.idx.spells[g.id], 'spell');
    for (const it of ch.inventory || []) { if (it.ref) add(DB.items[it.ref], 'item'); }
    for (const id of ch.masteries || []) add(DB.items[id], 'mastery');
    for (const x of [...(ch.custom || []), ...(ch.inventory || [])]) if (x.lib && L.byId[x.lib]) out.set(x.lib, 'extra');
    return out;
  }

  // Before every save: record the version of anything newly picked; forget what's no longer used
  // Sheet copies of Table Library extras carry their own version (libAt). Copies made before versions
  // existed match version 1, which is what the migration created from the library as it stood.
  function extraVersion(ch, id) {
    const x = [...(ch.custom || []), ...(ch.inventory || [])].find((y) => y.lib === id);
    const v = x && Number(x.libAt);
    return Number.isInteger(v) && v > 0 && v < 1e6 ? v : 1;
  }
  function pinFor(ch, id, role) { return { v: role === 'extra' ? extraVersion(ch, id) : L.byId[id].current, role }; }
  function beforeSave(ch) {
    if (!L.fresh || !ch || (S.view === 'peek' && S.peek && S.peek.char === ch)) return;
    if (!ch.libraryMigrated && (ch.levels || []).length) migrate(ch);
    const used = usedItems(ch);
    ch.content = ch.content || {};
    for (const [id, role] of used) {
      if (!ch.content[id]) ch.content[id] = pinFor(ch, id, role);
      else if (ch.content[id].role !== role) ch.content[id].role = role;
    }
    for (const id of Object.keys(ch.content)) if (!used.has(id)) delete ch.content[id];
  }

  // ------------------------------------------------------------------
  // Progression history: every level-up and every choice, kept forever
  // ------------------------------------------------------------------
  const nameOf = (type, id) => {
    const DB = E.DB;
    if (type === 'feat') return (DB.idx.feats[id] || {}).name || id;
    if (type === 'spell') return (DB.idx.spells[id] || {}).name || id;
    if (type === 'skill' || type === 'expertise') return (E.SKILLS[id] || [id])[0];
    if (type === 'ability') return E.ABIL_NAME[id] || id;
    return id;
  };
  function describeValue(rec, v) {
    if (v === undefined || v === null) return [];
    const d = rec.def || {};
    if (d.type === 'asi') return Object.entries(v || {}).map(([a, n]) => `${E.ABIL_NAME[a]} +${n}`);
    if (d.type === 'asiOrFeat') return v.feat ? [nameOf('feat', v.feat)] : Object.entries(v.abilities || {}).map(([a, n]) => `${E.ABIL_NAME[a]} +${n}`);
    const vals = Array.isArray(v) ? v : [v];
    if (d.type === 'option') return vals.map((id) => ((rec.options || []).find((o) => o.id === id) || (E.DB.optionSets[d.optionSet] || []).find((o) => o.id === id) || { name: id }).name);
    return vals.map((id) => nameOf(d.type, id));
  }
  function addEvent(ch, ev) {
    ch.history = ch.history || [];
    const seq = ch.history.reduce((m, e) => Math.max(m, e.seq || 0), 0) + 1;
    ch.history.push(Object.assign({ seq, at: Date.now(), level: (ch.levels || []).length }, ev));
  }
  function stateOf(ch) {
    const st = { choices: {}, subclasses: Object.assign({}, ch.subclasses || {}), spells: {}, masteries: (ch.masteries || []).slice().sort() };
    for (const [k, v] of Object.entries(ch.choices || {})) if (v !== null && v !== undefined && !(Array.isArray(v) && !v.length)) st.choices[k] = JSON.stringify(v);
    for (const [cls, rec] of Object.entries(ch.spells || {})) st.spells[cls] = [...(rec.cantrips || []), ...(rec.prepared || [])].sort();
    return st;
  }
  // Compare with the last recorded state and append an event for each change
  function recordChoices(ch, context) {
    if (!ch || !ch.historyState || !(ch.levels || []).length || (S.view === 'peek' && S.peek && S.peek.char === ch)) return false;
    const prev = ch.historyState || { choices: {}, subclasses: {}, spells: {}, masteries: [] };
    const now = stateOf(ch); let n = 0;
    const recs = {}; for (const r of E.walk(ch).choices) recs[r.key] = r;
    for (const k of new Set([...Object.keys(prev.choices), ...Object.keys(now.choices)])) {
      if (prev.choices[k] === now.choices[k]) continue;
      const rec = recs[k] || { def: {}, source: k };
      const before = prev.choices[k] ? describeValue(rec, JSON.parse(prev.choices[k])) : [];
      const after = now.choices[k] ? describeValue(rec, JSON.parse(now.choices[k])) : [];
      addEvent(ch, { kind: 'choice', key: k, label: rec.def.label || rec.source || k, source: rec.source || '', choiceType: rec.def.type || '', from: before, to: after, context }); n++;
    }
    for (const cls of new Set([...Object.keys(prev.subclasses), ...Object.keys(now.subclasses)])) {
      if (prev.subclasses[cls] === now.subclasses[cls]) continue;
      const k = E.DB.idx.classes[cls]; const sub = k && (k.subclasses || []).find((x) => x.id === now.subclasses[cls]);
      const old = k && (k.subclasses || []).find((x) => x.id === prev.subclasses[cls]);
      addEvent(ch, { kind: 'subclass', cls, className: k ? k.name : cls, from: old ? [old.name] : [], to: sub ? [sub.name] : [], context }); n++;
    }
    for (const cls of new Set([...Object.keys(prev.spells), ...Object.keys(now.spells)])) {
      const a = new Set(prev.spells[cls] || []); const b = new Set(now.spells[cls] || []);
      const added = [...b].filter((x) => !a.has(x)); const removed = [...a].filter((x) => !b.has(x));
      if (added.length || removed.length) { addEvent(ch, { kind: 'spells', cls, className: (E.DB.idx.classes[cls] || {}).name || cls, added: added.map((x) => nameOf('spell', x)), removed: removed.map((x) => nameOf('spell', x)), context }); n++; }
    }
    if (JSON.stringify(prev.masteries) !== JSON.stringify(now.masteries)) {
      const a = new Set(prev.masteries); const b = new Set(now.masteries);
      addEvent(ch, { kind: 'mastery', added: [...b].filter((x) => !a.has(x)).map((x) => (E.DB.items[x] || { name: x }).name), removed: [...a].filter((x) => !b.has(x)).map((x) => (E.DB.items[x] || { name: x }).name), context }); n++;
    }
    ch.historyState = now;
    return n > 0;
  }
  // Choices are recorded a few seconds after the last change, so tapping through options leaves one entry, not ten
  const timers = new Map();
  function noteChange(ch) {
    if (!ch || !ch.historyState) return;
    clearTimeout(timers.get(ch.id));
    timers.set(ch.id, setTimeout(() => flushChoices(ch), 4000));
  }
  function flushChoices(ch) { clearTimeout(timers.get(ch.id)); timers.delete(ch.id); if (recordChoices(ch, 'sheet')) H.persistChar(ch); }
  function flushAll() { for (const id of [...timers.keys()]) { const c = (S.chars || []).find((x) => x.id === id); if (c) flushChoices(c); else timers.delete(id); } }
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushAll(); else if (Cl() && Cl().user && Date.now() - (L.lastRefresh || 0) > 60000) refresh(); });
  window.addEventListener('pagehide', flushAll);
  function versionsOf(ch, ids) { const out = {}; for (const id of ids) { const p = (ch.content || {})[id]; if (p) out[id] = p.v; } return out; }
  function recordLevel(ch, info) {
    if (!ch.historyState) startTracking(ch);
    recordChoices(ch, 'before level up');
    const s = E.compute(ch); const k = s.classes.find((x) => x.id === info.cls);
    const gained = s.features.filter((f) => f.cls === info.cls && f.level === (k ? k.level : 0) && !f.sub).map((f) => f.name);
    beforeSave(ch);
    const libIds = Object.entries(ch.content || {}).filter(([, p]) => ['class', 'subclass'].includes(p.role)).map(([id]) => id);
    addEvent(ch, { kind: 'level', cls: info.cls, className: k ? k.def.name : info.cls, clsLevel: k ? k.level : 0, hpRoll: info.hp, hpGained: info.hpGained, hpMax: s.hpMax, features: gained, versions: versionsOf(ch, libIds) });
  }
  function recordCreate(ch) {
    const s = E.compute(ch);
    beforeSave(ch);
    addEvent(ch, { kind: 'create', ruleset: ch.ruleset || '2024', classes: s.classes.map((k) => `${k.def ? k.def.name : k.id} ${k.level}`), species: s.species ? s.species.name : '', background: s.background ? s.background.name : '', snapshot: snapshot(ch, s), versions: versionsOf(ch, Object.keys(ch.content || {})) });
    ch.historyState = stateOf(ch);
  }
  // Everything selected so far, grouped by the level that granted it (used when tracking starts on an existing character)
  function snapshot(ch, s) {
    s = s || E.compute(ch);
    const choices = s.choices.filter((c) => c.value !== undefined && c.value !== null).map((c) => ({ key: c.key, label: c.def.label || c.source, source: c.source, values: describeValue(c, c.value), clsLevel: c.scope ? c.scope.clsLevel : null, cls: c.scope ? c.scope.cls : null }));
    const spells = {}; for (const [cls, rec] of Object.entries(ch.spells || {})) spells[cls] = [...(rec.cantrips || []), ...(rec.prepared || [])].map((x) => nameOf('spell', x));
    return { levels: (ch.levels || []).map((cid, i) => ({ level: i + 1, cls: cid, className: (E.DB.idx.classes[cid] || {}).name || cid })), subclasses: Object.fromEntries(Object.entries(ch.subclasses || {}).filter(([, v]) => v).map(([c, v]) => [c, ((E.DB.idx.classes[c] || {}).subclasses || []).find((x) => x.id === v)?.name || v])), choices, spells, masteries: (ch.masteries || []).map((x) => (E.DB.items[x] || { name: x }).name) };
  }

  // ------------------------------------------------------------------
  // Migration of existing characters (runs once per character)
  //   • records the versions they use • works out the ruleset where it can, flags the rest
  //   • snapshots their selections into the history • checks the numbers didn't move
  // ------------------------------------------------------------------
  const stable = (s) => JSON.stringify({ hp: s.hpMax, ac: s.ac, init: s.initiative, speed: s.speed, pb: s.pb, scores: s.scores, saves: Object.fromEntries(Object.entries(s.saves).map(([k, v]) => [k, v.total])),
    skills: Object.fromEntries(Object.entries(s.skills).map(([k, v]) => [k, v.total])), attacks: s.attacks.map((a) => [a.name, a.hit, a.damage]), slots: s.slots, pact: s.pact,
    res: s.resources.map((r) => [r.id, r.max]), feats: s.features.map((f) => f.name), spells: s.spells.map((x) => x.id), casting: s.casting.map((k) => [k.cls, k.attack, k.dc, k.cantripsMax, k.preparedMax]) });
  // A character that predates history tracking gets a starting snapshot (no ruleset work)
  function startTracking(ch) {
    if (!ch || ch.historyState || !(ch.levels || []).length) return;
    addEvent(ch, { kind: 'migrate', ruleset: ch.ruleset || null, review: !!ch.rulesetReview, reasons: [], verified: true, snapshot: snapshot(ch), versions: versionsOf(ch, Object.keys(ch.content || {})) });
    ch.historyState = stateOf(ch);
  }
  const cloudUser = () => !!(Cl() && Cl().user && S.mode === 'cloud');
  function migrate(ch) {
    if (!ch || ch.libraryMigrated || (!L.fresh && cloudUser())) return false;
    const before = (ch.levels || []).length ? stable(E.compute(ch)) : null;
    const used = usedItems(ch);
    const reasons = [];
    if (!ch.ruleset && (ch.levels || []).length) {
      const rules = new Set(); let unsure = false;
      // sheet extras (hand-made features, spells, weapons) don't decide a character's ruleset
      for (const [id, role] of used) { if (role === 'extra') continue; const it = L.byId[id]; rules.add(it.rules); if (it.rulesAssumed) { unsure = true; reasons.push(`${it.name}: its ruleset hasn't been confirmed by the DM yet`); } }
      // content that isn't in the library and isn't the built-in SRD (older content packs, missing entries)
      const srd = window.SRD_CONTENT || {};
      const inSrd = (list, id) => (srd[list] || []).some((x) => x.id === id);
      const check = (obj, list, id, what) => { if (!id) return; if (!obj) { unsure = true; reasons.push(`${what} "${id}" isn't in the content library`); } else if (!obj._lib && !inSrd(list, id)) { unsure = true; reasons.push(`${obj.name} comes from a content pack outside the library`); } else rules.add(E.rulesOf(obj)); };
      for (const cid of new Set(ch.levels)) check(E.DB.idx.classes[cid], 'classes', cid, 'Class');
      check(E.DB.idx.species[ch.species], 'species', ch.species, 'Species');
      check(E.DB.idx.backgrounds[ch.background], 'backgrounds', ch.background, 'Background');
      if (unsure) { ch.ruleset = null; ch.rulesetReview = true; }
      else if (rules.size > 1) { ch.ruleset = 'mixed'; ch.rulesetReview = true; reasons.push('It uses both 2014 and 2024 content'); }
      else ch.ruleset = [...rules][0] || '2024';
    }
    ch.content = ch.content || {};
    for (const [id, role] of used) if (!ch.content[id]) ch.content[id] = pinFor(ch, id, role);
    if ((ch.levels || []).length) {
      const after = stable(E.compute(ch));
      const same = before === after;
      if (!same) { ch.rulesetReview = true; reasons.push('Its numbers changed when versions were recorded. Please check the sheet.'); console.warn('Migration changed calculations for', ch.name); }
      addEvent(ch, { kind: 'migrate', ruleset: ch.ruleset || null, review: !!ch.rulesetReview, reasons, verified: same, snapshot: snapshot(ch), versions: versionsOf(ch, Object.keys(ch.content)) });
      ch.historyState = stateOf(ch);
    }
    if (reasons.length) ch.rulesetReasons = reasons;
    ch.libraryMigrated = 1;
    return true;
  }
  function migrateAll() {
    if (!L.fresh && cloudUser()) return 0;
    let n = 0;
    for (const c of S.chars || []) if (!c.libraryMigrated && migrate(c)) { n++; c.updated = Date.now(); if (Cl() && Cl().user) Cl().queueSave(c); }
    if (n && Cl()) Cl().cache(S.chars);
    return n;
  }

  // ------------------------------------------------------------------
  // Updates: library has a newer (or withdrawn) version of something a character uses
  // ------------------------------------------------------------------
  function updatesFor(ch) {
    if (!L.ready || !ch || !ch.content) return [];
    const out = [];
    for (const [id, p] of Object.entries(ch.content)) {
      const it = L.byId[id]; if (!it || !p || it.current === p.v) continue;
      if ((ch.contentDismissed || {})[id] === it.current) continue;
      out.push({ id, item: it, from: p.v, to: it.current, withdrawn: p.v > it.current, role: p.role });
    }
    return out;
  }
  function withVersion(ch, id, v) { const c = JSON.parse(JSON.stringify(ch)); c.content = Object.assign({}, c.content, { [id]: Object.assign({}, c.content[id], { v }) }); return c; }
  function impact(a, b) {
    const out = [];
    const num = (label, x, y) => { if (x !== y) out.push(`${label}: ${x} → ${y}`); };
    num('Max HP', a.hpMax, b.hpMax); num('AC', a.ac, b.ac); num('Initiative', E.sign(a.initiative), E.sign(b.initiative)); num('Speed', a.speed + ' ft', b.speed + ' ft');
    for (const ab of E.ABIL) num(E.ABIL_NAME[ab], a.scores[ab], b.scores[ab]);
    const fa = new Set(a.features.map((f) => f.name)); const fb = new Set(b.features.map((f) => f.name));
    for (const f of fb) if (!fa.has(f)) out.push(`Gains: ${f}`);
    for (const f of fa) if (!fb.has(f)) out.push(`Loses: ${f}`);
    const ra = Object.fromEntries(a.resources.map((r) => [r.name, r.max])); const rb = Object.fromEntries(b.resources.map((r) => [r.name, r.max]));
    for (const k of new Set([...Object.keys(ra), ...Object.keys(rb)])) if (ra[k] !== rb[k]) out.push(`${k}: ${ra[k] ?? '—'} → ${rb[k] ?? '—'} uses`);
    if (JSON.stringify(a.slots) !== JSON.stringify(b.slots)) out.push(`Spell slots: ${a.slots.join('/') || '—'} → ${b.slots.join('/') || '—'}`);
    const aa = Object.fromEntries(a.attacks.map((x) => [x.name, `${E.sign(x.hit)} · ${x.damage}`])); const ba = Object.fromEntries(b.attacks.map((x) => [x.name, `${E.sign(x.hit)} · ${x.damage}`]));
    for (const k of Object.keys(ba)) if (aa[k] && aa[k] !== ba[k]) out.push(`${k}: ${aa[k]} → ${ba[k]}`);
    const pa = a.pending.length; const pb = b.pending.length; if (pb > pa) out.push(`${pb - pa} new choice${pb - pa > 1 ? 's' : ''} to make`);
    return out;
  }
  async function openUpdates() {
    const c = H.ch(); if (!c) return;
    const ups = updatesFor(c);
    H.openModal({ type: 'rlUpdates', loading: true });
    await busy(() => ensureVersions(ups.flatMap((u) => [[u.id, u.from], [u.id, u.to]])));
    if (S.modal && S.modal.type === 'rlUpdates') { S.modal.loading = false; H.render(); }
  }
  function viewUpdates(m) {
    const c = H.ch(); const ups = updatesFor(c);
    if (m.loading) return H.shell('Rules updates', '<div class="empty">Loading the versions…</div>', '');
    if (!ups.length) return H.shell('Rules updates', '<div class="empty">Everything is up to date.</div>', '<button class="btn primary block" data-a="close">Done</button>');
    const cur = E.compute(c);
    return H.shell('Rules updates', `<p class="small mute" style="margin-top:0">The library has changed some content ${esc(c.name || 'this character')} uses. Nothing changes until you accept it.</p>
      ${ups.map((u) => {
        const a = L.versions[vkey(u.id, u.from)]; const b = L.versions[vkey(u.id, u.to)];
        const changes = a && b ? LC.diff(u.item.kind, a, b) : ['(versions not available offline)'];
        const after = E.compute(u.item.kind === 'extra' ? c : withVersion(c, u.id, u.to));
        const eff = u.item.kind === 'extra' ? ['The copy on your sheet will be replaced with the new version.'] : impact(cur, after);
        return `<div class="card stack-s"><div class="row"><b class="grow">${esc(u.item.name)}</b><span class="pill">${LBL[u.item.kind]}</span>${rulesPill(u.item.rules)}</div>
          <div class="small">${u.withdrawn ? `<b>Your version (v${u.from}) was withdrawn.</b> The library is back on v${u.to}.` : `You use <b>v${u.from}</b> · library has <b>v${u.to}</b>`}</div>
          <div class="tiny mute" style="text-transform:uppercase;letter-spacing:.08em">What changed</div><ul class="small" style="margin:0;padding-left:18px">${changes.slice(0, 12).map((x) => `<li>${esc(x)}</li>`).join('')}${changes.length > 12 ? `<li>…and ${changes.length - 12} more</li>` : ''}</ul>
          <div class="tiny mute" style="text-transform:uppercase;letter-spacing:.08em">Effect on ${esc(c.name || 'this character')}</div>
          <ul class="small" style="margin:0;padding-left:18px">${(eff.length ? eff : ['No change to the numbers on this sheet']).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
          <div class="row" style="gap:8px"><button class="btn sm" data-a="rlUpLater" data-id="${u.id}">Not now</button><span class="grow"></span><button class="btn sm primary" data-a="rlUpAccept" data-id="${u.id}">Accept v${u.to}</button></div></div>`;
      }).join('')}`, `${ups.length > 1 ? `<button class="btn primary block" data-a="rlUpAll">Accept all ${ups.length}</button>` : '<button class="btn block" data-a="close">Close</button>'}`, { full: true });
  }
  function acceptUpdate(c, id) {
    const it = L.byId[id]; const p = c.content[id]; if (!it || !p) return;
    const from = p.v; const to = it.current;
    if (it.kind === 'extra') {
      const data = L.versions[vkey(id, to)]; const ed = data && data._editor;
      if (ed) {
        const e = Object.assign({}, ed, { id, updatedAt: to });
        const all = {}; all[id] = e;
        H.syncLibCopies(c, all);
      }
    }
    p.v = to; if (c.contentDismissed) delete c.contentDismissed[id];
    addEvent(c, { kind: 'update', item: id, name: it.name, itemKind: it.kind, from, to });
  }

  // ------------------------------------------------------------------
  // Player: add Table Library extras (hand-made features/spells/weapons) to a sheet
  // ------------------------------------------------------------------
  const extras = (c) => L.items.filter((it) => it.kind === 'extra' && it.enabled && L.versions[vkey(it.id, it.current)] && E.offered({ _lib: { rules: it.rules, compatible: it.compatible } }, c));
  function extrasCount() { return extras(H.ch()).length; }
  function countFor(campaignId) { return L.items.filter((it) => it.campaignId === campaignId && it.enabled).length; }
  function hasExtra(c, id) { return (c.custom || []).some((x) => x.lib === id) || (c.inventory || []).some((x) => x.lib === id); }
  function openPicker() { if (!H.ch()) return flash('Open a character first.'); H.openModal({ type: 'rlPicker' }); refresh(); }
  function viewPicker() {
    const c = H.ch(); const list = extras(c);
    const groups = {}; for (const it of list) { const d = L.versions[vkey(it.id, it.current)]._editor || {}; const g = d.source || 'Other'; (groups[g] = groups[g] || []).push({ it, d }); }
    const lvl = (c.levels || []).length;
    return H.shell('Table Library', `<div class="stack-s"><p class="small mute" style="margin:0">Adding to <b>${esc(c.name || 'your character')}</b>. Entries with a level appear on the sheet once you reach it.</p>
      ${Object.keys(groups).length ? Object.entries(groups).map(([g, es]) => { const left = es.filter((x) => !hasExtra(c, x.it.id)).length; return `
        <div class="card" style="padding:0;overflow:hidden"><div class="row" style="padding:12px 14px;border-bottom:1px solid var(--line)"><b class="grow serif" style="font-size:17px">${esc(g)}</b>
          ${left ? `<button class="btn sm primary" data-a="rlAddGroup" data-g="${esc(g)}">Add all${left > 1 ? ' (' + left + ')' : ''}</button>` : '<span class="pill moss">All added</span>'}</div>
          <div class="list" style="border:0;border-radius:0">${es.map(({ it, d }) => `<div class="li"><div class="grow"><div class="row" style="gap:6px"><b>${esc(it.name)}</b>${d.minLevel ? `<span class="pill ${lvl >= d.minLevel ? '' : 'sky'}">Lv ${Number(d.minLevel)}</span>` : ''}<span class="pill">${d.type === 'spell' ? 'Spell' : d.type === 'weapon' ? 'Weapon' : 'Feature'}</span></div>${d.desc ? `<div class="tiny mute clamp">${esc(H.plain(d.desc))}</div>` : ''}</div>
            ${hasExtra(c, it.id) ? '<span class="pill moss">✓ Added</span>' : `<button class="btn sm" data-a="rlAdd" data-id="${it.id}">Add</button>`}</div>`).join('')}</div></div>`; }).join('')
        : '<div class="empty card">Nothing in your DM\'s Table Library yet.</div>'}</div>`, '<button class="btn primary block" data-a="close">Done</button>', { full: true });
  }
  function addExtras(ids) {
    const c = H.ch(); if (!c) return; let n = 0;
    for (const id of ids) {
      const it = L.byId[id]; if (!it || hasExtra(c, id)) continue;
      const d = L.versions[vkey(id, it.current)]._editor || {};
      H.addLibEntry(c, Object.assign({}, d, { id, updatedAt: it.current }), it.campaignId);
      c.content = c.content || {}; c.content[id] = { v: it.current, role: 'extra' };
      addEvent(c, { kind: 'extra', name: it.name, item: id, v: it.current }); n++;
    }
    H.save(); H.render(); if (window.FX) { FX.play('claim'); FX.haptic('claim'); }
    flash(n === 1 ? 'Added.' : `${n} entries added.`);
  }

  // ------------------------------------------------------------------
  // Hand-made entries (the DM's Table Library forms, and "edit by hand" for the Admin)
  // ------------------------------------------------------------------
  async function saveHandMade(m, d, more) {
    const scope = m.scope || (m.campaignId ? 'campaign' : 'site');
    const ed = Object.assign({}, d); const itemId = m.itemId || null;
    const kind = ['class', 'subclass', 'species'].includes(ed.type) ? ed.type : 'extra';
    const entry = { kind, rules: m.rules || '2024', name: ed.name, data: { _editor: ed } };
    if (itemId) entry.itemId = itemId; else { entry.key = 'lib-' + crypto.randomUUID(); entry.itemId = entry.key.slice(4); }
    if (kind === 'subclass') entry.parent = ed.parent || '';
    entry.deps = LC.depsOf({ kind, data: LC.fromEditor(kind, ed, entry.key || 'x') || {}, rules: entry.rules, parent: entry.parent });
    entry.automation = LC.automation({ kind, data: LC.fromEditor(kind, ed, entry.key || 'x') || ed });
    const res = await busy(() => rpc('content_save_item', { p_scope: scope, p_campaign: m.campaignId || null, p_entry: entry }));
    if (!res) return;
    if (window.FX) FX.play('tick');
    await refresh();
    if (more) { S.modal = { type: 'custom', target: 'library', scope, campaignId: m.campaignId, campaignName: m.campaignName, d: H.newDraft(d.type, d.act, d.source) }; flash(`${d.name} saved. Next one…`); }
    else { S.modal = null; flash(res.action === 'unchanged' ? 'No changes.' : `${d.name} saved${res.action === 'updated' ? ' as version ' + res.current : ''}.`); }
    H.render();
  }
  function editHandMade(id) {
    const it = L.byId[id]; const data = it && L.versions[vkey(id, it.current)];
    if (!data || !data._editor) return flash('This entry was imported from a file; edit it in the file and import it again.');
    const dd = JSON.parse(JSON.stringify(data._editor));
    if (dd.type === 'spell') { dd.roll = dd.atk ? 'attack' : dd.save ? 'save' : ''; if (!dd.atk) dd.atk = 'ranged'; if (!dd.save) dd.save = 'dex'; dd.healMod = dd.healMod !== false; }
    H.openModal({ type: 'custom', target: 'library', edit: true, itemId: id, scope: it.scope, campaignId: it.campaignId, rules: it.rules, campaignName: campName(it.campaignId), d: dd });
  }
  const campName = (id) => ((S.campaigns || []).find((c) => c.id === id) || (S.campaign && S.campaign.id === id ? S.campaign : null) || { name: 'Campaign' }).name;

  // ------------------------------------------------------------------
  // IMPORT (Admin; campaign DMs later)
  // ------------------------------------------------------------------
  const R = () => (S.rules = S.rules || { tab: 'library', scope: 'site', campaignId: null, q: '', kind: '', rules: '', status: '', source: '' });
  async function readFiles(files) {
    const out = [];
    for (const f of files) {
      try { const text = await f.text(); out.push(session(JSON.parse(text), f.name)); }
      catch (e) { out.push({ name: f.name, fileErrors: [`Not valid JSON: ${e.message}`], entries: [], fileWarnings: [], source: { name: f.name } }); }
    }
    return out;
  }
  function session(json, name) {
    const det = LC.detect(json, name);
    const p = LC.prepare(det);
    const byName = {};
    for (const e of p.entries) { const k = [e.kind, e.rules, e.parent, String(e.name || '').trim().toLowerCase()].join('|'); (byName[k] = byName[k] || []).push(e); }
    for (const list of Object.values(byName)) if (list.length > 1) for (const e of list) e.fileDups = list.filter((x) => x !== e).map((x) => ({ name: x.name, key: x.key, inFile: true }));
    return Object.assign(p, { name, status: 'parsed', preview: null, sel: {} });
  }
  async function previewSession(sess) {
    const r = R();
    const good = sess.entries.filter((e) => !e.errors.length);
    if (!good.length) { sess.status = 'previewed'; sess.preview = { entries: [] }; return; }
    const res = await rpc('content_import_preview', { p_scope: r.scope, p_campaign: r.campaignId, p_entries: good.map(toWire) });
    const by = {}; for (const x of res.entries) by[[x.kind, x.rules, x.parent, x.key].join('|')] = x;
    // dependencies the built-in SRD provides (before the SRD is imported) are fine, with a note
    const srd = window.SRD_CONTENT || {};
    const builtin = (d) => { const list = LC.LIST[d.kind]; if (d.kind === 'option') return !!(srd.optionSets || {})[d.parent]; if (d.kind === 'subclass') return (srd.classes || []).some((c) => (c.subclasses || []).some((s) => s.id === d.key)); return (srd[list] || []).some((x) => x.id === d.key); };
    for (const e of sess.entries) {
      const p = by[[e.kind, e.rules, e.parent, e.key].join('|')];
      e.status = e.errors.length ? 'error' : p ? p.status : 'error';
      if (p) {
        e.itemId = p.itemId; e.current = p.current; e.usedBy = p.usedBy; e.dups = (p.possibleDuplicates || []).concat(e.fileDups || []);
        e.missing = (p.missing || []).filter((d) => !builtin(d));
        e.builtinDeps = (p.missing || []).filter((d) => builtin(d));
        if (e.missing.some((d) => d.required)) e.blocked = 'Needs ' + e.missing.filter((d) => d.required).map((d) => `${LBL[d.kind] || d.kind} "${d.key === '*' ? d.parent : d.key}"`).join(', ');
      }
      sess.sel[e.path] = ['new', 'update', 'reenable'].includes(e.status) && !e.blocked;
    }
    await ensureVersions(sess.entries.filter((e) => e.status === 'update' && e.itemId && e.current).map((e) => [e.itemId, e.current.version]));
    sess.status = 'previewed';
  }
  const toWire = (e) => ({ kind: e.kind, key: e.key, parent: e.parent || '', rules: e.rules, compatible: e.compatible || [], name: e.name, data: e.data, deps: e.deps, automation: e.automation });
  async function commitSession(sess) {
    const r = R();
    const chosen = sess.entries.filter((e) => sess.sel[e.path] && !e.errors.length && !e.blocked);
    if (!chosen.length) return flash('Nothing selected to import.');
    const res = await busy(() => rpc('content_import_commit', { p_scope: r.scope, p_campaign: r.campaignId, p_source: sess.source, p_filename: sess.name, p_entries: chosen.map(toWire) }));
    if (!res) return;
    sess.status = 'done'; sess.result = res;
    await refresh();
    flash(res.importId ? `Imported: ${res.created} new, ${res.updated} updated${res.reenabled ? ', ' + res.reenabled + ' switched back on' : ''}.` : 'Nothing changed — everything was already in the library.');
    H.render();
  }
  const hasSrd = () => Object.values(L.sources).some((s) => s.key === LC.SRD_SOURCE.key && s.scope === 'site');

  // ------------------------------------------------------------------
  // SCREENS
  // ------------------------------------------------------------------
  function topbar(title, sub, back) {
    return `<div class="topbar"><div class="row"><button class="iconbtn" data-a="${back || 'rlBack'}" aria-label="Back">${I.back}</button>
      <div class="grow title-block"><div class="name">${esc(title)}</div><div class="sub">${esc(sub || '')}</div></div></div></div>`;
  }
  function viewRules() {
    const r = R();
    const isSite = r.scope === 'site';
    const tabs = isSite ? [['library', 'Library'], ['import', 'Import'], ['history', 'History'], ['checks', 'Checks']] : [['library', 'Library'], ['checks', 'Checks']];
    if (!tabs.some(([k]) => k === r.tab)) r.tab = 'library';
    const body = r.tab === 'import' ? tabImport() : r.tab === 'history' ? tabHistory() : r.tab === 'checks' ? tabChecks() : tabLibrary();
    return `${topbar(isSite ? 'Rules Library' : 'Table Library', isSite ? 'Shared by every campaign' : campName(r.campaignId) + ' · campaign content')}
      <main class="stack">
        <div class="seg">${tabs.map(([k, n]) => `<button class="${r.tab === k ? 'on' : ''}" data-a="rlTab" data-t="${k}">${n}</button>`).join('')}</div>
        ${body}
      </main>`;
  }
  function scopeItems() { const r = R(); return L.items.filter((it) => (r.scope === 'site' ? it.scope === 'site' : it.campaignId === r.campaignId)); }
  function tabLibrary() {
    const r = R(); const all = scopeItems();
    const q = (r.q || '').toLowerCase();
    const list = all.filter((it) => (!r.kind || it.kind === r.kind) && (!r.rules || it.rules === r.rules) && (!r.source || it.sourceId === r.source)
      && (!r.status || (r.status === 'on' ? it.enabled : r.status === 'off' ? !it.enabled : r.status === 'manual' ? (it.automation || {}).level === 'manual' || (it.automation || {}).level === 'partial' : r.status === 'assumed' ? it.rulesAssumed : true))
      && (!q || it.name.toLowerCase().includes(q) || it.key.includes(q)));
    const kinds = [...new Set(all.map((it) => it.kind))].sort((a, b) => LC.KINDS.indexOf(a) - LC.KINDS.indexOf(b));
    const srcs = [...new Set(all.map((it) => it.sourceId))].map((id) => L.sources[id]).filter(Boolean);
    const groups = {}; for (const it of list) (groups[it.kind] = groups[it.kind] || []).push(it);
    const campaign = r.scope === 'campaign';
    return `
      ${!campaign && !hasSrd() ? `<div class="card lib-cta stack-s"><b>Start with the official rules</b><div class="small mute">Import the built-in SRD 5.2 (2024) into the library so it's version-tracked like everything else. Characters keep calculating exactly as they do now.</div><button class="btn primary" data-a="rlSeedSrd">Import the SRD 5.2</button></div>` : ''}
      ${campaign ? `<div class="grid2"><button class="btn primary" data-a="rlNew">${I.plus} New entry</button><button class="btn" data-a="rlCampRules">Rulesets</button></div>` : `<button class="btn block" data-a="rlNew">${I.plus} Make an entry by hand</button>`}
      <input placeholder="Search ${all.length} entries" value="${esc(r.q || '')}" data-rl-q="1" autocomplete="off">
      <div class="rl-filters">
        <select data-rl-f="kind"><option value="">All types</option>${kinds.map((k) => `<option value="${k}" ${r.kind === k ? 'selected' : ''}>${LC.PLURAL[k]}</option>`).join('')}</select>
        <select data-rl-f="rules"><option value="">2014 + 2024</option><option value="2024" ${r.rules === '2024' ? 'selected' : ''}>2024</option><option value="2014" ${r.rules === '2014' ? 'selected' : ''}>2014</option></select>
        ${srcs.length > 1 ? `<select data-rl-f="source"><option value="">All sources</option>${srcs.map((s) => `<option value="${s.id}" ${r.source === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>` : ''}
        <select data-rl-f="status"><option value="">Any status</option><option value="on" ${r.status === 'on' ? 'selected' : ''}>Enabled</option><option value="off" ${r.status === 'off' ? 'selected' : ''}>Disabled</option><option value="manual" ${r.status === 'manual' ? 'selected' : ''}>Needs manual tracking</option><option value="assumed" ${r.status === 'assumed' ? 'selected' : ''}>Ruleset unconfirmed</option></select>
      </div>
      ${!all.length ? `<div class="empty card">${campaign ? 'Nothing here yet. Tap <b>New entry</b> to add a class, subclass, species, feature, spell or weapon for this campaign.' : 'The library is empty.'}</div>` : ''}
      ${Object.entries(groups).sort(([a], [b]) => LC.KINDS.indexOf(a) - LC.KINDS.indexOf(b)).map(([k, items]) => `<div class="section-title">${LC.PLURAL[k]} · ${items.length}</div><div class="list">${items.slice(0, r.showAll === k ? 9999 : 60).map((it) => `
        <div class="li tap" data-a="rlOpen" data-id="${it.id}"><div class="grow"><div class="row" style="gap:6px;flex-wrap:wrap"><b>${esc(it.name)}</b>${it.parent ? `<span class="tiny mute">${esc(it.parent)}</span>` : ''}</div>
          <div class="row" style="gap:6px;margin-top:3px;flex-wrap:wrap">${rulesPill(it.rules, it.rulesAssumed)}<span class="pill">v${it.current}</span>${autoPill((it.automation || {}).level)}${!it.enabled ? '<span class="pill blood">Disabled</span>' : ''}<span class="tiny mute">${esc((L.sources[it.sourceId] || {}).name || '')}</span></div></div></div>`).join('')}
        ${items.length > 60 && r.showAll !== k ? `<button class="li tap small" style="width:100%" data-a="rlShowAll" data-k="${k}">Show all ${items.length}</button>` : ''}</div>`).join('')}`;
  }

  // ---------- entry detail ----------
  async function openItem(id) {
    H.openModal({ type: 'rlItem', id, detail: null });
    const d = await busy(() => rpc('content_item_detail', { p_item: id }));
    if (!d) return;
    await busy(() => ensureVersions([[id, d.current]]));
    if (S.modal && S.modal.type === 'rlItem' && S.modal.id === id) { S.modal.detail = d; H.render(); }
  }
  function viewItem(m) {
    const it = L.byId[m.id]; const d = m.detail;
    if (!it) return H.shell('Entry', '<div class="empty">Not found.</div>', '');
    if (!d) return H.shell(esc(it.name), '<div class="empty">Loading…</div>', '');
    const data = L.versions[vkey(it.id, it.current)] || {};
    const src = d.source || {};
    const eng = data._editor ? (LC.fromEditor(it.kind, data._editor, it.key) || data._editor) : data;
    const deps = LC.depsOf({ kind: it.kind, data: eng, rules: it.rules, parent: it.parent });
    const depOk = (dep) => L.items.some((x) => x.kind === dep.kind && (dep.key === '*' ? x.parent === dep.parent : x.key === dep.key) && x.enabled) || ((window.SRD_CONTENT || {})[LC.LIST[dep.kind]] || []).some((x) => x.id === dep.key);
    const auto = d.automation || it.automation || {};
    const canEdit = d.canManage && data._editor;
    const desc = eng.desc || eng.text || eng.blurb || '';
    return H.shell(esc(it.name), `<div class="stack-s">
      <div class="row" style="gap:6px;flex-wrap:wrap"><span class="pill">${LBL[it.kind]}</span>${rulesPill(it.rules, it.rulesAssumed)}${(it.compatible || []).map((r) => `<span class="pill">also ${r}</span>`).join('')}${autoPill(auto.level)}${it.enabled ? '<span class="pill moss">Enabled</span>' : `<span class="pill blood">Disabled${it.disabledReason === 'rollback' ? ' (rolled back)' : ''}</span>`}</div>
      <div class="card kv"><span class="k">Library version</span><span>v${it.current}</span>
        <span class="k">Source</span><span>${esc(src.name || '—')} <span class="tiny mute">(${esc(LC.SOURCE_KINDS[src.kind] || src.kind || '')})</span></span>
        ${src.publisher ? `<span class="k">Publisher</span><span>${esc(src.publisher)}</span>` : ''}${src.license ? `<span class="k">License</span><span>${esc(src.license)}</span>` : ''}
        <span class="k">Id</span><span class="tiny">${esc(it.key)}${it.parent ? ' · ' + esc(it.parent) : ''}</span></div>
      ${src.attribution ? `<div class="tiny mute">${esc(src.attribution)}</div>` : ''}
      ${it.rulesAssumed && d.canManage ? `<div class="card stack-s" style="border-color:var(--ember)"><b>Ruleset not confirmed</b><div class="small mute">This entry came from the Table Library and was assumed to be 2024. Confirm it so characters using it don't need a review.</div>
        <div class="grid2"><button class="btn sm primary" data-a="rlConfirm" data-id="${it.id}" data-c="">It's 2024</button><button class="btn sm" data-a="rlConfirm" data-id="${it.id}" data-c="2014">Works with 2014 too</button></div></div>` : ''}
      ${auto.notes && auto.notes.length ? `<details class="card"><summary><b>Track by hand</b> <span class="small mute">· ${auto.notes.length} mechanic${auto.notes.length > 1 ? 's' : ''} the app doesn't automate</span></summary><ul class="small" style="margin:8px 0 0;padding-left:18px">${auto.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></details>` : ''}
      ${desc ? `<div class="rules">${H.rich(desc)}</div>` : ''}
      ${it.kind === 'class' && eng.features ? `<details class="card"><summary><b>Level 1–20 features</b></summary><div class="stack-s" style="margin-top:8px">${eng.features.map((f) => `<div class="small"><span class="pill gold">Lv ${f.level}</span> ${esc(f.name)} ${autoPill(LC.featureAutomation(f).level)}</div>`).join('')}</div></details>` : ''}
      ${['subclass', 'species'].includes(it.kind) && eng.features ? `<details class="card"><summary><b>Features</b></summary><div class="stack-s" style="margin-top:8px">${eng.features.map((f) => `<div class="small"><span class="pill">Lv ${f.level || 1}</span> ${esc(f.name)} ${autoPill(LC.featureAutomation(f).level)}</div>`).join('')}</div></details>` : ''}
      <div class="section-title">Versions</div>
      <div class="list">${d.versions.map((v) => `<div class="li" style="display:block"><div class="row"><b class="grow">v${v.version}${v.version === it.current ? ' <span class="pill gold">Current</span>' : ''}</b><span class="tiny mute">${when(v.createdAt)}</span></div>
        <div class="tiny mute">${esc(v.filename ? 'Import: ' + v.filename : v.note || 'Saved by hand')}${v.by ? ' · ' + esc(v.by) : ''} · used by ${v.usedBy} character${v.usedBy === 1 ? '' : 's'}</div>
        ${d.canManage && v.version !== it.current ? `<div class="row" style="gap:6px;margin-top:6px"><button class="btn sm" data-a="rlCompare" data-id="${it.id}" data-v="${v.version}">Compare with current</button><button class="btn sm" data-a="rlMakeCurrent" data-id="${it.id}" data-v="${v.version}">Make current</button></div>` : ''}</div>`).join('')}</div>
      ${d.usage ? `<div class="section-title">Characters using it · ${d.usage.length}</div>${d.usage.length ? `<div class="list">${d.usage.map((u) => `<div class="li"><b class="grow">${esc(u.name)}</b><span class="tiny mute">${esc(u.owner)}</span><span class="pill ${u.version === it.current ? '' : 'sky'}">v${u.version}</span></div>`).join('')}</div>` : '<div class="small mute">No characters use it.</div>'}` : ''}
      ${deps.length ? `<div class="section-title">Needs</div><div class="list">${deps.map((x) => `<div class="li"><span class="grow small">${LBL[x.kind] || x.kind} <b>${esc(x.key === '*' ? x.parent : x.key)}</b> <span class="tiny mute">${esc(x.why || '')}</span></span>${depOk(x) ? '<span class="pill moss">Found</span>' : `<span class="pill ${x.required ? 'blood' : 'gold'}">${x.required ? 'Missing' : 'Not found'}</span>`}</div>`).join('')}</div>` : ''}
      ${d.dependents && d.dependents.length ? `<div class="section-title">Used by other entries</div><div class="list">${d.dependents.map((x) => `<div class="li tap" data-a="rlOpen" data-id="${x.id}"><span class="grow small">${LBL[x.kind] || x.kind} <b>${esc(x.name)}</b></span></div>`).join('')}</div>` : ''}
      </div>`,
      `${d.canManage ? `<button class="btn ${it.enabled ? 'danger' : ''}" data-a="rlToggle" data-id="${it.id}" data-on="${it.enabled ? 0 : 1}">${it.enabled ? 'Disable' : 'Enable'}</button>` : ''}
       ${canEdit ? `<button class="btn" data-a="rlEditHand" data-id="${it.id}">Edit</button>` : ''}
       <button class="btn grow" data-a="rlExport" data-id="${it.id}">Export JSON</button>`, { full: true, sub: esc(LBL[it.kind]) });
  }

  // ---------- import tab ----------
  function tabImport() {
    const r = R(); const sessions = r.sessions || [];
    return `
      <div class="card stack-s"><b>Import content</b>
        <div class="small mute">JSON files in the Owlbear content format (or older content packs). You'll see a preview with every new entry, update, duplicate and problem before anything changes.</div>
        <label class="btn primary block" style="text-align:center">Choose JSON files<input type="file" accept=".json,application/json" multiple data-file="rlImport" style="display:none"></label>
        <details><summary class="small">Paste JSON instead</summary><textarea id="rlPaste" rows="5" placeholder='{ "format": "owlbear-content", … }'></textarea><button class="btn sm" data-a="rlPaste">Preview pasted JSON</button></details>
        ${!hasSrd() ? '<button class="btn block" data-a="rlSeedSrd">Import the built-in SRD 5.2</button>' : ''}
      </div>
      ${sessions.map((s, i) => sessionCard(s, i)).join('')}`;
  }
  function sessionCard(sess, i) {
    const cnt = (st) => sess.entries.filter((e) => e.status === st).length;
    const errors = sess.fileErrors.length + sess.entries.filter((e) => e.errors.length).length;
    const src = sess.source || {};
    if (sess.status === 'done') return `<div class="card stack-s"><div class="row"><b class="grow">${esc(sess.name)}</b><span class="pill moss">Imported</span></div><div class="small">${sess.result.created} new · ${sess.result.updated} updated · ${sess.result.unchanged} unchanged${sess.result.reenabled ? ' · ' + sess.result.reenabled + ' re-enabled' : ''}</div><button class="btn sm" data-a="rlTab" data-t="history">See import history</button></div>`;
    const counts = sess.status === 'previewed' ? [['new', 'New', 'moss'], ['update', 'Updated', 'gold'], ['reenable', 'Re-enabled', 'gold'], ['unchanged', 'Unchanged', ''], ['unchanged-disabled', 'Unchanged (disabled)', ''], ['error', 'Errors', 'blood']].filter(([k]) => cnt(k)) : [];
    const sel = sess.entries.filter((e) => sess.sel[e.path]).length;
    const filter = sess.filter || '';
    const shown = sess.entries.filter((e) => !filter || e.status === filter || (filter === 'blocked' && e.blocked) || (filter === 'dups' && (e.dups || []).length) || (filter === 'warn' && e.warnings.length));
    return `<div class="card stack-s">
      <div class="row"><b class="grow">${esc(sess.name)}</b><span class="pill">${sess.entries.length} entries</span></div>
      <div class="kv small"><span class="k">Source</span><span>${esc(src.name || '—')} <span class="tiny mute">${esc(LC.SOURCE_KINDS[src.kind] || '')}</span></span>
        ${src.publisher ? `<span class="k">Publisher</span><span>${esc(src.publisher)}</span>` : ''}<span class="k">License</span><span>${esc(src.license || '—')}</span><span class="k">Ruleset</span><span>${esc(sess.rules)}</span><span class="k">Format</span><span>${esc(sess.format)}</span></div>
      ${sess.fileErrors.map((e) => `<div class="small" style="color:#ff8b8b">✗ ${esc(e)}</div>`).join('')}
      ${sess.fileWarnings.map((e) => `<div class="small" style="color:var(--brass)">⚠ ${esc(e)}</div>`).join('')}
      ${sess.status === 'parsed' ? `<button class="btn primary block" data-a="rlPreview" data-i="${i}" ${sess.entries.length ? '' : 'disabled'}>Check against the library</button>` : `
      <div class="chips">${counts.map(([k, n, c]) => `<button class="chip ${filter === k ? 'on' : ''}" data-a="rlFilter" data-i="${i}" data-f="${k}"><span class="pill ${c}">${cnt(k)}</span> ${n}</button>`).join('')}
        ${sess.entries.some((e) => e.blocked) ? `<button class="chip ${filter === 'blocked' ? 'on' : ''}" data-a="rlFilter" data-i="${i}" data-f="blocked"><span class="pill blood">${sess.entries.filter((e) => e.blocked).length}</span> Missing dependencies</button>` : ''}
        ${sess.entries.some((e) => (e.dups || []).length) ? `<button class="chip ${filter === 'dups' ? 'on' : ''}" data-a="rlFilter" data-i="${i}" data-f="dups"><span class="pill gold">${sess.entries.filter((e) => (e.dups || []).length).length}</span> Possible duplicates</button>` : ''}
        ${sess.entries.some((e) => e.warnings.length) ? `<button class="chip ${filter === 'warn' ? 'on' : ''}" data-a="rlFilter" data-i="${i}" data-f="warn"><span class="pill">${sess.entries.filter((e) => e.warnings.length).length}</span> With warnings</button>` : ''}
        ${filter ? `<button class="chip" data-a="rlFilter" data-i="${i}" data-f="">Show all</button>` : ''}</div>
      ${errors ? `<div class="small" style="color:#ff8b8b">${errors} problem${errors > 1 ? 's' : ''} must be fixed in the file before those entries can be imported.</div>` : ''}
      <div class="list">${shown.slice(0, sess.more ? 5000 : 80).map((e) => entryRow(sess, e, i)).join('')}</div>
      ${shown.length > 80 && !sess.more ? `<button class="btn sm" data-a="rlMore" data-i="${i}">Show all ${shown.length}</button>` : ''}
      <button class="btn primary block" data-a="rlCommit" data-i="${i}" ${sel ? '' : 'disabled'}>Import ${sel} entr${sel === 1 ? 'y' : 'ies'}</button>`}
    </div>`;
  }
  function entryRow(sess, e, i) {
    const on = !!sess.sel[e.path]; const can = !e.errors.length && !e.blocked && ['new', 'update', 'reenable'].includes(e.status);
    const tone = { new: 'moss', update: 'gold', reenable: 'gold', unchanged: '', 'unchanged-disabled': '', error: 'blood' }[e.status] || '';
    const label = { new: 'New', update: 'Update', reenable: 'Re-enable', unchanged: 'Unchanged', 'unchanged-disabled': 'Unchanged · disabled', error: 'Error' }[e.status] || e.status;
    const old = e.status === 'update' && e.itemId && e.current ? L.versions[vkey(e.itemId, e.current.version)] : null;
    const changes = old ? LC.diff(e.kind, old, e.data) : [];
    return `<details class="li" style="display:block"><summary class="row" style="gap:6px">
        ${can ? `<input type="checkbox" style="width:auto" ${on ? 'checked' : ''} data-rl-sel="${i}" data-path="${esc(e.path)}" onclick="event.stopPropagation()">` : '<span style="width:16px"></span>'}
        <b class="grow">${esc(e.name)}</b><span class="tiny mute">${LBL[e.kind]}</span>${rulesPill(e.rules)}<span class="pill ${tone}">${label}</span></summary>
      <div class="stack-s small" style="margin-top:8px">
        ${e.status === 'update' ? `<div>Library has v${e.current.version}; this becomes v${e.current.version + 1}. <b>${e.usedBy}</b> character${e.usedBy === 1 ? '' : 's'} use it and keep their version until their players accept the update.</div>` : ''}
        ${changes.length ? `<ul style="margin:0;padding-left:18px">${changes.slice(0, 15).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
        ${e.blocked ? `<div style="color:#ff8b8b">✗ ${esc(e.blocked)} — import it in the same file or first.</div>` : ''}
        ${(e.builtinDeps || []).length ? `<div class="tiny mute">Uses built-in SRD content (${e.builtinDeps.map((d) => esc(d.key === '*' ? d.parent : d.key)).join(', ')}). Import the SRD into the library to track it too.</div>` : ''}
        ${(e.missing || []).filter((d) => !d.required).map((d) => `<div style="color:var(--brass)">⚠ ${LBL[d.kind] || d.kind} "${esc(d.key)}" (${esc(d.why)}) isn't in the library.</div>`).join('')}
        ${(e.dups || []).map((x) => `<div style="color:var(--brass)">⚠ Possible duplicate of <b>${esc(x.name)}</b> (id "${esc(x.key)}")${x.inFile ? ' in this same file' : '. Use the same id to update it instead'}.</div>`).join('')}
        ${e.errors.map((x) => `<div style="color:#ff8b8b">✗ ${esc(x)}</div>`).join('')}
        ${e.warnings.slice(0, 8).map((x) => `<div style="color:var(--brass)">⚠ ${esc(x)}</div>`).join('')}
        ${e.automation && e.automation.notes && e.automation.notes.length ? `<div><b>Not automated (tracked by hand):</b><ul style="margin:4px 0 0;padding-left:18px">${e.automation.notes.slice(0, 8).map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>` : `<div class="tiny mute">${autoPill(e.automation && e.automation.level) || ''}</div>`}
      </div></details>`;
  }

  // ---------- history tab ----------
  async function loadHistory() { const r = R(); r.history = await busy(() => rpc('content_imports_list', { p_scope: r.scope, p_campaign: r.campaignId })); H.render(); }
  function tabHistory() {
    const r = R();
    if (!r.history) { loadHistory(); return '<div class="empty">Loading…</div>'; }
    if (!r.history.length) return '<div class="empty card">No imports yet.</div>';
    return `<div class="stack-s">${r.history.map((x) => `<details class="card"><summary class="row" style="gap:6px"><div class="grow"><b>${esc(x.filename || 'Import')}</b><div class="tiny mute">${when(x.createdAt)} · ${esc(x.by || '')} · ${esc((x.source || {}).name || '')}</div></div>
        ${x.status === 'rolled_back' ? '<span class="pill blood">Rolled back</span>' : '<span class="pill moss">Committed</span>'}</summary>
      <div class="small" style="margin-top:8px">${x.summary.created || 0} created · ${x.summary.updated || 0} updated · ${x.summary.unchanged || 0} unchanged${x.summary.reenabled ? ' · ' + x.summary.reenabled + ' re-enabled' : ''}</div>
      ${x.status === 'rolled_back' ? `<div class="tiny mute">Rolled back ${when(x.rolledBackAt)} by ${esc(x.rolledBackBy || '')}</div>` : ''}
      <div class="list" style="margin-top:8px">${x.items.slice(0, 200).map((it) => `<div class="li tap" data-a="rlOpen" data-id="${it.itemId}"><span class="grow small"><b>${esc(it.name)}</b> <span class="tiny mute">${LBL[it.kind] || it.kind}</span></span><span class="pill">${it.action === 'created' ? 'new v' + it.to : it.action === 'reenabled' ? 're-enabled' : 'v' + it.from + ' → v' + it.to}</span></div>`).join('')}</div>
      ${x.status === 'committed' ? `<button class="btn sm danger" style="margin-top:8px" data-a="rlRollback" data-id="${x.id}">Roll back this import</button>` : ''}</details>`).join('')}</div>`;
  }

  // ---------- checks tab ----------
  function tabChecks() {
    const items = scopeItems(); const out = [];
    const tally = {}; for (const it of items) { const a = (it.automation || {}).level || 'info'; tally[it.kind] = tally[it.kind] || { full: 0, partial: 0, manual: 0, info: 0 }; tally[it.kind][a]++; }
    const broken = [];
    for (const it of items) {
      if (!it.enabled) continue;
      const data = L.versions[vkey(it.id, it.current)]; if (!data) continue;
      const eng = data._editor ? (LC.fromEditor(it.kind, data._editor, it.key) || {}) : data;
      for (const dep of LC.depsOf({ kind: it.kind, data: eng, rules: it.rules, parent: it.parent })) {
        if (!dep.required) continue;
        const found = L.items.some((x) => x.enabled && x.kind === dep.kind && (dep.key === '*' ? x.parent === dep.parent : x.key === dep.key)) || ((window.SRD_CONTENT || {})[LC.LIST[dep.kind]] || []).some((x) => x.id === dep.key) || (dep.kind === 'option' && (window.SRD_CONTENT.optionSets || {})[dep.parent]);
        if (!found) broken.push({ it, dep });
      }
    }
    const assumed = items.filter((it) => it.rulesAssumed);
    out.push(`<div class="card stack-s"><b>Broken references</b>${broken.length ? broken.map((b) => `<div class="li tap" data-a="rlOpen" data-id="${b.it.id}"><span class="grow small"><b>${esc(b.it.name)}</b> needs ${LBL[b.dep.kind]} "${esc(b.dep.key === '*' ? b.dep.parent : b.dep.key)}" (${esc(b.dep.why)})</span><span class="pill blood">Missing</span></div>`).join('') : '<div class="small mute">None — every required reference resolves.</div>'}</div>`);
    out.push(`<div class="card stack-s"><b>Automation coverage</b><div class="small mute">How much of each type the app calculates for you. Everything else is shown with its rules text and flagged "Track by hand" on character sheets.</div>
      <div class="list">${Object.entries(tally).map(([k, t]) => `<div class="li"><span class="grow small"><b>${LC.PLURAL[k]}</b></span><span class="pill moss">${t.full} auto</span><span class="pill gold">${t.partial} partly</span><span class="pill ember">${t.manual} by hand</span><span class="pill">${t.info} text</span></div>`).join('')}</div>
      <button class="btn sm" data-a="rlStatus" data-s="manual">List entries that need manual tracking</button></div>`);
    if (assumed.length) out.push(`<div class="card stack-s"><b>Ruleset not confirmed · ${assumed.length}</b><div class="small mute">Moved from the Table Library and assumed to be 2024.</div>${assumed.map((it) => `<div class="li tap" data-a="rlOpen" data-id="${it.id}"><span class="grow small">${esc(it.name)}</span>${rulesPill(it.rules, true)}</div>`).join('')}</div>`);
    return out.join('');
  }

  // ---------- campaign ruleset settings (DM) ----------
  function viewCampRules() {
    const c = S.campaign; if (!c) return '';
    const rs = c.rulesets || ['2024'];
    const m = S.modal; const sel = m.sel || { '2024': rs.includes('2024'), '2014': rs.includes('2014'), mixed: !!c.allowMixed };
    m.sel = sel;
    const chars = (c.members || []).filter((x) => x.character);
    return H.shell('Rulesets', `<div class="stack-s"><p class="small mute" style="margin:0">Which rules characters in ${esc(c.name)} may use. New campaigns use 2024 only.</p>
      <label class="card row"><input type="checkbox" style="width:auto" ${sel['2024'] ? 'checked' : ''} data-rl-rs="2024"><span class="grow"><b>2024 rules</b><div class="small mute">The current Player's Handbook rules (SRD 5.2)</div></span></label>
      <label class="card row"><input type="checkbox" style="width:auto" ${sel['2014'] ? 'checked' : ''} data-rl-rs="2014"><span class="grow"><b>2014 rules</b><div class="small mute">Older content, as imported into the library</div></span></label>
      <label class="card row ${sel['2014'] && sel['2024'] ? '' : 'disabled'}"><input type="checkbox" style="width:auto" ${sel.mixed ? 'checked' : ''} ${sel['2014'] && sel['2024'] ? '' : 'disabled'} data-rl-rs="mixed"><span class="grow"><b>Allow mixing inside one character</b><div class="small mute">Off: each character is 2014 or 2024. On: a character may combine both (rule checks still warn about conflicts).</div></span></label>
      ${chars.length ? `<div class="section-title">Characters</div><div class="list">${chars.map((x) => `<div class="li"><span class="grow small">${esc(x.character.name)} <span class="tiny mute">${esc(x.name)}</span></span>${x.character.ruleset ? rulesPill(x.character.ruleset === 'mixed' ? 'mixed' : x.character.ruleset) : '<span class="pill gold">Not set</span>'}${x.character.rulesetReview ? '<span class="pill ember">Review</span>' : ''}</div>`).join('')}</div>` : ''}
      </div>`, '<button class="btn primary block" data-a="rlCampRulesSave">Save</button>');
  }

  // ---------- character: ruleset review, progression history ----------
  function viewRuleset(m) {
    const c = H.ch();
    const camps = (S.campaigns || []).filter((x) => x.myCharacterId === c.id);
    const allowed = camps.length ? new Set(camps.flatMap((x) => (x.rulesets || ['2024']).concat(x.allowMixed ? ['mixed'] : []))) : new Set(['2024', '2014', 'mixed']);
    const opt = (v, t, d) => `<div class="card pick row ${c.ruleset === v ? 'on' : ''} ${allowed.has(v) ? '' : 'disabled'}" ${allowed.has(v) ? `data-a="rlSetRuleset" data-v="${v}"` : ''}><div class="grow"><b>${t}</b><div class="small mute">${d}${allowed.has(v) ? '' : ' · not allowed in this character\'s campaign'}</div></div><div class="check"></div></div>`;
    return H.shell('Ruleset', `<div class="stack-s">
      ${c.rulesetReview ? `<div class="card stack-s" style="border-color:var(--ember)"><b>Please confirm</b><div class="small mute">The app couldn't tell for sure which rules ${esc(c.name || 'this character')} follows:</div><ul class="small" style="margin:0;padding-left:18px">${(c.rulesetReasons || ['Built before rulesets were tracked']).map((r) => `<li>${esc(r)}</li>`).join('')}</ul><div class="small mute">Nothing about the character changes when you confirm — this only decides which content it can pick from now on.</div></div>` : ''}
      ${opt('2024', '2024 rules', 'Backgrounds give ability increases and an origin feat; weapon mastery.')}
      ${opt('2014', '2014 rules', 'Species give ability increases; feats instead of ability increases.')}
      ${opt('mixed', 'Mixed', 'Both rulesets, where the campaign allows it.')}
    </div>`, '<button class="btn block" data-a="close">Close</button>');
  }
  function viewHistory() {
    const c = H.ch(); const ev = (c.history || []).slice().sort((a, b) => a.seq - b.seq);
    if (!ev.length) return H.shell('Progression', '<div class="empty">No history yet. Level-ups and choices are recorded from now on.</div>', '<button class="btn block" data-a="close">Close</button>', { full: true });
    const byLevel = {};
    for (const e of ev) (byLevel[e.level || 0] = byLevel[e.level || 0] || []).push(e);
    const list = (arr) => (arr && arr.length ? arr.map(esc).join(', ') : '—');
    const line = (e) => {
      switch (e.kind) {
        case 'create': return `<b>Created</b> · ${esc(e.classes.join(' / '))} · ${esc(e.species)} · ${esc(e.background)} · ${esc(e.ruleset || '')} rules`;
        case 'level': return `<b>Level up: ${esc(e.className)} ${e.clsLevel}</b> · HP ${e.hpGained >= 0 ? '+' + e.hpGained : e.hpGained} (max ${e.hpMax})${e.features && e.features.length ? '<br><span class="small">Gained: ' + list(e.features) + '</span>' : ''}`;
        case 'choice': return `<b>${esc(e.label)}</b>${e.source && e.source !== e.label ? ' <span class="tiny mute">(' + esc(e.source) + ')</span>' : ''}: ${e.from && e.from.length ? '<s class="mute">' + list(e.from) + '</s> → ' : ''}${list(e.to)}`;
        case 'subclass': return `<b>${esc(e.className)} subclass</b>: ${e.from && e.from.length ? '<s class="mute">' + list(e.from) + '</s> → ' : ''}${list(e.to)}`;
        case 'spells': return `<b>${esc(e.className)} spells</b>${e.added.length ? ': learned ' + list(e.added) : ''}${e.removed.length ? '; dropped ' + list(e.removed) : ''}`;
        case 'mastery': return `<b>Weapon Mastery</b>${e.added.length ? ': ' + list(e.added) : ''}${e.removed.length ? '; dropped ' + list(e.removed) : ''}`;
        case 'update': return `<b>Accepted rules update</b>: ${esc(e.name)} v${e.from} → v${e.to}`;
        case 'extra': return `<b>Added from the Table Library</b>: ${esc(e.name)}`;
        case 'ruleset': return `<b>Ruleset</b>: ${esc(e.from || 'not set')} → ${esc(e.to)}`;
        case 'migrate': return `<b>Tracking started</b>${e.verified === false ? ' <span class="pill ember">numbers changed — review</span>' : ' <span class="pill moss">numbers verified</span>'}<div class="small mute">Selections up to this point:</div>${snapshotHtml(e.snapshot)}`;
        default: return esc(e.kind);
      }
    };
    return H.shell('Progression', `<p class="small mute" style="margin-top:0">Every level-up and selection, in order. This record is kept even if choices change later.</p>
      ${Object.keys(byLevel).map(Number).sort((a, b) => a - b).map((lv) => `<div class="section-title">${lv ? 'Level ' + lv : 'Before level 1'}</div>
        <div class="list">${byLevel[lv].map((e) => `<div class="li" style="display:block"><div>${line(e)}</div><div class="tiny mute">${new Date(e.at).toLocaleString()}</div></div>`).join('')}</div>`).join('')}`,
      '<button class="btn block" data-a="close">Close</button>', { full: true });
  }
  function snapshotHtml(s) {
    if (!s) return '';
    const byLv = {};
    for (const c of s.choices || []) { const k = c.cls ? `${(E.DB.idx.classes[c.cls] || {}).name || c.cls} ${c.clsLevel || ''}` : 'Origin'; (byLv[k] = byLv[k] || []).push(c); }
    return `<div class="small" style="margin-top:4px">${(s.levels || []).length ? 'Levels: ' + esc(s.levels.map((l) => l.className).join(', ')) + '<br>' : ''}
      ${Object.entries(s.subclasses || {}).map(([, n]) => 'Subclass: ' + esc(n)).join('<br>')}
      ${Object.entries(byLv).map(([k, cs]) => `<div><b>${esc(k)}</b>: ${cs.map((c) => `${esc(c.label)} — ${esc((c.values || []).join(', '))}`).join('; ')}</div>`).join('')}
      ${Object.entries(s.spells || {}).map(([cls, ns]) => `<div><b>${esc((E.DB.idx.classes[cls] || {}).name || cls)} spells</b>: ${esc(ns.join(', '))}</div>`).join('')}
      ${(s.masteries || []).length ? `<div><b>Masteries</b>: ${esc(s.masteries.join(', '))}</div>` : ''}</div>`;
  }

  // ---------- sheet banners (updates, ruleset review, rule problems, manual tracking) ----------
  function sheetBanners(c, s) {
    if (!c || S.view === 'peek') return '';
    const out = [];
    const ups = updatesFor(c);
    if (ups.length) out.push(`<button class="pending-banner rl-banner" style="width:100%;text-align:left" data-a="rlUpdates"><span class="grow"><b>${ups.length} rules update${ups.length > 1 ? 's' : ''} available</b><div class="small mute">${esc(ups.slice(0, 3).map((u) => u.item.name).join(', '))}${ups.length > 3 ? '…' : ''} · review before anything changes</div></span><span class="pill gold">Review</span></button>`);
    if (c.rulesetReview) out.push(`<button class="pending-banner" style="width:100%;text-align:left" data-a="rlRuleset"><span class="grow"><b>Confirm this character's ruleset</b><div class="small mute">${esc((c.rulesetReasons || [])[0] || 'Built before rulesets were tracked')}</div></span><span class="pill ember">Review</span></button>`);
    if (s && s.problems && s.problems.length) out.push(`<div class="card stack-s" style="border-color:#c2554a"><b>Rule check</b>${s.problems.map((p) => `<div class="small">⚠ ${esc(p)}</div>`).join('')}</div>`);
    return out.join('');
  }
  function manualCard(s) {
    if (!s || !s.manual || !s.manual.length) return '';
    return `<details class="card"><summary class="row"><b class="grow">Track by hand · ${s.manual.length}</b><span class="small mute">not automated</span></summary>
      <p class="small mute">These mechanics are shown with their rules but the app doesn't calculate them, so apply them yourself.</p>
      <div class="list">${s.manual.map((m) => `<div class="li" style="display:block"><div class="row"><b class="grow">${esc(m.name)}</b><span class="tiny mute">${esc(m.source || '')}</span></div><ul class="small" style="margin:4px 0 0;padding-left:18px">${m.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>`).join('')}</div>
      ${s.reminders && s.reminders.length ? `<div class="section-title">Reminders</div>${s.reminders.map((r) => `<div class="small">• ${esc(r.text)} <span class="tiny mute">${esc(r.source)}</span></div>`).join('')}` : ''}</details>`;
  }

  // ---------- level-up preview ----------
  function levelUpPreview(c, s, cls, hpRoll) {
    const next = JSON.parse(JSON.stringify(c));
    next.levels.push(cls); next.hpRolls[next.levels.length - 1] = hpRoll || ((E.DB.idx.classes[cls] || { hitDie: 8 }).hitDie / 2 + 1);
    const t = E.compute(next);
    const k = t.classes.find((x) => x.id === cls);
    const gained = t.features.filter((f) => f.cls === cls && f.level === (k ? k.level : 0) && !f.sub);
    const newPending = t.pending.filter((p) => !s.pending.some((q) => q.key === p.key));
    const rows = [];
    const num = (label, a, b) => { if (a !== b) rows.push(`<span class="k">${label}</span><span>${a} → <b>${b}</b></span>`); };
    num('Max HP', s.hpMax, t.hpMax); num('Proficiency', E.sign(s.pb), E.sign(t.pb));
    num('Spell slots', s.slots.join('/') || '—', t.slots.join('/') || '—');
    if (s.pact || t.pact) num('Pact slots', s.pact ? `${s.pact.count}×${s.pact.level}` : '—', t.pact ? `${t.pact.count}×${t.pact.level}` : '—');
    for (const kk of t.casting) { const o = s.casting.find((x) => x.cls === kk.cls) || { cantripsMax: 0, preparedMax: 0 }; num(`${kk.name} cantrips`, o.cantripsMax, kk.cantripsMax); num(`${kk.name} prepared`, o.preparedMax, kk.preparedMax); }
    const ra = Object.fromEntries(s.resources.map((r) => [r.name, r.max]));
    for (const r of t.resources) if (ra[r.name] !== r.max) rows.push(`<span class="k">${esc(r.name)}</span><span>${ra[r.name] ?? '—'} → <b>${r.max}</b></span>`);
    const ca = Object.fromEntries(s.columns.map((x) => [x.name, x.value])); for (const col of t.columns) if (ca[col.name] !== col.value) rows.push(`<span class="k">${esc(col.name)}</span><span>${esc(String(ca[col.name] ?? '—'))} → <b>${esc(String(col.value))}</b></span>`);
    num('Weapon masteries', s.masteryMax, t.masteryMax);
    const flagged = gained.filter((f) => ['manual', 'partial'].includes(LC.featureAutomation(f).level));
    return `<div class="card stack-s" style="border-color:var(--brass)"><b>What you'll get at level ${t.total}</b>
      ${rows.length ? `<div class="kv small">${rows.join('')}</div>` : ''}
      <div class="tiny mute" style="text-transform:uppercase;letter-spacing:.08em">New features</div>
      ${gained.length ? gained.map((f) => `<div class="small"><b>${esc(f.name)}</b> ${autoPill(LC.featureAutomation(f).level)}<div class="mute clamp">${esc(H.plain(f.desc || ''))}</div></div>`).join('') : '<div class="small mute">No new features, but your numbers may grow.</div>'}
      ${newPending.length ? `<div class="tiny mute" style="text-transform:uppercase;letter-spacing:.08em">Choices you'll make</div><div class="chips">${newPending.map((p) => `<span class="pill ember">${esc(p.def.label || p.source || 'Choice')}</span>`).join('')}</div>` : ''}
      ${flagged.length ? `<div class="tiny mute">${flagged.length} of these need some tracking by hand. You'll see them under "Track by hand".</div>` : ''}
      ${(c.history || []).some((e) => e.kind === 'level' || e.kind === 'migrate') ? '<button class="btn sm" data-a="rlHistory">See earlier level-ups</button>' : ''}</div>`;
  }

  // ---------- builder: ruleset for a new character ----------
  function rulesetPicker(c) {
    const any14 = L.items.some((it) => it.rules === '2014' && it.enabled) || (S.campaigns || []).some((x) => (x.rulesets || []).includes('2014'));
    if (!any14 && (!c.ruleset || c.ruleset === '2024')) return '';
    const mixedOk = (S.campaigns || []).some((x) => x.allowMixed);
    const cur = c.ruleset || '2024';
    return `<div class="card stack-s"><div class="row"><b class="grow">Ruleset</b>${rulesPill(cur === 'mixed' ? 'mixed' : cur)}</div>
      <div class="seg">${[['2024', '2024'], ['2014', '2014']].concat(mixedOk ? [['mixed', 'Mixed']] : []).map(([v, n]) => `<button class="${cur === v ? 'on' : ''}" data-a="rlBuildRules" data-v="${v}">${n}</button>`).join('')}</div>
      <div class="tiny mute">Only content for this ruleset is offered. Pick before choosing a class.</div></div>`;
  }

  // ------------------------------------------------------------------
  // Modal + view routing, actions
  // ------------------------------------------------------------------
  function modal(m) {
    switch (m.type) {
      case 'rlItem': return viewItem(m);
      case 'rlUpdates': return viewUpdates(m);
      case 'rlPicker': return viewPicker(m);
      case 'rlCampRules': return viewCampRules(m);
      case 'rlRuleset': return viewRuleset(m);
      case 'rlHistory': return viewHistory(m);
      case 'rlCompare': return H.shell(`${esc(m.name)}: v${m.v} vs v${m.cur}`, `<ul class="small" style="padding-left:18px">${m.changes.map((x) => `<li>${esc(x)}</li>`).join('') || '<li>No differences</li>'}</ul>`, '<button class="btn block" data-a="rlBackItem">Back</button>');
    }
    return '';
  }
  function openCampaignLibrary(campaignId) { S.rules = { tab: 'library', scope: 'campaign', campaignId, q: '', kind: '', rules: '', status: '', source: '' }; S.prevView = S.view; S.view = 'rules'; window.scrollTo(0, 0); H.render(); refresh(); }
  function openSiteLibrary() { S.rules = { tab: 'library', scope: 'site', campaignId: null, q: '', kind: '', rules: '', status: '', source: '' }; S.prevView = S.view; S.view = 'rules'; S.modal = null; window.scrollTo(0, 0); H.render(); refresh(); }

  Object.assign(A, {
    rlBack: () => { S.view = S.rules && S.rules.scope === 'campaign' ? 'campaign' : 'home'; H.render(); },
    rlTab: (d) => { R().tab = d.t; if (d.t === 'history') R().history = null; H.render(); },
    rlShowAll: (d) => { R().showAll = d.k; H.render(); },
    rlStatus: (d) => { const r = R(); r.tab = 'library'; r.status = d.s; H.render(); },
    rlOpen: (d) => openItem(d.id),
    rlBackItem: () => openItem(S.modal.id),
    rlToggle: (d) => {
      const on = d.on === '1'; const it = L.byId[d.id];
      const go = async () => { const r = await busy(() => rpc('content_set_enabled', { p_items: [d.id], p_enabled: on })); if (r) { await refresh(); openItem(d.id); flash(on ? 'Enabled.' : 'Disabled. Characters already using it keep working.'); } };
      if (on) return go();
      H.askConfirm(`Disable ${it ? it.name : 'this entry'}?`, 'It disappears from character creation and level-up. Characters already using it keep it and keep working.', 'Disable', go);
    },
    rlMakeCurrent: (d) => H.askConfirm(`Make v${d.v} the current version?`, 'New picks get this version. Characters on other versions are offered it as an update and can review it first.', 'Make current', async () => { const r = await busy(() => rpc('content_set_current', { p_item: d.id, p_version: Number(d.v) })); if (r) { await refresh(); openItem(d.id); } }),
    rlCompare: async (d) => {
      const it = L.byId[d.id]; await busy(() => ensureVersions([[d.id, Number(d.v)], [d.id, it.current]]));
      const a = L.versions[vkey(d.id, Number(d.v))]; const b = L.versions[vkey(d.id, it.current)];
      H.openModal({ type: 'rlCompare', id: d.id, name: it.name, v: d.v, cur: it.current, changes: LC.diff(it.kind, a, b) });
    },
    rlConfirm: async (d) => { const r = await busy(() => rpc('content_set_rules_info', { p_item: d.id, p_compatible: d.c ? [d.c] : [], p_confirm: true })); if (r) { await refresh(); openItem(d.id); flash('Ruleset confirmed.'); } },
    rlExport: (d) => {
      const it = L.byId[d.id]; const data = L.versions[vkey(d.id, it.current)];
      const src = L.sources[it.sourceId] || {};
      const env = { format: 'owlbear-content', formatVersion: 1, rules: it.rules, source: { key: src.key, name: src.name, kind: src.kind, publisher: src.publisher, license: src.license, attribution: src.attribution, url: src.url, version: src.version }, content: {} };
      const list = LC.LIST[it.kind];
      const x = Object.assign({}, data); if (it.compatible && it.compatible.length) x.compatible = it.compatible;
      if (it.kind === 'option') env.content.optionSets = { [it.parent]: [x] }; else env.content[list] = [x];
      const blob = new Blob([JSON.stringify(env, null, 2)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${it.key}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    },
    rlEditHand: (d) => editHandMade(d.id),
    rlNew: () => { const r = R(); H.openModal({ type: 'custom', target: 'library', scope: r.scope, campaignId: r.campaignId, campaignName: campName(r.campaignId), d: H.newDraft('feature', '', '') }); },
    rlSeedSrd: async () => {
      const r = R(); r.tab = 'import';
      const sess = Object.assign(LC.prepare(LC.packToImport(window.SRD_CONTENT, LC.SRD_SOURCE, 'SRD 5.2 (built in)')), { name: 'SRD 5.2 (built in)', status: 'parsed', sel: {} });
      r.sessions = [sess].concat(r.sessions || []); H.render();
      await busy(() => previewSession(sess)); H.render();
    },
    rlImportPack: (d) => {
      const data = d.i === 'site' ? S.sitePack : (S.localPacks[Number(d.i)] || {}).data; if (!data) return;
      const name = d.i === 'site' ? 'data/content.json' : S.localPacks[Number(d.i)].name;
      openSiteLibrary(); const r = R(); r.tab = 'import';
      r.sessions = [session(data, name)].concat(r.sessions || []); H.render();
    },
    rlPaste: async () => {
      const r = R(); const el = document.getElementById('rlPaste'); let json;
      try { json = JSON.parse(el.value); } catch (e) { return flash('That isn\'t valid JSON: ' + e.message); }
      r.sessions = [session(json, 'Pasted JSON')].concat(r.sessions || []); H.render();
    },
    rlPreview: async (d) => { const sess = R().sessions[Number(d.i)]; await busy(() => previewSession(sess)); H.render(); },
    rlFilter: (d) => { R().sessions[Number(d.i)].filter = d.f; H.render(); },
    rlMore: (d) => { R().sessions[Number(d.i)].more = true; H.render(); },
    rlCommit: (d) => {
      const sess = R().sessions[Number(d.i)]; const n = sess.entries.filter((e) => sess.sel[e.path]).length;
      const upd = sess.entries.filter((e) => sess.sel[e.path] && e.status === 'update');
      const used = upd.reduce((t, e) => t + (e.usedBy || 0), 0);
      H.askConfirm(`Import ${n} entr${n === 1 ? 'y' : 'ies'}?`, upd.length ? `${upd.length} update${upd.length > 1 ? 's' : ''} become new versions. ${used ? used + ' character uses are affected only after their players accept the update.' : 'No characters use them yet.'} You can roll this import back from History.` : 'You can roll this import back from History.', 'Import', () => commitSession(sess));
    },
    rlRollback: (d) => H.askConfirm('Roll back this import?', 'Entries it created are disabled and entries it updated go back to their previous version. Nothing is deleted, and characters keep the versions they use.', 'Roll back', async () => {
      const r = await busy(() => rpc('content_import_rollback', { p_import: d.id })); if (!r) return;
      R().history = null; await refresh(); flash(`Rolled back ${r.reverted} entr${r.reverted === 1 ? 'y' : 'ies'}.`); H.render();
    }),
    rlUpdates: () => openUpdates(),
    rlUpAccept: (d) => { const c = H.ch(); acceptUpdate(c, d.id); H.save(); H.render(); flash('Update accepted.'); },
    rlUpAll: () => { const c = H.ch(); for (const u of updatesFor(c)) acceptUpdate(c, u.id); H.save(); S.modal = null; H.render(); flash('Updates accepted.'); },
    rlUpLater: (d) => { const c = H.ch(); c.contentDismissed = c.contentDismissed || {}; c.contentDismissed[d.id] = L.byId[d.id].current; H.save(); if (!updatesFor(c).length) S.modal = null; H.render(); },
    rlRuleset: () => H.openModal({ type: 'rlRuleset' }),
    rlSetRuleset: (d) => { const c = H.ch(); const from = c.ruleset || null; c.ruleset = d.v; c.rulesetReview = false; delete c.rulesetReasons; addEvent(c, { kind: 'ruleset', from, to: d.v }); H.save(); S.modal = null; H.render(); flash('Ruleset set to ' + d.v + '.'); },
    rlBuildRules: (d) => { const c = H.ch(); if ((c.levels || []).length && c.ruleset !== d.v) { c.levels = []; c.subclasses = {}; c.spells = {}; } c.ruleset = d.v; H.save(); H.render(); },
    rlHistory: () => { recordChoices(H.ch(), 'sheet'); H.openModal({ type: 'rlHistory' }); },
    rlPick: () => openPicker(),
    rlAdd: (d) => addExtras([d.id]),
    rlAddGroup: (d) => { const c = H.ch(); addExtras(extras(c).filter((it) => ((L.versions[vkey(it.id, it.current)]._editor || {}).source || 'Other') === d.g).map((it) => it.id)); },
    rlCampRules: () => H.openModal({ type: 'rlCampRules' }),
    rlCampRulesSave: async () => {
      const m = S.modal; const rs = ['2014', '2024'].filter((x) => m.sel[x]);
      const c = await busy(() => rpc('campaign_set_rulesets', { p_campaign: S.campaign.id, p_rulesets: rs, p_allow_mixed: !!m.sel.mixed }));
      if (c) { S.campaign = c; const k = (S.campaigns || []).find((x) => x.id === c.id); if (k) { k.rulesets = c.rulesets; k.allowMixed = c.allowMixed; } S.modal = null; H.render(); flash('Rulesets saved.'); }
    },
    rlSite: () => openSiteLibrary(),
  });

  // inputs specific to the library screens
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.rlQ) { R().q = t.value; clearTimeout(R()._qt); R()._qt = setTimeout(() => H.render(), 250); }
    if (t.dataset.rlF) { R()[t.dataset.rlF] = t.value; H.render(); }
    if (t.dataset.rlSel) { const sess = R().sessions[Number(t.dataset.rlSel)]; sess.sel[t.dataset.path] = t.checked; H.render(); }
    if (t.dataset.rlRs && S.modal && S.modal.sel) { S.modal.sel[t.dataset.rlRs] = t.checked; if (!(S.modal.sel['2014'] && S.modal.sel['2024'])) S.modal.sel.mixed = false; H.render(); }
  });
  async function onFile(kind, files) {
    if (kind !== 'rlImport') return false;
    const r = R(); const got = await readFiles([...files]);
    r.sessions = got.concat(r.sessions || []); r.tab = 'import'; H.render();
    return true;
  }

  window.Library = {
    boot, refresh, signOut, apply, migrate, migrateAll, beforeSave, usedItems, updatesFor, recordChoices, recordLevel, recordCreate, addEvent,
    noteChange, flushAll, startTracking, viewRules, modal, sheetBanners, manualCard, levelUpPreview, rulesetPicker, openPicker, extrasCount, countFor, saveHandMade, editHandMade,
    openCampaignLibrary, openSiteLibrary, onFile, state: L, ensureVersions, hasSrd,
  };
})();
