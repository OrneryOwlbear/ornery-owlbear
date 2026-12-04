// Browser stand-in for supabase-js v2 — same method names & return shapes the app uses.
(function () {
  function createClient(url) {
    const base = url.replace(/\/$/, '');
    const KEY = 'mock.session';
    let session = null; try { session = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
    const listeners = [];
    const emit = (ev) => listeners.forEach((cb) => setTimeout(() => cb(ev, session), 0));
    const post = async (path, b, auth) => {
      const r = await fetch(base + path, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, auth && session ? { authorization: 'Bearer ' + session.access_token } : {}), body: JSON.stringify(b || {}) });
      return r.json();
    };
    const auth = {
      async getSession() { return { data: { session }, error: null }; },
      onAuthStateChange(cb) { listeners.push(cb); setTimeout(() => cb('INITIAL_SESSION', session), 0); return { data: { subscription: { unsubscribe() {} } } }; },
      async signInWithPassword({ email, password }) { const j = await post('/mock/auth/signin', { email, password }); if (j.error) return { data: {}, error: j.error }; session = j.session; localStorage.setItem(KEY, JSON.stringify(session)); emit('SIGNED_IN'); restartRealtime(); return { data: { user: j.user, session }, error: null }; },
      async signUp({ email, password, options }) { const j = await post('/mock/auth/signup', { email, password, name: options && options.data && options.data.display_name }); if (j.error) return { data: {}, error: j.error }; session = j.session; localStorage.setItem(KEY, JSON.stringify(session)); emit('SIGNED_IN'); restartRealtime(); return { data: { user: j.user, session }, error: null }; },
      async signOut() { session = null; localStorage.removeItem(KEY); emit('SIGNED_OUT'); return { error: null }; },
      async resetPasswordForEmail() { return { data: {}, error: null }; },
      async updateUser() { return { data: { user: session && session.user }, error: null }; },
    };
    async function rpc(name, args) { const j = await post('/mock/rpc/' + name, args, true); return j.error ? { data: null, error: j.error } : { data: j.data, error: null }; }

    // realtime over one SSE stream
    const rtKey = 'rt' + Math.random().toString(36).slice(2);
    let es = null; const channels = new Set(); let subId = 0;
    function restartRealtime() {
      if (es) es.close();
      if (!session) return;
      es = new EventSource(base + '/mock/realtime?key=' + rtKey + '&uid=' + session.access_token);
      es.onmessage = (m) => { const d = JSON.parse(m.data); for (const ch of channels) for (const s of ch.subs) if (s.id === d.sub) s.cb(d.payload); };
      es.onopen = () => sync();
    }
    function sync() { if (!session) return; const subs = []; for (const ch of channels) for (const s of ch.subs) subs.push({ id: s.id, table: s.spec.table, event: s.spec.event || '*', filter: s.spec.filter || null }); post('/mock/realtime/subs', { key: rtKey, uid: session.access_token, subs }); }
    function channel(name) {
      const ch = { name, subs: [],
        on(type, spec, cb) { ch.subs.push({ id: ++subId, spec, cb }); return ch; },
        subscribe(cb) { channels.add(ch); if (!es) restartRealtime(); sync(); setTimeout(() => cb && cb('SUBSCRIBED'), 30); return ch; } };
      return ch;
    }
    function removeChannel(ch) { channels.delete(ch); sync(); return Promise.resolve('ok'); }
    if (session) setTimeout(restartRealtime, 0);
    return { auth, rpc, channel, removeChannel };
  }
  window.supabase = { createClient };
})();
