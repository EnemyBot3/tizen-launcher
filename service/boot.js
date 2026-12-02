// Starter for the Home service, pinned under the `boot` tag (TizenBrew loads it from there and the CDN caches
// it): fetches the newest commit of main and runs that commit's service/main.js. ES5 only (old Node on TVs).
var fetch = require('node-fetch');
var REPO = 'EnemyBot3/tizen-launcher';

function run(ref) {
  fetch('https://cdn.jsdelivr.net/gh/' + REPO + '@' + ref + '/service/main.js')
    .then(function (res) { return res.text(); })
    .then(function (code) {
      new Function('require', 'tizen', 'module', 'COMMIT', code)(require, tizen, module, ref);
    })
    .catch(function (e) { console.log('Home service failed to load: ' + e); });
}

fetch('https://api.github.com/repos/' + REPO + '/commits/main',
  { headers: { 'Accept': 'application/vnd.github.sha', 'User-Agent': 'tizen-launcher' }, timeout: 5000 })
  .then(function (res) { return res.text(); })
  .then(function (sha) { run(/^[0-9a-f]{40}$/.test(sha.trim()) ? sha.trim() : 'main'); })
  .catch(function () { run('main'); });
