/* =====================================================================
   FX — sound (Web Audio, no files), haptics, particles and the big
   full-screen moments: turn alerts, Inspiration, level-ups.
   ===================================================================== */
(function () {
  const LS = { get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
  const prefs = Object.assign({ sound: true, vibe: true, silent: true, dmAlerts: false }, LS.get('hs.initPrefs', {}));
  const reduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ------------------------------------------------------------------
  // Audio
  // ------------------------------------------------------------------
  let ac = null; let master = null;
  function audio() {
    try {
      if (prefs.silent && navigator.audioSession) navigator.audioSession.type = 'playback'; // iPhone: play through the silent switch
      if (!ac) {
        ac = new (window.AudioContext || window.webkitAudioContext)();
        master = ac.createDynamicsCompressor(); master.connect(ac.destination);
      }
      if (ac.state === 'suspended') ac.resume();
    } catch (e) {}
    return ac;
  }
  const unlock = () => { audio(); document.removeEventListener('pointerdown', unlock, true); };
  document.addEventListener('pointerdown', unlock, true);

  // ---- Drum kit (all synthesized) ----------------------------------
  // Every hit = a pitch-dropping drum head + a short skin "slap" of filtered noise.
  let noiseBuf = null;
  function noise() {
    if (noiseBuf) return noiseBuf;
    const len = ac.sampleRate; noiseBuf = ac.createBuffer(1, len, ac.sampleRate); const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return noiseBuf;
  }
  function hit(t, { f0 = 160, f1 = 60, decay = 0.4, gain = 0.7, type = 'sine', slap = 0.25, slapF = 1200, slapQ = 0.9, slapDecay = 0.05, sub = 0 } = {}) {
    const o = ac.createOscillator(); const g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + decay * 0.55);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + decay + 0.05);
    if (sub) {   // extra low body for the big war drum
      const o2 = ac.createOscillator(); const g2 = ac.createGain();
      o2.frequency.setValueAtTime(f1 * 1.3, t); o2.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * 0.8), t + decay);
      g2.gain.setValueAtTime(0.0001, t); g2.gain.exponentialRampToValueAtTime(sub, t + 0.01); g2.gain.exponentialRampToValueAtTime(0.0001, t + decay * 1.3);
      o2.connect(g2); g2.connect(master); o2.start(t); o2.stop(t + decay * 1.3 + 0.05);
    }
    if (slap) {
      const n = ac.createBufferSource(); n.buffer = noise(); const bp = ac.createBiquadFilter(); const gn = ac.createGain();
      bp.type = 'bandpass'; bp.frequency.value = slapF; bp.Q.value = slapQ;
      gn.gain.setValueAtTime(slap, t); gn.gain.exponentialRampToValueAtTime(0.0001, t + slapDecay);
      n.connect(bp); bp.connect(gn); gn.connect(master); n.start(t, Math.random() * 0.5); n.stop(t + slapDecay + 0.02);
    }
  }
  const DRUM = {
    boom: (t, v = 1) => hit(t, { f0: 120, f1: 44, decay: 0.95, gain: 0.95 * v, slap: 0.35 * v, slapF: 500, slapDecay: 0.07, sub: 0.55 * v }),   // war drum / taiko
    low: (t, v = 1) => hit(t, { f0: 150, f1: 70, decay: 0.55, gain: 0.8 * v, slap: 0.25 * v, slapF: 900 }),                               // floor tom
    tom: (t, v = 1) => hit(t, { f0: 230, f1: 120, decay: 0.32, gain: 0.65 * v, slap: 0.22 * v, slapF: 1500 }),                             // high tom
    frame: (t, v = 1) => hit(t, { f0: 190, f1: 130, decay: 0.14, gain: 0.32 * v, slap: 0.35 * v, slapF: 2200, slapQ: 0.7, slapDecay: 0.06 }), // frame drum / bodhrán
    rim: (t, v = 1) => hit(t, { f0: 820, f1: 640, decay: 0.07, gain: 0.22 * v, type: 'triangle', slap: 0.3 * v, slapF: 3200, slapQ: 1.4, slapDecay: 0.03 }), // stick on rim
    knock: (t, v = 1) => hit(t, { f0: 520, f1: 380, decay: 0.09, gain: 0.25 * v, type: 'triangle', slap: 0.12 * v, slapF: 2600, slapQ: 2, slapDecay: 0.025 }), // knuckle on the tavern table
  };
  // a roll that speeds up and swells: n hits between t0 and t1
  function roll(t0, t1, n, from = 0.25, to = 1, kind = 'frame') {
    for (let i = 0; i < n; i++) { const k = i / (n - 1); const t = t0 + (t1 - t0) * (1 - Math.pow(1 - k, 1.7)); DRUM[kind](t, from + (to - from) * k); }
  }

  const SOUNDS = {
    // "dum-dum"
    deck() { const t = ac.currentTime + 0.02; DRUM.tom(t, 0.8); DRUM.tom(t + 0.18, 0.95); },
    // "DUM . dum-dum DUM!"
    turn() { const t = ac.currentTime + 0.02; DRUM.boom(t, 0.9); DRUM.tom(t + 0.30, 0.8); DRUM.tom(t + 0.42, 0.85); DRUM.boom(t + 0.62, 1.1); DRUM.rim(t + 0.62, 0.8); shake(0); shake(620); },
    // war-call: BOOM . BOOM . rrrrroll BOOM BOOM!
    combat() { const t = ac.currentTime + 0.02; DRUM.boom(t, 1); DRUM.boom(t + 0.45, 1); roll(t + 0.8, t + 1.32, 10, 0.25, 0.9); DRUM.boom(t + 1.38, 1); DRUM.boom(t + 1.56, 1.2); DRUM.rim(t + 1.56, 1); shake(0); shake(450); shake(1560); },
    // drum roll crescendo, then the coin lands with a BOOM
    inspiration() { const t = ac.currentTime + 0.03; roll(t, t + 0.8, 18, 0.12, 0.85); DRUM.boom(t + 0.85, 1.2); DRUM.rim(t + 0.85, 1); DRUM.low(t + 1.12, 0.6); setTimeout(() => shake(0), 850); },
    // "ta-DUM"
    claim() { const t = ac.currentTime + 0.01; DRUM.rim(t, 0.9); DRUM.boom(t + 0.09, 0.85); },
    // "da-da-dum" walking down the toms
    spend() { const t = ac.currentTime + 0.01; DRUM.tom(t, 0.8); DRUM.low(t + 0.09, 0.8); DRUM.boom(t + 0.18, 0.8); },
    // march: dum dum DUM . da-da-da DUM!
    levelup() { const t = ac.currentTime + 0.03; DRUM.tom(t, 0.8); DRUM.tom(t + 0.15, 0.85); DRUM.boom(t + 0.3, 1); roll(t + 0.6, t + 0.86, 4, 0.5, 0.8, 'tom'); DRUM.boom(t + 1.0, 1.25); DRUM.rim(t + 1.0, 1); shake(300); shake(1000); },
    // a heavy thud when the DM hits you
    hit() { const t = ac.currentTime + 0.01; DRUM.low(t, 1); DRUM.frame(t, 0.6); },
    // dice skittering across the table
    dice() { let t = ac.currentTime + 0.01; const n = 3 + ((Math.random() * 2) | 0); for (let i = 0; i < n; i++) { DRUM.knock(t, 0.9 - i * 0.18); t += 0.045 + Math.random() * 0.05; } },
    tick() { DRUM.knock(ac.currentTime + 0.005, 0.7); },
  };
  function shake(ms) {
    if (reduced()) return;
    setTimeout(() => { document.body.classList.remove('fx-shake'); void document.body.offsetWidth; document.body.classList.add('fx-shake'); setTimeout(() => document.body.classList.remove('fx-shake'), 340); }, ms);
  }
  function play(name) { if (!prefs.sound) return; const a = audio(); if (!a) return; try { SOUNDS[name](); } catch (e) {} }

  // ------------------------------------------------------------------
  // Haptics: Vibration API (Android). iOS Safari 18+ gives a light tap
  // when a <input type=checkbox switch> toggles — best effort.
  // ------------------------------------------------------------------
  let iosSwitch = null;
  const PATTERNS = { turn: [90, 210, 50, 70, 50, 130, 200], deck: [60, 120, 70], combat: [120, 330, 120, 230, 25, 30, 25, 25, 25, 20, 25, 20, 30, 40, 120, 60, 220], inspiration: [15, 55, 15, 45, 15, 35, 20, 25, 20, 20, 25, 15, 30, 10, 280], claim: [25, 65, 140], spend: [45, 45, 45, 45, 90], levelup: [60, 90, 60, 90, 150, 150, 35, 50, 35, 50, 35, 60, 240], hit: [120], dice: [8, 40, 8, 45, 8], tick: [8] };
  function haptic(name) {
    if (!prefs.vibe) return;
    const pattern = PATTERNS[name] || [60];
    if (navigator.vibrate) { try { navigator.vibrate(pattern); return; } catch (e) {} }
    if (!iosSwitch) {
      const lab = document.createElement('label'); lab.setAttribute('aria-hidden', 'true');
      lab.style.cssText = 'position:fixed;left:-100px;top:0;opacity:0;pointer-events:none';
      lab.innerHTML = '<input type="checkbox" switch>'; document.body.appendChild(lab); iosSwitch = lab;
    }
    const taps = Math.min(5, Math.ceil(pattern.length / 2));
    for (let i = 0; i < taps; i++) setTimeout(() => { try { iosSwitch.click(); } catch (e) {} }, i * 150);
  }

  // ------------------------------------------------------------------
  // Particles (one shared canvas)
  // ------------------------------------------------------------------
  let cv = null, cx = null, parts = [], raf = 0;
  function canvas() {
    if (!cv) {
      cv = document.createElement('canvas'); cv.className = 'fx-canvas'; document.body.appendChild(cv); cx = cv.getContext('2d');
      const size = () => { const d = Math.min(2, window.devicePixelRatio || 1); cv.width = innerWidth * d; cv.height = innerHeight * d; cx.setTransform(d, 0, 0, d, 0, 0); };
      size(); addEventListener('resize', size);
    }
    return cx;
  }
  const GOLD = ['#fff3c4', '#ffd86b', '#f5b942', '#ffe9a8', '#ffffff', '#e8743b'];
  const EMBER = ['#ff9a5c', '#e8743b', '#ffd86b', '#fff1d6'];
  function burst(x, y, { n = 90, colors = GOLD, speed = 7, gravity = 0.12, life = 70, size = 3, spread = Math.PI * 2, angle = -Math.PI / 2, shape = 'spark' } = {}) {
    if (reduced()) return;
    canvas();
    for (let i = 0; i < n; i++) {
      const a = angle + (Math.random() - 0.5) * spread; const v = speed * (0.35 + Math.random() * 0.9);
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: gravity, life: life * (0.6 + Math.random() * 0.6), age: 0,
        s: size * (0.5 + Math.random()), c: colors[(Math.random() * colors.length) | 0], shape: shape === 'mix' ? (Math.random() < 0.5 ? 'spark' : 'star') : shape,
        rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3 });
    }
    if (!raf) raf = requestAnimationFrame(tick);
  }
  function confetti(n = 160) {
    if (reduced()) return;
    const cols = ['#e8743b', '#d9b26a', '#6fae6a', '#6fa3d9', '#a68be0', '#ff8b8b', '#fff3c4'];
    canvas();
    for (let i = 0; i < n; i++) parts.push({ x: Math.random() * innerWidth, y: -20 - Math.random() * innerHeight * 0.4, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 3, g: 0.05,
      life: 220, age: 0, s: 5 + Math.random() * 5, c: cols[(Math.random() * cols.length) | 0], shape: 'paper', rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, wob: Math.random() * 6 });
    if (!raf) raf = requestAnimationFrame(tick);
  }
  let ambientOn = false;
  function ambient(on) { ambientOn = on && !reduced(); if (ambientOn) canvas(); if (ambientOn && !raf) raf = requestAnimationFrame(tick); }
  function star(ctx, r) { ctx.beginPath(); for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; const rr = i % 2 ? r * 0.38 : r; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } ctx.closePath(); ctx.fill(); }
  function tick() {
    const ctx = cx; ctx.clearRect(0, 0, innerWidth, innerHeight);
    if (ambientOn && Math.random() < 0.6) parts.push({ x: Math.random() * innerWidth, y: innerHeight + 10, vx: (Math.random() - 0.5) * 0.6, vy: -1 - Math.random() * 2.2, g: -0.005, life: 260, age: 0, s: 1 + Math.random() * 2.4, c: GOLD[(Math.random() * 4) | 0], shape: 'spark', rot: 0, vr: 0 });
    ctx.globalCompositeOperation = 'lighter';
    parts = parts.filter((p) => p.age < p.life && p.y < innerHeight + 60);
    for (const p of parts) {
      p.age++; p.vy += p.g; p.vx *= 0.99; p.x += p.vx + (p.wob ? Math.sin(p.age / 10 + p.wob) * 0.8 : 0); p.y += p.vy; p.rot += p.vr;
      const k = 1 - p.age / p.life; ctx.globalAlpha = Math.max(0, Math.min(1, k * 1.4));
      ctx.fillStyle = p.c; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      if (p.shape === 'paper') { ctx.globalCompositeOperation = 'source-over'; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2 * Math.abs(Math.cos(p.age / 6))); ctx.globalCompositeOperation = 'lighter'; }
      else if (p.shape === 'star') star(ctx, p.s * 1.6);
      else { ctx.beginPath(); ctx.arc(0, 0, p.s * (0.4 + k * 0.6), 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    if (parts.length || ambientOn) raf = requestAnimationFrame(tick); else { raf = 0; ctx.clearRect(0, 0, innerWidth, innerHeight); }
  }

  // ------------------------------------------------------------------
  // Overlays
  // ------------------------------------------------------------------
  function layer() { let el = document.getElementById('fx-root'); if (!el) { el = document.createElement('div'); el.id = 'fx-root'; document.body.appendChild(el); } return el; }

  let flashTimer = null;
  function turnFlash(kind, sub) {
    const root = layer();
    const el = document.createElement('div');
    el.className = `turn-flash ${kind}`; el.innerHTML = `<div class="tf-inner"><div class="tf-big">${kind === 'turn' ? 'Your turn' : kind === 'combat' ? 'Roll for<br>initiative' : 'On deck'}</div><div class="tf-sub">${esc(sub || '')}</div></div>`;
    root.querySelectorAll('.turn-flash').forEach((x) => x.remove());
    root.appendChild(el);
    el.addEventListener('click', () => el.remove());
    play(kind); haptic(kind);
    if (kind === 'turn') setTimeout(() => burst(innerWidth / 2, innerHeight * 0.42, { n: 70, colors: EMBER, speed: 9, size: 3 }), 120);
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 450); }, kind === 'turn' ? 2300 : kind === 'combat' ? 2600 : 1700);
  }

  // The Ornery Owlbear's Inspiration token: a brass coin stamped with a cranky owl
  const COIN = `<svg viewBox="0 0 120 120" class="coin-svg" aria-hidden="true">
    <defs>
      <radialGradient id="cg1" cx="38%" cy="30%" r="75%"><stop offset="0" stop-color="#fff6cf"/><stop offset=".35" stop-color="#f3cf86"/><stop offset=".72" stop-color="#d49a3c"/><stop offset="1" stop-color="#8a5a12"/></radialGradient>
      <linearGradient id="cg2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c08a2c"/><stop offset="1" stop-color="#5e3a0b"/></linearGradient>
    </defs>
    <circle cx="60" cy="60" r="57" fill="url(#cg2)"/>
    <circle cx="60" cy="60" r="52" fill="url(#cg1)"/>
    <circle cx="60" cy="60" r="46" fill="none" stroke="#8a5a12" stroke-width="1.4" stroke-dasharray="1.5 3.5" opacity=".75"/>
    <path d="M30 32 L45 45 Q60 39 75 45 L90 32 L89 60 Q86 88 60 96 Q34 88 31 60 Z" fill="#8a5a12" opacity=".28"/>
    <path d="M30 32 L45 45 Q60 39 75 45 L90 32" fill="none" stroke="#6b430b" stroke-width="2.2" stroke-linejoin="round"/>
    <circle cx="47" cy="61" r="14" fill="#fff1cc" stroke="#8a5a12" stroke-width="1.5"/>
    <circle cx="73" cy="61" r="14" fill="#fff1cc" stroke="#8a5a12" stroke-width="1.5"/>
    <circle cx="48" cy="62" r="7.2" fill="#f0a020" stroke="#6b430b" stroke-width="1.4"/><circle cx="72" cy="62" r="7.2" fill="#f0a020" stroke="#6b430b" stroke-width="1.4"/>
    <circle cx="49.5" cy="63" r="3.3" fill="#2a1608"/><circle cx="70.5" cy="63" r="3.3" fill="#2a1608"/>
    <circle cx="47" cy="60" r="1.3" fill="#fff"/><circle cx="68" cy="60" r="1.3" fill="#fff"/>
    <path d="M35 50 L57 57 M85 50 L63 57" stroke="#5e3a0b" stroke-width="4.2" stroke-linecap="round"/>
    <path d="M55.5 67 L64.5 67 L60 80 Z" fill="#5a4636" stroke="#2a1608" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M48 86 q4 3.5 8 0 q4 3.5 8 0 q4 3.5 8 0" fill="none" stroke="#8a5a12" stroke-width="1.6" stroke-linecap="round"/>
  </svg>`;

  const queue = []; let showing = false;
  // Big celebration. Resolves when the player taps "Claim".
  function inspiration(ev) {
    return new Promise((resolve) => { queue.push({ ev, resolve }); if (!showing) nextCeremony(); });
  }
  function nextCeremony() {
    const item = queue.shift(); if (!item) { showing = false; return; }
    showing = true;
    const { ev, resolve } = item; const p = ev || {};
    const total = Number(p.total || 1); const max = Number(p.max || 5);
    const root = layer();
    const el = document.createElement('div');
    el.className = 'insp-overlay';
    el.innerHTML = `
      <div class="insp-glow"></div><div class="insp-rays"></div>
      <div class="insp-stage">
        <div class="insp-kicker">${esc(p.from ? p.from + ' awards you' : 'You have earned')}</div>
        <div class="insp-coin-wrap"><div class="insp-coin">${COIN}</div><div class="insp-shadow"></div></div>
        <h1 class="insp-title" aria-live="assertive">${'Inspiration!'.split('').map((ch, i) => `<span style="--i:${i}">${ch}</span>`).join('')}</h1>
        ${p.characterName ? `<div class="insp-for">for <b>${esc(p.characterName)}</b>${p.campaignName ? ` · ${esc(p.campaignName)}` : ''}</div>` : ''}
        ${p.message ? `<blockquote class="insp-msg">“${esc(p.message)}”${p.from ? `<cite>— ${esc(p.from)}, your DM</cite>` : ''}</blockquote>` : ''}
        <div class="insp-tokens">${Array.from({ length: max }, (_, i) => `<span class="tok ${i < total ? 'on' : ''} ${i === total - 1 ? 'new' : ''}"></span>`).join('')}</div>
        <div class="insp-hint">${p.capped ? `You're holding the maximum (${max}). Spend one soon!` : `You hold ${total}. Spend it to reroll any d20 — or give it to an ally.`}</div>
        <button class="insp-claim">Claim it</button>
      </div>`;
    root.appendChild(el);
    ambient(true);
    play('inspiration'); haptic('inspiration');
    setTimeout(() => { const r = el.querySelector('.insp-coin'); if (!r) return; const b = r.getBoundingClientRect(); burst(b.left + b.width / 2, b.top + b.height / 2, { n: 140, speed: 10, size: 3.2, shape: 'mix' }); }, 820);
    setTimeout(() => el.classList.add('ready'), 900);
    const claim = () => {
      if (el.classList.contains('claimed')) return;
      el.classList.add('claimed'); play('claim'); haptic('claim');
      const b = el.querySelector('.insp-coin').getBoundingClientRect();
      burst(b.left + b.width / 2, b.top + b.height / 2, { n: 80, speed: 8, size: 2.6, shape: 'star' });
      // fly toward the inspiration slot if it's on screen, otherwise to the bottom bar
      const target = document.querySelector('[data-insp-target]');
      const tb = target ? target.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight - 40, width: 0, height: 0 };
      const coin = el.querySelector('.insp-coin-wrap');
      coin.style.setProperty('--fx', (tb.left + tb.width / 2 - (b.left + b.width / 2)) + 'px');
      coin.style.setProperty('--fy', (tb.top + tb.height / 2 - (b.top + b.height / 2)) + 'px');
      setTimeout(() => { burst(tb.left + tb.width / 2, tb.top + tb.height / 2, { n: 50, speed: 5, size: 2.4 }); if (target) { target.classList.add('insp-pop'); setTimeout(() => target.classList.remove('insp-pop'), 900); } }, 620);
      setTimeout(() => { el.classList.add('out'); }, 520);
      setTimeout(() => { el.remove(); ambient(false); resolve(); nextCeremony(); }, 1000);
    };
    el.querySelector('.insp-claim').addEventListener('click', claim);
  }

  function spendBurst(el) {
    play('spend'); haptic('spend');
    const b = el ? el.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 };
    burst(b.left + b.width / 2, b.top + b.height / 2, { n: 70, speed: 7, size: 2.6, shape: 'star', gravity: 0.05 });
  }

  function levelUp(level, sub) {
    play('levelup'); haptic('levelup'); confetti(180);
    const root = layer(); const el = document.createElement('div'); el.className = 'lvl-flash';
    el.innerHTML = `<div class="lvl-inner"><div class="lvl-kicker">Level up</div><div class="lvl-num">${Number(level) || ''}</div><div class="lvl-sub">${esc(sub || '')}</div></div>`;
    root.appendChild(el); el.addEventListener('click', () => el.remove());
    setTimeout(() => burst(innerWidth / 2, innerHeight * 0.4, { n: 120, colors: EMBER.concat(GOLD), speed: 11, size: 3 }), 150);
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 500); }, 2100);
  }

  function setPref(k, v) { prefs[k] = v; LS.set('hs.initPrefs', prefs); if (k === 'sound' && v) audio(); }

  window.FX = { prefs, setPref, audio, play, haptic, burst, confetti, turnFlash, inspiration, spendBurst, levelUp, COIN };
})();
