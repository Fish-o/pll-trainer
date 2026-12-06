/*
 * cube.js — a small, exact 3x3x3 cube model.
 *
 * No hand-written move tables: every facelet is given a 3D position and a
 * normal, and a turn is a 90/180 degree rotation of the facelets in a layer.
 * Positions are then mapped back to (face, row, col).  The facelet layout is
 * the standard Kociemba one, so U1 is the back-left sticker of the U face.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CubeKit = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var FACES = ['U', 'R', 'F', 'D', 'L', 'B'];
  var FACE_INDEX = { U: 0, R: 1, F: 2, D: 3, L: 4, B: 5 };
  var SOLVED = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB'.split('');

  /* ---------------------------------------------------------------- geometry */

  function faceletGeom(face, r, c) {
    switch (face) {
      case 'U': return { p: [c - 1, 1, r - 1], n: [0, 1, 0] };
      case 'D': return { p: [c - 1, -1, 1 - r], n: [0, -1, 0] };
      case 'F': return { p: [c - 1, 1 - r, 1], n: [0, 0, 1] };
      case 'B': return { p: [1 - c, 1 - r, -1], n: [0, 0, -1] };
      case 'R': return { p: [1, 1 - r, 1 - c], n: [1, 0, 0] };
      case 'L': return { p: [-1, 1 - r, c - 1], n: [-1, 0, 0] };
    }
    throw new Error('bad face ' + face);
  }

  var GEOM = new Array(54);
  var KEY2IDX = new Map();

  (function buildGeometry() {
    FACES.forEach(function (face) {
      for (var r = 0; r < 3; r++) {
        for (var c = 0; c < 3; c++) {
          var g = faceletGeom(face, r, c);
          var i = FACE_INDEX[face] * 9 + r * 3 + c;
          GEOM[i] = g;
        }
      }
    });
    GEOM.forEach(function (g, i) {
      KEY2IDX.set(g.p.join(',') + '|' + g.n.join(','), i);
    });
    if (KEY2IDX.size !== 54) throw new Error('geometry is not injective');
  })();

  function rotateVec(p, axis, deg) {
    var x = p[0], y = p[1], z = p[2];
    if (deg === 180) {
      if (axis === 'x') return [x, -y, -z];
      if (axis === 'y') return [-x, y, -z];
      return [-x, -y, z];
    }
    var s = deg === 90 ? 1 : -1;
    if (axis === 'x') return [x, -s * z, s * y];
    if (axis === 'y') return [s * z, y, -s * x];
    return [-s * y, s * x, z];
  }

  /* ------------------------------------------------------------------- moves */

  // axis, layers (by sign of the axis coordinate), quarter-turn angle.
  // Positive angles are counter-clockwise looking down the positive axis.
  var TURN_DEF = {
    U: ['y', [1], -90],
    D: ['y', [-1], 90],
    R: ['x', [1], -90],
    L: ['x', [-1], 90],
    F: ['z', [1], -90],
    B: ['z', [-1], 90],
    M: ['x', [0], 90],
    E: ['y', [0], 90],
    S: ['z', [0], -90],
    x: ['x', [-1, 0, 1], -90],
    y: ['y', [-1, 0, 1], -90],
    z: ['z', [-1, 0, 1], -90]
  };

  var PSRC_CACHE = new Map();

  // Returns an array where dst[i] = source facelet index for one quarter turn.
  function psrc(base, wide) {
    var key = base + (wide ? 'w' : '');
    var hit = PSRC_CACHE.get(key);
    if (hit) return hit;

    var def = TURN_DEF[base];
    if (!def) throw new Error('unknown move: ' + base);
    var axis = def[0];
    var layers = def[1].slice();
    var deg = def[2];
    if (wide && /^[UDLRFB]$/.test(base)) layers.push(0);

    var layerSet = new Set(layers);
    var ax = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
    var src = new Array(54);
    for (var i = 0; i < 54; i++) src[i] = i;

    for (var j = 0; j < 54; j++) {
      var g = GEOM[j];
      if (!layerSet.has(g.p[ax])) continue;
      // destination j takes whatever the *inverse* turn would have brought here
      var p2 = rotateVec(g.p, axis, -deg);
      var n2 = rotateVec(g.n, axis, -deg);
      var from = KEY2IDX.get(p2.join(',') + '|' + n2.join(','));
      if (from === undefined) throw new Error('turn ' + key + ' produced an impossible facelet');
      src[j] = from;
    }
    PSRC_CACHE.set(key, src);
    return src;
  }

  /* ---------------------------------------------------------------- notation */

  function parseMoves(alg) {
    if (Array.isArray(alg)) return alg;
    var s = String(alg).replace(/[()[\]{}]/g, ' ').replace(/[\u2019\u2018`\u2032]/g, "'");
    var moves = [];
    var i = 0;
    while (i < s.length) {
      var ch = s[i];
      if (/\s|,/.test(ch)) { i++; continue; }
      if (!/[UDLRFBudlrfbMESxyz]/.test(ch)) throw new Error('bad character "' + ch + '" in "' + alg + '"');
      var base = ch.toUpperCase();
      var wide = false;
      i++;
      if (s[i] === 'w') { wide = true; i++; }
      else if (/[udlrfb]/.test(ch)) wide = ch !== ch.toUpperCase();
      if (/[xyz]/.test(ch)) base = ch;
      var amount = 1;
      if (s[i] === '2') { amount = 2; i++; }
      else if (s[i] === "'") { amount = 3; i++; }
      if (amount === 2 && s[i] === "'") i++;
      moves.push({ base: base, wide: wide, amount: amount });
    }
    return moves;
  }

  function movesToString(moves) {
    return moves.map(function (m) {
      var wide = m.wide && /^[UDLRFB]$/.test(m.base) ? 'w' : '';
      var suffix = m.amount === 2 ? '2' : m.amount === 3 ? "'" : '';
      return (wide ? m.base.toLowerCase() : m.base) + suffix;
    }).join(' ');
  }

  function invertMoves(moves) {
    return moves.slice().reverse().map(function (m) {
      return { base: m.base, wide: m.wide, amount: (4 - m.amount) % 4 || 0 };
    }).map(function (m) {
      if (m.amount === 0) m.amount = 4;
      return m;
    });
  }

  function applyMoves(state, moves) {
    var s = state;
    for (var k = 0; k < moves.length; k++) {
      var mv = moves[k];
      var src = psrc(mv.base, mv.wide);
      for (var t = 0; t < mv.amount; t++) {
        var next = new Array(54);
        for (var i = 0; i < 54; i++) next[i] = s[src[i]];
        s = next;
      }
    }
    return s;
  }

  function applyAlg(state, alg) {
    return applyMoves(state, parseMoves(alg));
  }

  function invertAlg(alg) {
    return movesToString(invertMoves(parseMoves(alg)));
  }

  /* ------------------------------------------------------------------ checks */

  function faceOf(i) { return FACES[(i / 9) | 0]; }

  function centerColors(state) {
    var out = {};
    FACES.forEach(function (f) { out[f] = state[FACE_INDEX[f] * 9 + 4]; });
    return out;
  }

  function centersMoved(state) {
    var c = centerColors(state);
    return FACES.some(function (f) { return c[f] !== f; });
  }

  function isUniform(state) {
    for (var f = 0; f < 6; f++) {
      var base = f * 9;
      var col = state[base + 4];
      for (var i = 1; i < 9; i++) if (state[base + i] !== col) return false;
    }
    return true;
  }

  function isSolved(state) { return isUniform(state); }

  // The 12 side stickers of the last layer, clockwise from the back-left
  // corner.  Every face contributes its top row read right-to-left.
  var RING = (function () {
    var out = [];
    ['B', 'R', 'F', 'L'].forEach(function (face) {
      [2, 1, 0].forEach(function (c) {
        out.push(FACE_INDEX[face] * 9 + c);
      });
    });
    return out;
  })();

  function ringOf(state) {
    return RING.map(function (i) { return state[i]; });
  }

  var CORNER_SLOTS = {
    nw: { home: 'BL', idx: [0, 11] },
    ne: { home: 'BR', idx: [2, 3] },
    se: { home: 'FR', idx: [5, 6] },
    sw: { home: 'FL', idx: [8, 9] }
  };
  var EDGE_SLOTS = {
    n: { home: 'B', idx: 1 },
    e: { home: 'R', idx: 4 },
    s: { home: 'F', idx: 7 },
    w: { home: 'L', idx: 10 }
  };

  // position -> home position, e.g. { nw: 'se', ... }
  function cornerPerm(state) {
    var r = ringOf(state);
    var out = {};
    Object.keys(CORNER_SLOTS).forEach(function (pos) {
      var slot = CORNER_SLOTS[pos];
      var pair = [r[slot.idx[0]], r[slot.idx[1]]].sort().join('');
      var hit = Object.keys(CORNER_SLOTS).filter(function (p) {
        return CORNER_SLOTS[p].home.split('').sort().join('') === pair;
      })[0];
      out[pos] = hit || null;
    });
    return out;
  }

  function edgePerm(state) {
    var r = ringOf(state);
    var out = {};
    Object.keys(EDGE_SLOTS).forEach(function (pos) {
      var col = r[EDGE_SLOTS[pos].idx];
      var hit = Object.keys(EDGE_SLOTS).filter(function (p) {
        return EDGE_SLOTS[p].home === col;
      })[0];
      out[pos] = hit || null;
    });
    return out;
  }

  function permKey(state) {
    var cp = cornerPerm(state), ep = edgePerm(state);
    return Object.keys(cp).map(function (k) { return k + '>' + cp[k]; }).join(',') + '|' +
      Object.keys(ep).map(function (k) { return k + '>' + ep[k]; }).join(',');
  }

  // Why is this not a plain last-layer permutation?  null when it is one.
  function pllProblem(state) {
    var uOff = 0;
    for (var i = 0; i < 9; i++) if (state[i] !== state[4]) return 'U face is not one colour';
    for (var f = 0; f < 6; f++) {
      if (f === 0) { uOff = 0; continue; }
      var base = f * 9;
      // rows 1 and 2 must be untouched
      for (var i2 = 0; i2 < 9; i2++) {
        if (i2 < 3) continue;
        if (state[base + i2] !== SOLVED[base + i2]) return 'layer below the last layer is not solved';
      }
    }
    var r = ringOf(state);
    var counts = {};
    r.forEach(function (c) { counts[c] = (counts[c] || 0) + 1; });
    var bad = Object.keys(counts).filter(function (c) {
      return c === 'U' || counts[c] !== 3;
    });
    if (bad.length) return 'side stickers are not a permutation of the last layer';
    var cp = cornerPerm(state), ep = edgePerm(state);
    if (Object.keys(cp).some(function (k) { return !cp[k]; })) return 'corner colours are not a valid corner set';
    if (Object.keys(ep).some(function (k) { return !ep[k]; })) return 'edge colours are not a valid edge set';
    return null;
  }

  function isPLLState(state) { return pllProblem(state) === null; }

  // Smallest k with U^k(state) solved, or -1.
  function aufFixes(state) {
    var s = state;
    for (var k = 0; k < 4; k++) {
      if (isSolved(s)) return k;
      s = applyMoves(s, [{ base: 'U', wide: false, amount: 1 }]);
    }
    return -1;
  }

  // Two last-layer states describe the same PLL case when they differ by an AUF.
  function canonicalKey(state) {
    var best = null;
    var s = state;
    for (var k = 0; k < 4; k++) {
      var key = permKey(s);
      if (best === null || key < best) best = key;
      s = applyMoves(s, [{ base: 'U', wide: false, amount: 1 }]);
    }
    return best;
  }

  var UNDO_ROTATIONS = ['', "x", "x2", "x'", "y", "y2", "y'", "z", "z2", "z'"];

  // Strip the net whole-cube rotation an algorithm carries (x/y/z, or a `d`/`u`
  // wide move) by appending the inverse rotation, so the result is a state with
  // the last layer on U.  Returns the algorithm string to show and to use.
  function normalizeAlg(alg) {
    var moves = parseMoves(alg);
    var state = applyMoves(SOLVED, moves);
    if (!centersMoved(state)) return { alg: movesToString(moves), moves: moves, rotation: '' };
    for (var i = 1; i < UNDO_ROTATIONS.length; i++) {
      var rot = UNDO_ROTATIONS[i];
      var extra = parseMoves(rot);
      var test = applyMoves(state, extra);
      if (!centersMoved(test)) {
        var all = moves.concat(extra);
        return { alg: movesToString(all), moves: all, rotation: rot };
      }
    }
    throw new Error('could not normalise orientation of "' + alg + '"');
  }

  /* ------------------------------------------------------------------ exports */

  return {
    FACES: FACES,
    FACE_INDEX: FACE_INDEX,
    SOLVED: SOLVED,
    RING: RING,
    geom: GEOM,
    faceletIndex: function (face, r, c) { return FACE_INDEX[face] * 9 + r * 3 + c; },
    parseMoves: parseMoves,
    movesToString: movesToString,
    invertMoves: invertMoves,
    invertAlg: invertAlg,
    applyMoves: applyMoves,
    applyAlg: applyAlg,
    apply: applyAlg,
    normalizeAlg: normalizeAlg,
    ringOf: ringOf,
    cornerPerm: cornerPerm,
    edgePerm: edgePerm,
    permKey: permKey,
    canonicalKey: canonicalKey,
    pllProblem: pllProblem,
    isPLLState: isPLLState,
    isSolved: isSolved,
    isUniform: isUniform,
    centersMoved: centersMoved,
    aufFixes: aufFixes
  };
});
