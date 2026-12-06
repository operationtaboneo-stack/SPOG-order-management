// ============================================================================
// SERVICE LAYER
// ============================================================================
// Logika bisnis yang dipakai bersama oleh bot Telegram (Code.gs) dan Web App
// (WebApp.gs). Fungsi di sini TIDAK mengirim pesan; semuanya mengembalikan:
//   { ok: true,  data: {...} }
//   { ok: false, code: 'KODE_ERROR', message: 'Pesan untuk user', ... }
// Pemanggil (Telegram / Web) yang menentukan cara menampilkan hasilnya.
// ============================================================================

function svcOk(data) {
  return { ok: true, data: data || {} };
}

function svcFail(code, message, extra) {
  var res = { ok: false, code: code, message: message };
  if (extra) {
    for (var k in extra) res[k] = extra[k];
  }
  return res;
}

// Mengunci eksekusi agar penomoran ID (berbasis lastRow) tidak bentrok
// ketika Telegram dan Web menulis bersamaan.
function withScriptLock(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function isBlank(value) {
  return value === null || value === undefined || value.toString().trim() === '';
}

function cleanText(value) {
  return isBlank(value) ? '' : value.toString().trim();
}

// ============================================================================
// HAPUS ORDER (hapus lunak) — kolom H-J sheet Order: Deleted | Deleted By | Deleted At
// ============================================================================

var ORDER_DEL_HEADERS = ['Deleted', 'Deleted By', 'Deleted At'];
var ORDER_REMARK_COL = 11; // kolom K sheet Order: Remark

function isDeletedFlag(v) {
  return v === true || v === 'TRUE' || v === 'true';
}

// Himpunan { orderId: true } untuk order yang ditandai dihapus.
function deletedOrderIds() {
  var set = {};
  var sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_ORDER);
  if (!sheet || sheet.getLastRow() <= 1 || sheet.getLastColumn() < 8) return set;
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 8).getValues();
  for (var i = 0; i < rows.length; i++) {
    if (isDeletedFlag(rows[i][7])) set[rows[i][0]] = true;
  }
  return set;
}

function ensureOrderDeleteColumns(sheet) {
  if (sheet.getRange(1, 8).getValue() !== ORDER_DEL_HEADERS[0]) {
    sheet.getRange(1, 8, 1, 3).setValues([ORDER_DEL_HEADERS]);
  }
}

// Cari baris order (kolom A) di sheet Order. Mengembalikan { row, values } atau null.
function findOrderRow(sheet, orderId) {
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) return null;
  var rows = sheet.getRange(2, 1, lastRow - 1, Math.max(sheet.getLastColumn(), 10)).getValues();
  for (var i = 0; i < rows.length; i++) {
    if (rows[i][0] === orderId) return { row: i + 2, values: rows[i] };
  }
  return null;
}

function sheetHasOrderId(sheetName, orderId) {
  var sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() <= 1) return false;
  var ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (ids[i][0] === orderId) return true;
  return false;
}

// Hanya order tanpa SPOG (Complete) dan tanpa invoice yang boleh dihapus.
function svcDeleteOrder(orderId, username) {
  orderId = cleanText(orderId);
  if (!orderId) return svcFail('INVALID_DATA', 'Order ID wajib diisi.');

  return withScriptLock(function() {
    var sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_ORDER);
    var found = findOrderRow(sheet, orderId);
    if (!found) return svcFail('ORDER_NOT_FOUND', 'Order ID ' + orderId + ' tidak ditemukan.', { orderId: orderId });
    if (isDeletedFlag(found.values[7])) return svcFail('ALREADY_DELETED', 'Order ini sudah dihapus.');
    if (sheetHasOrderId(SHEET_COMPLETE, orderId)) {
      return svcFail('HAS_SPOG', 'Order sudah memiliki SPOG (Complete) dan tidak bisa dihapus. Gunakan Cancel.');
    }
    if (sheetHasOrderId(SHEET_INVOICE_ORDER, orderId) || sheetHasOrderId(SHEET_INVOICE_CANCEL, orderId)) {
      return svcFail('HAS_INVOICE', 'Order sudah masuk invoice dan tidak bisa dihapus. Gunakan Cancel.');
    }

    ensureOrderDeleteColumns(sheet);
    var now = new Date();
    sheet.getRange(found.row, 8, 1, 3).setValues([[true, username || '', now]]);
    sheet.getRange(found.row, 10).setNumberFormat('dd/mm/yyyy hh:mm');

    var v = found.values;
    return svcOk({
      orderId: orderId, timestampOrder: v[1], fleet: v[2], from: v[3], to: v[4],
      towingTug: v[5], planMovement: v[6], deletedBy: username || '', deletedAt: now
    });
  });
}

