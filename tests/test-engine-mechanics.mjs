// New rules-engine mechanics added with the Rules Library.
import { fileURLToPath } from 'node:url';
import { loadEngine, fillChoices } from './corpus.mjs';
import { runPreservation } from './test-engine.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ FAIL:', m); } };
const W = loadEngine(here + '..', ['js/library-core.js']);
const E = W.Engine; const L = W.LibraryCore; const SRD = W.SRD_CONTENT;
const lib = (rules, extra = {}) => Object.assign({ item: 'x', v: 1, rules, compatible: [], enabled: true }, extra);

// preservation again, this time with the automation checker loaded (adds fields, must change nothing)
const pr = runPreservation(W);
ok(pr.fail === 0, `with the library loaded: ${pr.pass} characters identical, ${pr.fail} changed ${pr.fails.slice(0, 2).join(' | ')}`);

function fighter(level, extra = {}) {
  const ch = E.newCharacter(); Object.assign(ch, { name: 'T', species: 'human', background: 'soldier', base: { str: 15, dex: 14, con: 13, int: 10, wis: 12, cha: 8 }, levels: Array(level).fill('fighter') }, extra);
  const bg = E.DB.idx.backgrounds[ch.background]; if (bg && bg.abilities) ch.bgAsi = { [bg.abilities[0]]: 2, [bg.abilities[1]]: 1 };
  ch.inventory = [{ uid: 'ls', ref: 'longsword', qty: 1, equipped: true }];
  return fillChoices(E, ch);
}

// ---------- class features imported on their own ----------
E.loadContent([SRD, { classFeatures: [
  { class: 'fighter', level: 7, name: 'Know Your Enemy', desc: 'Study a creature.', act: 'bonus' },
  { class: 'fighter', subclass: 'champion', level: 7, name: 'Champion Flourish', desc: 'Style.', effects: [{ speed: 5 }] }] }]);
let f7 = fighter(7); let s7 = E.compute(f7);
ok(s7.features.some((f) => f.name === 'Know Your Enemy') && s7.actions.bonus.some((a) => a.name === 'Know Your Enemy'), 'separately imported class feature appears at level 7');
ok(!E.compute(fighter(6)).features.some((f) => f.name === 'Know Your Enemy'), '…and not before level 7');
ok(s7.features.some((f) => f.name === 'Champion Flourish') && s7.speed === E.compute(Object.assign(fighter(7), {})).speed, 'subclass feature attaches to the Champion');
ok(SRD.classes.find((c) => c.id === 'fighter').features.every((f) => f.name !== 'Know Your Enemy'), 'the built-in data is not modified by attaching');

// ---------- magic items ----------
E.loadContent([SRD, { magicItems: [
  { id: 'cloak-of-protection', name: 'Cloak of Protection', rarity: 'uncommon', type: 'wondrous', attune: true, effects: [{ ac: 1 }, { saveAll: 1 }] },
  { id: 'longsword-plus-1', name: '+1 Longsword', rarity: 'uncommon', base: 'longsword', bonus: 1 },
  { id: 'gauntlets-of-ogre-power', name: 'Gauntlets of Ogre Power', rarity: 'uncommon', type: 'wondrous', attune: true, effects: [{ setAbility: { str: 19 } }] },
  { id: 'wand-of-sparks', name: 'Wand of Sparks', rarity: 'rare', type: 'wand', charges: { max: 7, regain: '1d6+1', recharge: 'dawn' },
    features: [{ name: 'Spark', act: 'action', res: 'charges', desc: 'Spend 1 charge: 2d6 lightning.' }], spells: [{ id: 'shocking-grasp' }] }] }]);
