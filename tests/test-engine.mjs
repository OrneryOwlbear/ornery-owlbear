// Character preservation test: every baseline character must calculate exactly as it did before.
//   node tests/test-engine.mjs [projectDir]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadEngine, snapshot, TEST_PACK } from './corpus.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const dir = process.argv[2] || here + '..';
const base = JSON.parse(readFileSync(here + 'baseline/pre-library.json', 'utf8'));
let pass = 0, fail = 0; const fails = [];
// Deliberate, documented changes since the baseline. Anything else that differs is a failure.
//  1. SRD data fix: Cleric "Divine Intervention" pointed at a resource that was never defined (its Use button
//     tracked nothing). Clerics of level 10+ now get that resource (1 use per Long Rest). Found by the library's checks.
const INTENTIONAL = [
  (path, a, b) => /\.resources$/.test(path) && b.length === a.length + 1 && b.some((r) => r.id === 'intervention') && !a.some((r) => r.id === 'intervention')
    && JSON.stringify(b.filter((r) => r.id !== 'intervention')) === JSON.stringify(a),
];
const allowed = (path, a, b) => INTENTIONAL.some((f) => f(path, a, b));

function diff(a, b, path = '') {
  if (a === b) return null;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return `${path}: ${JSON.stringify(a)?.slice(0, 80)} → ${JSON.stringify(b)?.slice(0, 80)}`;
  if (Array.isArray(a) !== Array.isArray(b)) return `${path}: array/object mismatch`;
  if (Array.isArray(a) && a.length !== b.length && !allowed(path, a, b)) return `${path}: ${a.length} items → ${b.length}`;
  if (Array.isArray(a) && a.length !== b.length) return null;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (!(k in a)) continue; // new fields added by newer code are allowed; nothing may change or disappear
    if (!(k in b)) return `${path}.${k}: missing now`;
    const d = diff(a[k], b[k], `${path}.${k}`); if (d) return d;
  }
  return null;
}

export function runPreservation(W, prepare) {
  const E = W.Engine;
  for (const ch0 of base.characters) {
    const ch = JSON.parse(JSON.stringify(ch0));
    E.loadContent(ch.id.startsWith('pack-') ? [W.SRD_CONTENT, TEST_PACK] : [W.SRD_CONTENT]);
    if (prepare) prepare(E, ch);
    const now = snapshot(E, ch);
    const d = diff(base.snapshots[ch0.id], now, ch0.name);
    if (d) { fail++; fails.push(d); } else pass++;
  }
  return { pass, fail, fails };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const W = loadEngine(dir);
  const r = runPreservation(W);
  for (const f of r.fails.slice(0, 15)) console.log('  ✗', f);
  console.log(`\n${r.pass} characters identical, ${r.fail} changed`);
  process.exit(r.fail ? 1 : 0);
}