function svcRestoreOrder(orderId) {
  orderId = cleanText(orderId);
  if (!orderId) return svcFail('INVALID_DATA', 'Order ID wajib diisi.');

  return withScriptLock(function() {
    var sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_ORDER);
    var found = findOrderRow(sheet, orderId);
    if (!found) return svcFail('ORDER_NOT_FOUND', 'Order ID ' + orderId + ' tidak ditemukan.', { orderId: orderId });
    if (!isDeletedFlag(found.values[7])) return svcFail('NOT_DELETED', 'Order ini tidak dalam status dihapus.');

    sheet.getRange(found.row, 8, 1, 3).setValues([['', '', '']]);
    var v = found.values;
    return svcOk({ orderId: orderId, timestampOrder: v[1], fleet: v[2], from: v[3], to: v[4], towingTug: v[5], planMovement: v[6] });
  });
}

// ============================================================================
// EDIT ORDER (koreksi salah ketik) — Order ID tidak berubah
// ============================================================================

var EDIT_ORDER_FIELDS = ['fleet', 'from', 'to', 'towingTug', 'planMovement'];

function sameOrderValue(field, a, b) {
  if (field === 'planMovement') {
    var ta = a instanceof Date ? a.getTime() : new Date(a).getTime();
    var tb = b instanceof Date ? b.getTime() : new Date(b).getTime();
    return ta === tb;
  }
  return cleanText(a) === cleanText(b);
}

// Salin kolom C-G ke sheet turunan yang menyimpan salinan data order.
function syncOrderCopies(orderId, values) {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  [SHEET_ACCEPT_ORDER, SHEET_COMPLETE, SHEET_CANCEL_ORDER, SHEET_ACCEPT_CANCEL_ORDER].forEach(function(name) {
    var sh = ss.getSheetByName(name);
    if (!sh || sh.getLastRow() <= 1) return;
    var ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (ids[i][0] === orderId) sh.getRange(i + 2, 3, 1, 5).setValues([values]);
    }
  });
}

// fields: { orderId, fleet, from, to, towingTug, planMovement 'DD/MM/YYYY HH:MM' }
function svcEditOrder(fields, username) {
  var orderId = cleanText(fields.orderId);
  var data = {
    fleet: cleanText(fields.fleet),
    from: cleanText(fields.from),
    to: cleanText(fields.to),
    towingTug: cleanText(fields.towingTug),
    planMovement: cleanText(fields.planMovement)
  };
  if (!orderId) return svcFail('INVALID_DATA', 'Order ID wajib diisi.');
  if (!data.fleet || !data.from || !data.to || !data.towingTug || !data.planMovement) {
    return svcFail('INVALID_DATA', 'Semua field wajib diisi: Fleet, From, To, Towing Tug, Plan Movement.');
  }
  if (!isValidDateTimeFormat(data.planMovement)) {
    return svcFail('INVALID_DATE', 'Format Plan Movement harus DD/MM/YYYY HH:MM.');
  }
  var newPlan = parseDateTime(data.planMovement);

  return withScriptLock(function() {
    var sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_ORDER);
    var found = findOrderRow(sheet, orderId);
    if (!found) return svcFail('ORDER_NOT_FOUND', 'Order ID ' + orderId + ' tidak ditemukan.', { orderId: orderId });
    if (isDeletedFlag(found.values[7])) return svcFail('ORDER_NOT_FOUND', 'Order ID ' + orderId + ' tidak ditemukan.', { orderId: orderId });
    if (sheetHasOrderId(SHEET_INVOICE_ORDER, orderId) || sheetHasOrderId(SHEET_INVOICE_CANCEL, orderId)) {
      return svcFail('HAS_INVOICE', 'Order sudah masuk invoice dan tidak bisa diedit.');
    }

    var v = found.values;
    var before = { fleet: v[2], from: v[3], to: v[4], towingTug: v[5], planMovement: v[6] };
    var after = { fleet: data.fleet, from: data.from, to: data.to, towingTug: data.towingTug, planMovement: newPlan };
    var changed = EDIT_ORDER_FIELDS.filter(function(f) { return !sameOrderValue(f, before[f], after[f]); });
    if (!changed.length) return svcFail('NO_CHANGE', 'Tidak ada yang diubah.');

    var values = [after.fleet, after.from, after.to, after.towingTug, after.planMovement];
    sheet.getRange(found.row, 3, 1, 5).setValues([values]);
    syncOrderCopies(orderId, values);
    return svcOk({ orderId: orderId, before: before, after: after, changed: changed, editedBy: username || '' });
  });
}

// ============================================================================
// ORDER
// ============================================================================

function svcCreateOrder(fields) {
  var data = {
    fleet: cleanText(fields.fleet),
    from: cleanText(fields.from),
    to: cleanText(fields.to),
    towingTug: cleanText(fields.towingTug),
    planMovement: cleanText(fields.planMovement),
    remark: cleanText(fields.remark)
  };

  if (!data.fleet || !data.from || !data.to || !data.towingTug || !data.planMovement || !data.remark) {
    return svcFail('INVALID_DATA', 'Semua field wajib diisi: Fleet, From, To, Towing Tug, Plan Movement, Remark.');
  }

  if (!isValidDateTimeFormat(data.planMovement)) {
    return svcFail('INVALID_DATE', 'Format Plan Movement harus DD/MM/YYYY HH:MM.');
  }

  return withScriptLock(function() {
    data.orderId = generateOrderId(data.fleet, data.planMovement);
    data.timestampOrder = new Date();
    data.planMovement = parseDateTime(data.planMovement);
    saveToSheet(data, SHEET_ORDER);
    return svcOk(data);
  });
}