let ch = fighter(5); let base = E.compute(ch);
ch.inventory.push({ uid: 'c1', ref: 'cloak-of-protection', qty: 1, equipped: true });
let s = E.compute(ch);
ok(s.ac === base.ac && s.reminders.some((r) => /attunement/.test(r.text)), 'unattuned cloak does nothing and says why');
ch.inventory[ch.inventory.length - 1].attuned = true; s = E.compute(ch);
ok(s.ac === base.ac + 1 && s.saves.wis.total === base.saves.wis.total + 1, 'attuned Cloak of Protection: +1 AC and +1 to saves');
ch.inventory.push({ uid: 'w1', ref: 'longsword-plus-1', qty: 1, equipped: true }); s = E.compute(ch);
const plain = s.attacks.find((a) => a.name === 'Longsword'); const magic = s.attacks.find((a) => a.name === '+1 Longsword');
ok(magic && plain && magic.hit === plain.hit + 1 && magic.dmgMod === plain.dmgMod + 1, '+1 Longsword: +1 to hit and damage over a plain one');
ch.inventory.push({ uid: 'g1', ref: 'gauntlets-of-ogre-power', qty: 1, equipped: true, attuned: true }); s = E.compute(ch);
ok(s.scores.str === 19 && s.breakdown.str.some((b) => /sets 19/.test(b)), 'Gauntlets set Strength to 19');
ch.inventory.push({ uid: 'wd', ref: 'wand-of-sparks', qty: 1, equipped: true }); s = E.compute(ch);
const charges = s.resources.find((r) => r.id === 'item:wd');
ok(charges && charges.max === 7 && charges.recharge === 'dawn', 'wand charges tracked (7, regain at dawn)');
ok(s.actions.action.some((a) => a.name === 'Spark' && a.res === 'item:wd'), 'item action uses the item\'s charges');
ok(s.manual.some((m) => m.name === 'Wand of Sparks' && m.notes.some((n) => /spells/.test(n))), 'casting spells from an item is flagged as manual');

// ---------- new effects ----------
E.loadContent([SRD, { feats: [{ id: 'test-boon', name: 'Test Boon', category: 'epic', effects: [
  { speeds: { fly: 'walk', swim: 30 } }, { senses: { blindsight: 10 } }, { immune: ['poison'] }, { vulnerable: ['cold'] }, { conditionImmune: ['charmed'] }, { hpMax: 5 },
  { initiative: 2 }, { passive: { perception: 5 } }, { spellDc: 1 }, { attack: { melee: 1 } }, { damage: { all: 2 } }, { languages: ['Draconic'] }, { note: 'Advantage on saves against being frightened.' }] }] }]);
ch = fighter(5); base = E.compute(ch);
ch.choices['testboon:feat'] = 'test-boon';
const fakeFeatPack = { classFeatures: [{ class: 'fighter', level: 1, name: 'Boon Grant', choices: [{ id: 'b', type: 'feat', category: 'epic' }] }] };
E.loadContent([SRD, { feats: E.DB.feats.filter((x) => x.id === 'test-boon') }, fakeFeatPack]);
ch.choices = Object.assign({}, ch.choices);
const key = E.walk(ch).choices.find((c) => c.source === 'Boon Grant').key; ch.choices[key] = 'test-boon';
s = E.compute(ch);
ok(s.speeds.fly === s.speed && s.speeds.swim === 30, 'fly speed equal to walking speed, swim 30');
ok(s.senses.blindsight === 10 && s.immune.includes('poison') && s.vulnerable.includes('cold') && s.conditionImmune.includes('charmed'), 'senses and defenses');
ok(s.hpMax === base.hpMax + 5 && s.initiative === base.initiative + 2 && s.passive.perception === base.passive.perception + 5, 'HP, initiative and passive bonuses');
const ls = s.attacks.find((a) => a.name === 'Longsword'); const lb = base.attacks.find((a) => a.name === 'Longsword');
ok(ls.hit === lb.hit + 1 && ls.dmgMod === lb.dmgMod + 2, 'melee attack +1 and damage +2');
ok(s.languages.includes('Draconic') && s.reminders.some((r) => /frightened/.test(r.text)), 'languages and reminders');

