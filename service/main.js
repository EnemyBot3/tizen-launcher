// Home service: runs inside TizenBrew's background service on the TV (Node, ES5), where the Tizen app API is
// available. Serves the launcher page on http://127.0.0.1:8093:
//   GET /apps          -> {source, apps: [{id, name, icon}], errors}
//   GET /launch?id=ID  -> opens an app
//   GET /icon?path=P   -> an app icon file
// App list: Tizen's getAppsInfo; if that is refused, the TV's own remote-control service over TLS on 8002
// (what SmartThings and Samsung's phone apps use; Access Notification Off lets it in without a prompt).
var http = require('http');
var tls = require('tls');
var fs = require('fs');
var crypto = require('crypto');
var url = require('url');

var PORT = 8093;
var TOKEN_FILE = '/home/owner/share/tizen-launcher-token.txt';

// ---------- TV remote-control channel (wss://127.0.0.1:8002) ----------
function remoteRequest(send, want, done) {
  var token = '';
  try { token = fs.readFileSync(TOKEN_FILE, 'utf8').trim(); } catch (e) { /* first run */ }
  var path = '/api/v2/channels/samsung.remote.control?name=' + new Buffer('Home').toString('base64') +
    (token ? '&token=' + token : '');
  var finished = false;
  function finish(err, data) {
    if (finished) return;
    finished = true;
    try { socket.destroy(); } catch (e) { /* closed */ }
    done(err, data);
  }
  var socket = tls.connect({ host: '127.0.0.1', port: 8002, rejectUnauthorized: false }, function () {
    socket.write('GET ' + path + ' HTTP/1.1\r\nHost: 127.0.0.1:8002\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
      'Sec-WebSocket-Key: ' + crypto.randomBytes(16).toString('base64') + '\r\nSec-WebSocket-Version: 13\r\n\r\n');
  });
  socket.setTimeout(15000, function () { finish(new Error('remote channel timed out')); });
  socket.on('error', function (e) { finish(e); });
  var buf = new Buffer(0), upgraded = false;
  socket.on('data', function (chunk) {
    buf = Buffer.concat([buf, chunk]);
    if (!upgraded) {
      var end = buf.indexOf('\r\n\r\n');
      if (end < 0) return;
      upgraded = true;
      buf = buf.slice(end + 4);
    }
    while (buf.length >= 2) {
      var len = buf[1] & 127, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = buf.readUInt32BE(6); off = 10; }
      if (buf.length < off + len) return;
      var text = buf.slice(off, off + len).toString('utf8');
      buf = buf.slice(off + len);
      var msg;
      try { msg = JSON.parse(text); } catch (e) { continue; }
      if (msg.event === 'ms.channel.connect') {
        if (msg.data && msg.data.token) { try { fs.writeFileSync(TOKEN_FILE, msg.data.token); } catch (e) { /* ok */ } }
        if (!want) { frame(socket, send); setTimeout(function () { finish(null, null); }, 500); return; }
        frame(socket, send);
      } else if (msg.event === want) {
        return finish(null, msg.data);
      } else if (msg.event === 'ms.channel.unauthorized' || msg.event === 'ms.channel.timeOut') {
        return finish(new Error('TV refused Home (' + msg.event + ')'));
      }
    }
  });
}

function frame(socket, obj) {
  var payload = new Buffer(JSON.stringify(obj), 'utf8'), mask = crypto.randomBytes(4), len = payload.length;
  var head = len < 126 ? new Buffer([0x81, 0x80 | len]) : new Buffer([0x81, 0x80 | 126, len >> 8, len & 255]);
  for (var i = 0; i < len; i++) payload[i] ^= mask[i % 4];
  socket.write(Buffer.concat([head, mask, payload]));
}

// ---------- app list and launching ----------
var cache = null;

function listApps(done) {
  if (cache) return done(cache);
  var errors = [];
  function viaRemote() {
    remoteRequest({ method: 'ms.channel.emit', params: { event: 'ed.installedApp.get', to: 'host' } },
      'ed.installedApp.get', function (err, data) {
        if (err) { errors.push('remote 8002: ' + err.message); return done({ source: 'none', apps: [], errors: errors }); }
        var apps = ((data && data.data) || []).map(function (a) { return { id: a.appId, name: a.name, icon: a.icon || '' }; });
        cache = { source: 'remote', apps: apps, errors: errors };
        done(cache);
      });
  }
  try {
    tizen.application.getAppsInfo(function (list) {
      var apps = list.filter(function (a) { return a.show && a.name; })
        .map(function (a) { return { id: a.id, name: a.name, icon: a.iconPath || '' }; });
      if (!apps.length) { errors.push('tizen: empty'); return viaRemote(); }
      cache = { source: 'tizen', apps: apps, errors: errors };
      done(cache);
    }, function (e) { errors.push('tizen: ' + e.name + ' ' + e.message); viaRemote(); });
  } catch (e) {
    errors.push('tizen: ' + e.message);
    viaRemote();
  }
}

function launch(id, done) {
  function viaRemote(why) {
    remoteRequest({ method: 'ms.channel.emit', params: { event: 'ed.apps.launch', to: 'host',
      data: { appId: id, action_type: 'DEEP_LINK' } } }, null, function (err) {
      done(err ? (why ? why + '; ' : '') + 'remote: ' + err.message : null);
    });
  }
  try {
    tizen.application.launch(id, function () { done(null); }, function (e) { viaRemote('tizen: ' + e.message); });
  } catch (e) {
    viaRemote('tizen: ' + e.message);
  }
}

// ---------- HTTP for the page ----------
var server = http.createServer(function (req, res) {
  var q = url.parse(req.url, true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (q.pathname === '/apps') {
    listApps(function (result) {
      res.setHeader('Content-Type', 'application/json');
      result.commit = typeof COMMIT === 'string' ? COMMIT.slice(0, 7) : '';
      res.end(JSON.stringify(result));
    });
  } else if (q.pathname === '/launch') {
    launch(String(q.query.id || ''), function (err) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: !err, error: err || null }));
    });
  } else if (q.pathname === '/icon') {
    var p = String(q.query.path || '').replace(/^file:\/\//, '');
    if (!/\.(png|jpe?g|webp|gif)$/i.test(p)) { res.statusCode = 404; return res.end(); }
    fs.readFile(p, function (err, data) {
      if (err) { res.statusCode = 404; return res.end(); }
      res.setHeader('Content-Type', /\.png$/i.test(p) ? 'image/png' : 'image/jpeg');
      res.end(data);
    });
  } else if (q.pathname === '/refresh') {
    cache = null;
    res.end('ok');
  } else {
    res.statusCode = 404;
    res.end();
  }
});
server.on('error', function (e) { console.log('Home service: ' + e.message); });
server.listen(PORT, '127.0.0.1');
