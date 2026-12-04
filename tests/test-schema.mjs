import { makeDb, rpc, asUser, signUp } from './db.mjs';
let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; } else { fail++; console.log('  ✗ FAIL:', msg); } };
const throws = async (p, re, msg) => { try { await p; fail++; console.log('  ✗ FAIL (no error):', msg); } catch (e) { if (re.test(e.message)) pass++; else { fail++; console.log('  ✗ FAIL wrong error:', msg, '→', e.message); } } };
const uuid = () => crypto.randomUUID();

const db = await makeDb();
console.log('schema loaded');
const alice = await signUp(db, 'Alice@Example.com', 'Alice');
const bob = await signUp(db, 'bob@example.com', 'Bob');
const cara = await signUp(db, 'cara@example.com', 'Cara');
const dan = await signUp(db, 'dan@example.com', 'Dan');
const eve = await signUp(db, 'eve@example.com', 'Eve');

// --- profiles & roles
let me = await rpc(db, alice, 'me');
ok(me.role === 'dm' && me.isAdmin === true, 'first user is admin + DM');
me = await rpc(db, bob, 'me');
ok(me.role === 'player' && !me.isAdmin && me.characterLimit === 4, 'new user is player with limit 4');
await throws(rpc(db, bob, 'admin_set_role', { p_user: cara, p_role: 'dm' }), /Admins only/, 'non-admin cannot promote');
let users = await rpc(db, alice, 'admin_set_role', { p_user: cara, p_role: 'dm' });
ok(users.find((x) => x.id === cara).role === 'dm', 'admin promotes Cara');
await rpc(db, alice, 'admin_set_role', { p_user: cara, p_role: 'player' });
await throws(rpc(db, null, 'me'), /permission denied|sign in/i, 'anon cannot call RPCs');

// --- characters + limit
const stats = (hpMax, extra = {}) => Object.assign({ hpMax, ac: 15, init: 2, summary: 'Level 3 Dwarf Fighter', level: 3 }, extra);
const bobChars = [];
for (let i = 0; i < 4; i++) { const id = uuid(); bobChars.push(id); await rpc(db, bob, 'save_character', { p_id: id, p_name: 'Bob' + i, p_data: { name: 'Bob' + i, species: i === 0 ? 'human' : 'dwarf' }, p_stats: stats(30) }); }
await throws(rpc(db, bob, 'save_character', { p_id: uuid(), p_name: 'Fifth', p_data: {}, p_stats: {} }), /up to 4 characters/, '5th character blocked');
ok((await rpc(db, bob, 'my_characters')).length === 4, 'Bob has 4 characters');
await rpc(db, bob, 'save_character', { p_id: bobChars[0], p_name: 'Brakka', p_data: { name: 'Brakka', species: 'human' }, p_stats: stats(31) });
ok((await rpc(db, bob, 'my_characters'))[0].name === 'Brakka', 'update existing character');
await throws(rpc(db, cara, 'save_character', { p_id: bobChars[0], p_name: 'Hijack', p_data: {}, p_stats: {} }), /belongs to someone else/, 'cannot overwrite another user’s character');
const caraChar = uuid(); await rpc(db, cara, 'save_character', { p_id: caraChar, p_name: 'Ilvara', p_data: { name: 'Ilvara' }, p_stats: stats(22) });
const danChar = uuid(); await rpc(db, dan, 'save_character', { p_id: danChar, p_name: 'Thorn', p_data: { name: 'Thorn' }, p_stats: stats(40) });
let rows = (await asUser(db, bob, 'select id from characters')).rows;
ok(rows.length === 4, 'Bob sees only his characters via table');
await throws(asUser(db, bob, `update characters set inspiration = 5`), /permission denied/, 'no direct table writes');
await throws(asUser(db, bob, `select public.hsi_apply_char_hp($1, 0, 999, 0, null)`, [caraChar]), /permission denied/, 'internal helpers not callable');
await throws(asUser(db, bob, 'select email from profiles'), /permission denied/, 'email column hidden');

