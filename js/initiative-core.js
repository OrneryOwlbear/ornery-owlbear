/* =====================================================================
   Initiative room logic, shared by the browser (local mode), the
   Netlify Function and the local dev server. No DOM, no I/O.
   ===================================================================== */
(function (root) {
  const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const rid = (n = 8) => Array.from({ length: n }, () => 'abcdefghijkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 32)]).join('');
  const d20 = () => 1 + Math.floor(Math.random() * 20);

  // "7", "2d6+2", "3d8 + 4" -> number
  function rollHp(expr) {
    const str = String(expr == null ? '' : expr).replace(/\s/g, '');
    if (!str) return null;
    if (/^\d+$/.test(str)) return Number(str);
    const m = str.match(/^(\d*)d(\d+)([+-]\d+)?$/i);
    if (!m) return null;
    let t = Number(m[3] || 0);
    for (let i = 0; i < Math.min(Number(m[1] || 1), 100); i++) t += 1 + Math.floor(Math.random() * Number(m[2]));
    return Math.max(1, t);
  }
  function setHp(e, hp, max, temp) {
    if (max !== undefined && max !== null) e.maxHp = num(max, 0, 9999);
    if (hp !== undefined && hp !== null) e.hp = num(hp, 0, 9999);
    if (temp !== undefined && temp !== null) e.tempHp = num(temp, 0, 999) || 0;
    if (e.maxHp != null && e.hp != null && e.hp > e.maxHp) e.hp = e.maxHp;
  }

  function newCode() { return Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join(''); }

  function newRoom(code) {
    return { code, dmKey: rid(16), created: Date.now(), updated: Date.now(), v: 1, started: false, round: 0, turnId: null, entries: [], log: [] };
  }

  // Higher initiative first; ties: higher bonus, then player characters, then name
  function cmp(a, b) {
    const ai = a.init == null ? -999 : a.init, bi = b.init == null ? -999 : b.init;
    return bi - ai || (b.bonus || 0) - (a.bonus || 0) || (a.kind === 'pc' ? -1 : 0) - (b.kind === 'pc' ? -1 : 0) || String(a.name).localeCompare(String(b.name));
  }
  function sortAll(s) { s.entries.sort(cmp); }
  // Insert one entry at its sorted position without disturbing manual order of the rest
  function place(s, e) {
    s.entries = s.entries.filter((x) => x.id !== e.id);
    let i = s.entries.findIndex((x) => cmp(e, x) < 0);
    if (i < 0) i = s.entries.length;
    s.entries.splice(i, 0, e);
  }
  const active = (s) => s.entries.filter((e) => !e.out);

  function advance(s, dir) {
    const list = active(s);
    if (!list.length) { s.turnId = null; return; }
    let i = list.findIndex((e) => e.id === s.turnId);
    if (i < 0) {
      // current one was removed/knocked out: find next in full order
      const full = s.entries; const j = full.findIndex((e) => e.id === s.turnId);
      const after = j >= 0 ? full.slice(j + 1).find((e) => !e.out) : null;
      s.turnId = (after || list[0]).id; if (!after) s.round++;
      return;
    }
    i += dir;
    if (i >= list.length) { i = 0; s.round++; }
    if (i < 0) { i = list.length - 1; s.round = Math.max(1, s.round - 1); }
    s.turnId = list[i].id;
  }

  function current(s) { return s.entries.find((e) => e.id === s.turnId) || null; }
  function onDeck(s) {
    const list = active(s); if (list.length < 2) return null;
    const i = list.findIndex((e) => e.id === s.turnId);
    return i < 0 ? null : list[(i + 1) % list.length];
  }

  const clean = (str, max = 40) => String(str == null ? '' : str).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);
  const num = (n, lo = -50, hi = 99) => { const x = Math.round(Number(n)); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : null; };

  /**
   * Apply an operation. `who` = { dm: bool, clientId }.
   * Mutates and returns the state. Throws Error with a friendly message on bad ops.
   */
  function apply(s, op, who) {
    const dmOnly = () => { if (!who.dm) throw new Error('Only the DM can do that.'); };
    const find = (id) => { const e = s.entries.find((x) => x.id === id); if (!e) throw new Error('That combatant is gone.'); return e; };
    const curName = () => (current(s) || {}).name;
    switch (op.type) {
      case 'join': {
        if (!who.clientId) throw new Error('Missing player id.');
        if (s.entries.filter((e) => e.owner).length >= 12 && !s.entries.find((e) => e.owner === who.clientId)) throw new Error('This room is full.');
        let e = s.entries.find((x) => x.owner === who.clientId);
        if (!e) { e = { id: rid(), owner: who.clientId, kind: 'pc', init: null, out: false }; s.entries.push(e); }
        e.name = clean(op.name) || 'Player'; e.bonus = num(op.bonus, -10, 30) || 0; e.ac = num(op.ac, 0, 50); e.charId = clean(op.charId, 30);
        if (op.maxHp != null) setHp(e, op.hp, op.maxHp, op.tempHp);
        if (s.started && e.init != null) place(s, e);
        break;
      }
      case 'myHp': {
        const e = s.entries.find((x) => x.owner === who.clientId);
        if (!e) throw new Error('Join the room first.');
        setHp(e, op.hp, op.maxHp, op.tempHp); if (op.ac != null) e.ac = num(op.ac, 0, 50);
        break;
      }
      case 'hp': {
        dmOnly(); const e = find(op.id);
        if (op.max != null) { setHp(e, e.hp == null ? op.max : e.hp, op.max); if (e.hp == null) e.hp = e.maxHp; }
        if (op.set != null) setHp(e, op.set);
        const cur = e.hp == null ? (e.maxHp || 0) : e.hp; let temp = e.tempHp || 0;
        if (op.dmg) { const d = num(op.dmg, 0, 9999); const fromTemp = Math.min(temp, d); temp -= fromTemp; e.hp = Math.max(0, cur - (d - fromTemp)); e.tempHp = temp; }
        if (op.heal) { e.hp = Math.min(e.maxHp || 9999, cur + num(op.heal, 0, 9999)); }
        if (op.temp) e.tempHp = Math.max(temp, num(op.temp, 0, 999));
        if (e.kind === 'enemy' && e.hp === 0 && !e.out) { e.out = true; if (s.turnId === e.id) advance(s, 1); s.log.unshift(`${e.name} drops`); }
        else if (e.kind === 'enemy' && e.out && e.hp > 0 && op.heal) e.out = false;
        if (e.owner) { e.hpRev = (e.hpRev || 0) + 1; }
        break;
      }
      case 'leave': { s.entries = s.entries.filter((e) => e.owner !== who.clientId); if (s.turnId && !s.entries.find((e) => e.id === s.turnId)) advance(s, 1); break; }
      case 'setInit': {
        const e = op.id ? find(op.id) : s.entries.find((x) => x.owner === who.clientId);
        if (!e) throw new Error('Join the room first.');
        if (!who.dm && e.owner !== who.clientId) throw new Error('You can only set your own initiative.');
        e.init = num(op.init);
        if (s.started) place(s, e);
        break;
      }
      case 'addEnemies': {
        dmOnly();
        const n = Math.min(20, Math.max(1, num(op.count, 1, 20) || 1));
        const base = clean(op.name) || 'Enemy';
        const bonus = num(op.bonus, -10, 30) || 0;
        const existing = s.entries.filter((e) => e.name === base || e.name.startsWith(base + ' ')).length;
        // one roll for a group (as the DMG suggests), or set value
        const groupInit = op.init != null && op.init !== '' ? num(op.init) : op.roll ? d20() + bonus : null;
        for (let i = 0; i < n; i++) {
          const e = { id: rid(), owner: null, kind: op.pc ? 'pc' : 'enemy', name: n > 1 || existing ? `${base} ${existing + i + 1}` : base, bonus, init: groupInit, out: false };
          const hp = rollHp(op.hp); if (hp != null) { e.maxHp = hp; e.hp = hp; e.tempHp = 0; }
          if (op.ac != null && op.ac !== '') e.ac = num(op.ac, 0, 50);
          if (s.started) place(s, e); else s.entries.push(e);
        }
        break;
      }
      case 'update': {
        dmOnly(); const e = find(op.id);
        if (op.name !== undefined) e.name = clean(op.name) || e.name;
        if (op.out !== undefined) { e.out = !!op.out; if (e.out && s.turnId === e.id) advance(s, 1); }
        if (op.init !== undefined) { e.init = num(op.init); if (s.started) place(s, e); }
        break;
      }
      case 'remove': {
        dmOnly(); const wasTurn = s.turnId === op.id;
        if (wasTurn) advance(s, 1);
        s.entries = s.entries.filter((e) => e.id !== op.id);
        if (!s.entries.length) s.turnId = null;
        break;
      }
      case 'rollEnemies': {
        dmOnly();
        for (const e of s.entries) if (e.kind === 'enemy' && e.init == null) e.init = d20() + (e.bonus || 0);
        if (s.started) sortAll(s);
        break;
      }
      case 'move': {
        dmOnly(); const i = s.entries.findIndex((e) => e.id === op.id); const j = i + (op.dir > 0 ? 1 : -1);
        if (i < 0 || j < 0 || j >= s.entries.length) break;
        [s.entries[i], s.entries[j]] = [s.entries[j], s.entries[i]];
        break;
      }
      case 'start': {
        dmOnly();
        if (!active(s).length) throw new Error('Add some combatants first.');
        sortAll(s); s.started = true; s.round = 1; s.turnId = active(s)[0].id;
        s.log.unshift(`Combat started — ${curName()} goes first`);
        break;
      }
      case 'next': {
        if (!s.started) throw new Error('Combat hasn\'t started.');
        const cur = current(s);
        if (!who.dm && !(cur && cur.owner === who.clientId)) throw new Error('It isn\'t your turn.');
        if (op.expect && cur && op.expect !== cur.id) break; // stale double-tap: ignore
        advance(s, 1);
        break;
      }
      case 'prev': { dmOnly(); if (s.started) advance(s, -1); break; }
      case 'end': {
        dmOnly();
        s.started = false; s.round = 0; s.turnId = null;
        s.entries = s.entries.filter((e) => e.kind === 'pc');
        for (const e of s.entries) { e.init = null; e.out = false; }
        s.log.unshift('Combat ended');
        break;
      }
      default: throw new Error('Unknown action.');
    }
    s.log = s.log.slice(0, 20);
    s.v = (s.v || 0) + 1; s.updated = Date.now();
    return s;
  }

  // What a client is allowed to see
  // HP and AC are only visible to the DM (and each player sees their own)
  function view(s, isDm, me) {
    const out = Object.assign({}, s); delete out.dmKey;
    out.entries = s.entries.map((e) => {
      const c = Object.assign({}, e);
      if (!isDm && (!me || e.owner !== me)) { delete c.hp; delete c.maxHp; delete c.tempHp; delete c.ac; delete c.hpRev; }
      return c;
    });
    out.isDm = !!isDm;
    return out;
  }

  const api = { rollHp, newCode, newRoom, apply, view, current, onDeck, active, cmp };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.InitCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
