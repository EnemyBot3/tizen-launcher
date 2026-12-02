/*
 * Home: a clean TV home screen for Samsung Tizen TVs, running as a TizenBrew app module.
 * - Clock, greeting, date; drifting colour background.
 * - Favourites row (TizenTube and the big streaming apps) and an All apps row, from the TV's installed apps.
 * - Tiles open native apps with tizen.application.launch; TizenTube (a TizenBrew module) is started the way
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
  var ws = null, modules = [];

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
      if (app.viaRemote && remote && remote.readyState === 1) {
        remote.send(JSON.stringify({ method: 'ms.channel.emit', params: { event: 'ed.apps.launch', to: 'host',
          data: { appId: app.id, action_type: 'DEEP_LINK' } } }));
        return;
      }
      try {
        tizen.application.launch(app.id, null, function (e) { toast('Cannot open ' + app.name + ': ' + e.message); });
      } catch (e) {
        toast('Cannot open ' + app.name);
      }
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

  /** Installed apps from Tizen's app API; when that is not allowed or comes back empty, from the TV's own
   * remote-control service on this TV (127.0.0.1:8001, what SmartThings uses), which also launches them. */
  function loadApps() {
    var done = false;
    function fallback(why) {
      if (done) return;
      done = true;
      errors.push('Tizen app list: ' + why);
      status(errors.join(' | '));
      remoteApps();
    }
    try {
      tizen.application.getAppsInfo(function (list) {
        var apps = list.filter(function (a) { return a.show && usable(a); });
        if (!apps.length) return fallback('empty (' + list.length + ' total)');
        done = true;
        status('');
        build(apps);
      }, function (e) { fallback(e.name + ' ' + e.message); });
    } catch (e) {
      fallback(String(e && e.message || e));
    }
  }

  var remote = null;
  var errors = [];
  /** The TV's remote-control service: plain 8001 on older TVs, TLS 8002 (self-signed) on newer ones. */
  function remoteApps(urls) {
    urls = urls || ['ws://127.0.0.1:8001', 'wss://127.0.0.1:8002'];
    if (!urls.length) {
      status(errors.join(' | '));
      return build([]);
    }
    var url = urls[0] + '/api/v2/channels/samsung.remote.control?name=' + btoa('Home');
    var opened = false;
    try {
      remote = new WebSocket(url);
    } catch (e) {
      errors.push(urls[0] + ': ' + e.message);
      return remoteApps(urls.slice(1));
    }
    remote.onopen = function () { opened = true; };
    remote.onmessage = function (event) {
      var msg = JSON.parse(event.data);
      if (msg.event === 'ms.channel.connect') {
        remote.send(JSON.stringify({ method: 'ms.channel.emit', params: { event: 'ed.installedApp.get', to: 'host' } }));
      } else if (msg.event === 'ed.installedApp.get') {
        var list = (msg.data && msg.data.data) || [];
        status('');
        build(list.map(function (a) {
          return { id: a.appId, name: a.name, iconPath: a.icon || '', viaRemote: true };
        }).filter(usable));
      } else if (msg.event === 'ms.channel.unauthorized' || msg.event === 'ms.channel.timeOut') {
        status('The TV has not approved Home yet. Settings > General > External Device Manager > Device Connection'
          + ' Manager > Device List: set "Home" to Allow. Trying again every 10 s.');
        try { remote.close(); } catch (e) { /* already closed */ }
        setTimeout(function () { remoteApps(urls); }, 10000);
      }
    };
    remote.onerror = function () {
      if (opened) return;
      errors.push(urls[0] + ': cannot connect');
      remoteApps(urls.slice(1));
    };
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
  function myModuleName() {
    var m = location.pathname.match(/\/module\/([^/]+)\//);
    return m ? decodeURIComponent(m[1]) : null;
  }

  function connect() {
    try { ws = new WebSocket('ws://127.0.0.1:8081'); } catch (e) { return; }
    ws.onopen = function () { ws.send(JSON.stringify({ type: 4 })); };   // GetModules
    ws.onmessage = function (event) {
      var msg = JSON.parse(event.data);
      if (msg.type === 4) {
        if (!msg.payload) return setTimeout(function () { ws.send(JSON.stringify({ type: 4 })); }, 500);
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
    v.textContent = 'Home ' + (m ? m[1] : 'dev');
    document.body.appendChild(v);
  })();

  tick();
  setInterval(tick, 10000);
  loadApps();
  connect();
})();