// --- set hp clamps
let hp = await rpc(db, bob, 'set_character_hp', { p_id: bobChars[0], p_hp: 99, p_temp: 3 });
ok(hp.hp === 31 && hp.hpTemp === 3, 'HP clamped to max');
await rpc(db, bob, 'set_character_hp', { p_id: bobChars[0], p_hp: 31, p_temp: 0 });

// --- campaigns
await throws(rpc(db, bob, 'create_campaign', { p_name: 'Nope', p_description: '' }), /Only DMs/, 'players cannot create campaigns');
let camp = await rpc(db, alice, 'create_campaign', { p_name: 'Lost Mine', p_description: 'Phandelver' });
ok(camp.isDm && /^[A-Z0-9]{6}$/.test(camp.inviteCode), 'campaign created with invite code');
const C = camp.id;
camp = await rpc(db, alice, 'add_player_by_email', { p_campaign: C, p_email: ' BOB@example.com ' });
ok(camp.members.length === 1, 'DM adds Bob by email (case-insensitive)');
await throws(rpc(db, alice, 'add_player_by_email', { p_campaign: C, p_email: 'bob@example.com' }), /already in/, 'duplicate add blocked');
await throws(rpc(db, alice, 'add_player_by_email', { p_campaign: C, p_email: 'ghost@example.com' }), /No account/, 'unknown email');
await throws(rpc(db, bob, 'add_player_by_email', { p_campaign: C, p_email: 'cara@example.com' }), /Only the DM/, 'players cannot add players');
await rpc(db, alice, 'add_player_by_email', { p_campaign: C, p_email: 'cara@example.com' });
const code = camp.inviteCode;
ok((await rpc(db, dan, 'join_campaign', { p_code: code.toLowerCase() })) === C, 'Dan joins by invite code');
await throws(rpc(db, dan, 'join_campaign', { p_code: 'ZZZZZZ' }), /No campaign/, 'bad invite code');
await throws(rpc(db, bob, 'choose_campaign_character', { p_campaign: C, p_character: caraChar }), /belongs to someone else/, 'cannot bring someone else’s character');
await rpc(db, bob, 'choose_campaign_character', { p_campaign: C, p_character: bobChars[0] });
await rpc(db, cara, 'choose_campaign_character', { p_campaign: C, p_character: caraChar });
await rpc(db, dan, 'choose_campaign_character', { p_campaign: C, p_character: danChar });
let mine = await rpc(db, bob, 'my_campaigns');
ok(mine.length === 1 && mine[0].myCharacterId === bobChars[0] && !mine[0].isDm && mine[0].dmName === 'Alice', 'my_campaigns for player');

// visibility
rows = (await asUser(db, alice, 'select id from characters order by name')).rows.map((r) => r.id);
ok(rows.length === 3 && rows.includes(bobChars[0]) && !rows.includes(bobChars[1]), 'DM sees only campaign characters');
rows = (await asUser(db, cara, 'select id from characters')).rows;
ok(rows.length === 1, 'players cannot see party characters directly');
rows = (await asUser(db, cara, 'select display_name from profiles order by display_name')).rows.map((r) => r.display_name);
ok(JSON.stringify(rows) === JSON.stringify(['Alice', 'Bob', 'Cara', 'Dan']), 'profiles visible to campaign-mates only: ' + rows);
let det = await rpc(db, cara, 'campaign_detail', { p_id: C });
const bobMember = det.members.find((m) => m.name === 'Bob');
ok(det.inviteCode == null && bobMember.character.hp === undefined && bobMember.character.name === 'Brakka', 'player view hides others’ HP and invite code');
det = await rpc(db, alice, 'campaign_detail', { p_id: C });
ok(det.members.find((m) => m.name === 'Bob').character.hp === 31, 'DM sees HP');
await throws(rpc(db, eve, 'campaign_detail', { p_id: C }), /not found/, 'outsider cannot see campaign');
let full = await rpc(db, alice, 'campaign_character', { p_campaign: C, p_character: bobChars[0] });
ok(full.data.name === 'Brakka' && full.ownerName === 'Bob', 'DM reads full character');
await throws(rpc(db, cara, 'campaign_character', { p_campaign: C, p_character: bobChars[0] }), /not found/, 'player cannot read other’s full character');

