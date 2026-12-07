import { readFileSync } from 'node:fs';
// Rules Library core: detection, validation, dependencies, automation flags, change lists,
// and the big one — SRD → library → engine must calculate every baseline character identically.
import { fileURLToPath } from 'node:url';
import { loadEngine, TEST_PACK } from './corpus.mjs';
import { runPreservation } from './test-engine.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const dir = here + '..';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ FAIL:', m); } };

const W = loadEngine(dir, ['js/library-core.js']);
const L = W.LibraryCore; const E = W.Engine;
E.loadContent([W.SRD_CONTENT]);

// ---------- SRD as an import ----------
const srd = L.prepare(L.packToImport(W.SRD_CONTENT, L.SRD_SOURCE, 'srd.json'));
const byKind = {}; for (const e of srd.entries) byKind[e.kind] = (byKind[e.kind] || 0) + 1;
ok(byKind.class === 12 && byKind.subclass === 12 && byKind.spell === 339 && byKind.species === 9 && byKind.background === 4 && byKind.weapon === 38, 'SRD splits into the right entries ' + JSON.stringify(byKind));
ok(byKind.option > 0 && byKind.feat >= 17, 'SRD option sets and feats become entries');
const srdErrors = srd.entries.flatMap((e) => e.errors);
ok(srdErrors.length === 0, 'the built-in SRD passes validation with no errors' + (srdErrors.length ? ': ' + srdErrors.slice(0, 5).join(' | ') : ''));
ok(srd.fileErrors.length === 0, 'no file-level errors');
const champ = srd.entries.find((e) => e.kind === 'subclass' && e.key === 'champion');
ok(champ && champ.parent === 'fighter' && champ.deps.some((d) => d.kind === 'class' && d.key === 'fighter' && d.required), 'subclass knows its parent and depends on it');
const bg = srd.entries.find((e) => e.kind === 'background');
ok(bg.deps.some((d) => d.kind === 'feat' && d.required), 'background depends on its origin feat');

// ---------- automation report on the SRD: identified, not assumed ----------
const cls = srd.entries.filter((e) => e.kind === 'class');
const counts = { full: 0, partial: 0, manual: 0, info: 0 };
for (const c of cls) for (const k of Object.keys(counts)) counts[k] += c.automation.counts[k] || 0;
ok(counts.manual + counts.partial > 0, `SRD class features that need manual tracking are identified (full ${counts.full}, partial ${counts.partial}, manual ${counts.manual}, info ${counts.info})`);
const barb = W.SRD_CONTENT.classes.find((c) => c.id === 'barbarian');
const reckless = barb.features.find((f) => /Reckless/.test(f.name));
if (reckless) ok(L.featureAutomation(reckless).notes.some((n) => /advantage/.test(n)), 'Reckless Attack flags advantage as a reminder, not automated');
ok(L.featureAutomation({ name: 'Blink', desc: 'Teleport.', effects: [{ teleport: 30 }] }).level === 'partial', 'unknown effect → flagged');
ok(L.featureAutomation({ name: 'Weird', desc: 'x', glow: true }).notes.some((n) => /"glow"/.test(n)), 'unknown feature field → flagged');
ok(L.featureAutomation({ name: 'Tough', desc: '+2 HP per level', effects: [{ hpPerLevel: 2 }], automation: 'full' }).level === 'full', 'authors can assert full automation');
ok(L.featureAutomation({ name: 'Lore', desc: 'You know old stories.' }).level === 'info', 'purely descriptive features are "info", not flagged');
ok(L.featureAutomation({ name: 'Smite', desc: 'Deal an extra 2d8 radiant damage.' }).level === 'manual', 'dice only in the text → manual');

