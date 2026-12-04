/* =====================================================================
   Accounts & campaigns — sign in, campaigns, DM tools, Inspiration,
   admin, and the realtime glue that makes it all live.
   ===================================================================== */
(function () {
  const H = window.Hearthsheet; const Cl = window.Cloud; const E = window.Engine; const FX = window.FX;
  const { S, A } = H; const esc = H.esc; const sign = E.sign;
  const $ = (s) => document.querySelector(s);

  S.auth = { mode: 'signin', email: '', password: '', name: '', err: '', info: '', busy: false };
  S.campaigns = null; S.campaign = null; S.campaignId = null; S.adminUsers = null; S.library = {}; S.libCampaignId = null;

  const PRESETS = ['Great roleplay', 'Clever idea', 'Heroic moment', 'Made the table laugh', 'True to your character', 'Brave choice'];
  const timeAgo = (t) => { const s = (Date.now() - new Date(t).getTime()) / 1000; if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + 'm ago'; if (s < 86400) return Math.floor(s / 3600) + 'h ago'; return Math.floor(s / 86400) + 'd ago'; };
  const initial = (n) => esc(String(n || '?').trim().charAt(0).toUpperCase() || '?');
  const ICON = {
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    sword: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l2.4 7.2L22 9.3l-6 4.6 2.2 7.3L12 16.9l-6.2 4.3L8 13.9 2 9.3l7.6-.1z"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.9M16 3.1a4 4 0 010 7.8"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z"/></svg>',
    flame: '<svg viewBox="0 0 64 64" aria-hidden="true"><defs><radialGradient id="fl" cx="45%" cy="35%" r="70%"><stop offset="0" stop-color="#ffd2a8"/><stop offset=".45" stop-color="#e8743b"/><stop offset="1" stop-color="#7a2d12"/></radialGradient></defs><path d="M32 4l22 9v15c0 14-9.5 24-22 29C19.5 52 10 42 10 28V13z" fill="url(#fl)"/><path d="M32 20c5 6.5 9 10 9 17a9 9 0 01-18 0c0-4 2-7 4.2-9.4.6 3.4 2.2 5.2 4 5.8-1.2-4.6.2-9.6.8-13.4z" fill="#12100e"/></svg>',
  };

  // ------------------------------------------------------------------
  // Session lifecycle
  // ------------------------------------------------------------------
  let signedInFor = null;
  async function onSignedIn() {
    if (!Cl.user || signedInFor === Cl.user.id) return;
    signedInFor = Cl.user.id;
    S.mode = 'cloud'; S.guest = false;
    S.chars = Cl.cachedCharacters();
    if (['auth'].includes(S.view)) S.view = 'home';
    H.render();
    try {
      await Cl.loadProfile();
      S.chars = await Cl.loadCharacters(); Cl.cache(S.chars);
      await refreshCampaigns();
    } catch (e) { H.flash(e.message); }
    loadLibraries();
    startUserRealtime();
    H.render();
    pendingEvents();
    if (window.InitUI) window.InitUI.resume();
  }
  function onSignedOut() {
    signedInFor = null; S.library = {}; H.setLibPack(null);
    if (window.InitUI) window.InitUI.leave();
    S.mode = Cl.available ? 'cloud' : 'guest'; S.chars = []; S.cur = null; S.campaigns = null; S.campaign = null; S.adminUsers = null;
    S.view = 'auth'; S.auth = Object.assign(S.auth, { mode: 'signin', password: '', err: '', info: '' }); S.modal = null;
    H.render();
  }

  // ------------------------------------------------------------------
  // Realtime: my events, my characters, encounters in my campaigns
  // ------------------------------------------------------------------
  function startUserRealtime() {
    if (!Cl.user) return;
    const uid = Cl.user.id;
    Cl.subscribe('user-' + uid, [
      [{ event: 'INSERT', table: 'campaign_events', filter: 'target_user=eq.' + uid }, (p) => handleEvent(rowToEvent(p.new))],
      [{ event: 'UPDATE', table: 'characters', filter: 'owner_id=eq.' + uid }, (p) => applyCharRow(p.new)],
      [{ event: '*', table: 'encounters' }, (p) => { if (window.InitUI) window.InitUI.onRemote(p.new && p.new.campaign_id ? p.new : p.old); }],
      [{ event: '*', table: 'campaign_members', filter: 'user_id=eq.' + uid }, () => refreshListSoon()],
    ]);
  }
  const rowToEvent = (r) => ({ id: r.id, kind: r.kind, payload: r.payload || {}, campaignId: r.campaign_id, characterId: r.character_id, createdAt: r.created_at });

  // Another device (or the DM) changed one of my characters
  function applyCharRow(row) {
    if (!row) return;
    const c = S.chars.find((x) => x.id === row.id);
    if (!c) { refreshCharsSoon(); return; }
    const before = c.inspiration || 0;
    if (row.updated_at && c._saved && row.updated_at !== c._saved && row.data && !(Cl.isPending && Cl.isPending(c.id))) {
      // edited on another device: take the newer full character
      const fresh = Cl.fromRow({ id: row.id, name: row.name, data: row.data, hp: row.hp_current, hpTemp: row.hp_temp, inspiration: row.inspiration, updatedAt: row.updated_at });
      Object.keys(c).forEach((k) => delete c[k]); Object.assign(c, fresh);
    } else {
      c.hp = c.hp || {}; c.hp.current = row.hp_current; c.hp.temp = row.hp_temp || 0;
      c.inspiration = Number(row.inspiration || 0); c._live = { hp: row.hp_current, hpTemp: row.hp_temp || 0 };
    }
    if ((c.inspiration || 0) < before && S.view === 'sheet' && S.cur === c.id) { /* spent elsewhere */ }
    Cl.cache(S.chars); softRender();
  }
  let charsTimer = null;
  function refreshCharsSoon() { clearTimeout(charsTimer); charsTimer = setTimeout(async () => { try { S.chars = await Cl.loadCharacters(); Cl.cache(S.chars); softRender(); } catch (e) {} }, 400); }

  function softRender() {
    const ae = document.activeElement;
    if (ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName) && ae.type !== 'checkbox') { S._deferRender = true; return; }
    H.render();
  }
  document.addEventListener('focusout', () => { if (S._deferRender) { S._deferRender = false; setTimeout(H.render, 60); } });

  const handled = new Set();
  async function handleEvent(ev) {
    if (!ev || handled.has(ev.id)) return; handled.add(ev.id);
    const p = ev.payload || {};
    const seen = () => Cl.rpc('mark_events_seen', { p_ids: [ev.id] }).catch(() => {});
    if (ev.kind === 'inspiration') {
      const max = (Cl.profile && Cl.profile.inspirationMax) || 5;
      await FX.inspiration(Object.assign({}, p, { max }));
      seen(); H.render();
    } else if (ev.kind === 'hp') {
      const d = Number(p.delta || 0);
      if (d) { FX.play(d < 0 ? 'hit' : 'claim'); FX.haptic(d < 0 ? 'hit' : 'claim'); H.showToast({ what: `${p.by || 'Your DM'} ${d < 0 ? 'hit' : 'healed'} ${p.characterName || 'you'}`, total: (d > 0 ? '+' : '') + d, how: `Now ${p.hp}/${p.hpMax}${p.hpTemp ? ' +' + p.hpTemp + ' temp' : ''}`, fail: d < 0 }, 5000); }
      seen();
    } else if (ev.kind === 'inspiration_spent') {
      FX.spendBurst(null); H.showToast({ what: `${p.characterName} spent Inspiration`, total: '✦', how: `${p.by} · ${p.total} left · ${p.campaignName || ''}` }, 5000);
      seen(); if (S.view === 'campaign') refreshCampaignSoon();
    } else if (ev.kind === 'member_added') {
      FX.play('claim'); H.showToast({ what: `You joined ${p.campaignName}`, total: '⚔', how: `${p.by} added you. Pick a character for it.` }, 6000);
      seen(); refreshListSoon();
    } else seen();
  }
  async function pendingEvents() {
    try { const list = await Cl.rpc('pending_events'); for (const ev of list) await handleEvent(ev); } catch (e) {}
  }

  // ------------------------------------------------------------------
  // Data
  // ------------------------------------------------------------------
  async function refreshCampaigns() { if (!Cl.user) return; S.campaigns = await Cl.rpc('my_campaigns'); }
  let listTimer = null;
  function refreshListSoon() { clearTimeout(listTimer); listTimer = setTimeout(async () => { try { await refreshCampaigns(); if (S.view === 'campaign') await loadCampaign(S.campaignId); softRender(); } catch (e) {} }, 300); }
  async function loadCampaign(id) { S.campaign = await Cl.rpc('campaign_detail', { p_id: id }); if (!S.library[id]) loadLibraries(id); return S.campaign; }
  let campTimer = null;
  function refreshCampaignSoon() { clearTimeout(campTimer); campTimer = setTimeout(async () => { if (S.view !== 'campaign' || !S.campaignId) return; try { await loadCampaign(S.campaignId); softRender(); } catch (e) {} }, 250); }

  let campUnsub = null; let campCharKey = '';
  function watchCampaign(c) {
    const ids = (c.members || []).map((m) => m.character && m.character.id).filter(Boolean).sort();
    const key = c.id + ':' + (c.isDm ? ids.join(',') : '');
    if (key === campCharKey && campUnsub) return;
    if (campUnsub) campUnsub();
    campCharKey = key;
    const specs = [
      [{ event: '*', table: 'campaign_members', filter: 'campaign_id=eq.' + c.id }, refreshCampaignSoon],
      [{ event: '*', table: 'campaign_events', filter: 'campaign_id=eq.' + c.id }, refreshCampaignSoon],
      [{ event: '*', table: 'campaigns', filter: 'id=eq.' + c.id }, refreshCampaignSoon],
    ];
    if (c.isDm && ids.length) specs.push([{ event: 'UPDATE', table: 'characters', filter: `id=in.(${ids.join(',')})` }, refreshCampaignSoon]);
    campUnsub = Cl.subscribe('camp-' + c.id, specs);
  }
  function unwatchCampaign() { if (campUnsub) campUnsub(); campUnsub = null; campCharKey = ''; }

  async function open(id) {
    S.campaignId = id; S.view = 'campaign'; S.modal = null;
    if (!S.campaign || S.campaign.id !== id) S.campaign = null;
    window.scrollTo(0, 0); H.render();
    try { await loadCampaign(id); watchCampaign(S.campaign); } catch (e) { H.flash(e.message); S.view = 'home'; }
    H.render();
  }

  // ------------------------------------------------------------------
  // AUTH VIEW
  // ------------------------------------------------------------------
  function viewAuth() {
    const a = S.auth; const m = a.mode;
    const title = { signin: 'Welcome back', signup: 'Create your account', reset: 'Reset your password', newpw: 'Choose a new password' }[m];
    return `
    <div class="auth-wrap">
      <div class="embers" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div>
      <div class="auth-hero">
        <img class="brand-logo" src="img/logo.webp" alt="The Ornery Owlbear" width="960" height="691">
        <div class="welcome">${m === 'signup' ? 'Pull up a chair, adventurer.' : 'Welcome back to the table.'}</div>
        <p>Your character sheets, campaigns and live combat — on every phone at the table.</p>
      </div>
      <div class="card auth-card stack-s">
        ${m === 'signin' || m === 'signup' ? `<div class="seg"><button class="${m === 'signin' ? 'on' : ''}" data-a="cpAuthMode" data-m="signin">Sign in</button><button class="${m === 'signup' ? 'on' : ''}" data-a="cpAuthMode" data-m="signup">Create account</button></div>` : `<h3>${title}</h3>`}
        ${m === 'signup' ? `<label class="small mute" for="auName">Your name (shown to your table)</label><input id="auName" autocomplete="nickname" value="${esc(a.name)}" data-auth="name" maxlength="40">` : ''}
        ${m !== 'newpw' ? `<label class="small mute" for="auEmail">Email</label><input id="auEmail" type="email" inputmode="email" autocomplete="email" autocapitalize="off" value="${esc(a.email)}" data-auth="email">` : ''}
        ${m !== 'reset' ? `<label class="small mute" for="auPass">${m === 'newpw' ? 'New password' : 'Password'}</label><input id="auPass" type="password" autocomplete="${m === 'signin' ? 'current-password' : 'new-password'}" value="${esc(a.password)}" data-auth="password" minlength="6">` : ''}
        ${a.err ? `<div class="auth-msg err" role="alert">${esc(a.err)}</div>` : ''}${a.info ? `<div class="auth-msg ok" role="status">${esc(a.info)}</div>` : ''}
        <button class="btn primary block" data-a="cpAuthSubmit" ${a.busy ? 'disabled' : ''}>${a.busy ? 'One moment…' : { signin: 'Sign in', signup: 'Create account', reset: 'Email me a reset link', newpw: 'Save new password' }[m]}</button>
        ${m === 'signin' ? '<button class="btn ghost block sm" data-a="cpAuthMode" data-m="reset">Forgot your password?</button>' : ''}
        ${m === 'reset' ? '<button class="btn ghost block sm" data-a="cpAuthMode" data-m="signin">Back to sign in</button>' : ''}
      </div>
      <button class="btn ghost block" data-a="cpGuest">Continue without an account</button>
      <p class="tiny mute center" style="margin:4px 0 0">Without an account, characters stay on this device and there are no campaigns.</p>
    </div>`;
  }

  // ------------------------------------------------------------------
  // HOME sections (signed in)
  // ------------------------------------------------------------------
  function homeHeader() {
    const p = Cl.profile || {}; const name = p.displayName || (Cl.user && Cl.user.email) || '';
    return `<div class="home-head">
      <button class="avatar lg" data-a="cpProfile" aria-label="Your profile">${initial(name)}</button>
      <div class="grow"><div class="tiny mute" style="letter-spacing:.16em;text-transform:uppercase">Welcome back</div><h1 class="serif home-name">${esc(name)}</h1>
        <div class="row" style="gap:6px;margin-top:4px">${p.role === 'dm' ? '<span class="pill gold">Dungeon Master</span>' : '<span class="pill">Player</span>'}${p.isAdmin ? '<span class="pill violet">Admin</span>' : ''}${syncPill()}</div></div>
      <button class="iconbtn" data-a="cpProfile" aria-label="Settings">${ICON.gear}</button></div>`;
  }
  function syncPill() {
    const s = Cl.status; if (s === 'saving') return '<span class="pill">Saving…</span>'; if (s === 'offline') return '<span class="pill blood">Offline</span>'; if (s === 'error') return '<span class="pill blood">Sync error</span>'; return '';
  }
  function guestImportCard() {
    let guest = []; try { guest = JSON.parse(localStorage.getItem('hs.chars') || '[]'); } catch (e) {}
    guest = guest.filter((c) => c && c.levels && c.levels.length && !S.chars.some((x) => x.id === c.id));
    if (!guest.length) return '';
    return `<div class="card row" style="border-color:rgba(111,163,217,.5)"><div class="grow"><b>${guest.length} character${guest.length > 1 ? 's' : ''} on this device</b><div class="small mute">${guest.map((c) => esc(c.name || 'Unnamed')).join(', ')} — made before you signed in.</div></div><button class="btn sm primary" data-a="cpImportGuest">Add to account</button></div>`;
  }
  function homeCampaigns() {
    const list = S.campaigns; const p = Cl.profile || {};
    const card = (c) => `
      <div class="card camp-card tap" data-a="cpOpen" data-id="${c.id}">
        <div class="camp-sigil">${initial(c.name)}</div>
        <div class="grow"><div class="row" style="gap:6px;flex-wrap:wrap"><b class="serif" style="font-size:18px">${esc(c.name)}</b>${c.encounter && c.encounter.started ? '<span class="pill blood live-dot">Combat · R' + c.encounter.round + '</span>' : ''}</div>
          <div class="small mute">${c.isDm ? '<span style="color:var(--gold)">You\'re the DM</span>' : 'DM: ' + esc(c.dmName)} · ${c.playerCount}/${p.maxPlayers || 6} players</div>
          ${!c.isDm ? `<div class="small" style="margin-top:2px">${c.myCharacterId ? 'Playing ' + esc((S.chars.find((x) => x.id === c.myCharacterId) || {}).name || 'your character') : '<span style="color:var(--ember2)">Choose a character →</span>'}</div>` : ''}</div>
      </div>`;
    return `
      <div class="section-title">Campaigns</div>
      ${list == null ? '<div class="card small mute">Loading…</div>' : list.length ? `<div class="stack-s">${list.map(card).join('')}</div>`
        : `<div class="card empty-camp"><b>${p.role === 'dm' ? 'Start your first campaign' : 'No campaigns yet'}</b><div class="small mute">${p.role === 'dm' ? 'Name it, then add your players by email or share the invite code.' : 'Your DM will add you — or join with the invite code they give you.'}</div></div>`}
      <div class="grid2" style="margin-top:8px">${p.role === 'dm' ? `<button class="btn" data-a="cpCreate">${ICON.plus} New campaign</button>` : ''}<button class="btn" data-a="cpJoin">Join with code</button></div>`;
  }

  // ------------------------------------------------------------------
  // CAMPAIGN VIEW
  // ------------------------------------------------------------------
  function hpBar(ch) {
    const st = ch.stats || {}; const max = st.hpMax; if (max == null) return '';
    const hp = ch.hp == null ? max : ch.hp; const pct = Math.max(0, Math.min(1, hp / max));
    return `<div class="m-hp ${hp === 0 ? 'zero' : pct <= .5 ? 'low' : ''}"><span class="m-hp-txt"><b>${hp}</b>/${max}${ch.hpTemp ? `<span class="hp-temp"> +${ch.hpTemp}</span>` : ''}</span><span class="hp-bar"><span style="width:${Math.round(pct * 100)}%"></span></span></div>`;
  }
  function tokens(n, max) { return `<span class="mini-toks" aria-label="${n} inspiration">${Array.from({ length: Math.max(n, 0) }, () => '<i class="mt on"></i>').join('')}${n ? '' : '<i class="mt"></i>'}</span>`; }

  function memberCard(m, c) {
    const ch = m.character; const st = (ch && ch.stats) || {};
    if (!c.isDm) {
      return `<div class="member ${m.isMe ? 'me' : ''}"><div class="avatar sm">${initial(ch ? ch.name : m.name)}</div>
        <div class="grow"><b>${esc(ch ? ch.name : m.name)}</b>${m.isMe ? ' <span class="pill ember">You</span>' : ''}<div class="tiny mute">${ch ? esc(st.summary || '') + ' · ' : ''}played by ${esc(m.name)}</div></div></div>`;
    }
    return `<div class="member dm tap" data-a="cpMember" data-u="${m.userId}">
      <div class="avatar sm">${initial(ch ? ch.name : m.name)}</div>
      <div class="grow" style="min-width:0">
        <div class="row" style="gap:6px;flex-wrap:wrap"><b>${esc(ch ? ch.name : m.name)}</b>${ch && ch.inspiration ? tokens(ch.inspiration) : ''}${ch && st.conditions && st.conditions.length ? st.conditions.map((k) => `<span class="pill blood">${esc(k)}</span>`).join('') : ''}</div>
        <div class="tiny mute">${ch ? esc(st.summary || '') + ' · ' : '<span style="color:var(--gold)">No character chosen yet</span> · '}${esc(m.name)}</div>
        ${ch ? `${hpBar(ch)}<div class="m-stats"><span><b>${st.ac ?? '–'}</b> AC</span><span><b>${st.init != null ? sign(st.init) : '–'}</b> Init</span><span><b>${st.pp ?? '–'}</b> Perc</span>${st.spellDc ? `<span><b>${st.spellDc}</b> DC</span>` : ''}<span><b>${st.speed ?? '–'}</b> ft</span></div>` : ''}
      </div></div>`;
  }

  function eventLine(ev, c) {
    const p = ev.payload || {}; const t = timeAgo(ev.createdAt);
    const L = {
      inspiration: ['✦', `<b>${esc(p.from)}</b> gave <b>${esc(p.characterName)}</b> Inspiration${p.message ? ` — “${esc(p.message)}”` : ''}${ev.seen ? ' <span class="pill moss">claimed</span>' : ''}`, 'gold'],
      inspiration_spent: ['✧', `<b>${esc(p.characterName)}</b> spent Inspiration`, 'gold'],
      hp: ['♥', `<b>${esc(p.by)}</b> ${Number(p.delta) < 0 ? 'dealt ' + Math.abs(p.delta) + ' damage to' : 'healed'} <b>${esc(p.characterName)}</b>${Number(p.delta) > 0 ? ' for ' + p.delta : ''}`, Number(p.delta) < 0 ? 'blood' : 'moss'],
      member_added: ['+', `<b>${esc(p.playerName)}</b> was added by ${esc(p.by)}`, ''],
      member_joined: ['+', `<b>${esc(p.playerName)}</b> joined with the invite code`, ''],
      character_chosen: ['☗', `<b>${esc(p.playerName)}</b> brings <b>${esc(p.characterName)}</b>`, ''],
      encounter_opened: ['⚔', 'The DM is setting up an encounter', 'ember'],
      combat_started: ['⚔', 'Combat started', 'ember'],
      combat_ended: ['⚑', 'Combat ended', ''],
    }[ev.kind] || ['•', esc(ev.kind), ''];
    return `<div class="feed-row"><span class="feed-ic ${L[2]}">${L[0]}</span><div class="grow small">${L[1]}</div><span class="tiny mute">${t}</span></div>`;
  }

  function viewCampaign() {
    const c = S.campaign;
    if (!c) return `<div class="topbar"><div class="row"><button class="iconbtn" data-a="cpHome">${ICON.back}</button><div class="grow title-block"><div class="name">Campaign</div></div></div></div><main><div class="empty">Loading…</div></main>`;
    const count = c.members.length; const ready = count >= c.minPlayers;
    const mine = c.members.find((m) => m.isMe);
    const enc = c.encounter;
    return `
    <div class="topbar"><div class="row"><button class="iconbtn" data-a="cpHome" aria-label="Back">${ICON.back}</button>
      <div class="grow title-block"><div class="name">${esc(c.name)}</div><div class="sub">${c.isDm ? 'You\'re the DM' : 'DM: ' + esc(c.dm.name)} · ${count}/${c.maxPlayers} players</div></div>
      ${c.isDm ? `<button class="iconbtn" data-a="cpEdit" aria-label="Campaign settings">${ICON.gear}</button>` : ''}</div></div>
    <main class="stack">
      ${window.InitUI && S.init && S.init.campaignId === c.id && !c.isDm ? window.InitUI.banner() : ''}
      <div class="camp-hero">
        <div class="camp-hero-sigil">${initial(c.name)}</div>
        <h2>${esc(c.name)}</h2>
        ${c.description ? `<p>${esc(c.description)}</p>` : ''}
        ${c.isDm ? `<button class="invite-chip" data-a="cpCopy" data-t="${esc(c.inviteCode)}"><span class="tiny mute">INVITE CODE</span><b>${esc(c.inviteCode)}</b>${ICON.copy}</button>` : ''}
        <div class="party-meter">${Array.from({ length: c.maxPlayers }, (_, i) => `<i class="${i < count ? 'on' : ''} ${i < c.minPlayers ? 'min' : ''}"></i>`).join('')}<span class="small ${ready ? '' : 'mute'}">${ready ? `Party ready · ${count} of ${c.maxPlayers}` : `Needs ${c.minPlayers - count} more player${c.minPlayers - count > 1 ? 's' : ''}`}</span></div>
      </div>

      ${enc ? `<button class="combat-cta ${enc.started ? 'live' : ''}" data-a="${c.isDm ? 'cpRun' : 'cpJoinCombat'}">${ICON.sword}<span class="grow"><b>${enc.started ? 'Combat · Round ' + enc.round : 'Encounter being set up'}</b><span class="tiny">${c.isDm ? 'Tap to run it' : 'Tap to join — roll initiative'}</span></span></button>` : ''}

      ${c.isDm ? `<div class="grid2">
          <button class="btn primary" data-a="cpRun">${ICON.sword} ${enc ? 'Resume combat' : 'Run combat'}</button>
          <button class="btn insp-btn" data-a="cpGive">${ICON.star} Give Inspiration</button></div>` : ''}

      ${!c.isDm ? `<div class="section-title">Your character</div>
        ${mine && mine.character ? `<div class="card row"><div class="avatar">${initial(mine.character.name)}</div><div class="grow"><b class="serif" style="font-size:18px">${esc(mine.character.name)}</b><div class="small mute">${esc((mine.character.stats || {}).summary || '')}</div></div><button class="btn sm" data-a="cpPick">Change</button></div>`
        : `<button class="card row tap" style="width:100%;text-align:left;border-color:var(--ember)" data-a="cpPick"><div class="grow"><b>Choose your character</b><div class="small mute">Your DM will see their sheet, and they'll join combat automatically.</div></div><span class="pill ember">Pick</span></button>`}` : ''}

      <div class="section-title">Party</div>
      <div class="list party">${c.members.length ? c.members.map((m) => memberCard(m, c)).join('') : `<div class="li small mute">${c.isDm ? 'No players yet — add them by email or share the invite code.' : 'Nobody here yet.'}</div>`}</div>
      ${c.isDm ? `<button class="btn block" data-a="cpAdd" ${count >= c.maxPlayers ? 'disabled' : ''}>${ICON.plus} Add player${count >= c.maxPlayers ? ' (campaign full)' : ''}</button>` : ''}

      ${c.isDm || (S.library[c.id] || []).length ? `<div class="section-title">Table Library</div>
      <button class="card row tap lib-cta" style="width:100%" data-a="${c.isDm ? 'cpLibrary' : 'cpLibPlayer'}"><div class="grow" style="text-align:left"><b>${c.isDm ? 'Your subclasses, feats, spells & gear' : 'Extra options from your DM'}</b>
        <div class="small mute">${(S.library[c.id] || []).length} entr${(S.library[c.id] || []).length === 1 ? 'y' : 'ies'} · ${c.isDm ? 'players add them from their sheets' : 'add them to your character'}</div></div><span class="pill gold">${c.isDm ? 'Manage' : 'Browse'}</span></button>` : ''}

      <div class="section-title">Table log</div>
      <div class="card feed">${c.events.length ? c.events.map((e) => eventLine(e, c)).join('') : '<div class="small mute">Nothing yet. Things that happen at the table show up here.</div>'}</div>

      ${!c.isDm ? `<button class="btn ghost block danger" data-a="cpLeave">Leave campaign</button>` : ''}
    </main>`;
  }


  // ------------------------------------------------------------------
  // TABLE LIBRARY — the DM's own entries players can add to characters
  // ------------------------------------------------------------------
  async function loadLibraries(only) {
    if (!Cl.user || !S.campaigns) return;
    const ids = only ? [only] : S.campaigns.map((c) => c.id);
    await Promise.all(ids.map(async (id) => { try { S.library[id] = await Cl.rpc('library_list', { p_campaign: id }); } catch (e) { /* not in it anymore */ } }));
    rebuildPack(); syncAllCopies(); softRender();
  }
  const PICKABLE = ['feature', 'spell', 'weapon'];
  function rebuildPack() { const all = [].concat(...Object.values(S.library).map((l) => l || [])); if (H.setLibPack(H.libToPack(all))) H.render(); }
  function libIndex() { const all = {}; for (const list of Object.values(S.library)) for (const e of list || []) all[e.id] = e; return all; }
  function syncAllCopies() {
    const all = libIndex(); let any = false;
    for (const c of S.chars || []) if (H.syncLibCopies(c, all)) { c.updated = Date.now(); any = true; if (Cl.user) Cl.queueSave(c); }
    if (any) Cl.cache(S.chars);
  }
  function libraryCount() { return Object.values(S.library).reduce((n, l) => n + (l || []).filter((e) => PICKABLE.includes(e.type)).length, 0); }
  const campName = (id) => ((S.campaigns || []).find((c) => c.id === id) || (S.campaign && S.campaign.id === id ? S.campaign : null) || { name: 'Campaign' }).name;
  const isDmOf = (id) => !!((S.campaigns || []).find((c) => c.id === id && c.isDm) || (S.campaign && S.campaign.id === id && S.campaign.isDm));
  const typePill = (e) => e.type === 'spell' ? `<span class="pill violet">${e.level ? H.ORD(Number(e.level)) + ' spell' : 'Cantrip'}</span>` : e.type === 'weapon' ? '<span class="pill ember">Weapon</span>'
    : e.type === 'class' ? '<span class="pill gold">Class</span>' : e.type === 'subclass' ? `<span class="pill gold">${esc((E.DB.idx.classes[e.parent] || {}).name ? E.DB.idx.classes[e.parent].name + ' subclass' : 'Subclass')}</span>` : e.type === 'species' ? '<span class="pill gold">Species</span>' : '<span class="pill">Feature</span>';
  const groupsOf = (list) => { const g = {}; for (const e of list || []) (g[e.source || 'Other'] = g[e.source || 'Other'] || []).push(e); return Object.entries(g); };
  function hasEntry(ch, e) { return !!ch && ((ch.custom || []).some((x) => x.lib === e.id) || (ch.inventory || []).some((x) => x.lib === e.id)); }

  function viewLibrary() {
    const id = S.libCampaignId; const list = S.library[id] || []; const dm = isDmOf(id);
    return `
    <div class="topbar"><div class="row"><button class="iconbtn" data-a="cpLibBack" aria-label="Back">${ICON.back}</button>
      <div class="grow title-block"><div class="name">Table Library</div><div class="sub">${esc(campName(id))} · ${list.length} entr${list.length === 1 ? 'y' : 'ies'}</div></div></div></div>
    <main class="stack">
      <div class="card"><b class="serif" style="font-size:18px">Your table's own rules</b>
        <p class="small mute" style="margin:6px 0 0">Add the classes, subclasses, species, feats, spells and gear your table uses. Classes, subclasses and species show up in the character builder; everything else players add from their sheet (Features → Custom). Write each one as a short summary in your own words.</p></div>
      ${dm ? `<button class="btn primary block" data-a="cpLibNew">${ICON.plus} New entry</button>` : ''}
      ${list.length ? groupsOf(list).map(([g, es]) => `<div class="section-title">${esc(g)} · ${es.length}</div><div class="list">${es.map((e) => `
        <div class="li ${dm ? 'tap' : ''}" ${dm ? `data-a="cpLibEdit" data-id="${e.id}"` : ''} style="display:block"><div class="row"><b class="grow">${esc(e.name)}</b>${e.minLevel ? `<span class="pill">Lv ${Number(e.minLevel)}</span>` : ''}${typePill(e)}</div>
          ${e.desc ? `<div class="feat-desc clamp">${esc(H.plain(e.desc))}</div>` : ''}</div>`).join('')}
        ${dm ? `<button class="li tap small" style="width:100%;color:var(--brass)" data-a="cpLibNew" data-source="${esc(g === 'Other' ? '' : g)}">${ICON.plus} Add to ${esc(g)}</button>` : ''}</div>`).join('')
        : `<div class="empty card">${dm ? 'Nothing here yet. Tap <b>New entry</b>. Tip: use <b>Save + next</b> to add a whole subclass in a row.' : 'Your DM hasn\'t added anything yet.'}</div>`}
    </main>`;
  }

  function viewPicker(m) {
    const ch = H.ch(); const pick = (id) => (S.library[id] || []).filter((e) => PICKABLE.includes(e.type));
    const ids = Object.keys(S.library).filter((id) => pick(id).length);
    const lvl = ch ? (ch.levels || []).length : 0;
    return shell("DM's Table Library", `<div class="stack-s">
      <p class="small mute" style="margin:0">Adding to <b>${esc((ch && ch.name) || 'your character')}</b>. Features marked with a level appear on the sheet once you reach it.</p>
      ${ids.length ? ids.map((cid) => `${ids.length > 1 ? `<div class="section-title">${esc(campName(cid))}</div>` : ''}
        ${groupsOf(pick(cid)).map(([g, es]) => { const left = es.filter((e) => !hasEntry(ch, e)).length; return `
        <div class="card" style="padding:0;overflow:hidden"><div class="row" style="padding:12px 14px;border-bottom:1px solid var(--line)"><b class="grow serif" style="font-size:17px">${esc(g)}</b>
          ${left ? `<button class="btn sm primary" data-a="libAddGroup" data-c="${cid}" data-g="${esc(g)}">Add all ${left > 1 ? '(' + left + ')' : ''}</button>` : '<span class="pill moss">All added</span>'}</div>
          <div class="list" style="border:0;border-radius:0">${es.map((e) => { const got = hasEntry(ch, e); return `
            <div class="li"><div class="grow"><div class="row" style="gap:6px"><b>${esc(e.name)}</b>${e.minLevel ? `<span class="pill ${lvl >= e.minLevel ? '' : 'sky'}">Lv ${Number(e.minLevel)}</span>` : ''}${typePill(e)}</div>
              ${e.desc ? `<div class="tiny mute clamp" style="margin-top:2px">${esc(H.plain(e.desc))}</div>` : ''}</div>
              ${got ? '<span class="pill moss">✓ Added</span>' : `<button class="btn sm" data-a="libAdd" data-c="${cid}" data-id="${e.id}">Add</button>`}</div>`; }).join('')}</div></div>`; }).join('')}`).join('')
        : '<div class="empty card">Your DM hasn\'t added anything to the Table Library yet.</div>'}
      </div>`, `<button class="btn primary block" data-a="close">Done</button>`, { full: true });
  }

  function openPicker() {
    if (!H.ch()) return H.flash('Open a character first.');
    H.openModal({ type: 'libpick' });
    loadLibraries();
  }
  function libEntry(cid, id) { return (S.library[cid] || []).find((e) => e.id === id); }
  function addEntries(cid, entries) {
    const ch = H.ch(); if (!ch) return;
    let n = 0; for (const e of entries) if (!hasEntry(ch, e)) { H.addLibEntry(ch, e, cid); n++; }
    H.save(); H.render(); FX.play('claim'); FX.haptic('claim');
    H.flash(n === 1 ? `${entries[0].name} added to ${ch.name || 'your character'}.` : `${n} entries added.`);
  }
  async function librarySave(m, d, more) {
    const cid = m.campaignId; const entry = Object.assign({}, d);
    if (!/^[0-9a-f-]{36}$/i.test(entry.id || '')) delete entry.id;
    const list = await busy(() => Cl.rpc('library_save', { p_campaign: cid, p_entries: [entry] }));
    if (!list) return;
    S.library[cid] = list; FX.play('tick');
    if (more) { S.modal = { type: 'custom', target: 'library', campaignId: cid, campaignName: m.campaignName, d: H.newDraft(d.type, d.act, d.source) }; H.flash(`${d.name} saved. Next one…`); }
    else { S.modal = null; H.flash(`${d.name} saved to the library.`); }
    rebuildPack(); syncAllCopies(); H.render();
  }
  function libraryDelete(m, id) {
    H.askConfirm('Delete this library entry?', 'Players who already added it keep their copy.', 'Delete', async () => {
      const list = await busy(() => Cl.rpc('library_delete', { p_campaign: m.campaignId, p_ids: [id] }));
      if (list) S.library[m.campaignId] = list; rebuildPack(); H.render();
    });
  }

  // ------------------------------------------------------------------
  // ADMIN VIEW
  // ------------------------------------------------------------------
  function viewAdmin() {
    const u = S.adminUsers;
    return `<div class="topbar"><div class="row"><button class="iconbtn" data-a="cpHome">${ICON.back}</button><div class="grow title-block"><div class="name">People</div><div class="sub">Admin · choose who can run campaigns</div></div></div></div>
    <main class="stack">
      <div class="card small mute">New accounts start as <b>Player</b>. Make someone a <b>DM</b> to let them create campaigns. To add people, invite them from Supabase → Authentication → Users, or have them sign up here.</div>
      ${u == null ? '<div class="empty">Loading…</div>' : `<div class="list">${u.map((x) => `<div class="li"><div class="avatar sm">${initial(x.displayName)}</div>
        <div class="grow" style="min-width:0"><b>${esc(x.displayName)}</b>${x.isAdmin ? ' <span class="pill violet">Admin</span>' : ''}<div class="tiny mute" style="overflow:hidden;text-overflow:ellipsis">${esc(x.email || '')} · ${x.characters} character${x.characters === 1 ? '' : 's'}${x.campaigns ? ' · ' + x.campaigns + ' campaign' + (x.campaigns > 1 ? 's' : '') : ''}</div></div>
        <div class="seg" style="flex:none"><button class="${x.role === 'player' ? 'on' : ''}" data-a="cpSetRole" data-u="${x.id}" data-r="player">Player</button><button class="${x.role === 'dm' ? 'on' : ''}" data-a="cpSetRole" data-u="${x.id}" data-r="dm">DM</button></div></div>`).join('')}</div>`}
    </main>`;
  }

  // ------------------------------------------------------------------
  // MODALS
  // ------------------------------------------------------------------
  function shell(title, body, foot, opts = {}) {
    return `<div class="scrim" data-a="scrim"><div class="sheet ${opts.full ? 'full' : ''}" role="dialog" aria-label="${esc(title)}">${opts.full ? '' : '<div class="grab"></div>'}
      <header><div class="grow"><h3>${title}</h3>${opts.sub ? `<div class="small mute">${opts.sub}</div>` : ''}</div><button class="iconbtn" data-a="close" aria-label="Close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></header>
      <div class="body">${body}</div>${foot ? `<footer>${foot}</footer>` : ''}</div></div>`;
  }
  function modal(m) {
    const c = S.campaign; const p = Cl.profile || {};
    switch (m.type) {
      case 'libpick': return viewPicker(m);
      case 'cpCreate': return shell('New campaign', `<div class="stack-s">
          <label class="small mute" for="cpName">Name</label><input id="cpName" maxlength="80" placeholder="e.g. Curse of the Ember Crown">
          <label class="small mute" for="cpDesc">Pitch (optional)</label><textarea id="cpDesc" maxlength="500" placeholder="A one-line hook your players will see."></textarea>
          <div class="small mute">Campaigns hold ${p.minPlayers || 2}–${p.maxPlayers || 6} players.</div></div>`,
        `<button class="btn primary block" data-a="cpCreateDo">Create campaign</button>`);
      case 'cpEdit': return shell('Campaign settings', `<div class="stack-s">
          <label class="small mute" for="cpName">Name</label><input id="cpName" maxlength="80" value="${esc(c.name)}">
          <label class="small mute" for="cpDesc">Pitch</label><textarea id="cpDesc" maxlength="500">${esc(c.description)}</textarea>
          <button class="btn primary block" data-a="cpEditDo">Save</button>
          <div class="section-title">Invite code</div>
          <div class="row"><b class="serif grow" style="font-size:24px;letter-spacing:.2em">${esc(c.inviteCode)}</b><button class="btn sm" data-a="cpRegen">New code</button></div>
          <div class="small mute">A new code stops the old one from working. Players already in stay in.</div>
          <div class="section-title">Danger zone</div>
          <button class="btn danger block" data-a="cpDelete">Delete campaign</button></div>`);
      case 'cpAdd': return shell('Add a player', `<div class="stack-s">
          <label class="small mute" for="cpEmail">Their account email</label><input id="cpEmail" type="email" inputmode="email" autocapitalize="off" placeholder="friend@example.com">
          <button class="btn primary block" data-a="cpAddDo">Add to ${esc(c.name)}</button>
          <div class="section-title">Or share the invite code</div>
          <button class="invite-chip wide" data-a="cpCopy" data-t="${esc(c.inviteCode)}"><span class="tiny mute">INVITE CODE</span><b>${esc(c.inviteCode)}</b>${ICON.copy}</button>
          <div class="small mute">They tap <b>Join with code</b> on their Home screen. ${c.members.length}/${c.maxPlayers} seats taken.</div></div>`);
      case 'cpJoin': return shell('Join a campaign', `<div class="stack-s">
          <label class="small mute" for="cpCode">Invite code from your DM</label>
          <input id="cpCode" class="code-input" maxlength="6" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="ABC123"></div>`,
        `<button class="btn primary block" data-a="cpJoinDo">Join</button>`);
      case 'cpPick': {
        const mine = c.members.find((x) => x.isMe); const curId = mine && mine.character && mine.character.id;
        const built = S.chars.filter((x) => x.levels && x.levels.length);
        return shell('Choose your character', `<div class="stack-s">${built.length ? built.map((x) => { const s = E.compute(x); return `
          <div class="card pick row ${x.id === curId ? 'on' : ''}" data-a="cpPickDo" data-id="${x.id}"><div class="avatar sm">${initial(x.name)}</div><div class="grow"><b>${esc(x.name || 'Unnamed hero')}</b><div class="small mute">Level ${s.total} ${esc(s.species ? s.species.name : '')} ${esc(s.classes.map((k) => k.def ? k.def.name : k.id).join(' / '))}</div></div><div class="check"></div></div>`; }).join('')
          : '<div class="card small mute">You haven\'t built a character yet. Make one from Home first.</div>'}
          ${curId ? '<button class="btn ghost block sm" data-a="cpPickDo" data-id="">Play without a character for now</button>' : ''}</div>`);
      }
      case 'cpMember': {
        const mem = c.members.find((x) => x.userId === m.u); if (!mem) return '';
        const ch = mem.character; const st = (ch && ch.stats) || {};
        return shell(esc(ch ? ch.name : mem.name), `<div class="stack-s">
          ${ch ? `<div class="card"><div class="small mute">${esc(st.summary || '')} · played by ${esc(mem.name)}</div>${hpBar(ch)}
            <div class="m-stats big"><span><b>${st.ac ?? '–'}</b> AC</span><span><b>${st.init != null ? sign(st.init) : '–'}</b> Init</span><span><b>${st.pp ?? '–'}</b> Passive Perc.</span><span><b>${st.pi ?? '–'}</b> Insight</span><span><b>${st.speed ?? '–'}</b> Speed</span>${st.spellDc ? `<span><b>${st.spellDc}</b> Spell DC</span>` : ''}</div>
            ${st.scores ? `<div class="m-scores">${E.ABIL.map((a) => `<div><span>${a.toUpperCase()}</span><b>${sign(E.mod(st.scores[a]))}</b><i>${st.scores[a]}</i></div>`).join('')}</div>` : ''}
            <div class="row" style="margin-top:8px"><span class="small mute grow">Inspiration</span>${tokens(ch.inspiration || 0)}</div></div>
          <div class="grid2"><button class="btn primary" data-a="cpPeek" data-id="${ch.id}">View full sheet</button><button class="btn insp-btn" data-a="cpGive" data-id="${ch.id}">${ICON.star} Inspire</button></div>
          <div class="section-title">Hit points</div>
          <input id="cpHpAmt" type="number" inputmode="numeric" placeholder="Amount" style="font-size:20px;text-align:center" aria-label="Amount">
          <div class="grid2" style="grid-template-columns:repeat(3,1fr)"><button class="btn dmg" data-a="cpHpDo" data-id="${ch.id}" data-k="dmg">Damage</button><button class="btn heal" data-a="cpHpDo" data-id="${ch.id}" data-k="heal">Heal</button><button class="btn temp" data-a="cpHpDo" data-id="${ch.id}" data-k="temp">Temp</button></div>`
          : `<div class="card small mute">${esc(mem.name)} hasn't picked a character for this campaign yet.</div>`}
          <div class="section-title">Player</div>
          <button class="btn danger block" data-a="cpRemove" data-u="${mem.userId}">Remove ${esc(mem.name)} from campaign</button></div>`);
      }
      case 'cpGive': {
        const withChars = c.members.filter((x) => x.character);
        const sel = m.sel || [];
        return shell('Award Inspiration', `<div class="stack-s">
          <div class="give-coin">${FX.COIN}</div>
          <div class="small mute center">Their phone lights up with a celebration. Max ${c.inspirationMax || 5} tokens each.</div>
          <div class="section-title">To</div>
          ${withChars.length ? `<div class="chips">${withChars.map((x) => `<button class="chip ${sel.includes(x.character.id) ? 'on' : ''}" data-a="cpGiveSel" data-id="${x.character.id}">${esc(x.character.name)}${x.character.inspiration ? ` · ✦${x.character.inspiration}` : ''}</button>`).join('')}
            <button class="chip ${sel.length === withChars.length ? 'on' : ''}" data-a="cpGiveAll">Whole party</button></div>` : '<div class="small mute">Nobody has chosen a character yet.</div>'}
          <div class="section-title">For</div>
          <div class="chips">${PRESETS.map((t) => `<button class="chip ${m.msg === t ? 'on' : ''}" data-a="cpGiveMsg" data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div>
          <textarea id="cpGiveTxt" maxlength="200" placeholder="Say why (optional) — they'll see it">${esc(m.msg || '')}</textarea></div>`,
        `<button class="btn primary block give-send" data-a="cpGiveDo" ${sel.length ? '' : 'disabled'}>${ICON.star} Send Inspiration${sel.length > 1 ? ' ×' + sel.length : ''}</button>`);
      }
      case 'profile': {
        const tog = (k, label, sub) => `<label class="li"><div class="grow"><b>${label}</b>${sub ? `<div class="tiny mute">${sub}</div>` : ''}</div><input type="checkbox" class="switch" ${FX.prefs[k] ? 'checked' : ''} data-ipref="${k}"></label>`;
        return shell('You', `<div class="stack-s">
          <div class="row"><div class="avatar lg">${initial(p.displayName)}</div><div class="grow"><b class="serif" style="font-size:20px">${esc(p.displayName || '')}</b><div class="small mute">${esc(p.email || (Cl.user && Cl.user.email) || '')}</div>
            <div class="row" style="gap:6px;margin-top:4px">${p.role === 'dm' ? '<span class="pill gold">Dungeon Master</span>' : '<span class="pill">Player</span>'}${p.isAdmin ? '<span class="pill violet">Admin</span>' : ''}</div></div></div>
          <label class="small mute" for="pfName">Display name</label><div class="row"><input id="pfName" maxlength="40" value="${esc(p.displayName || '')}"><button class="btn sm" data-a="cpSaveName">Save</button></div>
          <div class="small mute">Characters: ${S.chars.length} of ${p.characterLimit || 4}</div>
          <div class="section-title">Alerts</div>
          <div class="list">${tog('sound', 'Sound effects', 'Turn alerts, Inspiration, level-ups')}${tog('vibe', 'Vibration', navigator.vibrate ? '' : 'iPhone: light taps only')}${tog('silent', 'Play through silent mode', 'iPhone ring/silent switch')}
            <div class="li"><span class="grow small mute">Try them out</span><button class="btn sm" data-a="cpTestInsp">✦ Inspiration</button><button class="btn sm" data-a="iTest">Turn</button></div></div>
          <div class="section-title">Password</div>
          <div class="row"><input id="pfPass" type="password" autocomplete="new-password" placeholder="New password" minlength="6"><button class="btn sm" data-a="cpSavePass">Change</button></div>
          ${p.isAdmin ? `<button class="btn block" data-a="cpAdmin">${ICON.users} Manage people & roles</button>` : ''}
          <button class="btn danger block" data-a="cpSignOut">Sign out</button></div>`);
      }
      case 'inspiration': {
        const ch = H.ch(); const n = Number(ch.inspiration || 0); const max = (Cl.profile && Cl.profile.inspirationMax) || 5;
        const peek = S.view === 'peek'; const cloud = S.mode === 'cloud' && Cl.user;
        return shell('Heroic Inspiration', `<div class="stack-s center">
          <div class="give-coin ${n ? '' : 'dim'}">${FX.COIN}</div>
          <div class="serif" style="font-size:30px;font-weight:700">${n} <span class="mute" style="font-size:18px">token${n === 1 ? '' : 's'}</span></div>
          <p class="small mute" style="text-align:left">Spend one to <b>reroll any die</b> right after you roll it and use the new roll — or give it to an ally who could use it. ${cloud ? 'Your DM awards these.' : ''}</p>
          ${!cloud && !peek ? `<div class="row" style="justify-content:center"><div class="counter"><button data-a="inspAdj" data-d="-1" aria-label="Remove one">−</button><span class="n">${n}</span><button data-a="inspAdj" data-d="1" aria-label="Add one">+</button></div></div>` : ''}</div>`,
          peek ? `<button class="btn primary block" data-a="cpGive" data-id="${ch.id}">${ICON.star} Give ${esc(ch.name)} Inspiration</button>`
            : n ? `<button class="btn primary block give-send" data-a="inspSpend">✦ Spend one</button>` : (cloud ? '<div class="small mute center grow">None right now — impress your DM!</div>' : ''));
      }
    }
    return '';
  }

  // ------------------------------------------------------------------
  // Actions
  // ------------------------------------------------------------------
  const val = (sel) => (($(sel) || {}).value || '').trim();
  async function busy(fn) { try { return await fn(); } catch (e) { H.flash(e.message); return undefined; } }

  Object.assign(A, {
    cpAuthMode: (d) => { S.auth.mode = d.m; S.auth.err = ''; S.auth.info = ''; H.render(); },
    cpGuest: () => { S.guest = true; S.mode = 'guest'; try { S.chars = JSON.parse(localStorage.getItem('hs.chars') || '[]'); } catch (e) { S.chars = []; } localStorage.setItem('hs.guestMode', '1'); S.view = 'home'; H.render(); },
    cpSignIn: () => { localStorage.removeItem('hs.guestMode'); S.guest = false; S.view = 'auth'; S.auth.mode = 'signin'; H.render(); },
    cpAuthSubmit: async () => {
      const a = S.auth; a.err = ''; a.info = '';
      if (a.mode !== 'newpw' && !/^\S+@\S+\.\S+$/.test(a.email)) { a.err = 'Enter a valid email.'; return H.render(); }
      if ((a.mode === 'signin' || a.mode === 'signup' || a.mode === 'newpw') && a.password.length < 6) { a.err = 'Passwords are at least 6 characters.'; return H.render(); }
      if (a.mode === 'signup' && !a.name.trim()) { a.err = 'Tell your table what to call you.'; return H.render(); }
      a.busy = true; H.render();
      try {
        if (a.mode === 'signin') await Cl.signIn(a.email, a.password);
        else if (a.mode === 'signup') { const r = await Cl.signUp(a.email, a.password, a.name.trim()); if (r.needsConfirm) { a.mode = 'signin'; a.info = 'Check your email to confirm your account, then sign in.'; } }
        else if (a.mode === 'reset') { await Cl.resetPassword(a.email); a.info = 'If that email has an account, a reset link is on its way.'; }
        else if (a.mode === 'newpw') { await Cl.updatePassword(a.password); a.info = ''; a.mode = 'signin'; S.view = 'home'; H.flash('Password updated.'); }
        a.password = a.mode === 'signin' && !a.info ? '' : a.password;
      } catch (e) { a.err = e.message; }
      a.busy = false; H.render();
    },
    cpProfile: () => { H.openModal({ type: 'profile' }); },
    cpSaveName: () => busy(async () => { Cl.profile = await Cl.rpc('update_profile', { p_display_name: val('#pfName') }); H.flash('Saved.'); H.render(); }),
    cpSavePass: () => busy(async () => { const pw = val('#pfPass'); if (pw.length < 6) throw new Error('Passwords are at least 6 characters.'); await Cl.updatePassword(pw); H.flash('Password changed.'); }),
    cpSignOut: () => H.askConfirm('Sign out?', 'Your characters are saved to your account.', 'Sign out', async () => { await Cl.signOut(); onSignedOut(); }),
    cpTestInsp: () => { H.closeModal(); FX.inspiration({ from: 'Your DM', message: 'This is what it looks like!', characterName: (H.ch() || S.chars[0] || {}).name || 'Your hero', total: 1, max: (Cl.profile && Cl.profile.inspirationMax) || 5 }); },
    cpAdmin: async () => { S.modal = null; S.view = 'admin'; S.adminUsers = null; H.render(); await busy(async () => { S.adminUsers = await Cl.rpc('admin_list_users'); }); H.render(); },
    cpSetRole: (d) => busy(async () => { S.adminUsers = await Cl.rpc('admin_set_role', { p_user: d.u, p_role: d.r }); if (Cl.user && d.u === Cl.user.id) await Cl.loadProfile(); H.render(); FX.play('tick'); }),
    cpHome: () => { unwatchCampaign(); S.view = 'home'; S.campaign = null; window.scrollTo(0, 0); refreshListSoon(); H.render(); },
    cpOpen: (d) => open(d.id),
    cpCreate: () => H.openModal({ type: 'cpCreate' }),
    cpCreateDo: () => busy(async () => { const c = await Cl.rpc('create_campaign', { p_name: val('#cpName'), p_description: val('#cpDesc') }); S.campaign = c; await refreshCampaigns(); FX.play('claim'); FX.burst(innerWidth / 2, innerHeight / 3, { n: 60 }); open(c.id); }),
    cpEdit: () => H.openModal({ type: 'cpEdit' }),
    cpEditDo: () => busy(async () => { S.campaign = await Cl.rpc('update_campaign', { p_id: S.campaign.id, p_name: val('#cpName'), p_description: val('#cpDesc') }); H.closeModal(); H.flash('Saved.'); }),
    cpRegen: () => busy(async () => { S.campaign = await Cl.rpc('regenerate_invite', { p_id: S.campaign.id }); H.render(); }),
    cpDelete: () => H.askConfirm('Delete ' + S.campaign.name + '?', 'Players are removed and the table log is erased. Their characters are not deleted.', 'Delete campaign', async () => { await busy(() => Cl.rpc('delete_campaign', { p_id: S.campaign.id })); unwatchCampaign(); S.campaign = null; S.view = 'home'; await refreshCampaigns(); H.render(); }),
    cpCopy: (d) => { try { navigator.clipboard.writeText(d.t); H.flash('Invite code copied: ' + d.t); } catch (e) { H.flash('Code: ' + d.t); } },
    cpAdd: () => H.openModal({ type: 'cpAdd' }),
    cpAddDo: () => busy(async () => { S.campaign = await Cl.rpc('add_player_by_email', { p_campaign: S.campaign.id, p_email: val('#cpEmail') }); H.closeModal(); FX.play('claim'); H.flash('Player added.'); watchCampaign(S.campaign); }),
    cpJoin: () => H.openModal({ type: 'cpJoin' }),
    cpJoinDo: () => busy(async () => { const id = await Cl.rpc('join_campaign', { p_code: val('#cpCode') }); await refreshCampaigns(); FX.play('claim'); await open(id); if (!S.campaign.members.find((m) => m.isMe).character) H.openModal({ type: 'cpPick' }); }),
    cpPick: () => H.openModal({ type: 'cpPick' }),
    cpPickDo: (d) => busy(async () => { await Cl.flush(); S.campaign = await Cl.rpc('choose_campaign_character', { p_campaign: S.campaign.id, p_character: d.id || null }); H.closeModal(); refreshListSoon(); if (d.id) FX.play('claim'); }),
    cpLeave: () => H.askConfirm('Leave ' + S.campaign.name + '?', 'You can rejoin with the invite code.', 'Leave', async () => { await busy(() => Cl.rpc('remove_member', { p_campaign: S.campaign.id, p_user: Cl.user.id })); unwatchCampaign(); S.view = 'home'; await refreshCampaigns(); H.render(); }),
    cpMember: (d) => H.openModal({ type: 'cpMember', u: d.u }),
    cpRemove: (d) => { const mem = S.campaign.members.find((x) => x.userId === d.u); H.askConfirm('Remove ' + mem.name + '?', 'They leave the campaign (and any running combat). Their characters are not deleted.', 'Remove', async () => { await busy(() => Cl.rpc('remove_member', { p_campaign: S.campaign.id, p_user: d.u })); await loadCampaign(S.campaign.id); H.render(); }); },
    cpHpDo: (d) => busy(async () => {
      const amt = Number(val('#cpHpAmt')); if (!amt) throw new Error('Enter an amount.');
      const args = { p_campaign: S.campaignId || (S.peek && S.peek.campaignId), p_character: d.id, p_dmg: 0, p_heal: 0, p_temp: 0 }; args['p_' + d.k] = amt;
      const r = await Cl.rpc('dm_adjust_hp', args);
      H.flash(`Now ${r.hp}/${r.hpMax}${r.hpTemp ? ' +' + r.hpTemp : ''}`); H.closeModal();
      if (S.view === 'peek') await refreshPeek(); else { await loadCampaign(S.campaign.id); H.render(); }
    }),
    cpPeek: (d) => peek(S.campaign.id, d.id),
    cpPeekBack: () => { S.view = 'campaign'; S.peek = null; S.tab = 'main'; H.render(); refreshCampaignSoon(); },
    cpPeekHp: () => { const c = H.ch(); const s = E.compute(c); H.openModal({ type: 'detail', title: c.name, sub: 'Changes go straight to their character sheet',
      body: `<div class="center"><div class="serif" style="font-size:44px;font-weight:700">${s.hpCurrent}<span class="mute" style="font-size:22px"> / ${s.hpMax}</span></div>${s.tempHp ? `<div style="color:var(--sky)">+${s.tempHp} temporary</div>` : ''}</div>
        <input id="cpHpAmt" type="number" inputmode="numeric" placeholder="Amount" style="font-size:22px;text-align:center;margin-top:12px" aria-label="Amount">
        <div class="grid2" style="grid-template-columns:repeat(3,1fr);margin-top:10px"><button class="btn dmg" data-a="cpHpDo" data-id="${c.id}" data-k="dmg">Damage</button><button class="btn heal" data-a="cpHpDo" data-id="${c.id}" data-k="heal">Heal</button><button class="btn temp" data-a="cpHpDo" data-id="${c.id}" data-k="temp">Temp</button></div>` }); },
    cpGive: (d) => { const c = S.campaign; const withChars = c ? c.members.filter((x) => x.character) : []; H.openModal({ type: 'cpGive', sel: d.id ? [d.id] : withChars.length === 1 ? [withChars[0].character.id] : [], msg: '' }); },
    cpGiveSel: (d) => { const m = S.modal; m.msg = val('#cpGiveTxt'); const i = m.sel.indexOf(d.id); if (i >= 0) m.sel.splice(i, 1); else m.sel.push(d.id); FX.play('tick'); H.render(); },
    cpGiveAll: () => { const m = S.modal; m.msg = val('#cpGiveTxt'); const all = S.campaign.members.filter((x) => x.character).map((x) => x.character.id); m.sel = m.sel.length === all.length ? [] : all; FX.play('tick'); H.render(); },
    cpGiveMsg: (d) => { S.modal.msg = S.modal.msg === d.t ? '' : d.t; H.render(); },
    cpGiveDo: (d, el) => busy(async () => {
      const m = S.modal; const msg = val('#cpGiveTxt');
      const b = el.getBoundingClientRect();
      const res = await Cl.rpc('grant_inspiration', { p_campaign: S.campaign.id, p_characters: m.sel, p_message: msg });
      FX.play('claim'); FX.haptic('claim'); FX.burst(b.left + b.width / 2, b.top, { n: 90, shape: 'mix', speed: 9 });
      H.closeModal();
      H.showToast({ what: 'Inspiration sent', total: '✦', how: res.map((r) => `${r.name} (${r.total})`).join(', ') }, 3500);
      if (S.view === 'peek') await refreshPeek(); else { await loadCampaign(S.campaign.id); H.render(); }
    }),
    cpLibrary: () => { S.libCampaignId = S.campaign.id; S.view = 'library'; window.scrollTo(0, 0); H.render(); loadLibraries(S.campaign.id); },
    cpLibBack: () => { S.view = 'campaign'; H.render(); },
    cpLibNew: (d) => { const t = { Classes: 'class', Subclasses: 'subclass', Species: 'species' }[d.source] || 'feature';
      H.openModal({ type: 'custom', target: 'library', campaignId: S.libCampaignId, campaignName: campName(S.libCampaignId), d: H.newDraft(t, '', t === 'feature' ? d.source || '' : undefined) }); },
    cpLibEdit: (d) => {
      const e = libEntry(S.libCampaignId, d.id); if (!e) return;
      const dd = JSON.parse(JSON.stringify(e)); delete dd.updatedAt;
      if (dd.type === 'spell') { dd.roll = dd.atk ? 'attack' : dd.save ? 'save' : ''; if (!dd.atk) dd.atk = 'ranged'; if (!dd.save) dd.save = 'dex'; dd.healMod = dd.healMod !== false; }
      H.openModal({ type: 'custom', target: 'library', edit: true, campaignId: S.libCampaignId, campaignName: campName(S.libCampaignId), d: dd });
    },
    cpLibPlayer: () => {
      const mine = S.campaign.members.find((m) => m.isMe); const cid = mine && mine.character && mine.character.id;
      if (cid && S.chars.find((x) => x.id === cid)) S.cur = cid;
      if (!H.ch()) { if (S.chars.length) S.cur = S.chars[0].id; else return H.flash('Make a character first.'); }
      openPicker();
    },
    libAdd: (d) => { const e = libEntry(d.c, d.id); if (e) addEntries(d.c, [e]); },
    libAddGroup: (d) => addEntries(d.c, (S.library[d.c] || []).filter((e) => PICKABLE.includes(e.type) && (e.source || 'Other') === d.g)),
    cpRun: () => window.InitUI.runCombat(S.campaign.id, S.campaign.name),
    cpJoinCombat: () => window.InitUI.joinCombat(S.campaign.id, S.campaign.name),
    cpImportGuest: () => busy(async () => {
      let guest = JSON.parse(localStorage.getItem('hs.chars') || '[]').filter((c) => c && c.levels && c.levels.length);
      const limit = (Cl.profile && Cl.profile.characterLimit) || 4; let n = 0;
      for (const g of guest) {
        if (S.chars.length >= limit) { H.flash(`Account limit is ${limit} characters — ${guest.length - n} left on this device.`); break; }
        const c = JSON.parse(JSON.stringify(g)); c.id = uuid(); c.inspiration = Number(c.inspiration === true ? 1 : c.inspiration || 0);
        const st = Cl.statsOf(c);
        await Cl.rpc('save_character', { p_id: c.id, p_name: c.name || '', p_data: c, p_stats: st });
        S.chars.push(c); n++;
        guest = guest.filter((x) => x !== g);
      }
      localStorage.setItem('hs.chars', JSON.stringify(guest)); Cl.cache(S.chars);
      if (n) { FX.play('claim'); H.flash(`Added ${n} character${n > 1 ? 's' : ''} to your account.`); }
      H.render();
    }),
    inspSpend: async () => {
      const c = H.ch(); if (!c) return;
      const el = document.querySelector('.give-coin');
      if (S.mode === 'cloud' && Cl.user) {
        try { await Cl.flush(); c.inspiration = await Cl.rpc('spend_inspiration', { p_id: c.id }); } catch (e) { return H.flash(e.message); }
      } else { c.inspiration = Math.max(0, (c.inspiration || 0) - 1); H.save(); }
      FX.spendBurst(el); H.closeModal();
      H.showToast({ what: 'Inspiration spent', total: '✦', how: 'Reroll that die and take the new result!' }, 3500);
    },
    inspAdj: (d) => { const c = H.ch(); c.inspiration = Math.max(0, Math.min(9, Number(c.inspiration || 0) + Number(d.d))); if (Number(d.d) > 0) FX.play('claim'); H.save(); H.render(); },
  });

  // DM: read-only view of a player's full sheet
  async function peek(campaignId, charId) {
    await busy(async () => {
      const row = await Cl.rpc('campaign_character', { p_campaign: campaignId, p_character: charId });
      S.peek = { campaignId, char: Cl.fromRow(row), owner: row.ownerName };
      S.modal = null; S.view = 'peek'; S.tab = 'main'; window.scrollTo(0, 0); H.render();
    });
  }
  async function refreshPeek() {
    if (!S.peek) return;
    try { const row = await Cl.rpc('campaign_character', { p_campaign: S.peek.campaignId, p_character: S.peek.char.id }); S.peek.char = Cl.fromRow(row); H.render(); } catch (e) {}
  }

  function uuid() { return (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16); })); }

  // Inputs on the auth screen keep their values across re-renders
  document.addEventListener('input', (e) => { const t = e.target; if (t.dataset.auth) S.auth[t.dataset.auth] = t.value; });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.dataset && e.target.dataset.auth) { e.preventDefault(); A.cpAuthSubmit(); }
    if (e.key === 'Enter' && e.target.id === 'cpCode') { e.preventDefault(); A.cpJoinDo(); }
    if (e.key === 'Enter' && e.target.id === 'cpEmail') { e.preventDefault(); A.cpAddDo(); }
  });

  // Hook Cloud events
  Cl.on('auth', (event) => { if (Cl.user) onSignedIn(); else if (S.mode === 'cloud' && !S.guest) onSignedOut(); });
  Cl.on('recovery', () => { S.view = 'auth'; S.auth.mode = 'newpw'; S.auth.err = ''; S.auth.info = 'Choose a new password for your account.'; H.render(); });
  Cl.on('status', () => { if (S.view === 'home') softRender(); });
  Cl.on('saveError', (msg) => H.flash('Couldn\'t save: ' + msg));

  window.CampaignUI = {
    viewAuth, viewCampaign, viewAdmin, modal, homeHeader, homeCampaigns, guestImportCard, onSignedIn, open,
    campaigns: () => S.campaigns, campaignById: (id) => (S.campaigns || []).find((c) => c.id === id) || (S.campaign && S.campaign.id === id ? { id, name: S.campaign.name, isDm: S.campaign.isDm, myCharacterId: ((S.campaign.members.find((m) => m.isMe) || {}).character || {}).id } : null),
    refreshListSoon, refreshPeek, uuid, viewLibrary, libraryCount, openPicker, librarySave, libraryDelete, loadLibraries,
  };
})();
