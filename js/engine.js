/* =====================================================================
   Rules engine — turns a saved character (choices only) into a full sheet.
   Pure functions; no DOM. Content-driven: everything comes from DB.
   ===================================================================== */
(function () {
  const ABIL = ['str','dex','con','int','wis','cha'];
  const ABIL_NAME = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
  const SKILLS = {
    'acrobatics': ['Acrobatics','dex'], 'animal-handling': ['Animal Handling','wis'], 'arcana': ['Arcana','int'], 'athletics': ['Athletics','str'],
    'deception': ['Deception','cha'], 'history': ['History','int'], 'insight': ['Insight','wis'], 'intimidation': ['Intimidation','cha'],
    'investigation': ['Investigation','int'], 'medicine': ['Medicine','wis'], 'nature': ['Nature','int'], 'perception': ['Perception','wis'],
    'performance': ['Performance','cha'], 'persuasion': ['Persuasion','cha'], 'religion': ['Religion','int'], 'sleight-of-hand': ['Sleight of Hand','dex'],
    'stealth': ['Stealth','dex'], 'survival': ['Survival','wis'],
  };
  // Standard full-caster slot table (index = caster level 1..20)
  const SLOTS = [[],
    [2],[3],[4,2],[4,3],[4,3,2],[4,3,3],[4,3,3,1],[4,3,3,2],[4,3,3,3,1],[4,3,3,3,2],
    [4,3,3,3,2,1],[4,3,3,3,2,1],[4,3,3,3,2,1,1],[4,3,3,3,2,1,1],[4,3,3,3,2,1,1,1],[4,3,3,3,2,1,1,1],
    [4,3,3,3,2,1,1,1,1],[4,3,3,3,3,1,1,1,1],[4,3,3,3,3,2,1,1,1],[4,3,3,3,3,2,2,1,1]];
  const MC_SKILLS = { bard: 1, ranger: 1, rogue: 1 };

  const slug = (s) => String(s).toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  const mod = (score) => Math.floor((score - 10) / 2);
  const sign = (n) => (n >= 0 ? '+' + n : '' + n);
  const profBonus = (lvl) => 2 + Math.floor((Math.max(1, lvl) - 1) / 4);

  // ------------------------------------------------------------------
  // Content database (SRD + packs merged by id)
  // ------------------------------------------------------------------
  const DB = { classes: [], species: [], backgrounds: [], feats: [], spells: [], weapons: [], armor: [], gear: [], optionSets: {}, masteryDesc: {}, conditions: {}, idx: {} };
  const LISTS = ['classes','species','backgrounds','feats','spells','weapons','armor','gear','magicItems'];

  function mergeList(base, add) {
    const out = base.slice();
    for (const item of add || []) {
      if (!item || !item.id) continue;
      const i = out.findIndex((x) => x.id === item.id);
      if (item._remove) { if (i >= 0) out.splice(i, 1); continue; }
      if (i >= 0) {
        // Merge subclasses into an existing class instead of replacing, if pack only adds subclasses
        if (item.subclassesOnly) { out[i] = Object.assign({}, out[i], { subclasses: mergeList(out[i].subclasses || [], item.subclasses) }); }
        else out[i] = item;
      } else out.push(item);
    }
    return out;
  }
  // ------------------------------------------------------------------
  // Rulesets: each entry knows its ruleset (library entries carry _lib; built-in SRD is 2024)
  // ------------------------------------------------------------------
  const rulesOf = (x) => (x && x._lib ? x._lib.rules : '2024');
  function rulesetsFor(ch) { const r = ch && ch.ruleset; return r === '2014' ? ['2014'] : r === 'mixed' ? ['2014', '2024'] : ['2024']; }
  // Can a player pick this for this character now? (enabled, and fits the character's ruleset)
  function offered(x, ch) {
    if (!x || x.hidden) return false;
    const ok = rulesetsFor(ch);
    return ok.includes(rulesOf(x)) || ((x._lib && x._lib.compatible) || []).some((r) => ok.includes(r));
  }
  function offer(list, ch) { return (list || []).filter((x) => offered(x, ch)); }
  function rulesProfile(ch) {
    const r = (ch && ch.ruleset) || '2024';
    return { ruleset: r, exhaustion: r === '2014' ? '2014' : '2024', backgroundAsi: r !== '2014' };
  }

  // ------------------------------------------------------------------
  // Version views: a character is calculated with the content versions it uses, which may be
  // older than the library's current ones. The app registers a resolver that returns a prepared DB.
  // ------------------------------------------------------------------
  let viewResolver = null; let inView = false;
  function setViewResolver(fn) { viewResolver = fn; }
  function snapshotDB() { const o = {}; for (const k of Object.keys(DB)) o[k] = DB[k]; return o; }
  function restoreDB(o) { for (const k of Object.keys(DB)) if (!(k in o)) delete DB[k]; Object.assign(DB, o); }
  function buildDB(packs) { const saved = snapshotDB(); try { loadContent(packs); return snapshotDB(); } finally { restoreDB(saved); } }
  function withDB(db, fn) { if (!db) return fn(); const saved = snapshotDB(); restoreDB(db); try { return fn(); } finally { restoreDB(saved); } }
  function inViewOf(ch, fn) {
    if (inView || !viewResolver || !ch) return fn();
    const db = viewResolver(ch); if (!db) return fn();
    inView = true; try { return withDB(db, fn); } finally { inView = false; }
  }

  function loadContent(packs) {
    for (const k of LISTS) DB[k] = [];
    DB.optionSets = {}; DB.masteryDesc = {}; DB.conditions = {};
    for (const p of packs) {
      if (!p) continue;
      for (const k of LISTS) if (p[k]) DB[k] = mergeList(DB[k], normalize(k, p[k]));
      // "subclasses" at pack top level: [{class:'fighter', ...subclass}]
      if (p.subclasses) for (const sc of p.subclasses) {
        const c = DB.classes.find((x) => x.id === sc.class);
        if (c) c.subclasses = mergeList(c.subclasses || [], [sc]);
      }
      // "classFeatures" at pack top level: [{class:'fighter', subclass?:'champion', level, name, …}] → added to that class/subclass
      if (p.classFeatures) for (const cf of p.classFeatures) {
        const ci = DB.classes.findIndex((x) => x.id === cf.class); if (ci < 0) continue;
        const c = DB.classes[ci] = Object.assign({}, DB.classes[ci]);
        const feat = Object.assign({}, cf); delete feat.class; delete feat.subclass;
        if (cf.subclass) c.subclasses = (c.subclasses || []).map((sc) => (sc.id === cf.subclass ? Object.assign({}, sc, { features: (sc.features || []).concat([feat]).sort((a, b) => (a.level || 0) - (b.level || 0)) }) : sc));
        else c.features = (c.features || []).concat([feat]).sort((a, b) => (a.level || 0) - (b.level || 0));
      }
      for (const [k, v] of Object.entries(p.optionSets || {})) DB.optionSets[k] = Array.isArray(DB.optionSets[k]) && p._mergeOptions ? mergeList(DB.optionSets[k], v) : v;
      Object.assign(DB.masteryDesc, p.masteryDesc || {});
      Object.assign(DB.conditions, p.conditions || {});
    }
    DB.idx = {};
    for (const k of LISTS) { DB.idx[k] = {}; for (const x of DB[k]) DB.idx[k][x.id] = x; }
    DB.items = Object.assign({}, DB.idx.weapons, DB.idx.armor, DB.idx.gear);
    // Magic items: base item stats (if any) + the item's own fields
    for (const m of DB.magicItems) {
      const base = m.base && (DB.idx.weapons[m.base] || DB.idx.armor[m.base] || DB.idx.gear[m.base]);
      DB.items[m.id] = Object.assign({}, base || {}, m, { kind: m.kind || (base ? base.kind : 'gear'), name: m.name, _magic: true, _base: base ? base.id : null });
    }
    return DB;
  }
  // Accept slightly looser data from hand-written packs
  function normalize(kind, arr) {
    return arr.map((x) => {
      x = Object.assign({}, x);
      if (!x.id && x.name) x.id = slug(x.name);
      if (kind === 'spells') {
        if (typeof x.classes === 'string') x.classes = x.classes.split(/[ ,]+/).filter(Boolean).map((c) => c.toLowerCase());
        if (x.level === undefined) x.level = 0;
      }
      if (kind === 'classes') {
        x.features = (x.features || []).map(normFeature);
        x.subclasses = (x.subclasses || []).map((s) => Object.assign({}, s, { id: s.id || slug(s.name), features: (s.features || []).map(normFeature) }));
      }
      if (kind === 'species') x.features = (x.features || []).map(normFeature);
      return x;
    });
  }
  function normFeature(f) { return Object.assign({ level: 1, desc: '' }, f); }

  // ------------------------------------------------------------------
  // Character helpers
  // ------------------------------------------------------------------
  function newCharacter() {
    return {
      id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      version: 1, name: '', player: '', created: Date.now(), updated: Date.now(),
      species: null, background: null, bgAsi: {}, abilityMethod: 'standard',
      base: { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 },
      levels: [], hpRolls: [], subclasses: {}, choices: {},
      spells: {}, masteries: [],
      hp: { current: null, temp: 0 }, deathSaves: { s: 0, f: 0 }, hdUsed: {},
      used: {}, slotsUsed: {}, pactUsed: 0, conditions: [], exhaustion: 0, inspiration: false,
      inventory: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
      notes: { appearance: '', personality: '', backstory: '', allies: '', other: '' }, alignment: '', languages: 'Common',
    };
  }
  function classLevels(ch) {
    const m = {}; const order = [];
    for (const id of ch.levels) { if (!(id in m)) { m[id] = 0; order.push(id); } m[id]++; }
    return order.map((id) => ({ id, level: m[id], def: DB.idx.classes[id], subclass: ch.subclasses[id] }));
  }

  // ------------------------------------------------------------------
  // WALK: collect every feature, effect and choice granted to the character
  // ------------------------------------------------------------------
  function walk(ch) { return inViewOf(ch, () => walkRaw(ch)); }
  function walkRaw(ch) {
    const total = ch.levels.length || 1;
    const ctx = { features: [], effects: [], choices: [], spellGrants: [], resources: [], total };
    const cls = classLevels(ch);

    const resolveN = (n, scope) => {
      if (typeof n === 'number') return n;
      if (typeof n === 'string' && n.startsWith('col:') && scope.cls) {
        const col = (scope.clsDef.columns || []).find((c) => c.id === n.slice(4));
        return col ? Number(col.values[scope.clsLevel - 1]) || 0 : 0;
      }
      return 1;
    };
    const optionsFor = (def, scope) => {
      let opts = def.options || DB.optionSets[def.optionSet] || [];
      return opts.filter((o) => !o.minLevel || (scope.cls ? scope.clsLevel : total) >= o.minLevel);
    };

    function addEffects(effects, scope, sourceName) {
      for (const e of effects || []) {
        const eff = Object.assign({ _src: sourceName, _cls: scope.cls }, e);
        ctx.effects.push(eff);
        if (e.spells) for (const s of e.spells) {
          const lvlNow = scope.cls ? scope.clsLevel : total;
          if ((s.minLevel || 1) <= lvlNow) ctx.spellGrants.push({ id: s.id, source: sourceName, cls: scope.cls, note: s.note });
        }
      }
    }

    function doChoices(choices, keyBase, scope, sourceName) {
      for (const def of choices || []) {
        const key = keyBase + ':' + def.id;
        const value = ch.choices[key];
        const n = def.type === 'asi' ? 1 : resolveN(def.n === undefined ? 1 : def.n, scope);
        const rec = { key, def, value, n, source: sourceName, scope, options: null };
        if (def.type === 'option') rec.options = optionsFor(def, scope);
        ctx.choices.push(rec);
        if (value === undefined || value === null) continue;
        const vals = Array.isArray(value) ? value : [value];
        switch (def.type) {
          case 'skill': addEffects([{ skills: vals }], scope, sourceName); break;
          case 'expertise': addEffects([{ expertise: vals }], scope, sourceName); break;
          case 'spell': for (const id of vals) ctx.spellGrants.push({ id, source: sourceName, cls: scope.cls, choice: true }); break;
          case 'asi': addEffects([{ abilities: value, cap: 20 }], scope, sourceName); break;
          case 'asiOrFeat':
            if (value && value.feat && DB.idx.feats[value.feat]) walkFeat(DB.idx.feats[value.feat], key, scope, sourceName);
            else if (value && value.abilities) addEffects([{ abilities: value.abilities, cap: 20 }], scope, sourceName);
            break;
          case 'ability': { const a = {}; for (const v of vals) a[v] = (a[v] || 0) + (def.amount || 1); addEffects([{ abilities: a, cap: def.cap || 20 }], scope, sourceName); break; }
          case 'option':
            for (const id of vals) {
              const o = rec.options.find((x) => x.id === id) || (DB.optionSets[def.optionSet] || def.options || []).find((x) => x.id === id);
              if (!o) continue;
              ctx.features.push(withDef({ name: o.name, desc: o.desc || '', act: o.act, res: o.res, source: sourceName, sub: true, cls: scope.cls }, o));
              addEffects(o.effects, scope, o.name);
              doChoices(o.choices, key + ':' + id, scope, o.name);
            }
            break;
          case 'feat':
            for (const id of vals) {
              const feat = DB.idx.feats[id];
              if (!feat) continue;
              walkFeat(feat, key, scope, sourceName);
            }
            break;
        }
      }
    }
    function walkFeat(feat, key, scope, via) {
      ctx.features.push(withDef({ name: feat.name, desc: feat.desc, act: feat.act, res: feat.res, source: via ? 'Feat · ' + via : 'Feat', feat: true, cls: scope.cls }, feat));
      addEffects(feat.effects, scope, feat.name);
      doChoices(feat.choices, key + ':' + feat.id, scope, feat.name);
      if (feat.resources) for (const r of feat.resources) ctx.resources.push(Object.assign({ scope }, r));
    }
    function walkFeatures(list, prefix, scope, sourceLabel, maxLevel) {
      for (const f of list || []) {
        if ((f.level || 1) > maxLevel) continue;
        if (f.placeholder && scope.hasSubclass) continue;
        const fkey = prefix + ':' + slug(f.name) + '-' + (f.level || 1);
        ctx.features.push(Object.assign({}, f, { source: sourceLabel, cls: scope.cls, key: fkey }));
        addEffects(f.effects, scope, f.name);
        doChoices(f.choices, fkey, scope, f.name);
        if (f.subclass && scope.cls) {
          ctx.choices.push({ key: 'subclass:' + scope.cls, def: { type: 'subclass', label: f.name }, value: ch.subclasses[scope.cls], n: 1, source: f.name, scope });
        }
      }
    }

    // Species
    const sp = DB.idx.species[ch.species];
    if (sp) {
      const scope = { kind: 'species' };
      walkFeatures(sp.features, 'sp', scope, sp.name, total);
      for (const r of sp.resources || []) ctx.resources.push(Object.assign({ scope }, r));
    }
    // Background
    const bg = DB.idx.backgrounds[ch.background];
    if (bg) {
      const scope = { kind: 'background' };
      addEffects([{ skills: bg.skills || [] }, { tools: bg.tool ? [bg.tool] : [] }], scope, bg.name);
      if (bg.feat && DB.idx.feats[bg.feat]) walkFeat(DB.idx.feats[bg.feat], 'bg', scope, bg.name);
      walkFeatures(bg.features, 'bg', scope, bg.name, total);
      if (bg.choices) doChoices(bg.choices, 'bg', scope, bg.name);
    }
    // Classes
    cls.forEach((c, i) => {
      const d = c.def; if (!d) return;
      const sub = (d.subclasses || []).find((s) => s.id === c.subclass);
      const scope = { kind: 'class', cls: d.id, clsDef: d, clsLevel: c.level, first: i === 0, hasSubclass: !!sub };
      if (i === 0) {
        addEffects([{ saves: d.saves || [] }, { armor: d.armor || [] }, { weapons: d.weapons || [] }, { tools: d.tools || [] }], scope, d.name);
        if (d.skills) doChoices([{ id: 'skills', type: 'skill', n: d.skills.n, from: d.skills.from, label: d.name + ' skills' }], 'cls:' + d.id, scope, d.name);
      } else {
        const mc = d.multiclass || {};
        addEffects([{ armor: mc.armor || (d.armor || []).filter((a) => a !== 'heavy') }, { weapons: mc.weapons || d.weapons || [] }], scope, d.name);
        const n = mc.skills !== undefined ? mc.skills : (MC_SKILLS[d.id] || 0);
        if (n && d.skills) doChoices([{ id: 'mcskills', type: 'skill', n, from: d.skills.from, label: d.name + ' skill' }], 'cls:' + d.id, scope, d.name);
      }
      walkFeatures(d.features, 'cls:' + d.id, scope, d.name, c.level);
      for (const r of (d.resources || []).concat(d.extraResources || [])) ctx.resources.push(Object.assign({ scope }, r));
      if (sub) {
        walkFeatures(sub.features, 'sub:' + d.id + ':' + sub.id, scope, sub.name, c.level);
        for (const r of sub.resources || []) ctx.resources.push(Object.assign({ scope }, r));
      }
    });
    return ctx;
  }

  // ------------------------------------------------------------------
  // COMPUTE: full derived sheet
  // ------------------------------------------------------------------
  // Player-made entries (Sheet → "Custom"): features with optional uses/dice, and spells.
  const customList = (ch, type) => (Array.isArray(ch.custom) ? ch.custom : []).filter((x) => x && x.type === type && x.name);
  const cleanDice = (v) => { const t = String(v || '').replace(/\s+/g, '').replace(/[xX]/g, '×'); return /^[0-9d+\-×()]*(mod)?[0-9d+\-]*$/.test(t) ? t : ''; };

  function compute(ch) { return inViewOf(ch, () => computeRaw(ch)); }
  function computeRaw(ch) {
    const ctx = walk(ch);
    const unlocked = (x) => (Number(x.minLevel) || 0) <= Math.max(1, ch.levels.length);
    for (const f of customList(ch, 'feature')) {
      if (!unlocked(f)) continue;
      const uses = Math.max(0, Math.min(99, Number(f.uses) || 0));
      const res = uses ? 'cust:' + f.id : undefined;
      if (res) ctx.resources.push({ id: res, name: f.name, uses, recharge: f.recharge === 'short' ? 'short' : 'long' });
      ctx.features.push({ name: f.name, desc: f.desc || '', act: ['action', 'bonus', 'reaction', 'other'].includes(f.act) ? f.act : undefined, res,
        source: (f.source || '').trim() || 'Custom', custom: f.id, roll: cleanDice(f.dice) || undefined, level: Number(f.minLevel) || undefined });
    }
    const total = ch.levels.length;
    const L = Math.max(1, total);
    const pb = profBonus(L);
    const cls = classLevels(ch);
    const itemNotes = [];
    for (const it of ch.inventory || []) {
      const d = it.ref && DB.items[it.ref]; if (!d || !d._magic) continue;
      const active = !!it.equipped && (!d.attune || !!it.attuned);
      const label = it.name || d.name;
      if (d.charges && d.charges.max) ctx.resources.push({ id: 'item:' + it.uid, name: label + ' charges', uses: Number(d.charges.max), recharge: d.charges.recharge || 'dawn', note: d.charges.regain ? 'Regains ' + d.charges.regain : undefined });
      if (!active) { if (d.attune && it.equipped && !it.attuned) itemNotes.push(label + ' needs attunement before its magic works.'); continue; }
      for (const e of d.effects || []) ctx.effects.push(Object.assign({ _src: label, _cls: null }, e));
      for (const f of d.features || []) ctx.features.push(Object.assign({}, f, { source: label, item: it.uid, res: f.res === 'charges' ? 'item:' + it.uid : f.res }));
    }
    const eff = ctx.effects;
    const has = (k) => eff.some((e) => e[k]);

    // ---- Abilities
    const scores = {}; const breakdown = {};
    for (const a of ABIL) { scores[a] = (ch.base[a] || 8) + (ch.bgAsi[a] || 0); breakdown[a] = [`Base ${ch.base[a] || 8}`]; if (ch.bgAsi[a]) breakdown[a].push(`Background +${ch.bgAsi[a]}`); }
    const incs = eff.filter((e) => e.abilities).sort((x, y) => (x.cap || 20) - (y.cap || 20));
    for (const e of incs) for (const a of ABIL) {
      const v = e.abilities[a]; if (!v) continue;
      const cap = e.cap || 20; const before = scores[a];
      scores[a] = Math.max(before, Math.min(cap, before + v));
      if (scores[a] !== before) breakdown[a].push(`${e._src} +${scores[a] - before}`);
    }
    for (const e of eff) if (e.setAbility) for (const a of ABIL) {
      const v = Number(e.setAbility[a]); if (!v || scores[a] >= v) continue;
      breakdown[a].push(`${e._src} sets ${v}`); scores[a] = v;
    }
    const mods = {}; for (const a of ABIL) mods[a] = mod(scores[a]);
    const sumEff = (k, sub) => eff.reduce((s, e) => s + (e[k] === undefined ? 0 : sub ? Number((e[k] || {})[sub] || 0) : Number(e[k] || 0)), 0);

    // ---- Proficiencies
    const saveProf = new Set(); const skillProf = new Set(); const expertise = new Set();
    const armorProf = new Set(); const weaponProf = new Set(); const tools = new Set();
    for (const e of eff) {
      (e.saves || []).forEach((x) => saveProf.add(x));
      (e.skills || []).forEach((x) => skillProf.add(x));
      (e.expertise || []).forEach((x) => expertise.add(x));
      (e.armor || []).forEach((x) => armorProf.add(x));
      (e.weapons || []).forEach((x) => weaponProf.add(x));
      (e.tools || []).forEach((x) => tools.add(x));
    }
    const jack = has('jack');
    const saveBonusAll = eff.filter((e) => e.saveBonus).reduce((m, e) => Math.max(m, Math.max(1, mods[e.saveBonus])), 0);
    const saves = {};
    const saveFlat = sumEff('saveAll');
    for (const a of ABIL) saves[a] = { prof: saveProf.has(a), total: mods[a] + (saveProf.has(a) ? pb : 0) + saveBonusAll + saveFlat };
    const skills = {};
    for (const [id, [name, ab]] of Object.entries(SKILLS)) {
      const prof = skillProf.has(id); const exp = expertise.has(id) && prof;
      let t = mods[ab] + (prof ? pb : jack ? Math.floor(pb / 2) : 0) + (exp ? pb : 0);
      for (const e of eff) if (e.skillBonus && e.skillBonus[id]) t += Math.max(1, mods[e.skillBonus[id]]);
      skills[id] = { name, ability: ab, prof, exp, half: !prof && jack, total: t };
    }

    // ---- Equipment / AC
    const inv = ch.inventory || [];
    const itemDef = (it) => (it.ref && DB.items[it.ref]) || it;
    const ib = (it) => Number(it.bonus || 0) + (itemDef(it)._magic ? Number(itemDef(it).bonus || 0) : 0);
    const worn = inv.filter((it) => it.equipped && itemDef(it).kind === 'armor');
    const armorItem = worn[0] ? Object.assign({}, itemDef(worn[0]), worn[0]) : null;
    const shieldItem = inv.find((it) => it.equipped && itemDef(it).kind === 'shield');
    const shieldBonus = shieldItem ? (itemDef(shieldItem).ac || 2) + ib(shieldItem) : 0;
    const heavy = armorItem && itemDef(worn[0]).cat === 'heavy';
    const acOptions = [];
    if (armorItem) {
      const d = itemDef(worn[0]);
      const dex = d.dexMax === null || d.dexMax === undefined ? mods.dex : Math.min(mods.dex, d.dexMax);
      acOptions.push({ label: d.name, ac: d.ac + dex + ib(worn[0]) + shieldBonus + eff.filter((e) => e.acArmored).reduce((s, e) => s + e.acArmored, 0) });
    } else {
      acOptions.push({ label: 'Unarmored', ac: 10 + mods.dex + shieldBonus });
      for (const e of eff) if (e.unarmored) {
        if (!e.unarmored.shield && shieldItem) continue;
        acOptions.push({ label: e._src, ac: 10 + e.unarmored.abilities.filter((a) => a !== 'dex').reduce((s, a) => s + mods[a], mods.dex) + (e.unarmored.shield ? shieldBonus : 0) });
      }
      if (ch.mageArmor) acOptions.push({ label: 'Mage Armor', ac: 13 + mods.dex + shieldBonus });
    }
    const acMisc = inv.filter((it) => it.equipped && it.acBonus).reduce((s, it) => s + Number(it.acBonus || 0), 0) + Number(ch.acBonus || 0) + sumEff('ac');
    const best = acOptions.reduce((m, o) => (o.ac > m.ac ? o : m), acOptions[0]);
    const ac = best.ac + acMisc;
    const armorWarning = armorItem && !armorProf.has(itemDef(worn[0]).cat) ? 'Not proficient with this armor: Disadvantage on Str/Dex rolls and no spellcasting.' : null;

    // ---- Speed / senses
    const sp = DB.idx.species[ch.species];
    let speed = sp ? sp.speed || 30 : 30;
    for (const e of eff) {
      if (e.speed && !(e.noHeavy && heavy)) speed += e.speed;
      if (e.speedCol && !(armorItem || shieldItem)) {
        const c = cls.find((x) => x.id === e._cls);
        const col = c && (c.def.columns || []).find((k) => k.id === e.speedCol);
        if (col) speed += Number(col.values[c.level - 1]) || 0;
      }
    }
    const darkvision = eff.reduce((m, e) => Math.max(m, e.darkvision || 0), 0);
    const resist = [...new Set(eff.flatMap((e) => e.resist || []))];
    const immune = [...new Set(eff.flatMap((e) => e.immune || []))];
    const vulnerable = [...new Set(eff.flatMap((e) => e.vulnerable || []))];
    const conditionImmune = [...new Set(eff.flatMap((e) => e.conditionImmune || []))];
    const senses = {}; for (const e of eff) for (const [k, v] of Object.entries(e.senses || {})) senses[k] = Math.max(senses[k] || 0, Number(v) || 0);
    const speeds = {}; for (const e of eff) for (const [k, v] of Object.entries(e.speeds || {})) { const n = v === 'walk' ? speed : Number(v) || 0; speeds[k] = Math.max(speeds[k] || 0, n); }
    const languages = [...new Set(eff.flatMap((e) => e.languages || []))];
    const reminders = eff.filter((e) => e.note).map((e) => ({ source: e._src, text: String(e.note) })).concat(itemNotes.map((t) => ({ source: 'Items', text: t })));
    const initiative = mods.dex + (has('initProf') ? pb : 0) + Number(ch.initBonus || 0) + sumEff('initiative');

    // ---- HP
    const conMod = mods.con;
    let hpMax = 0; const hitDice = {};
    ch.levels.forEach((cid, i) => {
      const d = DB.idx.classes[cid]; const die = d ? d.hitDie : 8;
      hitDice[die] = (hitDice[die] || 0) + 1;
      const roll = i === 0 ? die : (ch.hpRolls[i] != null ? ch.hpRolls[i] : die / 2 + 1);
      hpMax += Math.max(1, roll + conMod);
    });
    for (const e of eff) if (e.hpPerLevel) {
      const n = e.cls ? (cls.find((c) => c.id === e.cls) || { level: 0 }).level : total;
      hpMax += e.hpPerLevel * n + (n ? e.flat || 0 : 0);
    }
    hpMax += Number(ch.hpBonus || 0) + sumEff('hpMax');
    if (!total) hpMax = 0;

    // ---- Resources
    const resources = [];
    const seen = new Set();
    for (const r of ctx.resources) {
      if (seen.has(r.id)) continue;
      const lvl = r.scope && r.scope.cls ? r.scope.clsLevel : L;
      if (r.from && lvl < r.from) continue;
      let max = 0;
      if (Array.isArray(r.uses)) max = r.uses[lvl - 1] || 0;
      else if (r.uses === 'level') max = lvl;
      else if (r.uses === 'prof') max = pb;
      else if (/^\d+\*level$/.test(r.uses)) max = Number(r.uses.split('*')[0]) * lvl;
      else if (ABIL.includes(r.uses)) max = Math.max(1, mods[r.uses]);
      else if (typeof r.uses === 'number') max = r.uses;
      if (!max) continue;
      seen.add(r.id);
      const recharge = r.shortFrom && lvl >= r.shortFrom ? 'short' : r.recharge || 'long';
      resources.push({ id: r.id, name: r.name, max, used: Math.min(max, ch.used[r.id] || 0), recharge, pool: r.pool || max > 12, note: r.note });
    }

    // ---- Columns (rage damage, sneak attack, …)
    const columns = [];
    for (const c of cls) for (const col of (c.def && c.def.columns) || []) {
      const v = col.values[c.level - 1];
      if (v === 0 || v === undefined || v === '0') continue;
      columns.push({ cls: c.id, id: col.id, name: col.name, value: col.fmt ? col.fmt.replace('{v}', v) : v });
    }

    // ---- Spellcasting
    let casterLevel = 0; let casterCount = 0;
    const casting = [];
    for (const c of cls) {
      const k = c.def && c.def.caster; if (!k) continue;
      if (k.progression === 'full') casterLevel += c.level;
      else if (k.progression === 'half') casterLevel += Math.ceil(c.level / 2);
      else if (k.progression === 'third') casterLevel += c.level >= 3 ? Math.floor(c.level / 3) : 0;
      if (k.progression !== 'pact') casterCount++;
      const extraCantrips = eff.filter((e) => e.cantrips && e.cls === c.id).reduce((s, e) => s + e.cantrips, 0);
      const lists = [k.list].concat(...eff.filter((e) => e.extraLists && e._cls === c.id).map((e) => e.extraLists));
      const abilityMod = mods[k.ability];
      const atkBonus = pb + abilityMod + Number(ch.spellAtkBonus || 0) + sumEff('spellAttack') + sumEff('attack', 'spell');
      const dc = 8 + pb + abilityMod + Number(ch.spellDcBonus || 0) + sumEff('spellDc');
      const known = ch.spells[c.id] || { cantrips: [], prepared: [] };
      let maxSpellLevel = 0;
      if (k.progression === 'pact') maxSpellLevel = k.pactLevel[c.level - 1];
      casting.push({
        cls: c.id, name: c.def.name, ability: k.ability, mod: abilityMod, attack: atkBonus, dc,
        cantripsMax: ((k.cantrips || [])[c.level - 1] || 0) + extraCantrips,
        preparedMax: (k.prepared || [])[c.level - 1] || 0,
        lists, progression: k.progression, level: c.level, spellbook: !!k.spellbook,
        cantrips: known.cantrips || [], prepared: known.prepared || [], maxSpellLevel,
      });
    }
    // Slots
    let slots = [];
    if (casterLevel > 0) {
      // A single half/third caster uses its own progression = same table at the computed caster level (2024 rounds half up)
      slots = (SLOTS[Math.min(20, casterLevel)] || []).slice();
    }
    const slotMaxLevel = slots.length;
    for (const k of casting) if (k.progression !== 'pact') {
      // what spell levels this class can prepare: by its own class progression alone
      const own = k.progression === 'full' ? k.level : k.progression === 'half' ? Math.ceil(k.level / 2) : Math.floor(k.level / 3);
      k.maxSpellLevel = own > 0 ? (SLOTS[own] || []).length : 0;
    }
    const pactCls = cls.find((c) => c.def && c.def.caster && c.def.caster.progression === 'pact');
    const pact = pactCls ? { count: pactCls.def.caster.pactSlots[pactCls.level - 1], level: pactCls.def.caster.pactLevel[pactCls.level - 1], used: ch.pactUsed || 0 } : null;

    // Spell entries the character can use
    const spellsOut = [];
    const addSpell = (id, info) => {
      const s = DB.idx.spells[id] || { id, name: titleCase(id), level: '?', missing: true, desc: 'This spell is not in your content library yet. Add it in data/content.json.' };
      const existing = spellsOut.find((x) => x.id === id);
      if (existing) { if (info.always && !existing.always) { existing.always = true; existing.source = info.source; } return; }
      spellsOut.push(Object.assign({}, s, info));
    };
    for (const k of casting) {
      for (const id of k.cantrips) addSpell(id, { cls: k.cls, source: k.name, castAbility: k.ability, attack: k.attack, dc: k.dc });
      for (const id of k.prepared) addSpell(id, { cls: k.cls, source: k.name, castAbility: k.ability, attack: k.attack, dc: k.dc });
    }
    const primaryCasting = casting[0];
    for (const g of ctx.spellGrants) {
      const k = casting.find((x) => x.cls === g.cls) || primaryCasting;
      const ab = k ? k.ability : (['int','wis','cha'].reduce((b, a) => (mods[a] > mods[b] ? a : b), 'cha'));
      addSpell(g.id, { cls: g.cls || '_other', source: g.source, always: true, castAbility: ab, attack: pb + mods[ab], dc: 8 + pb + mods[ab] });
    }
    for (const s of spellsOut) decorateSpell(s, L, mods);
    for (const c of customList(ch, 'spell')) {
      if ((Number(c.minLevel) || 0) > L) continue;
      const k = casting.find((x) => x.ability === c.ability) || primaryCasting;
      const ab = ABIL.includes(c.ability) ? c.ability : k ? k.ability : ['int', 'wis', 'cha'].reduce((b, a) => (mods[a] > mods[b] ? a : b), 'cha');
      const lvl = Math.max(0, Math.min(9, Number(c.level) || 0));
      const o = { id: 'cust-' + c.id, custom: c.id, cls: '_custom', source: 'Custom', name: c.name, level: lvl, school: c.school || '', time: c.time || 'action',
        range: c.range || '', comp: c.comp || '', dur: c.dur || 'Instantaneous', conc: !!c.conc, ritual: !!c.ritual, classes: [], desc: c.desc || '',
        castAbility: ab, attack: pb + mods[ab] + Number(ch.spellAtkBonus || 0), dc: 8 + pb + mods[ab] + Number(ch.spellDcBonus || 0) };
      if (c.atk === 'melee' || c.atk === 'ranged') o.atk = c.atk;
      if (ABIL.includes(c.save)) o.save = c.save;
      const dmg = cleanDice(c.dmg); if (dmg) { o.dmg = dmg; o.dmgType = c.dmgType || ''; if (lvl === 0 && c.scale) o.scale = 'cantrip'; }
      const heal = cleanDice(c.heal); if (heal && !dmg) { o.heal = heal; if (c.healMod === false) o.healNoMod = true; }
      if (c.higher) o.higher = c.higher;
      decorateSpell(o, L, mods); spellsOut.push(o);
    }

    // ---- Weapon attacks
    const martialArts = eff.some((e) => e.martialArts);
    const monk = cls.find((c) => c.id === 'monk');
    const maDie = monk ? ((monk.def.columns || []).find((c) => c.id === 'martialArts') || { values: [] }).values[monk.level - 1] : null;
    const critRange = eff.reduce((m, e) => Math.min(m, e.critRange || 20), 20);
    const rangedAtk = eff.reduce((s, e) => s + (e.rangedAtk || 0), 0);
    const masteryMax = cls.reduce((m, c) => Math.max(m, ((c.def && c.def.masteries) || [])[c.level - 1] || 0), 0);
    const rage = columns.find((c) => c.id === 'rageDamage');
    const attacks = [];
    const proficientWith = (w) => {
      if (weaponProf.has(w.id)) return true;
      const base = (w.cat || '').split('-')[0];
      if (weaponProf.has(base)) return true;
      if (base === 'martial' && weaponProf.has('martial-light') && (w.props || []).includes('light')) return true;
      if (base === 'martial' && weaponProf.has('martial-finesse-light') && ((w.props || []).includes('light') || (w.props || []).includes('finesse'))) return true;
      return false;
    };
    for (const it of inv) {
      const w = Object.assign({}, itemDef(it), { name: it.name || itemDef(it).name });
      if (w.kind !== 'weapon') continue;
      const ranged = (w.cat || '').includes('ranged');
      const props = w.props || [];
      const monkWeapon = martialArts && !armorItem && !shieldItem && ((w.cat || '').startsWith('simple') || ((w.cat || '').startsWith('martial') && props.includes('light')));
      let ab = ranged ? 'dex' : 'str';
      if (props.includes('finesse') || monkWeapon) ab = mods.dex > mods.str ? 'dex' : 'str';
      if (it.pact && has('pactBlade') && mods.cha > mods[ab]) ab = 'cha';
      const prof = proficientWith(w) || (it.pact && has('pactBlade'));
      const bonus = ib(it);
      const hit = mods[ab] + (prof ? pb : 0) + bonus + (ranged ? rangedAtk : 0) + sumEff('attack', ranged ? 'ranged' : 'melee') + sumEff('attack', 'all');
      let die = w.dmg;
      if (monkWeapon && maDie && dieAvg(maDie) > dieAvg(die)) die = maDie;
      const dmgMod = mods[ab] + bonus + sumEff('damage', ranged ? 'ranged' : 'melee') + sumEff('damage', 'all');
      const notes = [];
      if (rage && ab === 'str' && !ranged) notes.push(`+${rage.value.replace('+', '')} while raging`);
      if (props.length) notes.push(props.map(titleCase).join(', '));
      if (w.range && !ranged) notes.push(`Thrown ${w.range} ft`);
      const mastered = (ch.masteries || []).includes(w.id) && masteryMax > 0;
      attacks.push({
        id: it.uid, name: w.name, kind: 'weapon', ability: ab, hit, prof, equipped: !!it.equipped,
        damage: die + (dmgMod ? sign(dmgMod) : ''), dmgDice: die, dmgMod, type: w.type, versatile: w.versatile ? w.versatile + (dmgMod ? sign(dmgMod) : '') : null,
        range: ranged ? (w.range ? w.range + ' ft' : '') : props.includes('reach') ? '10 ft' : '5 ft', notes, mastery: mastered ? w.mastery : null, crit: critRange,
      });
    }
    // Unarmed strike
    {
      const ab = martialArts && mods.dex > mods.str ? 'dex' : 'str';
      const die = martialArts && maDie ? maDie : '1';
      attacks.push({ id: '_unarmed', name: 'Unarmed Strike', kind: 'unarmed', ability: ab, hit: mods[ab] + pb, prof: true, equipped: true,
        damage: die === '1' ? String(Math.max(1, 1 + mods[ab])) : die + sign(mods[ab]), dmgDice: die, dmgMod: mods[ab], type: 'bludgeoning', range: '5 ft',
        notes: ['Or Grapple / Shove (Str or Dex save DC ' + (8 + mods.str + pb) + ')'], crit: critRange });
    }

    // ---- Actions
    const actions = { action: [], bonus: [], reaction: [], other: [] };
    for (const f of ctx.features) if (f.act && actions[f.act]) actions[f.act].push({ name: f.name, desc: f.desc, res: f.res, source: f.source, roll: f.roll, breath: f.breath, custom: f.custom });
    // spells with casting times
    for (const s of spellsOut) {
      const t = s.time === 'action' ? 'action' : s.time === 'bonus' ? 'bonus' : s.time === 'reaction' ? 'reaction' : null;
      if (t && !s.missing) actions[t].push({ spell: true, id: s.id, cls: s.cls, name: s.name, level: s.level, desc: s.desc, source: s.source });
    }
    const breathFeat = ctx.features.find((f) => f.breath);
    if (breathFeat) {
      const opt = eff.find((e) => e.breath);
      const dice = L >= 17 ? '4d10' : L >= 11 ? '3d10' : L >= 5 ? '2d10' : '1d10';
      breathFeat.desc += ` → Now: ${dice} ${opt ? opt.breath : ''}, DC ${8 + mods.con + pb}.`;
      const a = actions.action.find((x) => x.breath); if (a) a.desc = breathFeat.desc;
    }

    // ---- Pending choices
    const pending = [];
    for (const c of ctx.choices) {
      const v = c.value;
      let done;
      if (c.def.type === 'asi') done = v && Object.values(v).reduce((s, x) => s + x, 0) === 2;
      else if (c.def.type === 'asiOrFeat') done = !!(v && (v.feat || (v.abilities && Object.values(v.abilities).reduce((s, x) => s + x, 0) === 2)));
      else if (c.def.type === 'subclass') done = !!v;
      else done = v !== undefined && v !== null && (Array.isArray(v) ? v.length >= c.n : true);
      if (!done) pending.push(c);
    }
    for (const k of casting) {
      if (k.cantrips.length < k.cantripsMax) pending.push({ key: 'spells:' + k.cls + ':c', def: { type: 'spells', label: `${k.name} cantrips` }, n: k.cantripsMax - k.cantrips.length, cls: k.cls });
      if (k.prepared.length < k.preparedMax) pending.push({ key: 'spells:' + k.cls + ':p', def: { type: 'spells', label: `${k.name} prepared spells` }, n: k.preparedMax - k.prepared.length, cls: k.cls });
    }
    if (masteryMax && (ch.masteries || []).length < masteryMax) pending.push({ key: 'masteries', def: { type: 'masteries', label: 'Weapon Mastery' }, n: masteryMax - (ch.masteries || []).length });

    const hpCurrent = ch.hp.current == null ? hpMax : Math.min(ch.hp.current, hpMax);

    return {
      ch, total, level: L, pb, scores, mods, breakdown, saves, skills, ac, acSource: best.label, acOptions, armorWarning,
      speed, darkvision, resist, initiative, hpMax, hpCurrent, tempHp: ch.hp.temp || 0, hitDice,
      passive: { perception: 10 + skills.perception.total + sumEff('passive', 'perception'), investigation: 10 + skills.investigation.total + sumEff('passive', 'investigation'), insight: 10 + skills.insight.total + sumEff('passive', 'insight') },
      prof: { armor: [...armorProf], weapons: [...weaponProf], tools: [...tools], skills: [...skillProf], expertise: [...expertise] },
      classes: cls, species: sp, background: DB.idx.backgrounds[ch.background],
      features: ctx.features, choices: ctx.choices, pending, resources, columns,
      casting, slots, slotMaxLevel, pact, spells: spellsOut, attacks, actions, masteryMax, critRange, heavyArmor: heavy,
      immune, vulnerable, conditionImmune, senses, speeds, languages, reminders,
      manual: manualTracking(ctx.features, ch), problems: rulesCheck(ch, cls), profile: rulesProfile(ch),
    };
  }

  // Never pretend: list every feature or item whose mechanics aren't fully automated
  // The full definition behind a sheet feature (feats and options are summarised on the sheet), for automation checks
  function withDef(f, def) { try { Object.defineProperty(f, '_def', { value: def, enumerable: false }); } catch (e) {} return f; }
  function manualTracking(features, ch) {
    const LC = window.LibraryCore; if (!LC) return [];
    const out = [];
    for (const f of features) { const a = LC.featureAutomation(f._def || f); f.auto = a.level; if (a.notes.length && a.level !== 'info') out.push({ name: f.name, source: f.source, level: a.level, notes: a.notes }); }
    for (const it of ch.inventory || []) {
      const d = it.ref && DB.items[it.ref]; if (!d || !d._magic) continue;
      const a = LC.automation({ kind: 'magicItem', data: d });
      if (a.notes.length) out.push({ name: it.name || d.name, source: 'Item', level: a.level, notes: a.notes });
      if ((d.spells || []).length) out.push({ name: it.name || d.name, source: 'Item', level: 'partial', notes: ['casting its spells (and spending charges) is done by hand'] });
    }
    return out;
  }

  // Rule-mix checks: content from a ruleset this character doesn't use, or incompatible combinations
  function rulesCheck(ch, cls) {
    const ok = rulesetsFor(ch); const out = [];
    const fits = (x) => !x || ok.includes(rulesOf(x)) || ((x._lib && x._lib.compatible) || []).some((r) => ok.includes(r));
    const label = (x) => `${x.name} (${rulesOf(x)})`;
    const rs = ch.ruleset || '2024';
    for (const c of cls) {
      if (c.def && !fits(c.def)) out.push(`${label(c.def)} doesn't fit this character's ${rs} rules.`);
      const sub = c.def && (c.def.subclasses || []).find((x) => x.id === c.subclass);
      if (sub && !fits(sub)) out.push(`${label(sub)} doesn't fit this character's ${rs} rules.`);
      if (sub && c.def && rulesOf(sub) !== rulesOf(c.def) && !((sub._lib && sub._lib.compatible) || []).includes(rulesOf(c.def)))
        out.push(`${sub.name} is a ${rulesOf(sub)} subclass on a ${rulesOf(c.def)} class and isn't marked as compatible.`);
    }
    const sp = DB.idx.species[ch.species]; const bg = DB.idx.backgrounds[ch.background];
    if (sp && !fits(sp)) out.push(`${label(sp)} doesn't fit this character's ${rs} rules.`);
    if (bg && !fits(bg)) out.push(`${label(bg)} doesn't fit this character's ${rs} rules.`);
    const spAbil = sp && (sp.features || []).some((f) => (f.effects || []).some((e) => e.abilities)) && rulesOf(sp) === '2014';
    if (spAbil && Object.values(ch.bgAsi || {}).some(Boolean)) out.push('Ability increases come from both a 2014 species and a background. Use one or the other.');
    return out;
  }

  function dieAvg(d) { const m = String(d).match(/(\d*)d(\d+)/); if (!m) return Number(d) || 0; return (Number(m[1] || 1) * (Number(m[2]) + 1)) / 2; }
  function titleCase(s) { return String(s).replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()); }

  function decorateSpell(s, L, mods) {
    if (s.dmg) {
      let d = s.dmg.replace('mod', String(mods[s.castAbility] || 0));
      if (s.scale === 'cantrip') {
        const mult = L >= 17 ? 4 : L >= 11 ? 3 : L >= 5 ? 2 : 1;
        d = d.replace(/(\d*)d(\d+)/, (_, n, f) => (Number(n || 1) * mult) + 'd' + f);
      }
      if (s.scale === 'beams') {
        const beams = L >= 17 ? 4 : L >= 11 ? 3 : L >= 5 ? 2 : 1;
        s.beams = beams;
      }
      s.dmgNow = d;
    }
    if (s.heal) s.healNow = s.heal + (s.healNoMod ? '' : sign(mods[s.castAbility] || 0));
  }

  // Spells a caster class may choose from
  function spellOptions(k, level, ch) {
    return DB.spells.filter((s) => offered(s, ch) && (level === 0 ? s.level === 0 : s.level >= 1 && s.level <= k.maxSpellLevel) && (s.classes || []).some((c) => k.lists.includes(c)))
      .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  }

  // Check feat prerequisites
  function featAllowed(feat, sheet) {
    const p = feat.prereq; if (!p) return true;
    if (p.level && sheet.total < p.level) return false;
    if (p.feat && !sheet.features.some((f) => f.feat && (f.name === ((DB.idx.feats[p.feat] || {}).name)))) return false;
    if (p.class && !sheet.classes.some((c) => [].concat(p.class).includes(c.id))) return false;
    if (p.spellcasting && !(sheet.casting.length || sheet.spells.length)) return false;
    if (p.proficiency && ![].concat(p.proficiency).every((x) => sheet.prof.armor.includes(x) || sheet.prof.weapons.includes(x) || sheet.prof.tools.includes(x))) return false;
    if (p.species && ![].concat(p.species).includes(sheet.ch.species)) return false;
    if (p.abilities) {
      const checks = Object.entries(p.abilities).map(([a, v]) => sheet.scores[a] >= v);
      if (p.any ? !checks.some(Boolean) : !checks.every(Boolean)) return false;
    }
    return true;
  }

  // Multiclass prerequisite: primary ability 13+ in current classes and new class
  function multiclassOk(ch, sheet, clsId) {
    const need = (id) => { const d = DB.idx.classes[id]; if (!d) return true; const p = d.primary || []; return d.primaryAny || p.length <= 1 ? p.every((a) => sheet.scores[a] >= 13) : p.every((a) => sheet.scores[a] >= 13); };
    const current = classLevels(ch).map((c) => c.id);
    if (current.includes(clsId)) return { ok: true };
    const bad = [...current, clsId].filter((id) => !need(id));
    return { ok: bad.length === 0, bad };
  }

  // Dice rolling
  function roll(expr) {
    // supports "2d6+3", "1d20+5", "3×(1d4+1)"
    const parts = []; let total = 0;
    const clean = String(expr).replace(/\s/g, '').replace(/^(\d+)×\((.+)\)$/, (_, n, inner) => Array(Number(n)).fill(inner).join('+'));
    const re = /([+-]?)(\d*)d(\d+)|([+-]?)(\d+)/g; let m;
    while ((m = re.exec(clean))) {
      if (m[3]) { const n = Number(m[2] || 1), f = Number(m[3]), s = m[1] === '-' ? -1 : 1; const rs = []; for (let i = 0; i < n; i++) rs.push(1 + Math.floor(Math.random() * f)); total += s * rs.reduce((a, b) => a + b, 0); parts.push({ dice: `${n}d${f}`, rolls: rs, sign: s }); }
      else if (m[5]) { const s = m[4] === '-' ? -1 : 1; total += s * Number(m[5]); parts.push({ flat: s * Number(m[5]) }); }
    }
    return { total, parts };
  }

  window.Engine = { DB, loadContent, newCharacter, classLevels, walk, compute, spellOptions, featAllowed, multiclassOk, roll, mod, sign, profBonus, slug, titleCase, ABIL, ABIL_NAME, SKILLS, SLOTS,
    rulesOf, rulesetsFor, offered, offer, rulesProfile, setViewResolver, buildDB, withDB, rulesCheck };
})();