// --- inspiration
let g = await rpc(db, alice, 'grant_inspiration', { p_campaign: C, p_characters: [bobChars[0], caraChar], p_message: 'Great roleplay!' });
ok(g.length === 2 && g[0].total === 1, 'inspiration granted to two characters');
await throws(rpc(db, bob, 'grant_inspiration', { p_campaign: C, p_characters: [bobChars[0]], p_message: '' }), /Only the DM/, 'players cannot grant');
await throws(rpc(db, alice, 'grant_inspiration', { p_campaign: C, p_characters: [bobChars[1]], p_message: '' }), /Pick at least one/, 'grant only to campaign characters');
let pend = await rpc(db, bob, 'pending_events');
ok(pend.length === 2 && pend.some((e) => e.kind === 'inspiration' && e.payload.message === 'Great roleplay!' && e.payload.from === 'Alice'), 'Bob has pending inspiration event');
rows = (await asUser(db, cara, `select kind, target_user from campaign_events where kind = 'inspiration'`)).rows;
ok(rows.length === 1 && rows[0].target_user === cara, 'Cara only sees her own inspiration event');
await rpc(db, bob, 'mark_events_seen', { p_ids: pend.map((e) => e.id) });
ok((await rpc(db, bob, 'pending_events')).length === 0, 'events marked seen');
for (let i = 0; i < 6; i++) await rpc(db, alice, 'grant_inspiration', { p_campaign: C, p_characters: [bobChars[0]], p_message: '' });
ok((await rpc(db, bob, 'my_characters'))[0].inspiration === 5, 'inspiration capped at 5');
ok(await rpc(db, bob, 'spend_inspiration', { p_id: bobChars[0] }) === 4, 'spend inspiration');
pend = await rpc(db, alice, 'pending_events');
ok(pend.some((e) => e.kind === 'inspiration_spent' && e.payload.characterName === 'Brakka'), 'DM notified of spend');
await throws(rpc(db, cara, 'spend_inspiration', { p_id: bobChars[0] }), /No Inspiration/, 'cannot spend someone else’s');
ok(await rpc(db, cara, 'rest_inspiration', { p_id: caraChar }) === 1, 'rest keeps existing inspiration');

// --- DM hp
let r = await rpc(db, alice, 'dm_adjust_hp', { p_campaign: C, p_character: caraChar, p_dmg: 0, p_heal: 0, p_temp: 5 });
r = await rpc(db, alice, 'dm_adjust_hp', { p_campaign: C, p_character: caraChar, p_dmg: 8, p_heal: 0, p_temp: 0 });
ok(r.hp === 19 && r.hpTemp === 0 && r.delta === -8, 'DM damage uses temp HP first: ' + JSON.stringify(r));
pend = await rpc(db, cara, 'pending_events');
ok(pend.filter((e) => e.kind === 'hp').length === 2, 'player notified of HP changes');

