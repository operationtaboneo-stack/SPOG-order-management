// ============================================================================
// AUTH WEB APP: username + password, sesi berbasis token, peran
// ============================================================================
// Sheet "Users": Username | PasswordHash | Salt | Role | Nama | Aktif | LastLogin
// Password tidak pernah disimpan apa adanya; yang disimpan hash SHA-256
// berulang dengan salt acak per user.
// ============================================================================

const SHEET_USERS = 'Users';
const USERS_HEADERS = ['Username', 'PasswordHash', 'Salt', 'Role', 'Nama', 'Aktif', 'LastLogin'];

const ROLE_ADMIN = 'ADMIN';
const ROLE_TERMINAL = 'TERMINAL';
const ROLE_AGENT = 'AGENT';
const VALID_ROLES = ['ADMIN', 'TERMINAL', 'AGENT'];

const SESSION_TTL_SECONDS = 6 * 60 * 60;   // 6 jam
const LOGIN_MAX_FAILS = 5;
const LOGIN_LOCK_SECONDS = 15 * 60;        // 15 menit
const PASSWORD_MIN_LENGTH = 8;
const HASH_ROUNDS = 300;

function authError(code, message) {
  var e = new Error(message);
  e.code = code;
  return e;
}

function getUsersSheet() {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sheet = ss.getSheetByName(SHEET_USERS);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_USERS);
    sheet.appendRow(USERS_HEADERS);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function normalizeUsername(username) {
  return cleanText(username).toLowerCase();
}

function hashPassword(salt, password) {
  var value = salt + '|' + password;
  for (var i = 0; i < HASH_ROUNDS; i++) {
    var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8);
    value = Utilities.base64Encode(bytes);
  }
  return value;
}

function newSalt() {
  return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
}

// Mengembalikan { row, username, hash, salt, role, nama, aktif } atau null.
function findUser(username) {
  var u = normalizeUsername(username);
  if (!u) return null;
  var sheet = getUsersSheet();
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) return null;
  var rows = sheet.getRange(2, 1, lastRow - 1, USERS_HEADERS.length).getValues();
  for (var i = 0; i < rows.length; i++) {
    if (normalizeUsername(rows[i][0]) === u) {
      return {
        row: i + 2,
        username: u,
        hash: rows[i][1],
        salt: rows[i][2],
        role: rows[i][3],
        nama: rows[i][4] || u,
        aktif: rows[i][5] === true || rows[i][5] === 'TRUE',
        lastLogin: rows[i][6]
      };
    }
  }
  return null;
}

// ============================================================================
// LOGIN / LOGOUT / SESI
// ============================================================================

function webLogin(username, password) {
  try {
    var u = normalizeUsername(username);
    var cache = CacheService.getScriptCache();
    var failKey = 'loginfail_' + u;
    var fails = parseInt(cache.get(failKey) || '0', 10);

    if (fails >= LOGIN_MAX_FAILS) {
      return { ok: false, code: 'LOCKED', message: 'Terlalu banyak percobaan gagal. Coba lagi dalam 15 menit.' };
    }

    var user = findUser(u);
    var valid = user && user.aktif && user.salt && hashPassword(user.salt, password || '') === user.hash;

    if (!valid) {
      cache.put(failKey, String(fails + 1), LOGIN_LOCK_SECONDS);
      return { ok: false, code: 'INVALID_LOGIN', message: 'Username atau password salah, atau akun tidak aktif.' };
    }

    cache.remove(failKey);

    var token = Utilities.getUuid() + Utilities.getUuid();
    var session = { username: user.username, role: user.role, nama: user.nama, issuedAt: Date.now() };
    cache.put('sess_' + token, JSON.stringify(session), SESSION_TTL_SECONDS);

    getUsersSheet().getRange(user.row, 7).setValue(new Date());

    return { ok: true, data: { token: token, user: publicUser(session) } };
  } catch (e) {
    Logger.log('ERROR in webLogin: ' + e.toString());
    return { ok: false, code: 'ERROR', message: 'Terjadi error saat login.' };
  }
}

function webLogout(token) {
  if (token) CacheService.getScriptCache().remove('sess_' + token);
  return { ok: true, data: {} };
}

function webWhoAmI(token) {
  try {
    return { ok: true, data: { user: publicUser(requireRole(token, VALID_ROLES)) } };
  } catch (e) {
    return { ok: false, code: e.code || 'ERROR', message: e.message };
  }
}

function publicUser(session) {
  return { username: session.username, role: session.role, nama: session.nama };
}

// Lempar error jika token tidak valid atau peran tidak diizinkan.
// Mengembalikan objek sesi { username, role, nama }.
function requireRole(token, allowedRoles) {
  if (!token) throw authError('UNAUTHENTICATED', 'Silakan login terlebih dahulu.');

  var cache = CacheService.getScriptCache();
  var raw = cache.get('sess_' + token);
  if (!raw) throw authError('UNAUTHENTICATED', 'Sesi habis. Silakan login ulang.');

  var session = JSON.parse(raw);

  // Sesi dicabut jika user dinonaktifkan / password direset setelah login
  var revokedAt = parseInt(cache.get('revoked_' + session.username) || '0', 10);
  if (revokedAt && session.issuedAt <= revokedAt) {
    cache.remove('sess_' + token);
    throw authError('UNAUTHENTICATED', 'Sesi tidak berlaku lagi. Silakan login ulang.');
  }

  if (allowedRoles.indexOf(session.role) === -1) {
    throw authError('FORBIDDEN', 'Anda tidak memiliki izin untuk aksi ini.');
  }

  // Perpanjang sesi selama masih aktif dipakai
  cache.put('sess_' + token, raw, SESSION_TTL_SECONDS);
  return session;
}