// ---------- the critical test: library-loaded SRD calculates identically ----------
let n = 0; const fakeId = () => '00000000-0000-4000-8000-' + String(++n).padStart(12, '0');
const rows = srd.entries.map((e) => ({ item: { id: fakeId(), kind: e.kind, key: e.key, parent: e.parent, rules: e.rules, compatible: e.compatible, enabled: true, current: 1 }, version: 1, data: JSON.parse(JSON.stringify(e.data)) }));
const pack = L.toPack(rows);
const r1 = runPreservation(W, (E2, ch) => { E2.loadContent([W.SRD_CONTENT, pack].concat(ch.id.startsWith('pack-') ? [TEST_PACK] : [])); });
ok(r1.fail === 0, `SRD loaded from the library: ${r1.pass} characters identical, ${r1.fail} changed` + (r1.fails.length ? ' — ' + r1.fails.slice(0, 3).join(' | ') : ''));
const fighter = E.DB.idx.classes.fighter;
ok(fighter && fighter._lib && fighter._lib.v === 1 && fighter.subclasses.length >= 1, 'library classes carry their version tag and get their subclasses back');
E.loadContent([W.SRD_CONTENT]);

// ---------- detection ----------
const d1 = L.detect({ id: 'ice-knife', name: 'Ice Knife', level: 1, school: 'Conjuration', classes: ['wizard'], dmg: '1d10' });
ok(d1.format === 'single' && d1.entries[0].kind === 'spell', 'single spell detected');
const d2 = L.detect([{ name: 'Moon Sickle', rarity: 'rare', base: 'sickle', bonus: 1 }, { name: 'Pike', cat: 'martial-melee', dmg: '1d10', type: 'piercing' }]);
ok(d2.entries.map((e) => e.kind).join() === 'magicItem,weapon', 'list of mixed entries detected');
const d3 = L.detect({ classes: [{ id: 'fighter', subclassesOnly: true, subclasses: [{ id: 'battle-master', name: 'Battle Master', features: [{ level: 3, name: 'Combat Superiority' }] }] }] });
ok(d3.format === 'pack' && d3.entries.length === 1 && d3.entries[0].kind === 'subclass' && d3.entries[0].parent === 'fighter', 'older pack with subclasses only');
const d4 = L.detect({ _meta: { sources: [] }, spell: [{ name: 'Fireball' }] });
ok(d4.format === 'foreign' && d4.errors.length === 1, 'another app\'s format is recognised and refused with a clear message');
const d5 = L.detect({ format: 'owlbear-content', formatVersion: 1, rules: '2014', source: { key: 'my-2014', name: 'My 2014 Stuff', kind: 'homebrew' },
  content: { spells: [{ id: 'zap', name: 'Zap', level: 1, school: 'Evocation', classes: ['wizard'] }, { id: 'zap', name: 'Zap again', level: 1, school: 'Evocation' }] } });
ok(d5.rules === '2014' && d5.entries[0].rules === '2014', 'envelope ruleset applies to entries');
ok(d5.errors.some((e) => /appears twice/.test(e)), 'duplicate entries inside one file are caught');
const d6 = L.detect({ name: '???' });
ok(d6.errors.length === 1, 'unknown shapes are rejected with a message');
const d7 = L.detect({ format: 'owlbear-content', content: { optionSets: { maneuvers: [{ id: 'trip-attack', name: 'Trip Attack', desc: 'Knock prone.' }] } } });
ok(d7.entries[0].kind === 'option' && d7.entries[0].parent === 'maneuvers', 'option sets become options of a set');
ok(d7.warnings.some((w) => /No source type/.test(w)), 'missing source type is warned about');

// ---------- validation ----------
const bad = L.prepare(L.detect({ format: 'owlbear-content', source: { name: 'Bad', kind: 'homebrew' }, content: {
  classes: [{ id: 'oops', name: 'Oops', hitDie: 7, saves: ['str'], skills: { n: 2, from: [] }, resources: [{ id: 'x', name: 'X', uses: [1, 2, 3] }],
    features: [{ level: 25, name: 'Too High' }, { level: 1, name: 'Choice', choices: [{ type: 'skill' }, { id: 'a', type: 'nope' }] }, { level: 2, name: 'Blink', effects: [{ teleport: 30 }] }] }],
  spells: [{ id: 'big', name: 'Big', level: 11, school: 'Evocation', dmg: 'lots' }],
  weapons: [{ id: 'stick', name: 'Stick', cat: 'odd', dmg: '1d4' }],
  subclasses: [{ id: 'orphan', name: 'Orphan', features: [] }] } }));