// --- encounter
let st = await rpc(db, alice, 'encounter_op', { p_campaign: C, p_op: { type: 'open' } });
ok(st.entries.length === 3 && st.entries.every((e) => e.kind === 'pc'), 'open adds the party: ' + st.entries.length);
await throws(rpc(db, bob, 'encounter_op', { p_campaign: C, p_op: { type: 'addEnemies', name: 'Goblin' } }), /Only the DM/, 'players cannot add enemies');
st = await rpc(db, bob, 'encounter_op', { p_campaign: C, p_op: { type: 'setInit', init: 18 } });
const bobEntry = st.entries.find((e) => e.charId === bobChars[0]);
ok(bobEntry.init === 18 && bobEntry.hp === 31, 'player sets own initiative and sees own HP');
const caraEntry = st.entries.find((e) => e.charId === caraChar);
await throws(rpc(db, bob, 'encounter_op', { p_campaign: C, p_op: { type: 'setInit', id: caraEntry.id, init: 1 } }), /own initiative/, 'cannot set others’ initiative');
ok(caraEntry.hp === undefined, 'player cannot see party HP in encounter');
await rpc(db, cara, 'encounter_op', { p_campaign: C, p_op: { type: 'setInit', init: 12 } });
st = await rpc(db, alice, 'encounter_op', { p_campaign: C, p_op: { type: 'addEnemies', name: 'Goblin', count: 3, bonus: 2, init: 15, hp: '2d6', ac: 15 } });
ok(st.entries.filter((e) => e.name.startsWith('Goblin ')).length === 3 && st.entries.every((e) => e.kind === 'pc' || (e.hp >= 2 && e.hp <= 12)), 'three goblins with rolled HP');
await throws(rpc(db, alice, 'encounter_op', { p_campaign: C, p_op: { type: 'addEnemies', name: 'Ogre', hp: 'lots' } }), /number or dice/, 'bad HP formula');
st = await rpc(db, alice, 'encounter_op', { p_campaign: C, p_op: { type: 'addEnemies', name: 'Ogre', init: 5, hp: '59', ac: 11 } });
st = await rpc(db, alice, 'encounter_op', { p_campaign: C, p_op: { type: 'start' } });
ok(st.started && st.round === 1, 'combat started');
const order = st.entries.map((e) => e.name + ':' + (e.init ?? '-'));
ok(order[0] === 'Brakka:18' && order[1].startsWith('Goblin') && order[4] === 'Ilvara:12' && order[5] === 'Ogre:5', 'sorted order: ' + order.join(' '));
ok(st.turnId === st.entries[0].id, 'first turn = top of order');
const pst = await rpc(db, cara, 'encounter_state', { p_campaign: C });
ok(pst.entries.filter((e) => e.kind === 'enemy').every((e) => e.hp === undefined && e.ac === undefined), 'players never see enemy HP/AC');
await throws(rpc(db, cara, 'encounter_op', { p_campaign: C, p_op: { type: 'next' } }), /isn't your turn/, 'only current player can end turn');
st = await rpc(db, bob, 'encounter_op', { p_campaign: C, p_op: { type: 'next', expect: st.turnId } });
ok(st.turnId === st.entries[1].id, 'player ends own turn');
const again = await rpc(db, alice, 'encounter_op', { p_campaign: C, p_op: { type: 'next', expect: st.entries[0].id } });
ok(again.turnId === st.turnId && again.v === st.v, 'stale double-tap ignored');
// kill current goblin → skipped
const g1 = st.entries[1];
st = await rpc(db, alice, 'encounter_op', { p_campaign: C, p_op: { type: 'hp', id: g1.id, dmg: 99 } });
const g1now = st.entries.find((e) => e.id === g1.id);
ok(g1now.hp === 0 && g1now.out === true && st.turnId === st.entries[2].id, 'dead enemy marked out and turn advanced');
ok(st.log[0] === g1.name + ' drops', 'log says it dropped');
// DM damages a PC through the encounter → character updated + event
st = await rpc(db, alice, 'encounter_op', { p_campaign: C, p_op: { type: 'hp', id: bobEntry.id, dmg: 7 } });
ok(st.entries.find((e) => e.id === bobEntry.id).hp === 24, 'encounter damage hits the character sheet');
ok((await rpc(db, bob, 'my_characters'))[0].hp === 24, 'character row updated');
// cycle to next round
for (let i = 0; i < 5; i++) st = await rpc(db, alice, 'encounter_op', { p_campaign: C, p_op: { type: 'next' } });
ok(st.round === 2 && st.turnId === st.entries[0].id, 'wraps to round 2, skipping the dead goblin: ' + JSON.stringify({round: st.round, turn: st.entries.find(e=>e.id===st.turnId)?.name, order: st.entries.map(e=>e.name+(e.out?'(out)':''))}));
st = await rpc(db, alice, 'encounter_op', { p_campaign: C, p_op: { type: 'prev' } });
ok(st.round === 1, 'prev goes back a round');
// late initiative change places correctly
st = await rpc(db, alice, 'encounter_op', { p_campaign: C, p_op: { type: 'setInit', id: st.entries.find((e) => e.name === 'Ogre').id, init: 20 } });
ok(st.entries[0].name === 'Ogre', 'changed initiative re-places combatant');
// move
st = await rpc(db, alice, 'encounter_op', { p_campaign: C, p_op: { type: 'move', id: st.entries[0].id, dir: 1 } });
ok(st.entries[1].name === 'Ogre', 'manual move');
// late joiner gets added to running encounter
const fay = await signUp(db, 'fay@example.com', 'Fay');
const fayChar = uuid(); await rpc(db, fay, 'save_character', { p_id: fayChar, p_name: 'Wren', p_data: {}, p_stats: stats(18) });
await rpc(db, fay, 'join_campaign', { p_code: code });
await rpc(db, fay, 'choose_campaign_character', { p_campaign: C, p_character: fayChar });
st = await rpc(db, alice, 'encounter_state', { p_campaign: C });
ok(st.entries.some((e) => e.name === 'Wren'), 'late character auto-added to running encounter');
// players cap
for (const n of ['g1', 'g2']) { const id = await signUp(db, n + '@x.com', n); await rpc(db, alice, 'add_player_by_email', { p_campaign: C, p_email: n + '@x.com' }); }
const h = await signUp(db, 'h@x.com', 'h');
await throws(rpc(db, h, 'join_campaign', { p_code: code }), /full \(6 players max\)/, '7th player blocked');
// remove / leave
await throws(rpc(db, cara, 'remove_member', { p_campaign: C, p_user: bob }), /Only the DM/, 'player cannot remove others');
await rpc(db, fay, 'remove_member', { p_campaign: C, p_user: fay });
st = await rpc(db, alice, 'encounter_state', { p_campaign: C });
ok(!st.entries.some((e) => e.name === 'Wren'), 'leaving removes them from the encounter');
// end
ok((await rpc(db, alice, 'encounter_op', { p_campaign: C, p_op: { type: 'end' } })) === null, 'end returns null');
ok((await rpc(db, bob, 'encounter_state', { p_campaign: C })) === null, 'no active encounter after end');
// min players: new campaign with 1 player can't start
const c2 = (await rpc(db, alice, 'create_campaign', { p_name: 'Solo', p_description: '' })).id;
await rpc(db, alice, 'add_player_by_email', { p_campaign: c2, p_email: 'dan@example.com' });
await rpc(db, alice, 'encounter_op', { p_campaign: c2, p_op: { type: 'open' } });
await rpc(db, alice, 'encounter_op', { p_campaign: c2, p_op: { type: 'addEnemies', name: 'Rat', init: 3 } });
await throws(rpc(db, alice, 'encounter_op', { p_campaign: c2, p_op: { type: 'start' } }), /at least 2 players/, 'min 2 players to start');
// events visibility & campaign detail feed
det = await rpc(db, bob, 'campaign_detail', { p_id: C });
ok(det.events.every((e) => e.kind !== 'inspiration' || e.targetName === 'Bob'), 'feed shows only Bob’s own targeted events');
// delete
await throws(rpc(db, bob, 'delete_campaign', { p_id: C }), /Only the DM/, 'player cannot delete campaign');
await rpc(db, bob, 'delete_character', { p_id: bobChars[3] });
ok((await rpc(db, bob, 'me')).characterCount === 3, 'character deleted');
// update profile
ok((await rpc(db, bob, 'update_profile', { p_display_name: '  Bobby <b> ' })).displayName === 'Bobby b', 'display name cleaned');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
