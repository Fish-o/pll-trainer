/*
 * diagram.js — draws a PLL case as the familiar last-layer map: the four
 * corners split diagonally into their two side stickers, the four edges with
 * one sticker each, and optional arrows for the permutation.
 *
 * ring order (12 side stickers, clockwise from the back-left corner):
 *   0,1,2  back row:  BL corner, B edge, BR corner
 *   3,4,5  right col: BR corner, R edge, FR corner
 *   6,7,8  front row: FR corner, F edge, FL corner
 *   9,10,11 left col:  FL corner, L edge, BL corner
 */
(function (root) {
  'use strict';

  var PALETTE = {
    U: '#eecb1f',
    R: '#c8402f',
    F: '#1c9e5f',
    D: '#eef2f6',
    L: '#ef7a1f',
    B: '#2f6ec9'
  };

  var PAD = 13, CELL = 88, GAP = 6, R = 10;
  var SPAN = 3 * CELL + 2 * GAP;
  var SIZE = SPAN + 2 * PAD;
  var MID = PAD + SPAN / 2;

  var CELLS = {
    nw: [0, 0], n: [1, 0], ne: [2, 0],
    w: [0, 1], c: [1, 1], e: [2, 1],
    sw: [0, 2], s: [1, 2], se: [2, 2]
  };

  var idx = 0;

  function pos(gx, gy) {
    return { x: PAD + gx * (CELL + GAP), y: PAD + gy * (CELL + GAP) };
  }
  function centre(name) {
    var c = CELLS[name];
    return { x: pos(c[0], c[1]).x + CELL / 2, y: pos(c[0], c[1]).y + CELL / 2 };
  }
  function r2(n) { return Math.round(n * 100) / 100; }
  function pts(list) {
    return list.map(function (p) { return r2(p.x) + ',' + r2(p.y); }).join(' ');
  }
  function roundedRect(x, y, w, h, r, fill, extra) {
    return '<rect x="' + r2(x) + '" y="' + r2(y) + '" width="' + r2(w) + '" height="' + r2(h) +
      '" rx="' + r + '" fill="' + fill + '"' + (extra || '') + '/>';
  }

  // The two triangles of a corner cell, with a hairline gap along the diagonal.
  function cornerCell(gx, gy, hColor, vColor, clipId) {
    var o = pos(gx, gy);
    var O = { x: gx === 0 ? 0 : CELL, y: gy === 0 ? 0 : CELL };
    var I = { x: CELL - O.x, y: CELL - O.y };
    var H = { x: CELL - O.x, y: O.y };
    var V = { x: O.x, y: CELL - O.y };

    function shift(region, gap) {
      // Push the two diagonal endpoints sideways, away from `region`.
      var dx = I.x - O.x, dy = I.y - O.y;
      var len = Math.hypot(dx, dy) || 1;
      var nx = dy / len, ny = -dx / len;
      var cx = (region[0].x + region[1].x + region[2].x) / 3;
      var cy = (region[0].y + region[1].y + region[2].y) / 3;
      var mx = (O.x + I.x) / 2, my = (O.y + I.y) / 2;
      var s = ((cx - mx) * nx + (cy - my) * ny) >= 0 ? 1 : -1;
      return [
        { x: region[0].x + nx * gap * s, y: region[0].y + ny * gap * s },
        region[1],
        { x: region[2].x + nx * gap * s, y: region[2].y + ny * gap * s }
      ];
    }

    function abs(points) {
      return points.map(function (p) { return { x: p.x + o.x, y: p.y + o.y }; });
    }

    var hRegion = abs(shift([O, H, I], 1.6));
    var vRegion = abs(shift([O, V, I], 1.6));

    return '<g clip-path="url(#' + clipId + ')">' +
      '<polygon points="' + pts(hRegion) + '" fill="' + hColor + '"/>' +
      '<polygon points="' + pts(vRegion) + '" fill="' + vColor + '"/>' +
      '</g>';
  }

  // A short, almost straight arrow between two cells.  `offset` pushes it
  // sideways when the same pair of pieces swaps (two arrows on one line).
  function arrowPath(from, to, offset) {
    var A = centre(from), B = centre(to);
    var dx = B.x - A.x, dy = B.y - A.y;
    var len = Math.hypot(dx, dy) || 1;
    var px = -dy / len, py = dx / len;
    A = { x: A.x + px * offset, y: A.y + py * offset };
    B = { x: B.x + px * offset, y: B.y + py * offset };

    // bow away from the middle of the diagram, so the arrows fan outwards
    var mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
    var ox = mx - MID, oy = my - MID;
    var on = Math.hypot(ox, oy);
    var bow = (offset ? 0 : 0.085) * len;
    var cx = mx, cy = my;
    if (on > 6) { cx = mx + (ox / on) * bow; cy = my + (oy / on) * bow; }

    function q(t) {
      var u = 1 - t;
      return {
        x: u * u * A.x + 2 * u * t * cx + t * t * B.x,
        y: u * u * A.y + 2 * u * t * cy + t * t * B.y
      };
    }
    var trim = 34, t0 = 0, t1 = 1;
    for (var i = 0; i < 60; i++) {
      var t = i / 59;
      if (Math.hypot(q(t).x - A.x, q(t).y - A.y) >= trim) { t0 = t; break; }
    }
    for (var j = 0; j < 60; j++) {
      var s = 1 - j / 59;
      if (Math.hypot(q(s).x - B.x, q(s).y - B.y) >= trim) { t1 = s; break; }
    }
    var p0 = q(t0), p1 = q(t1);
    return 'M' + r2(p0.x) + ',' + r2(p0.y) + 'Q' + r2(cx) + ',' + r2(cy) + ' ' + r2(p1.x) + ',' + r2(p1.y);
  }

  function render(ring, opts) {
    opts = opts || {};
    var arrows = opts.arrows === true;
    var id = 'pll' + (++idx);
    var out = [];

    var defs = '<defs>';
    ['nw', 'ne', 'se', 'sw'].forEach(function (name) {
      var c = CELLS[name], p = pos(c[0], c[1]);
      defs += '<clipPath id="' + id + '-' + name + '">' +
        '<rect x="' + r2(p.x) + '" y="' + r2(p.y) + '" width="' + CELL + '" height="' + CELL + '" rx="' + R + '"/>' +
        '</clipPath>';
    });
    defs += '<marker id="' + id + '-head" viewBox="0 0 12 12" refX="10.6" refY="6" markerWidth="5.6" markerHeight="5.6" orient="auto">' +
      '<path d="M1.2,1.4 L11.4,6 L1.2,10.6 L4.4,6 z" fill="#f6f8fb"/></marker>';
    defs += '</defs>';

    // base plate behind everything (keeps the gaps readable on any background)
    out.push(defs);

    // centre: the (uniform) top face
    var cp = pos(1, 1);
    out.push(roundedRect(cp.x, cp.y, CELL, CELL, R, 'rgba(238,203,31,0.14)', ' stroke="rgba(238,203,31,0.22)" stroke-width="1.5"'));

    var col = function (i) { return PALETTE[ring[i]] || '#4a4f5c'; };

    // edges
    out.push(roundedRect(pos(1, 0).x, pos(1, 0).y, CELL, CELL, R, col(1)));
    out.push(roundedRect(pos(2, 1).x, pos(2, 1).y, CELL, CELL, R, col(4)));
    out.push(roundedRect(pos(1, 2).x, pos(1, 2).y, CELL, CELL, R, col(7)));
    out.push(roundedRect(pos(0, 1).x, pos(0, 1).y, CELL, CELL, R, col(10)));

    // corners: horizontal side first, then the vertical one on top
    out.push(cornerCell(0, 0, col(0), col(11), id + '-nw'));
    out.push(cornerCell(2, 0, col(2), col(3), id + '-ne'));
    out.push(cornerCell(2, 2, col(6), col(5), id + '-se'));
    out.push(cornerCell(0, 2, col(8), col(9), id + '-sw'));

    if (arrows && opts.arrowsList && opts.arrowsList.length) {
      var list = opts.arrowsList;
      var paths = [];
      list.forEach(function (a) {
        if (a.from === a.to) return;
        // A swap produces two arrows on the same line.  The perpendicular is
        // computed from each arrow's own direction, so giving both the same
        // signed offset puts them on opposite sides automatically.
        var reciprocal = list.some(function (b) { return b.from === a.to && b.to === a.from; });
        paths.push(arrowPath(a.from, a.to, reciprocal ? 16 : 0));
      });
      var halo = '', heads = '';
      paths.forEach(function (d) {
        halo += '<path d="' + d + '" fill="none" stroke="rgba(6,8,11,0.6)" stroke-width="6.4" stroke-linecap="round"/>';
        heads += '<path d="' + d + '" fill="none" stroke="#f6f8fb" stroke-width="2.7" stroke-linecap="round" marker-end="url(#' + id + '-head)"/>';
      });
      out.push('<g class="arrows">' + halo + heads + '</g>');
    }

    return '<svg class="diagram" viewBox="0 0 ' + SIZE + ' ' + SIZE + '" role="img" aria-label="PLL case">' + out.join('') + '</svg>';
  }

  root.Diagram = { render: render, PALETTE: PALETTE };
})(window);
