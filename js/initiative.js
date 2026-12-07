/* =====================================================================
   Initiative — live encounters for a campaign (Supabase), or a quick
   encounter on this one device when offline. Turn alerts via FX.
   ===================================================================== */
(function () {
  const H = window.Hearthsheet; const C = window.InitCore; const E = window.Engine; const Cl = window.Cloud; const FX = window.FX;
  const { S, A } = H;
  const esc = H.esc; const sign = E.sign;
  const LS = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  const $ = (s) => document.querySelector(s);
  const LOCAL_KEY = 'hs.localRoom';

  S.init = null; // { campaignId, campaignName, role:'dm'|'player' } | { local:true, role:'dm' }
  S.room = null; S.initErr = null; S.initBusy = false;
  S.initForm = { name: '', count: 1, bonus: 0, init: '', pc: false, hp: '', ac: '' };
  const isDm = () => !!(S.init && S.init.role === 'dm');
  const myId = () => (S.init && S.init.local ? 'local' : Cl.user ? Cl.user.id : 'local');
  const cloud = () => !!(S.init && !S.init.local);

  // ------------------------------------------------------------------
  // Data
  // ------------------------------------------------------------------
  async function call(op) {
    if (!cloud()) {
      let s = op.type === 'create' ? Object.assign(C.newRoom('HERE'), { local: true }) : LS.get(LOCAL_KEY, null);
      if (!s) throw new Error('No encounter on this device.');
      if (op.type === 'end') { LS.set(LOCAL_KEY, null); return null; }
      if (op.type !== 'create') C.apply(s, op, { dm: true, clientId: 'local' });
      LS.set(LOCAL_KEY, s);
      return Object.assign(C.view(s, true), { local: true });
    }
    return Cl.rpc('encounter_op', { p_campaign: S.init.campaignId, p_op: op });
  }
  async function fetchRoom() {
    if (!S.init) return null;
    if (!cloud()) { const s = LS.get(LOCAL_KEY, null); return s ? Object.assign(C.view(s, true), { local: true }) : null; }
    return Cl.rpc('encounter_state', { p_campaign: S.init.campaignId });
  }
  async function send(op, quiet) {
    S.initBusy = true;
    try {
      const st = await call(op);
      S.initErr = null;
      if (st === null) ended(); else onState(st);
      return st;
    } catch (e) { S.initErr = e.message; if (!quiet) H.flash(e.message); H.render(); return undefined; }
    finally { S.initBusy = false; }
  }
  function ended() {
    const wasDm = isDm(); const cid = S.init && S.init.campaignId;
    S.init = null; S.room = null; clearTimeout(pollTimer); releaseWake();
    if (S.view === 'init') { if (wasDm && cid && window.CampaignUI) { window.CampaignUI.open(cid); return; } S.view = S.cur ? 'sheet' : 'home'; }
    if (!wasDm) H.showToast({ what: 'Combat is over', total: '⚔', how: 'Nice work, adventurer.' }, 3500);
    H.render();
  }

  // Polling is a safety net — realtime pings trigger refreshes immediately
  let pollTimer = null;
  function schedule(ms) { clearTimeout(pollTimer); pollTimer = setTimeout(poll, ms); }
  async function poll() {
    if (!S.init || !cloud()) return;
    try { const st = await fetchRoom(); S.offline = false; if (st === null) return ended(); onState(st); }
    catch (e) { S.offline = true; }
    const live = Cl.realtime === 'SUBSCRIBED';
    schedule(document.visibilityState !== 'visible' ? 20000 : live ? 15000 : 3000);
  }
  let pingTimer = null;
  function ping() { clearTimeout(pingTimer); pingTimer = setTimeout(poll, 120); }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && cloud()) { poll(); keepAwake(); } });

  let deferred = false;
  function onState(st) {
    const prev = S.room; S.room = st;
    if (prev && prev.v === st.v && prev.id === st.id) return;
    checkAlerts(prev, st);
    const ae = document.activeElement;
    if (ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName) && ae.type !== 'checkbox') { deferred = true; return; }
    H.render();
  }
  document.addEventListener('focusout', () => { if (deferred) { deferred = false; setTimeout(H.render, 50); } });

  // ------------------------------------------------------------------
  // Alerts
  // ------------------------------------------------------------------
  let lastAlert = '';
  const mine = (e) => {
    if (!e) return false;
    if (S.init && S.init.local) return true;          // one device: announce everyone
    if (e.owner === myId()) return true;
    return isDm() && FX.prefs.dmAlerts && !e.owner;
  };
  function checkAlerts(prev, st) {
    if (!st || !st.started) { lastAlert = ''; return; }
    const cur = C.current(st); const deck = C.onDeck(st);
    const key = st.id + ':' + st.round + ':' + st.turnId;
    if (mine(cur)) { if (lastAlert !== key + ':turn') { lastAlert = key + ':turn'; FX.turnFlash('turn', (S.init.local || isDm()) ? cur.name : 'Round ' + st.round); } }
    else if (mine(deck) && lastAlert !== key + ':deck') { lastAlert = key + ':deck'; FX.turnFlash('deck', (S.init.local || isDm()) ? deck.name : 'You\'re up next — get ready'); }
  }

  let wake = null;
  async function keepAwake() { try { if (S.init && 'wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => (wake = null)); } } catch (e) {} }
  function releaseWake() { try { if (wake) wake.release(); } catch (e) {} wake = null; }

  // ------------------------------------------------------------------
  // Entering / leaving
  // ------------------------------------------------------------------
  async function runCombat(campaignId, campaignName) {           // DM
    S.init = { campaignId, campaignName, role: 'dm' }; S.room = null;
    S.prevView = S.view; S.view = 'init'; H.render();
    const st = await send({ type: 'open' });
    if (st === undefined) { S.init = null; S.view = 'campaign'; H.render(); return; }
    schedule(3000); keepAwake();
  }
  async function joinCombat(campaignId, campaignName, silent) {   // player
    S.init = { campaignId, campaignName, role: 'player' }; S.room = null;
    if (!silent) { S.prevView = S.view; S.view = 'init'; }
    H.render();
    try { const st = await fetchRoom(); if (st === null) { S.init = null; if (!silent) H.flash('No combat is running right now.'); H.render(); return; } onState(st); }
    catch (e) { S.initErr = e.message; H.render(); }
    schedule(3000); keepAwake();
  }
  async function quickLocal() {
    const existing = LS.get(LOCAL_KEY, null);
    S.init = { local: true, role: 'dm' }; S.prevView = S.view; S.view = 'init';
    if (existing) onState(Object.assign(C.view(existing, true), { local: true })); else await send({ type: 'create' });
    keepAwake(); H.render();
  }
  function leave() {
    S.init = null; S.room = null; clearTimeout(pollTimer); releaseWake();
  }

  // Realtime: encounter row changed somewhere in one of my campaigns
  function onRemote(row) {
    if (!row) return;
    const cid = row.campaign_id;
    if (S.init && !S.init.local && S.init.campaignId === cid) { ping(); return; }
    // Pull players into combat automatically when their DM starts it
    if (!S.init && row.active && window.CampaignUI) {
      const c = window.CampaignUI.campaignById(cid);
      if (c && !c.isDm && c.myCharacterId) {
        joinCombat(cid, c.name, true).then(() => { if (S.init) FX.turnFlash('combat', c.name); });
      }
    }
    if (window.CampaignUI) window.CampaignUI.refreshListSoon();
  }

  // Resume after reload
  async function resume() {
    if (!Cl.user || S.init || !window.CampaignUI) return;
    const list = window.CampaignUI.campaigns() || [];
    const live = list.find((c) => c.encounter && c.encounter.started && !c.isDm && c.myCharacterId) || list.find((c) => c.encounter && c.isDm);
    if (!live) return;
    if (live.isDm) { S.init = { campaignId: live.id, campaignName: live.name, role: 'dm' }; poll(); }
    else await joinCombat(live.id, live.name, true);
  }

  function myEntry() { return S.room && S.room.entries.find((e) => e.owner === myId() && e.kind === 'pc'); }
  function myBonus() {
    const me = myEntry(); const c = me && S.chars.find((x) => x.id === me.charId);
    return c ? E.compute(c).initiative : (me || {}).bonus || 0;
  }

  // ------------------------------------------------------------------
  // Views
  // ------------------------------------------------------------------
  const ICON = {
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 15l-6-6-6 6"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    skull: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a8 8 0 00-8 8c0 3 1.5 5 3 6v3h10v-3c1.5-1 3-3 3-6a8 8 0 00-8-8z"/><circle cx="9" cy="11" r="1.6" fill="currentColor"/><circle cx="15" cy="11" r="1.6" fill="currentColor"/><path d="M10 20v-2M14 20v-2"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    sword: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2"/></svg>',
  };

  function view() {
    const r = S.room; const dm = isDm();
    const title = S.init ? (S.init.local ? 'Quick encounter' : S.init.campaignName || (r && r.code) || 'Combat') : 'Initiative';
    const sub = !S.init ? 'Live turn order for your table' : S.init.local ? 'This device only' : dm ? 'You are the DM · players see this live' : 'Live from your DM';
    let body;
    if (!S.init) body = landing();
    else if (!r) body = `<div class="empty">${S.offline ? 'Reconnecting…' : S.initErr ? esc(S.initErr) : 'Gathering the party…'}</div>`;
    else body = dm ? dmView(r) : playerView(r);
    return `
    <div class="topbar"><div class="row"><button class="iconbtn" data-a="iBack">${ICON.back}</button>
      <div class="grow title-block"><div class="name">${esc(title)}</div><div class="sub">${esc(sub)}</div></div>
      ${S.init && cloud() ? `<span class="pill ${S.offline ? 'blood' : 'moss'} live-pill">${S.offline ? 'Offline' : 'Live'}</span>` : ''}</div></div>
    <main class="stack">${S.initErr && S.init && r ? `<div class="card small" style="border-color:var(--blood);color:#ff8b8b">${esc(S.initErr)}</div>` : ''}${body}${S.init ? alertSettings() : ''}</main>`;
  }

  function landing() {
    const camps = (window.CampaignUI && window.CampaignUI.campaigns()) || [];
    const signedIn = !!Cl.user;
    return `
    ${signedIn ? (camps.length ? `<div class="section-title" style="margin-top:8px">Your campaigns</div><div class="stack-s">${camps.map((c) => `
      <div class="card row"><div class="grow"><b class="serif" style="font-size:17px">${esc(c.name)}</b>
        <div class="small mute">${c.isDm ? 'You\'re the DM' : 'DM: ' + esc(c.dmName)} · ${c.playerCount} player${c.playerCount === 1 ? '' : 's'}${c.encounter ? (c.encounter.started ? ` · <span style="color:#ff8b8b">Round ${c.encounter.round}</span>` : ' · setting up') : ''}</div></div>
        ${c.isDm ? `<button class="btn sm primary" data-a="iRun" data-id="${c.id}">${c.encounter ? 'Resume' : 'Run combat'}</button>`
          : c.encounter ? `<button class="btn sm primary" data-a="iJoinC" data-id="${c.id}">Join</button>` : '<span class="small mute">No combat</span>'}
      </div>`).join('')}</div>` : '<div class="card small mute">You\'re not in any campaigns yet. Your DM can add you, or you can join with an invite code from Home.</div>')
    : `<div class="card small mute">Sign in to run live combat across everyone's phones. You can still run a quick encounter on this device.</div>`}
    <div class="card stack-s">
      <h3>Quick encounter</h3>
      <p class="small mute" style="margin:0">Run the whole turn order from this one device — great for offline tables or a shared tablet.</p>
      <button class="btn block" data-a="iLocal">${LS.get(LOCAL_KEY, null) ? 'Resume quick encounter' : 'Start a quick encounter'}</button>
    </div>
    <button class="btn ghost block" data-a="iTest">Test the turn alert</button>`;
  }

  function hpChip(e, dm) {
    if (e.maxHp == null) return dm && !e.charId ? `<button class="hp-chip add" data-a="iHp" data-id="${e.id}">+ HP</button>` : '';
    const hp = e.hp == null ? e.maxHp : e.hp; const pct = e.maxHp ? Math.max(0, Math.min(1, hp / e.maxHp)) : 0;
    const state = hp === 0 ? (e.kind === 'pc' ? 'Down' : 'Dead') : pct <= 0.5 ? 'Bloodied' : '';
    return `<button class="hp-chip ${hp === 0 ? 'zero' : pct <= .5 ? 'low' : ''}" ${dm ? `data-a="iHp" data-id="${e.id}"` : ''}>
      <span class="hp-txt"><b>${hp}</b>/${e.maxHp}${e.tempHp ? `<span class="hp-temp">+${e.tempHp}</span>` : ''}${state ? ` · ${state}` : ''}</span>
      <span class="hp-bar"><span style="width:${Math.round(pct * 100)}%"></span></span></button>`;
  }

  function orderList(r, dm) {
    if (!r.entries.length) return '<div class="empty card">Nobody here yet.</div>';
    const cur = C.current(r); const deck = C.onDeck(r); let pos = 0;
    return `<div class="list init-list">${r.entries.map((e, i) => {
      if (!e.out) pos++;
      const isCur = r.started && cur && cur.id === e.id; const isDeck = r.started && deck && deck.id === e.id; const me = e.owner === myId() && !r.local;
      return `<div class="li init-row ${isCur ? 'cur' : ''} ${isDeck ? 'deck' : ''} ${e.out ? 'out' : ''} ${me ? 'me' : ''}">
        <span class="init-pos">${e.out ? '–' : pos}</span>
        <div class="grow"><div class="row" style="gap:6px;flex-wrap:wrap"><b>${esc(e.name)}</b>
          ${me ? '<span class="pill ember">You</span>' : ''}${isCur ? '<span class="pill now">Now</span>' : ''}${isDeck ? '<span class="pill gold">On deck</span>' : ''}${e.out ? '<span class="pill">Out</span>' : ''}${(dm || me) && e.inspiration ? `<span class="pill gold">✦ ${e.inspiration}</span>` : ''}</div>
          <div class="tiny mute">${e.kind === 'pc' ? (e.charId ? 'Player' : 'Player (DM-run)') : 'Enemy'}${e.bonus ? ' · init ' + sign(e.bonus) : ''}${(dm || me) && e.ac ? ' · AC ' + e.ac : ''}</div>
          ${dm || me ? hpChip(e, dm) : ''}</div>
        ${dm ? `<input class="init-num" type="number" inputmode="numeric" value="${e.init == null ? '' : e.init}" placeholder="–" data-iset="${e.id}" aria-label="Initiative for ${esc(e.name)}">
          <div class="init-ctl"><button data-a="iMove" data-id="${e.id}" data-d="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">${ICON.up}</button><button data-a="iMove" data-id="${e.id}" data-d="1" ${i === r.entries.length - 1 ? 'disabled' : ''} aria-label="Move down">${ICON.down}</button></div>
          <div class="init-ctl"><button data-a="iOut" data-id="${e.id}" class="${e.out ? 'on' : ''}" aria-label="Knocked out / skip">${ICON.skull}</button><button data-a="iRemove" data-id="${e.id}" aria-label="Remove">${ICON.x}</button></div>`
        : `<span class="init-badge">${e.init == null ? '–' : e.init}</span>`}
      </div>`; }).join('')}</div>`;
  }

  function statusCard(r) {
    const cur = C.current(r); const deck = C.onDeck(r);
    if (!r.started) {
      const missing = r.entries.filter((e) => e.init == null && !e.out).length;
      return `<div class="card init-status"><div class="serif" style="font-size:22px">Rolling for initiative</div><div class="small mute">${missing ? missing + ' still need a number' : 'Everyone has rolled — ready when you are'}</div></div>`;
    }
    return `<div class="card init-status live"><div class="row"><div class="grow"><div class="tiny mute">ROUND</div><div class="serif round">${r.round}</div></div>
      <div style="text-align:right;min-width:0"><div class="tiny mute">NOW</div><div class="serif now-name">${esc(cur ? cur.name : '—')}</div>${deck ? `<div class="small mute">Next: ${esc(deck.name)}</div>` : ''}</div></div></div>`;
  }

  function partyCard(r) {
    const list = r.entries.filter((e) => e.maxHp != null);
    if (!list.length) return '';
    const sum = (k) => list.filter(k).reduce((t, e) => [t[0] + (e.hp == null ? e.maxHp : e.hp), t[1] + e.maxHp], [0, 0]);
    const p = sum((e) => e.kind === 'pc'); const en = sum((e) => e.kind === 'enemy' && !e.out);
    const down = list.filter((e) => e.kind === 'pc' && e.hp === 0).map((e) => e.name);
    return `<div class="grid2"><div class="card tight"><div class="tiny mute">PARTY HP</div><div class="serif" style="font-size:22px;font-weight:700">${p[0]}<span class="small mute"> / ${p[1]}</span></div>${down.length ? `<div class="tiny" style="color:#ff8b8b">Down: ${down.map(esc).join(', ')}</div>` : ''}</div>
      <div class="card tight"><div class="tiny mute">ENEMY HP</div><div class="serif" style="font-size:22px;font-weight:700">${en[0]}<span class="small mute"> / ${en[1]}</span></div><div class="tiny mute">${r.entries.filter((e) => e.kind === 'enemy' && !e.out).length} standing</div></div></div>`;
  }

  function playerView(r) {
    const me = myEntry(); const cur = C.current(r); const myTurn = r.started && cur && me && cur.id === me.id;
    const deck = C.onDeck(r); const onDeck = r.started && deck && me && deck.id === me.id;
    const b = myBonus();
    const sheetId = me && me.charId && S.chars.some((c) => c.id === me.charId) ? me.charId : null;
    return `
    ${statusCard(r)}
    ${sheetId ? `<button class="btn block sheet-jump" data-a="iSheet" data-id="${sheetId}">${ICON.scroll || ''} My character sheet</button>` : ''}
    ${myTurn ? `<button class="btn primary block big-turn" data-a="iEndTurn" data-expect="${cur.id}">End my turn ${ICON.next}</button>` : onDeck ? '<div class="card center" style="border-color:var(--gold)"><b style="color:var(--gold)">You\'re on deck</b><div class="small mute">Plan your move</div></div>' : ''}
    ${me ? `<div class="card row"><div class="grow"><b>Your initiative</b><div class="small mute">${esc(me.name)} · bonus ${sign(b)}</div></div>
      ${me.init == null ? `<button class="btn sm primary" data-a="iRoll">Roll d20 ${sign(b)}</button>` : `<span class="serif" style="font-size:28px;font-weight:700">${me.init}</span>`}
      <input class="init-num" type="number" inputmode="numeric" placeholder="or type" value="" data-iset="me" style="width:84px" aria-label="Type your initiative"></div>`
      : `<div class="card small">You don't have a character in this fight. <button class="btn sm" data-a="cpOpen" data-id="${esc(S.init.campaignId)}">Choose one</button></div>`}
    <div class="section-title">Turn order</div>${orderList(r, false)}
    <button class="btn ghost block" data-a="iLeave">Leave this screen</button>`;
  }

  function dmView(r) {
    const f = S.initForm; const cur = C.current(r);
    const needs = r.entries.filter((e) => e.init == null && !e.out);
    const short = !r.local && r.memberCount != null && r.memberCount < (r.minPlayers || 2);
    return `
    ${statusCard(r)}
    ${r.started ? `<div class="row"><button class="btn" data-a="iPrev" aria-label="Previous turn">${ICON.back}</button><button class="btn primary grow big-turn" data-a="iNext" data-expect="${cur ? cur.id : ''}">Next turn ${ICON.next}</button></div>`
      : `<div class="row">${needs.some((e) => e.kind === 'enemy') ? '<button class="btn grow" data-a="iRollEnemies">Roll for enemies</button>' : ''}<button class="btn primary grow" data-a="iStart" ${r.entries.length && !short ? '' : 'disabled'}>Start combat</button></div>
      ${short ? `<div class="small" style="color:var(--gold)">A campaign needs at least ${r.minPlayers || 2} players to start combat (you have ${r.memberCount}).</div>` : ''}
      ${needs.length ? `<div class="small mute">Waiting on: ${needs.map((e) => esc(e.name)).join(', ')}. Anyone without a number goes last.</div>` : ''}`}
    ${partyCard(r)}
    <button class="btn block nat1-btn" data-a="rallyPick" data-c="${r.local ? 'local' : esc(S.init.campaignId)}">Natural 1! Rally the table</button>
    <div class="section-title">Turn order</div>${orderList(r, true)}
    <details class="card" data-addbox ${(S.initAddOpen != null ? S.initAddOpen : !r.started) ? 'open' : ''}><summary class="row"><b class="grow">Add enemies</b><span class="pill ember">+</span></summary>
      <div class="stack-s" style="margin-top:10px">
        <input placeholder="Name (e.g. Goblin)" value="${esc(f.name)}" data-if="name" aria-label="Enemy name">
        <div class="grid2" style="grid-template-columns:1fr 1fr 1fr"><div><label class="tiny mute">How many</label><input type="number" inputmode="numeric" min="1" max="20" value="${f.count}" data-if="count"></div>
          <div><label class="tiny mute">Init bonus</label><input type="number" inputmode="numeric" value="${f.bonus}" data-if="bonus"></div>
          <div><label class="tiny mute">Or set init</label><input type="number" inputmode="numeric" value="${esc(f.init)}" placeholder="roll" data-if="init"></div></div>
        <div class="grid2"><div><label class="tiny mute">HP (7 or 2d6+1)</label><input value="${esc(f.hp || '')}" placeholder="e.g. 7" data-if="hp" autocapitalize="off"></div>
          <div><label class="tiny mute">AC</label><input type="number" inputmode="numeric" value="${esc(f.ac || '')}" data-if="ac"></div></div>
        <label class="row small"><input type="checkbox" style="width:auto" ${f.pc ? 'checked' : ''} data-if="pc"> Player character without a phone</label>
        <div class="row"><button class="btn primary grow" data-a="iAdd" data-roll="1">${f.init !== '' ? 'Add' : 'Add & roll'}</button><button class="btn grow" data-a="iAdd" data-roll="">Add, set later</button></div>
        <div class="tiny mute">A group shares one initiative roll. A dice formula rolls HP separately for each enemy. Enemies at 0 HP are skipped automatically.</div>
      </div></details>
    ${r.log && r.log.length ? `<details class="card"><summary class="small mute">Combat log</summary><div class="small mute" style="margin-top:6px">${r.log.map(esc).join('<br>')}</div></details>` : ''}
    <div class="grid2"><button class="btn" data-a="iLeave">${r.local ? 'Close' : 'Back to campaign'}</button><button class="btn danger" data-a="iEnd">${r.started ? 'End combat' : 'Cancel encounter'}</button></div>`;
  }

  function alertSettings() {
    const p = FX.prefs;
    const tog = (k, label, sub) => `<label class="li"><div class="grow"><b>${label}</b>${sub ? `<div class="tiny mute">${sub}</div>` : ''}</div><input type="checkbox" class="switch" ${p[k] ? 'checked' : ''} data-ipref="${k}"></label>`;
    return `<div class="section-title">Alerts on this phone</div><div class="list">
      ${tog('sound', 'Sound', 'A chime when you\'re on deck, a fanfare on your turn')}
      ${tog('vibe', 'Vibration', navigator.vibrate ? '' : 'iPhone: light taps only (Safari limitation)')}
      ${tog('silent', 'Play through silent mode', 'iPhone ring/silent switch')}
      ${isDm() && !(S.init && S.init.local) ? tog('dmAlerts', 'Alert me on enemy turns', 'Off by default so you only hear players') : ''}
      <div class="li"><span class="grow small mute">Keep this app open during combat: phones can't alert from a locked screen.</span><button class="btn sm" data-a="iTest">Test</button></div></div>`;
  }

  // Compact bar on the character sheet
  function banner() {
    if (!S.init || !S.room || S.init.local) return '';
    const r = S.room; const me = myEntry(); const cur = C.current(r); const deck = C.onDeck(r);
    const where = S.init.campaignName || r.code || '';
    let main, sub, cls = '';
    if (!r.started) {
      if (me && me.init == null && !isDm()) return `<div class="init-banner"><span class="ib-ic">${ICON.sword}</span><div class="grow"><b>Roll initiative</b><div class="tiny mute">${esc(where)}</div></div><button class="btn sm primary" data-a="iRoll">d20 ${sign(myBonus())}</button><button class="btn sm" data-a="iOpen">Open</button></div>`;
      main = 'Combat is about to start'; sub = esc(where) + (me && me.init != null ? ' · you rolled ' + me.init : '');
    } else if (me && cur && cur.id === me.id) { main = 'Your turn!'; sub = 'Round ' + r.round; cls = 'cur'; }
    else if (me && deck && deck.id === me.id) { main = 'You\'re on deck'; sub = esc(cur ? cur.name : '') + ' is acting'; cls = 'deck'; }
    else { main = esc(cur ? cur.name : '') + '\'s turn'; sub = 'Round ' + r.round + (deck ? ' · next: ' + esc(deck.name) : ''); }
    return `<button class="init-banner ${cls}" data-a="iOpen"><span class="ib-ic">${ICON.sword}</span><div class="grow" style="text-align:left"><b>${main}</b><div class="tiny mute">${sub}</div></div>${cls === 'cur' && !isDm() ? `<span class="btn sm primary" data-a="iEndTurn" data-expect="${cur.id}">End turn</span>` : ''}</button>`;
  }

  function hpModal(e) {
    const hp = e.hp == null ? e.maxHp : e.hp;
    H.openModal({ type: 'detail', title: e.name, sub: e.charId ? 'Changes go straight to their character sheet' : e.kind === 'pc' ? 'Player character (DM-run)' : 'Enemy' + (e.ac ? ' · AC ' + e.ac : ''),
      body: `${e.maxHp != null ? `<div class="center"><div class="serif" style="font-size:44px;font-weight:700">${hp}<span class="mute" style="font-size:22px"> / ${e.maxHp}</span></div>${e.tempHp ? `<div style="color:var(--sky)">+${e.tempHp} temporary</div>` : ''}</div>
        <input id="iHpAmt" type="number" inputmode="numeric" placeholder="Amount" style="font-size:22px;text-align:center;margin-top:12px" aria-label="Amount">
        <div class="grid2" style="grid-template-columns:repeat(3,1fr);margin-top:10px">
          <button class="btn dmg" data-a="iHpDo" data-id="${e.id}" data-k="dmg">Damage</button>
          <button class="btn heal" data-a="iHpDo" data-id="${e.id}" data-k="heal">Heal</button>
          <button class="btn temp" data-a="iHpDo" data-id="${e.id}" data-k="temp">Temp</button></div>
        <div class="chips" style="margin-top:10px">${[1, 2, 3, 5, 8, 10].map((n) => `<button class="chip" data-a="iHpQuick" data-id="${e.id}" data-n="${n}">−${n}</button>`).join('')}</div>` : ''}
        ${e.charId ? '' : `<div class="row" style="margin-top:14px"><input id="iHpMax" type="number" inputmode="numeric" placeholder="Max HP" value="${e.maxHp == null ? '' : e.maxHp}" style="flex:1" aria-label="Max HP"><button class="btn" data-a="iHpDo" data-id="${e.id}" data-k="max">Set max</button></div>`}` });
  }

  // ------------------------------------------------------------------
  // Actions
  // ------------------------------------------------------------------
  Object.assign(A, {
    iOpen: () => { S.prevView = S.view; S.view = 'init'; S.modal = null; window.scrollTo(0, 0); H.render(); },
    iBack: () => { S.view = S.prevView && !['init', 'auth'].includes(S.prevView) && (S.prevView !== 'sheet' || S.cur) ? S.prevView : 'home'; H.render(); },
    iRun: (d) => { const c = window.CampaignUI.campaignById(d.id); runCombat(d.id, c ? c.name : ''); },
    iJoinC: (d) => { const c = window.CampaignUI.campaignById(d.id); joinCombat(d.id, c ? c.name : ''); },
    iLocal: () => quickLocal(),
    iSheet: (d) => { S.cur = d.id; S.prevView = 'init'; S.view = 'sheet'; S.modal = null; window.scrollTo(0, 0); H.render(); },
    iLeave: () => {
      if (S.init && S.init.local) { leave(); S.view = 'home'; return H.render(); }
      if (isDm()) { const cid = S.init.campaignId; window.CampaignUI.open(cid); return; }  // DM keeps the room running
      S.view = S.cur ? 'sheet' : 'home'; H.render();
    },
    iRoll: () => {
      const b = myBonus(); const d = 1 + Math.floor(Math.random() * 20); const total = d + b;
      FX.play('dice'); FX.haptic('dice'); H.showToast({ what: 'Initiative', total, how: `d20 ${d} ${sign(b)} — sent to the table`, crit: d === 20, fail: d === 1 }, 4000);
      send({ type: 'setInit', init: total });
    },
    iEndTurn: (d, el, e) => { e.stopPropagation(); send({ type: 'next', expect: d.expect }); },
    iNext: (d) => send({ type: 'next', expect: d.expect }),
    iPrev: () => send({ type: 'prev' }),
    iStart: () => send({ type: 'start' }).then((st) => { if (st) FX.play('combat'); }),
    iEnd: () => H.askConfirm(S.room && S.room.started ? 'End combat?' : 'Cancel this encounter?', 'Enemies are cleared. Players\' HP stays as it is.', 'End', () => send({ type: 'end' })),
    iRollEnemies: () => send({ type: 'rollEnemies' }),
    iAdd: (d) => {
      const f = S.initForm; if (!String(f.name).trim()) return H.flash('Give them a name.');
      if (f.hp && C.rollHp && C.rollHp(f.hp) == null) return H.flash('HP should be a number or dice like 2d6+2.');
      send({ type: 'addEnemies', name: f.name, count: Number(f.count) || 1, bonus: Number(f.bonus) || 0, init: f.init === '' ? null : Number(f.init), roll: !!d.roll, pc: !!f.pc, hp: f.hp, ac: f.ac === '' ? null : Number(f.ac) })
        .then((st) => { if (st) { f.name = ''; f.init = ''; f.count = 1; f.hp = ''; f.ac = ''; H.render(); } });
    },
    iMove: (d) => send({ type: 'move', id: d.id, dir: Number(d.d) }),
    iOut: (d) => { const e = S.room.entries.find((x) => x.id === d.id); send({ type: 'update', id: d.id, out: !e.out }); },
    iRemove: (d) => send({ type: 'remove', id: d.id }),
    iHp: (d) => { const e = S.room.entries.find((x) => x.id === d.id); if (e) hpModal(e); },
    iHpDo: async (d) => {
      const el = d.k === 'max' ? $('#iHpMax') : $('#iHpAmt'); const amt = Number((el || {}).value || 0);
      if (!amt) return H.flash('Enter an amount.');
      const op = { type: 'hp', id: d.id }; op[d.k] = amt;
      const st = await send(op); if (st) { H.closeModal(); if (d.k === 'dmg') FX.haptic('tick'); }
    },
    iHpQuick: (d) => send({ type: 'hp', id: d.id, dmg: Number(d.n) }).then((st) => { if (st) { const e = st.entries.find((x) => x.id === d.id); if (e) hpModal(e); } }),
    iTest: () => { FX.audio(); const turn = !S._testFlip; S._testFlip = turn; FX.turnFlash(turn ? 'turn' : 'deck', 'Test alert'); },
  });

  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.if) { const k = t.dataset.if; S.initForm[k] = t.type === 'checkbox' ? t.checked : t.value; }
  });
  document.addEventListener('toggle', (e) => { if (e.target.hasAttribute && e.target.hasAttribute('data-addbox')) S.initAddOpen = e.target.open; }, true);
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.if === 'pc') H.render();
    if (t.dataset.ipref) { FX.setPref(t.dataset.ipref, t.checked); }
    if (t.dataset.iset) {
      const v = t.value === '' ? null : Number(t.value);
      if (t.dataset.iset === 'me') send({ type: 'setInit', init: v }); else send({ type: 'update', id: t.dataset.iset, init: v });
    }
  });

  window.InitUI = { view, banner, onRemote, resume, runCombat, joinCombat, leave, active: () => S.init, poll };
})();
