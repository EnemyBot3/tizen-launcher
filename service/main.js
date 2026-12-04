// Home service routes, loaded by service/boot.js from the newest commit. ES5, Node built-ins only.
//   GET /apps          -> {apps: [{id, name, icon}], error}
//   GET /launch?id=ID  -> {ok, error}
//   GET /icon?path=P   -> an app icon file from the TV
var fs = require('fs');

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function apps(res) {
  if (typeof tizen === 'undefined') return json(res, 500, { apps: [], error: 'no tizen object in the service' });
  try {
    tizen.application.getAppsInfo(function (list) {
      json(res, 200, { apps: list.filter(function (a) { return a.show && a.name; }).map(function (a) {
        return { id: a.id, name: a.name, icon: a.iconPath || '' };
      }), commit: String(COMMIT).slice(0, 7) });
    }, function (e) { json(res, 500, { apps: [], error: e.name + ': ' + e.message }); });
  } catch (e) {
    json(res, 500, { apps: [], error: String(e.message || e) });
  }
}

function launch(res, id) {
  try {
    tizen.application.launch(id, function () { json(res, 200, { ok: true }); },
      function (e) { json(res, 200, { ok: false, error: e.name + ': ' + e.message }); });
  } catch (e) {
    json(res, 200, { ok: false, error: String(e.message || e) });
  }
}

function icon(res, path) {
  path = String(path || '').replace(/^file:\/\//, '');
  if (!/\.(png|jpe?g|webp|gif)$/i.test(path)) { res.writeHead(404); return res.end(); }
  fs.readFile(path, function (err, data) {
    if (err) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': /\.png$/i.test(path) ? 'image/png' : 'image/jpeg',
      'Access-Control-Allow-Origin': '*', 'Cache-Control': 'max-age=86400' });
    res.end(data);
  });
}

module.exports = {
  handle: function (req, res, q) {
    if (q.pathname === '/apps') return apps(res);
    if (q.pathname === '/launch') return launch(res, String(q.query.id || ''));
    if (q.pathname === '/icon') return icon(res, q.query.path);
    json(res, 404, { error: 'no route ' + q.pathname });
  }
};