function svcAcceptOrder(fields) {
  var data = {
    orderId: cleanText(fields.orderId),
    acceptOrderStatus: cleanText(fields.acceptOrderStatus)
  };

  if (!data.orderId || !data.acceptOrderStatus) {
    return svcFail('INVALID_DATA', 'Order ID dan Accept Order Status wajib diisi.');
  }

  return withScriptLock(function() {
    var orderData = findOrderById(data.orderId, SHEET_ORDER);
    if (!orderData) {
      return svcFail('ORDER_NOT_FOUND', 'Order ID ' + data.orderId + ' tidak ditemukan di sheet Order.', { orderId: data.orderId });
    }

    if (!VALID_ACCEPT_ORDER_STATUS.includes(data.acceptOrderStatus)) {
      return svcFail('INVALID_STATUS', 'Accept Order Status tidak valid. Gunakan: YES');
    }

    data.acceptOrderId = generateAcceptOrderId(data.orderId);
    data.timestampAcceptOrder = new Date();

    data.fleet = orderData.fleet;
    data.from = orderData.from;
    data.to = orderData.to;
    data.towingTug = orderData.towingTug;
    data.planMovement = orderData.planMovement;
    data.timestampOrder = orderData.timestampOrder;

    saveToSheet(data, SHEET_ACCEPT_ORDER);
    return svcOk(data);
  });
}

// ============================================================================
// COMPLETE
// ============================================================================

// Validasi tanpa menyimpan. Dipakai Telegram sebelum download file
// (supaya pesan "memproses" hanya dikirim jika data valid) dan oleh
// svcCompleteOrder di dalam lock.
function svcValidateComplete(fields) {
  var data = {
    orderId: cleanText(fields.orderId),
    orderStatus: cleanText(fields.orderStatus),
    issuedDate: cleanText(fields.issuedDate),
    remark: cleanText(fields.remark)
  };

  if (!data.orderId || !data.orderStatus || !data.issuedDate) {
    return svcFail('INVALID_DATA', 'Order ID, Order Status, dan Issued Date wajib diisi.');
  }

  var completeSheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_COMPLETE);
  if (completeSheet && completeSheet.getLastRow() > 1) {
    var existingCompletes = completeSheet.getRange(2, 1, completeSheet.getLastRow() - 1, 1).getValues();
    for (var i = 0; i < existingCompletes.length; i++) {
      if (existingCompletes[i][0] === data.orderId) {
        return svcFail('ALREADY_COMPLETE', 'Order ID ' + data.orderId + ' sudah Complete dan tidak dapat diproses kembali.', { orderId: data.orderId });
      }
    }
  }

  var orderData = findOrderById(data.orderId, SHEET_ORDER);
  if (!orderData) {
    return svcFail('ORDER_NOT_FOUND', 'Order ID ' + data.orderId + ' tidak ditemukan di sheet Order.', { orderId: data.orderId });
  }

  var acceptOrderData = findOrderById(data.orderId, SHEET_ACCEPT_ORDER);
  if (!acceptOrderData) {
    return svcFail('NOT_ACCEPTED', 'Order ID ' + data.orderId + ' belum di-accept (tidak ada di sheet AcceptOrder).', { orderId: data.orderId });
  }

  if (!VALID_ORDER_STATUS.includes(data.orderStatus)) {
    return svcFail('INVALID_STATUS', 'Order Status tidak valid. Gunakan: ISSUED');
  }

  if (!isValidDateTimeFormat(data.issuedDate)) {
    return svcFail('INVALID_DATE', 'Format Issued Date harus DD/MM/YYYY HH:MM.');
  }

  return svcOk({ fields: data, orderData: orderData, acceptOrderData: acceptOrderData });
}

// pdfBlob: Blob PDF (dari Telegram atau upload web). Wajib.
function svcCompleteOrder(fields, pdfBlob) {
  if (!pdfBlob) {
    return svcFail('FILE_REQUIRED', 'File SPOG (PDF) wajib dilampirkan.');
  }

  return withScriptLock(function() {
    var check = svcValidateComplete(fields);
    if (!check.ok) return check;

    var data = check.data.fields;
    var orderData = check.data.orderData;
    var acceptOrderData = check.data.acceptOrderData;

    var fileUrl = saveSpogBlob(pdfBlob, data.orderId, orderData);
    if (!fileUrl) {
      return svcFail('UPLOAD_FAILED', 'Terjadi error saat mengupload file ke Google Drive.');
    }

    data.completeId = generateCompleteId(data.orderId);
    data.timestampComplete = new Date();
    data.issuedDate = parseDateTime(data.issuedDate);

    data.fleet = acceptOrderData.fleet;
    data.from = acceptOrderData.from;
    data.to = acceptOrderData.to;
    data.towingTug = acceptOrderData.towingTug;
    data.planMovement = acceptOrderData.planMovement;
    data.timestampOrder = acceptOrderData.timestampOrder;
    data.acceptOrderId = acceptOrderData.acceptOrderId;
    data.timestampAcceptOrder = acceptOrderData.timestampAcceptOrder;
    data.acceptOrderStatus = acceptOrderData.acceptOrderStatus;
    data.file = fileUrl;

    saveToSheet(data, SHEET_COMPLETE);

    data.savedFileName = generateSpogFileName(data.orderId, orderData);
    data.duration = calculateDuration(data.timestampOrder, data.timestampComplete);
    return svcOk(data);
  });
}

