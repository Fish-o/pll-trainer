#!/usr/bin/env node
/* Sanity checks for the cube model and the PLL table. Run: node tools/verify.js */
'use strict';

const path = require('path');
const CK = require(path.join(__dirname, '..', 'src', 'cube.js'));

let failures = 0;
function ok(name, cond, extra) {
  if (cond) { console.log('  \u2713 ' + name); return true; }
  failures++;
  console.log('  \u2717 ' + name + (extra ? '  -> ' + extra : ''));
  return false;
}
function eq(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

console.log('\n== cube model ==');
const S = CK.SOLVED;

ok('solved state is solved', CK.isSolved(S));
ok('U^4 = identity', eq(CK.apply(S, 'U U U U'), S));
ok('R^4 = identity', eq(CK.apply(S, 'R R R R'), S));
ok('F^4 = identity', eq(CK.apply(S, 'F F F F'), S));
ok('x^4 = identity', eq(CK.apply(S, 'x x x x'), S));
ok('y^4 = identity', eq(CK.apply(S, 'y y y y'), S));
ok('z^4 = identity', eq(CK.apply(S, 'z z z z'), S));
ok('(R U R\' U\')^6 = identity', eq(CK.apply(S, "R U R' U' R U R' U' R U R' U' R U R' U' R U R' U' R U R' U'"), S));
ok('R + M\' + L\' = x', eq(CK.apply(S, "R M' L'"), CK.apply(S, 'x')));
ok('quoted algorithm round-trips', CK.invertAlg(CK.invertAlg("R U2 R' M' x y2")) === "R U2 R' M' x y2",
  CK.invertAlg(CK.invertAlg("R U2 R' M' x y2")));

// Sticker cycles: R sends U9 -> B1, F9 -> U9; U sends F1 -> L1.
ok('R: U9 -> B1', CK.apply(S, 'R')[CK.faceletIndex('B', 0, 0)] === 'U');
ok('R: F9 -> U9', CK.apply(S, 'R')[CK.faceletIndex('U', 2, 2)] === 'F');
ok('U: F1 -> L1', CK.apply(S, 'U')[CK.faceletIndex('L', 0, 0)] === 'F');
ok('U: R1 -> F1', CK.apply(S, 'U')[CK.faceletIndex('F', 0, 0)] === 'R');
ok('F: U9 -> R7', CK.apply(S, 'F')[CK.faceletIndex('R', 2, 0)] === 'U');
ok('M follows L (U centre -> F centre)', CK.apply(S, 'M')[CK.faceletIndex('F', 1, 1)] === 'U');
ok('M2 U M2 U2 M2 U M2 leaves centres in place', !CK.centersMoved(CK.apply(S, 'M2 U M2 U2 M2 U M2')));

console.log('\n== PLL table ==');
const PLL = require(path.join(__dirname, '..', 'src', 'pll.js'));
const cases = PLL.cases;
ok('21 cases', cases.length === 21, String(cases.length));

const ids = cases.map(c => c.id);
ok('ids unique', new Set(ids).size === 21);
ok('all builds clean', cases.every(c => !c.error), cases.filter(c => c.error).map(c => c.id + ': ' + c.error).join('; '));

for (const c of cases) {
  if (c.error) continue;
  const produced = CK.applyMoves(S, CK.parseMoves(c.alg));
  const diagram = c.diagramState;
  ok(c.id + ': algorithm solves the state it was built from', CK.isSolved(CK.applyMoves(c.solvedState, CK.parseMoves(c.alg))));
  ok(c.id + ': diagram is its solved-state turned by the case AUF', (function () {
    var t = c.solvedState;
    for (var k = 0; k < 4; k++) {
      if (t.join('') === c.diagramState.join('')) return k === c.auf;
      t = CK.applyMoves(t, [{ base: 'U', wide: false, amount: 1 }]);
    }
    return false;
  })());
  ok(c.id + ': diagram is a clean last-layer permutation', CK.isPLLState(diagram), CK.pllProblem(diagram));
  ok(c.id + ': algorithm leaves the rest of the cube solved', !CK.centersMoved(produced) && (function () {
    for (let f = 1; f < 6; f++) for (let i = 3; i < 9; i++) if (produced[f * 9 + i] !== S[f * 9 + i]) return false;
    return produced.slice(0, 9).every(x => x === 'U');
  })());
}

const canon = new Map();
for (const c of cases) {
  if (c.error) continue;
  const k = CK.canonicalKey(c.diagramState);
  if (canon.has(k)) console.log('  ! duplicate case: ' + c.id + ' == ' + canon.get(k));
  else canon.set(k, c.id);
}
ok('all 21 cases distinct up to AUF', canon.size === 21, canon.size + ' distinct');

// Every case must be reachable from a solved cube by one of the algorithms and
// the diagram must be the state that algorithm solves.
console.log('\n== summary ==');
const rows = cases.map(c => ({
  id: c.id,
  corners: Object.entries(CK.cornerPerm(c.diagramState)).filter(([p, h]) => p !== h).map(([p, h]) => h + '>' + p).join(' ') || '-',
  edges: Object.entries(CK.edgePerm(c.diagramState)).filter(([p, h]) => p !== h).map(([p, h]) => h + '>' + p).join(' ') || '-'
}));
for (const r of rows) console.log('  ' + r.id.padEnd(3) + ' corners: ' + r.corners.padEnd(22) + ' edges: ' + r.edges);

console.log('\n' + (failures ? failures + ' FAILURE(S)' : 'all checks passed') + '\n');
process.exit(failures ? 1 : 0);
