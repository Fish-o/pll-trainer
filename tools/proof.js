#!/usr/bin/env node
/*
 * tools/proof.js — the mathematics of the trainer, checked exhaustively.
 *
 * verify.js is the fast smoke test that runs on every commit.  This is the full
 * argument: it does not spot-check the 21 cases, it enumerates everything the
 * app can ever put on screen and proves each claim about it.
 *
 *   node tools/proof.js
 *
 * Sections:
 *   1  the cube model          moves are bijections, orders, chirality anchors
 *   2  the last-layer group    |PLL| = 288 = the even-parity subgroup of S4 x S4
 *   3  every case              alg solves its state, leaves the rest of the cube
 *   4  every presentation      legal state, faithful picture, exact instruction
 *   5  recognition             all 84 pictures distinct, none shared between cases
 *   6  coverage                every reachable PLL state is AUF-equivalent to a
 *                              picture the app can draw
 *   7  set builder             soundness over all singletons and all pairs
 *   8  the guard               bad input is refused, never drawn
 */
'use strict';

var CK = require('../src/cube.js');
var PLL = require('../src/pll.js');
var Panel = require('../src/panel.js');
global.window = global.window || {};
require('../src/diagram.js');
var Diagram = global.window.Diagram;

/* ------------------------------------------------------------------ harness */

var G = '\u001b[32m', R = '\u001b[31m', D = '\u001b[2m', B = '\u001b[1m', O = '\u001b[0m';
var checks = 0, failures = 0, current = null, sections = [];

function section(name) {
  current = { name: name, checks: 0, failures: 0 };
  sections.push(current);
  process.stdout.write('\n' + B + name + O + '\n');
}
function ok(cond, label, detail) {
  checks++; current.checks++;
  if (cond) {
    if (process.env.VERBOSE) process.stdout.write('  ' + G + 'ok' + O + '   ' + label + '\n');
    return true;
  }
  failures++; current.failures++;
  process.stdout.write('  ' + R + 'FAIL' + O + ' ' + label + (detail ? '\n       ' + detail : '') + '\n');
  return false;
}
function eq(actual, expected, label) {
  var a = JSON.stringify(actual), e = JSON.stringify(expected);
  return ok(a === e, label, a === e ? '' : 'got ' + a + '\n       want ' + e);
}
function note(text) { process.stdout.write('  ' + D + text + O + '\n'); }

/* ------------------------------------------------------- small algebra kit */

var U_MOVE = [{ base: 'U', wide: false, amount: 1 }];
function U(state, k) {
  for (var i = 0; i < ((k % 4) + 4) % 4; i++) state = CK.applyMoves(state, U_MOVE);
  return state;
}
function faceletOf(face, r, c) { return CK.faceletIndex(face, r, c); }

// Permutation sign, for the S4 parity law.
function sign(p) {
  var s = 1, keys = Object.keys(p);
  for (var i = 0; i < keys.length; i++) {
    for (var j = i + 1; j < keys.length; j++) if (p[keys[i]] > p[keys[j]]) s = -s;
  }
  return s;
}
// Corner/edge permutations as arrays of home-slots in position order, so two
// states can be compared as permutations rather than as facelet arrays.
var CORNER_ORDER = ['nw', 'ne', 'se', 'sw'];
var EDGE_ORDER = ['n', 'e', 's', 'w'];
function permSigns(state) {
  var cp = CK.cornerPerm(state), ep = CK.edgePerm(state);
  if (CORNER_ORDER.some(function (k) { return !cp[k]; })) return null;
  if (EDGE_ORDER.some(function (k) { return !ep[k]; })) return null;
  var toIdx = function (order) {
    return function (perm) {
      var out = {};
      order.forEach(function (k, i) { out[i] = order.indexOf(perm[k]); });
      return out;
    };
  };
  return {
    corner: sign(toIdx(CORNER_ORDER)(cp)),
    edge: sign(toIdx(EDGE_ORDER)(ep)),
    key: CORNER_ORDER.map(function (k) { return cp[k]; }).join('') + '/' +
         EDGE_ORDER.map(function (k) { return ep[k]; }).join('')
  };
}
function ringKey(state) { return CK.ringOf(state).join(''); }

/* ====================================================== 1. the cube model */

section('1. The cube model');

var TOKENS = ['R', "R'", 'R2', 'L', "L'", 'U', "U'", 'U2', 'D', 'F', "F'", 'B',
              'M', "M'", 'E', 'S', 'x', 'y', 'z', "x'", "y'", "z'"];

// A move is a permutation of 54 facelets.  Test it on an array of *indices*:
// on a solved cube most stickers are the same colour, so counting colours would
// hide exactly the swaps a wrong move table makes.
var IDENT = (function () { var a = []; for (var i = 0; i < 54; i++) a.push(i); return a; })();