// ============================================================================
// EDIT COMPLETE
// ============================================================================
// fields: { orderId, issuedDate (string|null), remark (string|null), hasFile (bool) }
// Field null/kosong = tidak diubah.

function findCompleteRow(orderId) {
  var completeSheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_COMPLETE);
  if (!completeSheet || completeSheet.getLastRow() <= 1) return -1;

  var ids = completeSheet.getRange(2, 1, completeSheet.getLastRow() - 1, 1).getValues();
  for (var r = 0; r < ids.length; r++) {
    if (ids[r][0] === orderId) return r + 2;
  }
  return -1;
}

function svcValidateEditComplete(fields) {
  var orderId = cleanText(fields.orderId);
  var issuedDate = isBlank(fields.issuedDate) ? null : fields.issuedDate.toString().trim();
  var remark = isBlank(fields.remark) ? null : fields.remark.toString().trim();
  var hasFile = !!fields.hasFile;

  if (!orderId) {
    return svcFail('ORDER_ID_REQUIRED', 'Field Order ID tidak boleh kosong.');
  }

  var targetRow = findCompleteRow(orderId);
  if (targetRow === -1) {
    return svcFail('NOT_FOUND', 'Order ID ' + orderId + ' tidak ditemukan di sheet Complete.', { orderId: orderId });
  }

  if (!issuedDate && !remark && !hasFile) {
    return svcFail('NOTHING_TO_CHANGE', 'Setidaknya satu field harus diisi: Issued Date, REMARK, atau file PDF baru.');
  }

  if (issuedDate && !isValidDateTimeFormat(issuedDate)) {
    return svcFail('INVALID_DATE', 'Format Issued Date harus DD/MM/YYYY HH:MM.');
  }

  return svcOk({ orderId: orderId, issuedDate: issuedDate, remark: remark, hasFile: hasFile, targetRow: targetRow });
}

// pdfBlob boleh null. Jika fields.hasFile = true tapi pdfBlob null
// (download/upload gagal), data teks tetap disimpan dan uploadFailed = true.
function svcEditComplete(fields, pdfBlob) {
  return withScriptLock(function() {
    var check = svcValidateEditComplete(fields);
    if (!check.ok) return check;

    var v = check.data;
    var completeSheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_COMPLETE);
    var targetRow = v.targetRow;
    var updatedFields = [];
    var uploadFailed = false;
    var newFileUrl = null;

    // Kolom O (15) = Issued Date
    if (v.issuedDate) {
      completeSheet.getRange(targetRow, 15)
        .setValue(parseDateTime(v.issuedDate))
        .setNumberFormat('dd/mm/yyyy hh:mm');
      updatedFields.push('Issued Date');
    }

    // Kolom P (16) = Remark
    if (v.remark !== null) {
      completeSheet.getRange(targetRow, 16).setValue(v.remark);
      updatedFields.push('REMARK');
    }

    // Kolom N (14) = File
    if (v.hasFile) {
      if (pdfBlob) {
        var orderDataForFile = findOrderById(v.orderId, SHEET_ORDER);
        newFileUrl = saveSpogBlob(pdfBlob, v.orderId, orderDataForFile);
      }
      if (!newFileUrl) {
        uploadFailed = true;
      } else {
        completeSheet.getRange(targetRow, 14).setValue(newFileUrl);
        updatedFields.push('File PDF');
      }
    }

    var row = completeSheet.getRange(targetRow, 1, 1, completeSheet.getLastColumn()).getValues()[0];

    return svcOk({
      orderId: v.orderId,
      updatedFields: updatedFields,
      uploadFailed: uploadFailed,
      newFileUrl: newFileUrl,
      fleet: row[2],
      from: row[3],
      to: row[4],
      towingTug: row[5],
      planMovement: row[6],
      completeId: row[10],
      timestampComplete: row[11],
      file: row[13],
      issuedDate: row[14],
      remark: row[15]
    });
  });
}

// ============================================================================
// CANCEL
// ============================================================================

