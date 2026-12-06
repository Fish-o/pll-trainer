#!/usr/bin/env node
/*
 * tools/build.js — collapse the app into one self-contained HTML file.
 *
 * The app has no runtime dependencies and no modules, so "building" it is just
 * inlining styles.css and the six scripts in the order index.html loads them.
 * The result is one file with zero requests: nothing to fetch, nothing to 404,
 * and it works from file:// or from any static host.
 *
 *   node tools/build.js      ->  dist/index.html
 */
'use strict';

var fs = require('fs');
var path = require('path');
var zlib = require('zlib');

var root = path.join(__dirname, '..');
function read(rel) { return fs.readFileSync(path.join(root, rel), 'utf8'); }

/* Strip what the browser does not need: comments, indentation, blank lines.
   Nothing smarter than that — the sources are small and correctness matters
   more than the last few hundred bytes. */
function squeeze(src) {
  var out = src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map(function (line) { return line.replace(/\s+$/, ''); })
    .filter(function (line) { return line && !/^\s*\/\//.test(line); })
    .map(function (line) { return line.replace(/^\s+/, ''); })
    .join('\n');

  if (out.indexOf('/*') >= 0) throw new Error('unterminated block comment left in output');
  return out;
}

var html = read('index.html');
var scripts = [];
html.replace(/<script defer src="([^"]+)"><\/script>/g, function (_, src) { scripts.push(src); });
if (scripts.length < 5) throw new Error('expected the scripts to be linked from index.html');

html = html.replace(/\s*<link rel="stylesheet" href="styles\.css">/, '\n  <style>\n' + squeeze(read('styles.css')) + '\n  </style>');

// One inline script at the same place in the document. Deferral is done by
// hand: running at DOMContentLoaded lets the shell paint before any of this
// executes, which is what makes the first screen appear immediately.
var bundle = scripts.map(function (src) { return squeeze(read(src)); }).join('\n');
if (/<\/script/i.test(bundle)) throw new Error('a source file contains a literal </script>');

// Deferral is done by hand: running at DOMContentLoaded lets the static shell
// paint before any of this executes, which is what makes the first screen show
// up immediately instead of after the parser has chewed through the scripts.
var wrapped = 'window.addEventListener("DOMContentLoaded",function(){\n' + bundle + '\n});';
if (/<\/script/i.test(wrapped)) throw new Error('a source file contains a literal </script>');

html = html.replace(
  /<script defer src="[^"]+"><\/script>\s*/g, ''
).replace(
  /<\/body>/,
  '  <script>\n' + wrapped + '\n  </script>\n</body>'
);

// Fail loudly if the bundle is not valid JavaScript.
scripts.forEach(function (src) {
  try { new Function(fs.readFileSync(path.join(root, src), 'utf8')); }
  catch (e) { throw new Error(src + ' does not parse: ' + e.message); }
});

var outDir = path.join(root, 'dist');
fs.mkdirSync(outDir, { recursive: true });
var outFile = path.join(outDir, 'index.html');
fs.writeFileSync(outFile, html);

var raw = Buffer.byteLength(html);
var gz = zlib.gzipSync(html, { level: 9 }).length;
function kb(n) { return (n / 1024).toFixed(1) + 'kB'; }
console.log('dist/index.html  ' + kb(raw) + '  (' + kb(gz) + ' gzipped, ' + scripts.length + ' scripts + 1 stylesheet inlined)');
