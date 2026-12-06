#!/usr/bin/env node
/*
 * tools/mutations.js — does the proof suite actually have teeth?
 *
 * A test suite that cannot fail proves nothing.  This copies the project into a
 * temporary directory, introduces one real bug at a time, and checks that
 * tools/proof.js *fails* on the broken copy.  An escaped mutation is a hole in
 * the proof.
 *
 *   node tools/mutations.js
 */
'use strict';

var fs = require('fs');
var path = require('path');
var os = require('os');
var cp = require('child_process');

var ROOT = path.join(__dirname, '..');
var FILES = ['src/cube.js', 'src/pll.js', 'src/panel.js'];

var MUTATIONS = [
  {
    name: 'turn direction inverted (the -deg -> +deg bug that produced garbage perms)',
    file: 'src/cube.js',
    find: 'rotateVec(g.p, axis, -deg)',
    replace: 'rotateVec(g.p, axis, deg)'
  },
  {
    name: 'sticker normals not rotated with the turn',
    file: 'src/cube.js',
    find: 'var n2 = rotateVec(g.n, axis, -deg);',
    replace: 'var n2 = g.n;'
  },
  {
    name: 'ring read face-by-face in the wrong face order',
    file: 'src/cube.js',
    find: "['B', 'R', 'F', 'L'].forEach",
    replace: "['R', 'B', 'F', 'L'].forEach"
  },
  {
    name: 'ring read left-to-right instead of right-to-left (mirrored picture)',
    file: 'src/cube.js',
    find: '[2, 1, 0].forEach(function (c) {\n        out.push(FACE_INDEX[face] * 9 + c);',
    replace: '[0, 1, 2].forEach(function (c) {\n        out.push(FACE_INDEX[face] * 9 + c);'
  },
  {
    name: 'corner slot pairs swapped (breaks sticker adjacency)',
    file: 'src/cube.js',
    find: "nw: { home: 'BL', idx: [0, 11] },",
    replace: "nw: { home: 'BL', idx: [2, 3] },"
  },
  {
    name: 'two algorithms swapped between case ids in the table',
    file: 'src/pll.js',
    find: '{ id: \'T\', auf: 0, alg: "R U R\' U\' R\' F R2 U\' R\' U\' R U R\' F\'" }',
    replace: '{ id: \'T\', auf: 0, alg: "R\' U\' F\' R U R\' U\' R\' F R2 U\' R\' U\' R U R\' U R" }'
  },
  {
    name: 'AUF dropped from the displayed instruction',
    file: 'src/pll.js',
    find: "var AUF_LABEL = ['', \"U'\", 'U2', 'U'];",
    replace: "var AUF_LABEL = ['', '', '', ''];"
  },
  {
    name: 'AUF applied in the wrong direction',
    file: 'src/pll.js',
    find: "var AUF_MOVES = [[], [{ base: 'U', wide: false, amount: 3 }],\n    [{ base: 'U', wide: false, amount: 2 }], U];",
    replace: "var AUF_MOVES = [[], U, [{ base: 'U', wide: false, amount: 2 }],\n    [{ base: 'U', wide: false, amount: 3 }]];"
  },
  {
    name: 'set builder claims it closes the loop without checking',
    file: 'src/pll.js',
    find: 'return { seq: seq, endState: chosen.state, aufFix: chosen.fix, guaranteed: true };',
    replace: 'return { seq: seq, endState: CK.SOLVED, aufFix: chosen.fix, guaranteed: true };'
  },
  {
    name: 'guard against non-permuting algorithms removed',
    file: 'src/pll.js',
    find: "      if (CK.aufFixes(diagram) >= 0) throw new Error('that algorithm does not permute the last layer');",
    replace: ''
  },
  {
    name: 'the left wall drawn in the wrong direction (the bug that shipped)',
    file: 'src/panel.js',
    find: "{ key: 'L', ring: [11, 10, 9], a: 'tl', b: 'bl'",
    replace: "{ key: 'L', ring: [9, 10, 11], a: 'tl', b: 'bl'"
  },
  {
    name: 'the back wall drawn in the wrong direction',
    file: 'src/panel.js',
    find: "{ key: 'B', ring: [0, 1, 2], a: 'tl', b: 'tr'",
    replace: "{ key: 'B', ring: [2, 1, 0], a: 'tl', b: 'tr'"
  },
  {
    name: 'corner/edge parity check bypassed in the state solver',
    file: 'src/cube.js',
    find: 'function aufFixes(state) {',
    replace: 'function aufFixes(state) {\n    return 0;'
  }
];

function run(dir, args) {
  return cp.spawnSync(process.execPath, args, { cwd: dir, encoding: 'utf8' });
}

function copyProject() {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pll-mut-'));
  ['src', 'tools'].forEach(function (d) {
    fs.mkdirSync(path.join(dir, d), { recursive: true });
    fs.readdirSync(path.join(ROOT, d)).forEach(function (f) {
      var from = path.join(ROOT, d, f), to = path.join(dir, d, f);
      if (fs.statSync(from).isFile()) fs.copyFileSync(from, to);
    });
  });
  return dir;
}

/* ------------------------------------------------------------------ start */

var baseline = run(ROOT, [path.join(ROOT, 'tools/proof.js')]);
if (baseline.status !== 0) {
  process.stdout.write('the unmutated suite does not pass — fix that first\n');
  process.exit(1);
}
process.stdout.write('baseline: proof.js passes on the real tree\n\n');

var escaped = 0;
var rows = [];
MUTATIONS.forEach(function (m) {
  var dir = copyProject();
  var file = path.join(dir, m.file);
  var src = fs.readFileSync(file, 'utf8');
  if (src.indexOf(m.find) < 0) {
    rows.push(['  ????  ', m.name, 'anchor not found — mutation not applied']);
    escaped++;
    return;
  }
  fs.writeFileSync(file, src.replace(m.find, m.replace));

  var res = run(dir, [path.join(dir, 'tools/proof.js')]);
  var failedChecks = (res.stdout.match(/FAIL/g) || []).length;
  var caught = res.status !== 0;
  var how = failedChecks ? failedChecks + ' checks failed'
    : caught ? 'suite crashed instead of reporting — a catch, but not a diagnosis'
    : 'suite still passed';
  if (!caught) escaped++;
  rows.push([caught ? '  caught' : '  ESCAPED', m.name, how]);
  // also note the fast smoke test, for information
  var fast = run(dir, [path.join(dir, 'tools/verify.js')]);
  rows[rows.length - 1][2] += fast.status === 0 ? ' (verify.js missed it)' : ' (verify.js caught it too)';
});

rows.forEach(function (r) {
  process.stdout.write(r[0] + '  ' + r[1] + '\n           ' + r[2] + '\n');
});
process.stdout.write('\n' + MUTATIONS.length + ' mutations, ' + escaped + ' escaped\n');
process.exit(escaped ? 1 : 0);