const errs = bad.entries.flatMap((e) => e.errors).join('\n');
const warns = bad.entries.flatMap((e) => e.warnings).join('\n');
ok(/hitDie: must be 6, 8, 10 or 12/.test(errs), 'bad hit die');
ok(/resources\[0\]\.uses: must be 20 values/.test(errs), 'resource table must have 20 levels');
ok(/Too High.*level: must be 1–20/.test(errs), 'feature level out of range, with the feature named');
ok(/choices\[0\]: needs an id/.test(errs) && /choices\[1\]\.type: must be one of/.test(errs), 'choices need an id and a known type');
ok(/effects\[0\]\.teleport: unsupported effect/.test(warns), 'unsupported effects are warned about');
ok(/Spell "Big" › level: must be 0/.test(errs) && /dmg: "lots" isn't a dice/.test(errs), 'spell level and dice checked');
ok(/Weapon "Stick" › cat/.test(errs), 'weapon category checked');
ok(/Subclass "Orphan" › class/.test(errs), 'subclass without a parent');

// ---------- dependencies ----------
const mi = L.prepare(L.detect([{ name: 'Flame Tongue', rarity: 'rare', base: 'longsword', spells: [{ id: 'fireball', charges: 3 }] }]));
ok(mi.entries[0].deps.some((d) => d.kind === 'weapon' && d.key === 'longsword') && mi.entries[0].deps.some((d) => d.kind === 'spell' && d.key === 'fireball'), 'magic item depends on its base item and spells');
const inv = srd.entries.find((e) => e.kind === 'class' && e.key === 'warlock');
ok(inv.deps.some((d) => d.kind === 'option' && d.key === '*' && d.parent === 'invocations'), 'class depends on the option sets it offers');

// ---------- diff ----------
const a = JSON.parse(JSON.stringify(W.SRD_CONTENT.classes.find((c) => c.id === 'fighter'))); delete a.subclasses;
const b = JSON.parse(JSON.stringify(a)); b.features.push({ level: 7, name: 'Know Your Enemy', desc: 'x' }); b.hitDie = 12;
const sw = b.resources.find((r) => r.id === 'secondwind' || /Second Wind/.test(r.name)); if (sw && Array.isArray(sw.uses)) sw.uses[9] = 9;
const ch = L.diff('class', a, b);
ok(ch.includes('Hit die: 10 → 12') && ch.some((x) => /Level 7: Know Your Enemy added/.test(x)), 'class changes in plain words: ' + ch.slice(0, 3).join('; '));
if (sw && Array.isArray(sw.uses)) ok(ch.some((x) => /uses at level 10/.test(x)), 'resource progression change named by level');
const sp1 = { id: 'zap', name: 'Zap', level: 1, dmg: '1d8' }; const sp2 = Object.assign({}, sp1, { dmg: '1d10', conc: true });
ok(L.diff('spell', sp1, sp2).join('|') === 'Concentration: — → true|Damage: 1d8 → 1d10', 'spell changes: ' + L.diff('spell', sp1, sp2).join('; '));

// ---------- hand-made Table Library entries convert exactly as before ----------
const ed = { type: 'class', name: 'Blood Hunter', hitDie: '10', primary: 'dex', sv_str: true, sv_dex: true, ar_light: true, wp_simple: true, wp_martial: true, skillsN: '2', caster: 'third', castAbility: 'int', spellList: 'wizard', subclassLevel: 3, asi: true,
  features: [{ level: 1, name: 'Crimson Rite', act: 'bonus', uses: 'prof', recharge: 'short', dice: '1d4' }] };
const conv = L.fromEditor('class', ed, 'lib-abc');
ok(conv.id === 'lib-abc' && conv.hitDie === 10 && conv.caster.progression === 'third' && conv.resources[0].uses === 'prof' && conv.features.some((f) => f.subclass), 'hand-made class converts to a full engine class');
const packRows = L.toPack([{ item: { id: 'abc', kind: 'class', key: 'lib-abc', rules: '2024', enabled: true }, version: 1, data: { _editor: ed } }]);
ok(packRows.classes[0].id === 'lib-abc' && packRows.classes[0]._lib.v === 1, 'library rows with form data load as engine classes');

// ---------- 2014 entries never collide with 2024 ----------
const p14 = L.toPack([
  { item: { id: 'f14', kind: 'class', key: 'fighter', rules: '2014', enabled: true }, version: 1, data: { id: 'fighter', name: 'Fighter (2014)', hitDie: 10, features: [] } },
  { item: { id: 's14', kind: 'subclass', key: 'champion', parent: 'fighter', rules: '2014', enabled: true }, version: 1, data: { id: 'champion', name: 'Champion (2014)', class: 'fighter', features: [] } }]);
ok(p14.classes[0].id === 'fighter@2014' && p14.subclasses[0].class === 'fighter@2014', '2014 Fighter gets its own id and its subclass attaches to it');

// diff ignores key order (versions come back from the database with keys reordered)
{
  const a = { name: 'X', features: [{ level: 7, name: 'Step', desc: 'Speed +10.', effects: [{ speed: 10 }] }] };
  const b = { features: [{ effects: [{ speed: 10 }], desc: 'Speed +10.', name: 'Step', level: 7 }], name: 'X' };
  ok(L.diff('subclass', a, b).length === 0, 'diff ignores key order');
}
// the documented example file imports cleanly and works on a character
{
  const ex = JSON.parse(readFileSync(new URL('../data/owlbear-content.example.json', import.meta.url), 'utf8'));
  const p = L.prepare(L.detect(ex, 'owlbear-content.example.json'));
  const errs = p.fileErrors.concat(...p.entries.map((e) => e.errors)); const warns = p.fileWarnings.concat(...p.entries.map((e) => e.warnings));
  ok(p.format === 'owlbear-content' && p.entries.length === 7 && !errs.length, `example file: ${p.entries.length} entries, no errors ${errs.join(' | ')}`);
  ok(!warns.length, `example file: no warnings ${warns.join(' | ')}`);
  const flagged = p.entries.filter((e) => ['manual', 'partial'].includes(e.automation.level)).map((e) => e.name);
  ok(flagged.join() === 'Ash Knight,Cinderbrand', `example: the subclass's reminder/once-per-rest features and the item's charge regain are flagged for manual tracking (${flagged})`);
  const rows = p.entries.map((e, i) => ({ item: { id: 'i' + i, kind: e.kind, key: e.key, rules: e.rules, parent: e.parent, compatible: [], enabled: true, current: 1, sourceId: 's', scope: 'site' }, version: 1, data: e.data }));
  E.loadContent([W.SRD_CONTENT, L.toPack(rows)]);
  const c = Object.assign(E.newCharacter(), { species: 'human', background: 'soldier', base: { str: 16, dex: 12, con: 14, int: 8, wis: 10, cha: 10 }, levels: ['fighter', 'fighter', 'fighter'], subclasses: { fighter: 'ash-knight' },
    inventory: [{ uid: 'cb', ref: 'cinderbrand', qty: 1, equipped: true, attuned: true }, { uid: 'cm', ref: 'chain-mail', qty: 1, equipped: true }] });
  const s = E.compute(c);
  ok(s.ac === 17 && s.prof.skills.includes('medicine') && s.resist.includes('fire'), `example subclass, class feature and magic item apply (AC ${s.ac})`);
  ok(s.attacks.some((a) => a.name === 'Cinderbrand' && a.hit === 3 + 2 + 1) && s.resources.some((r) => r.id === 'item:cb' && r.max === 3), 'example magic item: +1 attack and 3 charges');
  E.loadContent([W.SRD_CONTENT]);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
