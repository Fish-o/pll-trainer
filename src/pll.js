/*
 * pll.js — the 21 PLL cases and everything derived from them.
 *
 * The diagram for a case is the state *solved by* its algorithm, i.e. the
 * inverse of the algorithm applied to a solved cube.  That is the convention
 * every alg sheet uses, and deriving it means the picture can never drift out
 * of sync with the algorithm: change one and the other follows.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./cube.js'));
  else root.PLLKit = factory(root.CubeKit);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (CK) {
  'use strict';

  var U = [{ base: 'U', wide: false, amount: 1 }];
  // The AUF that has to come before the algorithm when the case is shown turned
  // by m quarter turns: undo those m turns first.  U^-3 is just U.
  var AUF_MOVES = [[], [{ base: 'U', wide: false, amount: 3 }],
    [{ base: 'U', wide: false, amount: 2 }], U];
  var AUF_LABEL = ['', "U'", 'U2', 'U'];

  var RAW = [
    { id: 'Aa', auf: 0, alg: "x R' U R' D2 R U' R' D2 R2" },
    { id: 'Ab', auf: 0, alg: "x R2 D2 R U R' D2 R U' R" },
    { id: 'E', auf: 0, alg: "x' R U' R' D R U R' D' R U R' D R U' R' D'" },
    { id: 'F', auf: 0, alg: "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R" },
    { id: 'Ga', auf: 1, alg: "R2 U R' U R' U' R U' R2 U' D R' U R D'" },
    { id: 'Gb', auf: 1, alg: "R' U' R U D' R2 U R' U R U' R U' R2 D" },
    { id: 'Gc', auf: 1, alg: "R2 U' R U' R U R' U R2 U D' R U' R' D" },
    { id: 'Gd', auf: 1, alg: "R U R' U' D R2 U' R U' R' U R' U R2 D'" },
    { id: 'H', auf: 0, alg: 'M2 U M2 U2 M2 U M2' },
    { id: 'Ja', auf: 0, alg: "x R2 F R F' R U2 r' U r U2" },
    { id: 'Jb', auf: 1, alg: "R U R' F' R U R' U' R' F R2 U' R'" },
    { id: 'Na', auf: 0, alg: "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'" },
    { id: 'Nb', auf: 2, alg: "R' U R U' R' F' U' F R U R' F R' F' R U' R" },
    { id: 'Ra', auf: 1, alg: "R U' R' U' R U R D R' U' R D' R' U2 R'" },
    { id: 'Rb', auf: 1, alg: "R' U2 R U2 R' F R U R' U' R' F' R2" },
    { id: 'T', auf: 0, alg: "R U R' U' R' F R2 U' R' U' R U R' F'" },
    { id: 'Ua', auf: 0, alg: "M2 U M U2 M' U M2" },
    { id: 'Ub', auf: 0, alg: "M2 U' M U2 M' U' M2" },
    { id: 'V', auf: 0, alg: "R' U R' U' y R' F' R2 U' R' U R' F R F" },
    { id: 'Y', auf: 0, alg: "F R U' R' U' R U R' F' R U R' U' R' F R F'" },
    { id: 'Z', auf: 1, alg: "M' U M2 U M2 U M' U2 M2" }
  ];

  var CORNER_ORDER = ['nw', 'ne', 'se', 'sw'];
  var EDGE_ORDER = ['n', 'e', 's', 'w'];

  function cycles(perm, order) {
    var seen = {};
    var out = [];
    order.forEach(function (start) {
      if (seen[start] || perm[start] === start) return;
      var cycle = [];
      var cur = start;
      while (!seen[cur]) {
        seen[cur] = true;
        cycle.push(cur);
        cur = perm[cur];
        if (!cur) return;
      }
      out.push(cycle);
    });
    return out;
  }

  function describe(perm, order, kind) {
    var moved = order.filter(function (p) { return perm[p] !== p; }).length;
    if (!moved) return kind + ' solved';
    var c = cycles(perm, order);
    var twoCycles = c.filter(function (x) { return x.length === 2; }).length;
    var threeCycles = c.filter(function (x) { return x.length === 3; }).length;
    var fourCycles = c.filter(function (x) { return x.length === 4; }).length;
    var parts = [];
    if (threeCycles) parts.push(threeCycles > 1 ? 'two 3-cycles' : '3-cycle');
    if (fourCycles) parts.push('4-cycle');
    if (twoCycles) parts.push(twoCycles > 1 ? 'two swaps' : 'swap');
    var verb = c.length === 1 ? ' of ' + kind : ' of ' + kind;
    return parts.join(' + ') + verb;
  }

  function build(raw) {
    var out = { id: raw.id, name: raw.id + ' perm', alg: raw.alg, rawAlg: raw.alg };
    try {
      var norm = CK.normalizeAlg(raw.alg);
      out.alg = norm.alg;
      out.moves = norm.moves;
      out.auf = raw.auf || 0;
      // The state the algorithm solves exactly.
      var solvedBy = CK.applyMoves(CK.SOLVED, CK.invertMoves(norm.moves));
      out.solvedState = solvedBy;
      // ... turned by the case's AUF so the picture sits in the orientation
      // every alg sheet draws it in (that is where the case gets its shape).
      var diagram = solvedBy;
      for (var a = 0; a < out.auf; a++) diagram = CK.applyMoves(diagram, U);
      out.diagramState = diagram;
      var problem = CK.pllProblem(diagram);
      if (problem) throw new Error(problem);
      // An algorithm that leaves the last layer solved is not a case: it would
      // draw a solved picture and the drill would teach nothing.
      if (CK.aufFixes(diagram) >= 0) throw new Error('that algorithm does not permute the last layer');
      // ... and the state it produces from solved, for round-trip checking.
      out.producedState = CK.applyMoves(CK.SOLVED, norm.moves);
      out.ring = CK.ringOf(diagram);
      out.corners = CK.cornerPerm(diagram);
      out.edges = CK.edgePerm(diagram);
      out.key = CK.canonicalKey(diagram);
      out.shape = describe(out.corners, CORNER_ORDER, 'corners') + ', ' + describe(out.edges, EDGE_ORDER, 'edges');
      out.arrows = buildArrows(out.corners, out.edges);
      // Every case can be shown in any of its four quarters.  Each one is the
      // same case, but the algorithm has to be aligned with an AUF first, so
      // each presentation carries its own picture and its own AUF.
      out.presents = [0, 1, 2, 3].map(function (k) {
        var m = (out.auf + k) % 4;
        var state = solvedBy;
        for (var q = 0; q < m; q++) state = CK.applyMoves(state, U);
        var corners = CK.cornerPerm(state);
        var edges = CK.edgePerm(state);
        return {
          case: out,
          id: out.id,
          shift: m,
          state: state,
          ring: CK.ringOf(state),
          corners: corners,
          edges: edges,
          arrows: buildArrows(corners, edges),
          auf: AUF_MOVES[m],
          aufLabel: AUF_LABEL[m],
          solution: AUF_MOVES[m].concat(norm.moves)
        };
      });
      out.error = null;
    } catch (err) {
      out.error = err.message;
      out.ring = CK.ringOf(CK.SOLVED);
      out.arrows = [];
      out.shape = '';
      out.presents = [];
    }
    return out;
  }

  function buildArrows(corners, edges) {
    var arrows = [];
    Object.keys(corners).forEach(function (pos) {
      if (corners[pos] && corners[pos] !== pos) arrows.push({ from: corners[pos], to: pos, kind: 'corner' });
    });
    Object.keys(edges).forEach(function (pos) {
      if (edges[pos] && edges[pos] !== pos) arrows.push({ from: edges[pos], to: pos, kind: 'edge' });
    });
    return arrows;
  }

  // Rebuild one case from a user-edited algorithm; returns the same shape as
  // build() with an error set if the algorithm is not a PLL algorithm.
  function rebuild(id, alg) {
    var base = RAW.filter(function (r) { return r.id === id; })[0];
    if (!base) throw new Error('unknown case ' + id);
    return build({ id: id, alg: alg, auf: base.auf || 0 });
  }

  var cases = RAW.map(build);
  var byId = {};
  cases.forEach(function (c) { byId[c.id] = c; });

  var errors = cases.filter(function (c) { return c.error; });
  if (errors.length) {
    (typeof console !== 'undefined' ? console : { warn: function () {} }).warn(
      'PLL table problems:', errors.map(function (c) { return c.id + ': ' + c.error; }).join('; ')
    );
  }

  function applyCase(state, c) {
    return CK.applyMoves(state, c.moves);
  }

  // Run one presentation: the AUF for that quarter, then the algorithm.
  function applyPres(state, p) {
    return CK.applyMoves(state, p.solution);
  }

  function presentationsFor(pool) {
    var out = [];
    pool.forEach(function (c) {
      if (c.error) return;
      for (var k = 0; k < c.presents.length; k++) out.push(c.presents[k]);
    });
    return out;
  }

  /* ------------------------------------------------------------------ sets */

  // Build a run of `count` cases that ends with the cube solved.  The last case
  // has to be one that cancels whatever the previous `count - 1` did, so the
  // whole sequence is re-drawn until such a case exists.  With all 21 cases
  // available that is roughly a one-in-three draw, so this is cheap.
  function buildSet(count, pool, opts) {
    opts = opts || {};
    var rnd = opts.random || Math.random;
    var tries = opts.tries || 900;
    var allowAuf = opts.allowAuf !== false;
    count = Math.max(2, count | 0);

    var best = null;
    var live = pool.filter(function (c) { return !c.error; });
    var all = presentationsFor(live);
    if (!live.length || !all.length) {
      return { seq: [], endState: CK.SOLVED, aufFix: 0, guaranteed: false };
    }

    for (var t = 0; t < tries; t++) {
      var seq = [];
      var state = CK.SOLVED;
      for (var i = 0; i < count - 1; i++) {
        var pickc = pickDifferent(live, seq.length ? seq[seq.length - 1].case : null, rnd);
        var pickp = pickc.presents[Math.floor(rnd() * pickc.presents.length)];
        seq.push(pickp);
        state = applyPres(state, pickp);
      }
      var fits = [];
      for (var j = 0; j < all.length; j++) {
        var cand = all[j];
        var after = applyPres(state, cand);
        var fix = CK.aufFixes(after);
        if (fix === 0) fits.push({ c: cand, fix: 0, state: after });
        else if (fix > 0 && allowAuf) fits.push({ c: cand, fix: fix, state: after });
      }
      if (!fits.length) continue;
      // Prefer endings that need no AUF at all.
      var exact = fits.filter(function (f) { return f.fix === 0; });
      var chosen = (exact.length ? exact : fits)[Math.floor(rnd() * (exact.length ? exact.length : fits.length))];
      seq.push(chosen.c);
      return { seq: seq, endState: chosen.state, aufFix: chosen.fix, guaranteed: true };
    }

    // Fall back: a sequence that simply does not land on solved.
    var fallback = [];
    var st = CK.SOLVED;
    for (var k = 0; k < count; k++) {
      var c2 = pickDifferent(live, fallback.length ? fallback[fallback.length - 1].case : null, rnd);
      var p2 = c2.presents[Math.floor(rnd() * c2.presents.length)];
      fallback.push(p2);
      st = applyPres(st, p2);
    }
    best = { seq: fallback, endState: st, aufFix: CK.aufFixes(st), guaranteed: false };
    return best;
  }

  function pickDifferent(pool, last, rnd) {
    if (pool.length <= 1) return pool[0];
    // With two or three cases, refusing to repeat the previous one pins the
    // sequence down (A,B,A,B...) and the product can no longer be cancelled by
    // a final case.  Freedom in the order matters more than variety here.
    if (pool.length <= 3) return pool[Math.floor(rnd() * pool.length)];
    for (var i = 0; i < 24; i++) {
      var c = pool[Math.floor(rnd() * pool.length)];
      if (c !== last) return c;
    }
    return pool[Math.floor(rnd() * pool.length)];
  }

  return {
    cases: cases,
    byId: byId,
    ids: cases.map(function (c) { return c.id; }),
    build: build,
    rebuild: rebuild,
    buildSet: buildSet,
    applyCase: applyCase,
    applyPres: applyPres,
    presentationsFor: presentationsFor,
    errors: errors
  };
});
