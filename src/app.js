/*
 * app.js — the trainer: pick a set of PLL cases, flash them one at a time,
 * and finish on a cube that is solved again.
 */
(function () {
  'use strict';

  var CK = window.CubeKit, PLL = window.PLLKit, DG = window.Diagram;

  var STORE_KEY = 'pll-trainer/v1';

  /* ------------------------------------------------------------- storage */

  var DEFAULTS = {
    settings: {
      count: 10,
      arrows: false,
      hideAfter: 0,
      view: 'panel',
      cases: PLL.ids.slice(),
      algs: {}
    },
    stats: { cases: {}, sets: { n: 0, solved: 0 } }
  };

  var saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (e) { saved = {}; }

  var settings = Object.assign({}, DEFAULTS.settings, saved.settings || {});
  var stats = {
    cases: Object.assign({}, (saved.stats || {}).cases || {}),
    sets: Object.assign({}, DEFAULTS.stats.sets, (saved.stats || {}).sets || {})
  };
  // `view3d` was the old boolean; the view is a three-way choice now.
  if (settings.view == null) settings.view = saved.settings && saved.settings.view3d === false ? 'flat' : 'panel';
  if (['panel', 'cube', 'flat'].indexOf(settings.view) < 0) settings.view = 'panel';
  delete settings.view3d;
  settings.algs = settings.algs || {};
  settings.cases = (settings.cases || []).filter(function (id) { return PLL.byId[id]; });
  if (!settings.cases.length) settings.cases = PLL.ids.slice();

  function persist() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ settings: settings, stats: stats }));
    } catch (e) { /* private mode, whatever */ }
  }

  // User-edited algorithms replace the built-in ones for this browser only.
  Object.keys(settings.algs).forEach(function (id) {
    var c = PLL.rebuild(id, settings.algs[id]);
    if (c.error) { delete settings.algs[id]; return; }
    PLL.byId[id] = c;
    var i = PLL.cases.map(function (x) { return x.id; }).indexOf(id);
    if (i >= 0) PLL.cases[i] = c;
  });

  /* ---------------------------------------------------------------- state */

  var ui = {
    phase: 'idle',
    set: [],
    idx: 0,
    times: [],
    t0: 0,
    caseT0: 0,
    total: 0,
    endState: null,
    aufFix: 0,
    guaranteed: true,
    open: null,
    revealed: false,
    lastOk: null,
    yaw: -0.62,
    pitch: 0.5,
    spin: 0
  };

  var dragging = null;
  var dragged = 0;

  var fuseTimer = null;
  var clockTimer = null;
  var toastTimer = null;

  var stage = document.getElementById('stage');
  var overlay = document.getElementById('overlay');
  var drawer = document.getElementById('drawer');
  var toastEl = document.getElementById('toast');

  /* ---------------------------------------------------------------- utils */

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function fmtClock(ms) {
    var t = Math.max(0, ms) / 1000;
    var m = Math.floor(t / 60);
    var s = t - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1);
  }

  function fmtSecs(ms) {
    if (!isFinite(ms) || ms <= 0) return '—';
    return (ms / 1000).toFixed(1) + 's';
  }

  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    requestAnimationFrame(function () { toastEl.classList.add('on'); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.remove('on');
      setTimeout(function () { toastEl.hidden = true; }, 220);
    }, 2600);
  }

  function pool() {
    return settings.cases.map(function (id) { return PLL.byId[id]; }).filter(function (c) { return c && !c.error; });
  }

  // Rendered SVG is pure: same picture in, same string out.  Keep the ones we
  // have built so a step is a string swap instead of a re-render, and so the
  // 21-card drawer is built once per edit rather than once per open.
  var svgCache = Object.create(null), svgCount = 0;
  function cached(key, make) {
    var hit = svgCache[key];
    if (hit != null) return hit;
    if (svgCount > 900) { svgCache = Object.create(null); svgCount = 0; }
    svgCount++;
    return (svgCache[key] = make());
  }

  function diagram(c, arrows) {
    return cached('d|' + c.ring.join('') + (arrows ? '|a' : ''),
      function () { return DG.render(c.ring, { arrows: !!arrows, arrowsList: c.arrows }); });
  }

  // A set is a list of presentations: one case shown in one of its four
  // quarters, which is what gives you something new to recognise each time.
  function panelMarkup(p) {
    return cached('p|' + p.ring.join(''), function () { return window.Panel.render(p.ring); });
  }

  function cubeMarkup(p) {
    return window.Cube3D.render(p.state, { yaw: ui.yaw, pitch: ui.pitch });
  }

  function aufPrefix(p) {
    return p.aufLabel ? '<span class="rauf">' + esc(p.aufLabel) + '</span>' : '';
  }

  function drawCube() {
    var el = document.getElementById('cube3d');
    if (!el || !ui.set.length || ui.idx >= ui.set.length) return;
    el.innerHTML = cubeMarkup(ui.set[ui.idx]);
  }

  function spinTo(target) {
    var from = ui.yaw, t0 = performance.now(), dur = 240;
    cancelAnimationFrame(ui.spin);
    function step() {
      var t = Math.min(1, (performance.now() - t0) / dur);
      var e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      ui.yaw = from + (target - from) * e;
      drawCube();
      if (t < 1) ui.spin = requestAnimationFrame(step);
    }
    step();
  }

  function spin(dir) {
    if (settings.view !== 'cube') return;
    var quarter = Math.PI / 4;
    var target = Math.round((ui.yaw + dir * quarter) / quarter) * quarter;
    spinTo(target);
  }

  /* --------------------------------------------------------------- actions */

  function start() {
    var p = pool();
    if (!p.length) { toast('No cases selected — turn some on in Settings.'); return; }
    var built = PLL.buildSet(settings.count, p);
    ui.phase = 'run';
    ui.set = built.seq;
    ui.idx = 0;
    ui.times = [];
    ui.endState = built.endState;
    ui.aufFix = built.aufFix;
    ui.guaranteed = built.guaranteed;
    ui.t0 = performance.now();
    ui.caseT0 = ui.t0;
    ui.revealed = false;
    render();
  }

  function advance() {
    if (ui.phase !== 'run') return;
    var now = performance.now();
    ui.times.push(now - ui.caseT0);
    ui.idx += 1;
    ui.revealed = false;
    if (ui.idx >= ui.set.length) {
      ui.total = now - ui.t0;
      ui.phase = 'check';
      render();
      return;
    }
    ui.caseT0 = now;
    render();
  }

  function stop() {
    ui.phase = 'idle';
    render();
  }

  function verdict(ok) {
    ui.lastOk = ok;
    ui.phase = 'result';
    stats.sets.n += 1;
    if (ok) stats.sets.solved += 1;
    ui.set.forEach(function (c, i) {
      var st = stats.cases[c.id] || (stats.cases[c.id] = { n: 0, ms: 0, best: null });
      var t = ui.times[i] || 0;
      st.n += 1;
      st.ms += t;
      if (st.best === null || t < st.best) st.best = t;
    });
    persist();
    render();
  }

  function toggleReveal() {
    if (ui.phase !== 'run') return;
    ui.revealed = !ui.revealed;
    var el = document.getElementById('reveal');
    if (el) el.classList.toggle('on', ui.revealed);
  }

  /* ---------------------------------------------------------------- views */

  function counts() {
    return [5, 8, 10, 12, 15, 20];
  }

  function viewIdle() {
    var seg = counts().map(function (n) {
      return '<button data-action="count" data-value="' + n + '" aria-pressed="' + (settings.count === n) + '">' + n + '</button>';
    }).join('');
    return '' +
      '<div class="screen idle">' +
        '<div class="idle-mark"><i></i><i></i><i></i></div>' +
        '<p class="eyebrow">Recognition trainer</p>' +
        '<h1>PLL Trainer</h1>' +
        '<p class="lede">One case at a time. Recognise it, run the algorithm blind, and after the last one your cube is solved again.</p>' +
        '<div class="seg" role="group" aria-label="Cases per set">' + seg + '</div>' +
        '<button class="btn primary big" data-action="start">Start <span style="opacity:.6">·</span> ' + settings.count + ' cases</button>' +
        '<p class="hint"><kbd>Space</kbd> to start </p>' +
      '</div>';
  }

  function viewRun() {
    var total = ui.set.length;
    var c = ui.set[ui.idx];
    var pills = '';
    for (var i = 0; i < total; i++) {
      pills += '<i class="' + (i < ui.idx ? 'done' : i === ui.idx ? 'cur' : '') + '"></i>';
    }
    var fuse = settings.hideAfter
      ? '<div class="fuse"><i style="animation-duration:' + settings.hideAfter + 's"></i></div>'
      : '';
    var view = settings.view;
    var three = view === 'cube';
    var visual = view === 'cube'
      ? '<div class="case-diagram" id="cube3d">' + cubeMarkup(c) + '</div>'
      : view === 'flat'
        ? '<div class="case-diagram">' + diagram({ ring: c.ring, arrows: c.arrows }, settings.arrows) + '</div>'
        : '<div class="case-diagram panelwrap">' + panelMarkup(c) + '</div>';
    var spins = three
      ? '<button class="spinbtn left" data-action="spin" data-dir="-1" aria-label="Rotate the cube left">&#8249;</button>' +
        '<button class="spinbtn right" data-action="spin" data-dir="1" aria-label="Rotate the cube right">&#8250;</button>'
      : '';
    return '' +
      '<div class="screen run">' +
        '<div class="runbar">' +
          '<div class="pills">' + pills + '</div>' +
          (c.aufLabel ? '<div class="aufchip" title="Turn the top layer this far before the algorithm">' + esc(c.aufLabel) + '</div>' : '') +
          '<div class="clock">0:00.0</div>' +
          '<div class="counter"><b>' + (ui.idx + 1) + '</b><span>/</span>' + total + '</div>' +
        '</div>' +
        '<div class="card' + (three ? ' is3d' : '') + '" id="case-card">' +
          visual +
          spins +
          '<div class="reveal' + (ui.revealed ? ' on' : '') + '" id="reveal">' +
            '<span class="rname">' + esc(c.case.name) + '</span>' +
            '<span class="ralg">' + aufPrefix(c) + esc(c.case.alg) + '</span>' +
          '</div>' +
        '</div>' +
        fuse +
        '<div class="runfoot">' +
          '<span>Tap when you are done, or press <kbd>Space</kbd></span>' +
          '<span class="dotsep">·</span>' +
          (three ? '<span class="hint-drag">drag to rotate</span><span class="dotsep">·</span>' : '') +
          '<span><kbd>H</kbd> reveal</span>' +
        '</div>' +
      '</div>';
  }

  function viewCheck() {
    var n = ui.set.length;
    var warn = '';
    if (!ui.guaranteed) {
      warn = '<p class="lede">With this pool the run cannot be closed (a single case only loops after a multiple of its order). Your cube will end here:</p>' +
        '<div style="width:120px;height:120px">' + DG.render(CK.ringOf(ui.endState), { arrows: true }) + '</div>';
    }
    var auf = ui.aufFix > 0
      ? '<p class="hint">A last-quarter turn may be needed to line the top layer up.</p>'
      : '';
    return '' +
      '<div class="screen check">' +
        '<p class="eyebrow">' + n + ' cases done</p>' +
        '<h2>Look at your cube.</h2>' +
        '<p class="lede">If every algorithm went in cleanly, it is <b>solved</b>.</p>' +
        auf + warn +
        '<div class="verdict">' +
          '<button class="btn primary big" data-action="verdict" data-ok="1">Solved <kbd>Y</kbd></button>' +
          '<button class="btn big" data-action="verdict" data-ok="0">Not solved <kbd>N</kbd></button>' +
        '</div>' +
      '</div>';
  }

  function viewResult() {
    var avg = ui.total / Math.max(1, ui.set.length);
    var best = Math.min.apply(null, ui.times.concat([Infinity]));
    var pill = ui.lastOk
      ? '<span class="verdict-pill ok">✓ solved</span>'
      : '<span class="verdict-pill no">✗ check the cube</span>';
    var items = ui.set.map(function (c, i) {
      return '<li><div class="mini">' + diagram({ ring: c.ring, arrows: c.arrows }, false) + '</div>' +
        '<span class="tname">' + esc(c.aufLabel ? c.id + ' ' + c.aufLabel : c.id) + '</span>' +
        '<span class="ttime">' + fmtSecs(ui.times[i]) + '</span></li>';
    }).join('');
    return '' +
      '<div class="screen result">' +
        '<p class="eyebrow">Set complete</p>' +
        '<h2>' + ui.set.length + ' cases in ' + fmtClock(ui.total) + '</h2>' +
        pill +
        '<div class="statrow">' +
          '<div class="stat"><b>' + fmtSecs(avg) + '</b><span>avg / case</span></div>' +
          '<div class="stat"><b>' + fmtSecs(best) + '</b><span>fastest</span></div>' +
          '<div class="stat"><b>' + stats.sets.solved + '/' + stats.sets.n + '</b><span>sets solved</span></div>' +
        '</div>' +
        '<ol class="timeline">' + items + '</ol>' +
        '<button class="btn primary big" data-action="again">Again <kbd>Space</kbd></button>' +
      '</div>';
  }

  function view() {
    if (ui.phase === 'run') return viewRun();
    if (ui.phase === 'check') return viewCheck();
    if (ui.phase === 'result') return viewResult();
    return viewIdle();
  }

  /* --------------------------------------------------------------- render */

  function render() {
    stage.innerHTML = view();
    clearTimeout(fuseTimer);
    clearInterval(clockTimer);

    if (ui.phase === 'run') {
      if (settings.hideAfter) {
        var card = document.getElementById('case-card');
        fuseTimer = setTimeout(function () {
          if (card && ui.phase === 'run') card.classList.add('covered');
        }, settings.hideAfter * 1000);
      }
      clockTimer = setInterval(function () {
        var el = stage.querySelector('.clock');
        if (el) el.textContent = fmtClock(performance.now() - ui.t0);
      }, 100);
    }
    if (ui.open) renderDrawer();
  }

  /* --------------------------------------------------------------- drawer */

  function openDrawer(kind) {
    ui.open = kind;
    overlay.hidden = false;
    renderDrawer();
  }

  function closeDrawer() {
    ui.open = null;
    overlay.hidden = true;
    drawer.innerHTML = '';
  }

  function renderDrawer() {
    drawer.className = 'drawer' + (ui.open === 'algs' ? ' wide' : '');
    drawer.innerHTML = ui.open === 'algs' ? viewAlgs() : viewSettings();
  }

  function viewSettings() {
    var seg = counts().map(function (n) {
      return '<button data-action="count" data-value="' + n + '" aria-pressed="' + (settings.count === n) + '">' + n + '</button>';
    }).join('');

    var viewSeg = [['panel', 'Last layer'], ['cube', 'Cube'], ['flat', 'Flat']].map(function (v) {
      return '<button data-action="set-view" data-value="' + v[0] + '" aria-pressed="' + (settings.view === v[0]) + '">' + v[1] + '</button>';
    }).join('');
    var hideSeg = [0, 3, 5, 10].map(function (n) {
      return '<button data-action="hide-after" data-value="' + n + '" aria-pressed="' + (settings.hideAfter === n) + '">' +
        (n ? n + 's' : 'off') + '</button>';
    }).join('');

    var chips = PLL.ids.map(function (id) {
      var on = settings.cases.indexOf(id) >= 0;
      return '<button class="chip" data-action="toggle-case" data-id="' + id + '" aria-pressed="' + on + '">' + id + '</button>';
    }).join('');

    var solvedRate = stats.sets.n ? Math.round(100 * stats.sets.solved / stats.sets.n) + '%' : '—';

    return '' +
      '<div class="drawer-head"><h3>Settings</h3><button class="closebtn" data-action="close" aria-label="Close">✕</button></div>' +
      '<p class="sub">Stored in this browser only.</p>' +

      '<div class="group">' +
        '<h4>Cases per set</h4>' +
        '<div class="seg" role="group">' + seg + '</div>' +
        '<p class="note">The last case is picked so the whole run lands back on solved.</p>' +
      '</div>' +

      '<div class="group">' +
        '<h4>Case pool <span style="color:var(--muted-2)">· ' + settings.cases.length + ' of 21</span></h4>' +
        '<div class="chips">' + chips + '</div>' +
        '<div class="row" style="justify-content:flex-start;margin-top:9px">' +
          '<button class="chip" data-action="cases-all">all</button>' +
          '<button class="chip" data-action="cases-none">none</button>' +
        '</div>' +
      '</div>' +

      '<div class="group">' +
        '<h4>During a run</h4>' +
        '<div class="toggle">' +
          '<div><div class="tlabel">View</div><div class="tdesc">Last layer opens the top layer out, so all four sides are on screen and nothing has to be pressed. Cube is the real thing, but you only ever see two sides of it.</div></div>' +
          '<div class="seg" style="padding:3px">' + viewSeg + '</div>' +
        '</div>' +
        '<div class="toggle"' + (settings.view !== 'flat' ? ' style="opacity:.45"' : '') + '>' +
          '<div><div class="tlabel">Permutation arrows</div><div class="tdesc">Only used by the flat diagram. Turns recognition into copying.</div></div>' +
          '<button class="switch" role="switch" aria-checked="' + !!settings.arrows + '" data-action="toggle-arrows"></button>' +
        '</div>' +
        '<div class="toggle">' +
          '<div><div class="tlabel">Hide the case after</div><div class="tdesc">Forces you to hold the pattern in your head.</div></div>' +
          '<div class="seg" style="padding:3px">' + hideSeg + '</div>' +
        '</div>' +
      '</div>' +

      '<div class="group">' +
        '<h4>Statistics</h4>' +
        '<div class="toggle"><div class="tlabel">Sets finished</div><div class="best" style="font:500 13px var(--mono)">' + stats.sets.n + '</div></div>' +
        '<div class="toggle"><div class="tlabel">Sets solved</div><div class="best" style="font:500 13px var(--mono)">' + solvedRate + '</div></div>' +
        '<div class="row" style="justify-content:flex-start;margin-top:12px">' +
          '<button class="btn ghost" data-action="reset-stats">Reset statistics</button>' +
        '</div>' +
      '</div>';
  }

  function viewAlgs() {
    var cards = PLL.cases.map(function (c) {
      var st = stats.cases[c.id];
      var avg = st && st.n ? st.ms / st.n : 0;
      var foot = st && st.n ? 'avg ' + fmtSecs(avg) + ' · ' + st.n + ' run' + (st.n === 1 ? '' : 's') : 'not practised yet';
      return '' +
        '<div class="algcard' + (c.error ? ' err' : '') + '">' +
          '<div class="thumb">' + diagram(c, true) + '</div>' +
          '<div class="meta">' +
            '<div class="top"><span class="id">' + esc(c.name) + '</span></div>' +
            '<div class="shape">' + esc(c.error || c.shape) + '</div>' +
            '<div class="algrow">' +
              (c.auf ? '<span class="rauf">' + ['', "U'", 'U2', 'U'][c.auf] + '</span>' : '') +
              '<input class="alg-input" data-id="' + c.id + '" value="' + esc(c.alg) + '" spellcheck="false" autocomplete="off" aria-label="Algorithm for ' + c.id + '">' +
              (settings.algs[c.id] ? '<button class="mini-reset" data-action="reset-alg" data-id="' + c.id + '">reset</button>' : '') +
            '</div>' +
            '<div class="best">' + esc(foot) + '</div>' +
          '</div>' +
        '</div>';
    }).join('');

    return '' +
      '<div class="drawer-head"><h3>Algorithms</h3><button class="closebtn" data-action="close" aria-label="Close">✕</button></div>' +
      '<p class="sub">21 cases. Edit an algorithm and the diagram is redrawn from it, so the picture always matches what you actually do.</p>' +
      '<div class="alggrid">' + cards + '</div>';
  }

  function commitAlg(id, value) {
    var c = PLL.rebuild(id, value);
    if (c.error) { toast('Not a PLL algorithm: ' + c.error); return false; }
    var clash = PLL.cases.filter(function (o) { return o.id !== id && o.key === c.key; })[0];
    if (clash) { toast('That is the ' + clash.id + ' case.'); return false; }
    PLL.byId[id] = c;
    var i = PLL.cases.map(function (x) { return x.id; }).indexOf(id);
    if (i >= 0) PLL.cases[i] = c;
    settings.algs[id] = c.alg;
    persist();
    if (ui.open === 'algs') {
      renderDrawer();
      var input = drawer.querySelector('.alg-input[data-id="' + id + '"]');
      if (input) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
    }
    return true;
  }

  function resetAlg(id) {
    delete settings.algs[id];
    var base = PLL.cases.filter(function (x) { return x.id === id; })[0];
    var fresh = PLL.rebuild(id, defaultAlgFor(id));
    PLL.byId[id] = fresh;
    var i = PLL.cases.map(function (x) { return x.id; }).indexOf(id);
    if (i >= 0) PLL.cases[i] = fresh;
    persist();
    renderDrawer();
    void base;
  }

  function defaultAlgFor(id) {
    var c = PLL.cases.filter(function (x) { return x.id === id; })[0];
    return c ? c.rawAlg : id;
  }

  /* --------------------------------------------------------------- events */

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-action]');
    if (!el) {
      if (dragged > 8) { dragged = 0; return; }
      if (ui.phase === 'run' && e.target.closest('#case-card')) advance();
      return;
    }
    var a = el.getAttribute('data-action');
    switch (a) {
      case 'start':
      case 'again': start(); break;
      case 'next': advance(); break;
      case 'spin': spin(Number(el.getAttribute('data-dir'))); break;
      case 'reveal': toggleReveal(); break;
      case 'verdict': verdict(el.getAttribute('data-ok') === '1'); break;
      case 'stop': stop(); break;
      case 'count': settings.count = Number(el.getAttribute('data-value')); persist(); render(); if (ui.open) renderDrawer(); break;
      case 'hide-after': settings.hideAfter = Number(el.getAttribute('data-value')); persist(); render(); if (ui.open) renderDrawer(); break;
      case 'toggle-arrows': settings.arrows = !settings.arrows; persist(); render(); if (ui.open) renderDrawer(); break;
      case 'set-view': settings.view = el.getAttribute('data-value'); persist(); render(); if (ui.open) renderDrawer(); break;
      case 'open-settings': openDrawer('settings'); break;
      case 'open-algs': openDrawer('algs'); break;
      case 'close': closeDrawer(); break;
      case 'toggle-case': toggleCase(el.getAttribute('data-id')); break;
      case 'cases-all': setCases(true); break;
      case 'cases-none': setCases(false); break;
      case 'reset-stats': stats.cases = {}; stats.sets = { n: 0, solved: 0 }; persist(); renderDrawer(); toast('Statistics cleared.'); break;
      case 'reset-alg': resetAlg(el.getAttribute('data-id')); toast('Algorithm reset.'); break;
    }
  });

  stage.addEventListener('pointerdown', function (e) {
    if (settings.view !== 'cube' || ui.phase !== 'run') return;
    if (e.target.closest('[data-action]')) return;
    if (!e.target.closest('#case-card')) return;
    cancelAnimationFrame(ui.spin);
    dragging = { x: e.clientX, y: e.clientY };
    dragged = 0;
    try { e.target.closest('#case-card').setPointerCapture(e.pointerId); } catch (err) {}
  });

  window.addEventListener('pointermove', function (e) {
    if (!dragging) return;
    var dx = e.clientX - dragging.x;
    var dy = e.clientY - dragging.y;
    dragging.x = e.clientX;
    dragging.y = e.clientY;
    dragged += Math.abs(dx) + Math.abs(dy);
    ui.yaw += dx * 0.011;
    ui.pitch = Math.max(0.05, Math.min(1.3, ui.pitch + dy * 0.006));
    drawCube();
  });

  window.addEventListener('pointerup', function () {
    if (!dragging) return;
    dragging = null;
    setTimeout(function () { dragged = 0; }, 0);
  });

  overlay.addEventListener('click', function (e) {
    if (e.target === overlay) closeDrawer();
  });

  document.addEventListener('change', function (e) {
    var input = e.target.closest ? e.target.closest('.alg-input') : null;
    if (!input) return;
    commitAlg(input.getAttribute('data-id'), input.value.trim());
  });

  document.addEventListener('keydown', function (e) {
    var tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea') {
      if (e.key === 'Escape') e.target.blur();
      return;
    }
    if (e.key === 'Escape') {
      if (ui.open) closeDrawer();
      else if (ui.phase === 'run' || ui.phase === 'check') stop();
      return;
    }
    if (ui.open) return;
    if (tag === 'button' && (e.key === 'Enter' || e.key === ' ')) return;

    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (ui.phase === 'idle' || ui.phase === 'result') start();
      else if (ui.phase === 'run') advance();
      return;
    }
    if (e.key === 'ArrowLeft') { e.preventDefault(); spin(-1); return; }
    if (e.key === 'ArrowRight') { e.preventDefault(); spin(1); return; }
    var k = e.key.toLowerCase();
    if (k === 'h') { toggleReveal(); return; }
    if (k === 'a') { openDrawer('algs'); return; }
    if (k === 's') { openDrawer('settings'); return; }
    if (ui.phase === 'check') {
      if (k === 'y') verdict(true);
      if (k === 'n') verdict(false);
    }
  });

  function toggleCase(id) {
    var i = settings.cases.indexOf(id);
    if (i >= 0) settings.cases.splice(i, 1);
    else settings.cases.push(id);
    if (!settings.cases.length) settings.cases = [id];
    persist();
    renderDrawer();
  }

  function setCases(on) {
    settings.cases = on ? PLL.ids.slice() : [PLL.ids[0]];
    persist();
    renderDrawer();
  }

  /* ----------------------------------------------------------------- boot */

  if (PLL.errors.length) {
    console.warn('PLL table errors', PLL.errors);
    toast('Some PLL cases failed to build — check the console.');
  }

  render();

  // Deep links: #algs and #settings open a drawer, #demo jumps straight into a
  // run with the current settings (handy when checking the layout).
  var hash = (location.hash || '').replace('#', '');
  if (hash === 'algs') openDrawer('algs');
  else if (hash === 'settings') openDrawer('settings');
  else if (hash === 'demo') start();

  // expose for debugging in the console
  window.PLLTrainer = {
    app: ui, settings: settings, stats: stats, PLL: PLL, Cube: CK,
    start: start, advance: advance, verdict: verdict, pool: pool, spin: spin
  };
})();