function svcCancelOrder(fields) {
  var data = {
    orderId: cleanText(fields.orderId),
    remark: cleanText(fields.remark)
  };

  if (!data.orderId) {
    return svcFail('INVALID_DATA', 'Order ID wajib diisi.');
  }

  return withScriptLock(function() {
    var orderData = findOrderById(data.orderId, SHEET_ORDER);
    if (!orderData) {
      return svcFail('ORDER_NOT_FOUND', 'Order ID ' + data.orderId + ' tidak ditemukan di sheet Order.', { orderId: data.orderId });
    }

    if (!data.remark) {
      return svcFail('REMARK_REQUIRED', 'Remark tidak boleh kosong untuk Cancel Order.');
    }

    data.cancelId = generateCancelId(data.orderId);
    data.timestampCancel = new Date();

    data.fleet = orderData.fleet;
    data.from = orderData.from;
    data.to = orderData.to;
    data.towingTug = orderData.towingTug;
    data.planMovement = orderData.planMovement;
    data.timestampOrder = orderData.timestampOrder;

    saveToSheet(data, SHEET_CANCEL_ORDER);
    return svcOk(data);
  });
}

function svcAcceptCancel(fields) {
  var data = {
    cancelId: cleanText(fields.cancelId),
    acceptCancelOrderStatus: cleanText(fields.acceptCancelOrderStatus)
  };

  if (!data.cancelId || !data.acceptCancelOrderStatus) {
    return svcFail('INVALID_DATA', 'Cancel ID dan Accept Cancel Order Status wajib diisi.');
  }

  return withScriptLock(function() {
    var cancelData = findByCancelId(data.cancelId, SHEET_CANCEL_ORDER);
    if (!cancelData) {
      return svcFail('CANCEL_NOT_FOUND', 'Cancel ID ' + data.cancelId + ' tidak ditemukan di sheet CancelOrder.', { cancelId: data.cancelId });
    }

    var orderId = cancelData.orderId;
    var accCancelSheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_ACCEPT_CANCEL_ORDER);
    if (accCancelSheet && accCancelSheet.getLastRow() > 1) {
      var existing = accCancelSheet.getRange(2, 1, accCancelSheet.getLastRow() - 1, 1).getValues();
      for (var i = 0; i < existing.length; i++) {
        if (existing[i][0] === orderId) {
          return svcFail('ALREADY_ACC', 'Order ID ' + orderId + ' sudah pernah di-AccCancel sebelumnya.', { orderId: orderId });
        }
      }
    }

    if (!VALID_ACCEPT_CANCEL_STATUS.includes(data.acceptCancelOrderStatus)) {
      return svcFail('INVALID_STATUS', 'Accept Cancel Order Status tidak valid. Gunakan: YES');
    }

    data.acceptCancelId = generateAcceptCancelId(cancelData.orderId);
    data.timestampAcceptCancelOrder = new Date();

    data.orderId = cancelData.orderId;
    data.fleet = cancelData.fleet;
    data.from = cancelData.from;
    data.to = cancelData.to;
    data.towingTug = cancelData.towingTug;
    data.planMovement = cancelData.planMovement;
    data.timestampOrder = cancelData.timestampOrder;
    data.timestampCancel = cancelData.timestampCancel;
    data.remark = cancelData.remark;

    saveToSheet(data, SHEET_ACCEPT_CANCEL_ORDER);
    return svcOk(data);
  });
}

// ============================================================================
// STATUS (versi massal: baca tiap sheet sekali)
// ============================================================================

function readOrderIdSet(sheetName) {
  var set = {};
  var sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() <= 1) return set;
  var ids = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (ids[i][0] !== '' && ids[i][0] !== null) set[ids[i][0]] = true;
  }
  return set;
}

// Mengembalikan fungsi (orderId) => status, dengan logika yang sama dengan getOrderStatus.
function buildStatusIndex() {
  var sets = {
    order: readOrderIdSet(SHEET_ORDER),
    accept: readOrderIdSet(SHEET_ACCEPT_ORDER),
    complete: readOrderIdSet(SHEET_COMPLETE),
    cancel: readOrderIdSet(SHEET_CANCEL_ORDER),
    accCancel: readOrderIdSet(SHEET_ACCEPT_CANCEL_ORDER)
  };
  return function(orderId) {
    return statusFromFlags({
      inOrder: !!sets.order[orderId],
      inAcceptOrder: !!sets.accept[orderId],
      inComplete: !!sets.complete[orderId],
      inCancelOrder: !!sets.cancel[orderId],
      inAcceptCancelOrder: !!sets.accCancel[orderId]
    });
  };
}

// ============================================================================
// LAPORAN
// ============================================================================

function parseDateOnly(dateStr) {
  var p = dateStr.split('/');
  return new Date(parseInt(p[2], 10), parseInt(p[1], 10) - 1, parseInt(p[0], 10));
}

function isSameDay(a, b) {
  return a.getDate() === b.getDate() && a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear();
}

