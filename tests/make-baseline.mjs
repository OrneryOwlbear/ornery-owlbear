// Records what every corpus character calculates to with a given copy of the engine.
//   node tests/make-baseline.mjs <projectDir> <outFile>
import { writeFileSync } from 'node:fs';
import { loadEngine, buildCorpus, buildPackCorpus, snapshot, TEST_PACK } from './corpus.mjs';
const dir = process.argv[2]; const out = process.argv[3];
const W = loadEngine(dir); const E = W.Engine; E.loadContent([W.SRD_CONTENT]);
const chars = buildCorpus(E);
const snaps = {}; for (const ch of chars) snaps[ch.id] = snapshot(E, ch);
E.loadContent([W.SRD_CONTENT, TEST_PACK]);
const pchars = buildPackCorpus(E);
for (const ch of pchars) snaps[ch.id] = snapshot(E, ch);
writeFileSync(out, JSON.stringify({ characters: [...chars, ...pchars], snapshots: snaps }));
console.log(`baseline: ${chars.length + pchars.length} characters → ${out}`);
