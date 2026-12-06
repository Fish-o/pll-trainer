/*
 * panel.js — the last layer, opened out.
 *
 * A cube can never show you its front, left and right side at once, so the top
 * layer is opened out here: the U face sits as a plate seen from above, and its
 * four side rows hang off the edges as walls, the back one standing up above the
 * top so it is on screen without turning anything.  Every side of the layer is
 * visible at once, which is what a run needs — nothing to press but "next".
 *
 * The projection is the classic squashed top face plus full-height walls, with
 * each wall darkened away from the fold and the back wall smaller and dimmer, so
 * the whole thing reads as a shallow box rather than a flat ring.
 *
 * Ring order matches the flat map — back, right, front, left, each face read
 * right to left — so the cell mapping is identical to diagram.js.  That means
 * the two pictures can be swapped for each other without relearning anything.
 *
 * Below the ring the front wall also shows the row under the last layer, which is
 * already solved: three stickers of that face's own colour, dimmed.  It is context,
 * not a question — it says which colour belongs on the side you are looking at, so
 * the pattern can be lined up against a real cube without guessing.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Panel = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var PALETTE = {
    U: '#eecb1f', R: '#c8402f', F: '#1c9e5f', D: '#eef2f6', L: '#ef7a1f', B: '#2f6ec9'
  };

  // The top face, seen from above and in front: a trapezoid, narrower at the back.
  var PLATE = { tl: [85, 112], tr: [215, 112], br: [220, 200], bl: [80, 200] };

  // Each wall: the plate edge it hangs from, how far it reaches, and how much it
  // narrows on the way out (the back one shrinks most: it is furthest away).
  // `rows` is how many rows of that face are shown: the ring, plus for the front
  // the solved row under it, which says which colour belongs on this side.
  var SIDES = [
    { key: 'B', ring: [0, 1, 2], a: 'tl', b: 'tr', out: [0, -27], taper: 0.14, light: 0.60, rows: 1 },
    { key: 'L', ring: [11, 10, 9], a: 'tl', b: 'bl', out: [-33, 8], taper: 0.10, light: 0.86, rows: 1 },
    { key: 'R', ring: [3, 4, 5], a: 'tr', b: 'br', out: [33, 8], taper: 0.10, light: 0.76, rows: 1 },
    { key: 'F', ring: [8, 7, 6], a: 'bl', b: 'br', out: [0, 35], taper: -0.04, light: 1.0, rows: 2 }
  ];

  var INSET = 2.1;    // gap between stickers
  var RADIUS = 4.5;
  var FALLOFF = 0.30; // how much a wall darkens from the fold to its outer edge
  var CONTEXT = 0.42; // how far the solved row is pushed back, in colour

  function hexToRgb(h) {
    var s = h.replace('#', '');
    return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
  }

  // push a colour back toward the page so context rows read as solved, not asked
  function sky(hex, t) {
    var c = hexToRgb(hex);
    var bg = [13, 16, 22];
    return '#' + [0, 1, 2].map(function (i) {
      var v = Math.round(c[i] + (bg[i] - c[i]) * t);
      return ('0' + v.toString(16)).slice(-2);
    }).join('');
  }

  function rgb(c, k) {
    return 'rgb(' + Math.round(Math.min(255, c[0] * k)) + ',' + Math.round(Math.min(255, c[1] * k)) +
      ',' + Math.round(Math.min(255, c[2] * k)) + ')';
  }

  function add(p, q) { return [p[0] + q[0], p[1] + q[1]]; }  function sub(p, q) { return [p[0] - q[0], p[1] - q[1]]; }
  function mul(p, k) { return [p[0] * k, p[1] * k]; }
  function lerp(p, q, t) { return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; }
  function len(p) { return Math.sqrt(p[0] * p[0] + p[1] * p[1]) || 1; }
  function unit(p) { return mul(p, 1 / len(p)); }

  function centroid(pts) {
    var x = 0, y = 0;
    for (var i = 0; i < pts.length; i++) { x += pts[i][0]; y += pts[i][1]; }
    return [x / pts.length, y / pts.length];
  }

  function inset(pts, d) {
    var c = centroid(pts);
    return pts.map(function (p) { return add(p, mul(unit(sub(c, p)), Math.min(d, len(sub(c, p)) * 0.4))); });
  }

  function roundPath(pts) {
    var out = '';
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      var prev = pts[(i + pts.length - 1) % pts.length];
      var next = pts[(i + 1) % pts.length];
      var r = Math.min(RADIUS, len(sub(prev, p)) * 0.42, len(sub(next, p)) * 0.42);
      out += (i ? 'L' : 'M');
      out += fmt(add(p, mul(unit(sub(prev, p)), r)));
      out += 'Q' + p[0].toFixed(1) + ',' + p[1].toFixed(1) + ' ';
      out += fmt(add(p, mul(unit(sub(next, p)), r)));
    }
    return out + 'Z';
  }

  function fmt(p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }

  function render(ring, opts) {
    opts = opts || {};
    var defs = [];
    var body = [];

    // --- the plate ------------------------------------------------------
    function platePoint(u, v) {
      return lerp(lerp(PLATE.tl, PLATE.tr, u), lerp(PLATE.bl, PLATE.br, u), v);
    }

    defs.push('<linearGradient id="pg" x1="' + PLATE.tl[0] + '" y1="' + PLATE.tl[1] +
      '" x2="' + PLATE.br[0] + '" y2="' + PLATE.br[1] + '" gradientUnits="userSpaceOnUse">' +
      '<stop offset="0" stop-color="' + rgb(hexToRgb(PALETTE.U), 1.06) + '"/>' +
      '<stop offset="1" stop-color="' + rgb(hexToRgb(PALETTE.U), 0.92) + '"/></linearGradient>');

    var plate = [];
    for (var j = 0; j < 3; j++) {
      for (var i = 0; i < 3; i++) {
        plate.push('<path d="' + roundPath(inset([
          platePoint(i / 3, j / 3), platePoint((i + 1) / 3, j / 3),
          platePoint((i + 1) / 3, (j + 1) / 3), platePoint(i / 3, (j + 1) / 3)
        ], INSET)) + '" fill="url(#pg)"/>');
      }
    }

    // --- the walls ------------------------------------------------------
    var walls = [];
    var back = [];
    var box = [PLATE.tl, PLATE.tr, PLATE.br, PLATE.bl];

    SIDES.forEach(function (side) {
      var a = PLATE[side.a], b = PLATE[side.b];
      var mid = lerp(a, b, 0.5);
      var rows = side.rows || 1;
      var out = mul(side.out, rows);
      var a2 = add(add(a, out), mul(sub(mid, a), side.taper));
      var b2 = add(add(b, out), mul(sub(mid, b), side.taper));
      box.push(a2, b2);

      // v runs 0 at the fold to `rows` at the far edge, one row per cell
      function point(u, v) { return lerp(lerp(a, b, u), lerp(a2, b2, u), v / rows); }

      // one gradient per wall, so it falls off away from the fold
      var gid = 'g' + side.key;
      var m2 = lerp(a2, b2, 0.5);
      defs.push('<linearGradient id="' + gid + '" x1="' + mid[0] + '" y1="' + mid[1] +
        '" x2="' + m2[0] + '" y2="' + m2[1] + '" gradientUnits="userSpaceOnUse">' +
        '<stop offset="0" stop-color="#ffffff" stop-opacity="0"/>' +
        '<stop offset="1" stop-color="#000000" stop-opacity="' + FALLOFF + '"/></linearGradient>');

      var cells = '';
      for (var r = 0; r < rows; r++) {
        for (var k = 0; k < 3; k++) {
          var v0 = r / rows, v1 = (r + 1) / rows;
          var pts = inset([
            point(k / 3, v0), point((k + 1) / 3, v0),
            point((k + 1) / 3, v1), point(k / 3, v1)
          ], INSET);
          // the ring is the question; the row below it is solved context
          var colour = r === 0
            ? (PALETTE[ring[side.ring[k]]] || '#20242c')
            : sky(PALETTE[side.key], CONTEXT);
          cells += '<path d="' + roundPath(pts) + '" fill="' + rgb(hexToRgb(colour), side.light) + '"/>' +
            '<path d="' + roundPath(pts) + '" fill="url(#' + gid + ')"/>';
        }
      }
      // the fold: a lit lip where the wall turns up from the plate
      var lip = '<path d="M' + fmt(a) + 'L' + fmt(b) + '" stroke="rgba(255,255,255,0.22)" ' +
        'stroke-width="1.4" fill="none"/>';

      (side.key === 'B' ? back : walls).push(cells + lip);
    });

    // back wall first, so the plate and the near walls sit on top of it
    body.push('<g>' + back.join('') + '</g>');
    body.push('<g>' + plate.join('') + '</g>');
    body.push('<g>' + walls.join('') + '</g>');

    var xs = box.map(function (p) { return p[0]; }), ys = box.map(function (p) { return p[1]; });
    var pad = 4;
    var viewBox = [
      Math.min.apply(null, xs) - pad, Math.min.apply(null, ys) - pad,
      Math.max.apply(null, xs) - Math.min.apply(null, xs) + pad * 2,
      Math.max.apply(null, ys) - Math.min.apply(null, ys) + pad * 2
    ].map(function (n) { return Math.round(n * 10) / 10; });
    return '<svg class="panel" viewBox="' + viewBox.join(' ') + '" preserveAspectRatio="xMidYMid meet" ' +
      '<defs>' + defs.join('') + '</defs>' + body.join('') + '</svg>';
  }

  return { render: render, PALETTE: PALETTE, SIDES: SIDES, PLATE: PLATE };
});