var MONTH_NAMES_ID = ["Januari", "Februari", "Maret", "April", "Mei", "Juni",
                      "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

function svcPengajuan(dateStr) {
  dateStr = cleanText(dateStr);
  if (!dateStr) return svcFail('INVALID_FORMAT', 'Gunakan format tanggal DD/MM/YYYY.');
  if (!isValidDateFormat(dateStr)) return svcFail('INVALID_DATE', 'Format tanggal harus DD/MM/YYYY.');

  var targetDate = parseDateOnly(dateStr);
  var orderSheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_ORDER);
  var lastRow = orderSheet.getLastRow();

  if (lastRow <= 1) {
    return svcOk({ dateStr: dateStr, orders: [], reason: 'NO_DATA' });
  }

  var allData = orderSheet.getRange(2, 1, lastRow - 1, orderSheet.getLastColumn()).getValues();
  var orders = [];

  for (var i = 0; i < allData.length; i++) {
    var ts = allData[i][1];
    if (isDeletedFlag(allData[i][7])) continue; // order dihapus
    if (ts instanceof Date && isSameDay(ts, targetDate)) {
      orders.push({
        orderId: allData[i][0],
        timestampOrder: allData[i][1],
        fleet: allData[i][2],
        from: allData[i][3],
        to: allData[i][4],
        towingTug: allData[i][5],
        planMovement: allData[i][6]
      });
    }
  }

  if (orders.length === 0) {
    return svcOk({ dateStr: dateStr, orders: [], reason: 'NO_ORDERS' });
  }

  var statusOf = buildStatusIndex();
  for (var j = 0; j < orders.length; j++) {
    orders[j].status = statusOf(orders[j].orderId);
  }

  return svcOk({ dateStr: dateStr, orders: orders, reason: null });
}

function svcResumeOrderBulan(monthStr) {
  monthStr = cleanText(monthStr);
  if (!monthStr) return svcFail('INVALID_FORMAT', 'Gunakan format bulan MM/YYYY.');
  if (!isValidMonthFormat(monthStr)) return svcFail('INVALID_MONTH', 'Format bulan harus MM/YYYY.');

  var p = monthStr.split('/');
  var targetMonth = parseInt(p[0], 10) - 1;
  var targetYear = parseInt(p[1], 10);

  return svcOk({
    monthStr: monthStr,
    monthName: MONTH_NAMES_ID[targetMonth],
    year: targetYear,
    totalOrder: countOrdersByMonth(SHEET_ORDER, targetMonth, targetYear),
    totalIssued: countOrdersByMonth(SHEET_COMPLETE, targetMonth, targetYear),
    totalCancel: countOrdersByMonth(SHEET_CANCEL_ORDER, targetMonth, targetYear)
  });
}

function svcResumeDurasiBulan(monthStr) {
  monthStr = cleanText(monthStr);
  if (!monthStr) return svcFail('INVALID_FORMAT', 'Gunakan format bulan MM/YYYY.');
  if (!isValidMonthFormat(monthStr)) return svcFail('INVALID_MONTH', 'Format bulan harus MM/YYYY.');

  var p = monthStr.split('/');
  var targetMonth = parseInt(p[0], 10) - 1;
  var targetYear = parseInt(p[1], 10);
  var base = { monthStr: monthStr, monthName: MONTH_NAMES_ID[targetMonth], year: targetYear, count: 0 };

  var sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_COMPLETE);
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) {
    base.reason = 'NO_DATA';
    return svcOk(base);
  }

  var allData = sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).getValues();
  var durations = [];

  for (var i = 0; i < allData.length; i++) {
    var timestampOrder = allData[i][1];
    var timestampComplete = allData[i][11];
    if (timestampOrder instanceof Date &&
        timestampOrder.getMonth() === targetMonth &&
        timestampOrder.getFullYear() === targetYear) {
      var diffMins = Math.round((timestampComplete - timestampOrder) / 60000);
      if (diffMins >= 0) durations.push(diffMins);
    }
  }

  if (durations.length === 0) {
    base.reason = 'NO_MONTH_DATA';
    return svcOk(base);
  }

  var sum = durations.reduce(function(a, b) { return a + b; }, 0);
  base.reason = null;
  base.count = durations.length;
  base.maxMinutes = Math.max.apply(null, durations);
  base.minMinutes = Math.min.apply(null, durations);
  base.avgMinutes = Math.round(sum / durations.length);
  return svcOk(base);
}

// ============================================================================
// INVOICE
// ============================================================================
// Hasil ok dengan data.reason:
//   'NO_DATA'        sheet sumber kosong
//   'NO_ROWS'        tidak ada data pada tanggal tsb
//   'ALL_PROCESSED'  semua sudah pernah dibuatkan invoice
//   null             invoice berhasil dibuat

