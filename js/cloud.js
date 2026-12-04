/* =====================================================================
   Cloud — Supabase accounts, character sync and realtime.
   If js/config.js has no Supabase keys, everything stays on the device.
   ===================================================================== */
(function () {
  const cfg = window.HS_CONFIG || {};
  const LS = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }, del(k) { try { localStorage.removeItem(k); } catch (e) {} } };
  const configured = !!(cfg.supabaseUrl && cfg.supabaseAnonKey);
  let sb = null;
  const listeners = {};
  const emit = (ev, ...a) => (listeners[ev] || []).forEach((fn) => { try { fn(...a); } catch (e) { console.error(e); } });

  const C = {
    configured, available: false, user: null, profile: null, status: 'idle', // idle | saving | saved | offline | error
    on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
  };

  function friendly(err) {
    const m = (err && (err.message || err.error_description || err.msg)) || String(err || 'Something went wrong');
    if (/Failed to fetch|NetworkError|Load failed|network/i.test(m)) return 'You\'re offline — changes will sync when you reconnect.';
    if (/Invalid login credentials/i.test(m)) return 'That email and password don\'t match.';
    if (/Email not confirmed/i.test(m)) return 'Check your inbox and confirm your email first.';
    if (/User already registered/i.test(m)) return 'There\'s already an account with that email — sign in instead.';
    if (/JWT|token is expired|not authenticated|sign in/i.test(m)) return 'Your session expired. Please sign in again.';
    if (/Signups not allowed|signup.*disabled/i.test(m)) return 'New sign-ups are turned off. Ask your DM to invite you.';
    return m.replace(/^.*?ERROR:\s*/, '');
  }
  C.friendly = friendly;

  // ------------------------------------------------------------------
  // Auth
  // ------------------------------------------------------------------
  C.init = async function () {
    if (!configured) return false;
    if (!window.supabase || !window.supabase.createClient) { console.warn('Supabase library failed to load'); return false; }
    sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    C.available = true; C.sb = sb;
    sb.auth.onAuthStateChange((event, session) => {
      const prev = C.user && C.user.id;
      C.user = session ? session.user : null;
      if (event === 'PASSWORD_RECOVERY') emit('recovery');
      if ((C.user && C.user.id) !== prev) emit('auth', event);
    });
    const { data } = await sb.auth.getSession();
    C.user = data && data.session ? data.session.user : null;
    return true;
  };
  C.signIn = async (email, password) => { const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password }); if (error) throw new Error(friendly(error)); };
  C.signUp = async (email, password, displayName) => {
    const { data, error } = await sb.auth.signUp({ email: email.trim(), password, options: { data: { display_name: displayName }, emailRedirectTo: location.origin + location.pathname } });
    if (error) throw new Error(friendly(error));
    return { needsConfirm: !data.session };
  };
  C.resetPassword = async (email) => { const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.origin + location.pathname }); if (error) throw new Error(friendly(error)); };
  C.updatePassword = async (password) => { const { error } = await sb.auth.updateUser({ password }); if (error) throw new Error(friendly(error)); };
  C.signOut = async () => { await flushAll(); unsubscribeAll(); try { await sb.auth.signOut(); } catch (e) {} C.user = null; C.profile = null; };

  C.rpc = async function (name, args) {
    if (!sb) throw new Error('Accounts aren\'t set up on this site.');
    const { data, error } = await sb.rpc(name, args || {});
    if (error) throw new Error(friendly(error));
    return data;
  };
  C.loadProfile = async () => { C.profile = await C.rpc('me'); emit('profile', C.profile); return C.profile; };

  // ------------------------------------------------------------------
  // Characters: full JSON in `data`; HP + Inspiration are live columns
  // ------------------------------------------------------------------
  const cacheKey = () => 'hs.cloud.' + (C.user ? C.user.id : 'x') + '.chars';
  C.cachedCharacters = () => LS.get(cacheKey(), []);
  C.cache = (chars) => LS.set(cacheKey(), chars);

  function fromRow(row) {
    const c = Object.assign({}, row.data || {});
    c.id = row.id; c.name = row.name || c.name || '';
    c.hp = Object.assign({ current: null, temp: 0 }, c.hp || {});
    if (row.hp != null) c.hp.current = row.hp;
    c.hp.temp = row.hpTemp || 0;
    c.inspiration = Number(row.inspiration || 0);
    c._live = { hp: row.hp, hpTemp: row.hpTemp || 0 };
    c._saved = row.updatedAt;
    return c;
  }
  C.fromRow = fromRow;
  C.loadCharacters = async () => { const rows = await C.rpc('my_characters'); return rows.map(fromRow); };

  function strip(c) { const o = {}; for (const k of Object.keys(c)) if (k[0] !== '_') o[k] = c[k]; return o; }
  function statsOf(c) {
    const E = window.Engine; let s;
    try { s = E.compute(c); } catch (e) { return {}; }
    const cls = s.classes.map((k) => ({ id: k.id, name: k.def ? k.def.name : k.id, level: k.level, subclass: k.subclass && k.def ? ((k.def.subclasses || []).find((x) => x.id === k.subclass) || {}).name : null }));
    return {
      summary: [s.total ? 'Level ' + s.total : '', s.species && s.species.name, cls.map((k) => k.name + (s.classes.length > 1 ? ' ' + k.level : '')).join(' / ')].filter(Boolean).join(' '),
      level: s.total, classes: cls, species: s.species ? s.species.name : null,
      hpMax: s.hpMax, hpCurrent: s.hpCurrent, hpTemp: s.tempHp, ac: s.ac, init: s.initiative, speed: s.speed, pb: s.pb,
      pp: s.passive.perception, pi: s.passive.insight, pinv: s.passive.investigation,
      spellDc: s.casting[0] ? s.casting[0].dc : null, spellAtk: s.casting[0] ? s.casting[0].attack : null,
      conditions: c.conditions || [], exhaustion: c.exhaustion || 0,
      scores: s.scores, saves: Object.fromEntries(Object.entries(s.saves).map(([k, v]) => [k, v.total])),
    };
  }
  C.statsOf = statsOf;

  const timers = {}; const pending = new Map(); let retryTimer = null;
  C.queueSave = (c) => {
    if (!sb || !C.user || !c) return;
    pending.set(c.id, c);
    clearTimeout(timers[c.id]);
    timers[c.id] = setTimeout(() => saveNow(c.id), 700);
    setStatus('saving');
  };
  async function saveNow(id) {
    const c = pending.get(id); if (!c) return;
    pending.delete(id);
    try {
      const st = statsOf(c);
      const saved = await C.rpc('save_character', { p_id: c.id, p_name: c.name || '', p_data: strip(c), p_stats: st });
      if (saved && saved.updatedAt) c._saved = saved.updatedAt;
      const live = c._live || {};
      if (st.hpCurrent !== live.hp || (st.hpTemp || 0) !== (live.hpTemp || 0)) {
        const r = await C.rpc('set_character_hp', { p_id: c.id, p_hp: st.hpCurrent, p_temp: st.hpTemp || 0 });
        c._live = { hp: r.hp, hpTemp: r.hpTemp };
      }
      if (!pending.size) setStatus('saved');
    } catch (e) {
      const msg = e.message || '';
      if (/offline/i.test(msg)) { pending.set(id, c); setStatus('offline'); scheduleRetry(); }
      else { setStatus('error', msg); emit('saveError', msg, c); }
    }
  }
  async function flushAll() { const ids = [...pending.keys()]; for (const id of ids) { clearTimeout(timers[id]); await saveNow(id); } }
  C.flush = flushAll;
  function scheduleRetry() { clearTimeout(retryTimer); retryTimer = setTimeout(flushAll, 15000); }
  addEventListener('online', () => flushAll());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAll(); });
  addEventListener('pagehide', () => flushAll());
  function setStatus(s, msg) { C.status = s; C.statusMsg = msg || ''; emit('status', s, msg); }

  C.isPending = (id) => pending.has(id);
  C.deleteCharacter = (id) => { pending.delete(id); return C.rpc('delete_character', { p_id: id }); };

  // ------------------------------------------------------------------
  // Realtime
  // ------------------------------------------------------------------
  const channels = new Map();
  function sub(name, specs, onStatus) {
    if (!sb) return () => {};
    if (channels.has(name)) { sb.removeChannel(channels.get(name)); channels.delete(name); }
    let ch = sb.channel(name);
    for (const [spec, fn] of specs) ch = ch.on('postgres_changes', Object.assign({ schema: 'public' }, spec), (payload) => { try { fn(payload); } catch (e) { console.error(e); } });
    ch.subscribe((status) => { C.realtime = status; if (onStatus) onStatus(status); emit('realtime', name, status); });
    channels.set(name, ch);
    return () => { if (channels.get(name) === ch) { sb.removeChannel(ch); channels.delete(name); } };
  }
  C.subscribe = sub;
  function unsubscribeAll() { for (const ch of channels.values()) try { sb.removeChannel(ch); } catch (e) {} channels.clear(); }
  C.unsubscribeAll = unsubscribeAll;

  window.Cloud = C;
})();