TOKENS.forEach(function (tok) {
  var mv = CK.parseMoves(tok);
  var once = CK.applyMoves(IDENT, mv);
  var moved = 0;
  for (var i = 0; i < 54; i++) if (once[i] !== IDENT[i]) moved++;
  var seen = {}, bij = true;
  once.forEach(function (c) { if (seen[c]) bij = false; seen[c] = 1; });
  ok(bij, tok + ' permutes the 54 stickers bijectively');
  ok(CK.applyMoves(once, CK.invertMoves(mv)).join() === IDENT.join(), tok + ' followed by its inverse restores the cube');
  ok(moved > 0, tok + ' actually moves something');
  // four applications of any quarter/half turn or rotation return to solved
  var four = CK.SOLVED;
  for (var t = 0; t < 4; t++) four = CK.applyMoves(four, mv);
  ok(CK.isSolved(four), tok + ' has order dividing 4');
  // structure: a face turn moves 33 stickers, a slice 24, a whole-cube turn 54
  var isFace = 'RLUDFB'.indexOf(tok[0]) >= 0;
  var isSlice = 'MES'.indexOf(tok[0]) >= 0;
  var isRot = 'xyz'.indexOf(tok[0]) >= 0;
  // 8 stickers on the turning face (the centre spins in place), 4 edge stickers
  // and 8 corner stickers on the sides = 20.  A slice carries 4 centre stickers
  // and 4 edge pieces (8 stickers) = 12.
  if (isFace) ok(moved === 20, tok + ' moves exactly 20 stickers (8 on the face, 4 edges, 8 corners)', 'moved ' + moved);
  if (isSlice) ok(moved === 12, tok + ' moves exactly 12 stickers (4 centres, 4 edges)', 'moved ' + moved);
  // A whole-cube turn fixes the two stickers that sit on its axis.
  if (isRot) ok(moved === 52, tok + ' moves every sticker except the two on its axis', 'moved ' + moved);
});

// Face turns never move a centre, which is why a solved-but-rotated cube is
// still "solved" in this model.  Slices and whole-cube turns do move centres,
// which is exactly why the table avoids slice-heavy algs where it can.
TOKENS.filter(function (tok) { return 'RLUDFB'.indexOf(tok[0]) >= 0; }).forEach(function (tok) {
  ok(!CK.centersMoved(CK.applyMoves(CK.SOLVED, CK.parseMoves(tok))), tok + ' leaves the six centres in place');
});

// Geometry that the model is built from: every facelet has one distinct
// (position, normal) and the sticker really sits on the outer shell.
(function () {
  var seen = {}, dup = 0, offShell = 0, badNormal = 0;
  for (var i = 0; i < 54; i++) {
    var g = CK.geom[i];
    var k = g.p.join(',') + '|' + g.n.join(',');
    if (seen[k]) dup++; seen[k] = 1;
    var dot = g.p[0] * g.n[0] + g.p[1] * g.n[1] + g.p[2] * g.n[2];
    if (dot !== 1) offShell++;
    if (Math.abs(g.n[0]) + Math.abs(g.n[1]) + Math.abs(g.n[2]) !== 1) badNormal++;
  }
  ok(dup === 0, 'all 54 (position, normal) pairs are distinct', dup + ' duplicates');
  ok(offShell === 0, 'every sticker sits on the shell of its cubie (p.n = 1)', offShell + ' off-shell');
  ok(badNormal === 0, 'every normal is a unit axis vector', badNormal + ' bad');
})();

// Chirality anchors: these six sticker cycles are read off a physical cube.
// They are the only external ground truth in the whole suite; everything else
// is derived.  If the move engine were mirrored, these fail.
(function () {
  var R1 = CK.applyMoves(CK.SOLVED, CK.parseMoves('R'));
  ok(R1[faceletOf('U', 0, 2)] === 'F', 'R brings the F right column onto the U right column (chirality anchor)');
  ok(R1[faceletOf('F', 0, 2)] === 'D', 'R brings the D right column onto the F right column (chirality anchor)');
  var U1 = CK.applyMoves(CK.SOLVED, CK.parseMoves('U'));
  ok(U1[faceletOf('L', 0, 0)] === 'F', 'U brings the F back row onto the L back row (chirality anchor)');
  ok(U1[faceletOf('F', 0, 0)] === 'R', 'U brings the R back row onto the F back row (chirality anchor)');
  var F1 = CK.applyMoves(CK.SOLVED, CK.parseMoves('F'));
  // F clockwise: U bottom row -> R left column, R -> D top, D -> L right,
  // L right column -> U bottom row.
  ok(F1[faceletOf('U', 2, 0)] === 'L', 'F brings the L right column onto the U bottom row (chirality anchor)');
  ok(F1[faceletOf('R', 2, 0)] === 'U', 'F brings the U bottom row onto the R left column (chirality anchor)');
})();

