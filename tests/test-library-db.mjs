// Rules Library: database tests (permissions, migration, previews, duplicates, commits, rollback,
// versions, character usage, progression history, campaign rulesets, visibility).
import { readFile } from 'node:fs/promises';
import { makeDb, rpc, asUser, signUp } from './db.mjs';
let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; } else { fail++; console.log('  ✗ FAIL:', msg); } };
const throws = async (p, re, msg) => { try { await p; fail++; console.log('  ✗ FAIL (no error):', msg); } catch (e) { if (re.test(e.message)) pass++; else { fail++; console.log('  ✗ FAIL wrong error:', msg, '→', e.message); } } };
const uuid = () => crypto.randomUUID();
const schema = new URL('../supabase/schema.sql', import.meta.url).pathname;

const db = await makeDb();
const admin = await signUp(db, 'admin@x.gg', 'Admin');
const dm = await signUp(db, 'dm@x.gg', 'Dee');
const p1 = await signUp(db, 'p1@x.gg', 'Pat');
const p2 = await signUp(db, 'p2@x.gg', 'Quinn');
const out = await signUp(db, 'out@x.gg', 'Outsider');
await rpc(db, admin, 'admin_set_role', { p_user: dm, p_role: 'dm' });
const C = (await rpc(db, dm, 'create_campaign', { p_name: 'Ember Crown', p_description: '' })).id;
await rpc(db, dm, 'add_player_by_email', { p_campaign: C, p_email: 'p1@x.gg' });
await rpc(db, dm, 'add_player_by_email', { p_campaign: C, p_email: 'p2@x.gg' });

// ---------- 1. Table Library migration ----------
const tl = await rpc(db, dm, 'library_save', { p_campaign: C, p_entries: [
  { type: 'class', name: 'Blood Hunter', source: 'Classes', hitDie: '10', sv_str: true, sv_dex: true, features: [{ level: 1, name: 'Crimson Rite', uses: 'prof' }] },
  { type: 'subclass', name: 'Ghostslayer', source: 'Subclasses', parent: 'fighter', features: [{ level: 3, name: 'Curse Specialist' }] },
  { type: 'feature', name: 'Combat Superiority', source: 'Battle Master', uses: 4, dice: '1d8' }] });
ok(tl.length === 3, 'old Table Library entries saved before migration');
await db.exec(await readFile(schema, 'utf8'));   // re-run the schema = what the Admin does when updating
let man = await rpc(db, p1, 'content_manifest');
const mig = man.items.filter((i) => i.scope === 'campaign');
ok(mig.length === 3, 'migration moved all 3 Table Library entries');
const bh = mig.find((i) => i.kind === 'class');
ok(bh && bh.key === 'lib-' + tl.find((x) => x.type === 'class').id && bh.id === tl.find((x) => x.type === 'class').id, 'migrated class keeps its id (characters keep working)');
ok(mig.find((i) => i.name === 'Combat Superiority').kind === 'extra', 'features become sheet extras');
ok(mig.find((i) => i.kind === 'subclass').parent === 'fighter', 'subclass keeps its parent class');
ok(mig.every((i) => i.rules === '2024' && i.rulesAssumed === true), 'migrated entries are 2024 with the ruleset flagged as assumed');
const migData = await rpc(db, p1, 'content_fetch', { p_refs: [[bh.id, 1]] });
ok(migData[0].data._editor.hitDie === '10' && migData[0].data._editor.type === 'class', 'original form data preserved');
await db.exec(await readFile(schema, 'utf8'));
man = await rpc(db, p1, 'content_manifest');
ok(man.items.filter((i) => i.scope === 'campaign').length === 3, 're-running the migration creates no duplicates');
ok((await rpc(db, out, 'content_manifest')).items.filter((i) => i.scope === 'campaign').length === 0, 'outsiders cannot see a campaign library');

