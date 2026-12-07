/* =====================================================================
   Rules Library core — shared by the app and the tests (no DOM here).
     detect()      read a JSON file: the Owlbear content format, older packs, single entries or arrays
     validate()    structure + rules-sense checks with exact paths
     depsOf()      what an entry needs (parent class, feats, spells, option sets, base items…)
     automation()  which mechanics the engine automates and which must be tracked by hand
     diff()        plain-language list of what changed between two versions
     fromEditor()  hand-made form data (the DM's Table Library forms) → engine data
     toPack()      library versions → a content pack the rules engine loads
   ===================================================================== */
(function (root) {
  'use strict';
  const Eng = () => root.Engine;

  const KINDS = ['class', 'subclass', 'classFeature', 'species', 'background', 'feat', 'spell', 'weapon', 'armor', 'gear', 'magicItem', 'option', 'extra'];
  const LIST = { class: 'classes', subclass: 'subclasses', classFeature: 'classFeatures', species: 'species', background: 'backgrounds', feat: 'feats', spell: 'spells',
    weapon: 'weapons', armor: 'armor', gear: 'gear', magicItem: 'magicItems', option: 'optionSets', extra: 'extras' };
  const LABEL = { class: 'Class', subclass: 'Subclass', classFeature: 'Class feature', species: 'Species', background: 'Background', feat: 'Feat', spell: 'Spell',
    weapon: 'Weapon', armor: 'Armor', gear: 'Gear', magicItem: 'Magic item', option: 'Option', extra: 'Sheet extra' };
  const PLURAL = { class: 'Classes', subclass: 'Subclasses', classFeature: 'Class features', species: 'Species', background: 'Backgrounds', feat: 'Feats', spell: 'Spells',
    weapon: 'Weapons', armor: 'Armor', gear: 'Gear', magicItem: 'Magic items', option: 'Options', extra: 'Sheet extras' };
  const SOURCE_KINDS = { srd: 'Official SRD', official: 'Official', 'third-party': 'Third-party', homebrew: 'Homebrew', 'hand-made': 'Hand-made' };
  const ABIL = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
  const DMG = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'];
  const ACTS = ['action', 'bonus', 'reaction', 'other'];
  const CHOICE_TYPES = ['skill', 'expertise', 'ability', 'asi', 'asiOrFeat', 'feat', 'option', 'spell'];
  const RECHARGE = ['short', 'long', 'dawn', 'turn', 'none'];
  const WEAPON_PROPS = ['ammunition', 'finesse', 'heavy', 'light', 'loading', 'range', 'reach', 'thrown', 'two-handed', 'versatile', 'special'];
  const RARITY = ['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact', 'varies'];
  const SRD_SOURCE = { key: 'srd-5.2', name: 'System Reference Document 5.2', kind: 'srd', publisher: 'Wizards of the Coast', license: 'CC-BY-4.0', version: '5.2', rules: '2024',
    url: 'https://dnd.wizards.com/resources/systems-reference-document',
    attribution: 'This work includes material from the System Reference Document 5.2 ("SRD 5.2") by Wizards of the Coast LLC, available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.2 is licensed under the Creative Commons Attribution 4.0 International License.' };

  // Effects the engine automates. Anything else is flagged for manual tracking.
  const EFFECTS = new Set(['skills', 'expertise', 'saves', 'armor', 'weapons', 'tools', 'abilities', 'cap', 'speed', 'noHeavy', 'darkvision', 'resist', 'hpPerLevel', 'cls', 'flat',
    'unarmored', 'unarmoredOnly', 'initProf', 'acArmored', 'rangedAtk', 'critRange', 'jack', 'saveBonus', 'skillBonus', 'cantrips', 'extraLists', 'spells', 'martialArts', 'pactBlade',
    'breath', 'speedCol',
    // added with the Rules Library
    'ac', 'saveAll', 'attack', 'damage', 'spellAttack', 'spellDc', 'setAbility', 'immune', 'vulnerable', 'conditionImmune', 'senses', 'speeds', 'hpMax', 'initiative',
    'passive', 'languages', 'note']);
  const FEATURE_KEYS = new Set(['id', 'level', 'name', 'desc', 'act', 'res', 'effects', 'effectsWhen', 'choices', 'subclass', 'placeholder', 'roll', 'minLevel', 'manual', 'automation',
    'prereq', 'category', 'repeatable', 'resources', 'rules', 'compatible', 'breath', 'attack', 'save', 'damage', 'area', 'range', 'hidden', 'source', 'sub', 'cls', 'class', 'key', '_ord']);
  const TOP_KEYS = {
    class: ['id', 'name', 'hitDie', 'primary', 'primaryAny', 'saves', 'armor', 'weapons', 'tools', 'skills', 'multiclass', 'masteries', 'subclassLevel', 'blurb', 'resources', 'extraResources', 'columns', 'features', 'caster', 'equipment', 'manual', 'automation', 'source', 'desc'],
    subclass: ['id', 'name', 'class', 'blurb', 'desc', 'features', 'resources', 'spells', 'manual', 'automation', 'source', '_ord'],
    classFeature: [...FEATURE_KEYS, 'subclass'],
    species: ['id', 'name', 'size', 'speed', 'blurb', 'desc', 'resources', 'features', 'type', 'languages', 'manual', 'automation', 'source'],
    background: ['id', 'name', 'abilities', 'feat', 'skills', 'tool', 'tools', 'equipment', 'blurb', 'desc', 'choices', 'effects', 'languages', 'manual', 'automation', 'source'],
    feat: ['id', 'name', 'category', 'desc', 'effects', 'choices', 'prereq', 'repeatable', 'resources', 'act', 'res', 'manual', 'automation', 'source', 'limit'],
    spell: ['id', 'name', 'level', 'school', 'time', 'range', 'comp', 'components', 'dur', 'conc', 'ritual', 'classes', 'desc', 'text', 'save', 'atk', 'dmg', 'dmgType', 'damage', 'scale',
      'higher', 'heal', 'healNoMod', 'mageArmor', 'area', 'targets', 'conditions', 'manual', 'automation', 'source', 'tags'],
    weapon: ['id', 'name', 'kind', 'cat', 'dmg', 'type', 'props', 'range', 'versatile', 'mastery', 'weight', 'cost', 'desc', 'source'],
    armor: ['id', 'name', 'kind', 'cat', 'ac', 'dexMax', 'str', 'stealthDis', 'weight', 'cost', 'desc', 'source'],
    gear: ['id', 'name', 'kind', 'cat', 'weight', 'cost', 'desc', 'uses', 'capacity', 'source'],
    magicItem: ['id', 'name', 'kind', 'base', 'type', 'rarity', 'attune', 'bonus', 'effects', 'charges', 'spells', 'features', 'desc', 'cursed', 'weight', 'cost', 'manual', 'automation', 'source',
      'cat', 'dmg', 'props', 'range', 'versatile', 'mastery', 'ac', 'dexMax', 'stealthDis', 'str', 'resources'],
    option: [...FEATURE_KEYS],
    extra: ['_editor'],
  };

  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const slug = (s) => String(s || '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const KEY_RE = /^[a-z0-9][a-z0-9._-]*$/;
  // dice expressions the roller understands: 2d6, 1d8+mod, 2d10+4d6, 3×(1d4+1), 12
  const DICE_RE = /^(?=.*\d)[\s\dd+\-×x*()]+$/i;
  const isDice = (v) => typeof v === 'string' && DICE_RE.test(v.replace(/mod/gi, '0'));
  const engineId = (key, rules) => (rules === '2014' ? key + '@2014' : key);

  // ------------------------------------------------------------------
  // 1. DETECT — any supported file → { format, rules, source, entries, errors, warnings }
  // ------------------------------------------------------------------
  function detect(json, filename = '') {
    const out = { format: 'unknown', rules: '2024', source: null, entries: [], errors: [], warnings: [] };
    if (Array.isArray(json)) {
      out.format = 'list';
      json.forEach((x, i) => { const k = detectKind(x); if (!k) out.errors.push(`[${i}]: can't tell what kind of entry "${(x && x.name) || '?'}" is. Add "kind" or wrap it in the content format.`); else pushEntry(out, k, x, '2024', `[${i}]`); });
    } else if (!isObj(json)) {
      out.errors.push('The file must contain a JSON object or a list.');
    } else if (json.format === 'owlbear-content') {
      out.format = 'owlbear-content';
      if (json.formatVersion && Number(json.formatVersion) > 1) out.warnings.push(`This file is format version ${json.formatVersion}; this app reads version 1. Newer fields may be ignored.`);
      out.rules = String(json.rules || '2024');
      if (!['2014', '2024'].includes(out.rules)) out.errors.push(`rules: must be "2014" or "2024" (got "${json.rules}")`);
      out.source = json.source || null;
      fromContent(out, json.content || {}, out.rules);
    } else if (json._meta || ['spell', 'class', 'race', 'monster', 'item', 'feat', 'background'].some((k) => Array.isArray(json[k]))) {
      out.format = 'foreign';
      out.errors.push('This file uses another app\'s data format, which this importer doesn\'t read. Use the Owlbear content format (see CONTENT-FORMAT.md).');
    } else if (Object.values(LIST).concat(['subclasses', 'classFeatures']).some((k) => Array.isArray(json[k]) && json[k].length && json[k].every(isObj)) || (isObj(json.optionSets) && !json.name)) {
      out.format = 'pack';
      out.rules = String(json.rules || '2024');
      out.source = json.source || null;
      if (json.replaceSrd) out.warnings.push('"replaceSrd" isn\'t used by the library. Disable the built-in entries you don\'t want instead.');
      fromContent(out, json, out.rules);
    } else {
      const k = detectKind(json);
      if (!k) out.errors.push(`Can't tell what kind of entry "${json.name || '?'}" is. Add "kind" or wrap it in the content format.`);
      else { out.format = 'single'; pushEntry(out, k, json, String(json.rules || '2024'), ''); }
    }
    out.source = normSource(out.source, filename, out);
    // duplicates inside the file
    const seen = new Map();
    for (const e of out.entries) {
      const id = [e.kind, e.rules, e.parent, e.key].join('|');
      if (seen.has(id)) out.errors.push(`${e.path}: ${LABEL[e.kind]} "${e.key}" appears twice in this file (also at ${seen.get(id)}).`); else seen.set(id, e.path);
    }
    return out;
  }

  // Guess the kind of a single object from its shape
  function detectKind(x) {
    if (!isObj(x)) return null;
    const k = x.kind || x.type;
    if (k && KINDS.includes(k)) return k;
    if (k === 'weapon' || k === 'armor' || k === 'gear') return k;
    if (x._editor) return 'extra';
    if (x.hitDie && Array.isArray(x.features)) return 'class';
    if (x.rarity || x.attune !== undefined || x.charges) return 'magicItem';
    if (typeof x.class === 'string' && Array.isArray(x.features)) return 'subclass';
    if (typeof x.class === 'string' && x.level !== undefined && x.name) return 'classFeature';
    if (x.school !== undefined && x.level !== undefined) return 'spell';
    if (/^(simple|martial)-(melee|ranged)$/.test(x.cat || '')) return 'weapon';
    if (['light', 'medium', 'heavy', 'shield'].includes(x.cat) && x.ac !== undefined) return 'armor';
    if (Array.isArray(x.abilities) && (x.feat || x.skills)) return 'background';
    if ((x.size || x.speed) && Array.isArray(x.features)) return 'species';
    if (x.category && x.level === undefined) return 'feat';
    return null;
  }

  function fromContent(out, c, rules) {
    let ord = 0;
    for (const cl of c.classes || []) {
      const key = cl.id || slug(cl.name);
      if (!cl.subclassesOnly) { const d = Object.assign({}, cl); delete d.subclasses; delete d.subclassesOnly; pushEntry(out, 'class', d, rules, `classes[${key}]`); }
      (cl.subclasses || []).forEach((sc) => pushEntry(out, 'subclass', Object.assign({ class: key, _ord: ord++ }, sc), rules, `classes[${key}].subclasses[${sc.id || slug(sc.name)}]`));
    }
    (c.subclasses || []).forEach((sc, i) => pushEntry(out, 'subclass', Object.assign({ _ord: ord++ }, sc), rules, `subclasses[${i}]`));
    (c.classFeatures || []).forEach((f, i) => pushEntry(out, 'classFeature', Object.assign({ _ord: i }, f), rules, `classFeatures[${i}]`));
    for (const [list, kind] of [['species', 'species'], ['backgrounds', 'background'], ['feats', 'feat'], ['spells', 'spell'], ['weapons', 'weapon'], ['armor', 'armor'], ['gear', 'gear'], ['magicItems', 'magicItem'], ['extras', 'extra']]) {
      (c[list] || []).forEach((x, i) => { if (x && x._remove) out.warnings.push(`${list}[${i}]: "_remove" isn't used by the library; disable the entry instead.`); else pushEntry(out, kind, x, rules, `${list}[${i}]`); });
    }
    for (const [set, opts] of Object.entries(c.optionSets || {})) (opts || []).forEach((o, i) => pushEntry(out, 'option', Object.assign({ set, _ord: i }, o), rules, `optionSets.${set}[${i}]`));
    for (const k of ['masteryDesc', 'conditions']) if (c[k]) out.warnings.push(`"${k}" isn't stored in the library (the built-in text is used).`);
  }

  function pushEntry(out, kind, x0, rules, path) {
    if (!isObj(x0)) { out.errors.push(`${path}: expected an object.`); return; }
    const x = clone(x0);
    const r = String(x.rules || rules || '2024');
    const compatible = Array.isArray(x.compatible) ? x.compatible.map(String).filter((v) => v !== r) : [];
    delete x.rules; delete x.compatible; delete x._lib;
    let parent = '';
    if (kind === 'subclass') { parent = x.class || x.parent || ''; }
    if (kind === 'classFeature') { parent = x.subclass ? `${x.class}/${x.subclass}` : (x.class || ''); }
    if (kind === 'option') { parent = x.set || x.optionSet || ''; delete x.set; delete x.optionSet; }
    let key = x.id || (kind === 'classFeature' ? slug(x.name) + '-' + (x.level || 0) : slug(x.name));
    if (kind === 'extra' && !x.id && x._editor && x._editor.name) key = slug(x._editor.name);
    if (kind !== 'extra') x.id = key;
    const name = kind === 'extra' ? ((x._editor && x._editor.name) || x.name || key) : (x.name || key);
    out.entries.push({ kind, key, parent, rules: r, compatible, name, data: x, path });
  }

  function normSource(s, filename, out) {
    let src = typeof s === 'string' ? { name: s } : isObj(s) ? Object.assign({}, s) : {};
    if (!src.name) src.name = (filename || 'Imported content').replace(/\.json$/i, '');
    if (!src.key) src.key = slug(src.name) || 'imported';
    if (!src.kind) { src.kind = 'homebrew'; out.warnings.push('No source type given ("kind"); treated as Homebrew.'); }
    if (!SOURCE_KINDS[src.kind]) { out.errors.push(`source.kind must be one of: ${Object.keys(SOURCE_KINDS).join(', ')}.`); }
    if (src.kind === 'srd' && !/cc-by/i.test(src.license || '')) out.warnings.push('SRD content should carry its CC-BY-4.0 license and attribution.');
    if (src.kind === 'third-party' && (!src.publisher || !src.license)) out.warnings.push('Third-party content: add the publisher and license so it is credited correctly.');
    if (src.kind === 'official') out.warnings.push('Official (non-SRD) content: only import material you are licensed to use.');
    src.rules = src.rules || out.rules;
    return src;
  }

  // ------------------------------------------------------------------
  // 2. VALIDATE — { errors: [...], warnings: [...] }, each "path: message"
  // ------------------------------------------------------------------
  function validate(entry) {
    const errors = [], warnings = [];
    const P = `${LABEL[entry.kind] || entry.kind} "${entry.name}"`;
    const err = (p, m) => errors.push(`${P}${p ? ' › ' + p : ''}: ${m}`);
    const warn = (p, m) => warnings.push(`${P}${p ? ' › ' + p : ''}: ${m}`);
    const d = entry.data || {};
    if (!KINDS.includes(entry.kind)) { err('', 'unknown content type'); return { errors, warnings }; }
    if (!KEY_RE.test(entry.key || '')) err('id', `"${entry.key}" must be lowercase letters, numbers and dashes`);
    if (!['2014', '2024'].includes(entry.rules)) err('rules', 'must be 2014 or 2024');
    if (!entry.name || typeof entry.name !== 'string') err('name', 'required');
    if (entry.kind !== 'extra') {
      const allowed = new Set(TOP_KEYS[entry.kind]);
      for (const k of Object.keys(d)) if (!allowed.has(k) && !k.startsWith('_')) warn(k, 'unknown field; it will be kept but not used. Its mechanics must be tracked by hand.');
    }
    const arr20 = (p, a, opt) => { if (a === undefined || a === null) { if (!opt) err(p, 'required'); return; } if (!Array.isArray(a) || a.length !== 20) err(p, 'must be a list of 20 values (levels 1–20)'); };
    const abil = (p, a) => { if (!ABIL.includes(a)) err(p, `"${a}" isn't an ability (use str, dex, con, int, wis, cha)`); };
    const resIds = new Set();
    const checkResources = (list, p) => (list || []).forEach((r, i) => {
      const q = `${p}[${i}]`;
      if (!r || !r.id) return err(q, 'needs an id');
      resIds.add(r.id);
      if (!r.name) warn(q, 'needs a name');
      const u = r.uses;
      if (Array.isArray(u)) { if (u.length !== 20) err(q + '.uses', 'must be 20 values or a word like "prof"'); }
      else if (!(typeof u === 'number' || /^(prof|level|half-level|str|dex|con|int|wis|cha|\d+\*level)$/.test(String(u)))) err(q + '.uses', `"${u}" isn't understood (number, 20 values, prof, level, an ability, or N*level)`);
      if (r.recharge && !RECHARGE.includes(r.recharge)) err(q + '.recharge', `must be one of ${RECHARGE.join(', ')}`);
    });
    const checkFeature = (f, p, levelRequired, ownerRes) => {
      if (!isObj(f)) return err(p, 'must be an object');
      if (!f.name) err(p, 'needs a name');
      if (levelRequired && !(Number.isInteger(f.level) && f.level >= 1 && f.level <= 20)) err(p + '.level', 'must be 1–20');
      if (f.act && !ACTS.includes(f.act)) err(p + '.act', `must be one of ${ACTS.join(', ')}`);
      if (f.res && !ownerRes.has(f.res) && !['subclass', 'classFeature', 'option', 'feat'].includes(entry.kind) && !(entry.kind === 'magicItem' && f.res === 'charges')) warn(p + '.res', `uses resource "${f.res}", which isn't defined in this class`);
      if (f.roll && !isDice(String(f.roll)) && !/\{/.test(String(f.roll))) err(p + '.roll', `"${f.roll}" isn't a dice expression`);
      for (const k of Object.keys(f)) if (!FEATURE_KEYS.has(k)) warn(p + '.' + k, 'unknown field; flagged for manual tracking');
      (f.effects || []).forEach((e, i) => { if (!isObj(e)) return err(`${p}.effects[${i}]`, 'must be an object'); for (const k of Object.keys(e)) if (!EFFECTS.has(k) && !k.startsWith('_')) warn(`${p}.effects[${i}].${k}`, 'unsupported effect; it will be flagged for manual tracking'); });
      const ids = new Set();
      (f.choices || []).forEach((c, i) => {
        const q = `${p}.choices[${i}]`;
        if (!c.id) err(q, 'needs an id'); else if (ids.has(c.id)) err(q, `id "${c.id}" is used twice in this feature`); ids.add(c.id);
        if (!CHOICE_TYPES.includes(c.type)) err(q + '.type', `must be one of ${CHOICE_TYPES.join(', ')}`);
        if (c.type === 'option' && !c.options && !c.optionSet) err(q, 'an option choice needs "options" or "optionSet"');
        if (c.type === 'feat' && !c.category) warn(q, 'a feat choice usually names a category (origin, general, fighting, epic)');
        if (c.type === 'spell' && c.level === undefined) err(q, 'a spell choice needs a level');
        (c.options || []).forEach((o, j) => checkFeature(o, `${q}.options[${j}]`, false, ownerRes));
      });
    };
    switch (entry.kind) {
      case 'class': {
        if (![6, 8, 10, 12].includes(d.hitDie)) err('hitDie', 'must be 6, 8, 10 or 12');
        (d.primary || []).forEach((a, i) => abil(`primary[${i}]`, a));
        if (!Array.isArray(d.saves) || d.saves.length !== 2) warn('saves', 'classes normally have exactly two saving throws'); (d.saves || []).forEach((a, i) => abil(`saves[${i}]`, a));
        if (!d.skills || !Number.isInteger(d.skills.n)) err('skills', 'needs { "n": number, "from": [skills] }');
        checkResources(d.resources, 'resources'); checkResources(d.extraResources, 'extraResources');
        (d.columns || []).forEach((c, i) => { if (!c.id) err(`columns[${i}]`, 'needs an id'); arr20(`columns[${i}].values`, c.values); });
        if (d.masteries) arr20('masteries', d.masteries, true);
        if (!Array.isArray(d.features) || !d.features.length) err('features', 'a class needs its features for levels 1–20');
        (d.features || []).forEach((f, i) => checkFeature(f, `features[${i}] (${f.name || '?'})`, true, resIds));
        const subL = d.subclassLevel;
        if (subL !== undefined && !(Number.isInteger(subL) && subL >= 1 && subL <= 20)) err('subclassLevel', 'must be 1–20');
        if (subL && !(d.features || []).some((f) => f.subclass && f.level === subL)) warn('subclassLevel', `no feature at level ${subL} is marked "subclass": true, so players won't be asked to pick one`);
        if (!(d.features || []).some((f) => f.level === 1)) warn('features', 'nothing at level 1');
        if (d.caster) {
          const k = d.caster;
          abil('caster.ability', k.ability);
          if (!['full', 'half', 'third', 'pact'].includes(k.progression)) err('caster.progression', 'must be full, half, third or pact');
          if (!k.list) err('caster.list', 'which spell list (e.g. "wizard")');
          arr20('caster.prepared', k.prepared); arr20('caster.cantrips', k.cantrips, true);
          if (k.progression === 'pact') { arr20('caster.pactSlots', k.pactSlots); arr20('caster.pactLevel', k.pactLevel); }
        }
        break;
      }
      case 'subclass':
        if (!entry.parent) err('class', 'which class this subclass belongs to');
        checkResources(d.resources, 'resources');
        (d.features || []).forEach((f, i) => checkFeature(f, `features[${i}] (${f.name || '?'})`, true, resIds));
        if (!(d.features || []).length) warn('features', 'no features');
        break;
      case 'classFeature':
        if (!d.class) err('class', 'which class it belongs to');
        checkFeature(d, '', true, resIds);
        break;
      case 'species':
        if (d.size && !/^(Tiny|Small|Medium|Large|Small or Medium)$/.test(d.size)) warn('size', `"${d.size}" isn't a standard size`);
        if (d.speed !== undefined && typeof d.speed !== 'number') err('speed', 'must be a number of feet');
        checkResources(d.resources, 'resources');
        (d.features || []).forEach((f, i) => checkFeature(f, `features[${i}] (${f.name || '?'})`, false, resIds));
        break;
      case 'background':
        if (entry.rules === '2024') {
          if (!Array.isArray(d.abilities) || d.abilities.length !== 3) warn('abilities', '2024 backgrounds list three abilities');
          if (!d.feat) warn('feat', '2024 backgrounds grant an origin feat');
        }
        (d.abilities || []).forEach((a, i) => abil(`abilities[${i}]`, a));
        break;
      case 'feat':
        if (!d.category) warn('category', 'origin, general, fighting or epic (or your own) — decides where the feat can be picked');
        if (d.prereq && !isObj(d.prereq)) err('prereq', 'must be an object');
        if (d.prereq) for (const k of Object.keys(d.prereq)) if (!['level', 'abilities', 'any', 'text', 'feat', 'class', 'spellcasting', 'proficiency', 'species'].includes(k)) warn(`prereq.${k}`, 'not checked automatically');
        checkResources(d.resources, 'resources');
        checkFeature(Object.assign({}, d, { level: 1 }), '', false, resIds);
        break;
      case 'spell':
        if (!(Number.isInteger(d.level) && d.level >= 0 && d.level <= 9)) err('level', 'must be 0 (cantrip) to 9');
        if (!d.school) warn('school', 'missing');
        if (!Array.isArray(d.classes) || !d.classes.length) warn('classes', 'not on any class list, so it can only be granted by features or items');
        if (d.atk && !['melee', 'ranged'].includes(d.atk)) err('atk', 'melee or ranged');
        if (d.save && !ABIL.includes(d.save)) err('save', 'must be an ability');
        if (d.dmg && !isDice(d.dmg)) err('dmg', `"${d.dmg}" isn't a dice expression`);
        if (d.heal && !isDice(d.heal)) err('heal', `"${d.heal}" isn't a dice expression`);
        if (d.dmgType && !DMG.includes(d.dmgType) && !/\//.test(d.dmgType) && d.dmgType !== 'chosen') warn('dmgType', `"${d.dmgType}" isn't a damage type`);
        if (!d.desc && !d.text) warn('desc', 'no rules text');
        break;
      case 'weapon':
        if (!/^(simple|martial)-(melee|ranged)$/.test(d.cat || '')) err('cat', 'simple-melee, simple-ranged, martial-melee or martial-ranged');
        if (!isDice(String(d.dmg || ''))) err('dmg', 'damage dice like 1d8');
        if (d.type && !DMG.includes(d.type)) err('type', 'must be a damage type');
        (d.props || []).forEach((p, i) => { if (!WEAPON_PROPS.includes(p)) warn(`props[${i}]`, `"${p}" isn't a standard property`); });
        if (d.versatile && !isDice(d.versatile)) err('versatile', 'dice like 1d10');
        break;
      case 'armor':
        if (!['light', 'medium', 'heavy', 'shield'].includes(d.cat)) err('cat', 'light, medium, heavy or shield');
        if (typeof d.ac !== 'number') err('ac', 'a number');
        break;
      case 'magicItem':
        if (d.rarity && !RARITY.includes(String(d.rarity).toLowerCase())) warn('rarity', `"${d.rarity}" isn't a standard rarity`);
        if (d.bonus !== undefined && !Number.isInteger(d.bonus)) err('bonus', 'a whole number like 1');
        if (d.charges && !(isObj(d.charges) && Number.isInteger(d.charges.max))) err('charges', 'needs { "max": number, "regain": "1d6+1", "recharge": "dawn" }');
        checkResources(d.resources, 'resources');
        (d.effects || []).forEach((e, i) => { for (const k of Object.keys(e)) if (!EFFECTS.has(k) && !k.startsWith('_')) warn(`effects[${i}].${k}`, 'unsupported effect; flagged for manual tracking'); });
        (d.features || []).forEach((f, i) => checkFeature(f, `features[${i}]`, false, resIds));
        if (!d.base && !d.type) warn('base', 'say what it is: "base": "longsword" (an item id) or "type": "wondrous"');
        break;
      case 'option':
        if (!entry.parent) err('set', 'which option set (e.g. "invocations")');
        checkFeature(d, '', false, resIds);
        break;
      case 'extra':
        if (!isObj(d._editor)) err('', 'sheet extras are made with the library forms');
        break;
    }
    return { errors, warnings };
  }

  // ------------------------------------------------------------------
  // 3. DEPENDENCIES — [{ kind, key, parent?, rules, required, why }]
  // ------------------------------------------------------------------
  function depsOf(entry) {
    const d = entry.data || {}; const out = []; const r = entry.rules;
    const add = (kind, key, required, why, parent) => { if (key && !out.some((x) => x.kind === kind && x.key === key && (x.parent || '') === (parent || ''))) out.push(Object.assign({ kind, key, rules: r, required, why }, parent ? { parent } : {})); };
    const walk = (f) => {
      for (const e of (f && f.effects) || []) for (const s of e.spells || []) add('spell', typeof s === 'string' ? s : s.id, false, 'granted spell');
      for (const c of (f && f.choices) || []) {
        if (c.optionSet) add('option', '*', true, 'option set', c.optionSet);
        for (const o of c.options || []) walk(o);
      }
    };
    switch (entry.kind) {
      case 'subclass': add('class', entry.parent, true, 'parent class'); (d.features || []).forEach(walk); break;
      case 'classFeature': add('class', d.class, true, 'parent class'); if (d.subclass) add('subclass', d.subclass, true, 'parent subclass', d.class); walk(d); break;
      case 'class': (d.features || []).forEach(walk); break;
      case 'species': (d.features || []).forEach(walk); break;
      case 'background': if (d.feat) add('feat', d.feat, true, 'origin feat'); walk(d); break;
      case 'feat':
        walk(d);
        if (d.prereq && d.prereq.feat) add('feat', d.prereq.feat, true, 'prerequisite feat');
        break;
      case 'magicItem':
        if (d.base) add(d.kind === 'armor' || ['light', 'medium', 'heavy', 'shield'].includes(d.cat) ? 'armor' : d.kind === 'gear' ? 'gear' : 'weapon', d.base, false, 'base item');
        for (const s of d.spells || []) add('spell', s.id || s, false, 'spell cast from the item');
        walk(d); (d.features || []).forEach(walk);
        break;
      case 'option': walk(d); break;
    }
    return out;
  }

  // ------------------------------------------------------------------
  // 4. AUTOMATION — never pretend: anything not automated is flagged
  //    level: full (all mechanics automated) · partial · manual · info (no mechanics found)
  // ------------------------------------------------------------------
  const MECH_PATTERNS = [
    [/\b\d*d\d+\b/i, 'dice in the text', (f) => f.roll || f.res || f.damage || f.attack || hasEffect(f, ['hpPerLevel', 'breath', 'martialArts'])],
    [/\b(advantage|disadvantage)\b/i, 'advantage/disadvantage', () => false],
    [/\bresistan(ce|t)\b/i, 'resistance', (f) => hasEffect(f, ['resist'])],
    [/\bimmun(e|ity)\b/i, 'immunity', (f) => hasEffect(f, ['immune', 'conditionImmune'])],
    [/\b(once per|per (short|long) rest|regain (all )?(expended )?uses|number of times equal)\b/i, 'limited uses', (f) => !!f.res],
    [/\+\d+ bonus to\b|bonus to (your )?(ac|armor class|attack|damage|saving throws?)\b/i, 'a bonus to rolls', (f) => hasEffect(f, ['ac', 'acArmored', 'attack', 'damage', 'saveAll', 'saveBonus', 'rangedAtk', 'spellAttack', 'spellDc'])],
    [/\b(speed increases|walking speed|fly(ing)? speed|swim(ming)? speed|climb(ing)? speed)\b/i, 'speed', (f) => hasEffect(f, ['speed', 'speeds', 'speedCol'])],
    [/\b(proficiency (in|with)|you gain proficiency)\b/i, 'proficiencies', (f) => hasEffect(f, ['skills', 'saves', 'armor', 'weapons', 'tools', 'expertise']) || (f.choices || []).length],
  ];
  function hasEffect(f, keys) { return (f.effects || []).some((e) => keys.some((k) => e[k] !== undefined)); }
  function featureAutomation(f) {
    if (!f || typeof f !== 'object') return { level: 'info', notes: [] };
    if (f._auto) return f._auto;
    const notes = [];
    const unknown = Object.keys(f).filter((k) => !FEATURE_KEYS.has(k) && !k.startsWith('_') && !['title', 'label', 'type'].includes(k));
    for (const k of unknown) notes.push(`"${k}" isn't automated`);
    for (const e of f.effects || []) for (const k of Object.keys(e)) if (!EFFECTS.has(k) && !k.startsWith('_')) notes.push(`effect "${k}" isn't automated`);
    for (const e of f.effects || []) if (e.note) notes.push(String(e.note));
    const manual = Array.isArray(f.manual) ? f.manual : f.manual ? [f.manual] : [];
    for (const m of manual) notes.push(String(m));
    const structured = !!(f.act || f.res || (f.effects || []).length || (f.choices || []).length || f.roll || f.subclass || f.breath || f.attack || f.damage);
    if (f.automation !== 'full') {
      const text = String(f.desc || '');
      for (const [re, what, covered] of MECH_PATTERNS) if (re.test(text) && !covered(f)) notes.push(`${what} in the description ${what === 'advantage/disadvantage' ? 'is a reminder only' : 'isn\'t automated'}`);
    }
    const uniq = [...new Set(notes)];
    let level;
    if (f.subclass || f.placeholder) level = 'info';
    else if (!uniq.length) level = structured ? 'full' : 'info';
    else level = structured ? 'partial' : 'manual';
    const res = { level, notes: uniq };
    try { Object.defineProperty(f, '_auto', { value: res, enumerable: false, configurable: true }); } catch (e) { /* frozen */ }
    return res;
  }
  // Whole entry: summary across its features (or the entry itself)
  function automation(entry) {
    const d = entry.data || {};
    let feats = [];
    if (['class', 'subclass', 'species'].includes(entry.kind)) feats = (d.features || []).map((f) => ({ name: f.name, level: f.level, a: featureAutomation(f) }));
    else if (entry.kind === 'background') {
      const notes = [];
      const unknown = Object.keys(d).filter((k) => !TOP_KEYS.background.includes(k) && !k.startsWith('_'));
      unknown.forEach((k) => notes.push(`"${k}" isn't automated`));
      if (d.equipment) notes.push('starting equipment is added to the inventory by hand');
      if (d.manual) notes.push(...[].concat(d.manual));
      for (const e of d.effects || []) for (const k of Object.keys(e)) if (!EFFECTS.has(k)) notes.push(`effect "${k}" isn't automated`);
      return { level: notes.length ? 'partial' : 'full', notes, counts: {} };
    } else if (['classFeature', 'feat', 'option'].includes(entry.kind)) {
      feats = [{ name: d.name, a: featureAutomation(Object.assign({}, d)) }];
    } else if (entry.kind === 'magicItem') {
      // item fields the engine handles (base item, +X, attunement, charges, features) aren't flagged; the rest is judged like a feature
      const own = {}; for (const [k, v] of Object.entries(d)) if (!TOP_KEYS.magicItem.includes(k) || ['name', 'desc', 'effects', 'manual', 'automation'].includes(k)) own[k] = v;
      const extra = [];
      if ((d.spells || []).length) extra.push('casting its spells (and spending charges for them) is done by hand');
      if (d.cursed) extra.push('its curse is tracked by hand');
      if (d.charges && d.charges.regain) extra.push(`it regains ${d.charges.regain} charges at ${d.charges.recharge || 'dawn'}; the app refills them all on a Long Rest, so set the count by hand`);
      const a0 = featureAutomation(own);
      const structured = (d.effects || []).length || d.bonus || d.base || d.charges || (d.features || []).length;
      const notes0 = a0.notes.concat(extra);
      feats = [{ name: d.name, a: { level: notes0.length ? (structured ? 'partial' : 'manual') : structured ? 'full' : 'info', notes: notes0 } }]
        .concat((d.features || []).map((f) => ({ name: f.name, a: featureAutomation(f) })));
    } else if (entry.kind === 'spell') {
      const notes = []; if (d.manual) notes.push(...[].concat(d.manual));
      const unknown = Object.keys(d).filter((k) => !TOP_KEYS.spell.includes(k) && !k.startsWith('_'));
      unknown.forEach((k) => notes.push(`"${k}" isn't automated`));
      const text = String(d.desc || d.text || '');
      if (/\b\d*d\d+\b/.test(text) && !d.dmg && !d.heal && d.automation !== 'full') notes.push('dice in the description aren\'t rolled automatically');
      if (d.conditions && d.conditions.length) notes.push('conditions it applies are reminders');
      return { level: notes.length ? (d.dmg || d.heal || d.save || d.atk ? 'partial' : 'manual') : (d.dmg || d.heal || d.save || d.atk ? 'full' : 'info'), notes, counts: {} };
    } else if (['weapon', 'armor', 'gear'].includes(entry.kind)) {
      const unknown = Object.keys(d).filter((k) => !TOP_KEYS[entry.kind].includes(k) && !k.startsWith('_'));
      return { level: unknown.length ? 'partial' : 'full', notes: unknown.map((k) => `"${k}" isn't automated`), counts: {} };
    } else return { level: 'info', notes: [], counts: {} };
    const counts = { full: 0, partial: 0, manual: 0, info: 0 };
    const notes = [];
    for (const f of feats) { counts[f.a.level]++; for (const n of f.a.notes) notes.push(`${f.name}${f.level ? ' (Lv ' + f.level + ')' : ''}: ${n}`); }
    const level = counts.manual || counts.partial ? (counts.full ? 'partial' : counts.manual >= counts.partial ? 'manual' : 'partial') : counts.full ? 'full' : 'info';
    return { level, notes: notes.slice(0, 60), counts };
  }

  // ------------------------------------------------------------------
  // 5. DIFF — plain-language changes between two versions of an entry
  // ------------------------------------------------------------------
  function canon(x) {
    if (Array.isArray(x)) return '[' + x.map(canon).join(',') + ']';
    if (x && typeof x === 'object') return '{' + Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canon(x[k])).join(',') + '}';
    return JSON.stringify(x === undefined ? null : x);
  }
  function diff(kind, a, b) {
    const out = []; a = a || {}; b = b || {};
    if (a._editor || b._editor) { a = a._editor ? fromEditor(kind, a._editor, 'x') || a._editor : a; b = b._editor ? fromEditor(kind, b._editor, 'x') || b._editor : b; }
    const show = (v) => (v === undefined || v === null || v === '' ? '—' : Array.isArray(v) ? (v.length ? v.join(', ') : '—') : typeof v === 'object' ? 'changed' : String(v));
    const same = (x, y) => canon(x) === canon(y);   // key order doesn't matter (the database reorders keys)
    const NAMES = { hitDie: 'Hit die', primary: 'Primary ability', saves: 'Saving throws', subclassLevel: 'Subclass level', level: 'Level', school: 'School', time: 'Casting time',
      range: 'Range', comp: 'Components', dur: 'Duration', conc: 'Concentration', ritual: 'Ritual', classes: 'Class lists', dmg: 'Damage', dmgType: 'Damage type', save: 'Saving throw',
      atk: 'Attack', heal: 'Healing', higher: 'At higher levels', size: 'Size', speed: 'Speed', category: 'Category', repeatable: 'Repeatable', abilities: 'Abilities', feat: 'Origin feat',
      skills: 'Skills', tool: 'Tool', cat: 'Category', type: 'Damage type', props: 'Properties', versatile: 'Versatile', mastery: 'Mastery', ac: 'AC', dexMax: 'Max Dex', rarity: 'Rarity',
      attune: 'Attunement', bonus: 'Bonus', name: 'Name', act: 'When used', res: 'Resource', roll: 'Dice', armor: 'Armor training', weapons: 'Weapon training' };
    for (const k of Object.keys(NAMES)) {
      if (['features', 'resources', 'desc', 'text'].includes(k)) continue;
      if (!same(a[k], b[k]) && (typeof a[k] !== 'object' || Array.isArray(a[k]) || a[k] == null) && (typeof b[k] !== 'object' || Array.isArray(b[k]) || b[k] == null)) out.push(`${NAMES[k]}: ${show(a[k])} → ${show(b[k])}`);
      else if (!same(a[k], b[k])) out.push(`${NAMES[k]} changed`);
    }
    if (!same(a.desc || a.text, b.desc || b.text)) out.push('Description text changed');
    if (!same(a.effects, b.effects)) out.push('Automatic effects changed');
    if (!same(a.choices, b.choices)) out.push('Player choices changed');
    if (!same(a.caster, b.caster)) out.push('Spellcasting progression changed');
    if (!same(a.masteries, b.masteries)) out.push('Weapon Mastery progression changed');
    if (!same(a.prereq, b.prereq)) out.push(`Prerequisite: ${a.prereq ? a.prereq.text || 'changed' : '—'} → ${b.prereq ? b.prereq.text || 'changed' : '—'}`);
    if (!same(a.charges, b.charges)) out.push('Charges changed');
    // features matched by level + name
    const fk = (f) => `${f.level || 0}|${f.name}`;
    const fa = new Map((a.features || []).map((f) => [fk(f), f])); const fb = new Map((b.features || []).map((f) => [fk(f), f]));
    for (const [k, f] of fb) if (!fa.has(k)) out.push(`${f.level ? 'Level ' + f.level + ': ' : ''}${f.name} added`);
    for (const [k, f] of fa) if (!fb.has(k)) out.push(`${f.level ? 'Level ' + f.level + ': ' : ''}${f.name} removed`);
    for (const [k, f] of fb) {
      const o = fa.get(k); if (!o || same(o, f)) continue;
      const bits = [];
      if (!same(o.desc, f.desc)) bits.push('text');
      if (!same(o.effects, f.effects)) bits.push('effects');
      if (!same(o.choices, f.choices)) bits.push('choices');
      if (o.act !== f.act) bits.push(`when used ${show(o.act)} → ${show(f.act)}`);
      if (o.roll !== f.roll) bits.push(`dice ${show(o.roll)} → ${show(f.roll)}`);
      if (o.res !== f.res) bits.push('resource');
      out.push(`${f.level ? 'Level ' + f.level + ': ' : ''}${f.name} changed (${bits.join(', ') || 'details'})`);
    }
    // resources matched by id
    const ra = new Map((a.resources || []).map((r) => [r.id, r])); const rb = new Map((b.resources || []).map((r) => [r.id, r]));
    for (const [id, r] of rb) {
      const o = ra.get(id);
      if (!o) { out.push(`${r.name}: new resource`); continue; }
      if (!same(o.uses, r.uses)) {
        if (Array.isArray(o.uses) && Array.isArray(r.uses)) { const lv = r.uses.findIndex((v, i) => v !== o.uses[i]); out.push(`${r.name} uses at level ${lv + 1}: ${o.uses[lv]} → ${r.uses[lv]}${r.uses.filter((v, i) => v !== o.uses[i]).length > 1 ? ' (and other levels)' : ''}`); }
        else out.push(`${r.name} uses: ${show(o.uses)} → ${show(r.uses)}`);
      }
      if (o.recharge !== r.recharge) out.push(`${r.name} recharge: ${show(o.recharge)} → ${show(r.recharge)}`);
    }
    for (const [id, r] of ra) if (!rb.has(id)) out.push(`${r.name}: resource removed`);
    if (kind === 'extra' && !out.length && !same(a, b)) out.push('Details changed');
    if (!out.length && !same(a, b)) out.push('Minor data changes');
    return out;
  }

  // ------------------------------------------------------------------
  // 6. HAND-MADE FORMS → engine data (moved here from the Table Library)
  // ------------------------------------------------------------------
  const ARR20 = (m) => { const a = []; let v = 0; for (let l = 1; l <= 20; l++) { if (m[l] !== undefined) v = m[l]; a.push(v); } return a; };
  const CASTER_TABLES = () => {
    const src = (id) => (((root.SRD_CONTENT || {}).classes || []).find((c) => c.id === id) || {}).caster || {};
    const pick = (c) => ({ cantrips: c.cantrips, prepared: c.prepared, pactSlots: c.pactSlots, pactLevel: c.pactLevel });
    return { full: pick(src('cleric')), half: pick(src('paladin')), pact: pick(src('warlock')),
      third: { cantrips: ARR20({ 3: 2, 10: 3 }), prepared: [0, 0, 3, 4, 4, 4, 5, 6, 6, 7, 8, 8, 9, 10, 10, 11, 11, 11, 12, 13] } };
  };
  function editorFeatures(e, id, levelCap) {
    const resources = []; const feats = [];
    (e.features || []).forEach((f, i) => {
      if (!f || !String(f.name || '').trim()) return;
      const lvl = Math.max(1, Math.min(levelCap, Number(f.level) || 1));
      const out = { level: lvl, name: String(f.name).trim().slice(0, 60), desc: f.desc || '' };
      if (ACTS.includes(f.act)) out.act = f.act;
      const dice = String(f.dice || '').replace(/\s+/g, ''); if (/^\d*d\d+([+-]\d+)?$/i.test(dice)) out.roll = dice;
      if (f.uses) { const rid = id + '-r' + i; const u = /^\d+$/.test(f.uses) ? Number(f.uses) : f.uses; resources.push({ id: rid, name: out.name, uses: u, recharge: f.recharge === 'short' ? 'short' : 'long', from: lvl }); out.res = rid; }
      feats.push(out);
    });
    return { feats, resources };
  }
  // kind: class | subclass | species (others stay as editor data). id: the engine id to give it.
  function fromEditor(kind, e, id) {
    const E = Eng(); if (!E || !e) return null;
    const ABN = E.ABIL_NAME; const AB = E.ABIL;
    if (kind === 'class' || e.type === 'class') {
      const { feats, resources } = editorFeatures(e, id, 20);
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
      if (prog) def.caster = Object.assign({ ability: ['int', 'wis', 'cha'].includes(e.castAbility) ? e.castAbility : 'int', progression: prog, list: e.spellList || 'wizard' }, CASTER_TABLES()[prog]);
      return def;
    }
    if (kind === 'subclass' || e.type === 'subclass') {
      const { feats, resources } = editorFeatures(e, id, 20);
      return { class: e.parent, id, name: e.name, library: true, blurb: e.blurb || '', features: feats.sort((a, b) => a.level - b.level), resources };
    }
    if (kind === 'species' || e.type === 'species') {
      const { feats, resources } = editorFeatures(e, id, 20);
      const dv = Number(e.darkvision) || 0; const pre = [];
      if (dv) pre.push({ level: 1, name: 'Darkvision', desc: dv + ' ft.', effects: [{ darkvision: dv }] });
      if (e.resist) pre.push({ level: 1, name: E.titleCase(e.resist) + ' Resistance', desc: 'Resistance to ' + E.titleCase(e.resist) + ' damage.', effects: [{ resist: [e.resist] }] });
      return { id, name: e.name, library: true, size: e.size || 'Medium', speed: Number(e.speed) || 30, blurb: e.blurb || '', resources, features: pre.concat(feats.sort((a, b) => a.level - b.level)) };
    }
    return null;
  }

  // ------------------------------------------------------------------
  // 7. LIBRARY → ENGINE PACK
  //   rows: [{ item (manifest entry), version, data }]
  //   Each object gets a hidden _lib tag the app uses for versions, rulesets and sources.
  // ------------------------------------------------------------------
  function toPack(rows) {
    const pack = { classes: [], subclasses: [], classFeatures: [], species: [], backgrounds: [], feats: [], spells: [], weapons: [], armor: [], gear: [], magicItems: [], optionSets: {}, extras: [] };
    // which engine ids exist per kind (for resolving 2014 references)
    const avail = {}; for (const k of KINDS) avail[k] = new Set();
    for (const r of rows) avail[r.item.kind].add(engineId(r.item.key, r.item.rules));
    const ref = (kind, key, rules) => { if (!key) return key; if (rules === '2014' && avail[kind] && avail[kind].has(key + '@2014')) return key + '@2014'; return key; };
    const tag = (o, r) => { o._lib = { item: r.item.id, v: r.version, kind: r.item.kind, key: r.item.key, rules: r.item.rules, compatible: r.item.compatible || [], sourceId: r.item.sourceId || null, scope: r.item.scope || 'site', campaignId: r.item.campaignId || null, enabled: r.item.enabled !== false, current: r.item.current || r.version, rulesAssumed: !!r.item.rulesAssumed }; if (r.item.enabled === false) o.hidden = true; return o; };
    const fixSpells = (f, rules) => { for (const e of (f && f.effects) || []) if (e.spells) e.spells = e.spells.map((s) => (typeof s === 'string' ? ref('spell', s, rules) : Object.assign({}, s, { id: ref('spell', s.id, rules) }))); for (const c of (f && f.choices) || []) { if (c.optionSet && rules === '2014') c.optionSet = c.optionSet + '@2014'; for (const o of c.options || []) fixSpells(o, rules); } };
    for (const r of rows) {
      const it = r.item; const rules = it.rules; const id = engineId(it.key, rules);
      let d = r.data && r.data._editor ? (it.kind === 'extra' ? Object.assign({ id: it.id, lib: it.id }, clone(r.data._editor)) : fromEditor(it.kind, r.data._editor, id)) : clone(r.data || {});
      if (!d) continue;
      if (it.kind !== 'extra') d.id = id;
      switch (it.kind) {
        case 'class': (d.features || []).forEach((f) => fixSpells(f, rules)); d.subclasses = []; pack.classes.push(tag(d, r)); break;
        case 'subclass': d.class = ref('class', it.parent || d.class, rules); (d.features || []).forEach((f) => fixSpells(f, rules)); pack.subclasses.push(tag(d, r)); break;
        case 'classFeature': d.class = ref('class', d.class, rules); if (d.subclass) d.subclass = ref('subclass', d.subclass, rules); fixSpells(d, rules); pack.classFeatures.push(tag(d, r)); break;
        case 'background': if (d.feat) d.feat = ref('feat', d.feat, rules); pack.backgrounds.push(tag(d, r)); break;
        case 'species': (d.features || []).forEach((f) => fixSpells(f, rules)); pack.species.push(tag(d, r)); break;
        case 'feat': fixSpells(d, rules); pack.feats.push(tag(d, r)); break;
        case 'option': { const set = rules === '2014' ? it.parent + '@2014' : it.parent; fixSpells(d, rules); (pack.optionSets[set] = pack.optionSets[set] || []).push(tag(d, r)); break; }
        case 'magicItem': if (d.base) d.base = ref(d.kind === 'armor' ? 'armor' : d.kind === 'gear' ? 'gear' : 'weapon', d.base, rules); pack.magicItems.push(tag(d, r)); break;
        case 'extra': pack.extras.push(tag(d, r)); break;
        default: pack[LIST[it.kind]].push(tag(d, r));
      }
    }
    const byOrd = (a, b) => (a._ord ?? 1e9) - (b._ord ?? 1e9) || String(a.name).localeCompare(String(b.name));
    pack.subclasses.sort(byOrd); pack.classFeatures.sort(byOrd);
    for (const k of Object.keys(pack.optionSets)) pack.optionSets[k].sort(byOrd);
    return pack;
  }

  // A built-in or older pack → import entries (used for seeding the SRD and "Import into library")
  function packToImport(pack, source, filename) {
    const env = { format: 'owlbear-content', formatVersion: 1, rules: (source && source.rules) || '2024', source, content: pack };
    return detect(env, filename || (source && source.name) || 'pack');
  }

  // Everything an import needs per entry, ready for the server: deps + automation
  function prepare(det) {
    const entries = det.entries.map((e) => {
      const v = validate(e);
      return Object.assign({}, e, { deps: depsOf(e), automation: automation(e), errors: v.errors, warnings: v.warnings });
    });
    return { format: det.format, rules: det.rules, source: det.source, fileErrors: det.errors, fileWarnings: det.warnings, entries };
  }

  root.LibraryCore = { KINDS, LIST, LABEL, PLURAL, SOURCE_KINDS, SRD_SOURCE, EFFECTS, detect, detectKind, validate, depsOf, automation, featureAutomation, diff, fromEditor,
    toPack, packToImport, prepare, engineId, slug, isDice };
})(typeof window !== 'undefined' ? window : globalThis);