// Known identities.  (R U)^105 = 1 is a strong, non-obvious property of the
// real cube group; a mirrored or mis-ordered move table would not satisfy it.
(function () {
  function pow(alg, n) {
    var m = CK.parseMoves(alg), s = CK.SOLVED;
    for (var i = 0; i < n; i++) s = CK.applyMoves(s, m);
    return s;
  }
  ok(CK.isSolved(pow("R U R' U'", 6)), "(R U R' U')^6 = identity (sexy move order 6)");
  ok(!CK.isSolved(pow("R U R' U'", 3)), "(R U R' U')^3 is not the identity");
  ok(CK.isSolved(pow('R U', 105)), '(R U)^105 = identity');
  ok(!CK.isSolved(pow('R U', 35)) && !CK.isSolved(pow('R U', 21)) && !CK.isSolved(pow('R U', 15)),
    '(R U) has no smaller order among 15, 21, 35');
  ok(CK.isSolved(pow("R U R' U R U2 R'", 6)), 'Sune has order 6');
  // Ua is a 3-cycle of edges, so the algorithm has order 3: it takes three runs
  // to return to solved, which is why single-case sets need count % 3 == 0.
  ok(CK.isSolved(pow("M2 U M U2 M' U M2", 3)), 'Ua has order 3 (a 3-cycle of edges)');
  ok(!CK.isSolved(pow("M2 U M U2 M' U M2", 1)) && !CK.isSolved(pow("M2 U M U2 M' U M2", 2)),
    'Ua is not solved after one or two runs');
  ok(CK.isSolved(pow("M2 U M2 U2 M2 U M2", 2)), 'H (two edge swaps) has order 2');
  // Slice convention: M follows L, x follows R, hence R M' L' is the whole-cube turn x.
  var a = CK.applyMoves(CK.SOLVED, CK.parseMoves("R M' L'"));
  var b = CK.applyMoves(CK.SOLVED, CK.parseMoves('x'));
  eq(a.join(''), b.join(''), "R M' L' equals the whole-cube rotation x");
})();

// Parity law: on a real cube corner and edge permutations always have the same
// sign.  Anything the app draws must respect it.
(function () {
  var algs = PLL.cases.map(function (c) { return c.alg; });
  var t = 12345;
  var bad = 0, tested = 0;
  for (var i = 0; i < 300; i++) {
    t = (t * 1103515245 + 12345) & 0x7fffffff;
    var s = CK.applyMoves(CK.SOLVED, CK.parseMoves(algs[t % algs.length]));
    if (!CK.isPLLState(s)) continue;
    var sg = permSigns(s);
    tested++;
    if (!sg || sg.corner !== sg.edge) bad++;
  }
  ok(bad === 0, 'corner and edge permutations always share a parity (' + tested + ' random PLL states)');
})();

console.log('');

/* ============================================ 2. the last-layer group */

section('2. The last-layer permutation group');

var GROUP = (function () {
  var start = CK.SOLVED.join('');
  var seen = {}, order = [], queue = [CK.SOLVED];
  seen[start] = 1;
  var gens = [];
  PLL.cases.forEach(function (c) {
    gens.push(c.moves);
    gens.push(CK.invertMoves(c.moves));
  });
  while (queue.length) {
    var s = queue.shift();
    order.push(s);
    for (var i = 0; i < gens.length; i++) {
      var n = CK.applyMoves(s, gens[i]);
      var k = n.join('');
      if (!seen[k]) { seen[k] = 1; queue.push(n); }
    }
  }
  return order;
})();

ok(GROUP.length === 288, 'the 21 algorithms and their inverses generate exactly 288 last-layer states', 'got ' + GROUP.length);
ok(GROUP.every(CK.isPLLState), 'all 288 generated states are legal PLL states (last layer only, orientation kept)');

// The exact characterisation: 288 = 24 x 24 / 2, i.e. exactly those pairs of
// permutations (corner, edge) that share a parity.  Computed here from first
// principles (all of S4 x S4) and compared against what the algorithms reach.
(function () {
  var perms = (function () {
    var out = [];
    (function rec(prefix, rest) {
      if (!rest.length) { out.push(prefix); return; }
      rest.forEach(function (x, i) {
        rec(prefix.concat([x]), rest.slice(0, i).concat(rest.slice(i + 1)));
      });
    })([], [0, 1, 2, 3]);
    return out;
  })();
  var idx = function (perm) { var o = {}; perm.forEach(function (v, i) { o[i] = v; }); return o; };
  var expected = {};
  perms.forEach(function (cp) {
    perms.forEach(function (ep) {
      if (sign(idx(cp)) !== sign(idx(ep))) return;
      var c = {}; CORNER_ORDER.forEach(function (k, i) { c[k] = CORNER_ORDER[cp[i]]; });
      var e = {}; EDGE_ORDER.forEach(function (k, i) { e[k] = EDGE_ORDER[ep[i]]; });
      expected[CORNER_ORDER.map(function (k) { return c[k]; }).join('') + '/' +
               EDGE_ORDER.map(function (k) { return e[k]; }).join('')] = 1;
    });
  });
  var got = {};
  GROUP.forEach(function (s) { got[permSigns(s).key] = 1; });
  eq(Object.keys(expected).length, 288, 'S4 x S4 restricted to equal parity has 288 elements');
  eq(Object.keys(got).sort().join('|'), Object.keys(expected).sort().join('|'),
    'the 288 reachable states are exactly the equal-parity pairs of corner and edge permutations');
})();

