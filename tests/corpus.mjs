// A deterministic set of characters covering every class, many levels, subclasses, multiclassing,
// feats, spells, equipment, a custom content pack and custom sheet entries.
// Used to prove that character calculations are identical before and after a change.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Load data-srd.js + engine.js from a project folder into a fresh sandbox (so two versions can be compared)
export function loadEngine(dir, extraFiles = []) {
  const sandbox = { window: {}, console, crypto: globalThis.crypto };
  sandbox.globalThis = sandbox; vm.createContext(sandbox);
  for (const f of ['js/data-srd.js', ...extraFiles, 'js/engine.js']) vm.runInContext(readFileSync(`${dir}/${f}`, 'utf8'), sandbox, { filename: f });
  return sandbox.window;
}

// A small hand-written pack in the engine format: a custom class with a subclass, a species and a feat
export const TEST_PACK = {
  classes: [{
    id: 'lib-test-bloodhunter', name: 'Blood Hunter', hitDie: 10, primary: ['dex'], saves: ['str', 'dex'], armor: ['light', 'medium'], weapons: ['simple', 'martial'], tools: [],
    skills: { n: 2, from: ['acrobatics', 'athletics', 'insight', 'investigation', 'survival'] }, subclassLevel: 3,
    resources: [{ id: 'lib-test-rite', name: 'Crimson Rite', uses: 'prof', recharge: 'short' }],
    caster: { ability: 'int', progression: 'third', list: 'wizard', cantrips: [0, 0, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3], prepared: [0, 0, 3, 4, 4, 4, 5, 6, 6, 7, 8, 8, 9, 10, 10, 11, 11, 11, 12, 13] },
    features: [
      { level: 1, name: 'Crimson Rite', desc: 'Imbue a weapon.', act: 'bonus', res: 'lib-test-rite' },
      { level: 3, name: 'Blood Hunter Subclass', desc: 'Choose.', subclass: true },
      { level: 4, name: 'Ability Score Improvement', desc: '', choices: [{ id: 'feat', type: 'feat', category: 'general' }] },
      { level: 6, name: 'Brand of Castigation', desc: 'Psychic damage to a foe that hurts you.' },
    ],
    subclasses: [{ id: 'lib-test-ghostslayer', name: 'Order of the Ghostslayer', features: [{ level: 3, name: 'Curse Specialist', desc: 'Undead hunter.', effects: [{ resist: ['necrotic'] }] }] }],
  }],
  species: [{ id: 'lib-test-tabaxi', name: 'Tabaxi', size: 'Medium', speed: 35, features: [{ level: 1, name: 'Darkvision', desc: '60 ft', effects: [{ darkvision: 60 }] }, { level: 1, name: 'Cat\'s Claws', desc: 'Claws.' }] }],
};

const STANDARD = [15, 14, 13, 12, 10, 8];
const ORDER = { barbarian: ['str', 'con', 'dex', 'wis', 'cha', 'int'], bard: ['cha', 'dex', 'con', 'wis', 'int', 'str'], cleric: ['wis', 'con', 'str', 'dex', 'cha', 'int'],
  druid: ['wis', 'con', 'dex', 'int', 'cha', 'str'], fighter: ['str', 'con', 'dex', 'wis', 'int', 'cha'], monk: ['dex', 'wis', 'con', 'str', 'int', 'cha'],
  paladin: ['str', 'cha', 'con', 'wis', 'dex', 'int'], ranger: ['dex', 'wis', 'con', 'str', 'int', 'cha'], rogue: ['dex', 'int', 'con', 'wis', 'cha', 'str'],
  sorcerer: ['cha', 'con', 'dex', 'wis', 'int', 'str'], warlock: ['cha', 'con', 'dex', 'wis', 'int', 'str'], wizard: ['int', 'con', 'dex', 'wis', 'cha', 'str'],
  'lib-test-bloodhunter': ['dex', 'con', 'int', 'wis', 'str', 'cha'] };

function scores(cls) { const o = {}; (ORDER[cls] || ORDER.fighter).forEach((a, i) => { o[a] = STANDARD[i]; }); return o; }

