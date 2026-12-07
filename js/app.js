/* =====================================================================
   Hearthsheet UI — vanilla JS, re-render on state change.
   ===================================================================== */
(function () {
  const E = window.Engine;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sign = E.sign;
  const ORD = (n) => (n === 0 ? 'Cantrip' : n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : n + 'th');
  const TIME = { action: 'Action', bonus: 'Bonus Action', reaction: 'Reaction' };
  const AB = E.ABIL; const ABN = E.ABIL_NAME;
  const ABS = { str: 'STR', dex: 'DEX', con: 'CON', int: 'INT', wis: 'WIS', cha: 'CHA' };
  const STD = [15, 14, 13, 12, 10, 8];
  const PB_COST = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
  const uid = () => Math.random().toString(36).slice(2, 10);

  const I = {
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z"/></svg>',
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>',
    dots: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
    main: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z"/></svg>',
    sword: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2"/></svg>',
    spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6"/></svg>',
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 016.5 17H20V3H6.5A2.5 2.5 0 004 5.5zM4 19.5A2.5 2.5 0 006.5 22H20v-5"/></svg>',
    bag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 7h12l1 14H5zM9 7a3 3 0 016 0"/></svg>',
    scroll: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h10a2 2 0 002-2V5a2 2 0 00-2-2H8M8 21a2 2 0 01-2-2V7H3V5a2 2 0 012-2h3M8 21a2 2 0 002-2v-2M12 8h5M12 12h5"/></svg>',
    die: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M12 2v20M3 7l9 5 9-5"/></svg>',
  };

  // ------------------------------------------------------------------
  // State & storage
  // ------------------------------------------------------------------
  const LS = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  const S = { mode: 'guest', chars: LS.get('hs.chars', []), cur: null, view: 'home', tab: 'main', step: 0, modal: null, toast: null, spellFilter: 'all', sitePack: null, localPacks: LS.get('hs.packs', []), libPack: null };
  try { localStorage.removeItem('hs.libPack'); } catch (e) {}
  const ch = () => (S.view === 'peek' && S.peek ? S.peek.char : S.chars.find((c) => c.id === S.cur));
  const Cl = () => window.Cloud;
  const cloudOn = () => S.mode === 'cloud' && Cl() && Cl().user;
  function save() {
    if (S.view === 'peek') return;                       // DM viewing someone else's sheet: read-only
    const c = ch(); if (c) { c.updated = Date.now(); if (window.Library) window.Library.beforeSave(c); }
    if (cloudOn()) { Cl().cache(S.chars); if (c) Cl().queueSave(c); }
    else LS.set('hs.chars', S.chars);
    if (c && window.Library) window.Library.noteChange(c);
  }
  // Save one specific character (used by background bookkeeping, e.g. progression history)
  function persistChar(c) {
    if (!c || S.view === 'peek' && S.peek && S.peek.char === c) return;
    if (cloudOn()) { Cl().cache(S.chars); Cl().queueSave(c); } else LS.set('hs.chars', S.chars);
  }
  const charLimit = () => (cloudOn() && Cl().profile ? Cl().profile.characterLimit || 4 : Infinity);
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (k) => { const r = (Math.random() * 16) | 0; return (k === 'x' ? r : (r & 0x3) | 0x8).toString(16); }));
  function commit() { save(); render(); }
  let sheet = null;

  // ------------------------------------------------------------------
  // Content
  // ------------------------------------------------------------------
  // Several content files (site + GitHub URLs) are merged in order; later ones win on matching ids
  function mergePacks(a, b) {
    const out = Object.assign({}, a);
    for (const [k, v] of Object.entries(b)) {
      if (Array.isArray(v) && Array.isArray(out[k])) { const m = new Map(out[k].map((x) => [x && x.id, x])); v.forEach((x) => m.set(x && x.id, x)); out[k] = [...m.values()]; }
      else if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object') out[k] = Object.assign({}, out[k], v);
      else out[k] = v;
    }
    return out;
  }
  function contentPacks() {
    const packs = [];
    const all = [S.sitePack, ...S.localPacks.filter((p) => p.enabled !== false).map((p) => p.data)].filter(Boolean);
    const replace = all.reduce((acc, p) => (p.replaceSrd === true ? ['classes','species','backgrounds','feats','spells'] : Array.isArray(p.replaceSrd) ? acc.concat(p.replaceSrd) : acc), []);
    const srd = Object.assign({}, window.SRD_CONTENT);
    for (const k of replace) srd[k] = [];
    packs.push(srd, ...all);
    return packs;
  }
  function reloadContent() {
    const packs = contentPacks();
    if (S.libPack) packs.push(S.libPack);
    E.loadContent(packs);
  }
  function setLibPack(pack) {
    const key = JSON.stringify(pack || null); if (key === S._libPackKey) return false;
    S._libPackKey = key; S.libPack = pack; reloadContent(); return true;
  }

  // ------------------------------------------------------------------
  // Render
  // ------------------------------------------------------------------
  function render() {
    const app = $('#app');
    const y = window.scrollY;
    const mb = $('.sheet .body'); const my = mb ? mb.scrollTop : 0;
    const c = ch();
    sheet = c ? E.compute(c) : null;
    let html = '';
    const CU = window.CampaignUI;
    if (S.view === 'init' && window.InitUI) html = window.InitUI.view();
    else if (S.view === 'auth' && CU) html = CU.viewAuth();
    else if (S.view === 'campaign' && CU) html = CU.viewCampaign();
    else if (S.view === 'admin' && CU) html = CU.viewAdmin();
    else if ((S.view === 'rules' || S.view === 'library') && window.Library) { S.view = 'rules'; html = window.Library.viewRules(); }
    else if (S.view === 'peek' && S.peek) html = viewSheet(c, sheet);
    else if (S.view === 'home' || !c && S.view !== 'content') html = viewHome();
    else if (S.view === 'content') html = viewContent();
    else if (S.view === 'builder') html = viewBuilder(c, sheet);
    else html = viewSheet(c, sheet);
    app.innerHTML = html;
    if (S._lastView !== S.view + (S.view === 'campaign' ? S.campaignId : '') + (S.view === 'sheet' ? S.cur + S.tab : '')) {
      S._lastView = S.view + (S.view === 'campaign' ? S.campaignId : '') + (S.view === 'sheet' ? S.cur + S.tab : '');
      app.classList.remove('view-enter'); void app.offsetWidth; app.classList.add('view-enter');
      clearTimeout(S._enterT); S._enterT = setTimeout(() => app.classList.remove('view-enter'), 700);
    }
    $('#modal-root').innerHTML = S.modal ? viewModal(S.modal) : '';
    $('#toast-root').innerHTML = S.toast ? viewToast(S.toast) : '';
    document.body.style.overflow = S.modal ? 'hidden' : '';
    document.body.dataset.view = S.view;
    window.scrollTo(0, y);
    const mb2 = $('.sheet .body'); if (mb2 && S.modalKeepScroll) mb2.scrollTop = my;
    S.modalKeepScroll = true;
  }
  function openModal(m) { S.modal = m; S.modalKeepScroll = false; render(); }
  function closeModal() { S.modal = null; render(); }

  // ------------------------------------------------------------------
  // HOME
  // ------------------------------------------------------------------
  function viewHome() {
    const chars = S.chars.slice().sort((a, b) => (b.updated || 0) - (a.updated || 0));
    const CU = window.CampaignUI; const signed = cloudOn() && CU;
    const lim = charLimit(); const full = chars.length >= lim;
    return `
    <div class="brand-bar"><img src="img/logo-sm.webp" alt="The Ornery Owlbear" width="520" height="374"></div>
    ${signed ? `<div class="hero signed">${CU.homeHeader()}</div>` : `<div class="hero center">
      <div class="brand-tag">Character sheets &amp; table tools</div>
      <p class="mute" style="margin:6px auto 0;max-width:34ch">Build characters, track every roll, level up without the rulebook.</p>
    </div>`}
    <main class="stack">
      ${!signed && Cl() && Cl().available ? `<button class="card row tap signin-card" data-a="cpSignIn"><div class="grow" style="text-align:left"><b>Sign in for campaigns & live combat</b><div class="small mute">Your DM can see your sheet, award Inspiration and run initiative on everyone's phone.</div></div><span class="pill ember">Sign in</span></button>` : ''}
      ${window.InitUI && S.init && !S.init.local && S.init.role === 'player' ? window.InitUI.banner() : ''}
      ${signed ? CU.guestImportCard() : ''}
      <div class="section-title">${signed ? `Your characters · ${chars.length}/${lim}` : 'Your characters'}</div>
      <button class="btn primary block" data-a="newChar" ${full ? 'disabled' : ''}>${I.plus} ${full ? `Character limit reached (${lim})` : 'New character'}</button>
      ${chars.length ? `<div class="stack-s">${chars.map((c) => {
        const s = E.compute(c);
        const sub = [s.species && s.species.name, s.classes.map((k) => (k.def ? k.def.name : k.id) + ' ' + k.level).join(' / ')].filter(Boolean).join(' · ');
        return `<div class="card char-card tap" data-a="openChar" data-id="${c.id}">
          <div class="avatar">${esc((c.name || '?')[0].toUpperCase())}</div>
          <div class="grow"><div class="serif" style="font-size:18px">${esc(c.name || 'Unnamed hero')}</div>
          <div class="small mute">${esc(sub || 'Not started')}</div></div>
          ${c.inspiration ? `<span class="pill gold" title="Inspiration"><i class="coin-mini"></i>${Number(c.inspiration)}</span>` : ''}
          <div class="center"><div class="serif" style="font-size:22px;font-weight:700">${s.total || '–'}</div><div class="tiny mute">LEVEL</div></div>
          <button class="iconbtn char-del" data-a="delCharHome" data-id="${c.id}" aria-label="Delete ${esc(c.name || 'character')}" title="Delete"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg></button>
        </div>`; }).join('')}</div>` : `<div class="empty card">No characters yet. Tap <b>New character</b> to begin.</div>`}
      ${signed ? CU.homeCampaigns() : ''}
      <div class="section-title">At the table</div>
      <div class="list"><div class="li tap" data-a="iOpen"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2"/></svg><div class="grow"><b>Initiative tracker</b><div class="small mute">${S.init ? (S.init.local ? 'Quick encounter on this device' : (S.init.role === 'dm' ? 'Running combat in ' : 'In combat · ') + esc(S.init.campaignName || '')) : signed ? 'Run or join combat in your campaigns' : 'Run a quick encounter on this device'}</div></div>${S.init ? '<span class="pill moss">Live</span>' : ''}</div></div>
      <div class="section-title">More</div>
      <div class="list">
        ${signed && Cl().profile && Cl().profile.isAdmin && window.Library ? `<div class="li tap" data-a="rlSite">${I.book}<div class="grow"><b>Rules Library</b><div class="small mute">Admin · import, version and manage official and homebrew content</div></div><span class="pill gold">Admin</span></div>` : ''}
        <div class="li tap" data-a="go" data-view="content">${I.book}<div class="grow"><b>Content library</b><div class="small mute">Species, classes, feats & spells loaded: ${E.DB.classes.length} classes · ${E.DB.spells.length} spells</div></div></div>
        <label class="li tap">${I.plus}<div class="grow"><b>Import character</b><div class="small mute">From a .json file a player exported</div></div><input type="file" accept=".json,application/json" class="hidden" data-file="importChar"></label>
      </div>
      <p class="tiny mute center" style="margin-top:28px">The Ornery Owlbear · Includes material from the System Reference Document 5.2 by Wizards of the Coast LLC (CC-BY-4.0). Not affiliated with Wizards of the Coast or D&amp;D Beyond.</p>
    </main>`;
  }

  // ------------------------------------------------------------------
  // CONTENT LIBRARY
  // ------------------------------------------------------------------
  function viewContent() {
    const D = E.DB;
    const counts = `${D.species.length} species · ${D.classes.length} classes · ${D.classes.reduce((s, c) => s + (c.subclasses || []).length, 0)} subclasses · ${D.backgrounds.length} backgrounds · ${D.feats.length} feats · ${D.spells.length} spells`;
    return `
    <div class="topbar"><div class="row"><button class="iconbtn" data-a="go" data-view="home">${I.back}</button><div class="grow title-block"><div class="name">Content library</div><div class="sub">${counts}</div></div></div></div>
    <main class="stack">
      <div class="list">
        <div class="li"><div class="grow"><b>SRD 5.2 core</b><div class="small mute">Built in. 2024 rules, CC-BY-4.0.</div></div><span class="pill moss">Active</span></div>
        <div class="li"><div class="grow"><b>Table content</b><div class="small mute">data/content.json on your site — shared with every player${S.sitePack ? ' · not version-tracked' : ''}</div>${S.sitePack && isAdmin() ? '<button class="btn sm" style="margin-top:6px" data-a="rlImportPack" data-i="site">Import into the Rules Library</button>' : ''}</div>${S.sitePack ? '<span class="pill moss">Loaded</span>' : '<span class="pill">Not found</span>'}</div>
        ${window.Library && window.Library.state.ready ? `<div class="li"><div class="grow"><b>Rules Library</b><div class="small mute">Version-tracked content shared through your account · ${window.Library.state.items.filter((x) => x.enabled).length} entries</div></div><span class="pill moss">Active</span></div>` : ''}
        ${S.localPacks.map((p, i) => `<div class="li"><div class="grow"><b>${esc(p.name)}</b><div class="small mute">This device only · not version-tracked · ${packSummary(p.data)}</div>${isAdmin() ? `<button class="btn sm" style="margin-top:6px" data-a="rlImportPack" data-i="${i}">Import into the Rules Library</button>` : ''}</div>
          <button class="btn sm ${p.enabled === false ? '' : 'primary'}" data-a="togglePack" data-i="${i}">${p.enabled === false ? 'Off' : 'On'}</button>
          <button class="btn sm danger" data-a="removePack" data-i="${i}">Remove</button></div>`).join('')}
      </div>
      <div class="card stack-s">
        <h3>Add a content pack</h3>
        <p class="small mute" style="margin:0">Paste or upload JSON in this app's content format (see CONTENT-FORMAT.md). Entries with the same id replace the built-in ones. For the whole table, put it in <code>data/content.json</code> and redeploy instead.</p>
        <label class="btn block">Upload .json<input type="file" accept=".json,application/json" class="hidden" data-file="importPack"></label>
        <textarea id="packPaste" placeholder='{"name":"My homebrew","species":[...],"classes":[...]}'></textarea>
        <button class="btn primary block" data-a="pastePack">Add pasted pack</button>
      </div>
      <div class="section-title">Browse</div>
      ${['species','classes','backgrounds','feats'].map((k) => `<details class="card"><summary class="row"><b class="grow">${E.titleCase(k)}</b><span class="pill">${D[k].length}</span></summary>
        <div class="stack-s" style="margin-top:10px">${D[k].map((x) => `<div class="small"><b>${esc(x.name)}</b>${k === 'classes' ? ` <span class="mute">— ${(x.subclasses || []).map((s) => esc(s.name)).join(', ')}</span>` : x.category ? ` <span class="pill">${esc(x.category)}</span>` : ''}</div>`).join('')}</div></details>`).join('')}
    </main>`;
  }
  const isAdmin = () => !!(cloudOn() && Cl().profile && Cl().profile.isAdmin && window.Library);
  function packSummary(d) { return ['species','classes','subclasses','backgrounds','feats','spells'].filter((k) => d[k] && d[k].length).map((k) => d[k].length + ' ' + k).join(', ') || 'empty'; }

  // ------------------------------------------------------------------
  // BUILDER
  // ------------------------------------------------------------------
  const STEPS = ['Class', 'Background', 'Species', 'Abilities', 'Choices', 'Equipment', 'Details'];
  function stepDone(i, c, s) {
    if (i === 0) return c.levels.length > 0;
    if (i === 1) return !!c.background && (!E.rulesProfile(c).backgroundAsi || !((E.DB.idx.backgrounds[c.background] || {}).abilities || []).length || bgAsiValid(c));
    if (i === 2) return !!c.species;
    if (i === 3) return abilitiesValid(c);
    if (i === 4) return s.pending.length === 0;
    if (i === 5) return (c.inventory || []).length > 0;
    if (i === 6) return !!c.name;
  }
  function viewBuilder(c, s) {
    const st = S.step;
    const body = [bClass, bBackground, bSpecies, bAbilities, bChoices, bEquipment, bDetails][st](c, s);
    return `
    <div class="topbar">
      <div class="row"><button class="iconbtn" data-a="builderExit">${I.back}</button>
        <div class="grow title-block"><div class="name">${esc(c.name || 'New character')}</div><div class="sub">${esc(subtitle(s) || 'Step ' + (st + 1) + ' of ' + STEPS.length)}</div></div>
      </div>
      <div class="steps" style="margin-top:8px">${STEPS.map((n, i) => `<button class="${i === st ? 'on' : ''} ${stepDone(i, c, s) ? 'done' : ''}" data-a="step" data-i="${i}">${n}${i === 4 && s.pending.length ? ` (${s.pending.length})` : ''}</button>`).join('')}</div>
    </div>
    <main class="stack">${body}</main>
    <div class="builder-foot"><div class="inner">
      ${st > 0 ? `<button class="btn" data-a="step" data-i="${st - 1}">Back</button>` : ''}
      ${st < STEPS.length - 1 ? `<button class="btn primary grow" data-a="step" data-i="${st + 1}">Next: ${STEPS[st + 1]}</button>` : `<button class="btn primary grow" data-a="finishBuild">Open character sheet</button>`}
    </div></div>`;
  }
  function subtitle(s) {
    if (!s) return '';
    const cls = s.classes.map((k) => { const sub = k.def && (k.def.subclasses || []).find((x) => x.id === k.subclass); return (k.def ? k.def.name : k.id) + (sub ? ' (' + sub.name + ')' : '') + (s.classes.length > 1 ? ' ' + k.level : ''); }).join(' / ');
    return [s.total ? 'Level ' + s.total : '', s.species && s.species.name, cls].filter(Boolean).join(' ');
  }

  function bClass(c, s) {
    const cur = c.levels[0];
    const curDef = E.DB.idx.classes[cur];
    const list = E.DB.classes.filter((k) => E.offered(k, c) || k.id === cur);
    return `
      <div><h2>Choose a class</h2><p class="mute small" style="margin:4px 0 0">Your class sets your hit points, proficiencies and the features you gain each level.</p></div>
      ${window.Library ? window.Library.rulesetPicker(c) : ''}
      <div class="stack-s">${list.map((k) => `
        <div class="card pick row ${k.id === cur ? 'on' : ''}" data-a="setClass" data-id="${k.id}">
          <div class="grow"><div class="row"><b class="serif" style="font-size:17px">${esc(k.name)}</b>${badge(k, c)}<span class="pill">d${k.hitDie}</span>${(k.primary || []).map((a) => `<span class="pill gold">${ABS[a]}</span>`).join('')}${k.caster ? '<span class="pill violet">Spells</span>' : ''}</div>
          <div class="small mute" style="margin-top:3px">${esc(k.blurb || '')}</div></div><div class="check"></div>
        </div>`).join('')}</div>
      ${curDef ? `
      <div class="section-title">Starting level</div>
      <div class="card row"><div class="grow"><b>Level ${c.levels.length}</b><div class="small mute">Most campaigns start at 1. Higher levels unlock their choices on the Choices step.</div></div>
        <div class="counter"><button data-a="startLevel" data-d="-1">−</button><button data-a="startLevel" data-d="1">+</button></div></div>
      <div class="section-title">${esc(curDef.name)} choices</div>
      ${renderChoices(s.choices.filter((x) => x.key.startsWith('cls:' + cur) || x.key.startsWith('subclass:' + cur) || x.key.startsWith('sub:' + cur)), s) || '<div class="mute small">No choices yet.</div>'}
      ${classSummary(curDef)}` : ''}`;
  }
  // Where a pickable entry comes from (DM's table, homebrew, 2014 rules…)
  function badge(x, c) {
    const l = x && x._lib; if (!l) return x && x.library ? '<span class="pill violet">Table Library</span>' : '';
    const out = [];
    if (l.campaignId) out.push('<span class="pill violet">Table Library</span>');
    else if (window.Library) { const src = window.Library.state.sources[l.sourceId]; if (src && src.kind !== 'srd' && src.kind !== 'official') out.push(`<span class="pill violet">${esc(src.kind === 'homebrew' || src.kind === 'hand-made' ? 'Homebrew' : src.name)}</span>`); }
    const rs = E.rulesetsFor(c || ch());
    if (rs.length > 1 || l.rules !== '2024') out.push(`<span class="pill ${l.rules === '2014' ? 'sky' : ''}">${l.rules}</span>`);
    return out.join('');
  }
  function classSummary(d) {
    return `<details class="card"><summary class="row"><b class="grow">${esc(d.name)} at a glance</b><span class="pill">Level guide</span></summary>
      <div class="kv" style="margin-top:10px"><span class="k">Hit die</span><span>d${d.hitDie}</span><span class="k">Saves</span><span>${(d.saves || []).map((a) => ABN[a]).join(', ')}</span>
      <span class="k">Armor</span><span>${(d.armor || []).map(E.titleCase).join(', ') || 'None'}</span><span class="k">Weapons</span><span>${(d.weapons || []).map(E.titleCase).join(', ')}</span>
      <span class="k">Skills</span><span>Choose ${d.skills ? d.skills.n : 0}</span></div>
      <div class="stack-s" style="margin-top:12px">${Array.from({ length: 20 }, (_, i) => i + 1).map((l) => { const fs = (d.features || []).filter((f) => f.level === l); return fs.length ? `<div class="small"><span class="pill gold" style="min-width:52px;justify-content:center">Lv ${l}</span> ${fs.map((f) => esc(f.name)).join(', ')}</div>` : ''; }).join('')}</div>
    </details>`;
  }

  function bgAsiValid(c) { const v = Object.values(c.bgAsi || {}); const t = v.reduce((a, b) => a + b, 0); return t === 3; }
  function bBackground(c, s) {
    const bg = E.DB.idx.backgrounds[c.background];
    const bgAsi = E.rulesProfile(c).backgroundAsi;
    return `
      <div><h2>Choose a background</h2><p class="mute small" style="margin:4px 0 0">${bgAsi ? 'Your background raises ability scores, grants an Origin feat, two skills and a tool.' : 'Your background grants skills, tools and equipment.'}</p></div>
      <div class="stack-s">${E.DB.backgrounds.filter((b) => E.offered(b, c) || b.id === c.background).map((b) => `
        <div class="card pick row ${b.id === c.background ? 'on' : ''}" data-a="setBg" data-id="${b.id}">
          <div class="grow"><b class="serif" style="font-size:17px">${esc(b.name)}</b>${badge(b, c)}
          <div class="small mute">${(b.abilities || []).map((a) => ABS[a]).join(' · ')} — ${esc((E.DB.idx.feats[b.feat] || {}).name || '')} — ${(b.skills || []).map((k) => E.SKILLS[k] ? E.SKILLS[k][0] : k).join(', ')}</div></div><div class="check"></div>
        </div>`).join('')}</div>
      ${bg && bgAsi && (bg.abilities || []).length ? `
      <div class="section-title">Ability increases</div>
      <div class="card stack-s">
        <div class="seg"><button class="${c.bgMode !== 'spread' ? 'on' : ''}" data-a="bgMode" data-m="split">+2 and +1</button><button class="${c.bgMode === 'spread' ? 'on' : ''}" data-a="bgMode" data-m="spread">+1 to all three</button></div>
        ${c.bgMode === 'spread' ? `<div class="small mute">+1 to ${bg.abilities.map((a) => ABN[a]).join(', ')}.</div>` : `
        <div class="small mute">+2 to</div><div class="chips">${bg.abilities.map((a) => `<button class="chip ${c.bgTwo === a ? 'on' : ''}" data-a="bgPick" data-k="two" data-ab="${a}">${ABN[a]}</button>`).join('')}</div>
        <div class="small mute">+1 to</div><div class="chips">${bg.abilities.map((a) => `<button class="chip ${c.bgOne === a ? 'on' : ''} ${c.bgTwo === a ? 'dis' : ''}" data-a="bgPick" data-k="one" data-ab="${a}">${ABN[a]}</button>`).join('')}</div>`}
      </div>` : ''}
      ${bg ? `<div class="section-title">${esc(bg.name)} grants</div>
      <div class="card kv"><span class="k">Skills</span><span>${(bg.skills || []).map((k) => E.SKILLS[k] ? E.SKILLS[k][0] : k).join(', ')}</span><span class="k">Tool</span><span>${esc(bg.tool || '—')}</span><span class="k">Feat</span><span>${esc((E.DB.idx.feats[bg.feat] || {}).name || '—')}</span><span class="k">Gear</span><span>${esc(bg.equipment || '—')}</span></div>
      ${renderChoices(s.choices.filter((x) => x.key.startsWith('bg')), s)}` : ''}`;
  }
  function bSpecies(c, s) {
    const sp = E.DB.idx.species[c.species];
    return `
      <div><h2>Choose a species</h2><p class="mute small" style="margin:4px 0 0">Your species sets your size, speed and special traits.</p></div>
      <div class="stack-s">${E.DB.species.filter((x) => E.offered(x, c) || x.id === c.species).map((x) => `
        <div class="card pick row ${x.id === c.species ? 'on' : ''}" data-a="setSpecies" data-id="${x.id}">
          <div class="grow"><div class="row"><b class="serif" style="font-size:17px">${esc(x.name)}</b>${badge(x, c)}<span class="pill">${esc(x.size || 'Medium')}</span><span class="pill">${x.speed || 30} ft</span></div>
          <div class="small mute" style="margin-top:3px">${esc(x.blurb || (x.features || []).map((f) => f.name).join(', '))}</div></div><div class="check"></div>
        </div>`).join('')}</div>
      ${sp ? `<div class="section-title">${esc(sp.name)} traits</div>
      <div class="list">${(sp.features || []).map((f) => `<div class="li" style="display:block"><b>${esc(f.name)}</b>${f.level > 1 ? ` <span class="pill">Level ${f.level}</span>` : ''}<div class="feat-desc">${esc(f.desc)}</div></div>`).join('')}</div>
      ${renderChoices(s.choices.filter((x) => x.key.startsWith('sp')), s)}` : ''}`;
  }

  function abilitiesValid(c) {
    if (c.abilityMethod === 'standard') { const v = AB.map((a) => (c.std || {})[a]).filter(Boolean); return v.length === 6 && new Set(v).size === 6; }
    if (c.abilityMethod === 'pointbuy') return AB.reduce((t, a) => t + PB_COST[c.base[a]], 0) <= 27;
    return true;
  }
  function bAbilities(c, s) {
    const m = c.abilityMethod || 'standard';
    const k = s.classes[0] && s.classes[0].def;
    const spent = AB.reduce((t, a) => t + (PB_COST[c.base[a]] ?? 99), 0);
    const used = Object.values(c.std || {});
    return `
      <div><h2>Ability scores</h2><p class="mute small" style="margin:4px 0 0">${k ? `${esc(k.name)}s rely on <b>${(k.primary || []).map((a) => ABN[a]).join(' and ')}</b>.` : ''} Background bonuses are added automatically.</p></div>
      <div class="seg"><button class="${m === 'standard' ? 'on' : ''}" data-a="abMethod" data-m="standard">Standard array</button><button class="${m === 'pointbuy' ? 'on' : ''}" data-a="abMethod" data-m="pointbuy">Point buy</button><button class="${m === 'manual' ? 'on' : ''}" data-a="abMethod" data-m="manual">Rolled / manual</button></div>
      ${m === 'pointbuy' ? `<div class="card row"><div class="grow"><b>${27 - spent} points left</b><div class="small mute">27 points; scores 8–15.</div></div>${spent > 27 ? '<span class="pill blood">Over budget</span>' : ''}</div>` : ''}
      ${m === 'manual' ? `<button class="btn block" data-a="rollStats">${I.die} Roll 4d6, drop lowest ×6</button>` : ''}
      ${m === 'standard' ? `<div class="small mute">Assign 15, 14, 13, 12, 10, 8 — one to each.</div>` : ''}
      <div class="score-grid">${AB.map((a) => {
        const bonus = s.scores[a] - c.base[a];
        let ctl = '';
        if (m === 'standard') ctl = `<select data-std="${a}"><option value="">—</option>${STD.map((v) => `<option value="${v}" ${c.std && c.std[a] === v ? 'selected' : ''} ${used.includes(v) && (!c.std || c.std[a] !== v) ? 'disabled' : ''}>${v}</option>`).join('')}</select>`;
        else if (m === 'pointbuy') ctl = `<div class="stepper"><button data-a="pb" data-ab="${a}" data-d="-1">−</button><b>${c.base[a]}</b><button data-a="pb" data-ab="${a}" data-d="1">+</button></div>`;
        else ctl = `<input type="number" inputmode="numeric" min="1" max="30" value="${c.base[a]}" data-base="${a}">`;
        return `<div class="score-cell"><div class="ab">${ABN[a]}</div><div class="fin">${s.scores[a]}</div><div class="small ${k && (k.primary || []).includes(a) ? '' : 'mute'}">${sign(s.mods[a])}${bonus ? ` · base ${c.base[a]} +${bonus}` : ''}</div>${ctl}</div>`;
      }).join('')}</div>`;
  }
  function bChoices(c, s) {
    return `
      <div><h2>Choices</h2><p class="mute small" style="margin:4px 0 0">Everything your species, background, class and feats still need from you — including spells and weapon masteries.</p></div>
      ${s.pending.length ? renderChoices(s.pending, s) : `<div class="card center"><div class="serif" style="font-size:20px">All set ✓</div><div class="small mute">No open choices.</div></div>`}
      ${s.casting.length || s.masteryMax ? `<div class="section-title">Spells & masteries</div>${spellButtons(s)}` : ''}`;
  }
  function spellButtons(s) {
    return `<div class="stack-s">${s.casting.map((k) => `
      <div class="card row"><div class="grow"><b>${esc(k.name)} spells</b><div class="small mute">Cantrips ${k.cantrips.length}/${k.cantripsMax} · ${k.spellbook ? 'Prepared' : 'Prepared'} ${k.prepared.length}/${k.preparedMax}${k.maxSpellLevel ? ' · up to ' + ORD(k.maxSpellLevel) + ' level' : ''}</div></div>
      <button class="btn sm primary" data-a="spellPick" data-cls="${k.cls}">Choose</button></div>`).join('')}
      ${s.masteryMax ? `<div class="card row"><div class="grow"><b>Weapon Mastery</b><div class="small mute">${(sheet.ch.masteries || []).length}/${s.masteryMax} chosen ${(sheet.ch.masteries || []).map((id) => (E.DB.idx.weapons[id] || {}).name).filter(Boolean).join(', ')}</div></div><button class="btn sm primary" data-a="masteryPick">Choose</button></div>` : ''}</div>`;
  }
  function bEquipment(c, s) {
    const bg = s.background; const k = s.classes[0] && s.classes[0].def;
    return `
      <div><h2>Equipment</h2><p class="mute small" style="margin:4px 0 0">Add your starting gear. Equipped armor and weapons drive your AC and attacks.</p></div>
      ${bg ? `<div class="card small"><b>${esc(bg.name)} kit:</b> <span class="mute">${esc(bg.equipment || '')}</span></div>` : ''}
      ${k ? `<div class="card small"><b>Proficient with:</b> <span class="mute">${[...s.prof.armor, ...s.prof.weapons].map(E.titleCase).join(', ')}</span></div>` : ''}
      <button class="btn primary block" data-a="addItem">${I.plus} Add item</button>
      ${inventoryList(c, s)}
      <div class="section-title">Coins</div>${currency(c)}`;
  }
  function bDetails(c) {
    return `
      <div><h2>Details</h2></div>
      <div class="stack-s">
        <label class="small mute">Character name</label><input value="${esc(c.name)}" data-bind="name" placeholder="e.g. Ilvara Thornquill">
        <label class="small mute">Player</label><input value="${esc(c.player)}" data-bind="player">
        <div class="grid2"><div><label class="small mute">Alignment</label><input value="${esc(c.alignment)}" data-bind="alignment"></div><div><label class="small mute">Languages</label><input value="${esc(c.languages)}" data-bind="languages"></div></div>
        <label class="small mute">Appearance</label><textarea data-bind="notes.appearance">${esc(c.notes.appearance)}</textarea>
        <label class="small mute">Personality & backstory</label><textarea data-bind="notes.backstory">${esc(c.notes.backstory)}</textarea>
      </div>`;
  }

  // ------------------------------------------------------------------
  // Generic choice renderer
  // ------------------------------------------------------------------
  function renderChoices(list, s) { return list.map((c) => renderChoice(c, s)).join(''); }
  function renderChoice(c, s) {
    const d = c.def; const v = c.value; const n = c.n;
    const vals = Array.isArray(v) ? v : v ? [v] : [];
    const label = d.label || c.source;
    const count = d.type === 'asi' || d.type === 'asiOrFeat' ? '' : d.type === 'spells' ? `<span class="pill ember">${n} to choose</span>` : `<span class="pill ${vals.length >= n ? 'moss' : 'ember'}">${vals.length}/${n}</span>`;
    let body = '';
    const kk = esc(c.key);
    switch (d.type) {
      case 'skill': case 'expertise': {
        let opts = d.from || Object.keys(E.SKILLS);
        if (d.type === 'expertise') opts = opts.filter((x) => s.prof.skills.includes(x));
        body = `<div class="chips">${opts.map((id) => {
          const on = vals.includes(id);
          const dis = !on && (d.type === 'skill' ? s.prof.skills.includes(id) : s.prof.expertise.includes(id));
          return `<button class="chip ${on ? 'on' : ''} ${dis ? 'dis' : ''}" ${dis ? '' : `data-a="pick" data-key="${kk}" data-id="${id}" data-n="${n}"`}>${esc(E.SKILLS[id] ? E.SKILLS[id][0] : id)}</button>`;
        }).join('')}</div>${d.type === 'expertise' && !opts.length ? '<div class="small mute">Gain proficiency in a skill first.</div>' : ''}`;
        break;
      }
      case 'ability':
        body = `<div class="chips">${(d.from || AB).map((a) => `<button class="chip ${vals.includes(a) ? 'on' : ''}" data-a="pick" data-key="${kk}" data-id="${a}" data-n="${n}">${ABN[a]} (${s.scores[a]})</button>`).join('')}</div>`; break;
      case 'option':
        body = `<div class="stack-s">${(c.options || []).filter((o) => vals.includes(o.id) || (!o.hidden && E.offered(o, ch()))).map((o) => { const on = vals.includes(o.id); const ok = on || !o.prereq || E.featAllowed(o, s);
          return `<div class="card tight pick row ${on ? 'on' : ''} ${ok ? '' : 'disabled'}" ${ok ? `data-a="pick" data-key="${kk}" data-id="${o.id}" data-n="${n}"` : ''}><div class="grow"><b>${esc(o.name)}</b>${badge(o)}${o.prereq && o.prereq.text ? ` <span class="pill">${esc(o.prereq.text)}</span>` : ''}${o.desc ? `<div class="small mute">${esc(o.desc)}</div>` : ''}</div><div class="check"></div></div>`; }).join('')}</div>`; break;
      case 'feat': {
        const taken = s.features.filter((f) => f.feat).map((f) => f.name);
        const feats = E.DB.feats.filter((f) => f.category === d.category && (vals.includes(f.id) || E.offered(f, ch())));
        body = `<div class="stack-s">${feats.map((f) => {
          const on = vals.includes(f.id); const ok = E.featAllowed(f, s) && (f.repeatable || on || !taken.includes(f.name));
          return `<div class="card tight pick row ${on ? 'on' : ''} ${ok ? '' : 'disabled'}" ${ok ? `data-a="pick" data-key="${kk}" data-id="${f.id}" data-n="1" data-single="1"` : ''}><div class="grow"><b>${esc(f.name)}</b>${badge(f)}${f.prereq && f.prereq.text ? ` <span class="pill">${esc(f.prereq.text)}</span>` : ''}<div class="small mute">${esc(f.desc)}</div></div><div class="check"></div></div>`;
        }).join('')}</div>`; break;
      }
      case 'asiOrFeat': {
        const cur = v || {}; const mode = cur.feat || S.asiFeat === c.key ? 'feat' : 'asi';
        const ab = cur.abilities || {}; const tot = Object.values(ab).reduce((a, b) => a + b, 0);
        const taken = s.features.filter((f) => f.feat).map((f) => f.name);
        const feats = E.DB.feats.filter((f) => (f.category === (d.category || 'general') || (d.categories || []).includes(f.category)) && (cur.feat === f.id || E.offered(f, ch())));
        body = `<div class="seg"><button class="${mode === 'asi' ? 'on' : ''}" data-a="asiOrFeat" data-key="${kk}" data-m="asi">Ability scores</button><button class="${mode === 'feat' ? 'on' : ''}" data-a="asiOrFeat" data-key="${kk}" data-m="feat">A feat</button></div>
          ${mode === 'asi' ? `<div class="small mute">Spend 2 points (${2 - tot} left). Max 20.</div><div class="score-grid">${AB.map((a) => `<div class="score-cell"><div class="ab">${ABS[a]}</div><div class="fin" style="font-size:20px">${s.scores[a]}</div><div class="stepper"><button data-a="asi2" data-key="${kk}" data-ab="${a}" data-d="-1">−</button><b>+${ab[a] || 0}</b><button data-a="asi2" data-key="${kk}" data-ab="${a}" data-d="1">+</button></div></div>`).join('')}</div>`
          : `<div class="stack-s">${feats.map((f) => { const on = cur.feat === f.id; const ok = E.featAllowed(f, s) && (f.repeatable || on || !taken.includes(f.name)); return `<div class="card tight pick row ${on ? 'on' : ''} ${ok ? '' : 'disabled'}" ${ok ? `data-a="asiFeatPick" data-key="${kk}" data-id="${f.id}"` : ''}><div class="grow"><b>${esc(f.name)}</b>${badge(f)}${f.prereq && f.prereq.text ? ` <span class="pill">${esc(f.prereq.text)}</span>` : ''}<div class="small mute">${esc(f.desc)}</div></div><div class="check"></div></div>`; }).join('')}</div>`}`;
        break;
      }
      case 'asi': {
        const cur = v || {}; const tot = Object.values(cur).reduce((a, b) => a + b, 0);
        body = `<div class="small mute">Spend 2 points (${2 - tot} left). Max 20.</div><div class="score-grid">${AB.map((a) => `<div class="score-cell"><div class="ab">${ABS[a]}</div><div class="fin" style="font-size:20px">${s.scores[a]}</div><div class="stepper"><button data-a="asi" data-key="${kk}" data-ab="${a}" data-d="-1">−</button><b>+${cur[a] || 0}</b><button data-a="asi" data-key="${kk}" data-ab="${a}" data-d="1">+</button></div></div>`).join('')}</div>`; break;
      }
      case 'spell':
        body = `<div class="row wrap">${vals.map((id) => `<span class="pill violet">${esc((E.DB.idx.spells[id] || { name: id }).name)}</span>`).join('')}<button class="btn sm primary" data-a="spellChoice" data-key="${kk}">Choose ${d.level === 0 ? 'cantrips' : 'spell'}</button></div>`; break;
      case 'subclass': {
        const k = E.DB.idx.classes[c.scope.cls];
        body = `<div class="stack-s">${((k && k.subclasses) || []).filter((sc) => v === sc.id || E.offered(sc, ch())).map((sc) => `<div class="card tight pick row ${v === sc.id ? 'on' : ''}" data-a="setSub" data-cls="${k.id}" data-id="${sc.id}"><div class="grow"><b>${esc(sc.name)}</b>${badge(sc)}<div class="small mute">${esc(sc.blurb || (sc.features || []).map((f) => f.name).join(', '))}</div></div><div class="check"></div></div>`).join('')}</div>`; break;
      }
      case 'spells':
        body = `<button class="btn sm primary" data-a="spellPick" data-cls="${c.cls}">Choose spells</button>`; break;
      case 'masteries':
        body = `<button class="btn sm primary" data-a="masteryPick">Choose weapons</button>`; break;
    }
    return `<div class="card stack-s"><div class="row"><div class="grow"><b>${esc(label)}</b>${c.source && c.source !== label ? `<div class="tiny mute">${esc(c.source)}</div>` : ''}</div>${count}</div>${body}</div>`;
  }

  // ------------------------------------------------------------------
  // SHEET
  // ------------------------------------------------------------------
  function viewSheet(c, s) {
    const tabs = [['main', 'Sheet', I.main], ['actions', 'Actions', I.sword]];
    if (s.spells.length || s.casting.length) tabs.push(['spells', 'Spells', I.spark]);
    tabs.push(['features', 'Features', I.book], ['gear', 'Gear', I.bag], ['notes', 'Notes', I.scroll]);
    if (!tabs.find((t) => t[0] === S.tab)) S.tab = 'main';
    const pct = s.hpMax ? s.hpCurrent / s.hpMax : 0;
    const body = { main: tMain, actions: tActions, spells: tSpells, features: tFeatures, gear: tGear, notes: tNotes }[S.tab](c, s);
    const peek = S.view === 'peek';
    return `
    <div class="topbar ${peek ? 'peek' : ''}">
      ${peek ? `<div class="peek-band">${I.main} Read-only · ${esc(S.peek.owner || 'Player')}'s character · changes you make to HP and Inspiration go to their phone</div>` : ''}
      <div class="row">
        <button class="iconbtn" data-a="${peek ? 'cpPeekBack' : 'go'}" data-view="home" aria-label="Back">${I.back}</button>
        <div class="grow title-block"><div class="name">${esc(c.name || 'Unnamed hero')}</div><div class="sub">${esc(subtitle(s))}</div></div>
        ${peek ? `<button class="btn sm insp-btn" data-a="cpGive" data-id="${c.id}">✦ Inspire</button>` : `
        <button class="iconbtn" data-a="rest" title="Rest" aria-label="Rest">${I.moon}</button>
        <button class="iconbtn ember" data-a="levelUp" title="Level up" aria-label="Level up">${I.up}${s.pending.length ? `<span class="badge">${s.pending.length}</span>` : ''}</button>
        <button class="iconbtn" data-a="menu" aria-label="Menu">${I.dots}</button>`}
      </div>
      <div class="vitals">
        <button class="vital hp" data-a="${peek ? 'cpPeekHp' : 'hp'}"><div class="l">Hit points</div><div class="v">${s.hpCurrent}<small> / ${s.hpMax}</small>${s.tempHp ? `<span class="temp">+${s.tempHp}</span>` : ''}</div><div class="bar ${pct < .3 ? 'low' : pct < .6 ? 'mid' : ''}" style="width:${Math.round(pct * 100)}%"></div></button>
        <button class="vital" data-a="acInfo"><div class="l">AC</div><div class="v">${s.ac}</div></button>
        <button class="vital" data-a="roll20" data-label="Initiative" data-b="${s.initiative}"><div class="l">Init</div><div class="v">${sign(s.initiative)}</div></button>
        <div class="vital"><div class="l">Speed</div><div class="v">${s.speed}</div></div>
      </div>
    </div>
    <main>${window.InitUI && !peek ? window.InitUI.banner() : ''}${window.Library && !peek && ['main', 'features'].includes(S.tab) ? window.Library.sheetBanners(c, s) : ''}${s.pending.length && !peek && ['main','features','actions'].includes(S.tab) ? `<button class="pending-banner" style="width:100%;text-align:left" data-a="choices"><span class="serif" style="font-size:22px;color:var(--ember2)">${s.pending.length}</span><span class="grow"><b>choice${s.pending.length > 1 ? 's' : ''} waiting</b><div class="small mute">${esc(s.pending.slice(0, 3).map((p) => p.def.label || p.source).join(' · '))}</div></span>${I.back.replace('M15 18l-6-6 6-6', 'M9 18l6-6-6-6')}</button>` : ''}
      ${body}</main>
    <nav class="tabbar"><div class="inner">${tabs.map(([id, n, ic]) => `<button class="${S.tab === id ? 'on' : ''}" data-a="tab" data-t="${id}">${ic}<span>${n}</span></button>`).join('')}</div></nav>`;
  }

  function tMain(c, s) {
    const dying = s.hpMax > 0 && s.hpCurrent === 0;
    return `
    ${dying ? `<div class="card stack-s" style="border-color:var(--blood);margin-top:12px"><div class="row"><b class="grow serif" style="font-size:18px">Death saves</b><button class="btn sm" data-a="roll20" data-label="Death save" data-b="0">${I.die} Roll</button></div>
      <div class="row"><span class="small mute" style="width:70px">Successes</span><div class="death">${[0, 1, 2].map((i) => `<button class="pip ${c.deathSaves.s > i ? 'on' : ''}" data-a="death" data-k="s" data-i="${i}"></button>`).join('')}</div></div>
      <div class="row"><span class="small mute" style="width:70px">Failures</span><div class="death f">${[0, 1, 2].map((i) => `<button class="pip ${c.deathSaves.f > i ? 'on' : ''}" data-a="death" data-k="f" data-i="${i}"></button>`).join('')}</div></div></div>` : ''}
    <div class="section-title">Abilities</div>
    <div class="abilities">${AB.map((a) => `<button class="ability" data-a="roll20" data-label="${ABN[a]} check" data-b="${s.mods[a]}"><span class="sv ${s.saves[a].prof ? 'p' : ''}">${s.saves[a].prof ? '●' : ''}</span><div class="ab">${ABS[a]}</div><div class="m">${sign(s.mods[a])}</div><span class="s">${s.scores[a]}</span></button>`).join('')}</div>
    <div class="stat3" style="margin-top:8px">
      <div class="card"><div class="v">${sign(s.pb)}</div><div class="l">Proficiency</div></div>
      <div class="card"><div class="v">${s.passive.perception}</div><div class="l">Passive Perc.</div></div>
      <button class="card insp-card ${Number(c.inspiration) ? 'has' : ''}" data-a="inspire" data-insp-target aria-label="Inspiration: ${Number(c.inspiration || 0)}"><div class="v">${Number(c.inspiration) ? `<span class="insp-n"><i class="coin-mini"></i>${Number(c.inspiration)}</span>` : '<span class="insp-none"><i class="coin-mini off"></i></span>'}</div><div class="l">Inspiration</div></button>
    </div>
    <div class="section-title">Saving throws</div>
    <div class="list skills2">${AB.map((a) => `<button class="li tap" data-a="roll20" data-label="${ABN[a]} save" data-b="${s.saves[a].total}"><span class="prof-dot ${s.saves[a].prof ? 'p' : ''}"></span><span class="grow nm" style="text-align:left">${ABN[a]}</span><span class="bonus">${sign(s.saves[a].total)}</span></button>`).join('')}</div>
    <div class="section-title">Skills</div>
    <div class="list skills2">${Object.entries(s.skills).map(([id, k]) => `<button class="li tap" data-a="roll20" data-label="${esc(k.name)}" data-b="${k.total}"><span class="prof-dot ${k.exp ? 'e' : k.prof ? 'p' : k.half ? 'h' : ''}"></span><span class="grow" style="text-align:left"><div class="nm">${esc(k.name)}</div><div class="ab">${k.ability}</div></span><span class="bonus">${sign(k.total)}</span></button>`).join('')}</div>
    <div class="small mute" style="margin-top:6px"><span class="prof-dot p" style="display:inline-block"></span> proficient &nbsp; <span class="prof-dot e" style="display:inline-block"></span> expertise &nbsp; <span class="prof-dot h" style="display:inline-block"></span> half (Jack of All Trades)</div>
    <div class="section-title">Senses & defenses</div>
    <div class="card kv">
      <span class="k">Passive</span><span>Perception ${s.passive.perception} · Investigation ${s.passive.investigation} · Insight ${s.passive.insight}</span>
      ${s.darkvision ? `<span class="k">Darkvision</span><span>${s.darkvision} ft</span>` : ''}
      ${s.resist.length ? `<span class="k">Resistances</span><span>${s.resist.map(E.titleCase).join(', ')}</span>` : ''}
      <span class="k">Hit dice</span><span>${Object.entries(s.hitDice).map(([d, n]) => `${n - (c.hdUsed[d] || 0)}/${n} d${d}`).join(' · ') || '—'}</span>
      ${s.armorWarning ? `<span class="k" style="color:var(--blood)">Armor</span><span style="color:#ff8b8b">${esc(s.armorWarning)}</span>` : ''}
    </div>
    <div class="section-title">Conditions</div>
    <div class="chips">${Object.keys(E.DB.conditions).filter((k) => k !== 'Exhaustion').map((k) => `<button class="chip ${c.conditions.includes(k) ? 'on' : ''}" data-a="cond" data-k="${k}">${k}</button>`).join('')}</div>
    <div class="card row" style="margin-top:8px"><div class="grow"><b>Exhaustion</b><div class="small mute">${exhText(c)}</div></div><div class="counter"><button data-a="exh" data-d="-1">−</button><span class="n">${c.exhaustion}</span><button data-a="exh" data-d="1">+</button></div></div>
    ${c.conditions.length ? `<div class="stack-s" style="margin-top:8px">${c.conditions.map((k) => `<div class="card tight small"><b>${k}:</b> <span class="mute">${esc(E.DB.conditions[k] || '')}</span></div>`).join('')}</div>` : ''}
    <div class="section-title">Proficiencies</div>
    <div class="card kv">
      <span class="k">Armor</span><span>${s.prof.armor.map(E.titleCase).join(', ') || 'None'}</span>
      <span class="k">Weapons</span><span>${s.prof.weapons.map((w) => E.titleCase(w.replace('martial-finesse-light', 'Martial (Finesse or Light)').replace('martial-light', 'Martial (Light)'))).join(', ') || 'None'}</span>
      <span class="k">Tools</span><span>${s.prof.tools.map(esc).join(', ') || 'None'}</span>
      <span class="k">Languages</span><span>${esc(c.languages || 'Common')}</span>
    </div>`;
  }

  function customCtl(f, s) {
    const r = f.res && s.resources.find((x) => x.id === f.res);
    return `<div class="row wrap" style="margin-top:8px;gap:8px">${r ? `<span class="small mute">${r.max - r.used}/${r.max} uses</span>${resourceCtl(r)}` : ''}<span class="grow"></span>
      ${f.roll ? `<button class="btn sm" data-a="rollDmg" data-label="${esc(f.name)}" data-x="${esc(f.roll)}" data-m="0" data-t="">Roll ${esc(f.roll)}</button>` : ''}
      ${S.view === 'peek' ? '' : `<button class="btn sm" data-a="custEdit" data-id="${esc(f.custom)}">Edit</button>`}</div>`;
  }
  function resourceCtl(r) {
    if (r.pool) return `<div class="counter"><button data-a="res" data-id="${r.id}" data-d="1">−</button><span class="n">${r.max - r.used}<span class="small mute">/${r.max}</span></span><button data-a="res" data-id="${r.id}" data-d="-1">+</button></div>`;
    return `<div class="pips">${Array.from({ length: r.max }, (_, i) => `<button class="pip ${i < r.used ? 'used' : ''}" data-a="resPip" data-id="${r.id}" data-i="${i}"></button>`).join('')}</div>`;
  }
  function tActions(c, s) {
    const spellAtk = s.spells.filter((x) => (x.dmgNow || x.healNow) && x.level === 0);
    const resById = Object.fromEntries(s.resources.map((r) => [r.id, r]));
    const actItem = (a) => {
      const r = a.res && resById[a.res];
      const key = a.spell ? `data-a="spellInfo" data-id="${a.id}" data-cls="${a.cls}"` : `data-a="featInfo" data-name="${esc(a.name)}"${a.custom ? ` data-cid="${esc(a.custom)}"` : ''}`;
      return `<div class="li tap" ${key} style="display:block"><div class="row"><b class="grow">${esc(a.name)}</b>${a.spell ? `<span class="pill violet">${a.level ? ORD(a.level) + ' spell' : 'Cantrip'}</span>` : ''}${a.custom && a.roll ? `<span class="pill">${esc(a.roll)}</span>` : ''}${r ? `<span class="pill ember">${r.max - r.used}/${r.max} ${esc(r.name.split(' (')[0])}</span>` : ''}</div><div class="feat-desc clamp">${esc(plain(a.desc))}</div></div>`;
    };
    const basic = {
      action: [['Attack', 'Attack with a weapon or Unarmed Strike.'], ['Dash', 'Extra movement equal to your Speed.'], ['Disengage', 'Your movement doesn\'t provoke Opportunity Attacks.'], ['Dodge', 'Attacks against you have Disadvantage; Advantage on Dex saves.'], ['Help', 'Give an ally Advantage on a check or attack.'], ['Hide', 'DC 15 Dexterity (Stealth) check to become Invisible.'], ['Influence', 'Persuade, deceive or intimidate a creature.'], ['Magic', 'Cast a spell, use a magic item or magical feature.'], ['Ready', 'Prepare an action with a trigger.'], ['Search', 'Wisdom check: Insight, Medicine, Perception or Survival.'], ['Study', 'Intelligence check: Arcana, History, Investigation, Nature or Religion.'], ['Utilize', 'Use a nonmagical object.']],
      bonus: [['Two-Weapon Fighting', 'After attacking with a Light weapon, attack with a different Light weapon (no ability mod to damage unless negative).']],
      reaction: [['Opportunity Attack', 'When a creature you can see leaves your reach, make one melee attack against it.']],
    };
    const sect = (k, title) => {
      const items = s.actions[k] || [];
      const b = basic[k] || [];
      if (!items.length && !b.length) return '';
      return `<div class="section-title">${title}</div><div class="list">${items.map(actItem).join('')}
        ${b.length ? `<details class="li" style="display:block"><summary class="row"><span class="grow small mute">${k === 'action' ? 'Standard actions' : 'Always available'} (${b.length})</span><span class="small mute">show</span></summary><div class="stack-s" style="margin-top:8px">${b.map(([n, d]) => `<div class="small"><b>${n}.</b> <span class="mute">${d}</span></div>`).join('')}</div></details>` : ''}</div>`;
    };
    return `
    ${s.resources.length ? `<div class="section-title">Limited uses</div><div class="list">${s.resources.map((r) => `<div class="li"><div class="grow"><b>${esc(r.name)}</b><div class="tiny mute">${r.recharge === 'short' ? 'Short or Long Rest' : 'Long Rest'}${r.note ? ' · ' + esc(r.note) : ''}</div></div>${resourceCtl(r)}</div>`).join('')}</div>` : ''}
    ${s.columns.length ? `<div class="row wrap" style="margin-top:10px">${s.columns.map((k) => `<span class="pill gold">${esc(k.name)}: <b>${esc(k.value)}</b></span>`).join('')}</div>` : ''}
    <div class="section-title">Attacks</div>
    <div class="list">${s.attacks.map((a) => `
      <div class="attack" style="${a.equipped ? '' : 'opacity:.55'}">
        <div><div class="nm">${esc(a.name)}${a.mastery ? ` <button class="pill gold" data-a="masteryInfo" data-m="${a.mastery}">${E.titleCase(a.mastery)}</button>` : ''}</div>
          <div class="spell-meta">${esc(a.range)} · ${E.titleCase(a.type)}${a.versatile ? ' · 2H ' + esc(a.versatile) : ''}${a.prof ? '' : ' · <span style="color:#ff8b8b">not proficient</span>'}${a.notes.length ? ' · ' + esc(a.notes.join(' · ')) : ''}</div></div>
        <button class="rollbox" data-a="roll20" data-label="${esc(a.name)} attack" data-b="${a.hit}" data-crit="${a.crit}"><div class="v">${sign(a.hit)}</div><div class="l">Hit</div></button>
        <button class="rollbox" data-a="rollDmg" data-label="${esc(a.name)} damage" data-x="${esc(a.dmgDice)}" data-m="${a.dmgMod}" data-t="${esc(a.type)}"><div class="v" style="font-size:14px">${esc(a.damage)}</div><div class="l">Damage</div></button>
      </div>`).join('')}
      ${spellAtk.map((x) => `
      <div class="attack">
        <div><div class="nm">${esc(x.name)} <span class="pill violet">Cantrip</span></div><div class="spell-meta">${esc(x.range)} · ${esc(x.dmgType || 'healing')}${x.beams > 1 ? ` · ${x.beams} beams` : ''}</div></div>
        ${x.atk ? `<button class="rollbox" data-a="roll20" data-label="${esc(x.name)} attack" data-b="${x.attack}"><div class="v">${sign(x.attack)}</div><div class="l">Hit</div></button>` : x.save ? `<div class="rollbox"><div class="v" style="font-size:14px">${x.save.toUpperCase()} ${x.dc}</div><div class="l">Save</div></div>` : '<span></span>'}
        <button class="rollbox" data-a="rollDmg" data-label="${esc(x.name)}" data-x="${esc(x.dmgNow || x.healNow)}" data-m="0" data-t="${esc(x.dmgType || 'healing')}"><div class="v" style="font-size:14px">${esc(x.dmgNow || x.healNow)}</div><div class="l">${x.healNow ? 'Heal' : 'Damage'}</div></button>
      </div>`).join('')}
    </div>
    ${sect('action', 'Actions')}${sect('bonus', 'Bonus actions')}${sect('reaction', 'Reactions')}${sect('other', 'Other')}
    ${S.view === 'peek' ? '' : `<button class="btn block custom-add" data-a="custNew" data-t="feature" data-act="action">${I.plus} Add a custom action or ability</button>`}`;
  }

  function tSpells(c, s) {
    const f = S.spellFilter;
    const filt = (x) => f === 'all' || (f === 'conc' ? x.conc : f === 'ritual' ? x.ritual : x.time === f);
    const list = s.spells.filter(filt);
    const levels = [...new Set(list.map((x) => (typeof x.level === 'number' ? x.level : 99)))].sort((a, b) => a - b);
    const slotRow = (lvl, max, used, kind) => `<div class="li"><span class="serif" style="width:46px;font-weight:700">${kind === 'pact' ? 'Pact' : ORD(lvl)}</span><div class="grow pips">${Array.from({ length: max }, (_, i) => `<button class="pip slot ${i < used ? 'used' : ''}" data-a="slotPip" data-l="${kind === 'pact' ? 'pact' : lvl}" data-i="${i}"></button>`).join('')}</div><span class="small mute">${max - used}/${max}${kind === 'pact' ? ' · ' + ORD(lvl) : ''}</span></div>`;
    return `
    ${s.casting.map((k) => `
      <div class="section-title">${esc(k.name)} · ${ABN[k.ability]}</div>
      <div class="cast-head"><div class="card tight center"><div class="serif" style="font-size:22px;font-weight:700">${sign(k.mod)}</div><div class="tiny mute">MODIFIER</div></div>
      <button class="card tight center" data-a="roll20" data-label="Spell attack" data-b="${k.attack}"><div class="serif" style="font-size:22px;font-weight:700">${sign(k.attack)}</div><div class="tiny mute">SPELL ATTACK</div></button>
      <div class="card tight center"><div class="serif" style="font-size:22px;font-weight:700">${k.dc}</div><div class="tiny mute">SAVE DC</div></div></div>
      <button class="btn block sm" style="margin-top:8px" data-a="spellPick" data-cls="${k.cls}">Manage spells · cantrips ${k.cantrips.length}/${k.cantripsMax} · prepared ${k.prepared.length}/${k.preparedMax}</button>`).join('')}
    ${s.slots.length || s.pact ? `<div class="section-title">Spell slots</div><div class="list">${s.slots.map((m, i) => slotRow(i + 1, m, Math.min(m, c.slotsUsed[i + 1] || 0))).join('')}${s.pact ? slotRow(s.pact.level, s.pact.count, Math.min(s.pact.count, c.pactUsed || 0), 'pact') : ''}</div>` : ''}
    <div class="seg" style="margin-top:14px">${[['all', 'All'], ['action', 'Action'], ['bonus', 'Bonus'], ['reaction', 'Reaction'], ['conc', 'Conc.'], ['ritual', 'Ritual']].map(([id, n]) => `<button class="${f === id ? 'on' : ''}" data-a="spellFilter" data-f="${id}">${n}</button>`).join('')}</div>
    ${levels.map((l) => `<div class="section-title">${l === 99 ? 'Other' : l === 0 ? 'Cantrips' : ORD(l) + ' level'}</div><div class="list">${list.filter((x) => (typeof x.level === 'number' ? x.level : 99) === l).map((x) => `
      <div class="spell-row tap" data-a="spellInfo" data-id="${x.id}" data-cls="${x.cls}">
        <div class="lvl ${x.level === 0 ? 'c' : ''}">${x.level === 0 ? 'C' : x.level}</div>
        <div class="grow"><div><b>${esc(x.name)}</b>${x.always ? ' <span class="pill gold">Always</span>' : ''}${x.custom ? ' <span class="pill violet">Custom</span>' : ''}${x.missing ? ' <span class="pill blood">Missing</span>' : ''}</div>
        <div class="spell-meta">${esc(TIME[x.time] || x.time || '')}${x.range ? ' · ' + esc(x.range) : ''}${x.conc ? ' · <span style="color:var(--sky)">Conc.</span>' : ''}${x.ritual ? ' · Ritual' : ''}${x.always && x.source ? ' · ' + esc(x.source) : ''}</div></div>
        ${x.dmgNow ? `<span class="pill ember">${esc(x.dmgNow)}</span>` : x.healNow ? `<span class="pill moss">${esc(x.healNow)}</span>` : x.save ? `<span class="pill">${x.save.toUpperCase()} ${x.dc}</span>` : ''}
      </div>`).join('')}</div>`).join('') || '<div class="empty">No spells yet. Tap <b>Manage spells</b>.</div>'}
    ${S.view === 'peek' ? '' : `<button class="btn block custom-add" data-a="custNew" data-t="spell">${I.plus} Add a spell from another book</button>`}`;
  }

  function exhText(c) {
    const n = c.exhaustion || 0; if (!n) return 'None';
    if (E.rulesProfile(c).exhaustion === '2014') return ['', 'Disadvantage on ability checks', '+ Speed halved', '+ Disadvantage on attacks and saves', '+ Hit point maximum halved', '+ Speed reduced to 0', 'Death'][n] + ' (2014 rules: track by hand)';
    return `−${n * 2} to d20 Tests, −${n * 5} ft Speed`;
  }
  function tFeatures(c, s) {
    const groups = {};
    for (const f of s.features) { const g = f.feat ? 'Feats' : f.source; (groups[g] = groups[g] || []).push(f); }
    return `
    <div class="row" style="margin-top:12px"><span class="grow small mute">${s.features.length} features</span>${S.view === 'peek' ? '' : `<button class="btn sm" data-a="custNew" data-t="feature">${I.plus} Custom</button>`}<button class="btn sm" data-a="choices" data-all="1">Edit all choices</button></div>
    ${s.columns.length ? `<div class="row wrap" style="margin-top:10px">${s.columns.map((k) => `<span class="pill gold">${esc(k.name)}: <b>${esc(k.value)}</b></span>`).join('')}</div>` : ''}
    ${window.Library ? window.Library.manualCard(s) : ''}
    ${Object.entries(groups).map(([g, fs]) => `<div class="section-title">${esc(g)}</div><div class="list">${fs.map((f) => `
      <details class="li" style="display:block${f.sub ? ';padding-left:28px' : ''}"><summary class="row"><b class="grow">${esc(f.name)}</b>${f.custom ? '<span class="pill violet">Custom</span>' : ''}${f.auto === 'manual' ? '<span class="pill ember" title="Not automated: track it yourself">By hand</span>' : f.auto === 'partial' ? '<span class="pill gold" title="Partly automated">Partly auto</span>' : ''}${f.level && !f.feat ? `<span class="pill">Lv ${f.level}</span>` : ''}${f.act ? `<span class="pill ember">${esc(TIME[f.act] || 'Special')}</span>` : ''}</summary>
      ${f.custom ? `<div class="rules feat-desc">${rich(f.desc) || '<p class="mute">No description.</p>'}</div>${customCtl(f, s)}` : `<div class="feat-desc">${esc(f.desc)}</div>`}</details>`).join('')}</div>`).join('')}
    ${S.view === 'peek' ? '' : `<button class="btn block custom-add" data-a="custNew" data-t="feature">${I.plus} Add a feature, feat or ability from another book</button>`}`;
  }

  function customItemForm(m) {
    const ck = m.ck || 'item'; const d = m.d || (m.d = {});
    const v = (k) => esc(d[k] || '');
    const seg = (f, opts) => `<div class="seg">${opts.map(([v, n]) => `<button class="${(m[f] || opts[0][0]) === v ? 'on' : ''}" data-a="cwSet" data-f="${f}" data-v="${v}">${n}</button>`).join('')}</div>`;
    return `<div class="stack-s" style="margin-top:12px">
      <div class="seg">${[['item', 'Item'], ['weapon', 'Weapon']].map(([k, n]) => `<button class="${ck === k ? 'on' : ''}" data-a="ciKind" data-k="${k}">${n}</button>`).join('')}</div>
      <input id="ciName" data-cb="name" value="${v('name')}" placeholder="${ck === 'weapon' ? 'Weapon name, e.g. Moonblade' : 'Item name'}" maxlength="60">
      ${ck === 'weapon' ? `
      <div class="grid2"><div><label class="small mute">Damage dice</label><input id="cwDmg" data-cb="dmg" value="${v('dmg')}" placeholder="1d8" autocapitalize="off" autocomplete="off"></div>
        <div><label class="small mute">Damage type</label><select id="cwType" data-cb="type">${['slashing', 'piercing', 'bludgeoning'].concat(DMG_TYPES.filter((t) => !['slashing', 'piercing', 'bludgeoning'].includes(t))).map((t) => `<option value="${t}" ${d.type === t ? 'selected' : ''}>${E.titleCase(t)}</option>`).join('')}</select></div></div>
      ${seg('cwRange', [['melee', 'Melee'], ['ranged', 'Ranged']])}${seg('cwCat', [['martial', 'Martial'], ['simple', 'Simple']])}
      <div class="row wrap" style="gap:10px">${['finesse', 'light', 'heavy', 'reach', 'thrown', 'two-handed', 'loading'].map((p) => `<label class="row small"><input type="checkbox" style="width:auto" data-cwp="${p}" data-cb="p_${p}" data-bool="1" ${d['p_' + p] ? 'checked' : ''}> ${E.titleCase(p)}</label>`).join('')}</div>
      <div class="grid2"><div><label class="small mute">Range (ranged/thrown)</label><input id="cwRange" data-cb="range" value="${v('range')}" placeholder="e.g. 80/320"></div>
        <div><label class="small mute">Two-handed dice (versatile)</label><input id="cwVers" data-cb="vers" value="${v('vers')}" placeholder="e.g. 1d10" autocapitalize="off"></div></div>
      <p class="tiny mute">Add a magic bonus (+1, +2…) after adding: tap the weapon in your inventory.</p>` : ''}
      <textarea id="ciNotes" data-cb="notes" placeholder="${ck === 'weapon' ? 'Special properties, in your own words' : 'Description / properties'}">${v('notes')}</textarea>
      <button class="btn primary block" data-a="addCustom">Add ${ck === 'weapon' ? 'weapon' : 'item'}</button></div>`;
  }
  function inventoryList(c, s) {
    const inv = c.inventory || [];
    if (!inv.length) return '<div class="empty card">No items yet.</div>';
    return `<div class="list">${inv.map((it) => {
      const d = (it.ref && E.DB.items[it.ref]) || it;
      const eq = ['weapon', 'armor', 'shield'].includes(d.kind) || it.equippable;
      const sub = d.kind === 'weapon' ? `${d.dmg} ${d.type}${d.mastery ? ' · ' + E.titleCase(d.mastery) : ''}` : d.kind === 'armor' ? `AC ${d.ac}${d.dexMax === null || d.dexMax === undefined ? ' + Dex' : d.dexMax ? ' + Dex (max 2)' : ''} · ${E.titleCase(d.cat)}` : d.kind === 'shield' ? '+2 AC' : (it.notes || '');
      return `<div class="li">${eq ? `<button class="pip ${it.equipped ? '' : 'used'}" style="border-radius:50%" data-a="equip" data-u="${it.uid}" title="Equip"></button>` : '<span style="width:22px"></span>'}
        <div class="grow tap" data-a="itemInfo" data-u="${it.uid}"><b>${esc(it.name || d.name)}</b>${it.bonus ? ` <span class="pill gold">+${it.bonus}</span>` : ''}${it.attuned ? ' <span class="pill violet">Attuned</span>' : ''}<div class="small mute">${esc(sub)}</div></div>
        <span class="small mute">×${it.qty || 1}</span></div>`;
    }).join('')}</div>`;
  }
  function currency(c) { return `<div class="grid2" style="grid-template-columns:repeat(5,1fr);gap:6px">${['cp','sp','ep','gp','pp'].map((k) => `<div class="center"><div class="tiny mute">${k.toUpperCase()}</div><input type="number" inputmode="numeric" value="${c.currency[k] || 0}" data-bind="currency.${k}" data-num="1" style="text-align:center;padding:8px 4px"></div>`).join('')}</div>`; }
  function tGear(c, s) {
    const att = (c.inventory || []).filter((i) => i.attuned).length;
    return `
    ${s.masteryMax ? `<div class="section-title">Weapon mastery</div><div class="card row"><div class="grow"><div class="row wrap">${(c.masteries || []).map((id) => `<span class="pill gold">${esc((E.DB.idx.weapons[id] || { name: id }).name)}</span>`).join('') || '<span class="small mute">None chosen</span>'}</div><div class="tiny mute" style="margin-top:4px">${(c.masteries || []).length}/${s.masteryMax} weapons</div></div><button class="btn sm primary" data-a="masteryPick">Choose</button></div>` : ''}
    <div class="section-title">Inventory</div>
    <div class="row" style="margin-bottom:8px"><span class="grow small mute">Tap the circle to equip · Attuned ${att}/3</span><button class="btn sm primary" data-a="addItem">${I.plus} Add</button></div>
    ${inventoryList(c, s)}
    <div class="section-title">Coins</div>${currency(c)}`;
  }
  function tNotes(c) {
    return `<div class="stack-s" style="margin-top:12px">
      <label class="small mute">Name</label><input value="${esc(c.name)}" data-bind="name">
      <div class="grid2"><div><label class="small mute">Alignment</label><input value="${esc(c.alignment)}" data-bind="alignment"></div><div><label class="small mute">Languages</label><input value="${esc(c.languages)}" data-bind="languages"></div></div>
      ${[['appearance', 'Appearance'], ['personality', 'Personality traits, ideals, bonds, flaws'], ['backstory', 'Backstory'], ['allies', 'Allies & organizations'], ['other', 'Session notes']].map(([k, n]) => `<label class="small mute">${n}</label><textarea data-bind="notes.${k}">${esc(c.notes[k] || '')}</textarea>`).join('')}
      <div class="section-title">Adjustments</div>
      <div class="grid2" style="grid-template-columns:repeat(3,1fr)">${[['hpBonus', 'Max HP'], ['acBonus', 'AC'], ['initBonus', 'Initiative'], ['spellAtkBonus', 'Spell atk'], ['spellDcBonus', 'Spell DC']].map(([k, n]) => `<div><label class="tiny mute">${n} bonus</label><input type="number" inputmode="numeric" value="${c[k] || 0}" data-bindr="${k}" data-num="1"></div>`).join('')}</div>
      <label class="row small" style="margin-top:6px"><input type="checkbox" style="width:auto" ${c.mageArmor ? 'checked' : ''} data-bindr="mageArmor" data-bool="1"> Mage Armor active (AC 13 + Dex)</label>
      <div class="section-title">Character file</div>
      <div class="grid2"><button class="btn" data-a="export">Export .json</button><button class="btn" data-a="duplicate">Duplicate</button></div>
      <button class="btn danger block" data-a="deleteChar">Delete character</button>
    </div>`;
  }


  // ------------------------------------------------------------------
  // CUSTOM ENTRIES (features, feats, subclass abilities, spells)
  // ------------------------------------------------------------------
  const ABL3 = [['int', 'Int'], ['wis', 'Wis'], ['cha', 'Cha']];
  const WPROPS = ['finesse', 'light', 'heavy', 'reach', 'thrown', 'two-handed', 'loading'];
  // A custom/library weapon entry → an inventory item the engine turns into an attack
  function weaponItem(d) {
    const props = WPROPS.filter((p) => d['p_' + p]); const vers = String(d.vers || '').replace(/\s+/g, '');
    if (/^\d*d\d+$/i.test(vers) && !props.includes('versatile')) props.push('versatile');
    return { uid: uid(), name: d.name, kind: 'weapon', custom: true, equipped: true, qty: 1, cat: `${d.wcat === 'simple' ? 'simple' : 'martial'}-${d.wrange === 'ranged' ? 'ranged' : 'melee'}`,
      dmg: String(d.dmg || '1d4').replace(/\s+/g, ''), type: d.wtype || 'slashing', props, range: String(d.range || '').trim() || undefined,
      versatile: /^\d*d\d+$/i.test(vers) ? vers : undefined, notes: d.desc || '', lib: d.lib, libAt: d.libAt, libSrc: d.libSrc };
  }
  // Copy a Table Library entry onto a character (features/spells → custom, weapons → inventory)
  function addLibEntry(c, e, campaignId) {
    const base = Object.assign({}, e, { lib: e.id, libAt: e.updatedAt, libSrc: campaignId }); delete base.updatedAt;
    if (e.type === 'weapon') { (c.inventory = c.inventory || []).push(weaponItem(Object.assign(base, { id: undefined }))); return; }
    base.id = uid(); c.custom = Array.isArray(c.custom) ? c.custom : []; c.custom.push(base);
  }
  // Refresh copies when the DM has edited the library entry since
  function syncLibCopies(c, all) {
    let changed = false;
    for (let i = 0; i < (c.custom || []).length; i++) {
      const x = c.custom[i]; if (!x.lib) continue; const e = all[x.lib];
      if (e && e.updatedAt !== x.libAt) { const n = Object.assign({}, e, { id: x.id, lib: e.id, libAt: e.updatedAt, libSrc: x.libSrc }); delete n.updatedAt; c.custom[i] = n; changed = true; }
    }
    for (let i = 0; i < (c.inventory || []).length; i++) {
      const it = c.inventory[i]; if (!it.lib) continue; const e = all[it.lib];
      if (e && e.updatedAt !== it.libAt) { const n = weaponItem(Object.assign({}, e, { lib: e.id, libAt: e.updatedAt, libSrc: it.libSrc })); Object.assign(it, n, { uid: it.uid, equipped: it.equipped, qty: it.qty, bonus: it.bonus, attuned: it.attuned }); changed = true; }
    }
    return changed;
  }
  const DMG_TYPES = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'];

  // ------------------------------------------------------------------
  // TABLE LIBRARY → content pack (custom classes, subclasses, species)
  // ------------------------------------------------------------------
  const ARR20 = (m) => { const a = []; let v = 0; for (let l = 1; l <= 20; l++) { if (m[l] !== undefined) v = m[l]; a.push(v); } return a; };
  const USE_OPTS = [['', 'No limit'], ['1', '1'], ['2', '2'], ['3', '3'], ['4', '4'], ['5', '5'], ['6', '6'], ['prof', 'Prof. bonus'], ['level', 'Class level'], ['str', 'Str mod'], ['dex', 'Dex mod'], ['con', 'Con mod'], ['int', 'Int mod'], ['wis', 'Wis mod'], ['cha', 'Cha mod']];
  const CASTER_TABLES = () => {
    const src = (id) => (((window.SRD_CONTENT || {}).classes || []).find((c) => c.id === id) || {}).caster || {};
    const pick = (c) => ({ cantrips: c.cantrips, prepared: c.prepared, pactSlots: c.pactSlots, pactLevel: c.pactLevel });
    return { full: pick(src('cleric')), half: pick(src('paladin')), pact: pick(src('warlock')),
      third: { cantrips: ARR20({ 3: 2, 10: 3 }), prepared: [0, 0, 3, 4, 4, 4, 5, 6, 6, 7, 8, 8, 9, 10, 10, 11, 11, 11, 12, 13] } };
  };
  function libFeatures(e, id, levelCap) {
    const resources = []; const feats = [];
    (e.features || []).forEach((f, i) => {
      if (!f || !String(f.name || '').trim()) return;
      const lvl = Math.max(1, Math.min(levelCap, Number(f.level) || 1));
      const out = { level: lvl, name: String(f.name).trim().slice(0, 60), desc: f.desc || '' };
      if (['action', 'bonus', 'reaction', 'other'].includes(f.act)) out.act = f.act;
      const dice = String(f.dice || '').replace(/\s+/g, ''); if (/^\d*d\d+([+-]\d+)?$/i.test(dice)) out.roll = dice;
      if (f.uses) { const rid = id + '-r' + i; const u = /^\d+$/.test(f.uses) ? Number(f.uses) : f.uses; resources.push({ id: rid, name: out.name, uses: u, recharge: f.recharge === 'short' ? 'short' : 'long', from: lvl }); out.res = rid; }
      feats.push(out);
    });
    return { feats, resources };
  }
  function libToPack(entries) {
    const pack = { classes: [], subclasses: [], species: [] };
    const T = CASTER_TABLES();
    for (const e of entries || []) {
      const id = 'lib-' + e.id;
      if (e.type === 'class') {
        const { feats, resources } = libFeatures(e, id, 20);
        const subLvl = Math.max(1, Math.min(20, Number(e.subclassLevel) || 3));
        feats.push({ level: subLvl, name: e.name + ' Subclass', desc: 'Choose a subclass. You gain its features at the levels it lists.', subclass: true });
        if (e.asi !== false) {
          for (const l of [4, 8, 12, 16]) feats.push({ level: l, name: 'Ability Score Improvement', desc: 'Take the Ability Score Improvement feat or another General feat you qualify for.', choices: [{ id: 'feat', type: 'feat', category: 'general', label: 'General feat (or ASI)' }] });
          feats.push({ level: 19, name: 'Epic Boon', desc: 'Gain an Epic Boon feat (or another feat you qualify for).', choices: [{ id: 'boon', type: 'feat', category: 'epic', label: 'Epic Boon' }] });
        }
        const prog = ['full', 'half', 'third', 'pact'].includes(e.caster) ? e.caster : null;
        if (prog) feats.push({ level: prog === 'third' ? 3 : 1, name: 'Spellcasting', desc: `You cast spells from the ${E.titleCase(e.spellList || 'wizard')} list using ${ABN[e.castAbility || 'int']}. Prepare spells on the Spells tab.` });
        feats.sort((a, b) => a.level - b.level);
        const skillsFrom = Object.keys(E.SKILLS).filter((k) => e['sk_' + k]);
        const def = { id, name: e.name, library: true, hitDie: [6, 8, 10, 12].includes(Number(e.hitDie)) ? Number(e.hitDie) : 8, primary: [e.primary || 'str'],
          saves: AB.filter((a) => e['sv_' + a]).slice(0, 2), armor: ['light', 'medium', 'heavy', 'shield'].filter((a) => e['ar_' + a]), weapons: ['simple', 'martial'].filter((w) => e['wp_' + w]), tools: [],
          skills: { n: Math.max(0, Math.min(6, Number(e.skillsN) || 2)), from: skillsFrom.length ? skillsFrom : Object.keys(E.SKILLS) },
          subclassLevel: subLvl, blurb: e.blurb || 'A class from your DM\'s Table Library.', resources, columns: [], features: feats, subclasses: [] };
        if (e.mastery) def.masteries = ARR20({ 1: 2, 4: 3, 10: 4 });
        if (prog) def.caster = Object.assign({ ability: ['int', 'wis', 'cha'].includes(e.castAbility) ? e.castAbility : 'int', progression: prog, list: e.spellList || 'wizard' }, T[prog]);
        pack.classes.push(def);
      } else if (e.type === 'subclass' && e.parent) {
        const { feats, resources } = libFeatures(e, id, 20);
        pack.subclasses.push({ class: e.parent, id, name: e.name, library: true, blurb: e.blurb || '', features: feats.sort((a, b) => a.level - b.level), resources });
      } else if (e.type === 'species') {
        const { feats, resources } = libFeatures(e, id, 20);
        const dv = Number(e.darkvision) || 0; const pre = [];
        if (dv) pre.push({ level: 1, name: 'Darkvision', desc: dv + ' ft.', effects: [{ darkvision: dv }] });
        if (e.resist) pre.push({ level: 1, name: E.titleCase(e.resist) + ' Resistance', desc: 'Resistance to ' + E.titleCase(e.resist) + ' damage.', effects: [{ resist: [e.resist] }] });
        pack.species.push({ id, name: e.name, library: true, size: e.size || 'Medium', speed: Number(e.speed) || 30, blurb: e.blurb || '', resources, features: pre.concat(feats.sort((a, b) => a.level - b.level)) });
      }
    }
    return pack.classes.length || pack.subclasses.length || pack.species.length ? pack : null;
  }
  // the feature-row editor used by class / subclass / species entries
  function featRows(d, levelLabel) {
    const rows = d.features || [];
    const sel = (path, opts, val) => `<select data-cb="${path}">${opts.map(([v, n]) => `<option value="${v}" ${String(val ?? '') === v ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
    return `<div class="stack-s">${rows.map((f, i) => `
      <div class="card tight frow"><div class="row" style="gap:8px"><input type="number" inputmode="numeric" min="1" max="20" style="width:64px;text-align:center" value="${Number(f.level) || 1}" data-cb="features.${i}.level" aria-label="${levelLabel}">
        <input class="grow" value="${esc(f.name || '')}" data-cb="features.${i}.name" placeholder="Feature name" maxlength="60">
        <button class="iconbtn" data-a="custFeatDel" data-i="${i}" aria-label="Remove">${I.x}</button></div>
        <textarea rows="2" data-cb="features.${i}.desc" placeholder="What it does, in your own words">${esc(f.desc || '')}</textarea>
        <div class="grid2" style="grid-template-columns:1fr 1fr 1fr;gap:6px">${sel(`features.${i}.act`, [['', 'Passive'], ['action', 'Action'], ['bonus', 'Bonus'], ['reaction', 'Reaction'], ['other', 'Other']], f.act)}
          ${sel(`features.${i}.uses`, USE_OPTS.map(([v, n]) => [v, v ? 'Uses: ' + n : n]), f.uses)}${sel(`features.${i}.recharge`, [['long', 'Long Rest'], ['short', 'Short Rest']], f.recharge || 'long')}</div>
        <input value="${esc(f.dice || '')}" data-cb="features.${i}.dice" placeholder="Dice to roll (optional), e.g. 1d8" autocapitalize="off" autocomplete="off"></div>`).join('')}
      <button class="btn block custom-add" data-a="custFeatAdd">${I.plus} Add a feature</button>
      <p class="tiny mute">The number on the left is the ${levelLabel} it's gained at.</p></div>`;
  }
  function newDraft(t, act, source) {
    if (t === 'spell') return { type: 'spell', id: uid(), level: 1, time: 'action', range: '', dur: 'Instantaneous', roll: '', atk: 'ranged', save: 'dex', healMod: true, scale: true, source: source || '' };
    if (t === 'weapon') return { type: 'weapon', id: uid(), wrange: 'melee', wcat: 'martial', wtype: 'slashing', source: source || '' };
    if (t === 'class') return { type: 'class', id: uid(), source: 'Classes', hitDie: '8', primary: 'str', sv_str: true, sv_con: true, ar_light: true, wp_simple: true, skillsN: '2', caster: 'none', castAbility: 'int', spellList: 'wizard', subclassLevel: 3, asi: true, features: [{ level: 1, name: '', recharge: 'long' }] };
    if (t === 'subclass') return { type: 'subclass', id: uid(), source: 'Subclasses', parent: '', features: [{ level: 3, name: '', recharge: 'long' }] };
    if (t === 'species') return { type: 'species', id: uid(), source: 'Species', size: 'Medium', speed: 30, darkvision: '0', resist: '', features: [{ level: 1, name: '', recharge: 'long' }] };
    return { type: 'feature', id: uid(), act: act || '', uses: 0, recharge: 'long', source: source || '' };
  }
  function viewCustom(m, c, s) {
    const d = m.d; const kind = d.type;
    const seg = (field, opts, act = 'custSet') => `<div class="seg wrap">${opts.map(([v, n]) => `<button class="${String(d[field] ?? '') === String(v) ? 'on' : ''}" data-a="${act}" data-f="${field}" data-v="${esc(v)}">${n}</button>`).join('')}</div>`;
    const inp = (field, ph, x = '') => `<input value="${esc(d[field] ?? '')}" data-cb="${field}" placeholder="${esc(ph)}" ${x}>`;
    const lab = (t, hint) => `<label class="small mute">${t}${hint ? ` <span class="tiny">· ${hint}</span>` : ''}</label>`;
    const chk = (field, t) => `<label class="row small"><input type="checkbox" style="width:auto" ${d[field] ? 'checked' : ''} data-cb="${field}" data-bool="1"> ${t}</label>`;
    const lib = m.target === 'library';
    const libCount = !lib && !m.edit && window.Library ? window.Library.extrasCount() : 0;
    const head = (libCount ? `<button class="card row tap lib-cta" data-a="libPick"><div class="grow" style="text-align:left"><b>Choose from your DM's Table Library</b><div class="small mute">${libCount} entr${libCount === 1 ? 'y' : 'ies'} ready to add</div></div><span class="pill gold">Browse</span></button><div class="tiny mute center">or make your own</div>` : '')
      + (m.edit ? '' : `<div class="seg ${lib ? 'wrap' : ''}">${[['feature', 'Feature / feat'], ['spell', 'Spell'], ['weapon', 'Weapon']].concat(lib ? [['class', 'Class'], ['subclass', 'Subclass'], ['species', 'Species']] : []).map(([v, n]) => `<button class="${kind === v ? 'on' : ''}" data-a="custKind" data-v="${v}">${n}</button>`).join('')}</div>`);
    const lvlField = `${lab('Unlocks at character level', 'optional · good for subclass features')}<input type="number" inputmode="numeric" min="0" max="20" value="${Number(d.minLevel) || ''}" placeholder="Always" data-cb="minLevel">`;
    const groupField = lib ? `${lab('Group', 'players can add a whole group at once')}${inp('source', 'e.g. Battle Master, Homebrew spells, Loot')}` : '';
    let body;
    const ck = (field, t) => `<label class="row small"><input type="checkbox" style="width:auto" ${d[field] ? 'checked' : ''} data-cb="${field}" data-bool="1"> ${t}</label>`;
    if (kind === 'class') {
      const lists = ['bard', 'cleric', 'druid', 'paladin', 'ranger', 'sorcerer', 'warlock', 'wizard'];
      body = `
        ${lab('Class name')}${inp('name', 'e.g. Blood Hunter', 'maxlength="60"')}
        ${lab('One-line description', 'shown in the builder')}${inp('blurb', 'e.g. A hunter who trades vitality for power')}
        ${lab('Hit die')}${seg('hitDie', [['6', 'd6'], ['8', 'd8'], ['10', 'd10'], ['12', 'd12']])}
        <div class="grid2"><div>${lab('Primary ability')}<select data-cb="primary">${AB.map((a) => `<option value="${a}" ${d.primary === a ? 'selected' : ''}>${ABN[a]}</option>`).join('')}</select></div>
          <div>${lab('Subclass at level')}<input type="number" inputmode="numeric" min="1" max="20" value="${Number(d.subclassLevel) || 3}" data-cb="subclassLevel"></div></div>
        ${lab('Saving throws', 'pick two')}<div class="row wrap" style="gap:10px">${AB.map((a) => ck('sv_' + a, ABN[a])).join('')}</div>
        ${lab('Armor training')}<div class="row wrap" style="gap:10px">${['light', 'medium', 'heavy', 'shield'].map((a) => ck('ar_' + a, E.titleCase(a === 'shield' ? 'shields' : a))).join('')}</div>
        ${lab('Weapons')}<div class="row wrap" style="gap:10px">${ck('wp_simple', 'Simple')}${ck('wp_martial', 'Martial')}${ck('mastery', 'Weapon Mastery')}</div>
        <div class="grid2"><div>${lab('Skills to choose')}<select data-cb="skillsN">${[1, 2, 3, 4].map((n) => `<option value="${n}" ${String(d.skillsN) === String(n) ? 'selected' : ''}>${n}</option>`).join('')}</select></div><div class="tiny mute" style="align-self:end">From the ticked skills, or any skill if none are ticked.</div></div>
        <details class="card tight"><summary class="small">Skill list</summary><div class="row wrap" style="gap:8px;margin-top:8px">${Object.keys(E.SKILLS).map((k) => ck('sk_' + k, E.titleCase(k))).join('')}</div></details>
        ${lab('Spellcasting')}${seg('caster', [['none', 'None'], ['full', 'Full'], ['half', 'Half'], ['third', 'Third'], ['pact', 'Pact']])}
        ${d.caster && d.caster !== 'none' ? `<div class="grid2"><div>${lab('Casting ability')}<select data-cb="castAbility">${ABL3.map(([a, n]) => `<option value="${a}" ${d.castAbility === a ? 'selected' : ''}>${ABN[a]}</option>`).join('')}</select></div>
          <div>${lab('Spell list')}<select data-cb="spellList">${lists.map((l) => `<option value="${l}" ${d.spellList === l ? 'selected' : ''}>${E.titleCase(l)}</option>`).join('')}</select></div></div>
          <p class="tiny mute">Full = like a Wizard, Half = like a Paladin, Third = starts at level 3, Pact = like a Warlock. Slots and prepared spells are worked out for you.</p>` : ''}
        ${ck('asi', 'Standard Ability Score Improvements (levels 4, 8, 12, 16) and Epic Boon (19)')}
        <div class="section-title">Class features</div>${featRows(d, 'class level')}`;
    } else if (kind === 'subclass') {
      const classes = E.DB.classes.filter((k) => !d.id || k.id !== 'lib-' + d.id);
      body = `
        ${lab('Subclass name')}${inp('name', 'e.g. Battle Master', 'maxlength="60"')}
        ${lab('For class')}<select data-cb="parent"><option value="">Choose…</option>${classes.map((k) => `<option value="${k.id}" ${d.parent === k.id ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}</select>
        ${lab('One-line description', 'optional')}${inp('blurb', 'e.g. Tactical maneuvers fuelled by Superiority Dice')}
        <div class="section-title">Subclass features</div>${featRows(d, 'class level')}`;
    } else if (kind === 'species') {
      body = `
        ${lab('Species name')}${inp('name', 'e.g. Tabaxi', 'maxlength="60"')}
        ${lab('One-line description', 'shown in the builder')}${inp('blurb', 'e.g. Curious cat-folk with lightning reflexes')}
        ${lab('Size')}${seg('size', [['Small', 'Small'], ['Medium', 'Medium'], ['Small or Medium', 'Either']])}
        <div class="grid2"><div>${lab('Speed (ft)')}<input type="number" inputmode="numeric" min="0" max="120" value="${Number(d.speed) || 30}" data-cb="speed"></div>
          <div>${lab('Darkvision')}<select data-cb="darkvision">${[['0', 'None'], ['60', '60 ft'], ['120', '120 ft']].map(([v, n]) => `<option value="${v}" ${String(d.darkvision) === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div></div>
        ${lab('Damage resistance', 'optional')}<select data-cb="resist"><option value="">None</option>${DMG_TYPES.map((t) => `<option value="${t}" ${d.resist === t ? 'selected' : ''}>${E.titleCase(t)}</option>`).join('')}</select>
        <div class="section-title">Traits</div>${featRows(d, 'character level')}`;
    } else if (kind === 'spell') {
      const longer = !['action', 'bonus', 'reaction'].includes(d.time);
      body = `
        ${lab('Spell name')}${inp('name', 'e.g. Tasha\'s Mind Whip', 'maxlength="60"')}${groupField}
        <div class="grid2"><div>${lab('Level')}<select data-cb="level">${Array.from({ length: 10 }, (_, i) => `<option value="${i}" ${Number(d.level) === i ? 'selected' : ''}>${i ? ORD(i) + ' level' : 'Cantrip'}</option>`).join('')}</select></div>
          <div>${lab('School', 'optional')}${inp('school', 'e.g. Enchantment')}</div></div>
        ${lab('Casting time')}${seg('time', [['action', 'Action'], ['bonus', 'Bonus'], ['reaction', 'Reaction'], [longer ? d.time : '1 minute', 'Longer']])}
        ${longer ? inp('time', 'e.g. 1 minute') : ''}
        <div class="grid2"><div>${lab('Range')}${inp('range', 'e.g. 60 ft')}</div><div>${lab('Duration')}${inp('dur', 'e.g. 1 minute')}</div></div>
        ${lab('Components', 'optional')}${inp('comp', 'V, S, M')}
        <div class="row">${chk('conc', 'Concentration')}${chk('ritual', 'Ritual')}</div>
        <div class="section-title">Rolls</div>
        ${seg('roll', [['', 'None'], ['attack', 'Spell attack'], ['save', 'Saving throw']], 'custRoll')}
        ${d.roll === 'attack' ? seg('atk', [['ranged', 'Ranged'], ['melee', 'Melee']]) : ''}
        ${d.roll === 'save' ? `${lab('Targets make a')}<select data-cb="save">${AB.map((a) => `<option value="${a}" ${d.save === a ? 'selected' : ''}>${ABN[a]} save</option>`).join('')}</select>` : ''}
        <div class="grid2"><div>${lab('Damage dice', 'e.g. 3d6')}${inp('dmg', 'none', 'autocapitalize="off" autocomplete="off"')}</div>
          <div>${lab('Damage type')}<select data-cb="dmgType"><option value="">—</option>${DMG_TYPES.map((t) => `<option value="${t}" ${d.dmgType === t ? 'selected' : ''}>${E.titleCase(t)}</option>`).join('')}<option value="chosen" ${d.dmgType === 'chosen' ? 'selected' : ''}>Your choice</option></select></div></div>
        ${Number(d.level) === 0 ? chk('scale', 'Damage grows at levels 5, 11 and 17 (like most cantrips)') : ''}
        <div class="grid2"><div>${lab('Healing dice', 'e.g. 2d8')}${inp('heal', 'none', 'autocapitalize="off" autocomplete="off"')}</div>
          <div>${lab('Cast with')}<select data-cb="ability"><option value="">Your class's ability</option>${ABL3.map(([a, n]) => `<option value="${a}" ${d.ability === a ? 'selected' : ''}>${n}</option>`).join('')}</select></div></div>
        ${chk('healMod', 'Add your spellcasting modifier to healing')}
        <div class="section-title">Text</div>
        ${lab('What it does', 'your own short summary')}<textarea data-cb="desc" rows="5" placeholder="A short summary in your own words.">${esc(d.desc || '')}</textarea>
        ${lab('At higher levels', 'optional')}${inp('higher', 'e.g. +1d6 per slot level above 1st')}
        ${lvlField}`;
    } else if (kind === 'weapon') {
      body = `
        ${lab('Weapon name')}${inp('name', 'e.g. Moonblade', 'maxlength="60"')}${groupField}
        <div class="grid2"><div>${lab('Damage dice')}${inp('dmg', '1d8', 'autocapitalize="off" autocomplete="off"')}</div>
          <div>${lab('Damage type')}<select data-cb="wtype">${['slashing', 'piercing', 'bludgeoning'].concat(DMG_TYPES.filter((t) => !['slashing', 'piercing', 'bludgeoning'].includes(t))).map((t) => `<option value="${t}" ${d.wtype === t ? 'selected' : ''}>${E.titleCase(t)}</option>`).join('')}</select></div></div>
        ${seg('wrange', [['melee', 'Melee'], ['ranged', 'Ranged']])}${seg('wcat', [['martial', 'Martial'], ['simple', 'Simple']])}
        <div class="row wrap" style="gap:10px">${WPROPS.map((p) => `<label class="row small"><input type="checkbox" style="width:auto" data-cb="p_${p}" data-bool="1" ${d['p_' + p] ? 'checked' : ''}> ${E.titleCase(p)}</label>`).join('')}</div>
        <div class="grid2"><div>${lab('Range', 'ranged/thrown')}${inp('range', 'e.g. 80/320')}</div><div>${lab('Two-handed dice', 'versatile')}${inp('vers', 'e.g. 1d10', 'autocapitalize="off"')}</div></div>
        ${lab('Special properties', 'your own short summary')}<textarea data-cb="desc" rows="4">${esc(d.desc || '')}</textarea>`;
    } else {
      body = `
        ${lab('Name')}${inp('name', 'e.g. Superiority Dice, Telekinetic', 'maxlength="60"')}
        ${lib ? groupField : `${lab('Where it comes from', 'groups it on the Features tab')}${inp('source', 'e.g. Battle Master (Fighter 3), Feat, Magic item')}`}
        ${lab('When you use it')}${seg('act', [['', 'Passive'], ['action', 'Action'], ['bonus', 'Bonus'], ['reaction', 'Reaction'], ['other', 'Other']])}
        <div class="grid2"><div>${lab('Uses', '0 = no limit')}<input type="number" inputmode="numeric" min="0" max="99" value="${Number(d.uses) || 0}" data-cb="uses"></div>
          <div>${lab('Dice to roll', 'optional')}${inp('dice', 'e.g. 1d8 or 2d6+3', 'autocapitalize="off" autocomplete="off"')}</div></div>
        ${lab('Uses come back after a')}${seg('recharge', [['short', 'Short or Long Rest'], ['long', 'Long Rest']])}
        ${lab('What it does', 'your own short summary')}<textarea data-cb="desc" rows="6" placeholder="A short summary in your own words. Start lines with - for a list.">${esc(d.desc || '')}</textarea>
        ${lvlField}`;
    }
    const title = lib ? (m.edit ? 'Edit library entry' : 'New library entry') : m.edit ? 'Edit custom ' + (kind === 'spell' ? 'spell' : 'entry') : 'Add your own';
    const intro = lib ? `<p class="small mute">${m.scope === 'site' ? 'Shared with every campaign.' : `Players in ${esc(m.campaignName || 'this campaign')} can add this to their characters.`} Each save is a new version; players see an update they can review before it changes their sheet.</p>
        <div class="row" style="gap:8px"><span class="small mute grow">Ruleset</span><div class="seg">${['2024', '2014'].map((r) => `<button class="${(m.rules || '2024') === r ? 'on' : ''}" data-a="rlHandRules" data-v="${r}">${r}</button>`).join('')}</div></div>`
      : d.lib ? `<p class="small mute">From your DM's Table Library. If your DM changes it, you'll be offered the update to review.</p>`
      : m.edit ? '' : `<p class="small mute">For things from other books your table uses. They work like everything else on the sheet: rolls, uses and rests.</p>`;
    const foot = lib
      ? `${m.edit ? `<button class="btn danger" data-a="libDel" data-id="${esc(m.itemId || d.id)}">Disable</button>` : `<button class="btn" data-a="custSave" data-more="1">Save + next</button>`}<button class="btn primary grow" data-a="custSave">Save</button>`
      : `${m.edit ? `<button class="btn danger" data-a="custDel" data-id="${esc(d.id)}">Delete</button>` : ''}<button class="btn primary grow" data-a="custSave">${m.edit ? 'Save' : 'Add to sheet'}</button>`;
    return shell(title, `<div class="stack-s">${head}${intro}${body}</div>`, foot, { full: true });
  }

  // ------------------------------------------------------------------
  // MODALS
  // ------------------------------------------------------------------
  function shell(title, body, foot, opts = {}) {
    return `<div class="scrim" data-a="${opts.noClose ? '' : 'scrim'}"><div class="sheet ${opts.full ? 'full' : ''}" data-stop="1">${opts.full ? '' : '<div class="grab"></div>'}
      <header><div class="grow"><h3>${title}</h3>${opts.sub ? `<div class="small mute">${opts.sub}</div>` : ''}</div><button class="iconbtn" data-a="close">${I.x}</button></header>
      <div class="body">${body}</div>${foot ? `<footer>${foot}</footer>` : ''}</div></div>`;
  }
  function viewModal(m) {
    const c = ch(); const s = sheet;
    switch (m.type) {
      case 'detail': return shell(esc(m.title), m.body, m.foot, { sub: m.sub });
      case 'hp': return shell('Hit points', `
        <div class="center"><div class="serif" style="font-size:46px;font-weight:700">${s.hpCurrent}<span class="mute" style="font-size:22px"> / ${s.hpMax}</span></div>${s.tempHp ? `<div style="color:var(--sky)">+${s.tempHp} temporary</div>` : ''}</div>
        <input id="hpAmt" type="number" inputmode="numeric" placeholder="Amount" style="font-size:22px;text-align:center;margin-top:14px">
        <div class="grid2" style="grid-template-columns:repeat(3,1fr);margin-top:10px">
          <button class="btn" style="color:#ff8b8b;border-color:rgba(209,75,75,.5)" data-a="hpApply" data-k="dmg">Damage</button>
          <button class="btn" style="color:#9dd398;border-color:rgba(111,174,106,.5)" data-a="hpApply" data-k="heal">Heal</button>
          <button class="btn" style="color:var(--sky);border-color:rgba(111,163,217,.5)" data-a="hpApply" data-k="temp">Temp HP</button>
        </div>
        <button class="btn block ghost" style="margin-top:8px" data-a="hpApply" data-k="full">Restore to full</button>`);
      case 'rest': {
        const hdRows = Object.entries(s.hitDice).map(([d, n]) => { const left = n - (c.hdUsed[d] || 0); return `<div class="li"><b class="grow">d${d}</b><span class="small mute">${left}/${n} left</span><button class="btn sm" ${left ? '' : 'disabled'} data-a="spendHd" data-d="${d}">Spend & roll</button></div>`; }).join('');
        const short = s.resources.filter((r) => r.recharge === 'short').map((r) => r.name);
        return shell('Rest', `
          <div class="seg"><button class="${m.kind !== 'long' ? 'on' : ''}" data-a="restKind" data-k="short">Short rest</button><button class="${m.kind === 'long' ? 'on' : ''}" data-a="restKind" data-k="long">Long rest</button></div>
          ${m.kind !== 'long' ? `<p class="small mute">1 hour. Spend Hit Dice to heal (each: die + ${sign(s.mods.con)} Con).</p><div class="list">${hdRows}</div>
            <p class="small mute">Recovers: ${[...short, s.pact ? 'Pact Magic slots' : ''].filter(Boolean).join(', ') || 'nothing else'}.</p>`
          : `<p class="small mute">8 hours. Regain all HP, all Hit Dice, all spell slots and every limited-use feature. Reduce Exhaustion by 1.</p>`}`,
          m.kind !== 'long' ? `<button class="btn primary block" data-a="doRest" data-k="short">Finish short rest</button>` : `<button class="btn primary block" data-a="doRest" data-k="long">Take long rest</button>`);
      }
      case 'menu': return shell('Character', `<div class="list">
        <div class="li tap" data-a="iOpen"><b class="grow">Initiative tracker</b><span class="small mute">${S.init ? 'Room ' + esc(S.init.code) : 'Join or run'}</span></div>
        <div class="li tap" data-a="editBuild"><b class="grow">Edit in builder</b></div>
        <div class="li tap" data-a="choices" data-all="1"><b class="grow">All choices</b><span class="small mute">${s.choices.length}</span></div>
        ${window.Library ? `<div class="li tap" data-a="rlHistory"><b class="grow">Progression history</b><span class="small mute">${(c.history || []).length} entries</span></div>
        <div class="li tap" data-a="rlRuleset"><b class="grow">Ruleset</b><span class="small mute">${esc(c.ruleset || 'not set')}${c.rulesetReview ? ' · review' : ''}</span></div>
        ${window.Library.updatesFor(c).length ? `<div class="li tap" data-a="rlUpdates"><b class="grow">Rules updates</b><span class="pill gold">${window.Library.updatesFor(c).length}</span></div>` : ''}` : ''}
        <div class="li tap" data-a="levelDown"><b class="grow">Remove last level</b><span class="small mute">${s.total ? 'Level ' + s.total + ' → ' + (s.total - 1) : ''}</span></div>
        <div class="li tap" data-a="export"><b class="grow">Export .json</b></div>
        <div class="li tap" data-a="go" data-view="content"><b class="grow">Content library</b></div>
        <div class="li tap" data-a="deleteChar" style="color:#ff8b8b"><b class="grow">Delete character</b><span class="small mute">${esc(c.name || 'Unnamed')}</span></div>
      </div>`);
      case 'choices': {
        const list = m.all ? s.choices : s.pending;
        return shell(m.all ? 'All choices' : 'Choices waiting', `<div class="stack">${list.length ? renderChoices(list, s) : '<div class="empty">Nothing to choose right now ✓</div>'}${spellButtons(s)}</div>`, `<button class="btn primary block" data-a="close">Done</button>`, { full: true });
      }
      case 'levelup': return viewLevelUp(m, c, s);
      case 'spellpick': return viewSpellPick(m, c, s);
      case 'masterypick': {
        const sel = c.masteries || [];
        const allowed = E.DB.weapons.filter((w) => s.prof.weapons.some((p) => w.cat.startsWith(p.split('-')[0])) || s.prof.weapons.includes(w.id));
        return shell('Weapon mastery', `<p class="small mute">Choose ${s.masteryMax} weapons whose mastery property you can use.</p>
          <div class="stack-s">${allowed.map((w) => `<div class="card tight pick row ${sel.includes(w.id) ? 'on' : ''}" data-a="mastery" data-id="${w.id}"><div class="grow"><b>${esc(w.name)}</b> <span class="pill gold">${E.titleCase(w.mastery)}</span><div class="small mute">${esc(E.DB.masteryDesc[w.mastery] || '')}</div></div><div class="check"></div></div>`).join('')}</div>`,
          `<button class="btn primary block" data-a="close">Done · ${sel.length}/${s.masteryMax}</button>`, { full: true });
      }
      case 'custom': return viewCustom(m, c, s);
      case 'additem': {
        const q = (m.q || '').toLowerCase(); const cat = m.cat || 'weapon';
        const src = cat === 'weapon' ? E.DB.weapons : cat === 'armor' ? E.DB.armor : cat === 'magic' ? (E.DB.magicItems || []) : E.DB.gear;
        const items = E.offer(src, c).filter((x) => !q || x.name.toLowerCase().includes(q));
        return shell('Add item', `
          <div class="seg">${[['weapon', 'Weapons'], ['armor', 'Armor'], ['gear', 'Gear']].concat((E.DB.magicItems || []).length ? [['magic', 'Magic']] : []).concat([['custom', 'Custom']]).map(([k, n]) => `<button class="${cat === k ? 'on' : ''}" data-a="itemCat" data-k="${k}">${n}</button>`).join('')}</div>
          ${cat === 'custom' ? customItemForm(m) : `
          <div class="search" style="margin-top:10px">${I.search}<input id="itemQ" value="${esc(m.q || '')}" placeholder="Search" data-live="itemQ"></div>
          <div class="list" style="margin-top:10px">${items.map((x) => `<div class="li tap" data-a="addRef" data-id="${x.id}"><div class="grow"><b>${esc(x.name)}</b><div class="small mute">${x.kind === 'weapon' ? `${x.dmg} ${x.type} · ${E.titleCase(x.cat)} · ${E.titleCase(x.mastery)}` : x.kind === 'armor' ? `AC ${x.ac} · ${E.titleCase(x.cat)}` : x.kind === 'shield' ? '+2 AC' : ''}</div></div>${I.plus}</div>`).join('')}</div>`}`,
          null, { full: true });
      }
      case 'item': {
        const it = (c.inventory || []).find((x) => x.uid === m.uid); if (!it) return '';
        const d = (it.ref && E.DB.items[it.ref]) || it;
        return shell(esc(it.name || d.name), `<div class="stack-s">
          ${d.kind === 'weapon' ? `<div class="card small kv"><span class="k">Damage</span><span>${d.dmg} ${d.type}${d.versatile ? ` (${d.versatile} two-handed)` : ''}</span><span class="k">Properties</span><span>${(d.props || []).map(E.titleCase).join(', ') || '—'}${d.range ? ` (${d.range})` : ''}</span><span class="k">Mastery</span><span>${esc(E.DB.masteryDesc[d.mastery] || d.mastery || '—')}</span></div>` : ''}
          <label class="small mute">Name</label><input value="${esc(it.name || d.name)}" data-ibind="name" data-u="${it.uid}">
          ${it.custom && d.kind === 'weapon' ? `<div class="grid2"><div><label class="small mute">Damage dice</label><input value="${esc(it.dmg || '')}" data-ibind="dmg" data-u="${it.uid}" autocapitalize="off"></div><div><label class="small mute">Damage type</label><input value="${esc(it.type || '')}" data-ibind="type" data-u="${it.uid}" autocapitalize="off"></div></div>` : ''}
          <div class="grid2"><div><label class="small mute">Quantity</label><input type="number" inputmode="numeric" value="${it.qty || 1}" data-ibind="qty" data-num="1" data-u="${it.uid}"></div>
          <div><label class="small mute">Magic bonus (+X)</label><input type="number" inputmode="numeric" value="${it.bonus || 0}" data-ibind="bonus" data-num="1" data-u="${it.uid}"></div></div>
          ${d.kind !== 'weapon' && d.kind !== 'armor' && d.kind !== 'shield' ? `<div><label class="small mute">AC bonus while equipped (e.g. Ring of Protection)</label><input type="number" inputmode="numeric" value="${it.acBonus || 0}" data-ibind="acBonus" data-num="1" data-u="${it.uid}"></div><label class="row small"><input type="checkbox" style="width:auto" ${it.equippable ? 'checked' : ''} data-ibind="equippable" data-bool="1" data-u="${it.uid}"> Can be equipped/worn</label>` : ''}
          <label class="row small"><input type="checkbox" style="width:auto" ${it.attuned ? 'checked' : ''} data-ibind="attuned" data-bool="1" data-u="${it.uid}"> Attuned</label>
          ${d.kind === 'weapon' && s.features.some((f) => f.name === 'Pact of the Blade') ? `<label class="row small"><input type="checkbox" style="width:auto" ${it.pact ? 'checked' : ''} data-ibind="pact" data-bool="1" data-u="${it.uid}"> Pact weapon (use Charisma)</label>` : ''}
          <label class="small mute">Notes</label><textarea data-ibind="notes" data-u="${it.uid}">${esc(it.notes || '')}</textarea></div>`,
          `<button class="btn danger" data-a="delItem" data-u="${it.uid}">Remove</button><button class="btn primary grow" data-a="close">Done</button>`);
      }
      case 'cast': {
        const sp = s.spells.find((x) => x.id === m.id && x.cls === m.cls) || s.spells.find((x) => x.id === m.id);
        const opts = [];
        s.slots.forEach((n, i) => { const l = i + 1; if (l >= sp.level) opts.push({ l, left: n - (c.slotsUsed[l] || 0) }); });
        return shell('Cast ' + esc(sp.name), `<p class="small mute">Choose a slot. ${esc(sp.higher || '')}</p><div class="list">
          ${opts.map((o) => `<div class="li"><b class="grow">${ORD(o.l)} level</b><span class="small mute">${o.left} left</span><button class="btn sm primary" ${o.left > 0 ? '' : 'disabled'} data-a="castSlot" data-l="${o.l}" data-id="${sp.id}">Cast</button></div>`).join('')}
          ${s.pact && s.pact.level >= sp.level ? `<div class="li"><b class="grow">Pact slot (${ORD(s.pact.level)})</b><span class="small mute">${s.pact.count - (c.pactUsed || 0)} left</span><button class="btn sm primary" ${s.pact.count - (c.pactUsed || 0) > 0 ? '' : 'disabled'} data-a="castSlot" data-l="pact" data-id="${sp.id}">Cast</button></div>` : ''}
          ${sp.always || sp.ritual ? `<div class="li"><b class="grow">${sp.ritual ? 'As a ritual (+10 min)' : 'Free use (feature)'}</b><button class="btn sm" data-a="castSlot" data-l="free" data-id="${sp.id}">Cast</button></div>` : ''}
        </div>`);
      }
    }
    if (/^rl[A-Z]/.test(m.type || '') && window.Library) return window.Library.modal(m);
    return window.CampaignUI ? window.CampaignUI.modal(m) : '';
  }

  function viewLevelUp(m, c, s) {
    if (m.step === 'class') {
      const cur = s.classes;
      const next = s.total + 1;
      const others = E.offer(E.DB.classes, c).filter((k) => !cur.find((x) => x.id === k.id));
      const preview = (d, lvl) => (d.features || []).filter((f) => f.level === lvl).map((f) => f.name).join(', ') || '—';
      return shell(s.total ? `Level ${next}` : 'Level 1', `
        ${s.pending.length ? `<button class="pending-banner" style="width:100%;text-align:left;margin:0 0 12px" data-a="choices"><span class="grow"><b>${s.pending.length} open choice${s.pending.length > 1 ? 's' : ''} from earlier levels</b><div class="small mute">Tap to finish them first (optional)</div></span></button>` : ''}
        ${s.total >= 20 ? '<div class="empty">Level 20 — the summit. Nothing further to gain.</div>' : `
        <div class="section-title" style="margin-top:0">Continue your class</div>
        <div class="stack-s">${cur.map((k) => `<div class="card pick row" data-a="luClass" data-id="${k.id}"><div class="grow"><b class="serif" style="font-size:17px">${esc(k.def.name)} ${k.level} → ${k.level + 1}</b><div class="small mute">${esc(preview(k.def, k.level + 1))}</div></div>${I.back.replace('M15 18l-6-6 6-6', 'M9 18l6-6-6-6')}</div>`).join('')}</div>
        <details style="margin-top:16px"><summary class="section-title" style="margin:0">Multiclass into…</summary>
          <p class="small mute">Multiclassing needs 13+ in the primary ability of every class you have (and the new one). You gain fewer proficiencies than a 1st-level character.</p>
          <div class="stack-s">${others.map((k) => { const ok = E.multiclassOk(c, s, k.id); return `<div class="card pick row" data-a="luClass" data-id="${k.id}"><div class="grow"><b>${esc(k.name)} 1</b> ${ok.ok ? '<span class="pill moss">Eligible</span>' : `<span class="pill blood">Needs 13 ${(ok.bad || []).map((id) => (E.DB.idx.classes[id].primary || []).map((a) => ABS[a]).join('/')).join(', ')}</span>`}<div class="small mute">${esc(preview(k, 1))}</div></div></div>`; }).join('')}</div>
        </details>`}`, null, { full: true, sub: 'Choose which class gains a level' });
    }
    if (m.step === 'hp') {
      const d = E.DB.idx.classes[m.cls]; const avg = d.hitDie / 2 + 1; const con = s.mods.con;
      return shell(`${esc(d.name)} · Hit points`, `
        <p class="mute">Gain 1d${d.hitDie} ${sign(con)} (Con) hit points.</p>
        <div class="grid2">
          <div class="card pick center ${m.hp === avg && !m.rolled ? 'on' : ''}" data-a="luHp" data-v="${avg}"><div class="serif" style="font-size:30px;font-weight:700">${avg + con}</div><div class="small mute">Take average (${avg})</div></div>
          <div class="card pick center ${m.rolled ? 'on' : ''}" data-a="luRoll" data-d="${d.hitDie}"><div class="serif" style="font-size:30px;font-weight:700">${m.rolled ? m.hp + con : '🎲'}</div><div class="small mute">${m.rolled ? 'Rolled ' + m.hp : 'Roll d' + d.hitDie}</div></div>
        </div>
        ${window.Library ? `<div style="margin-top:14px">${window.Library.levelUpPreview(c, s, m.cls, m.hp)}</div>` : ''}`, `<button class="btn primary block" data-a="luConfirm" ${m.hp ? '' : 'disabled'}>Confirm level ${s.total + 1}</button>`, { full: true });
    }
    // step: done — show new features & choices
    const k = s.classes.find((x) => x.id === m.cls);
    const gained = s.features.filter((f) => f.cls === m.cls && f.level === k.level && !f.sub);
    return shell(`Welcome to level ${s.total}`, `
      <div class="card stack-s" style="border-color:var(--ember)"><div class="serif" style="font-size:20px">${esc(k.def.name)} ${k.level}</div>
      <div class="small mute">Max HP is now ${s.hpMax}. Proficiency bonus ${sign(s.pb)}.</div></div>
      <div class="section-title">New features</div>
      <div class="stack-s">${gained.map((f) => `<div class="lvl-feature"><b>${esc(f.name)}</b><div class="feat-desc">${esc(f.desc)}</div></div>`).join('') || '<div class="small mute">No new features — but your numbers may have grown.</div>'}</div>
      ${s.pending.length ? `<div class="section-title">Make your choices</div><div class="stack">${renderChoices(s.pending, s)}</div>` : ''}
      ${s.casting.length ? `<div class="section-title">Spells</div>${spellButtons(s)}` : ''}`,
      `<button class="btn primary block" data-a="close">${s.pending.length ? `Finish later (${s.pending.length} open)` : 'Done'}</button>`, { full: true });
  }

  function viewSpellPick(m, c, s) {
    const tab = m.tab || 'cantrips';
    const q = (m.q || '').toLowerCase();
    let options, sel, limit, title, toggleKey;
    if (m.mode === 'choice') {
      const rec = s.choices.find((x) => x.key === m.key);
      const d = rec.def;
      options = E.DB.spells.filter((x) => x.level === d.level && (!d.list || (x.classes || []).includes(d.list)));
      sel = Array.isArray(rec.value) ? rec.value : rec.value ? [rec.value] : [];
      limit = rec.n; title = esc(d.label || rec.source);
    } else {
      const k = s.casting.find((x) => x.cls === m.cls);
      options = E.spellOptions(k, tab === 'cantrips' ? 0 : 1);
      if (m.lvl && tab !== 'cantrips') options = options.filter((x) => x.level === m.lvl);
      sel = tab === 'cantrips' ? k.cantrips : k.prepared;
      limit = tab === 'cantrips' ? k.cantripsMax : k.preparedMax;
      title = `${esc(k.name)} spells`;
      m._k = k;
    }
    const always = new Set(s.spells.filter((x) => x.always).map((x) => x.id));
    options = options.filter((x) => !q || x.name.toLowerCase().includes(q));
    const k = m._k;
    return shell(title, `
      ${m.mode !== 'choice' ? `<div class="seg"><button class="${tab === 'cantrips' ? 'on' : ''}" data-a="spTab" data-t="cantrips">Cantrips ${k.cantrips.length}/${k.cantripsMax}</button><button class="${tab === 'prepared' ? 'on' : ''}" data-a="spTab" data-t="prepared">${k.spellbook ? 'Prepared' : 'Prepared'} ${k.prepared.length}/${k.preparedMax}</button></div>
        ${tab === 'prepared' && k.maxSpellLevel > 1 ? `<div class="chips" style="margin-top:8px"><button class="chip ${!m.lvl ? 'on' : ''}" data-a="spLvl" data-l="0">All</button>${Array.from({ length: k.maxSpellLevel }, (_, i) => `<button class="chip ${m.lvl === i + 1 ? 'on' : ''}" data-a="spLvl" data-l="${i + 1}">${ORD(i + 1)}</button>`).join('')}</div>` : ''}
        ${k.spellbook && tab === 'prepared' ? '<p class="small mute">Wizards prepare from their spellbook — record extra spellbook spells in Notes.</p>' : ''}` : `<p class="small mute">Choose ${limit}.</p>`}
      <div class="search" style="margin-top:10px">${I.search}<input value="${esc(m.q || '')}" placeholder="Search spells" data-live="spQ"></div>
      <div class="list" style="margin-top:10px">${options.map((x) => { const on = sel.includes(x.id); const al = always.has(x.id) && !on; return `
        <div class="spell-row"><div class="lvl ${x.level === 0 ? 'c' : ''}">${x.level === 0 ? 'C' : x.level}</div>
        <div class="grow tap" data-a="spellInfo" data-id="${x.id}" data-preview="1"><b>${esc(x.name)}</b>${al ? ' <span class="pill gold">Always prepared</span>' : ''}<div class="spell-meta">${esc(x.school || '')} · ${esc(TIME[x.time] || x.time || '')}${x.conc ? ' · Conc.' : ''}${x.ritual ? ' · Ritual' : ''}</div></div>
        <button class="chip ${on ? 'on' : ''}" data-a="${m.mode === 'choice' ? 'pick' : 'spToggle'}" data-key="${esc(m.key || '')}" data-n="${limit}" data-id="${x.id}">${on ? 'Added' : 'Add'}</button></div>`; }).join('') || '<div class="empty">No spells available at this level in your library.</div>'}</div>`,
      `<button class="btn primary block" data-a="close">Done · ${sel.length}/${limit}</button>`, { full: true });
  }

  const plain = (t) => String(t || '').replace(/\*+/g, '').replace(/\n\s*[-•]\s*/g, ' · ').replace(/\s*\n+\s*/g, ' ').replace(/\|/g, ' ').trim();
  // Rules text: paragraphs, **bold**, *italic*, "- " lists and | tables | (SRD text uses all of these)
  function rich(t) {
    const inl = (v) => esc(v).replace(/\*\*\*(.+?)\*\*\*/g, '<b><i>$1</i></b>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*([^*\s][^*]*?)\*/g, '<i>$1</i>');
    const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    const out = []; let para = [], list = [], table = [];
    const flush = () => {
      if (para.length) { out.push(`<p>${para.map(inl).join('<br>')}</p>`); para = []; }
      if (list.length) { out.push(`<ul>${list.map((l) => `<li>${inl(l)}</li>`).join('')}</ul>`); list = []; }
      if (table.length) {
        const rows = table.map(cells); const sep = rows.length > 1 && rows[1].every((c) => /^:?-+:?$/.test(c));
        const head = sep ? `<thead><tr>${rows[0].map((c) => `<th>${inl(c)}</th>`).join('')}</tr></thead>` : '';
        const body = (sep ? rows.slice(2) : rows).map((r) => `<tr>${r.map((c) => `<td>${inl(c)}</td>`).join('')}</tr>`).join('');
        out.push(`<div class="rules-table"><table>${head}<tbody>${body}</tbody></table></div>`); table = [];
      }
    };
    for (const line of String(t || '').split('\n')) {
      const l = line.trim();
      if (!l) { flush(); continue; }
      if (l.startsWith('|')) { if (para.length || list.length) { const tb = table; table = []; flush(); table = tb; } table.push(l); continue; }
      if (/^[-•]\s/.test(l)) { if (para.length || table.length) { const ls = list; list = []; flush(); list = ls; } list.push(l.replace(/^[-•]\s+/, '')); continue; }
      if (table.length || list.length) flush();
      para.push(l);
    }
    flush();
    return out.join('');
  }

  function spellDetailBody(x, s) {
    return `<div class="row wrap">${x.conc ? '<span class="pill sky">Concentration</span>' : ''}${x.ritual ? '<span class="pill">Ritual</span>' : ''}${x.always ? `<span class="pill gold">Always prepared · ${esc(x.source || '')}</span>` : ''}</div>
      <div class="card kv" style="margin-top:10px"><span class="k">Casting time</span><span>${esc(TIME[x.time] || x.time || '—')}</span><span class="k">Range</span><span>${esc(x.range || '—')}</span><span class="k">Components</span><span>${esc(x.comp || '—')}</span><span class="k">Duration</span><span>${x.conc ? 'Concentration, ' : ''}${esc(x.dur || '—')}</span>
      ${x.atk && x.attack != null ? `<span class="k">Attack</span><span>${sign(x.attack)} (${x.atk})</span>` : ''}${x.save && x.dc ? `<span class="k">Save</span><span>${ABN[x.save]} DC ${x.dc}</span>` : ''}
      ${x.dmgNow || x.dmg ? `<span class="k">Damage</span><span>${esc(x.dmgNow || x.dmg)} ${esc(x.dmgType || '')}${x.beams > 1 ? ` × ${x.beams} beams` : ''}</span>` : ''}${x.healNow ? `<span class="k">Healing</span><span>${esc(x.healNow)}</span>` : ''}
      ${(x.classes || []).length ? `<span class="k">Classes</span><span>${x.classes.map(E.titleCase).join(', ')}</span>` : ''}</div>
      <div class="rules" style="margin-top:12px">${rich(x.text || x.desc)}</div>${x.higher ? `<p class="small"><b>At higher levels.</b> <span class="mute">${esc(x.higher)}</span></p>` : ''}`;
  }

  function viewToast(t) {
    return `<div class="toast"><div class="row"><div class="total ${t.crit ? 'crit' : ''} ${t.fail ? 'fail' : ''}">${t.total}</div>
      <div class="grow"><div class="what">${esc(t.what)}${t.crit ? ' — Critical!' : t.fail ? ' — Natural 1' : ''}</div><div class="how">${esc(t.how)}</div></div>
      <button class="iconbtn" style="width:34px;height:34px" data-a="toastClose">${I.x}</button></div>
      ${t.d20 ? `<div class="row" style="margin-top:8px"><button class="btn sm grow" data-a="reroll" data-m="adv">Advantage</button><button class="btn sm grow" data-a="reroll" data-m="dis">Disadvantage</button><button class="btn sm grow" data-a="reroll" data-m="">Again</button></div>` : ''}
      ${t.dmg ? `<div class="row" style="margin-top:8px"><button class="btn sm grow" data-a="rerollDmg" data-crit="1">Roll as crit</button><button class="btn sm grow" data-a="rerollDmg" data-crit="">Again</button></div>` : ''}</div>`;
  }

  // ------------------------------------------------------------------
  // Dice
  // ------------------------------------------------------------------
  let toastTimer = null;
  function showToast(t, ms) { S.toast = t; render(); clearTimeout(toastTimer); toastTimer = setTimeout(() => { S.toast = null; render(); }, ms || 9000); }
  function rollD20(label, bonus, mode, crit = 20) {
    if (window.FX) { window.FX.play('dice'); window.FX.haptic('dice'); }
    const a = 1 + Math.floor(Math.random() * 20), b = 1 + Math.floor(Math.random() * 20);
    const nat = mode === 'adv' ? Math.max(a, b) : mode === 'dis' ? Math.min(a, b) : a;
    const c = ch();
    const exh = c && c.exhaustion && E.rulesProfile(c).exhaustion !== '2014' ? -2 * c.exhaustion : 0;
    const total = nat + bonus + exh;
    const how = `${mode ? (mode === 'adv' ? 'Adv' : 'Dis') + ` [${a}, ${b}] → ` : 'd20 '}${nat} ${sign(bonus)}${exh ? ` ${exh} exhaustion` : ''}`;
    showToast({ what: label, total, how, d20: { label, bonus, crit }, crit: nat >= crit, fail: nat === 1 });
  }
  function rollDamage(label, dice, m, type, crit) {
    if (window.FX) { window.FX.play('dice'); window.FX.haptic('dice'); }
    let expr = String(dice);
    if (crit) expr = expr.replace(/(\d*)d(\d+)/g, (_, n, f) => (Number(n || 1) * 2) + 'd' + f);
    const r = E.roll(expr + (Number(m) ? sign(Number(m)) : ''));
    const how = r.parts.map((p) => (p.dice ? `${p.dice} [${p.rolls.join(', ')}]` : sign(p.flat))).join(' ');
    showToast({ what: `${label}${type ? ' · ' + type : ''}`, total: Math.max(0, r.total), how, dmg: { label, dice, m, type }, crit: !!crit });
  }

  // ------------------------------------------------------------------
  // Actions
  // ------------------------------------------------------------------
  const A = {
    go: (d) => { S.view = d.view; S.modal = null; window.scrollTo(0, 0); render(); },
    tab: (d) => { S.tab = d.t; window.scrollTo(0, 0); render(); },
    close: () => closeModal(), scrim: (d, el, e) => { if (e.target === el) closeModal(); },
    toastClose: () => { S.toast = null; render(); },
    newChar: () => { if (S.chars.length >= charLimit()) return flash(`You can have up to ${charLimit()} characters.`); const c = E.newCharacter(); c.id = uuid(); c.bgMode = 'split'; c.std = {}; c.ruleset = '2024'; c.libraryMigrated = 1; S.chars.push(c); S.cur = c.id; S.view = 'builder'; S.step = 0; commit(); },
    openChar: (d) => { S.cur = d.id; const c = ch(); S.view = c.levels.length && c.species && c.background ? 'sheet' : 'builder'; S.tab = 'main'; S.step = 0; window.scrollTo(0, 0); render(); },
    step: (d) => { S.step = Number(d.i); window.scrollTo(0, 0); render(); },
    builderExit: () => { const c = ch(); S.view = c.levels.length ? 'sheet' : 'home'; render(); },
    finishBuild: () => { const c = ch(); if (!c.levels.length) return flash('Choose a class first.'); if (!c.name) c.name = 'Unnamed hero'; if (!c.ruleset) c.ruleset = '2024'; if (window.Library && !c.historyState) window.Library.recordCreate(c); S.view = 'sheet'; S.tab = 'main'; window.scrollTo(0, 0); commit(); },
    editBuild: () => { S.modal = null; S.view = 'builder'; S.step = 0; render(); },
    setClass: (d) => { const c = ch(); const n = Math.max(1, c.levels.length); if (c.levels[0] === d.id) return; c.levels = Array(n).fill(d.id); c.hpRolls = []; c.subclasses = {}; c.spells = {}; c.masteries = []; commit(); },
    startLevel: (d) => { const c = ch(); if (!c.levels.length) return; const n = Math.min(20, Math.max(1, c.levels.length + Number(d.d))); const id = c.levels[0]; c.levels = Array(n).fill(id); c.hp.current = null; commit(); },
    setBg: (d) => { const c = ch(); c.background = d.id; c.bgTwo = null; c.bgOne = null; applyBg(c); if (!E.rulesProfile(c).backgroundAsi) c.bgAsi = {}; commit(); },
    bgMode: (d) => { const c = ch(); c.bgMode = d.m; applyBg(c); commit(); },
    bgPick: (d) => { const c = ch(); if (d.k === 'two') { c.bgTwo = d.ab; if (c.bgOne === d.ab) c.bgOne = null; } else if (c.bgTwo !== d.ab) c.bgOne = d.ab; applyBg(c); commit(); },
    setSpecies: (d) => { ch().species = d.id; commit(); },
    abMethod: (d) => { const c = ch(); c.abilityMethod = d.m; if (d.m === 'pointbuy') AB.forEach((a) => { c.base[a] = Math.min(15, Math.max(8, c.base[a])); }); if (d.m === 'standard') AB.forEach((a) => { c.base[a] = (c.std || {})[a] || 8; }); commit(); },
    pb: (d) => { const c = ch(); const v = c.base[d.ab] + Number(d.d); if (v < 8 || v > 15) return; const spent = AB.reduce((t, a) => t + PB_COST[a === d.ab ? v : c.base[a]], 0); if (spent > 27) return flash('Not enough points.'); c.base[d.ab] = v; commit(); },
    rollStats: () => { const c = ch(); const res = AB.map((a) => { const r = [1, 2, 3, 4].map(() => 1 + Math.floor(Math.random() * 6)).sort((x, y) => x - y); c.base[a] = r[1] + r[2] + r[3]; return `${ABS[a]} ${c.base[a]}`; }); save(); showToast({ what: 'Ability scores rolled', total: AB.reduce((t, a) => t + c.base[a], 0), how: res.join(' · ') + ' (total)' }); },
    pick: (d) => {
      const c = ch(); const n = Number(d.n) || 1; const key = d.key;
      if (d.single) { c.choices[key] = c.choices[key] === d.id ? null : d.id; return commit(); }
      let v = Array.isArray(c.choices[key]) ? c.choices[key].slice() : c.choices[key] ? [c.choices[key]] : [];
      const i = v.indexOf(d.id);
      if (i >= 0) v.splice(i, 1); else if (n === 1) v = [d.id]; else if (v.length >= n) return flash(`You can choose ${n}. Remove one first.`); else v.push(d.id);
      c.choices[key] = v; commit();
    },
    asi: (d) => {
      const c = ch(); const cur = Object.assign({}, c.choices[d.key] || {}); const tot = Object.values(cur).reduce((a, b) => a + b, 0);
      const delta = Number(d.d); const nv = (cur[d.ab] || 0) + delta;
      if (nv < 0 || nv > 2) return; if (delta > 0 && tot >= 2) return flash('2 points max.');
      if (delta > 0 && sheet.scores[d.ab] >= 20) return flash('Already at 20.');
      cur[d.ab] = nv; if (!nv) delete cur[d.ab]; c.choices[d.key] = cur; commit();
    },
    asiOrFeat: (d) => { const c = ch(); if (d.m === 'feat') { S.asiFeat = d.key; if (c.choices[d.key] && c.choices[d.key].abilities) c.choices[d.key] = null; } else { S.asiFeat = null; if (c.choices[d.key] && c.choices[d.key].feat) c.choices[d.key] = null; } commit(); },
    asiFeatPick: (d) => { const c = ch(); const cur = c.choices[d.key] || {}; c.choices[d.key] = cur.feat === d.id ? null : { feat: d.id }; S.asiFeat = d.key; commit(); },
    asi2: (d) => {
      const c = ch(); const cur = Object.assign({}, (c.choices[d.key] || {}).abilities || {}); const tot = Object.values(cur).reduce((a, b) => a + b, 0);
      const delta = Number(d.d); const nv = (cur[d.ab] || 0) + delta;
      if (nv < 0 || nv > 2) return; if (delta > 0 && tot >= 2) return flash('2 points max.');
      if (delta > 0 && sheet.scores[d.ab] >= 20) return flash('Already at 20.');
      cur[d.ab] = nv; if (!nv) delete cur[d.ab]; c.choices[d.key] = Object.keys(cur).length ? { abilities: cur } : null; commit();
    },
    setSub: (d) => { const c = ch(); c.subclasses[d.cls] = c.subclasses[d.cls] === d.id ? undefined : d.id; commit(); },
    choices: (d) => openModal({ type: 'choices', all: !!d.all }),
    spellPick: (d) => openModal({ type: 'spellpick', mode: 'class', cls: d.cls, tab: 'cantrips' }),
    spellChoice: (d) => openModal({ type: 'spellpick', mode: 'choice', key: d.key }),
    spTab: (d) => { S.modal.tab = d.t; S.modal.lvl = 0; render(); },
    spLvl: (d) => { S.modal.lvl = Number(d.l); render(); },
    spToggle: (d) => {
      const c = ch(); const m = S.modal; const tab = m.tab || 'cantrips';
      const rec = (c.spells[m.cls] = c.spells[m.cls] || { cantrips: [], prepared: [] });
      const arr = tab === 'cantrips' ? (rec.cantrips = rec.cantrips || []) : (rec.prepared = rec.prepared || []);
      const i = arr.indexOf(d.id);
      if (i >= 0) arr.splice(i, 1); else if (arr.length >= Number(d.n)) return flash('Limit reached — remove one first.'); else arr.push(d.id);
      commit();
    },
    masteryPick: () => openModal({ type: 'masterypick' }),
    mastery: (d) => { const c = ch(); c.masteries = c.masteries || []; const i = c.masteries.indexOf(d.id); if (i >= 0) c.masteries.splice(i, 1); else if (c.masteries.length >= sheet.masteryMax) return flash('Limit reached.'); else c.masteries.push(d.id); commit(); },
    masteryInfo: (d, el, e) => { e.stopPropagation(); openModal({ type: 'detail', title: E.titleCase(d.m) + ' (mastery)', body: `<p>${esc(E.DB.masteryDesc[d.m] || '')}</p>` }); },
    hp: () => openModal({ type: 'hp' }),
    hpApply: (d) => {
      const c = ch(); const amt = Math.max(0, Number(($('#hpAmt') || {}).value || 0)); let cur = sheet.hpCurrent;
      if (d.k === 'full') { c.hp.current = null; c.deathSaves = { s: 0, f: 0 }; }
      else if (!amt) return flash('Enter an amount.');
      else if (d.k === 'dmg') { let left = amt; const t = c.hp.temp || 0; const used = Math.min(t, left); c.hp.temp = t - used; left -= used; c.hp.current = Math.max(0, cur - left); }
      else if (d.k === 'heal') { c.hp.current = Math.min(sheet.hpMax, cur + amt); if (c.hp.current > 0) c.deathSaves = { s: 0, f: 0 }; }
      else if (d.k === 'temp') c.hp.temp = Math.max(c.hp.temp || 0, amt);
      S.modal = null; commit();
    },
    death: (d) => { const c = ch(); const i = Number(d.i) + 1; c.deathSaves[d.k] = c.deathSaves[d.k] >= i ? i - 1 : i; commit(); },
    inspire: () => openModal({ type: 'inspiration' }),
    cond: (d) => { const c = ch(); const i = c.conditions.indexOf(d.k); if (i >= 0) c.conditions.splice(i, 1); else c.conditions.push(d.k); commit(); },
    exh: (d) => { const c = ch(); c.exhaustion = Math.min(6, Math.max(0, (c.exhaustion || 0) + Number(d.d))); commit(); },
    acInfo: () => openModal({ type: 'detail', title: 'Armor Class ' + sheet.ac, body: `<div class="list">${sheet.acOptions.map((o) => `<div class="li"><span class="grow">${esc(o.label)}</span><b>${o.ac}</b></div>`).join('')}</div><p class="small mute">The best option is used${sheet.ac !== sheet.acOptions.reduce((m, o) => Math.max(m, o.ac), 0) ? ', plus item/manual bonuses' : ''}. Equip armor or a shield in Gear.</p>${sheet.armorWarning ? `<p style="color:#ff8b8b">${esc(sheet.armorWarning)}</p>` : ''}` }),
    roll20: (d) => rollD20(d.label, Number(d.b), '', Number(d.crit) || 20),
    reroll: (d) => { const t = S.toast.d20; rollD20(t.label, t.bonus, d.m, t.crit); },
    rollDmg: (d) => rollDamage(d.label, d.x, d.m, d.t, false),
    rerollDmg: (d) => { const t = S.toast.dmg; rollDamage(t.label, t.dice, t.m, t.type, !!d.crit); },
    resPip: (d) => { const c = ch(); const i = Number(d.i); const used = c.used[d.id] || 0; c.used[d.id] = i < used ? i : i + 1; commit(); },
    res: (d) => { const c = ch(); const r = sheet.resources.find((x) => x.id === d.id); c.used[d.id] = Math.min(r.max, Math.max(0, (c.used[d.id] || 0) + Number(d.d))); commit(); },
    slotPip: (d) => { const c = ch(); const i = Number(d.i); if (d.l === 'pact') { const u = c.pactUsed || 0; c.pactUsed = i < u ? i : i + 1; } else { const u = c.slotsUsed[d.l] || 0; c.slotsUsed[d.l] = i < u ? i : i + 1; } commit(); },
    spellFilter: (d) => { S.spellFilter = d.f; render(); },
    spellInfo: (d) => {
      const s = sheet; let x = d.preview ? null : s.spells.find((y) => y.id === d.id && y.cls === d.cls) || s.spells.find((y) => y.id === d.id);
      if (!x) x = Object.assign({}, E.DB.idx.spells[d.id] || { name: d.id, desc: '' });
      const foot = d.preview ? '' : [
        x.level > 0 ? `<button class="btn primary grow" data-a="cast" data-id="${x.id}" data-cls="${x.cls}">Cast</button>` : '',
        x.atk && x.attack != null ? `<button class="btn grow" data-a="roll20" data-label="${esc(x.name)} attack" data-b="${x.attack}">Attack ${sign(x.attack)}</button>` : '',
        x.dmgNow || x.healNow ? `<button class="btn grow" data-a="rollDmg" data-label="${esc(x.name)}" data-x="${esc(x.dmgNow || x.healNow)}" data-m="0" data-t="${esc(x.dmgType || 'healing')}">Roll ${esc(x.dmgNow || x.healNow)}</button>` : '',
        x.custom && S.view !== 'peek' ? `<button class="btn" data-a="custEdit" data-id="${esc(x.custom)}">Edit</button>` : ''].join('');
      if (S.modal && S.modal.type === 'spellpick') { S.prevModal = S.modal; }
      openModal({ type: 'detail', title: x.name, sub: `${x.level === 0 ? 'Cantrip' : ORD(x.level) + '-level'} ${esc(x.school || '')}`, body: spellDetailBody(x, s), foot: foot || (S.prevModal ? '<button class="btn block" data-a="backModal">Back</button>' : '') });
    },
    backModal: () => { S.modal = S.prevModal; S.prevModal = null; render(); },
    cast: (d) => openModal({ type: 'cast', id: d.id, cls: d.cls }),
    castSlot: (d) => {
      const c = ch(); const sp = E.DB.idx.spells[d.id] || sheet.spells.find((x) => x.id === d.id) || { name: d.id };
      if (d.l === 'pact') c.pactUsed = (c.pactUsed || 0) + 1; else if (d.l !== 'free') c.slotsUsed[d.l] = (c.slotsUsed[d.l] || 0) + 1;
      S.modal = null; save(); flash(`Cast ${sp.name}${d.l === 'free' ? '' : d.l === 'pact' ? ' with a Pact slot' : ` at ${ORD(Number(d.l))} level`}.${sp.conc ? ' Concentrating.' : ''}`);
    },
    featInfo: (d) => { const f = (d.cid && sheet.features.find((x) => x.custom === d.cid)) || sheet.features.find((x) => x.name === d.name); if (!f) return; const r = f.res && sheet.resources.find((x) => x.id === f.res);
      const foot = [f.custom && S.view !== 'peek' ? `<button class="btn" data-a="custEdit" data-id="${esc(f.custom)}">Edit</button>` : '',
        f.roll && /^\d*d\d+([+-]\d+)?$/i.test(f.roll) ? `<button class="btn grow" data-a="rollDmg" data-label="${esc(f.name)}" data-x="${esc(f.roll)}" data-m="0" data-t="">Roll ${esc(f.roll)}</button>` : '',
        r ? `<button class="btn primary grow" data-a="useRes" data-id="${r.id}">Use ${esc(f.name)}</button>` : ''].join('');
      openModal({ type: 'detail', title: f.name, sub: esc(f.source || ''), body: `${f.custom ? `<div class="rules">${rich(f.desc)}</div>` : `<p>${esc(f.desc)}</p>`}${r ? `<div class="card row"><div class="grow"><b>${esc(r.name)}</b><div class="small mute">${r.max - r.used}/${r.max} left</div></div>${resourceCtl(r)}</div>` : ''}`, foot }); },
    useRes: (d) => { const c = ch(); const r = sheet.resources.find((x) => x.id === d.id); if (r.used >= r.max) return flash('No uses left.'); c.used[d.id] = (c.used[d.id] || 0) + 1; S.modal = null; save(); flash(`${r.name}: ${r.max - r.used - 1} left.`); },
    custNew: (d) => openModal({ type: 'custom', target: d.target, campaignId: d.campaign, campaignName: d.cname, d: newDraft(d.t, d.act, d.source) }),
    custKind: (d) => { const m = S.modal; const nd = newDraft(d.v); const keep = { name: m.d.name || '' };
      if (m.d.source && !['class', 'subclass', 'species'].includes(d.v) && !['Classes', 'Subclasses', 'Species'].includes(m.d.source)) keep.source = m.d.source;
      m.d = Object.assign(nd, keep); render(); },
    custEdit: (d) => { const x = (ch().custom || []).find((y) => y.id === d.id); if (!x) return; const dd = JSON.parse(JSON.stringify(x)); if (dd.type === 'spell') { dd.roll = dd.atk ? 'attack' : dd.save ? 'save' : ''; if (!dd.atk) dd.atk = 'ranged'; if (!dd.save) dd.save = 'dex'; dd.healMod = dd.healMod !== false; }
      S.prevModal = null; openModal({ type: 'custom', edit: true, d: dd }); },
    custSet: (d) => { S.modal.d[d.f] = d.v; render(); },
    custFeatAdd: () => { const f = S.modal.d.features = S.modal.d.features || []; const last = f[f.length - 1]; f.push({ level: last ? Number(last.level) || 1 : 1, name: '', recharge: 'long' }); render(); setTimeout(() => { const el = document.querySelectorAll('[data-cb$=".name"]'); if (el.length) el[el.length - 1].focus(); }, 30); },
    custFeatDel: (d) => { S.modal.d.features.splice(Number(d.i), 1); render(); },
    libPick: () => window.Library.openPicker(),
    libDel: (d) => askConfirm('Disable this entry?', 'It disappears from pickers. Players who already added it keep it, and you can enable it again from the library.', 'Disable', async () => {
      try { await Cl().rpc('content_set_enabled', { p_items: [d.id], p_enabled: false }); S.modal = null; await window.Library.refresh(); flash('Disabled.'); render(); } catch (e) { flash(e.message); } }),
    rlHandRules: (d) => { S.modal.rules = d.v; render(); },
    custRoll: (d) => { S.modal.d.roll = d.v; render(); },
    custSave: (btn) => {
      const m = S.modal; const d = Object.assign({}, m.d); d.name = String(d.name || '').trim().slice(0, 60);
      if (!d.name) return flash('Give it a name first.');
      const diceOk = (v) => !v || /^\s*\d*d\d+(\s*[+\-]\s*\d+)?\s*$|^\s*\d+\s*$/i.test(v);
      d.minLevel = Math.max(0, Math.min(20, Number(d.minLevel) || 0)) || undefined;
      if (['class', 'subclass', 'species'].includes(d.type)) {
        d.features = (d.features || []).filter((f) => f && String(f.name || '').trim());
        for (const f of d.features) { f.level = Math.max(1, Math.min(20, Number(f.level) || 1)); if (f.dice && !/^\s*\d*d\d+(\s*[+\-]\s*\d+)?\s*$/i.test(f.dice)) return flash(`Dice for "${f.name}" look like 1d8 or 2d6+3.`); }
        if (d.type === 'subclass' && !d.parent) return flash('Pick which class this subclass is for.');
        if (d.type === 'class' && AB.filter((a) => d['sv_' + a]).length !== 2) return flash('Tick exactly two saving throws.');
        delete d.minLevel;
        return window.Library.saveHandMade(m, d, !!btn.more);
      }
      if (d.type === 'weapon') {
        if (!/^\s*\d*d\d+\s*$|^\s*\d+\s*$/i.test(d.dmg || '')) return flash('Damage dice look like 1d8.');
        delete d.minLevel;
        if (m.target === 'library') return window.Library.saveHandMade(m, d, !!btn.more);
        ch().inventory.push(weaponItem(d)); S.modal = null; commit(); return flash(d.name + ' added and equipped. It\'s on your Actions tab.');
      }
      const c = ch();
      if (d.type === 'spell') {
        if (!diceOk(d.dmg)) return flash('Damage dice look like 2d6 or 1d8+2.'); if (!diceOk(d.heal)) return flash('Healing dice look like 2d8.');
        if (d.roll !== 'attack') delete d.atk; if (d.roll !== 'save') delete d.save; delete d.roll;
        d.level = Number(d.level) || 0; d.healMod = d.healMod !== false && d.healMod !== 'false';
      } else {
        if (!diceOk(d.dice)) return flash('Dice look like 1d8 or 2d6+3.');
        d.uses = Math.max(0, Math.min(99, Number(d.uses) || 0));
      }
      if (m.target === 'library') return window.Library.saveHandMade(m, d, !!btn.more);
      c.custom = Array.isArray(c.custom) ? c.custom : [];
      const i = c.custom.findIndex((x) => x.id === d.id);
      if (i >= 0) c.custom[i] = d; else c.custom.push(d);
      S.modal = null; commit(); flash(`${d.name} ${i >= 0 ? 'saved' : 'added'}.`);
    },
    custDel: (d) => askConfirm('Delete this entry?', 'It comes off this character\'s sheet.', 'Delete', () => { const c = ch(); c.custom = (c.custom || []).filter((x) => x.id !== d.id); delete c.used['cust:' + d.id]; S.modal = null; commit(); flash('Deleted.'); }),
    rest: () => openModal({ type: 'rest', kind: 'short' }),
    restKind: (d) => { S.modal.kind = d.k; render(); },
    spendHd: (d) => { const c = ch(); const r = 1 + Math.floor(Math.random() * Number(d.d)); const heal = Math.max(1, r + sheet.mods.con); c.hdUsed[d.d] = (c.hdUsed[d.d] || 0) + 1; c.hp.current = Math.min(sheet.hpMax, sheet.hpCurrent + heal); save(); showToast({ what: 'Hit Die healing', total: heal, how: `d${d.d} [${r}] ${sign(sheet.mods.con)}` }); },
    doRest: (d) => {
      const c = ch(); const s = sheet;
      for (const r of s.resources) if (d.k === 'long' || r.recharge === 'short') c.used[r.id] = 0;
      c.pactUsed = 0;
      if (d.k === 'long') {
        c.slotsUsed = {}; c.hp.current = null; c.hp.temp = 0; c.deathSaves = { s: 0, f: 0 }; c.hdUsed = {}; c.exhaustion = Math.max(0, (c.exhaustion || 0) - 1);
        if (c.species === 'human') {
          if (cloudOn()) Cl().flush().then(() => Cl().rpc('rest_inspiration', { p_id: c.id })).then((n) => { c.inspiration = n; render(); }).catch(() => {});
          else c.inspiration = Math.max(Number(c.inspiration || 0), 1);
        }
      }
      S.modal = null; save(); flash(d.k === 'long' ? 'Long rest complete — fully restored.' : 'Short rest complete.');
    },
    menu: () => openModal({ type: 'menu' }),
    levelUp: () => openModal({ type: 'levelup', step: 'class' }),
    luClass: (d) => { S.modal.cls = d.id; S.modal.step = 'hp'; S.modal.hp = null; S.modal.rolled = false; render(); },
    luHp: (d) => { S.modal.hp = Number(d.v); S.modal.rolled = false; render(); },
    luRoll: (d) => { S.modal.hp = 1 + Math.floor(Math.random() * Number(d.d)); S.modal.rolled = true; render(); },
    luConfirm: () => {
      const c = ch(); const m = S.modal; const before = sheet.hpMax; const cur = sheet.hpCurrent;
      if (window.Library) window.Library.recordChoices(c, 'before level up');
      c.levels.push(m.cls); c.hpRolls[c.levels.length - 1] = m.hp;
      const after = E.compute(c).hpMax; if (c.hp.current != null) c.hp.current = cur + (after - before);
      if (window.Library) window.Library.recordLevel(c, { cls: m.cls, hp: m.hp, hpGained: after - before });
      m.step = 'done'; S.modalKeepScroll = false; commit();
      if (window.FX) { const d = E.DB.idx.classes[m.cls]; window.FX.levelUp(c.levels.length, (c.name || 'Your hero') + ' · ' + (d ? d.name : '')); }
    },
    levelDown: () => { const c = ch(); if (c.levels.length <= 1) return flash('Can\'t go below level 1.'); askConfirm('Remove level ' + c.levels.length + '?', 'Your choices are kept in case you level up again.', 'Remove level', () => { const cls = c.levels.pop(); c.hpRolls.length = c.levels.length; if (window.Library) window.Library.addEvent(c, { kind: 'leveldown', cls, className: (E.DB.idx.classes[cls] || {}).name || cls, level: c.levels.length + 1 }); }); },
    addItem: () => openModal({ type: 'additem', cat: 'weapon' }),
    itemCat: (d) => { S.modal.cat = d.k; S.modal.q = ''; render(); },
    addRef: (d) => { const c = ch(); const it = E.DB.items[d.id]; c.inventory.push({ uid: uid(), ref: d.id, qty: 1, equipped: false }); save(); flash(`Added ${it.name}.`); },
    addCustom: () => {
      const m = S.modal; const d = m.d || {};
      const n = String(d.name || '').trim(); if (!n) return flash('Name it first.');
      const notes = d.notes || '';
      if (m.ck !== 'weapon') { ch().inventory.push({ uid: uid(), name: n, notes, qty: 1, kind: 'gear' }); S.modal = null; return commit(); }
      const dmg = String(d.dmg || '').trim().replace(/\s+/g, ''); if (!/^\d*d\d+$|^\d+$/i.test(dmg)) return flash('Damage dice look like 1d8.');
      const vers = String(d.vers || '').trim().replace(/\s+/g, ''); const range = String(d.range || '').trim();
      const props = ['finesse', 'light', 'heavy', 'reach', 'thrown', 'two-handed', 'loading'].filter((p) => d['p_' + p]);
      if (vers && !props.includes('versatile')) props.push('versatile');
      ch().inventory.push({ uid: uid(), name: n, notes, qty: 1, kind: 'weapon', custom: true, equipped: true, cat: `${m.cwCat || 'martial'}-${m.cwRange || 'melee'}`,
        dmg, type: d.type || 'slashing', props, range: range || undefined, versatile: /^\d*d\d+$/i.test(vers) ? vers : undefined });
      S.modal = null; commit(); flash(n + ' added and equipped. It\'s on your Actions tab.');
    },
    ciKind: (d) => { S.modal.ck = d.k; render(); },
    cwSet: (d) => { S.modal[d.f] = d.v; render(); },
    itemInfo: (d) => openModal({ type: 'item', uid: d.u }),
    equip: (d) => {
      const c = ch(); const it = c.inventory.find((x) => x.uid === d.u); const def = (it.ref && E.DB.items[it.ref]) || it;
      it.equipped = !it.equipped;
      if (it.equipped && (def.kind === 'armor' || def.kind === 'shield')) c.inventory.forEach((o) => { const od = (o.ref && E.DB.items[o.ref]) || o; if (o !== it && od.kind === def.kind) o.equipped = false; });
      commit();
    },
    delItem: (d) => { const c = ch(); c.inventory = c.inventory.filter((x) => x.uid !== d.u); S.modal = null; commit(); },
    export: () => { const c = ch(); download((c.name || 'character').replace(/\W+/g, '_') + '.json', JSON.stringify(c, null, 2)); },
    duplicate: () => { if (S.chars.length >= charLimit()) return flash(`You can have up to ${charLimit()} characters.`); const c = JSON.parse(JSON.stringify(ch())); Object.keys(c).forEach((k) => { if (k[0] === '_') delete c[k]; }); c.id = uuid(); c.name += ' (copy)'; c.inspiration = 0; S.chars.push(c); S.cur = c.id; S.modal = null; commit(); flash('Duplicated.'); },
    delCharHome: (d) => { const c = S.chars.find((x) => x.id === d.id); if (!c) return; S.cur = d.id;
      askConfirm(`Delete ${c.name || 'this character'}?`, 'This cannot be undone. Export it first if you want a backup.', 'Delete', () => {
        S.chars = S.chars.filter((x) => x.id !== d.id); S.cur = null; S.view = 'home';
        if (cloudOn()) Cl().deleteCharacter(d.id).catch((e) => flash(e.message));
      }); },
    deleteChar: () => askConfirm('Delete this character?', 'This cannot be undone. Export it first if you want a backup.', 'Delete', () => {
      const id = S.cur; S.chars = S.chars.filter((x) => x.id !== id); S.cur = null; S.view = 'home';
      if (cloudOn()) Cl().deleteCharacter(id).catch((e) => flash(e.message));
    }),
    pastePack: () => { try { addPack(JSON.parse($('#packPaste').value)); } catch (e) { flash('That isn\'t valid JSON: ' + e.message); } },
    togglePack: (d) => { const p = S.localPacks[d.i]; p.enabled = p.enabled === false; LS.set('hs.packs', S.localPacks); reloadContent(); render(); },
    removePack: (d) => askConfirm('Remove this pack?', 'It will be removed from this device.', 'Remove', () => { S.localPacks.splice(Number(d.i), 1); LS.set('hs.packs', S.localPacks); reloadContent(); }),
    confirmYes: () => { const fn = S.confirmFn; S.confirmFn = null; S.modal = null; if (fn) fn(); commit(); },
  };
  function askConfirm(title, msg, yes, fn) { S.confirmFn = fn; openModal({ type: 'detail', title, body: `<p class="mute">${esc(msg)}</p>`, foot: `<button class="btn grow" data-a="close">Cancel</button><button class="btn danger grow" data-a="confirmYes">${esc(yes)}</button>` }); }
  function applyBg(c) {
    const bg = E.DB.idx.backgrounds[c.background]; c.bgAsi = {};
    if (!bg) return;
    if (c.bgMode === 'spread') bg.abilities.forEach((a) => (c.bgAsi[a] = 1));
    else { if (c.bgTwo) c.bgAsi[c.bgTwo] = 2; if (c.bgOne) c.bgAsi[c.bgOne] = 1; }
  }
  function addPack(data) {
    if (!data || typeof data !== 'object') return flash('Pack must be a JSON object.');
    S.localPacks.push({ name: data.name || 'Content pack ' + (S.localPacks.length + 1), data, enabled: true });
    LS.set('hs.packs', S.localPacks); reloadContent(); render(); flash('Pack added: ' + packSummary(data));
  }
  function flash(msg) { showToast({ what: msg, total: '✓', how: '' }, 2600); }
  function download(name, text) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
  function setPath(obj, path, val) { const ks = path.split('.'); let o = obj; ks.slice(0, -1).forEach((k) => (o = o[k] = o[k] || {})); o[ks[ks.length - 1]] = val; }

  // ------------------------------------------------------------------
  // Events
  // ------------------------------------------------------------------
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-a]');
    if (!el || !el.dataset.a) return;
    const fn = A[el.dataset.a];
    if (S.view === 'peek' && !PEEK_OK.has(el.dataset.a) && !/^(cp|i[A-Z])/.test(el.dataset.a)) { e.preventDefault(); flash('Read-only — this is ' + (S.peek.owner || 'a player') + '\'s sheet.'); return; }
    if (fn) { if (el.dataset.a !== 'scrim') e.preventDefault(); fn(el.dataset, el, e); }
  });
  const PEEK_OK = new Set(['tab', 'roll20', 'reroll', 'rollDmg', 'rerollDmg', 'spellInfo', 'featInfo', 'acInfo', 'masteryInfo', 'close', 'scrim', 'toastClose', 'spellFilter', 'backModal', 'itemInfo', 'inspire', 'go', 'confirmYes']);
  document.addEventListener('input', (e) => {
    const t = e.target; const c = S.view === 'peek' ? null : ch();
    if (t.dataset.bind && c) { setPath(c, t.dataset.bind, t.dataset.num ? Number(t.value || 0) : t.value); save(); if (t.dataset.bind === 'name') { const n = $('.title-block .name'); if (n) n.textContent = t.value || 'Unnamed hero'; } }
    if (t.dataset.cb && S.modal && S.modal.d) {
      const v = t.dataset.bool ? t.checked : t.value; const path = t.dataset.cb.split('.'); let o = S.modal.d;
      for (let i = 0; i < path.length - 1; i++) { if (o[path[i]] == null) o[path[i]] = /^\d+$/.test(path[i + 1]) ? [] : {}; o = o[path[i]]; }
      o[path[path.length - 1]] = v;
      if (t.tagName === 'SELECT' && t.dataset.cb === 'level') render();
    }
    if (t.dataset.ibind && c) { const it = c.inventory.find((x) => x.uid === t.dataset.u); if (it) { it[t.dataset.ibind] = t.dataset.bool ? t.checked : t.dataset.num ? Number(t.value || 0) : t.value; save(); } }
    if (t.dataset.live && S.modal) { S.modal.q = t.value; const pos = t.selectionStart; render(); const n = $(`[data-live="${t.dataset.live}"]`); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }
  });
  document.addEventListener('change', (e) => {
    const t = e.target; const c = S.view === 'peek' ? null : ch();
    if (t.dataset.bindr && c) { c[t.dataset.bindr] = t.dataset.bool ? t.checked : t.dataset.num ? Number(t.value || 0) : t.value; commit(); }
    if (t.dataset.ibind && c && t.dataset.bool) render();
    if (t.dataset.std && c) { c.std = c.std || {}; const v = Number(t.value) || null; for (const a of AB) if (c.std[a] === v) delete c.std[a]; if (v) c.std[t.dataset.std] = v; else delete c.std[t.dataset.std]; AB.forEach((a) => (c.base[a] = c.std[a] || 8)); commit(); }
    if (t.dataset.base && c) { c.base[t.dataset.base] = Math.max(1, Math.min(30, Number(t.value) || 8)); commit(); }
    if (t.dataset.file === 'rlImport' && window.Library) { window.Library.onFile('rlImport', t.files); t.value = ''; return; }
    if (t.dataset.file) {
      const f = t.files[0]; if (!f) return;
      f.text().then((txt) => {
        try {
          const data = JSON.parse(txt);
          if (t.dataset.file === 'importPack') addPack(data);
          else {
            const list = Array.isArray(data) ? data : [data]; let n = 0;
            for (const c2 of list) {
              if (!c2.levels) throw new Error('That file isn\'t a character from this app');
              if (S.chars.length >= charLimit()) { flash(`Character limit (${charLimit()}) reached.`); break; }
              Object.keys(c2).forEach((k) => { if (k[0] === '_') delete c2[k]; });
              c2.id = uuid(); c2.inspiration = 0; S.chars.push(c2); n++;
              if (cloudOn()) Cl().queueSave(c2);
            }
            commit(); if (n) flash(`Imported ${n} character${n > 1 ? 's' : ''}.`);
          }
        } catch (err) { flash('Could not import: ' + err.message); }
      });
    }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.modal) closeModal(); });

  // ------------------------------------------------------------------
  // Boot
  // ------------------------------------------------------------------
  async function fetchPack(url) { try { const r = await fetch(url, { cache: 'no-store' }); if (r.ok) { const j = await r.json(); if (j && Object.keys(j).length) return j; } } catch (e) {} return null; }
  // Rising hearth embers behind every screen (the sign-in screen has its own)
  function addEmbers() {
    if (document.querySelector('.embers-global')) return;
    const el = document.createElement('div'); el.className = 'embers embers-global'; el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<i></i>'.repeat(6); document.body.prepend(el);
    const glow = document.createElement('div'); glow.className = 'hearth-glow'; glow.setAttribute('aria-hidden', 'true'); document.body.prepend(glow);
  }
  async function boot() {
    addEmbers();
    const cfg = window.HS_CONFIG || {};
    const urls = Array.isArray(cfg.contentUrls) ? cfg.contentUrls : String(cfg.contentUrls || '').split(',').map((x) => x.trim()).filter(Boolean);
    const packs = (await Promise.all(['data/content.json', ...urls].map(fetchPack))).filter(Boolean);
    S.sitePack = packs.length ? packs.reduce((acc, p) => mergePacks(acc, p), {}) : null;
    reloadContent();
    S.chars.forEach((c) => { if (c.inspiration === true) c.inspiration = 1; else if (!c.inspiration) c.inspiration = 0; });
    const CloudMod = Cl();
    if (CloudMod && await CloudMod.init()) {
      S.mode = 'cloud';
      if (CloudMod.user) { S.view = 'home'; if (window.Library) await window.Library.boot(); window.CampaignUI.onSignedIn(); }
      else if (localStorage.getItem('hs.guestMode')) { S.mode = 'guest'; S.guest = true; }
      else S.view = 'auth';
    }
    if (S.mode !== 'cloud' || !CloudMod || !CloudMod.user) { if (window.Library && window.Library.migrateAll()) LS.set('hs.chars', S.chars); }
    render();
    if ('serviceWorker' in navigator && location.protocol === 'https:' && !/claude|claudeusercontent/.test(location.host)) navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  window.Hearthsheet = { S, A, render, esc, flash, showToast, askConfirm, openModal, closeModal, ch, save, I, persist: () => save(), rich, plain, newDraft, addLibEntry, syncLibCopies, weaponItem, ORD, libToPack, setLibPack,
    shell, contentPacks, persistChar, commit, cloudOn };
  // boot() runs once every script has loaded (library.js registers itself after this file)
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else setTimeout(boot, 0);
})();