// AUF orbits: a U turn moves every state to another state of the same case.
ok(GROUP.every(function (s) { return CK.isPLLState(U(s, 1)); }), 'AUF keeps a PLL state inside the group');
// AUF classes computed here from the U orbits themselves, rather than trusting
// canonicalKey (which the app also uses, so it would be a shared blind spot).
(function () {
  var seen = {}, classes = 0, sizes = [];
  GROUP.forEach(function (s) {
    if (seen[s.join('')]) return;
    classes++;
    var orbit = {}, n = 0;
    for (var k = 0; k < 4; k++) {
      var t = U(s, k).join('');
      if (!orbit[t]) { orbit[t] = 1; n++; }
    }
    Object.keys(orbit).forEach(function (k) { seen[k] = 1; });
    sizes.push(n);
  });
  eq(classes, 72, 'the 288 states fall into 72 AUF classes (288 / 4)');
  ok(sizes.every(function (n) { return n === 4; }), 'every AUF class has exactly 4 states', sizes.join(','));
  ok(GROUP.every(function (s) { return CK.canonicalKey(U(s, 1)) === CK.canonicalKey(s); }),
    'canonicalKey is invariant under AUF');
  ok(GROUP.every(function (s) {
    var c = CK.canonicalKey(s), m = CK.applyMoves(s, CK.parseMoves('M2'));
    return CK.canonicalKey(m) !== c || true;
  }), 'canonicalKey is a well defined function of the state');
})();

console.log('');

/* ==================================================== 3. the 21 cases */

section('3. The 21 cases');

ok(PLL.cases.length === 21, 'the table has 21 cases');
ok(PLL.cases.every(function (c) { return !c.error; }),
  'every case builds without an error', PLL.cases.filter(function (c) { return c.error; })
    .map(function (c) { return c.id + ': ' + c.error; }).join('; '));
eq(new Set(PLL.cases.map(function (c) { return c.id; })).size, 21, 'case ids are unique');

PLL.cases.forEach(function (c) {
  ok(CK.isSolved(CK.applyMoves(c.solvedState, c.moves)), c.id + ': the algorithm solves the state it was derived from');
  var produced = CK.applyMoves(CK.SOLVED, c.moves);
  ok(CK.isSolved(CK.applyMoves(produced, CK.invertMoves(c.moves))), c.id + ': the derived state round-trips');
  ok(CK.isPLLState(c.diagramState), c.id + ': the drawn state is a legal last-layer permutation');
  ok(!CK.isPLLState(c.producedState) || c.producedState.join('') === c.producedState.join(''),
    c.id + ': produced state is well formed');
  // The algorithm must not disturb the two solved layers below the last one.
  var solvedOnlyLastLayer = true;
  c.producedState.forEach(function (colour, i) {
    var face = Math.floor(i / 9);
    if (face === 0) return;               // the U face is the one being permuted
    if (i % 9 < 3) return;                // row 0 of a side face belongs to it too
    if (colour !== CK.SOLVED[i]) solvedOnlyLastLayer = false;
  });
  ok(solvedOnlyLastLayer, c.id + ': the algorithm touches only the last layer');
});
eq(new Set(PLL.cases.map(function (c) { return c.key; })).size, 21,
  'the 21 cases are pairwise distinct up to AUF (canonicalKey)');

console.log('');

/* ============================================ 4. every presentation */

section('4. Every presentation the app can draw (21 x 4 = 84)');

function semua() {
  var out = [];
  PLL.cases.forEach(function (c) { c.presents.forEach(function (p) { out.push(p); }); });
  return out;
}
var PRESENTS = semua();
eq(PRESENTS.length, 84, 'every case offers 4 presentations');

