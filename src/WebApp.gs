// ============================================================================
// WEB APP: halaman (doGet) + API untuk google.script.run
// ============================================================================
// Semua fungsi api* menerima token sesi sebagai argumen pertama dan
// memeriksa peran di server (bukan hanya menyembunyikan tombol di UI).
// ============================================================================

// Pakai string literal (bukan konstanta dari Auth.gs) karena urutan load
// file Apps Script tidak dijamin.
const ROLES_ALL = ['ADMIN', 'TERMINAL', 'AGENT'];
const ROLES_TERMINAL = ['ADMIN', 'TERMINAL'];
const ROLES_AGENT = ['ADMIN', 'AGENT'];
const ROLES_ADMIN = ['ADMIN'];

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

// /exec?health=1 -> JSON cek kesehatan (dipakai untuk mengecek deployment).
// /exec tanpa parameter -> tampilan lama (HtmlService), tetap jadi cadangan
// jika GitHub Pages bermasalah.
function doGet(e) {
  if (e && e.parameter && e.parameter.health) {
    return jsonResponse({
      ok: true,
      data: {
        status: 'ok',
        time: Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd'T'HH:mm:ss"),
        tz: Session.getScriptTimeZone()
      }
    });
  }
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('SPOG Order')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

// ----------------------------------------------------------------------------
// Utilitas
// ----------------------------------------------------------------------------

// Jalankan fn(session) dengan cek peran; error apa pun dijadikan respons gagal.
function apiCall(token, roles, fn) {
  try {
    var session = requireRole(token, roles);
    return toClient(fn(session));
  } catch (e) {
    Logger.log('API ERROR: ' + e.toString() + '\n' + (e.stack || ''));
    return { ok: false, code: e.code || 'ERROR', message: e.code ? e.message : 'Terjadi error di server: ' + e.message };
  }
}

// google.script.run tidak aman membawa objek Date; ubah ke string lokal
// "yyyy-MM-ddTHH:mm" (zona waktu script).
function toClient(value) {
  if (value instanceof Date) {
    return isNaN(value.getTime()) ? null : Utilities.formatDate(value, Session.getScriptTimeZone(), "yyyy-MM-dd'T'HH:mm");
  }
  if (Array.isArray(value)) return value.map(toClient);
  if (value && typeof value === 'object') {
    var out = {};
    for (var k in value) {
      if (Object.prototype.hasOwnProperty.call(value, k)) out[k] = toClient(value[k]);
    }
    return out;
  }
  return value;
}

// Kirim notifikasi ke grup Telegram. Gagal kirim tidak membatalkan aksi.
function notifyGroup(message, session) {
  try {
    var who = (session.nama || session.username).toString().replace(/[_*`\[\]]/g, '');
    sendMessage(TELEGRAM_GROUP_CHAT_ID, message + '\n\n🌐 _via Web oleh ' + who + '_');
  } catch (e) {
    Logger.log('WARNING: gagal kirim notifikasi grup: ' + e.toString());
  }
}

function decodePdfUpload(file) {
  if (!file || !file.base64) return svcFail('FILE_REQUIRED', 'File PDF wajib dipilih.');
  if (file.mimeType !== 'application/pdf') {
    return svcFail('INVALID_FILE', 'Hanya file PDF yang diperbolehkan. File yang dipilih: ' + (file.mimeType || 'unknown'));
  }
  var bytes = Utilities.base64Decode(file.base64);
  if (bytes.length > MAX_UPLOAD_BYTES) {
    return svcFail('FILE_TOO_LARGE', 'Ukuran file maksimal 10 MB.');
  }
  return svcOk({ blob: Utilities.newBlob(bytes, 'application/pdf', file.name || 'SPOG.pdf'), size: bytes.length, name: file.name || 'SPOG.pdf' });
}

// ----------------------------------------------------------------------------
// Sesi
// ----------------------------------------------------------------------------

function apiLogin(username, password) {
  return webLogin(username, password);
}

function apiLogout(token) {
  return webLogout(token);
}

function apiWhoAmI(token) {
  return webWhoAmI(token);
}

function apiChangePassword(token, oldPassword, newPassword) {
  return apiCall(token, ROLES_ALL, function(s) {
    return changeOwnPasswordData(s.username, oldPassword, newPassword);
  });
}

// ----------------------------------------------------------------------------
// Input data
// ----------------------------------------------------------------------------

function apiCreateOrder(token, payload) {
  return apiCall(token, ROLES_TERMINAL, function(s) {
    var res = svcCreateOrder(payload || {});
    if (res.ok) notifyGroup(msgOrderSaved(res.data), s);
    return res;
  });
}

// payload: { orderId, fleet, from, to, towingTug, planMovement 'DD/MM/YYYY HH:MM' }
function apiEditOrder(token, payload) {
  return apiCall(token, ROLES_TERMINAL, function(s) {
    var res = svcEditOrder(payload || {}, s.username);
    if (res.ok) {
      var d = res.data;
      var labels = { fleet: '🚢 Fleet', from: '📍 From', to: '📍 To', towingTug: '🚤 Towing Tug', planMovement: '📅 Plan Movement' };
      var show = function(f, v) { return f === 'planMovement' ? formatDateTimeForDisplay(v) : escapeMarkdown(String(v)); };
      var lines = d.changed.map(function(f) {
        return labels[f] + ': ' + show(f, d.before[f]) + ' → ' + show(f, d.after[f]);
      });
      notifyGroup('✏️ *ORDER DIKOREKSI*\n━━━━━━━━━━━━━━━━━━━━━\n\n📋 *Order ID:* `' + d.orderId + '`\n\n' + lines.join('\n'), s);
    }
    return res;
  });
}

function apiAcceptOrder(token, payload) {
  return apiCall(token, ROLES_AGENT, function(s) {
    var res = svcAcceptOrder({ orderId: (payload || {}).orderId, acceptOrderStatus: 'YES' });
    if (res.ok) notifyGroup(msgAcceptOrderSaved(res.data), s);
    return res;
  });
}

// payload: { orderId, issuedDate 'DD/MM/YYYY HH:MM', remark, file: {name, mimeType, base64} }
function apiCompleteOrder(token, payload) {
  return apiCall(token, ROLES_AGENT, function(s) {
    payload = payload || {};
    var up = decodePdfUpload(payload.file);
    if (!up.ok) return up;

    var res = svcCompleteOrder({
      orderId: payload.orderId,
      orderStatus: 'ISSUED',
      issuedDate: payload.issuedDate,
      remark: payload.remark
    }, up.data.blob);

    if (res.ok) notifyGroup(msgCompleteSaved(res.data, { name: up.data.name, sizeBytes: up.data.size }), s);
    return res;
  });
}

// payload: { orderId, issuedDate|null, remark|null, file|null }
function apiEditComplete(token, payload) {
  return apiCall(token, ROLES_AGENT, function(s) {
    payload = payload || {};
    var blob = null;
    if (payload.file) {
      var up = decodePdfUpload(payload.file);
      if (!up.ok) return up;
      blob = up.data.blob;
    }

    var res = svcEditComplete({
      orderId: payload.orderId,
      issuedDate: payload.issuedDate || null,
      remark: payload.remark || null,
      hasFile: !!blob
    }, blob);

    if (res.ok) notifyGroup(msgEditCompleteSaved(res.data), s);
    return res;
  });
}

function apiCancelOrder(token, payload) {
  return apiCall(token, ROLES_TERMINAL, function(s) {
    payload = payload || {};
    var res = svcCancelOrder({ orderId: payload.orderId, remark: payload.remark });
    if (res.ok) notifyGroup(msgCancelSaved(res.data), s);
    return res;
  });
}

function apiAcceptCancel(token, payload) {
  return apiCall(token, ROLES_AGENT, function(s) {
    var res = svcAcceptCancel({ cancelId: (payload || {}).cancelId, acceptCancelOrderStatus: 'YES' });
    if (res.ok) notifyGroup(msgAccCancelSaved(res.data), s);
    return res;
  });
}

// Hapus lunak / pulihkan order — hanya ADMIN
function apiDeleteOrder(token, payload) {
  return apiCall(token, ROLES_ADMIN, function(s) {
    var res = svcDeleteOrder((payload || {}).orderId, s.username);
    if (res.ok) {
      var d = res.data;
      notifyGroup('🗑️ *ORDER DIHAPUS*\n━━━━━━━━━━━━━━━━━━━━━\n\n📋 *Order ID:* `' + d.orderId + '`\n🚢 *Fleet:* ' + escapeMarkdown(d.fleet) +
        '\n📍 *Rute:* ' + escapeMarkdown(d.from) + ' → ' + escapeMarkdown(d.to), s);
    }
    return res;
  });
}

function apiRestoreOrder(token, payload) {
  return apiCall(token, ROLES_ADMIN, function(s) {
    var res = svcRestoreOrder((payload || {}).orderId);
    if (res.ok) {
      var d = res.data;
      notifyGroup('♻️ *ORDER DIPULIHKAN*\n━━━━━━━━━━━━━━━━━━━━━\n\n📋 *Order ID:* `' + d.orderId + '`\n🚢 *Fleet:* ' + escapeMarkdown(d.fleet) +
        '\n📍 *Rute:* ' + escapeMarkdown(d.from) + ' → ' + escapeMarkdown(d.to), s);
    }
    return res;
  });
}

// type: 'ORDER' | 'CANCEL', dateStr: 'DD/MM/YYYY'
function apiGenInvoice(token, type, dateStr) {
  return apiCall(token, ROLES_TERMINAL, function(s) {
    var res = (type === 'CANCEL') ? svcGenInvoiceCancel(dateStr) : svcGenInvoiceOrder(dateStr);
    if (res.ok && res.data.reason === null) notifyGroup(msgInvoiceResult(res.data), s);
    return res;
  });
}

// ----------------------------------------------------------------------------
// Tarik data
// ----------------------------------------------------------------------------

function readRows(sheetName) {
  var sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() <= 1) return [];
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues();
}

// Peta orderId -> baris pertama (sama dengan perilaku findOrderById).
function indexFirstBy(rows, col) {
  var map = {};
  for (var i = 0; i < rows.length; i++) {
    var key = rows[i][col];
    if (key !== '' && key !== null && !map[key]) map[key] = rows[i];
  }
  return map;
}

// Gabungkan semua sheet menjadi satu record per Order ID.
// Jumlah baris per Order ID (untuk statistik yang menghitung baris sheet).
function countBy(rows, col) {
  var map = {};
  for (var i = 0; i < rows.length; i++) {
    var key = rows[i][col];
    if (key !== '' && key !== null) map[key] = (map[key] || 0) + 1;
  }
  return map;
}

// opts.deleted: false/undef = hanya order aktif; true = hanya order yang dihapus.
function buildOrderRecords(opts) {
  var wantDeleted = !!(opts && opts.deleted);
  var orders = readRows(SHEET_ORDER);
  var acc = indexFirstBy(readRows(SHEET_ACCEPT_ORDER), 0);
  var compRows = readRows(SHEET_COMPLETE);
  var cancRows = readRows(SHEET_CANCEL_ORDER);
  var comp = indexFirstBy(compRows, 0);
  var canc = indexFirstBy(cancRows, 0);
  var nComp = countBy(compRows, 0);
  var nCanc = countBy(cancRows, 0);
  var accC = indexFirstBy(readRows(SHEET_ACCEPT_CANCEL_ORDER), 0);
  var invO = indexFirstBy(readRows(SHEET_INVOICE_ORDER), 0);
  var invC = indexFirstBy(readRows(SHEET_INVOICE_CANCEL), 0);

  var records = [];
  for (var i = 0; i < orders.length; i++) {
    var o = orders[i];
    var id = o[0];
    if (id === '' || id === null) continue;
    var isDel = isDeletedFlag(o[7]);
    if (isDel !== wantDeleted) continue;

    var a = acc[id], c = comp[id], x = canc[id], ax = accC[id], io = invO[id], ic = invC[id];

    records.push({
      deleted: isDel ? { by: o[8], at: o[9] } : null,
      orderId: id,
      timestampOrder: o[1],
      fleet: o[2],
      from: o[3],
      to: o[4],
      towingTug: o[5],
      planMovement: o[6],
      remark: o[10] || '',
      status: statusFromFlags({
        inOrder: true,
        inAcceptOrder: !!a,
        inComplete: !!c,
        inCancelOrder: !!x,
        inAcceptCancelOrder: !!ax
      }),
      accept: a ? { acceptOrderId: a[7], timestamp: a[8], status: a[9] } : null,
      complete: c ? {
        completeId: c[10], timestamp: c[11], orderStatus: c[12], file: c[13],
        issuedDate: c[14], remark: c[15], duration: calculateDuration(c[1], c[11]),
        minutes: (c[1] instanceof Date && c[11] instanceof Date) ? Math.round((c[11] - c[1]) / 60000) : null
      } : null,
      nComplete: nComp[id] || 0,
      nCancel: nCanc[id] || 0,
      cancel: x ? { cancelId: x[7], timestamp: x[8], remark: x[9] } : null,
      accCancel: ax ? { acceptCancelId: ax[10], timestamp: ax[11], status: ax[12] } : null,
      invoiceOrder: io ? { invoiceNo: io[7], timestamp: io[8], file: io[9] } : null,
      invoiceCancel: ic ? { invoiceNo: ic[10], timestamp: ic[11], file: ic[12] } : null
    });
  }
  return records;
}

// 'yyyy-mm-dd' -> Date lokal (awal hari)
function parseIsoDate(s) {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  var p = s.split('-');
  return new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
}

// Filter + urutkan (terbaru dulu) record order.
// filter: { dari: 'yyyy-mm-dd', sampai: 'yyyy-mm-dd', status: 'Issued'|..., cari: 'teks' }
function filterOrderRecords(records, filter) {
  filter = filter || {};
  var dari = parseIsoDate(filter.dari);
  var sampai = parseIsoDate(filter.sampai);
  if (sampai) sampai = new Date(sampai.getFullYear(), sampai.getMonth(), sampai.getDate() + 1);
  var cari = cleanText(filter.cari).toLowerCase();
  var status = cleanText(filter.status);

  var list = records.filter(function(r) {
    var ts = r.timestampOrder;
    if (dari && (!(ts instanceof Date) || ts < dari)) return false;
    if (sampai && (!(ts instanceof Date) || ts >= sampai)) return false;
    if (status && r.status !== status) return false;
    if (cari) {
      var hay = [r.orderId, r.fleet, r.from, r.to, r.towingTug,
                 r.cancel && r.cancel.cancelId,
                 r.invoiceOrder && r.invoiceOrder.invoiceNo,
                 r.invoiceCancel && r.invoiceCancel.invoiceNo].join(' ').toLowerCase();
      if (hay.indexOf(cari) === -1) return false;
    }
    return true;
  });

  list.sort(function(p, q) {
    var a = p.timestampOrder instanceof Date ? p.timestampOrder.getTime() : 0;
    var b = q.timestampOrder instanceof Date ? q.timestampOrder.getTime() : 0;
    return b - a;
  });
  return list;
}

function apiListOrders(token, filter) {
  return apiCall(token, ROLES_ALL, function() {
    var list = filterOrderRecords(buildOrderRecords(), filter);
    var truncated = list.length > 2000;
    return svcOk({ orders: list.slice(0, 2000), total: list.length, truncated: truncated });
  });
}

// Satu panggilan untuk mengisi cache klien: order dalam rentang + semua invoice
// (+ daftar user untuk ADMIN). range: { dari: 'yyyy-mm-dd', sampai: 'yyyy-mm-dd' }
function apiBootstrap(token, range) {
  return apiCall(token, ROLES_ALL, function(s) {
    range = range || {};
    if (!parseIsoDate(range.dari) || !parseIsoDate(range.sampai)) {
      return svcFail('INVALID_RANGE', 'Rentang tanggal tidak valid.');
    }
    // Order yang belum selesai (belum Complete & belum Cancel) selalu ikut dimuat,
    // walau dibuat di luar rentang, supaya order lintas hari tetap terlihat.
    var all = buildOrderRecords();
    var inRange = filterOrderRecords(all, { dari: range.dari, sampai: range.sampai });
    var seen = {};
    inRange.forEach(function(r) { seen[r.orderId] = true; });
    var open = all.filter(function(r) { return !r.complete && !r.cancel && !seen[r.orderId]; });
    return svcOk({
      range: { dari: range.dari, sampai: range.sampai },
      loadedAt: new Date(),
      orders: inRange.concat(open),
      deletedOrders: s.role === 'ADMIN' ? buildOrderRecords({ deleted: true }) : null,
      invoices: { ORDER: groupInvoices('ORDER'), CANCEL: groupInvoices('CANCEL') },
      users: s.role === 'ADMIN' ? listUsersData() : null
    });
  });
}

// Pilihan untuk dropdown form. action: 'accOrder'|'complete'|'editComplete'|'cancel'|'accCancel'
function apiPendingFor(token, action) {
  return apiCall(token, ROLES_ALL, function() {
    var recs = buildOrderRecords();
    var items = [];

    recs.forEach(function(r) {
      var label = r.orderId + ' — ' + r.from + ' → ' + r.to;
      if (action === 'accOrder' && !r.accept && !r.cancel) items.push({ value: r.orderId, label: label });
      if (action === 'complete' && r.accept && !r.complete && !r.cancel) items.push({ value: r.orderId, label: label });
      if (action === 'editComplete' && r.complete) items.push({ value: r.orderId, label: label });
      if (action === 'cancel' && !r.cancel) items.push({ value: r.orderId, label: label + ' (' + r.status + ')' });
      if (action === 'accCancel' && r.cancel && !r.accCancel) items.push({ value: r.cancel.cancelId, label: r.cancel.cancelId });
    });

    return svcOk({ items: items.reverse() }); // terbaru di atas
  });
}

// Invoice dikelompokkan per nomor invoice, terbaru dulu. type: 'ORDER' | 'CANCEL'
function groupInvoices(type) {
  var isCancel = type === 'CANCEL';
  var rows = readRows(isCancel ? SHEET_INVOICE_CANCEL : SHEET_INVOICE_ORDER);
  var noCol = isCancel ? 10 : 7, tsCol = isCancel ? 11 : 8, fileCol = isCancel ? 12 : 9;
  var groups = {};
  var order = [];

  rows.forEach(function(r) {
    var no = r[noCol];
    if (!no) return;
    if (!groups[no]) {
      groups[no] = { invoiceNo: no, timestamp: r[tsCol], file: r[fileCol], orderIds: [] };
      order.push(no);
    }
    groups[no].orderIds.push(r[0]);
  });

  var list = order.map(function(no) {
    var g = groups[no];
    g.count = g.orderIds.length;
    return g;
  });

  list.sort(function(p, q) {
    var a = p.timestamp instanceof Date ? p.timestamp.getTime() : 0;
    var b = q.timestamp instanceof Date ? q.timestamp.getTime() : 0;
    return b - a;
  });
  return list;
}

function apiListInvoices(token, type) {
  return apiCall(token, ROLES_ALL, function() {
    return svcOk({ invoices: groupInvoices(type) });
  });
}

// monthStr: 'MM/YYYY'
function apiResume(token, monthStr) {
  return apiCall(token, ROLES_ALL, function() {
    var a = svcResumeOrderBulan(monthStr);
    if (!a.ok) return a;
    var b = svcResumeDurasiBulan(monthStr);
    if (!b.ok) return b;
    var d = b.data;

    // Order bulan ini yang belum Complete dan belum Cancel
    var p = String(monthStr).split('/');
    var month = parseInt(p[0], 10) - 1, year = parseInt(p[1], 10);
    var totalDiproses = buildOrderRecords().filter(function(r) {
      var ts = r.timestampOrder;
      return ts instanceof Date && ts.getMonth() === month && ts.getFullYear() === year && !r.complete && !r.cancel;
    }).length;
    var prevMonth = month === 0 ? 11 : month - 1;
    var prevYear = month === 0 ? year - 1 : year;

    return svcOk({
      monthName: a.data.monthName,
      year: a.data.year,
      totalDiproses: totalDiproses,
      prevTotalOrder: countOrdersByMonth(SHEET_ORDER, prevMonth, prevYear),
      prevMonthName: MONTH_NAMES_ID[prevMonth],
      totalOrder: a.data.totalOrder,
      totalIssued: a.data.totalIssued,
      totalCancel: a.data.totalCancel,
      durasiCount: d.count,
      durasiMax: d.count ? formatDurationFromMinutes(d.maxMinutes) : '-',
      durasiMin: d.count ? formatDurationFromMinutes(d.minMinutes) : '-',
      durasiAvg: d.count ? formatDurationFromMinutes(d.avgMinutes) : '-'
    });
  });
}

// dateStr: 'DD/MM/YYYY'
function apiPengajuan(token, dateStr) {
  return apiCall(token, ROLES_ALL, function() {
    return svcPengajuan(dateStr);
  });
}

// ----------------------------------------------------------------------------
// Manajemen user (ADMIN)
// ----------------------------------------------------------------------------

function apiListUsers(token) {
  return apiCall(token, ROLES_ADMIN, function() {
    return svcOk({ users: listUsersData() });
  });
}

function apiSaveUser(token, payload) {
  return apiCall(token, ROLES_ADMIN, function(s) {
    payload = payload || {};
    if (!payload.isNew && normalizeUsername(payload.username) === s.username && payload.role !== ROLE_ADMIN) {
      return svcFail('SELF_DEMOTE', 'Anda tidak bisa menurunkan peran akun sendiri.');
    }
    return saveUserData(payload);
  });
}

function apiResetPassword(token, username, newPassword) {
  return apiCall(token, ROLES_ADMIN, function() {
    return resetPasswordData(username, newPassword);
  });
}

function apiSetUserActive(token, username, active) {
  return apiCall(token, ROLES_ADMIN, function(s) {
    if (normalizeUsername(username) === s.username && !active) {
      return svcFail('SELF_DISABLE', 'Anda tidak bisa menonaktifkan akun sendiri.');
    }
    return setUserActiveData(username, active);
  });
}

// ----------------------------------------------------------------------------
// Preview invoice + verifikasi QR
// ----------------------------------------------------------------------------
// Alamat publik frontend (GitHub Pages). QR invoice berisi link verifikasi ke
// alamat ini: PUBLIC_SITE_URL#verify=<TYPE>.<invoiceNo>.<tanda tangan>
const PUBLIC_SITE_URL = 'https://operationtaboneo-stack.github.io/SPOG-order-management/';
const INVOICE_SECRET_PROP = 'INVOICE_QR_SECRET';
const INVOICE_MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

function normInvoiceType(type) {
  return type === 'ORDER' || type === 'CANCEL' ? type : null;
}

// Kunci rahasia HMAC disimpan di Script Properties (tidak pernah di kode).
// Dibuat acak sekali saat pertama dipakai.
function invoiceSecret() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty(INVOICE_SECRET_PROP);
  if (secret) return secret;
  return withScriptLock(function() {
    var again = props.getProperty(INVOICE_SECRET_PROP);
    if (again) return again;
    var fresh = Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid();
    props.setProperty(INVOICE_SECRET_PROP, fresh);
    return fresh;
  });
}

function invoiceSig(type, invoiceNo) {
  var bytes = Utilities.computeHmacSha256Signature(type + '|' + invoiceNo, invoiceSecret());
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, '').substring(0, 22);
}

function sameText(a, b) {
  a = String(a || ''); b = String(b || '');
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function invoiceVerifyUrl(type, invoiceNo) {
  return PUBLIC_SITE_URL + '#verify=' + type + '.' + encodeURIComponent(invoiceNo) + '.' + invoiceSig(type, invoiceNo);
}

// Tanggal permintaan (Req Date) diambil dari nomor invoice: Inv-Order-29/Nov/2026-001
function invoiceReqDate(invoiceNo) {
  var m = /(\d{1,2})\/([A-Za-z]{3})\/(\d{4})/.exec(String(invoiceNo));
  if (!m || INVOICE_MONTHS[m[2]] === undefined) return null;
  return new Date(parseInt(m[3], 10), INVOICE_MONTHS[m[2]], parseInt(m[1], 10));
}

// Isi invoice dibaca dari sheet InvoiceOrder / InvoiceCancel (urutan baris = urutan di file).
function readInvoiceDetail(type, invoiceNo) {
  var isCancel = type === 'CANCEL';
  var rows = readRows(isCancel ? SHEET_INVOICE_CANCEL : SHEET_INVOICE_ORDER);
  var noCol = isCancel ? 10 : 7, tsCol = isCancel ? 11 : 8, fileCol = isCancel ? 12 : 9;
  var key = String(invoiceNo);
  var items = [], createdAt = null, file = '';

  rows.forEach(function(r) {
    if (String(r[noCol]) !== key) return;
    if (!createdAt) { createdAt = r[tsCol]; file = r[fileCol]; }
    var item = { orderId: r[0], planMovement: r[6], fleet: r[2], from: r[3], to: r[4], towingTug: r[5] };
    if (isCancel) { item.cancelId = r[7]; item.timestampCancel = r[8]; item.remark = r[9]; }
    else item.remark = r[10] || '';
    items.push(item);
  });
  if (!items.length) return null;

  return {
    type: type,
    invoiceNo: key,
    reqDate: invoiceReqDate(key),
    createdAt: createdAt,
    file: file,
    to: INVOICE_TO,
    orderBy: INVOICE_ORDER_BY,
    jabatan: INVOICE_JABATAN,
    rows: items
  };
}

function apiInvoiceDetail(token, type, invoiceNo) {
  return apiCall(token, ROLES_ALL, function() {
    var t = normInvoiceType(type);
    if (!t) return svcFail('INVALID_TYPE', 'Jenis invoice tidak valid.');
    var d = readInvoiceDetail(t, cleanText(invoiceNo));
    if (!d) return svcFail('NOT_FOUND', 'Invoice ' + cleanText(invoiceNo) + ' tidak ditemukan.');
    d.verifyUrl = invoiceVerifyUrl(t, d.invoiceNo);
    return svcOk(d);
  });
}

// Publik (tanpa login): hanya untuk QR. Data yang dibuka sengaja dibatasi.
function apiVerifyInvoice(type, invoiceNo, sig) {
  try {
    var t = normInvoiceType(type);
    var no = cleanText(invoiceNo);
    if (!t || !no || !sig || !sameText(invoiceSig(t, no), sig)) {
      return svcFail('INVALID_SIGNATURE', 'Kode verifikasi tidak valid. Invoice ini tidak bisa dipastikan keasliannya.');
    }
    var d = readInvoiceDetail(t, no);
    if (!d) return svcFail('NOT_FOUND', 'Invoice tidak ditemukan di sistem.');
    return toClient(svcOk({
      type: t,
      invoiceNo: d.invoiceNo,
      reqDate: d.reqDate,
      createdAt: d.createdAt,
      count: d.rows.length,
      orderIds: d.rows.map(function(r) { return r.orderId; })
    }));
  } catch (e) {
    Logger.log('ERROR apiVerifyInvoice: ' + e.toString());
    return { ok: false, code: 'ERROR', message: 'Terjadi error di server saat verifikasi.' };
  }
}

// ----------------------------------------------------------------------------
// Scan SPOG + QR "Cek Order" (publik, bertanda tangan)
// ----------------------------------------------------------------------------
// Link QR: PUBLIC_SITE_URL#cek=<tanda tangan>.<orderId ter-encode>
// Tanda tangan di depan karena Order ID bisa berisi titik. Prefix 'CEK|'
// memisahkannya dari tanda tangan invoice ('ORDER|...' / 'CANCEL|...'), jadi
// tanda tangan invoice tidak bisa dipakai untuk link Cek Order dan sebaliknya.

function orderSig(orderId) {
  var bytes = Utilities.computeHmacSha256Signature('CEK|' + orderId, invoiceSecret());
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, '').substring(0, 22);
}

function orderCheckUrl(orderId) {
  return PUBLIC_SITE_URL + '#cek=' + orderSig(orderId) + '.' + encodeURIComponent(orderId);
}

function findOrderRecord(orderId) {
  var key = cleanText(orderId);
  if (!key) return null;
  var recs = buildOrderRecords();
  for (var i = 0; i < recs.length; i++) {
    if (String(recs[i].orderId) === key) return recs[i];
  }
  return null;
}

// Data order untuk halaman Cek Order / viewer SPOG (tanpa URL file Drive).
function publicOrderRecord(r) {
  return {
    orderId: r.orderId,
    fleet: r.fleet,
    from: r.from,
    to: r.to,
    towingTug: r.towingTug,
    planMovement: r.planMovement,
    timestampOrder: r.timestampOrder,
    status: r.status,
    accept: r.accept ? { timestamp: r.accept.timestamp } : null,
    complete: r.complete ? {
      completeId: r.complete.completeId, timestamp: r.complete.timestamp, issuedDate: r.complete.issuedDate,
      duration: r.complete.duration, minutes: r.complete.minutes, remark: r.complete.remark,
      hasFile: !!driveFileId(r.complete.file)
    } : null,
    cancel: r.cancel ? { cancelId: r.cancel.cancelId, timestamp: r.cancel.timestamp, remark: r.cancel.remark } : null,
    accCancel: r.accCancel ? { timestamp: r.accCancel.timestamp, status: r.accCancel.status } : null,
    invoiceOrder: r.invoiceOrder ? { invoiceNo: r.invoiceOrder.invoiceNo } : null,
    invoiceCancel: r.invoiceCancel ? { invoiceNo: r.invoiceCancel.invoiceNo } : null
  };
}

// ID file Drive dari URL (…/file/d/<id>/… atau …?id=<id>)
function driveFileId(url) {
  var m = /\/d\/([\w-]{10,})/.exec(String(url || '')) || /[?&]id=([\w-]{10,})/.exec(String(url || ''));
  return m ? m[1] : null;
}

function spogPayload(r) {
  if (!r.complete) return svcFail('NO_SPOG', 'Order ini belum punya SPOG (belum Complete).');
  var id = driveFileId(r.complete.file);
  if (!id) return svcFail('NO_FILE', 'File SPOG untuk order ini tidak tercatat.');
  var blob;
  try {
    blob = DriveApp.getFileById(id).getBlob();
  } catch (e) {
    Logger.log('ERROR baca SPOG ' + id + ': ' + e.toString());
    return svcFail('FILE_UNAVAILABLE', 'File SPOG tidak bisa dibaca dari Google Drive (mungkin dihapus atau dipindah).');
  }
  var bytes = blob.getBytes();
  return svcOk({
    orderId: r.orderId,
    name: blob.getName() || ('SPOG_' + r.orderId + '.pdf'),
    size: bytes.length,
    base64: Utilities.base64Encode(bytes),
    checkUrl: orderCheckUrl(r.orderId),
    record: publicOrderRecord(r)
  });
}

function apiOrderShare(token, orderId) {
  return apiCall(token, ROLES_ALL, function() {
    var r = findOrderRecord(orderId);
    if (!r) return svcFail('NOT_FOUND', 'Order tidak ditemukan.');
    return svcOk({ orderId: r.orderId, checkUrl: orderCheckUrl(r.orderId) });
  });
}

function apiSpogFile(token, orderId) {
  return apiCall(token, ROLES_ALL, function() {
    var r = findOrderRecord(orderId);
    if (!r) return svcFail('NOT_FOUND', 'Order tidak ditemukan.');
    return spogPayload(r);
  });
}

// Publik: hanya jika tanda tangan cocok.
function checkedOrder(orderId, sig) {
  var id = cleanText(orderId);
  if (!id || !sig || !sameText(orderSig(id), sig)) {
    return { fail: svcFail('INVALID_SIGNATURE', 'Kode cek tidak valid. Data order ini tidak bisa dipastikan.') };
  }
  var r = findOrderRecord(id);
  if (!r) return { fail: svcFail('NOT_FOUND', 'Order tidak ditemukan di sistem.') };
  return { rec: r };
}

function apiCheckOrder(orderId, sig) {
  try {
    var c = checkedOrder(orderId, sig);
    if (c.fail) return c.fail;
    return toClient(svcOk({ record: publicOrderRecord(c.rec), checkedAt: new Date() }));
  } catch (e) {
    Logger.log('ERROR apiCheckOrder: ' + e.toString());
    return { ok: false, code: 'ERROR', message: 'Terjadi error di server saat cek order.' };
  }
}

function apiCheckSpog(orderId, sig) {
  try {
    var c = checkedOrder(orderId, sig);
    if (c.fail) return c.fail;
    return toClient(spogPayload(c.rec));
  } catch (e) {
    Logger.log('ERROR apiCheckSpog: ' + e.toString());
    return { ok: false, code: 'ERROR', message: 'Terjadi error di server saat membuka SPOG.' };
  }
}