// ---------- 2014-style "ASI or feat" ----------
E.loadContent([SRD, { classes: [{ id: 'fighter@2014', name: 'Fighter (2014)', _lib: lib('2014'), hitDie: 10, primary: ['str'], saves: ['str', 'con'], armor: ['light', 'medium', 'heavy', 'shield'], weapons: ['simple', 'martial'], tools: [],
  skills: { n: 2, from: ['athletics', 'perception'] }, subclassLevel: 3, resources: [], features: [{ level: 4, name: 'Ability Score Improvement', choices: [{ id: 'asi', type: 'asiOrFeat' }] }], subclasses: [] }] }]);
ch = E.newCharacter(); Object.assign(ch, { ruleset: '2014', species: 'human', base: { str: 15, dex: 14, con: 13, int: 10, wis: 12, cha: 8 }, levels: Array(4).fill('fighter@2014') });
let rec = E.walk(ch).choices.find((c) => c.def.type === 'asiOrFeat');
ok(rec && E.compute(ch).pending.some((p) => p.key === rec.key), 'ASI-or-feat waits for a choice');
ch.choices[rec.key] = { abilities: { str: 2 } }; s = E.compute(ch);
ok(s.scores.str === 17 && !s.pending.some((p) => p.key === rec.key), 'chose +2 Strength');
ch.choices[rec.key] = { feat: 'alert' }; s = E.compute(ch);
ok(s.features.some((f) => f.name === 'Alert') && s.scores.str === 15, 'or chose the Alert feat instead');

// ---------- rulesets: offering and checks ----------
const x24 = { id: 'a', name: 'A' }; const x14 = { id: 'b', name: 'B', _lib: lib('2014') }; const xc = { id: 'c', name: 'C', _lib: lib('2014', { compatible: ['2024'] }) }; const xh = { id: 'd', name: 'D', hidden: true };
ok(E.offer([x24, x14, xc, xh], { ruleset: '2024' }).map((x) => x.id).join() === 'a,c', '2024 character: 2024 entries + entries marked compatible; disabled hidden');
ok(E.offer([x24, x14, xc, xh], { ruleset: '2014' }).map((x) => x.id).join() === 'b,c', '2014 character: 2014 entries only');
ok(E.offer([x24, x14, xc, xh], { ruleset: 'mixed' }).map((x) => x.id).join() === 'a,b,c', 'mixed character: both');
s = E.compute(Object.assign(E.newCharacter(), { ruleset: '2024', species: 'human', base: ch.base, levels: ['fighter@2014'] }));
ok(s.problems.some((p) => /Fighter \(2014\).*doesn't fit this character's 2024 rules/.test(p)), '2014 class on a 2024 character is reported');
E.loadContent([SRD, { species: [{ id: 'dwarf@2014', name: 'Dwarf (2014)', _lib: lib('2014'), size: 'Medium', speed: 25, features: [{ level: 1, name: 'Ability Score Increase', effects: [{ abilities: { con: 2 } }] }] }],
  subclasses: [{ class: 'fighter', id: 'old-school', name: 'Old School', _lib: lib('2014'), features: [] }] }]);
s = E.compute(Object.assign(E.newCharacter(), { ruleset: 'mixed', species: 'dwarf@2014', background: 'soldier', bgAsi: { str: 2, con: 1 }, base: ch.base, levels: ['fighter', 'fighter', 'fighter'], subclasses: { fighter: 'old-school' } }));
ok(s.problems.some((p) => /both a 2014 species and a background/.test(p)), 'double ability increases (2014 species + background) are reported');
ok(s.problems.some((p) => /Old School is a 2014 subclass on a 2024 class/.test(p)), 'subclass from the other ruleset without a compatibility flag is reported');
ok(E.rulesProfile({ ruleset: '2014' }).exhaustion === '2014' && E.rulesProfile({}).exhaustion === '2024', 'ruleset profiles');