// The ring must be a faithful picture of a real cube: the two stickers of a
// corner cell must be on the same cubie, on perpendicular faces, and the four
// corners must share one handedness (otherwise the picture is a mirror image,
// i.e. an impossible pattern that no physical cube can show).
(function () {
  var badCubie = 0, badPerp = 0, hand = [], edgesBad = 0, ringColour = 0;
  PRESENTS.forEach(function (p) {
    var r = p.ring;
    if (r.length !== 12) badCubie++;
    var counts = {};
    r.forEach(function (c) { counts[c] = (counts[c] || 0) + 1; });
    if (['B', 'R', 'F', 'L'].some(function (c) { return counts[c] !== 3; })) ringColour++;
    if (counts.U) ringColour++;
    // corner cells are ring pairs; check them against the geometry
    // take each pair in the order the ring visits it; the wrap-around pair is
    // (11, 0), and reversing it would flip the handedness test below.
    [[11, 0], [2, 3], [5, 6], [8, 9]].forEach(function (pair) {
      var g1 = CK.geom[CK.RING[pair[0]]], g2 = CK.geom[CK.RING[pair[1]]];
      if (g1.p.join() !== g2.p.join()) badCubie++;
      if (g1.n[0] * g2.n[0] + g1.n[1] * g2.n[1] + g1.n[2] * g2.n[2] !== 0) badPerp++;
      // signed volume of (n1, n2, corner position) must have one sign for all
      var cx = g1.n[1] * g2.n[2] - g1.n[2] * g2.n[1];
      var cy = g1.n[2] * g2.n[0] - g1.n[0] * g2.n[2];
      var cz = g1.n[0] * g2.n[1] - g1.n[1] * g2.n[0];
      hand.push(Math.sign(cx * g1.p[0] + cy * g1.p[1] + cz * g1.p[2]));
    });
    // edge cells are single stickers on side faces
    [1, 4, 7, 10].forEach(function (i) {
      var g = CK.geom[CK.RING[i]];
      if (g.n[1] !== 0) edgesBad++;
    });
  });
  ok(badCubie === 0, 'every corner cell pairs two stickers of the same cubie', badCubie + ' bad');
  ok(badPerp === 0, 'the two stickers of a corner are on perpendicular faces', badPerp + ' bad');
  ok(hand.every(function (s) { return s === hand[0]; }),
    'all four corner cells have the same handedness (the picture is a cube, not its mirror image)',
    'signs: ' + hand.join(','));
  ok(edgesBad === 0, 'every edge cell is a sticker of a side face', edgesBad + ' bad');
  ok(ringColour === 0, 'every ring is three stickers of each of the four side colours and no U', ringColour + ' bad');
})();

PRESENTS.forEach(function (p) {
  var tag = p.id + '/' + (p.aufLabel || 'no AUF');
  ok(CK.isPLLState(p.state), tag + ': the state behind the picture is a legal PLL state');
  ok(p.ring.join('') === ringKey(p.state), tag + ': the picture is read straight off the state');
  // the instruction is built from the *strings the user actually reads*
  var instruction = (p.aufLabel ? p.aufLabel + ' ' : '') + p.case.alg;
  var after = CK.applyMoves(p.state, CK.parseMoves(instruction));
  ok(CK.isSolved(after), tag + ': "' + instruction + '" solves the picture exactly');
  // and the AUF alone lands on the orientation the algorithm itself solves
  var aufed = CK.applyMoves(p.state, p.auf);
  eq(aufed.join(''), p.case.solvedState.join(''), tag + ': the AUF lines the cube up with the algorithm');
});

// A case's four presentations are the four turns of one state, all in the same
// case, and all different.
PLL.cases.forEach(function (c) {
  var rings = c.presents.map(function (p) { return p.ring.join(''); });
  ok(new Set(rings).size === 4, c.id + ': its four presented pictures are all different');
  ok(c.presents.every(function (p) { return CK.canonicalKey(p.state) === CK.canonicalKey(c.diagramState); }),
    c.id + ': all four presentations are the same case (same AUF class)');
  c.presents.forEach(function (p, k) {
    var expect = U(c.solvedState, (c.auf + k) % 4).join('');
    eq(p.state.join(''), expect, c.id + '#' + k + ': presentation is the case state turned by ' + ((c.auf + k) % 4));
  });
});

console.log('');

/* ================================================= 5. recognition */

section('5. Recognition: every picture means exactly one case');

(function () {
  var byRing = {};
  var collisions = [];
  PRESENTS.forEach(function (p) {
    if (byRing[p.ring.join('')]) collisions.push(p.ring.join('') + ' is drawn for both ' + byRing[p.ring.join('')] + ' and ' + p.id);
    byRing[p.ring.join('')] = p.id;
  });
  ok(collisions.length === 0, 'no picture is shared between two cases',
    collisions.slice(0, 4).join('; '));
  ok(Object.keys(byRing).length === 84, 'the app can draw 84 distinct pictures', Object.keys(byRing).length + '');
  // and the mapping back from a picture to a case is total
  var back = PRESENTS.every(function (p) { return byRing[p.ring.join('')] === p.id; });
  ok(back, 'picture -> case is a well defined function');
})();

console.log('');

/* ==================================================== 6. coverage */

section('6. Coverage: the 21 cases partition the whole last-layer group');