function svcGenInvoiceOrder(dateStr) {
  dateStr = cleanText(dateStr).replace(/\s+/g, '');
  if (!dateStr) return svcFail('INVALID_FORMAT', 'Gunakan format tanggal DD/MM/YYYY.');
  if (!isValidDateFormat(dateStr)) return svcFail('INVALID_DATE', 'Format tanggal harus DD/MM/YYYY.');

  var targetDate = parseDateOnly(dateStr);
  if (isNaN(targetDate.getTime())) return svcFail('INVALID_DATE', 'Format tanggal harus DD/MM/YYYY.');

  return withScriptLock(function() {
    var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    var orderSheet = ss.getSheetByName(SHEET_ORDER);
    var base = { type: 'ORDER', dateStr: dateStr };

    if (orderSheet.getLastRow() <= 1) {
      base.reason = 'NO_DATA';
      return svcOk(base);
    }

    var allData = orderSheet.getDataRange().getValues();
    var headers = allData[0];
    var orderIdIndex = headers.indexOf("Order ID");
    var timestampIndex = headers.indexOf("Timestamp Order");
    var fleetIndex = headers.indexOf("Fleet");
    var fromIndex = headers.indexOf("From");
    var toIndex = headers.indexOf("To");
    var tugIndex = headers.indexOf("Towing Tug");
    var planIndex = headers.indexOf("Plan Movement");
    var remarkIdx = headers.indexOf("Remark");

    if (timestampIndex === -1) {
      return svcFail('MISSING_COLUMN', 'Kolom "Timestamp Order" tidak ditemukan di sheet Order.');
    }

    var rows = [];
    for (var i = 1; i < allData.length; i++) {
      var ts = allData[i][timestampIndex];
      if (isDeletedFlag(allData[i][7])) continue; // order dihapus
      if (ts instanceof Date && isSameDay(ts, targetDate)) {
        rows.push({
          remark: remarkIdx === -1 ? '' : allData[i][remarkIdx],
          orderId: allData[i][orderIdIndex],
          timestampOrder: ts,
          fleet: allData[i][fleetIndex],
          from: allData[i][fromIndex],
          to: allData[i][toIndex],
          towingTug: allData[i][tugIndex],
          planMovement: allData[i][planIndex]
        });
      }
    }

    if (rows.length === 0) {
      base.reason = 'NO_ROWS';
      return svcOk(base);
    }

    var invoiceSheet = ss.getSheetByName(SHEET_INVOICE_ORDER);
    if (!invoiceSheet) {
      invoiceSheet = ss.insertSheet(SHEET_INVOICE_ORDER);
      invoiceSheet.appendRow([
        'Order ID','Timestamp Order','Fleet','From','To',
        'Towing Tug','Plan Movement','Invoice Order No',
        'Timestamp Invoice Order','File','Remark'
      ]);
    } else if (invoiceSheet.getRange(1, 11).getValue() === '') {
      invoiceSheet.getRange(1, 11).setValue('Remark');
    }

    var split = splitNewRows(invoiceSheet, rows);
    base.total = rows.length;
    base.processed = split.fresh.length;
    base.skipped = split.skipped.length;

    if (split.fresh.length === 0) {
      base.reason = 'ALL_PROCESSED';
      return svcOk(base);
    }

    var invoiceNo = generateInvoiceOrderNo(dateStr);
    var timestampInvoice = new Date();
    var sheetLink = createInvoiceSheet(invoiceNo, targetDate, split.fresh, 'ORDER');

    // Isi kolom H (Remark) di file invoice
    var invFile = SpreadsheetApp.openByUrl(sheetLink).getSheets()[0];
    var remarkCol = 8, firstRow = 11;
    if (invFile.getRange(firstRow - 1, remarkCol).getValue() === '') {
      invFile.getRange(firstRow - 1, 7).copyTo(invFile.getRange(firstRow - 1, remarkCol), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
      invFile.getRange(firstRow - 1, remarkCol).setValue('Remark');
    }
    invFile.getRange(firstRow, remarkCol, 200).clearContent();
    for (var x = 0; x < split.fresh.length; x++) {
      invFile.getRange(firstRow + x, remarkCol).setValue(split.fresh[x].remark || '');
    }
    invFile.getRange(firstRow, remarkCol, split.fresh.length, 1)
           .setBorder(true, true, true, true, true, true);

    for (var m = 0; m < split.fresh.length; m++) {
      var o = split.fresh[m];
      invoiceSheet.appendRow([
        o.orderId, o.timestampOrder, o.fleet, o.from, o.to,
        o.towingTug, o.planMovement, invoiceNo, timestampInvoice, sheetLink, o.remark || ''
      ]);
    }

    base.reason = null;
    base.invoiceNo = invoiceNo;
    base.timestampInvoice = timestampInvoice;
    base.sheetLink = sheetLink;
    return svcOk(base);
  });
}

function svcGenInvoiceCancel(dateStr) {
  dateStr = cleanText(dateStr).replace(/\s+/g, '');
  if (!dateStr) return svcFail('INVALID_FORMAT', 'Gunakan format tanggal DD/MM/YYYY.');
  if (!isValidDateFormat(dateStr)) return svcFail('INVALID_DATE', 'Format tanggal harus DD/MM/YYYY.');

  var targetDate = parseDateOnly(dateStr);
  if (isNaN(targetDate.getTime())) return svcFail('INVALID_DATE', 'Format tanggal harus DD/MM/YYYY.');

  return withScriptLock(function() {
    var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    var cancelSheet = ss.getSheetByName(SHEET_CANCEL_ORDER);
    var base = { type: 'CANCEL', dateStr: dateStr };

    if (cancelSheet.getLastRow() <= 1) {
      base.reason = 'NO_DATA';
      return svcOk(base);
    }

    var allData = cancelSheet.getDataRange().getValues();
    var deletedIds = deletedOrderIds();
    var headers = allData[0];
    var orderIdIndex = headers.indexOf("Order ID");
    var timestampOrderIndex = headers.indexOf("Timestamp Order");
    var fleetIndex = headers.indexOf("Fleet");
    var fromIndex = headers.indexOf("From");
    var toIndex = headers.indexOf("To");
    var tugIndex = headers.indexOf("Towing Tug");
    var planIndex = headers.indexOf("Plan Movement");
    var cancelIdIndex = headers.indexOf("Cancel ID");
    var timestampCancelIndex = headers.indexOf("Timestamp Cancel");
    var remarkIndex = headers.indexOf("Remark");

    if (timestampCancelIndex === -1) {
      return svcFail('MISSING_COLUMN', 'Kolom "Timestamp Cancel" tidak ditemukan di sheet CancelOrder.');
    }

    var rows = [];
    for (var i = 1; i < allData.length; i++) {
      var tsCancel = allData[i][timestampCancelIndex];
      if (deletedIds[allData[i][orderIdIndex]]) continue; // order dihapus
      if (tsCancel instanceof Date && isSameDay(tsCancel, targetDate)) {
        rows.push({
          orderId: allData[i][orderIdIndex],
          timestampOrder: allData[i][timestampOrderIndex],
          fleet: allData[i][fleetIndex],
          from: allData[i][fromIndex],
          to: allData[i][toIndex],
          towingTug: allData[i][tugIndex],
          planMovement: allData[i][planIndex],
          cancelId: allData[i][cancelIdIndex],
          timestampCancel: tsCancel,
          remark: allData[i][remarkIndex]
        });
      }
    }

    if (rows.length === 0) {
      base.reason = 'NO_ROWS';
      return svcOk(base);
    }

    var invoiceSheet = ss.getSheetByName(SHEET_INVOICE_CANCEL);
    if (!invoiceSheet) {
      invoiceSheet = ss.insertSheet(SHEET_INVOICE_CANCEL);
      invoiceSheet.appendRow([
        'Order ID','Timestamp Order','Fleet','From','To',
        'Towing Tug','Plan Movement','Cancel ID','Timestamp Cancel',
        'Remark','Invoice Cancel Order No','Timestamp Invoice Cancel Order','File'
      ]);
    }

    var split = splitNewRows(invoiceSheet, rows);
    base.total = rows.length;
    base.processed = split.fresh.length;
    base.skipped = split.skipped.length;

    if (split.fresh.length === 0) {
      base.reason = 'ALL_PROCESSED';
      return svcOk(base);
    }

    var invoiceNo = generateInvoiceCancelNo(dateStr);
    var timestampInvoice = new Date();
    var sheetLink = createInvoiceSheet(invoiceNo, targetDate, split.fresh, 'CANCEL');

    // Isi kolom H (Remark) di file invoice
    var templateSheet = SpreadsheetApp.openByUrl(sheetLink).getSheets()[0];
    var startRow = 11;
    var remarkColumn = 8;
    templateSheet.getRange(startRow, remarkColumn, 200).clearContent();
    for (var x = 0; x < split.fresh.length; x++) {
      templateSheet.getRange(startRow + x, remarkColumn).setValue(split.fresh[x].remark);
    }
    templateSheet.getRange(startRow, remarkColumn, split.fresh.length, 1)
                 .setBorder(true, true, true, true, true, true);

    for (var m = 0; m < split.fresh.length; m++) {
      var c = split.fresh[m];
      invoiceSheet.appendRow([
        c.orderId, c.timestampOrder, c.fleet, c.from, c.to,
        c.towingTug, c.planMovement, c.cancelId, c.timestampCancel,
        c.remark, invoiceNo, timestampInvoice, sheetLink
      ]);
    }

    base.reason = null;
    base.invoiceNo = invoiceNo;
    base.timestampInvoice = timestampInvoice;
    base.sheetLink = sheetLink;
    return svcOk(base);
  });
}

// Memisahkan baris yang Order ID-nya belum ada di sheet invoice.
function splitNewRows(invoiceSheet, rows) {
  var existing = {};
  var lastRow = invoiceSheet.getLastRow();
  if (lastRow > 1) {
    var ids = invoiceSheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var j = 0; j < ids.length; j++) existing[ids[j][0]] = true;
  }
  var fresh = [];
  var skipped = [];
  for (var k = 0; k < rows.length; k++) {
    if (existing[rows[k].orderId]) skipped.push(rows[k].orderId);
    else fresh.push(rows[k]);
  }
  return { fresh: fresh, skipped: skipped };
}