function revokeSessions(username) {
  // Disimpan 6 jam (= umur sesi maksimum)
  CacheService.getScriptCache().put('revoked_' + normalizeUsername(username), String(Date.now()), SESSION_TTL_SECONDS);
}

// ============================================================================
// MANAJEMEN USER (dipanggil dari WebApp.gs dengan peran ADMIN)
// ============================================================================

function listUsersData() {
  var sheet = getUsersSheet();
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];
  var rows = sheet.getRange(2, 1, lastRow - 1, USERS_HEADERS.length).getValues();
  return rows.filter(function(r) { return r[0] !== ''; }).map(function(r) {
    return {
      username: normalizeUsername(r[0]),
      role: r[3],
      nama: r[4],
      aktif: r[5] === true || r[5] === 'TRUE',
      lastLogin: r[6]
    };
  });
}

function validatePassword(password) {
  if (!password || password.length < PASSWORD_MIN_LENGTH) {
    return 'Password minimal ' + PASSWORD_MIN_LENGTH + ' karakter.';
  }
  return null;
}

// payload: { username, nama, role, password (wajib untuk user baru), isNew }
function saveUserData(payload) {
  var username = normalizeUsername(payload.username);
  var nama = cleanText(payload.nama);
  var role = cleanText(payload.role).toUpperCase();

  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    return svcFail('INVALID_USERNAME', 'Username 3-32 karakter: huruf kecil, angka, titik, garis bawah, atau strip.');
  }
  if (VALID_ROLES.indexOf(role) === -1) {
    return svcFail('INVALID_ROLE', 'Peran tidak valid.');
  }
  if (!nama) nama = username;

  return withScriptLock(function() {
    var sheet = getUsersSheet();
    var existing = findUser(username);

    if (payload.isNew) {
      if (existing) return svcFail('USERNAME_TAKEN', 'Username sudah dipakai.');
      var pwError = validatePassword(payload.password);
      if (pwError) return svcFail('WEAK_PASSWORD', pwError);
      var salt = newSalt();
      sheet.appendRow([username, hashPassword(salt, payload.password), salt, role, nama, true, '']);
      return svcOk({ username: username });
    }

    if (!existing) return svcFail('NOT_FOUND', 'User tidak ditemukan.');
    if (existing.role !== role) revokeSessions(username);
    sheet.getRange(existing.row, 4, 1, 2).setValues([[role, nama]]);
    return svcOk({ username: username });
  });
}

function resetPasswordData(username, newPassword) {
  var pwError = validatePassword(newPassword);
  if (pwError) return svcFail('WEAK_PASSWORD', pwError);

  return withScriptLock(function() {
    var user = findUser(username);
    if (!user) return svcFail('NOT_FOUND', 'User tidak ditemukan.');
    var salt = newSalt();
    getUsersSheet().getRange(user.row, 2, 1, 2).setValues([[hashPassword(salt, newPassword), salt]]);
    revokeSessions(user.username);
    return svcOk({ username: user.username });
  });
}

function setUserActiveData(username, active) {
  return withScriptLock(function() {
    var user = findUser(username);
    if (!user) return svcFail('NOT_FOUND', 'User tidak ditemukan.');
    getUsersSheet().getRange(user.row, 6).setValue(!!active);
    if (!active) revokeSessions(user.username);
    return svcOk({ username: user.username, aktif: !!active });
  });
}

function changeOwnPasswordData(username, oldPassword, newPassword) {
  var user = findUser(username);
  if (!user || hashPassword(user.salt, oldPassword || '') !== user.hash) {
    return svcFail('INVALID_PASSWORD', 'Password lama salah.');
  }
  return resetPasswordData(username, newPassword);
}

// ============================================================================
// BOOTSTRAP: jalankan SEKALI dari editor Apps Script
// ============================================================================
// Membuat user "admin" dengan password acak. Password tampil di Execution log.
// Setelah login, segera ganti password lewat menu "Akun" di web.

function setupAdminUser() {
  var users = listUsersData();
  var hasAdmin = users.some(function(u) { return u.role === ROLE_ADMIN && u.aktif; });
  if (hasAdmin) {
    Logger.log('Sudah ada user ADMIN aktif. Tidak ada yang dibuat.');
    return;
  }

  var password = Utilities.getUuid().replace(/-/g, '').substring(0, 12);
  var res = saveUserData({ username: 'admin', nama: 'Administrator', role: ROLE_ADMIN, password: password, isNew: true });

  if (res.ok) {
    Logger.log('User ADMIN dibuat.');
    Logger.log('  Username : admin');
    Logger.log('  Password : ' + password);
    Logger.log('Segera login dan ganti password lewat menu Akun.');
  } else {
    Logger.log('Gagal membuat admin: ' + res.message);
  }
}