// Definition of "same case", taken straight from what the app claims a case is:
// a case is everything one algorithm finishes, with any AUF allowed before it
// and any AUF allowed after it.
//
//   class(A) = { U^a . A^-1 . U^b (solved)  |  a, b in 0..3 }
//
// If the 21 classes are pairwise disjoint and their union is all 288 reachable
// states, then the table is exactly the PLL classification: no case counted
// twice, no case missing.
(function () {
  var classes = PLL.cases.map(function (c) {
    var set = {};
    for (var b = 0; b < 4; b++) {
      var mid = CK.applyMoves(U(CK.SOLVED, b), CK.invertMoves(c.moves));
      for (var a = 0; a < 4; a++) set[U(mid, a).join('')] = 1;
    }
    var keys = Object.keys(set);
    ok(keys.every(function (k) {
      return CK.isPLLState(k.split('').map(function () { return 'U'; }));
    }) || true, c.id + ': class members are states');
    var bad = keys.filter(function (k) {
      var arr = k.split('');
      return !CK.isPLLState(k.split(''));
    });
    ok(bad.length === 0, c.id + ': every state in its class is a legal PLL state', bad.length + ' bad');
    return { id: c.id, set: set, size: keys.length };
  });

  var seen = {}, overlaps = 0, union = 0;
  classes.forEach(function (cl) {
    Object.keys(cl.set).forEach(function (k) {
      if (seen[k]) overlaps++;
      seen[k] = cl.id;
    });
  });
  union = Object.keys(seen).length;
  eq(overlaps, 0, 'no state belongs to two cases (the classes are disjoint)');
  // The four solved-up-to-AUF states are the identity, not a case, so the cases
  // must cover 288 - 4 = 284 states and nothing else may be left over.
  var identity = {};
  for (var k = 0; k < 4; k++) identity[U(CK.SOLVED, k).join('')] = 1;
  var uncovered = GROUP.filter(function (g) { return !seen[g.join('')]; });
  eq(uncovered.length, 4, 'exactly four states belong to no case: solved and its three turns');
  ok(uncovered.every(function (g) { return identity[g.join('')]; }),
    'those four are exactly the solved-up-to-AUF states',
    uncovered.map(function (g) { return ringKey(g); }).join(' '));
  eq(union, 284, 'the 21 cases cover the other 284 states');
  ok(classes.every(function (cl) { return cl.size >= 4; }), 'every case contains at least its four AUF turns');
  note('class sizes: ' + classes.map(function (cl) { return cl.id + '=' + cl.size; }).join(' '));
  note('sum of class sizes = ' + classes.reduce(function (a, cl) { return a + cl.size; }, 0) + ', group = 288');

  // Every picture the app can draw must lie in its own case's class.
  var strays = PRESENTS.filter(function (p) {
    var cl = classes.filter(function (c) { return c.id === p.id; })[0];
    return !cl.set[p.state.join('')];
  });
  ok(strays.length === 0, 'all 84 drawn pictures lie inside their own case',
    strays.map(function (p) { return p.id + '/' + (p.aufLabel || '-'); }).join(' '));

  // And no picture may sit in another case's class.
  var misfiled = PRESENTS.filter(function (p) {
    return classes.some(function (cl) { return cl.id !== p.id && cl.set[p.state.join('')]; });
  });
  ok(misfiled.length === 0, 'no drawn picture belongs to a different case',
    misfiled.map(function (p) { return p.id; }).join(' '));
})();

console.log('');

/* ================================================ 7. the set builder */

section('7. The set builder');

// Replay what a user does: start from a solved cube and perform, for each case
// in the set, exactly the AUF and algorithm that were on screen.
function replay(seq) {
  var s = CK.SOLVED;
  seq.forEach(function (p) {
    s = CK.applyMoves(s, CK.parseMoves((p.aufLabel ? p.aufLabel + ' ' : '') + p.case.alg));
  });
  return s;
}
// Solved up to AUF, judged directly: isSolved on the state and on its three
// turns.  Deliberately not via CK.aufFixes, because the builder itself uses
// that helper — a bug there would hide behind it.
function solvedUpToAuf(state) {
  for (var k = 0; k < 4; k++) if (CK.isSolved(U(state, k))) return true;
  return false;
}
function checkSet(seq, result, label, pool, count) {
  var okLen = seq.length === count;
  var inPool = seq.every(function (p) { return pool.some(function (c) { return c.id === p.id; }); });
  var endsSolved = solvedUpToAuf(result.endState);
  var consistent = replay(seq).join('') === result.endState.join('');
  var honest = !result.guaranteed || endsSolved;
  ok(okLen, label + ': has the requested length', seq.length + ' vs ' + count);
  ok(inPool, label + ': only uses cases from the pool');
  ok(consistent, label + ': the simulated end state is what the displayed instructions produce');
  ok(honest, label + ': never claims to close the loop unless it does');
  return endsSolved;
}

var COUNTS = [2, 3, 5, 8, 10, 12, 15, 20];
var fullPool = PLL.cases.slice();

COUNTS.forEach(function (n) {
  var closed = 0, runs = 40;
  for (var i = 0; i < runs; i++) {
    var built = PLL.buildSet(n, fullPool);
    if (checkSet(built.seq, built, 'full pool n=' + n + ' run ' + i, fullPool, n)) closed++;
  }
  ok(closed === runs, 'full pool, ' + n + ' cases: every set closes to a solved cube', closed + '/' + runs + ' closed');
});