// ---------- 2. Permissions ----------
const SRC = { key: 'my-homebrew', name: 'My Homebrew', kind: 'homebrew', publisher: 'Dee', license: 'Private use', rules: '2024' };
const spell = (key, extra = {}) => ({ kind: 'spell', key, rules: '2024', name: key.replace(/-/g, ' '), data: Object.assign({ id: key, name: key, level: 1, school: 'Evocation', time: 'action', classes: ['wizard'] }, extra), deps: [] });
await throws(rpc(db, p1, 'content_import_commit', { p_scope: 'site', p_campaign: null, p_source: SRC, p_filename: 'x.json', p_entries: [spell('zap')] }), /Only the site Admin/, 'players cannot import');
await throws(rpc(db, dm, 'content_import_commit', { p_scope: 'site', p_campaign: null, p_source: SRC, p_filename: 'x.json', p_entries: [spell('zap')] }), /Only the site Admin/, 'DMs cannot import into the site library');
await throws(rpc(db, dm, 'content_import_commit', { p_scope: 'campaign', p_campaign: C, p_source: SRC, p_filename: 'x.json', p_entries: [spell('zap')] }), /aren't switched on/, 'campaign file imports are off for now');
await throws(rpc(db, p1, 'content_save_item', { p_scope: 'campaign', p_campaign: C, p_entry: { kind: 'extra', key: 'boon', rules: '2024', name: 'Boon', data: { _editor: {} } } }), /Only this campaign's DM/, 'players cannot hand-make campaign content');
const hm = await rpc(db, dm, 'content_save_item', { p_scope: 'campaign', p_campaign: C, p_entry: { kind: 'extra', key: 'boon-of-luck', rules: '2024', name: 'Boon of Luck', data: { _editor: { type: 'feature', name: 'Boon of Luck', uses: 1 } } } });
ok(hm.action === 'created' && hm.current === 1, 'DM hand-makes a campaign entry');
const hm2 = await rpc(db, dm, 'content_save_item', { p_scope: 'campaign', p_campaign: C, p_entry: { itemId: hm.id, name: 'Boon of Luck', data: { _editor: { type: 'feature', name: 'Boon of Luck', uses: 2 } } } });
ok(hm2.action === 'updated' && hm2.current === 2, 'editing a hand-made entry makes version 2');
const hm3 = await rpc(db, dm, 'content_save_item', { p_scope: 'campaign', p_campaign: C, p_entry: { itemId: hm.id, name: 'Boon of Luck', data: { _editor: { type: 'feature', name: 'Boon of Luck', uses: 2 } } } });
ok(hm3.action === 'unchanged' && hm3.current === 2, 'saving without changes makes no new version');
await throws(asUser(db, admin, `insert into content_items (kind, key, name) values ('spell', 'x', 'x')`), /permission denied/, 'no direct writes to the library, even for the Admin');

// ---------- 3. Preview: new / unchanged / update / duplicates / dependencies ----------
const fighter = { kind: 'class', key: 'fighter', rules: '2024', name: 'Fighter', data: { id: 'fighter', name: 'Fighter', hitDie: 10, features: [] }, deps: [] };
const champ = { kind: 'subclass', key: 'champion', parent: 'fighter', rules: '2024', name: 'Champion', data: { id: 'champion', name: 'Champion', features: [] }, deps: [{ kind: 'class', key: 'fighter', rules: '2024', required: true }] };
const orphan = { kind: 'subclass', key: 'lost-order', parent: 'paladin', rules: '2024', name: 'Lost Order', data: { id: 'lost-order', features: [] }, deps: [{ kind: 'class', key: 'paladin', rules: '2024', required: true }] };
let pv = await rpc(db, admin, 'content_import_preview', { p_scope: 'site', p_campaign: null, p_entries: [fighter, champ, orphan, spell('zap')] });
ok(pv.entries.every((e) => e.status === 'new'), 'preview: everything new');
ok(pv.entries.find((e) => e.key === 'champion').missing.length === 0, 'preview: dependency satisfied by the same file');
ok(pv.entries.find((e) => e.key === 'lost-order').missing[0].key === 'paladin', 'preview: missing parent class reported');
ok((await rpc(db, admin, 'content_manifest')).items.filter((i) => i.scope === 'site').length === 0, 'preview changes nothing');
await throws(rpc(db, admin, 'content_import_commit', { p_scope: 'site', p_campaign: null, p_source: SRC, p_filename: 'dup.json', p_entries: [spell('zap'), spell('zap')] }), /lists spell "zap" twice/, 'duplicate inside one file rejected');
await throws(rpc(db, admin, 'content_import_commit', { p_scope: 'site', p_campaign: null, p_source: SRC, p_filename: 'bad.json', p_entries: [spell('Bad Id')] }), /Bad id/, 'bad ids rejected with a clear message');
await throws(rpc(db, admin, 'content_import_commit', { p_scope: 'site', p_campaign: null, p_source: Object.assign({}, SRC, { kind: 'pirated' }), p_filename: 'x.json', p_entries: [spell('zap')] }), /Source kind/, 'source kind must be one of the known kinds');

// ---------- 4. Commit ----------
let c1 = await rpc(db, admin, 'content_import_commit', { p_scope: 'site', p_campaign: null, p_source: SRC, p_filename: 'brew-v1.json', p_entries: [fighter, champ, spell('zap'), spell('fizz')] });
ok(c1.created === 4 && c1.importId, 'commit creates 4 entries');
man = await rpc(db, p1, 'content_manifest');
const zap = man.items.find((i) => i.key === 'zap');
ok(zap && zap.current === 1 && zap.enabled && man.revs['site:'] >= 1, 'players see site entries and a revision number');
ok(man.sources.find((s) => s.key === 'my-homebrew').license === 'Private use', 'source licensing recorded');
const again = await rpc(db, admin, 'content_import_commit', { p_scope: 'site', p_campaign: null, p_source: SRC, p_filename: 'brew-v1.json', p_entries: [fighter, champ, spell('zap'), spell('fizz')] });
ok(again.unchanged === 4 && again.importId === null, 're-importing the same file changes nothing and adds no history');
pv = await rpc(db, admin, 'content_import_preview', { p_scope: 'site', p_campaign: null, p_entries: [spell('zap', { level: 2 }), spell('fizz'), Object.assign(spell('zap-two'), { name: 'zap' })] });
ok(pv.entries[0].status === 'update' && pv.entries[0].current.version === 1, 'changed entry previews as an update');
ok(pv.entries[1].status === 'unchanged', 'identical entry previews as unchanged');
ok(pv.entries[2].possibleDuplicates.length === 1 && pv.entries[2].possibleDuplicates[0].key === 'zap', 'same name under a different id flagged as a possible duplicate');
const c2 = await rpc(db, admin, 'content_import_commit', { p_scope: 'site', p_campaign: null, p_source: SRC, p_filename: 'brew-v2.json', p_entries: [spell('zap', { level: 2 }), spell('fizz')] });
ok(c2.updated === 1 && c2.unchanged === 1, 'second import: 1 updated, 1 unchanged');

// ---------- 5. Characters: relational usage, pins, progression ----------
const ch1 = uuid();
const pins = (v) => ({ [zap.id]: { v, role: 'spell' }, [bh.id]: { v: 1, role: 'class' } });
await rpc(db, p1, 'save_character', { p_id: ch1, p_name: 'Nyx', p_data: { name: 'Nyx', ruleset: '2024', content: pins(1),
  history: [{ seq: 1, kind: 'create', level: 1 }, { seq: 2, kind: 'level', level: 2, cls: 'lib-x' }] }, p_stats: { hpMax: 20 } });
let rows = (await db.query('select item_id, version from character_content where character_id = $1 order by role', [ch1])).rows;
ok(rows.length === 2 && rows.find((r) => r.item_id === zap.id).version === 1, 'character usage stored relationally (zap v1 while library has v2)');
let det = await rpc(db, admin, 'content_item_detail', { p_item: zap.id });
ok(det.current === 2 && det.versions.find((v) => v.version === 1).usedBy === 1 && det.versions.find((v) => v.version === 2).usedBy === 0, 'detail shows library v2 vs character v1');
ok(det.usage[0].name === 'Nyx' && det.usage[0].version === 1, 'Admin sees which characters use which version');
ok((await rpc(db, p2, 'content_item_detail', { p_item: zap.id })).usage === null, 'players do not see other characters\' usage');
await rpc(db, p1, 'save_character', { p_id: ch1, p_name: 'Nyx', p_data: { name: 'Nyx', ruleset: '2024', content: Object.assign(pins(2), { [uuid()]: { v: 1 } }, { [zap.id]: { v: 99 } }) }, p_stats: {} });
rows = (await db.query('select item_id, version from character_content where character_id = $1', [ch1])).rows;
ok(rows.length === 1 && rows[0].item_id === bh.id, 'unknown items and versions are not recorded');
await rpc(db, p1, 'save_character', { p_id: ch1, p_name: 'Nyx', p_data: { name: 'Nyx', ruleset: '2024', content: pins(2),
  history: [{ seq: 3, kind: 'update', item: zap.id, from: 1, to: 2 }] }, p_stats: {} });
rows = (await db.query('select version from character_content where character_id = $1 and item_id = $2', [ch1, zap.id])).rows;
ok(rows[0].version === 2, 'player applied the update: now on v2');
await throws(db.query('delete from content_versions where item_id = $1 and version = 2', [zap.id]), /foreign key/, 'a version in use cannot be deleted');
let hist = await rpc(db, p1, 'character_history', { p_id: ch1 });
ok(hist.length === 3 && hist.map((h) => h.seq).join() === '1,2,3', 'progression history kept (append-only, even when a later save omits earlier events)');
await rpc(db, p1, 'save_character', { p_id: ch1, p_name: 'Nyx', p_data: { name: 'Nyx', ruleset: '2024', content: pins(2), history: [{ seq: 2, kind: 'level', level: 2, cls: 'CHANGED' }] }, p_stats: {} });
hist = await rpc(db, p1, 'character_history', { p_id: ch1 });
ok(hist.find((h) => h.seq === 2).cls === 'lib-x', 'recorded history cannot be rewritten');
await throws(rpc(db, p2, 'character_history', { p_id: ch1 }), /not found/, 'other players cannot read a character\'s history');
ok((await asUser(db, out, 'select * from character_progression')).rows.length === 0, 'outsiders see no progression rows');
ok((await asUser(db, p1, 'select * from character_content where character_id = $1', [ch1])).rows.length === 2, 'owners can read their own content usage');
ok((await asUser(db, out, 'select * from character_content')).rows.length === 0, 'outsiders see no content usage rows');

// ---------- 6. Rollback ----------
let hl = await rpc(db, admin, 'content_imports_list', { p_scope: 'site', p_campaign: null });
ok(hl.length === 2 && hl[0].filename === 'brew-v2.json' && hl[0].items.length === 1, 'import history lists each import and what it changed');
await throws(rpc(db, admin, 'content_import_rollback', { p_import: c1.importId }), /newer import changed the same entries/, 'cannot roll back under a newer import');
await rpc(db, admin, 'content_import_rollback', { p_import: c2.importId });
man = await rpc(db, admin, 'content_manifest');
ok(man.items.find((i) => i.key === 'zap').current === 1, 'rollback: zap back to v1');
rows = (await db.query('select version from character_content where character_id = $1 and item_id = $2', [ch1, zap.id])).rows;
ok(rows[0].version === 2, 'rollback never changes a character: Nyx still uses v2');
await throws(rpc(db, admin, 'content_import_rollback', { p_import: c2.importId }), /already rolled back/, 'no double rollback');
await rpc(db, admin, 'content_import_rollback', { p_import: c1.importId });
man = await rpc(db, admin, 'content_manifest');
ok(['fighter', 'champion', 'zap', 'fizz'].every((k) => man.items.find((i) => i.key === k).enabled === false), 'rollback: entries the import created are disabled, not deleted');
const c3 = await rpc(db, admin, 'content_import_commit', { p_scope: 'site', p_campaign: null, p_source: SRC, p_filename: 'brew-v1-again.json', p_entries: [fighter, champ] });
ok(c3.reenabled === 2, 're-importing rolled-back entries switches them back on');
hl = await rpc(db, admin, 'content_imports_list', { p_scope: 'site', p_campaign: null });
ok(hl.filter((x) => x.status === 'rolled_back').length === 2, 'history keeps rolled-back imports');

// ---------- 7. Enable/disable, set current ----------
await rpc(db, admin, 'content_set_enabled', { p_items: [zap.id], p_enabled: false });
ok((await rpc(db, p1, 'content_manifest')).items.find((i) => i.key === 'zap').disabledReason === 'manual', 'Admin disables an entry');
const c4 = await rpc(db, admin, 'content_import_commit', { p_scope: 'site', p_campaign: null, p_source: SRC, p_filename: 'x.json', p_entries: [spell('zap')] });
ok(c4.unchanged === 1 && (await rpc(db, p1, 'content_manifest')).items.find((i) => i.key === 'zap').enabled === false, 'importing never re-enables a manually disabled entry');
await throws(rpc(db, dm, 'content_set_enabled', { p_items: [zap.id], p_enabled: true }), /Only the site Admin/, 'DMs cannot manage site entries');
await rpc(db, admin, 'content_set_current', { p_item: zap.id, p_version: 2 });
ok((await rpc(db, p1, 'content_manifest')).items.find((i) => i.key === 'zap').current === 2, 'Admin points an entry at another version');
await throws(rpc(db, admin, 'content_set_current', { p_item: zap.id, p_version: 7 }), /doesn't exist/, 'cannot point at a missing version');
const back = await rpc(db, admin, 'content_import_commit', { p_scope: 'site', p_campaign: null, p_source: SRC, p_filename: 'x.json', p_entries: [spell('zap')] });
ok(back.updated === 1 && (await rpc(db, admin, 'content_item_detail', { p_item: zap.id })).versions.length === 2, 'importing old data reuses the old version (no duplicate versions)');

// ---------- 8. Dependents ----------
det = await rpc(db, admin, 'content_item_detail', { p_item: man.items.find((i) => i.key === 'fighter').id });
ok(det.dependents.some((d) => d.key === 'champion'), 'entry detail lists what depends on it');

// ---------- 9. Campaign rulesets + character compatibility ----------
let camp = await rpc(db, dm, 'campaign_detail', { p_id: C });
ok(JSON.stringify(camp.rulesets) === '["2024"]' && camp.allowMixed === false, 'campaigns default to 2024 only, no mixing');
const old = uuid(); await rpc(db, p2, 'save_character', { p_id: old, p_name: 'Oldie', p_data: { name: 'Oldie', ruleset: '2014' }, p_stats: {} });
await throws(rpc(db, p2, 'choose_campaign_character', { p_campaign: C, p_character: old }), /uses 2014 rules; this campaign allows 2024/, '2014 character blocked from a 2024-only campaign');
await throws(rpc(db, dm, 'campaign_set_rulesets', { p_campaign: C, p_rulesets: ['2024'], p_allow_mixed: true }), /needs both/, 'mixing needs both rulesets');
await throws(rpc(db, p1, 'campaign_set_rulesets', { p_campaign: C, p_rulesets: ['2014'], p_allow_mixed: false }), /Only the DM/, 'players cannot change rulesets');
camp = await rpc(db, dm, 'campaign_set_rulesets', { p_campaign: C, p_rulesets: ['2024', '2014'], p_allow_mixed: false });
ok(camp.rulesets.length === 2, 'DM enables both rulesets');
await rpc(db, p2, 'choose_campaign_character', { p_campaign: C, p_character: old });
ok(true, '2014 character allowed once 2014 is on');
const mixed = uuid(); await rpc(db, p2, 'save_character', { p_id: mixed, p_name: 'Mixy', p_data: { name: 'Mixy', ruleset: 'mixed' }, p_stats: {} });
await throws(rpc(db, p2, 'choose_campaign_character', { p_campaign: C, p_character: mixed }), /doesn't allow mixing/, 'mixed character needs mixing switched on');
await rpc(db, dm, 'campaign_set_rulesets', { p_campaign: C, p_rulesets: ['2014', '2024'], p_allow_mixed: true });
await rpc(db, p2, 'choose_campaign_character', { p_campaign: C, p_character: mixed });
ok(true, 'mixed character allowed once the DM enables mixing');
await throws(rpc(db, p2, 'choose_campaign_character', { p_campaign: C, p_character: ch1 }), /belongs to someone else/, 'cannot bring someone else\'s character');
const review = uuid(); await rpc(db, p1, 'save_character', { p_id: review, p_name: 'Unsure', p_data: { name: 'Unsure', rulesetReview: true }, p_stats: {} });
rows = (await db.query('select ruleset, ruleset_review from characters where id = $1', [review])).rows;
ok(rows[0].ruleset === null && rows[0].ruleset_review === true, 'uncertain characters are flagged for review, not assumed 2024');

// ---------- 9b. Confirming a migrated entry's ruleset ----------
const assumed = (await rpc(db, dm, 'content_manifest')).items.find((i) => i.rulesAssumed && i.campaignId === C);
await throws(rpc(db, p1, 'content_set_rules_info', { p_item: assumed.id, p_compatible: [], p_confirm: true }), /DM/, 'players cannot confirm rulesets');
const conf = await rpc(db, dm, 'content_set_rules_info', { p_item: assumed.id, p_compatible: ['2014', 'bogus', '2024'], p_confirm: true });
ok(conf.rulesAssumed === false && JSON.stringify(conf.compatible) === '["2014"]', 'DM confirms the ruleset; compatible keeps only the other real ruleset');
ok(conf.current === assumed.current, 'confirming a ruleset does not create a new version');

// ---------- 10. Visibility of versions ----------
const campItem = (await rpc(db, p1, 'content_manifest')).items.find((i) => i.scope === 'campaign');
ok((await rpc(db, out, 'content_fetch', { p_refs: [[campItem.id, 1]] })).length === 0, 'outsiders cannot fetch campaign versions');
ok((await asUser(db, out, 'select * from content_versions where item_id = $1', [campItem.id])).rows.length === 0, 'outsiders cannot read campaign versions via table');
ok((await rpc(db, out, 'content_fetch', { p_refs: [[zap.id, 1]] })).length === 1, 'anyone signed in can fetch site versions');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