// ---------- version views: a character keeps the version it uses ----------
const v1 = { id: 'lib-blade', name: 'Bladesinger Class', _lib: lib('2024', { v: 1 }), hitDie: 8, primary: ['dex'], saves: ['dex', 'int'], armor: [], weapons: ['simple'], tools: [], skills: { n: 2, from: ['arcana'] }, subclassLevel: 3, resources: [], features: [{ level: 1, name: 'Start' }], subclasses: [] };
const v2 = Object.assign({}, v1, { _lib: lib('2024', { v: 2 }), hitDie: 12, features: [{ level: 1, name: 'Start' }, { level: 1, name: 'New in v2' }] });
E.loadContent([SRD, { classes: [v2] }]);
const oldView = E.buildDB([SRD, { classes: [v1] }]);
const pinned = Object.assign(E.newCharacter(), { id: 'p', name: 'Pinned', species: 'human', base: ch.base, levels: ['lib-blade', 'lib-blade'] });
const fresh = Object.assign(E.newCharacter(), { id: 'f', name: 'Fresh', species: 'human', base: ch.base, levels: ['lib-blade', 'lib-blade'] });
E.setViewResolver((c) => (c.id === 'p' ? oldView : null));
const sp = E.compute(pinned); const sf = E.compute(fresh);
ok(sp.hitDice[8] === 2 && !sp.features.some((f) => f.name === 'New in v2'), 'pinned character calculates with v1 (d8, no new feature)');
ok(sf.hitDice[12] === 2 && sf.features.some((f) => f.name === 'New in v2'), 'a new character gets the current v2');
ok(E.DB.idx.classes['lib-blade'].hitDie === 12, 'the shared library view is restored afterwards');
E.setViewResolver(null);

// ---------- feat prerequisites ----------
E.loadContent([SRD, { feats: [{ id: 'needs-alert', name: 'Needs Alert', category: 'general', prereq: { feat: 'alert', text: 'Alert' } },
  { id: 'casters-only', name: 'Casters Only', category: 'general', prereq: { spellcasting: true } }, { id: 'fighters-only', name: 'Fighters Only', category: 'general', prereq: { class: 'fighter' } }] }]);
const fs = E.compute(fighter(4));
ok(!E.featAllowed(E.DB.idx.feats['casters-only'], fs) && E.featAllowed(E.DB.idx.feats['fighters-only'], fs), 'spellcasting and class prerequisites');
ok(E.featAllowed(E.DB.idx.feats['needs-alert'], fs) === fs.features.some((f) => f.feat && f.name === 'Alert'), 'feat prerequisite follows whether the character has the feat');

// ---------- unsupported mechanics are flagged, never silently treated as working ----------
E.loadContent([SRD]);
const barb = Object.assign(E.newCharacter(), { species: 'human', background: 'soldier', base: { str: 15, dex: 14, con: 13, int: 10, wis: 12, cha: 8 }, levels: Array(5).fill('barbarian') });
fillChoices(E, barb); s = E.compute(barb);
ok(s.manual.length > 0 && s.features.every((f) => typeof f.auto === 'string'), `every feature carries an automation level; ${s.manual.length} flagged for manual tracking on a level 5 Barbarian`);
ok(s.manual.some((m) => /Reckless/.test(m.name)), 'Reckless Attack (advantage) is flagged');

// feats and options on the sheet are judged by their full definition (effects, choices), not the summary shown
E.setViewResolver(null);
E.loadContent([SRD, { feats: [{ id: 'cinder-heart', name: 'Cinder Heart', category: 'origin', desc: 'You have resistance to fire damage.', effects: [{ resist: ['fire'] }] }] }]);
s = E.compute(Object.assign(E.newCharacter(), { species: 'human', background: 'soldier', base: ch.base, levels: ['fighter'], choices: { 'sp:human:versatile': 'cinder-heart' } }));
const ch2 = Object.assign(E.newCharacter(), { species: 'human', background: 'soldier', base: ch.base, levels: ['fighter'] });
const vkey = E.walk(ch2).choices.find((c) => c.def.type === 'feat' && c.def.category === 'origin' && /species|sp:/.test(c.key)) || E.walk(ch2).choices.find((c) => c.def.type === 'feat');
ch2.choices[vkey.key] = 'cinder-heart';
s = E.compute(ch2);
const fh = s.features.find((f) => f.name === 'Cinder Heart');
ok(fh && fh.auto === 'full' && s.resist.includes('fire'), `feat with structured effects counts as automated on the sheet (${fh && fh.auto})`);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