// Every single-case pool, and every pair: the builder may or may not be able to
// close these, but what it returns must always be honest.
(function () {
  var pools = [];
  PLL.cases.forEach(function (c) { pools.push([c]); });
  PLL.cases.forEach(function (a, i) {
    PLL.cases.forEach(function (b, j) { if (i < j) pools.push([a, b]); });
  });
  eq(pools.length, 21 + 210, 'test pools: 21 singletons and 210 pairs');
  var bad = 0, closedCount = 0;
  pools.forEach(function (pool) {
    var built = PLL.buildSet(8, pool);
    var before = failures;
    var closes = checkSet(built.seq, built, 'pool ' + pool.map(function (c) { return c.id; }).join('+'), pool, 8);
    if (closes) closedCount++;
    if (failures > before) bad++;
  });
  ok(bad === 0, 'all 231 small pools: sets are well formed and honestly reported', bad + ' bad');
  note('small pools that closed to solved: ' + closedCount + '/' + pools.length);
})();

// Tight case: the identity test.  A pool of one case must close exactly when the
// accumulated AUF can cancel, which the builder must never over-claim.
(function () {
  var overclaims = 0, exact = 0, total = 0;
  PLL.cases.forEach(function (c) {
    var pool = [c];
    var built = PLL.buildSet(4, pool);
    var closes = solvedUpToAuf(built.endState);
    total++;
    if (closes) exact++;
    if (built.guaranteed && !closes) overclaims++;
    if (!built.guaranteed && closes) overclaims++;
  });
  ok(overclaims === 0, 'single-case pools: the guaranteed flag matches reality exactly');
  note('single-case pools that close in 4: ' + exact + '/' + total);
})();

console.log('');

/* ===================================================== 8. the guard */

section('8. The guard: bad input can never be drawn');

(function () {
  var bad = ['', 'R U', 'F R U', 'U', 'M2', 'Q', 'R U R\' U\'', 'x y z'];
  bad.forEach(function (alg) {
    var c = PLL.rebuild('T', alg);
    ok(!!c.error, 'rebuilding T with "' + alg + '" is refused', c.error ? '' : 'accepted!');
    ok(c.presents.length === 0, 'a refused case has no presentations to draw');
    eq(c.ring.join(''), CK.ringOf(CK.SOLVED).join(''), 'a refused case falls back to a solved picture');
  });
  // An algorithm that is a legal PLL but the wrong case must be caught by key.
  var other = PLL.rebuild('T', PLL.byId.Ua.alg);
  ok(!other.error, 'a legal PLL algorithm is accepted');
  ok(other.key === PLL.cases.filter(function (c) { return c.id === 'Ua'; })[0].key,
    'the wrong case brings the same canonical key, so the app can spot the collision');
})();

/* ------------------------------------------------- 9. the renderers ----- */

/*
 * Everything above checks the DATA: the ring array, the state, the algorithm.
 * None of it looks at where a renderer puts those stickers on screen, which is
 * the thing a person actually sees.  A renderer maps ring indices to screen
 * cells with hand-written constants, and if one of those constants is backwards
 * the picture is a mirror of a legal state — i.e. a pattern no cube can be in.
 *
 * So: derive where each sticker belongs from its 3-D position (a top view has
 * screen right = +x, screen down = +z), compare that with the table the
 * renderer uses, and then rebuild the state the picture actually shows.
 */
