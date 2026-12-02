/*
 * Home: a clean TV home screen for Samsung Tizen TVs, running as a TizenBrew app module.
 * - Clock, greeting, date; drifting colour background.
 * - Favourites row (TizenTube and the big streaming apps) and an All apps row, from the TV's installed apps.
 * - Tiles open apps through the Home service (service/main.js, on the TV); TizenTube (a TizenBrew module) is started the way
 *   TizenBrew's own menu does it, over its WebSocket service on 127.0.0.1:8081.
 * - On first run it sets itself as TizenBrew's auto-launch module, so opening TizenBrew opens Home.
 */
(function () {
  'use strict';

  // Favourites, in order: a tile per name that matches an installed app (case-insensitive).
  var FAVOURITES = ['TizenTube', 'Netflix', 'Prime Video', 'Disney+', 'BBC iPlayer', 'ITVX', 'Channel 4',
    'Crunchyroll', 'DAZN', 'Spotify', 'Plex', 'Apple TV'];
  // System pieces nobody launches from a home screen.
  var HIDDEN = /^(org\.tizen\.|com\.samsung\.tv\.(store|accessibility|cobalt-launcher))|TizenBrew|Home$/i;
  var KEY = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, BACK: 10009, RED: 403 };

  var rows = [];           // [{el, tiles: [{el, open}]}]
  var pos = { row: 0, col: 0 };
  var ws = null, modules = [], errors = [], selfModule = null;

  // ---------- clock ----------
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function tick() {
    var d = new Date(), h = d.getHours();
    document.getElementById('clock').textContent = pad(h) + ':' + pad(d.getMinutes());
    document.getElementById('greeting').textContent =
      h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : h < 22 ? 'Good evening' : 'Good night';
    document.getElementById('date').textContent = d.toLocaleDateString('en-GB',
      { weekday: 'long', day: 'numeric', month: 'long' });
  }

  function toast(text) {
    var t = document.getElementById('toast');
    t.textContent = text;
    t.className = 'show';
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.className = ''; }, 2500);
  }

  // ---------- tiles ----------
  function tile(name, icon, open) {
    var el = document.createElement('div');
    el.className = 'tile';
    var label = document.createElement('div');
    label.className = 'label';
    label.textContent = name;
    if (icon) {
      var img = document.createElement('img');
      img.src = icon;
      img.onerror = function () { img.replaceWith(letter(name)); el.classList.remove('has-icon'); };
      el.appendChild(img);
      el.classList.add('has-icon');
    } else {
      el.appendChild(letter(name));
    }
    el.appendChild(label);
    return { el: el, open: open };
  }

  function letter(name) {
    var l = document.createElement('div');
    l.className = 'letter';
    l.textContent = name.charAt(0).toUpperCase();
    return l;
  }

  function launchApp(app) {
    return function () {
      var xhr = new XMLHttpRequest();
      xhr.open('GET', SERVICE + '/launch?id=' + encodeURIComponent(app.id));
      xhr.onload = function () {
        var r = {};
        try { r = JSON.parse(xhr.responseText); } catch (e) { /* treat as failure below */ }
        if (!r.ok) toast('Cannot open ' + app.name + (r.error ? ': ' + r.error : ''));
      };
      xhr.onerror = function () { toast('Home service not running'); };
      xhr.send();
    };
  }

  function launchModule(mdl) {
    return function () {
      if (!ws || ws.readyState !== 1) return toast('TizenBrew is not ready yet');
      try { (mdl.keys || []).forEach(function (k) { tizen.tvinputdevice.registerKey(k); }); } catch (e) { /* no keys */ }
      ws.send(JSON.stringify({ type: 5, payload: mdl }));   // LaunchModule
      if (!mdl.evaluateScriptOnDocumentStart) location.href = mdl.appPath;
    };
  }

  var lastApps = [];
  function build(apps) {
    lastApps = apps;
    var fav = document.getElementById('favourites'), all = document.getElementById('apps');
    fav.innerHTML = '';
    all.innerHTML = '';
    var favTiles = [], allTiles = [], used = {};

    FAVOURITES.forEach(function (want) {
      var w = want.toLowerCase();
      var mdl = modules.filter(function (m) { return (m.appName || '').toLowerCase() === w; })[0];
      if (mdl) return favTiles.push(tile(mdl.appName, null, launchModule(mdl)));
      var app = apps.filter(function (a) { return !used[a.id] && a.name.toLowerCase().indexOf(w) === 0; })[0];
      if (app) { used[app.id] = true; favTiles.push(tile(app.name, app.iconPath, launchApp(app))); }
    });
    apps.filter(function (a) { return !used[a.id]; })
      .sort(function (a, b) { return a.name.localeCompare(b.name); })
      .forEach(function (a) { allTiles.push(tile(a.name, a.iconPath, launchApp(a))); });

    favTiles.forEach(function (t) { fav.appendChild(t.el); });
    allTiles.forEach(function (t) { all.appendChild(t.el); });
    rows = [{ el: fav, tiles: favTiles }, { el: all, tiles: allTiles }].filter(function (r) { return r.tiles.length; });
    pos.row = Math.min(pos.row, rows.length - 1);
    focus();
  }

  function usable(a) { return a.name && !HIDDEN.test(a.id) && !HIDDEN.test(a.name); }

  // The Home service (service/main.js, run by TizenBrew on the TV) lists and opens apps: this page has no
  // Tizen API of its own.
  var SERVICE = 'http://127.0.0.1:8093';

  function iconUrl(icon) {
    if (!icon) return '';
    if (/^https?:/.test(icon)) return icon;
    return SERVICE + '/icon?path=' + encodeURIComponent(icon);
  }

  function loadApps(attempt) {
    attempt = attempt || 0;
    var xhr = new XMLHttpRequest();
    xhr.open('GET', SERVICE + '/apps');
    xhr.timeout = 25000;
    xhr.onload = function () {
      var r;
      try { r = JSON.parse(xhr.responseText); } catch (e) { return status('Home service sent nonsense'); }
      var apps = (r.apps || []).map(function (a) { return { id: a.id, name: a.name, iconPath: iconUrl(a.icon) }; })
        .filter(usable);
      status(apps.length ? '' : 'No apps found: ' + (r.errors || []).join(' | '));
      serviceVersion = r.commit || '';
      showVersion();
      build(apps);
    };
    xhr.onerror = xhr.ontimeout = function () {
      if (attempt < 20) {
        status('Starting the Home service...');
        setTimeout(function () { loadApps(attempt + 1); }, 2000);
      } else {
        status('The Home service is not running.');
        serviceReport();
      }
    };
    xhr.send();
  }

  var serviceVersion = '', pageVersion = '';
  function showVersion() {
    var v = document.getElementById('version');
    if (v) v.textContent = 'Home ' + pageVersion + (serviceVersion ? ' / service ' + serviceVersion : '');
  }

  function status(text) {
    var s = document.getElementById('status');
    if (s) s.textContent = text;
  }

  // ---------- focus ----------
  function focus() {
    rows.forEach(function (r) { r.tiles.forEach(function (t) { t.el.classList.remove('focus'); }); });
    var row = rows[pos.row];
    if (!row) return;
    pos.col = Math.max(0, Math.min(pos.col, row.tiles.length - 1));
    var el = row.tiles[pos.col].el;
    el.classList.add('focus');
    var left = el.offsetLeft - 112;
    row.el.scrollLeft = Math.max(0, left - (row.el.clientWidth - el.offsetWidth - 224) / 2);
  }

  document.addEventListener('keydown', function (e) {
    switch (e.keyCode) {
      case KEY.LEFT: pos.col--; break;
      case KEY.RIGHT: pos.col++; break;
      case KEY.UP: if (pos.row > 0) { pos.row--; pos.col = 0; } break;
      case KEY.DOWN: if (pos.row < rows.length - 1) { pos.row++; pos.col = 0; } break;
      case KEY.ENTER: { var r = rows[pos.row]; if (r) r.tiles[pos.col].open(); return; }
      case KEY.BACK: e.preventDefault(); return;   // Home stays put; Samsung's Home key still works
      case KEY.RED: location.reload(); return;
      default: return;
    }
    e.preventDefault();
    focus();
  });

  // ---------- TizenBrew service ----------
  function serviceReport() {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 7 }));
  }

  function myModuleName() {
    var m = location.pathname.match(/\/module\/([^/]+)\//);
    return m ? decodeURIComponent(m[1]) : null;
  }

  function connect() {
    try { ws = new WebSocket('ws://127.0.0.1:8081'); } catch (e) { return; }
    ws.onopen = function () { ws.send(JSON.stringify({ type: 4 })); };   // GetModules
    ws.onmessage = function (event) {
      var msg = JSON.parse(event.data);
      if (msg.type === 7) {   // GetServiceStatuses
        var mine = (msg.payload || []).filter(function (x) { return x.name === myModuleName(); })[0];
        status('Service report: ' + (mine ? (mine.hasCrashed ? 'crashed: ' + JSON.stringify(mine.error) : 'running')
          : 'not started (' + (msg.payload || []).length + ' services; module serviceFile '
            + (selfModule && selfModule.serviceFile ? selfModule.serviceFile : 'missing') + ')'));
        return;
      }
      if (msg.type === 4) {
        if (!msg.payload) return setTimeout(function () { ws.send(JSON.stringify({ type: 4 })); }, 500);
        selfModule = msg.payload.filter(function (m) { return m.fullName === myModuleName(); })[0] || null;
        modules = msg.payload.filter(function (m) { return m.fullName !== myModuleName(); });
        build(lastApps);
        var me = myModuleName();
        if (me && localStorage.getItem('autolaunchSet') !== me) {
          ws.send(JSON.stringify({ type: 10, payload: { action: 'autolaunch', module: me } }));   // ModuleAction
          localStorage.setItem('autolaunchSet', me);
          toast('Home will open whenever TizenBrew starts');
        }
      }
    };
    ws.onclose = function () { setTimeout(connect, 3000); };
  }

  // Running version: the commit the starter page loaded (…@<sha>/app/launcher.js), shown bottom-right.
  (function () {
    var src = (document.currentScript && document.currentScript.src) || '';
    var m = src.match(/@([0-9a-f]{7})[0-9a-f]*\//) || src.match(/@([^/]+)\//);
    var v = document.createElement('div');
    v.id = 'version';
    document.body.appendChild(v);
    pageVersion = m ? m[1] : 'dev';
    showVersion();
  })();

  tick();
  setInterval(tick, 10000);
  loadApps();
  connect();
})();
