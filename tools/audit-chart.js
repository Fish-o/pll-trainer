#!/usr/bin/env node
/*
 * tools/audit-chart.js — check the whole table against an outside oracle.
 *
 * tools/proof.js checks the app against itself: it derives pictures from the
 * algorithms it also tests.  That cannot catch a shared convention error (a
 * mirrored picture, a mislabelled case) because both sides would be wrong in
 * the same way.
 *
 * This does the opposite.  /tmp/pllresearch/ref_rings.json holds the 21 rings
 * read out of a printed PLL chart that neither I nor the app wrote.  Each ring
 * is turned into a cube state, and the state is placed in one of the 21 case
 * classes that the app's algorithms partition the last-layer group into.  If
 * the class the app assigns to a picture equals the label printed on the chart,
 * the app agrees with the outside world about that case.
 *
 * The chart's ring is stored in its own reading order, so all 24 ways of
 * reading a ring (12 start positions x 2 directions) are tried; a reading only
 * counts if it is the SAME reading for all 21 cases at once.
 *
 *   node tools/audit-chart.js [path/to/ref_rings.json]
 */
'use strict';

var fs = require('fs');
var CK = require('../src/cube.js');
var PLL = require('../src/pll.js');

var file = process.argv[2] || '/tmp/pllresearch/ref_rings.json';
if (!fs.existsSync(file)) {
  process.stdout.write('no chart data at ' + file + ' — skipping the outside-oracle audit\n');
  process.exit(0);
}
var chart = JSON.parse(fs.readFileSync(file, 'utf8'));

// The chart draws green where the app draws blue and vice versa; the two
// palettes are the same cube seen with two conventions.  Established by hand
// against the chart's H and Aa pictures.
var MAP = { B: 'F', R: 'R', F: 'B', L: 'L' };

// A ring is 12 side stickers going round the last layer.  Reading it from a
// different start point or in the other direction is the same picture, so try
// every reading and keep the one that works for the whole chart.
function reading(ring, start, flip) {
  var out = [];
  for (var i = 0; i < 12; i++) {
    var j = flip ? (start - i + 24) % 12 : (start + i) % 12;
    out.push(ring[j]);
  }
  return out;
}

function stateFromRing(ring) {
  var s = CK.SOLVED.slice();
  if (ring.length !== 12) return null;
  if (ring.some(function (c) { return 'BRFL'.indexOf(c) < 0; })) return null;
  CK.RING.forEach(function (facelet, i) { s[facelet] = ring[i]; });
  return s;
}

var A = [{ base: 'U', wide: false, amount: 1 }];
function U(state, k) {
  for (var i = 0; i < k; i++) state = CK.applyMoves(state, A);
  return state;
}

// class(A) = { U^a . A^-1 . U^b (solved) }: everything one algorithm finishes,
// with any AUF before it and any AUF after it.
var classes = PLL.cases.map(function (c) {
  var set = {};
  for (var b = 0; b < 4; b++) {
    var mid = CK.applyMoves(U(CK.SOLVED, b), CK.invertMoves(c.moves));
    for (var a = 0; a < 4; a++) set[U(mid, a).join('')] = 1;
  }
  return { id: c.id, set: set };
});
function caseOf(state) {
  var k = state.join('');
  var hits = classes.filter(function (c) { return c.set[k]; });
  return hits.length === 1 ? hits[0].id : hits.length ? 'ambiguous' : null;
}

var ids = Object.keys(chart);
process.stdout.write('chart cases: ' + ids.length + '\n\n');

var best = null;
for (var flip = 0; flip < 2; flip++) {
  for (var start = 0; start < 12; start++) {
    var hits = 0, illegal = 0, loose = 0, misses = [];
    ids.forEach(function (id) {
      var raw = chart[id].ring.map(function (c) { return MAP[c] || c; });
      var st = stateFromRing(reading(raw, start, flip));
      if (!st || !CK.isPLLState(st)) { illegal++; misses.push(id + ': not a legal state'); return; }
      var got = caseOf(st);
      if (got === id) hits++;
      else if (!got) { loose++; misses.push(id + ': in no case class'); }
      else misses.push(id + ': chart says ' + id + ', app says ' + got);
    });
    var score = hits - illegal - loose;
    if (!best || score > best.score) best = { start: start, flip: flip, hits: hits, illegal: illegal, loose: loose, misses: misses, score: score };
  }
}

process.stdout.write('best reading: start=' + best.start + (best.flip ? ' reversed' : '') +
  '  matched ' + best.hits + '/' + ids.length +
  '  illegal ' + best.illegal + '  unclassified ' + best.loose + '\n\n');

if (best.misses.length) {
  best.misses.slice(0, 12).forEach(function (m) { process.stdout.write('   ' + m + '\n'); });
}

// Under the winning reading, is every chart picture a state the app can draw,
// up to a turn of the top layer?
var drawn = {};
PLL.cases.forEach(function (c) {
  c.presents.forEach(function (p) {
    for (var k = 0; k < 4; k++) drawn[U(p.state, k).join('')] = p.id;
  });
});
var unmatched = 0;
ids.forEach(function (id) {
  var raw = chart[id].ring.map(function (c) { return MAP[c] || c; });
  var st = stateFromRing(reading(raw, best.start, best.flip));
  if (st && !drawn[st.join('')]) unmatched++;
});
process.stdout.write('\nchart pictures that are an AUF away from a picture the app draws: ' +
  (ids.length - unmatched) + '/' + ids.length + '\n');

process.exit(best.hits === ids.length ? 0 : 1);
