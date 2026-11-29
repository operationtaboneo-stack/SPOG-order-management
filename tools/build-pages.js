#!/usr/bin/env node
// Merakit frontend GitHub Pages dari sumber Apps Script yang sama.
//
//   node tools/build-pages.js                 -> _site/ memakai pages.config.json
//   node tools/build-pages.js --api <url>     -> override URL API (uji lokal)
//
// Langkah:
//  1. src/Index.html: setiap <?!= include('X'); ?> diganti isi src/X.html
//     (sama dengan include() di WebApp.gs).
//  2. window.SPOG_CONFIG (URL API dari pages.config.json) disuntikkan tepat
//     sebelum skrip aplikasi.
//  3. Tag PWA (favicon, manifest, theme-color, apple-touch-icon) ditambahkan
//     ke <head>, dan service worker didaftarkan.
//  4. assets/ disalin ke _site/, manifest.webmanifest dibuat dari config.
// Build gagal jika masih ada scriptlet <? ... ?> yang tersisa.
'use strict';

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const ASSETS = path.join(ROOT, 'assets');
const OUT = path.join(ROOT, '_site');

function fail(msg) {
  console.error('BUILD GAGAL: ' + msg);
  process.exit(1);
}

function read(p) {
  return fs.readFileSync(p, 'utf8');
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

// Aman disisipkan di dalam <script>: cegah "</script>" dan "<!--" di data.
function jsonForScript(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(new RegExp(String.fromCharCode(0x2028), 'g'), '\\u2028')
    .replace(new RegExp(String.fromCharCode(0x2029), 'g'), '\\u2029');
}

function escAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function buildId() {
  try {
    return execSync('git rev-parse --short HEAD', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() + '-' + Date.now().toString(36);
  } catch (e) {
    return 'local-' + Date.now().toString(36);
  }
}

function copyDir(from, to, transform) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, entry.name);
    const b = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(a, b, transform);
    else if (transform && transform(entry.name, a, b)) continue;
    else fs.copyFileSync(a, b);
  }
}

// ---------------------------------------------------------------- config
const configPath = path.join(ROOT, 'pages.config.json');
if (!fs.existsSync(configPath)) fail('pages.config.json tidak ditemukan.');
let config;
try {
  config = JSON.parse(read(configPath));
} catch (e) {
  fail('pages.config.json bukan JSON yang valid: ' + e.message);
}
const apiUrl = arg('--api') || config.apiUrl;
if (!apiUrl || !/^https?:\/\/\S+$/.test(apiUrl)) fail('apiUrl di pages.config.json kosong atau tidak valid.');
if (!arg('--api') && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(apiUrl)) {
  fail('apiUrl harus berbentuk https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec');
}
const siteName = config.siteName || 'SPOG Order';
const themeColor = config.themeColor || '#0b2638';
const backgroundColor = config.backgroundColor || themeColor;
const BUILD_ID = buildId();

// ---------------------------------------------------------------- HTML
let page = read(path.join(SRC, 'Index.html'));
const runtimeConfig = { apiUrl: apiUrl, build: BUILD_ID };

let includes = 0;
page = page.replace(/<\?!=\s*include\('(\w+)'\);?\s*\?>/g, function (_, name) {
  const file = path.join(SRC, name + '.html');
  if (!fs.existsSync(file)) fail('include tidak ditemukan: src/' + name + '.html');
  includes++;
  const content = read(file);
  if (name === 'Scripts') {
    return '<script>window.SPOG_CONFIG = ' + jsonForScript(runtimeConfig) + ';</script>\n' + content;
  }
  return content;
});
if (includes === 0) fail('tidak ada include() di src/Index.html.');
if (page.indexOf('<?') !== -1) fail('masih ada scriptlet <? ... ?> di hasil build (data dari server harus diambil lewat API).');

const hasManifestIcons = fs.existsSync(path.join(ASSETS, 'icons'));
const headTags = [
  '<meta name="description" content="' + escAttr(config.description || siteName) + '">',
  '<meta name="theme-color" content="' + escAttr(themeColor) + '">',
  '<meta name="application-name" content="' + escAttr(siteName) + '">',
  '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">',
  '<meta name="apple-mobile-web-app-title" content="' + escAttr(config.shortName || siteName) + '">',
  '<link rel="manifest" href="manifest.webmanifest">'
];
if (hasManifestIcons) {
  headTags.push(
    '<link rel="icon" href="icons/favicon.ico" sizes="any">',
    '<link rel="icon" href="icons/icon.svg" type="image/svg+xml">',
    '<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">'
  );
}
const viewportRe = /<meta name="viewport"[^>]*>/;
if (!viewportRe.test(page)) fail('meta viewport tidak ditemukan di src/Index.html.');
page = page.replace(viewportRe, function (m) {
  return m.replace('initial-scale=1', 'initial-scale=1, viewport-fit=cover') + '\n  ' + headTags.join('\n  ');
});

const swRegister =
  '<script>\n' +
  '  if (\'serviceWorker\' in navigator && location.protocol === \'https:\') {\n' +
  '    window.addEventListener(\'load\', function () { navigator.serviceWorker.register(\'sw.js\').catch(function () {}); });\n' +
  '  }\n' +
  '</script>\n';
if (page.indexOf('</body>') === -1) fail('</body> tidak ditemukan.');
page = page.replace('</body>', swRegister + '</body>');

// ---------------------------------------------------------------- output
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'index.html'), page);
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');

if (fs.existsSync(ASSETS)) {
  copyDir(ASSETS, OUT, function (name, from, to) {
    if (name !== 'sw.js') return false;
    fs.writeFileSync(to, read(from).replace(/__BUILD_ID__/g, BUILD_ID));
    return true;
  });
}

const manifest = {
  name: siteName,
  short_name: config.shortName || siteName,
  description: config.description || siteName,
  id: './',
  start_url: './',
  scope: './',
  display: 'standalone',
  orientation: 'any',
  lang: 'id',
  theme_color: themeColor,
  background_color: backgroundColor,
  icons: hasManifestIcons ? [
    { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
  ] : []
};
fs.writeFileSync(path.join(OUT, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2));

const kb = Math.round(Buffer.byteLength(page) / 1024);
console.log('OK  _site/index.html (' + kb + ' KB, ' + includes + ' include, build ' + BUILD_ID + ')');
console.log('    API: ' + apiUrl);