// Fill every open choice deterministically, re-walking until nothing is left (choices can unlock more choices)
export function fillChoices(E, ch) {
  for (let pass = 0; pass < 12; pass++) {
    const ctx = E.walk(ch); let changed = false;
    for (const rec of ctx.choices) {
      if (rec.value !== undefined && rec.value !== null) continue;
      const d = rec.def; const n = rec.n || 1; let v;
      const sheet = E.compute(ch);
      switch (d.type) {
        case 'subclass': { const cls = E.DB.idx.classes[rec.scope.cls]; v = cls && cls.subclasses && cls.subclasses[0] ? cls.subclasses[0].id : undefined; if (v) { ch.subclasses[rec.scope.cls] = v; changed = true; } continue; }
        case 'skill': { const from = (d.from || Object.keys(E.SKILLS)).filter((s) => !(sheet.skills[s] && sheet.skills[s].prof)).sort(); v = from.slice(0, n); break; }
        case 'expertise': { const from = (d.from || Object.keys(E.SKILLS)).filter((s) => sheet.skills[s] && sheet.skills[s].prof && !sheet.skills[s].expert).sort(); v = from.slice(0, n); break; }
        case 'asi': { const a = ORDER[rec.scope.cls] || ORDER.fighter; v = { [a[0]]: 1, [a[1]]: 1 }; break; }
        case 'ability': v = (d.from || ['str']).slice(0, n); break;
        case 'option': { const opts = (rec.options || []).filter((o) => !o.minLevel || o.minLevel <= (rec.scope.level || 20)).map((o) => o.id); v = n === 1 ? opts[0] : opts.slice(0, n); break; }
        case 'feat': {
          const taken = new Set(Object.values(ch.choices).flat().filter((x) => typeof x === 'string'));
          const list = E.DB.feats.filter((f) => (f.category || 'general') === (d.category || 'general') && (f.repeatable || !taken.has(f.id)) && E.featAllowed(f, sheet)).map((f) => f.id).sort();
          v = list[0]; break;
        }
        case 'spell': { const list = E.DB.spells.filter((s) => s.level === (d.level || 0) && (!d.list || (s.classes || []).includes(d.list))).map((s) => s.id).sort(); v = list.slice(0, n); break; }
        default: continue;
      }
      if (v === undefined || (Array.isArray(v) && !v.length)) continue;
      ch.choices[rec.key] = n === 1 && !Array.isArray(v) ? v : (d.type === 'option' && n === 1 ? v : v);
      changed = true;
    }
    if (!changed) break;
  }
  return ch;
}

function prepareSpells(E, ch) {
  const sheet = E.compute(ch);
  for (const k of sheet.casting || []) {
    const can = E.spellOptions(k, 0).map((s) => s.id).slice(0, k.cantripsMax);
    const lvl = E.spellOptions(k, 1).filter((s) => s.level > 0).map((s) => s.id).slice(0, k.preparedMax);
    ch.spells[k.cls] = { cantrips: can, prepared: lvl };
  }
}

function equip(E, ch, cls) {
  const def = E.DB.idx.classes[cls] || {};
  const arm = (def.armor || []).includes('heavy') ? 'chain-mail' : (def.armor || []).includes('medium') ? 'scale-mail' : (def.armor || []).includes('light') ? 'leather' : null;
  const wpn = (def.weapons || []).includes('martial') ? 'longsword' : 'quarterstaff';
  let u = 0; const id = () => 'u' + (++u);
  if (arm && E.DB.items[arm]) ch.inventory.push({ uid: id(), ref: arm, qty: 1, equipped: true });
  if ((def.armor || []).includes('shield') && E.DB.items.shield) ch.inventory.push({ uid: id(), ref: 'shield', qty: 1, equipped: true });
  if (E.DB.items[wpn]) ch.inventory.push({ uid: id(), ref: wpn, qty: 1, equipped: true });
  if (E.DB.items.shortbow) ch.inventory.push({ uid: id(), ref: 'shortbow', qty: 1, equipped: true });
  if (E.DB.items.dagger) ch.inventory.push({ uid: id(), ref: 'dagger', qty: 2, equipped: true, bonus: 1 });
}

