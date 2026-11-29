# SPOG Order

Order & Monitoring SPOG untuk Maritim Barito Perkasa (Operation – Terminal Section).
Terdiri dari web app (input order, upload SPOG, invoice, rekap) dan bot Telegram
`@SPOG_Terminal_bot`, keduanya memakai Google Sheet yang sama sebagai database.

## Alamat

| Apa | Alamat |
| --- | --- |
| Web (utama, bisa di-install sebagai aplikasi) | https://operationtaboneo-stack.github.io/SPOG-order-management/ |
| Web cadangan (tampilan lama di Apps Script) | https://script.google.com/macros/s/AKfycbwTXjZxgc8ngntUvF2tVkIQNz0ZuIGUKBx2sv3iP8Y4zQVURO-v4aNWY0cg5YR3EQ78/exec |
| Cek kesehatan API | `.../exec?health=1` |
| Repo | https://github.com/operationtaboneo-stack/SPOG-order-management |

## Arsitektur

```
 Browser / HP (PWA)                      Google Apps Script (deployment AKfycbwTXj...)
 ┌──────────────────────────┐   POST    ┌──────────────────────────────────────────┐
 │ GitHub Pages             │  {fn,     │ doPost (Api.gs)                          │
 │ _site/index.html         │   args,   │  ├─ body punya "fn"  -> API web          │
 │  (Index+Styles+Scripts)  │   token}  │  │     whitelist -> api* (WebApp.gs)     │
 │  fetch text/plain ───────┼──────────►│  │     cek token & role (Auth.gs)        │
 │  ◄────────── JSON ───────┼───────────│  └─ selain itu      -> bot Telegram      │
 │ manifest + sw.js + ikon  │           │        handleTelegramUpdate (Code.gs)    │
 └──────────────────────────┘           │ doGet                                    │
                                        │  ├─ ?health=1 -> JSON                    │
 Telegram ── webhook POST ─────────────►│  └─ tanpa parameter -> tampilan lama     │
                                        │ Service.gs: aturan bisnis (web + bot)    │
                                        └──────────────┬───────────────────────────┘
                                                       ▼
                                   Google Sheet · Google Drive (PDF, invoice) · Telegram
```

- **Frontend**: sumber tetap `src/Index.html`, `src/Styles.html`, `src/Scripts.html`.
  `tools/build-pages.js` menggabungkannya menjadi `_site/index.html` untuk GitHub Pages.
  File yang sama juga dipakai `doGet`, jadi link `/exec` lama tetap jalan sebagai cadangan.
- **Pemanggilan server** (`Scripts.html`): satu adapter memilih jalur otomatis:
  `google.script.run` jika dibuka dari `/exec`, `fetch` ke `SPOG_CONFIG.apiUrl` jika dari
  GitHub Pages. Request memakai `Content-Type: text/plain` (tanpa preflight CORS).
- **API**: hanya 18 fungsi di `API_WHITELIST` (`src/Api.gs`) yang bisa dipanggil.
  Respons selalu `{ok:true, data}` atau `{ok:false, code, message}`.
- **Login**: username + password (sheet `Users`), token sesi acak di `CacheService`
  (6 jam, diperpanjang selama dipakai). Token dan role diperiksa di server pada setiap
  fungsi; role tidak pernah diambil dari klien. Token di browser disimpan di
  `sessionStorage`.
- **Zona waktu**: `Asia/Singapore` (`appsscript.json`); tanggal dikirim ke klien sebagai
  `yyyy-MM-ddTHH:mm` waktu lokal script.

## Struktur folder

```
src/                     Kode Apps Script (di-push oleh clasp, rootDir "src")
  Api.gs                 doPost: dispatcher API JSON + penerus webhook Telegram
  WebApp.gs              doGet, fungsi api* untuk web
  Auth.gs                login, sesi, user & role
  Service.gs             aturan bisnis (dipakai web dan bot)
  Code.gs                konfigurasi, handler bot Telegram, invoice
  Index.html Styles.html Scripts.html   tampilan
  appsscript.json
assets/                  Disalin apa adanya ke _site/
  icons/                 favicon, ikon PWA (dibuat oleh tools/make-icons.js)
  sw.js                  service worker
tools/
  build-pages.js         rakit _site/ dari src/ + assets/ + pages.config.json
  make-icons.js          render ulang ikon PNG/ICO dari SVG (butuh Chrome/Edge)
pages.config.json        URL API (/exec) + nama & warna aplikasi
.github/workflows/pages.yml   build + deploy GitHub Pages
*.bat                    skrip bantu Windows (lihat di bawah)
video/                   alat video promo (lokal saja, tidak di-commit)
```

## Deploy

Backend dan frontend di-deploy terpisah.

### Backend (Apps Script)

| File | Fungsi |
| --- | --- |
| `push.bat` | `clasp push`: upload `src/` ke proyek Apps Script (belum mengubah URL `/exec`) |
| `deploy.bat` | push + `clasp deploy -i AKfycbwTXj...`: memperbarui deployment yang dipakai web **dan** webhook Telegram |
| `pull.bat`, `login.bat`, `logout.bat` | clasp pull / login / logout |

Jangan membuat deployment baru (`clasp deploy` tanpa `-i`): URL akan berubah, dan webhook
Telegram serta `pages.config.json` ikut harus diganti.

**Script Properties** (Apps Script → Project Settings → Script properties):

| Nama | Isi |
| --- | --- |
| `BOT_TOKEN` | token bot Telegram dari BotFather (wajib; tanpa ini bot dan notifikasi grup berhenti) |

### Frontend (GitHub Pages)

| File | Fungsi |
| --- | --- |
| `simpan.bat` | `git add` + `commit` + `push` ke `main`. Push ke `main` otomatis menerbitkan web dalam 1–2 menit |
| `deploy-ulang.bat` | memicu ulang publikasi Pages tanpa perubahan kode |

Workflow `.github/workflows/pages.yml` punya dua job: `build` (menjalankan
`node tools/build-pages.js` lalu upload artifact) dan `deploy` (`actions/deploy-pages`).

Mengubah tampilan (`src/*.html`) berarti **dua** deploy: `simpan.bat` untuk GitHub Pages,
dan `deploy.bat` jika tampilan cadangan `/exec` juga ingin ikut terbaru. Mengubah logika
(`src/*.gs`) cukup `deploy.bat`.

### Build lokal

```
node tools/build-pages.js                     # pakai pages.config.json
node tools/build-pages.js --api <url-uji>     # arahkan ke API lain untuk uji
```

Hasil ada di `_site/` (tidak di-commit).

## Keamanan

- Repo publik: jangan menulis token, password, atau kunci API di kode. `BOT_TOKEN` ada di
  Script Properties.
- ID Spreadsheet / folder Drive / template yang ada di `Code.gs` bukan rahasia; aksesnya
  tetap dibatasi izin Google Drive akun pemilik deployment.
- Deployment berjalan sebagai pemilik (`USER_DEPLOYING`) dengan akses `ANYONE_ANONYMOUS`.
  Semua pembatasan akses dilakukan oleh token sesi + role di setiap fungsi API.
- Login dikunci 15 menit setelah 5 kali gagal. Sesi dicabut otomatis saat password direset,
  role diubah, atau user dinonaktifkan.
