// ============================================================================
// API JSON untuk frontend di GitHub Pages (satu pintu: doPost)
// ============================================================================
// Deployment ini dipakai bersama oleh webhook Telegram dan web app, jadi doPost
// membedakan keduanya dari isi body:
//   - body JSON berisi field "fn" (string)  -> permintaan API web
//   - selain itu                            -> update Telegram (perilaku lama)
//
// Format permintaan API : { fn: 'apiXxx', args: [...], token: '...' }
// Format respons        : { ok: true, data } | { ok: false, code, message }
//
// Hanya fungsi di API_WHITELIST yang bisa dipanggil. Token dan peran tetap
// diperiksa DI DALAM setiap fungsi api* (apiCall -> requireRole di Auth.gs);
// peran tidak pernah diambil dari klien.
// ============================================================================

// token: true  -> fungsi dipanggil sebagai fn(token, ...args)
// token: false -> fungsi dipanggil sebagai fn(...args)
const API_WHITELIST = {
  // Sesi
  apiLogin: { token: false },
  apiLogout: { token: true },
  apiWhoAmI: { token: true },
  apiChangePassword: { token: true },
  // Data
  apiBootstrap: { token: true },
  // Input data
  apiCreateOrder: { token: true },
  apiEditOrder: { token: true },
  apiAcceptOrder: { token: true },
  apiCompleteOrder: { token: true },
  apiEditComplete: { token: true },
  apiCancelOrder: { token: true },
  apiAcceptCancel: { token: true },
  apiDeleteOrder: { token: true },
  apiRestoreOrder: { token: true },
  apiGenInvoice: { token: true },
  apiInvoiceDetail: { token: true },
  // Publik: verifikasi QR invoice (tanpa login, data terbatas)
  apiVerifyInvoice: { token: false },
  // SPOG + Cek Order
  apiOrderShare: { token: true },
  apiSpogFile: { token: true },
  apiCheckOrder: { token: false },
  apiCheckSpog: { token: false },
  // Manajemen user (ADMIN)
  apiSaveUser: { token: true },
  apiResetPassword: { token: true },
  apiSetUserActive: { token: true }
};

// Peta nama -> fungsi ditulis eksplisit (bukan lewat this[fn]) supaya tidak ada
// fungsi global lain yang bisa ikut terpanggil.
function apiFunctions() {
  return {
    apiLogin: apiLogin,
    apiLogout: apiLogout,
    apiWhoAmI: apiWhoAmI,
    apiChangePassword: apiChangePassword,
    apiBootstrap: apiBootstrap,
    apiCreateOrder: apiCreateOrder,
    apiEditOrder: apiEditOrder,
    apiAcceptOrder: apiAcceptOrder,
    apiCompleteOrder: apiCompleteOrder,
    apiEditComplete: apiEditComplete,
    apiCancelOrder: apiCancelOrder,
    apiAcceptCancel: apiAcceptCancel,
    apiDeleteOrder: apiDeleteOrder,
    apiRestoreOrder: apiRestoreOrder,
    apiGenInvoice: apiGenInvoice,
    apiInvoiceDetail: apiInvoiceDetail,
    apiVerifyInvoice: apiVerifyInvoice,
    apiOrderShare: apiOrderShare,
    apiSpogFile: apiSpogFile,
    apiCheckOrder: apiCheckOrder,
    apiCheckSpog: apiCheckSpog,
    apiSaveUser: apiSaveUser,
    apiResetPassword: apiResetPassword,
    apiSetUserActive: apiSetUserActive
  };
}

function doPost(e) {
  var body = null;
  try {
    body = JSON.parse(e && e.postData && e.postData.contents);
  } catch (err) {
    body = null;
  }

  if (body && typeof body === 'object' && typeof body.fn === 'string') {
    return jsonResponse(handleApiRequest(body));
  }

  // Bukan permintaan API: proses sebagai update Telegram, persis seperti dulu.
  return handleTelegramUpdate(e);
}

function handleApiRequest(body) {
  try {
    var fnName = body.fn;
    if (!Object.prototype.hasOwnProperty.call(API_WHITELIST, fnName)) {
      return { ok: false, code: 'UNKNOWN_FN', message: 'Fungsi tidak dikenal: ' + fnName };
    }
    var args = Array.isArray(body.args) ? body.args : [];
    var fn = apiFunctions()[fnName];
    var callArgs = API_WHITELIST[fnName].token
      ? [typeof body.token === 'string' ? body.token : null].concat(args)
      : args;
    var res = fn.apply(null, callArgs);
    return toClient(res || { ok: false, code: 'ERROR', message: 'Respons kosong dari server.' });
  } catch (err) {
    Logger.log('API DISPATCH ERROR: ' + err.toString() + '\n' + (err.stack || ''));
    return { ok: false, code: 'ERROR', message: 'Terjadi error di server: ' + err.message };
  }
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