export function buildCorpus(E) {
  const out = [];
  const species = E.DB.species.map((s) => s.id); const bgs = E.DB.backgrounds.map((b) => b.id);
  let n = 0;
  const make = (name, levels, opts = {}) => {
    const ch = E.newCharacter(); ch.id = 'corpus-' + (++n); ch.name = name; ch.created = ch.updated = 1700000000000;
    ch.species = opts.species || species[n % species.length]; ch.background = opts.background || bgs[n % bgs.length];
    ch.base = scores(levels[0]); ch.levels = levels.slice();
    const bg = E.DB.idx.backgrounds[ch.background];
    if (bg && bg.abilities) { const a = bg.abilities; ch.bgAsi = { [a[0]]: 2, [a[1]]: 1 }; }
    ch.hpRolls = levels.map((c, i) => (i === 0 ? null : ((E.DB.idx.classes[c] || { hitDie: 8 }).hitDie / 2) + (i % 3) - 1));
    fillChoices(E, ch); equip(E, ch, levels[0]); prepareSpells(E, ch); fillChoices(E, ch);
    if (opts.custom) ch.custom = opts.custom;
    if (opts.extra) opts.extra(ch);
    out.push(ch); return ch;
  };
  const classes = E.DB.classes.map((c) => c.id).filter((c) => !c.startsWith('lib-'));
  for (const c of classes) for (const L of [1, 3, 6, 11, 17, 20]) make(`${c} ${L}`, Array(L).fill(c));
  // multiclass
  const mc = [['fighter', 'wizard', 5, 3], ['paladin', 'warlock', 6, 3], ['rogue', 'ranger', 5, 5], ['cleric', 'druid', 7, 2], ['sorcerer', 'warlock', 4, 4], ['barbarian', 'fighter', 5, 5], ['bard', 'paladin', 3, 6], ['monk', 'rogue', 6, 4]];
  for (const [a, b, x, y] of mc) make(`${a}${x}/${b}${y}`, [...Array(x).fill(a), ...Array(y).fill(b)]);
  // custom sheet entries (the "+ Custom" feature)
  make('custom entries', Array(5).fill('fighter'), { custom: [
    { id: 'cf1', type: 'feature', name: 'Superiority Dice', source: 'Battle Master', act: 'bonus', uses: 4, recharge: 'short', dice: '1d8', desc: 'Maneuvers' },
    { id: 'cs1', type: 'spell', name: 'Mind Lash', level: 2, time: 'action', range: '90 ft', save: 'int', dmg: '3d6', dmgType: 'psychic', desc: '...' },
    { id: 'cf2', type: 'feature', name: 'Gated', minLevel: 9, desc: 'not yet' }] });
  // conditions / hp / misc state
  make('wounded wizard', Array(7).fill('wizard'), { extra: (ch) => { ch.hp = { current: 12, temp: 5 }; ch.conditions = ['poisoned']; ch.exhaustion = 2; ch.used = {}; } });
  return out;
}

export function buildPackCorpus(E) {
  // characters that use TEST_PACK content (load the pack first)
  const out = []; let n = 0;
  const make = (name, levels, species) => {
    const ch = E.newCharacter(); ch.id = 'pack-' + (++n); ch.name = name; ch.created = ch.updated = 1700000000000;
    ch.species = species; ch.background = E.DB.backgrounds[0].id; ch.base = scores(levels[0]); ch.levels = levels.slice();
    const bg = E.DB.idx.backgrounds[ch.background]; if (bg && bg.abilities) ch.bgAsi = { [bg.abilities[0]]: 2, [bg.abilities[1]]: 1 };
    fillChoices(E, ch); equip(E, ch, levels[0]); prepareSpells(E, ch); fillChoices(E, ch);
    out.push(ch);
  };
  for (const L of [1, 3, 6, 12]) make('blood hunter ' + L, Array(L).fill('lib-test-bloodhunter'), 'lib-test-tabaxi');
  make('bh/fighter', [...Array(4).fill('lib-test-bloodhunter'), ...Array(3).fill('fighter')], 'human');
  return out;
}

// Stable snapshot of everything a sheet shows
export function snapshot(E, ch) {
  const s = E.compute(ch);
  const strip = (o) => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === 'function' ? undefined : v)));
  return strip({ sheet: s, choices: E.walk(ch).choices.map((c) => ({ key: c.key, value: c.value, n: c.n })),
    spellOptions: (s.casting || []).map((k) => [k.cls, E.spellOptions(k, 0).length, E.spellOptions(k, 1).length]) });
}
