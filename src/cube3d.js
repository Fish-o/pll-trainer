/*
 * cube3d.js — draws the whole cube in 3D as SVG.
 *
 * A tiny camera: rotate the world by yaw (about the vertical axis) and pitch
 * (towards the viewer), project with a mild perspective, keep the faces whose
 * normal still points at the viewer, and paint them back to front.
 *
 * The point is that this is the *actual cube*: the last layer carries the PLL
 * case and the two layers below are solved, exactly like the thing in your
 * hands.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./cube.js'));
  else root.Cube3D = factory(root.CubeKit);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (CK) {
  'use strict';

  var PALETTE = {
    U: '#eecb1f',
    R: '#c8402f',
    F: '#1c9e5f',
    D: '#eef2f6',
    L: '#ef7a1f',
    B: '#2f6ec9'
  };

  var BODY = '#151a22';
  var LIGHT = (function () {
    var v = [-0.38, 0.82, 0.42];
    var n = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / n, v[1] / n, v[2] / n];
  })();

  var VIEW = 300;
  var CX = 150, CY = 150;
  var S = 100;
  var DIST = 17;      // camera distance: larger = flatter, more isometric
  var HALF = 0.478;   // sticker half-size (leaves a thin plastic gap)

  function hexToRgb(h) {
    var s = h.replace('#', '');
    return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
  }

  var RGB = {};
  Object.keys(PALETTE).forEach(function (k) { RGB[k] = hexToRgb(PALETTE[k]); });
  var BODY_RGB = hexToRgb(BODY);

  function shaded(rgb, k) {
    var r = Math.round(Math.min(255, rgb[0] * k));
    var g = Math.round(Math.min(255, rgb[1] * k));
    var b = Math.round(Math.min(255, rgb[2] * k));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  function render(state, opts) {
    opts = opts || {};
    var yaw = opts.yaw == null ? -0.62 : opts.yaw;
    var pitch = opts.pitch == null ? 0.5 : opts.pitch;

    var ca = Math.cos(yaw), sa = Math.sin(yaw);
    var cb = Math.cos(pitch), sb = Math.sin(pitch);

    function rot(p) {
      var x = p[0] * ca + p[2] * sa;
      var z = -p[0] * sa + p[2] * ca;
      return [x, p[1] * cb - z * sb, p[1] * sb + z * cb];
    }
    function proj(p) {
      var r = rot(p);
      var f = DIST / (DIST - r[2]);
      return { x: CX + r[0] * f * S, y: CY - r[1] * f * S, z: r[2] };
    }
    function shadeOf(n) {
      var r = rot(n);
      var lam = Math.max(0, r[0] * LIGHT[0] + r[1] * LIGHT[1] + r[2] * LIGHT[2]);
      return 0.70 + 0.50 * lam;
    }
    function visible(n) { return rot(n)[2] > 0.0001; }

    function quad(centre, u, v, half) {
      var pts = [];
      var su = [0, 0, 0], sv = [0, 0, 0];
      su[u] = half; sv[v] = half;
      var combos = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      for (var i = 0; i < 4; i++) {
        var p = [
          centre[0] + su[0] * combos[i][0] + sv[0] * combos[i][1],
          centre[1] + su[1] * combos[i][0] + sv[1] * combos[i][1],
          centre[2] + su[2] * combos[i][0] + sv[2] * combos[i][1]
        ];
        pts.push(proj(p));
      }
      return pts;
    }

    function poly(pts) {
      return pts.map(function (p) { return Math.round(p.x * 10) / 10 + ',' + Math.round(p.y * 10) / 10; }).join(' ');
    }

    var defs = '';
    var body = [];
    var stickers = [];

    // the plastic body: six big quads just inside the sticker plane
    ['x', 'y', 'z'].forEach(function (axis) {
      var a = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
      var u = (a + 1) % 3, v = (a + 2) % 3;
      [-1, 1].forEach(function (sgn) {
        var n = [0, 0, 0];
        n[a] = sgn;
        if (!visible(n)) return;
        var centre = [0, 0, 0];
        centre[a] = 1.5 * sgn;
        var pts = quad(centre, u, v, 1.5);
        body.push('<polygon points="' + poly(pts) + '" fill="' + shaded(BODY_RGB, shadeOf(n)) + '"/>');
      });
    });

    // stickers
    var geom = CK.geom;
    for (var i = 0; i < 54; i++) {
      var g = geom[i];
      var n2 = g.n;
      if (!visible(n2)) continue;
      var ax = n2[0] ? 0 : n2[1] ? 1 : 2;
      var uu = (ax + 1) % 3, vv = (ax + 2) % 3;
      var centre2 = [0, 0, 0];
      centre2[ax] = 1.5 * n2[ax];
      centre2[uu] = g.p[uu];
      centre2[vv] = g.p[vv];
      var pts2 = quad(centre2, uu, vv, HALF);
      var depth = (pts2[0].z + pts2[1].z + pts2[2].z + pts2[3].z) / 4;
      var rgb = RGB[state[i]] || [120, 126, 140];
      var fill = shaded(rgb, shadeOf(n2));
      stickers.push({
        z: depth,
        svg: '<polygon points="' + poly(pts2) + '" fill="' + fill + '" stroke="' + fill +
          '" stroke-width="2.6" stroke-linejoin="round"/>'
      });
    }

    stickers.sort(function (a, b) { return a.z - b.z; });

    // frame the cube: the silhouette of a convex box is the hull of its corners
    var minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    [-1, 1].forEach(function (a) {
      [-1, 1].forEach(function (b) {
        [-1, 1].forEach(function (c) {
          var p = proj([a * 1.5, b * 1.5, c * 1.5]);
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        });
      });
    });
    var pad = Math.max(maxX - minX, maxY - minY) * 0.035;
    var vb = [minX - pad, minY - pad, (maxX - minX) + pad * 2, (maxY - minY) + pad * 2]
      .map(function (v) { return Math.round(v * 10) / 10; }).join(' ');

    return '<svg class="diagram cube3d" viewBox="' + vb + '" role="img" aria-label="PLL case on a cube">' +
      defs + body.join('') + stickers.map(function (s) { return s.svg; }).join('') + '</svg>';
  }

  return { render: render, PALETTE: PALETTE, VIEW: VIEW, S: S, CX: CX, CY: CY };
});