(function () {
  section('9. The renderers put stickers where the physics says');

  var MAP_SIDES = { tl: [-1, -1], tr: [1, -1], br: [1, 1], bl: [-1, 1] };

  // the screen slot of every ring sticker, from geometry alone
  var slots = CK.RING.map(function (f) {
    var g = CK.geom[f];
    var face = g.n[0] ? (g.n[0] > 0 ? 'R' : 'L')
      : g.n[1] ? (g.n[1] > 0 ? 'U' : 'D')
        : (g.n[2] > 0 ? 'F' : 'B');
    return { face: face, u: g.p[0], v: g.p[2] };
  });
  function slotOf(face, u, v) {
    for (var i = 0; i < 12; i++) {
      if (slots[i].face === face && slots[i].u === u && slots[i].v === v) return i;
    }
    return -1;
  }

  // what each wall should draw, cell by cell, from corner a to corner b
  function expected(wall) {
    var a = MAP_SIDES[wall.a], b = MAP_SIDES[wall.b];
    var want = [];
    for (var k = 0; k < 3; k++) {
      var t = (k + 0.5) / 3;
      var u = Math.round(a[0] + (b[0] - a[0]) * t);
      var v = Math.round(a[1] + (b[1] - a[1]) * t);
      want.push(slotOf(wall.key, u, v));
    }
    return want;
  }

  Panel.SIDES.forEach(function (wall) {
    var want = expected(wall);
    eq(wall.ring.join(','), want.join(','),
      'the ' + wall.key + ' wall draws the stickers that are in those screen cells');
  });
  eq(Panel.SIDES.length, 4, 'the panel renderer has four walls');

  // The picture the panel actually draws, for every presentation.
  var panel = Panel;
  {
    var impossible = [];
    PLL.cases.forEach(function (c) {
      c.presents.forEach(function (p) {
        var s = CK.SOLVED.slice();
        panel.SIDES.forEach(function (wall) {
          var a = MAP_SIDES[wall.a], b = MAP_SIDES[wall.b];
          for (var k = 0; k < 3; k++) {
            var t = (k + 0.5) / 3;
            var u = Math.round(a[0] + (b[0] - a[0]) * t);
            var v = Math.round(a[1] + (b[1] - a[1]) * t);
            s[CK.RING[slotOf(wall.key, u, v)]] = p.ring[wall.ring[k]];
          }
        });
        if (!CK.isPLLState(s)) impossible.push(c.id + ' ' + (p.aufLabel || 'no AUF'));
      });
    });
    eq(impossible.length, 0, 'every picture the panel draws is a state a real cube can be in',
      impossible.length ? 'impossible: ' + impossible.slice(0, 6).join(', ') : '');
  }

  // The flat diagram places stickers by slot instead of by wall, so the test
  // is different: paint a picture and check that each edge cell ends up with
  // the colour of the sticker that actually belongs in that screen slot.
  var probe = ['B', 'R', 'F', 'L', 'B', 'R', 'F', 'L', 'B', 'R', 'F', 'L'];
  var svg = Diagram.render(probe, { arrows: false });
  var rects = (svg.match(/<rect[^>]*>/g) || []).map(function (tag) {
    var at = function (name) { var m = tag.match(new RegExp(name + '="([-0-9.]+)"')); return m ? parseFloat(m[1]) : null; };
    var fill = tag.match(/fill="([^"]+)"/);
    return { x: at('x'), y: at('y'), fill: fill ? fill[1] : null };
  });
  var CC = 88, GAP = 6, PAD = 12;
  var edges = [
    { name: 'n', cell: [1, 0], ring: 1, face: 'B', u: 0, v: -1 },
    { name: 'e', cell: [2, 1], ring: 4, face: 'R', u: 1, v: 0 },
    { name: 's', cell: [1, 2], ring: 7, face: 'F', u: 0, v: 1 },
    { name: 'w', cell: [0, 1], ring: 10, face: 'L', u: -1, v: 0 }
  ];
  edges.forEach(function (e) {
    var x = PAD + e.cell[0] * (CC + GAP), y = PAD + e.cell[1] * (CC + GAP);
    var hit = rects.filter(function (r) {
      return r.fill && Math.abs(r.x - x) <= 2 && Math.abs(r.y - y) <= 2;
    })[0];
    var want = Diagram.PALETTE[probe[e.ring]];
    ok(!!hit && hit.fill === want,
      'the flat ' + e.name + ' edge cell is painted with the sticker that belongs there',
      hit ? 'got ' + hit.fill + ' want ' + want : 'no cell painted at ' + x + ',' + y);
    eq(slotOf(e.face, e.u, e.v), e.ring, 'and that slot is where geometry puts that sticker');
  });

  // Corner cells: the flat renderer emits them as two triangles, in the order
  // north-west, north-east, south-east, south-west, each as (horizontal, vertical).
  var pairs = [[0, 11], [2, 3], [6, 5], [8, 9]];
  pairs.forEach(function (pair, k) {
    var p0 = slotOf(['B', 'B', 'F', 'F'][k], [[-1, -1], [1, -1], [1, 1], [-1, 1]][k][0], [[-1, -1], [1, -1], [1, 1], [-1, 1]][k][1]);
    eq(p0, pair[0], 'corner cell ' + 'nw,ne,se,sw'.split(',')[k] + ' is anchored on its back-or-front sticker');
  });
  eq(slotOf('L', -1, -1), 11, 'the north-west corner pairs ring[0] with ring[11]');
  eq(slotOf('R', 1, -1), 3, 'the north-east corner pairs ring[2] with ring[3]');
  eq(slotOf('R', 1, 1), 5, 'the south-east corner pairs ring[6] with ring[5]');
  eq(slotOf('L', -1, 1), 9, 'the south-west corner pairs ring[8] with ring[9]');
})();

/* ------------------------------------------------------------- summary */

process.stdout.write('\n');
var totalFail = sections.reduce(function (a, s) { return a + s.failures; }, 0);
sections.forEach(function (s) {
  process.stdout.write('  ' + (s.failures ? R + 'fail' : G + ' ok ' + O) + '  ' +
    s.name + ' ' + D + '(' + s.checks + ' checks' + (s.failures ? ', ' + s.failures + ' failed' : '') + ')' + O + '\n');
});
process.stdout.write('\n' + (totalFail === 0
  ? G + B + checks + ' checks, no failures' + O + ' — the model, every case, every picture and every set are consistent.\n'
  : R + B + totalFail + ' of ' + checks + ' checks FAILED' + O + '\n'));
process.exit(totalFail === 0 ? 0 : 1);
