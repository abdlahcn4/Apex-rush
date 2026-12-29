/**
 * Builds a single-file, offline, double-click-to-play version of Apex Rush.
 *
 *   npm run standalone      ->  ../apex-rush-standalone.html
 *
 * Everything is inlined: CSS, the game modules, Three.js (bundled with esbuild)
 * and trackdata.json. The API calls are shimmed so the game runs from file://
 * without a server; LAN multiplayer obviously needs the real Node host, and the
 * UI says so instead of failing.
 */
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const out = path.resolve(root, '..', 'apex-rush-standalone.html');

const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// 1. bundle the game + three into one ES module
const result = await build({
  entryPoints: [path.join(root, 'public/js/game.js')],
  bundle: true,
  format: 'esm',
  target: ['es2022'],
  minify: true,
  legalComments: 'none',
  write: false,
  logLevel: 'warning',
});
const js = result.outputFiles[0].text.replaceAll('</script', '<\\/script');

const css = read('public/style.css');
const track = read('public/js/trackdata.json');
let html = read('public/index.html');

// 2. offline shims: data instead of fetch, honest messages instead of 404s
const shim = `<script>
(function () {
  var TRACK = ${track};
  function json(data, status) {
    return Promise.resolve(new Response(JSON.stringify(data), {
      status: status || 200,
      headers: { 'content-type': 'application/json' }
    }));
  }
  var realFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    if (url.indexOf('trackdata.json') >= 0) return json(TRACK);
    if (url.indexOf('/api/lan-info') >= 0)
      return json({ addresses: [], port: 0, urls: ['standalone build'], realtime: null, maxPlayersCap: 8 });
    if (url.indexOf('/api/scores') >= 0) return json({ rows: [], offline: true, ok: false });
    if (url.indexOf('/api/qr') >= 0)
      return Promise.resolve(new Response(
        '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" rx="12" fill="#0b0f1a"/>' +
        '<text x="100" y="96" fill="#9fb0cc" font-family="Segoe UI,Arial" font-size="12" text-anchor="middle">LAN multiplayer needs</text>' +
        '<text x="100" y="114" fill="#9fb0cc" font-family="Segoe UI,Arial" font-size="12" text-anchor="middle">the Node server (see README)</text></svg>',
        { status: 200, headers: { 'content-type': 'image/svg+xml' } }));
    return realFetch ? realFetch(input, init) : Promise.reject(new Error('offline'));
  };

  // the QR <img> tags point at /api/qr; show the placeholder instead of a broken image
  addEventListener('load', function () {
    ['lan-qr', 'lobby-qr'].forEach(function (id) {
      var img = document.getElementById(id);
      if (img) img.addEventListener('error', function () {
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#0b0f1a"/>' +
          '<text x="100" y="100" fill="#9fb0cc" font-family="Segoe UI,Arial" font-size="11" text-anchor="middle">LAN only</text></svg>');
      });
    });
    // small note so nobody wonders where multiplayer went
    // file:// has no usable origin: replace "null" in the LAN panes with something honest
    if (location.protocol === 'file:') {
      ['lan-urls', 'lobby-urls'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.innerHTML = '<span>LAN multiplayer needs the Node server — solo modes work fine here</span>';
      });
    }
    var note = document.createElement('div');
    note.textContent = 'Standalone build — solo modes work offline, LAN multiplayer needs the Node server';
    note.style.cssText = 'position:fixed;left:50%;bottom:6px;transform:translateX(-50%);z-index:40;pointer-events:none;' +
      'font:12px/1.3 "Segoe UI",Arial,sans-serif;color:#9fb0cc;background:rgba(11,15,26,.85);' +
      'border:1px solid rgba(255,255,255,.13);padding:5px 11px;border-radius:20px;white-space:nowrap';
    document.body.appendChild(note);
    (function tick() {
      var hud = document.getElementById('hud');
      note.style.display = hud && !hud.hidden ? 'none' : 'block';
      requestAnimationFrame(tick);
    })();
  });
})();
</script>`;

// NB: replacement *functions* are required — the minified bundle contains "$&"/"$'" and
// String.replace would expand those into the matched text (re-injecting the old <script> tag).
html = html
  .replace('<title>Apex Rush — 3D LAN Racing</title>', '<title>Apex Rush — Standalone (offline)</title>')
  // offline copy has no server to inject the stamp, so bake it in here
  .replaceAll('__APEX_BUILD__', `${(process.env.APEX_BUILD || 'standalone').trim()}`)
  .replace('  <link rel="stylesheet" href="/style.css" />', () => `  <style>\n${css}\n  </style>`)
  .replace('  <script type="importmap">{ "imports": { "three": "/vendor/three.module.js" } }</script>\n', '')
  .replace('  <script src="/vendor/socket.io.min.js"></script>\n', () => `  ${shim}\n`)
  .replace(
    '  <script type="module" src="/js/game.js"></script>',
    () => `  <script type="module">\n${js}\n  </script>`,
  );

const external = ['href="/style.css"', 'src="/js/game.js"', 'src="/vendor/', 'type="importmap"'].filter((m) => html.includes(m));
if (external.length) throw new Error(`standalone build left external references behind: ${external.join(', ')}`);

fs.writeFileSync(out, html);
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
console.log(`wrote ${path.relative(process.cwd(), out)}  (${kb(html.length)})`);
