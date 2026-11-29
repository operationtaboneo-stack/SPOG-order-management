#!/usr/bin/env node
// Membuat ikon PNG + favicon.ico dari assets/icons/icon.svg dan maskable.svg
// memakai Chrome/Edge headless (tanpa dependensi npm). Hasilnya di-commit, jadi
// script ini hanya perlu dijalankan lagi jika desain ikon berubah.
//
//   node tools/make-icons.js
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ICONS = path.resolve(__dirname, '..', 'assets', 'icons');
const TARGETS = [
  { svg: 'icon.svg', out: 'icon-192.png', size: 192 },
  { svg: 'icon.svg', out: 'icon-512.png', size: 512 },
  { svg: 'maskable.svg', out: 'maskable-512.png', size: 512 },
  { svg: 'maskable.svg', out: 'apple-touch-icon.png', size: 180 },
  { svg: 'icon.svg', out: 'favicon-16.png', size: 16, temp: true },
  { svg: 'icon.svg', out: 'favicon-32.png', size: 32 },
  { svg: 'icon.svg', out: 'favicon-48.png', size: 48, temp: true }
];

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ];
  const found = candidates.find(p => p && fs.existsSync(p));
  if (!found) throw new Error('Chrome/Edge tidak ditemukan. Set CHROME_PATH.');
  return found;
}

function render(browser, svgPath, size, outPath) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spog-icon-'));
  const html = path.join(tmp, 'icon.html');
  const svg = fs.readFileSync(svgPath, 'utf8');
  fs.writeFileSync(html,
    '<!doctype html><html><head><style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}' +
    'svg{display:block;width:' + size + 'px;height:' + size + 'px}</style></head><body>' + svg + '</body></html>');
  const shot = path.join(tmp, 'shot.png');
  execFileSync(browser, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
    '--default-background-color=00000000', '--window-size=' + size + ',' + size,
    '--user-data-dir=' + path.join(tmp, 'profile'),
    '--screenshot=' + shot, 'file:///' + html.replace(/\\/g, '/')
  ], { stdio: 'ignore', timeout: 60000 });
  fs.copyFileSync(shot, outPath);
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ICO berisi PNG (didukung semua browser modern).
function writeIco(pngs, outPath) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const dir = Buffer.alloc(16 * pngs.length);
  let offset = 6 + dir.length;
  pngs.forEach((p, i) => {
    const b = i * 16;
    dir.writeUInt8(p.size >= 256 ? 0 : p.size, b);
    dir.writeUInt8(p.size >= 256 ? 0 : p.size, b + 1);
    dir.writeUInt8(0, b + 2);
    dir.writeUInt8(0, b + 3);
    dir.writeUInt16LE(1, b + 4);
    dir.writeUInt16LE(32, b + 6);
    dir.writeUInt32LE(p.data.length, b + 8);
    dir.writeUInt32LE(offset, b + 12);
    offset += p.data.length;
  });
  fs.writeFileSync(outPath, Buffer.concat([header, dir].concat(pngs.map(p => p.data))));
}

const browser = findBrowser();
for (const t of TARGETS) {
  render(browser, path.join(ICONS, t.svg), t.size, path.join(ICONS, t.out));
  console.log('OK  ' + t.out + ' (' + t.size + 'px)');
}
writeIco([16, 32, 48].map(s => ({ size: s, data: fs.readFileSync(path.join(ICONS, 'favicon-' + s + '.png')) })), path.join(ICONS, 'favicon.ico'));
console.log('OK  favicon.ico (16, 32, 48)');
TARGETS.filter(t => t.temp).forEach(t => fs.unlinkSync(path.join(ICONS, t.out)));
