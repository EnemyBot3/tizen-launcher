// Home service starter, pinned under the `boot` tag (TizenBrew loads it from there; the CDN caches it).
// Runs in TizenBrew's Node sandbox, which has the `tizen` object the page lacks. Rules there: ES5 only
// (old Node), and only Node's built-in modules (TizenBrew's own packages are bundled, not requirable).
//
// It starts the HTTP bridge on 127.0.0.1:8093 at once. The page then calls /boot?ref=<commit> and this
// downloads service/main.js from that exact commit (immutable on the CDN) and uses its routes.
var http = require('http');
var https = require('https');
var url = require('url');
var vm = require('vm');

var PORT = 8093;
var CDN = 'https://cdn.jsdelivr.net/gh/EnemyBot3/tizen-launcher@';
var core = null, coreRef = null, lastError = null;

function reply(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function download(target, cb, hops) {
  https.get(target, function (res) {
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && (hops || 0) < 3) {
      res.resume();
      return download(url.resolve(target, res.headers.location), cb, (hops || 0) + 1);
    }
    if (res.statusCode !== 200) { res.resume(); return cb(new Error('HTTP ' + res.statusCode)); }
    var chunks = [];
    res.on('data', function (c) { chunks.push(c); });
    res.on('end', function () { cb(null, Buffer.concat(chunks).toString('utf8')); });
  }).on('error', cb);
}

function loadCore(ref, cb) {
  if (core && coreRef === ref) return cb(null);
  download(CDN + ref + '/service/main.js', function (err, script) {
    if (err) { lastError = String(err.message || err); return cb(err); }
    try {
      var box = { require: require, console: console, Buffer: Buffer, module: { exports: {} },
        setTimeout: setTimeout, clearTimeout: clearTimeout, COMMIT: ref };
      if (typeof tizen !== 'undefined') box.tizen = tizen;
      vm.runInNewContext(script, box);
      if (!box.module.exports || !box.module.exports.handle) throw new Error('main.js exports no handle()');
      core = box.module.exports;
      coreRef = ref;
      lastError = null;
      cb(null);
    } catch (e) {
      lastError = String(e.message || e);
      cb(e);
    }
  });
}

var server = http.createServer(function (req, res) {
  var q = url.parse(req.url, true);
  if (q.pathname === '/ping') {
    return reply(res, 200, { ok: true, core: coreRef, error: lastError, tizen: typeof tizen !== 'undefined' });
  }
  if (q.pathname === '/boot') {
    var ref = /^[A-Za-z0-9._-]{1,64}$/.test(String(q.query.ref || '')) ? String(q.query.ref) : 'main';
    return loadCore(ref, function (err) {
      reply(res, err && !core ? 502 : 200, { ok: !err, core: coreRef, error: err ? String(err.message || err) : null });
    });
  }
  if (!core) return reply(res, 503, { error: 'not booted: ' + (lastError || 'call /boot first') });
  try {
    core.handle(req, res, q);
  } catch (e) {
    reply(res, 500, { error: String(e.message || e) });
  }
});
server.on('error', function (e) { lastError = 'listen: ' + e.message; });
server.listen(PORT, '127.0.0.1');
