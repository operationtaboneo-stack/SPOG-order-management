// ============================================================================
// KONFIGURASI DASAR
// ============================================================================

const SPREADSHEET_ID = '1zvA8r0SvJZl3BEb1gVYkgVIPiSYhwTxKBFb2Y-cJAZo';
// Token bot disimpan di Script Properties (Project Settings > Script properties > BOT_TOKEN),
// bukan di kode, karena repo GitHub bersifat publik.
const BOT_TOKEN = PropertiesService.getScriptProperties().getProperty('BOT_TOKEN') || '';
const BOT_HANDLE = '@SPOG_Terminal_bot';
const TELEGRAM_API_URL = `https://api.telegram.org/bot${BOT_TOKEN}`;
const DRIVE_FOLDER_ID = '16Nf5PrSvuQwWcngkYmLu-2raTQMuvQTd';

// Grup Telegram tujuan invoice harian & notifikasi input dari Web App
const TELEGRAM_GROUP_CHAT_ID = -1003741058969;

// ============================================================================
// USER AUTHORIZATION
// ============================================================================
// Daftar User ID yang diizinkan untuk perintah /Order dan /Cancel
// Cara mendapatkan User ID:
// 1. User kirim message apapun ke bot
// 2. Cek Executions log di Google Apps Script
// 3. Lihat nilai "User ID: xxxxx" di log
// 4. Atau gunakan @userinfobot di Telegram

const AUTHORIZED_USER_IDS = [
  8043083597, // Operation Terminal
  887799952, // Fedra
  // Tambahkan User ID yang diizinkan di sini
  // Contoh:
  // 123456789,
  // 987654321,
];

// Alternatif: Gunakan username (kurang reliable)
const AUTHORIZED_USERNAMES = [
  // Contoh:
  // 'username1',
  // 'username2',
];

// Nama sheet
const SHEET_ORDER = 'Order';
const SHEET_ACCEPT_ORDER = 'AcceptOrder';
const SHEET_COMPLETE = 'Complete';
const SHEET_CANCEL_ORDER = 'CancelOrder';
const SHEET_ACCEPT_CANCEL_ORDER = 'AcceptCancelOrder';
const SHEET_INVOICE_ORDER = 'InvoiceOrder';
const SHEET_INVOICE_CANCEL = 'InvoiceCancel';

// Template ID untuk invoice
const INVOICE_ORDER_TEMPLATE_ID = '1II_XR0zC4lYJ71Imi68DZu5tsqjAxN07oCUCEEYdNso';
const INVOICE_CANCEL_TEMPLATE_ID = '1DdgSivH2DPk00JPc-JxZ3xOmhoIeq3irEs-kzzmoruM';

// Folder ID untuk menyimpan invoice
const INVOICE_ORDER_FOLDER_ID = '1pLZI1R0SyFemcQ-FLp9ZNLoSlzx5MGvf';
const INVOICE_CANCEL_FOLDER_ID = '1HKjZPol3mRbtcBlW667ceg7l91IIErMi';

// Fixed values untuk invoice header
const INVOICE_TO = 'Agent Katimuri';
const INVOICE_ORDER_BY = 'Maritim Barito Perkasa - Operation - Terminal Section';
const INVOICE_JABATAN = 'Port Captain';

// Daftar status yang valid
const VALID_ACCEPT_ORDER_STATUS = ['YES'];
const VALID_ACCEPT_CANCEL_STATUS = ['YES'];
const VALID_ORDER_STATUS = ['ISSUED'];

// ============================================================================
// AUTHORIZATION FUNCTIONS
// ============================================================================

function escapeMarkdown(text) {
  // Escape special Markdown characters to prevent parsing errors
  if (!text) return '';
  return text.toString()
    .replace(/\\/g, '\\\\')
    .replace(/\*/g, '\\*')
    .replace(/_/g, '\\_')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/~/g, '\\~')
    .replace(/`/g, '\\`')
    .replace(/>/g, '\\>')
    .replace(/#/g, '\\#')
    .replace(/\+/g, '\\+')
    .replace(/-/g, '\\-')
    .replace(/=/g, '\\=')
    .replace(/\|/g, '\\|')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/\./g, '\\.')
    .replace(/!/g, '\\!');
}

function isUserAuthorized(user, command) {
  // Commands yang memerlukan authorization
  var restrictedCommands = ['/Order', '/Cancel'];
  
  // Jika bukan restricted command, izinkan semua user
  var isRestricted = false;
  for (var i = 0; i < restrictedCommands.length; i++) {
    if (command.startsWith(restrictedCommands[i])) {
      isRestricted = true;
      break;
    }
  }
  
  if (!isRestricted) {
    return true;
  }
  
  // Jika tidak ada authorization list, izinkan semua user
  if (AUTHORIZED_USER_IDS.length === 0 && AUTHORIZED_USERNAMES.length === 0) {
    Logger.log('WARNING: No authorized users configured. All users are allowed.');
    return true;
  }
  
  var userId = user.id;
  var username = user.username;
  
  Logger.log('Checking authorization:');
  Logger.log('  User ID: ' + userId);
  Logger.log('  Username: ' + (username || 'N/A'));
  Logger.log('  Command: ' + command);
  
  // Cek berdasarkan User ID
  if (AUTHORIZED_USER_IDS.length > 0) {
    for (var j = 0; j < AUTHORIZED_USER_IDS.length; j++) {
      if (AUTHORIZED_USER_IDS[j] === userId) {
        Logger.log('User AUTHORIZED by User ID');
        return true;
      }
    }
  }
  
  // Cek berdasarkan username
  if (AUTHORIZED_USERNAMES.length > 0 && username) {
    for (var k = 0; k < AUTHORIZED_USERNAMES.length; k++) {
      if (AUTHORIZED_USERNAMES[k] === username) {
        Logger.log('User AUTHORIZED by username');
        return true;
      }
    }
  }
  
  Logger.log('User NOT AUTHORIZED');
  return false;
}

function sendUnauthorizedMessage(chatId, user, command) {
  var username = user.username;
  var firstName = user.first_name || '';
  var name = username ? '@' + username : firstName;
  
  var msg = '🚫 *AKSES DITOLAK*\n';
  msg += '━━━━━━━━━━━━━━━━━━━━━\n\n';
  msg += 'Maaf ' + name + ', Anda tidak memiliki izin untuk menggunakan perintah `' + command + '`\n\n';
  msg += '⚠️ Perintah ini hanya dapat digunakan oleh:\n';
  msg += '• Terminal Operations Staff\n';
  msg += '• Authorized Personnel\n\n';
  msg += '💡 Jika Anda merasa ini adalah kesalahan, hubungi administrator untuk mendapatkan akses.\n\n';
  msg += '📋 *Info User:*\n';
  msg += 'User ID: `' + user.id + '`\n';
  if (username) {
    msg += 'Username: @' + username + '\n';
  }
  msg += '\n_Berikan User ID Anda kepada administrator untuk meminta akses._';
  
  sendMessage(chatId, msg);
}

// ============================================================================
// MAIN WEBHOOK HANDLER (Telegram) - dipanggil dari doPost di Api.gs
// ============================================================================

function handleTelegramUpdate(e) {
  try {
    var params = JSON.parse(e.postData.contents);
    var message = params.message;
    
    if (!message) {
      Logger.log('No message in request');
      return;
    }
    
    var chatId = message.chat.id;
    var user = message.from; // User info
    var text = message.caption || message.text || '';
    text = text.trim();
    var document = message.document;
    
    Logger.log('========================================');
    Logger.log('NEW REQUEST RECEIVED');
    Logger.log('Chat ID: ' + chatId);
    Logger.log('User ID: ' + user.id);
    Logger.log('Username: ' + (user.username || 'N/A'));
    Logger.log('User Name: ' + (user.first_name || '') + ' ' + (user.last_name || ''));
    Logger.log('Message text: "' + text + '"');
    Logger.log('Caption: "' + (message.caption || 'N/A') + '"');
    Logger.log('Has document: ' + (document ? 'YES - ' + document.file_name : 'NO'));
    Logger.log('========================================');
    
    // Route ke handler yang sesuai
    // PENTING: Cek command yang lebih spesifik dulu!
    
    // Cek apakah ada dokumen (untuk /Complete dengan attachment)
    // PENTING: /Editcomplete dicek DULU sebelum /Complete agar tidak salah routing
    if (text.startsWith('/Editcomplete')) {
      Logger.log('>>> ROUTING TO: handleEditCompleteCommand');
      if (document) {
        handleEditCompleteCommand(chatId, text, document);
      } else {
        handleEditCompleteCommand(chatId, text, null);
      }
    } else if (document && text.startsWith('/Complete')) {
      Logger.log('>>> ROUTING TO: handleCompleteWithAttachment');
      handleCompleteWithAttachment(chatId, text, document);
    } else if (!text) {
      Logger.log('No text/command in message');
      return;
    } else if (text === '/Format') {
      Logger.log('>>> ROUTING TO: handleFormatCommand');
      handleFormatCommand(chatId);
    } else if (text.startsWith('/GenInvCancel')) {
      Logger.log('>>> ROUTING TO: handleGenInvCancelCommand');
      handleGenInvCancelCommand(chatId, text);
    } else if (text.startsWith('/GenInvOrder')) {
      Logger.log('>>> ROUTING TO: handleGenInvOrderCommand');
      handleGenInvOrderCommand(chatId, text);
    } else if (text.startsWith('/Pengajuan')) {
      Logger.log('>>> ROUTING TO: handlePengajuanCommand');
      handlePengajuanCommand(chatId, text);
    } else if (text.startsWith('/ResumeOrderBulan')) {
      Logger.log('>>> ROUTING TO: handleResumeOrderBulanCommand');
      handleResumeOrderBulanCommand(chatId, text);
    } else if (text.startsWith('/ResumeDurasiBulan')) {
      Logger.log('>>> ROUTING TO: handleResumeDurasiBulanCommand');
      handleResumeDurasiBulanCommand(chatId, text);
    } else if (text.startsWith('/AccCancel')) {
      Logger.log('>>> ROUTING TO: handleAccCancelCommand');
      handleAccCancelCommand(chatId, text);
    } else if (text.startsWith('/Cancel')) {
      // CEK AUTHORIZATION untuk /Cancel
      if (!isUserAuthorized(user, '/Cancel')) {
        Logger.log('>>> USER NOT AUTHORIZED for /Cancel');
        sendUnauthorizedMessage(chatId, user, '/Cancel');
        return;
      }
      Logger.log('>>> ROUTING TO: handleCancelCommand');
      handleCancelCommand(chatId, text);
    } else if (text.startsWith('/Complete')) {
      Logger.log('>>> ROUTING TO: handleCompleteCommand');
      handleCompleteCommand(chatId, text);
    } else if (text.startsWith('/AccOrder')) {
      Logger.log('>>> ROUTING TO: handleAccOrderCommand');
      handleAccOrderCommand(chatId, text);
    } else if (text.startsWith('/Order')) {
      // CEK AUTHORIZATION untuk /Order
      if (!isUserAuthorized(user, '/Order')) {
        Logger.log('>>> USER NOT AUTHORIZED for /Order');
        sendUnauthorizedMessage(chatId, user, '/Order');
        return;
      }
      Logger.log('>>> ROUTING TO: handleOrderCommand');
      handleOrderCommand(chatId, text);
    } else {
      Logger.log('>>> UNKNOWN COMMAND');
      sendMessage(chatId, '❌ Format perintah salah. Gunakan /Format untuk melihat panduan.');
    }
  } catch (error) {
    Logger.log('========================================');
    Logger.log('CRITICAL ERROR in doPost: ' + error.toString());
    Logger.log('Error stack: ' + error.stack);
    Logger.log('========================================');
    
    // Send error to user if we have chatId
    if (message && message.chat && message.chat.id) {
      sendMessage(message.chat.id, '❌ Terjadi error dalam memproses perintah. Silakan coba lagi.');
    }
  }
}

// ============================================================================
// COMMAND HANDLERS (Telegram)
// ============================================================================
// Handler hanya: parsing teks Telegram -> panggil service (Service.gs) ->
// format pesan -> sendMessage. Logika bisnis ada di Service.gs supaya sama
// persis dengan yang dipakai Web App.

var MSG_INVALID_DATA = '❌ *DATA TIDAK VALID*\n\nPastikan semua field yang diperlukan terisi dengan benar.\n\n💡 Gunakan /Format untuk melihat panduan.';
var MSG_INVALID_DATETIME = '⚠️ *FORMAT TANGGAL TIDAK VALID*\n\nFormat yang benar:\nDD/MM/YYYY HH:MM\n\nContoh: 15/03/2025 08:30';
var MSG_INVALID_ISSUED_DATE = '⚠️ *FORMAT ISSUED DATE TIDAK VALID*\n\nFormat yang benar:\nDD/MM/YYYY HH:MM\n\nContoh: 15/03/2025 08:30';

function msgOrderNotFound(orderId) {
  return `❌ *ORDER ID TIDAK DITEMUKAN*\n\nOrder ID \`${orderId}\` tidak ditemukan di sheet Order.\n\n💡 Pastikan Order ID sudah benar.`;
}

// ---------------------------------------------------------------------------
// Pembuat pesan konfirmasi (dipakai juga untuk notifikasi dari Web App)
// ---------------------------------------------------------------------------

function msgOrderSaved(data) {
  var confirmMsg = `✅ *DATA BERHASIL DISIMPAN*\n`;
  confirmMsg += `━━━━━━━━━━━━━━━━━━━━━\n\n`;
  confirmMsg += `📋 *Order ID:* \`${data.orderId}\`\n\n`;
  confirmMsg += `📊 *DETAIL ORDER:*\n`;
  confirmMsg += `━━━━━━━━━━━━━━━━━━━━━\n`;
  confirmMsg += `🚢 *Fleet:* ${data.fleet}\n`;
  confirmMsg += `📍 *From:* ${data.from}\n`;
  confirmMsg += `📍 *To:* ${data.to}\n`;
  confirmMsg += `🚤 *Towing Tug:* ${data.towingTug}\n`;
  confirmMsg += `📅 *Plan Movement:*\n   ${formatDateTimeForDisplay(data.planMovement)}\n`;
  confirmMsg += `📝 *Remark:* ${escapeMarkdown(data.remark || '')}\n`;
  confirmMsg += `🕐 *Timestamp Order:*\n   ${formatDateTimeForDisplay(data.timestampOrder)}`;
  return confirmMsg;
}

function msgAcceptOrderSaved(data) {
  var confirmMsg = `✅ *DATA BERHASIL DISIMPAN*\n`;
  confirmMsg += `━━━━━━━━━━━━━━━━━━━━━\n\n`;
  confirmMsg += `📋 *Order ID:* \`${data.orderId}\`\n`;
  confirmMsg += `✔️ *Accept Order ID:* \`${data.acceptOrderId}\`\n\n`;
  confirmMsg += `📊 *DETAIL ACCEPT ORDER:*\n`;
  confirmMsg += `━━━━━━━━━━━━━━━━━━━━━\n`;
  confirmMsg += `🚢 *Fleet:* ${data.fleet}\n`;
  confirmMsg += `📍 *From:* ${data.from}\n`;
  confirmMsg += `📍 *To:* ${data.to}\n`;
  confirmMsg += `🚤 *Towing Tug:* ${data.towingTug}\n`;
  confirmMsg += `📅 *Plan Movement:*\n   ${formatDateTimeForDisplay(data.planMovement)}\n`;
  confirmMsg += `🕐 *Timestamp Order:*\n   ${formatDateTimeForDisplay(data.timestampOrder)}\n`;
  confirmMsg += `✅ *Accept Order Status:* ${data.acceptOrderStatus}\n`;
  confirmMsg += `🕐 *Timestamp Accept Order:*\n   ${formatDateTimeForDisplay(data.timestampAcceptOrder)}`;
  return confirmMsg;
}

// fileInfo: { name, sizeBytes }
function msgCompleteSaved(data, fileInfo) {
  var confirmMsg = '✅ *DATA BERHASIL DISIMPAN*\n';
  confirmMsg += '━━━━━━━━━━━━━━━━━━━━━\n\n';
  confirmMsg += '📋 *Order ID:* `' + data.orderId + '`\n';
  confirmMsg += '📝 *Complete ID:* `' + data.completeId + '`\n\n';
  confirmMsg += '📊 *DETAIL COMPLETE:*\n';
  confirmMsg += '━━━━━━━━━━━━━━━━━━━━━\n';
  confirmMsg += '🚢 *Fleet:* ' + escapeMarkdown(data.fleet) + '\n';
  confirmMsg += '📍 *From:* ' + escapeMarkdown(data.from) + '\n';
  confirmMsg += '📍 *To:* ' + escapeMarkdown(data.to) + '\n';
  confirmMsg += '🚤 *Towing Tug:* ' + escapeMarkdown(data.towingTug) + '\n';
  confirmMsg += '📅 *Plan Movement:*\n   ' + formatDateTimeForDisplay(data.planMovement) + '\n';
  confirmMsg += '🕐 *Timestamp Order:*\n   ' + formatDateTimeForDisplay(data.timestampOrder) + '\n';
  confirmMsg += '✅ *Order Status:* ' + data.orderStatus + '\n';
  confirmMsg += '📅 *Issued Date:*\n   ' + formatDateTimeForDisplay(data.issuedDate) + '\n';
  confirmMsg += '🕐 *Timestamp Complete:*\n   ' + formatDateTimeForDisplay(data.timestampComplete) + '\n';
  confirmMsg += '⏱️ *Durasi:* ' + data.duration + '\n';

  if (data.remark) {
    confirmMsg += '📝 *Remark:* ' + escapeMarkdown(data.remark) + '\n';
  }

  confirmMsg += '📄 *File asli:* ' + escapeMarkdown(fileInfo.name) + '\n';
  confirmMsg += '💾 *Disimpan sebagai:* ' + escapeMarkdown(data.savedFileName) + '\n';
  confirmMsg += '📦 *Size:* ' + (fileInfo.sizeBytes / 1024).toFixed(2) + ' KB\n';
  confirmMsg += '🔗 *Link:* ' + data.file + '\n\n';
  confirmMsg += '✅ File SPOG telah tersimpan di Google Drive';
  return confirmMsg;
}

function msgEditCompleteSaved(r) {
  var confirmMsg = '✅ *DATA BERHASIL DIREVISI*\n';
  confirmMsg += '━━━━━━━━━━━━━━━━━━━━━\n\n';
  confirmMsg += '📋 *Order ID:* `' + r.orderId + '`\n';
  confirmMsg += '📝 *Complete ID:* `' + r.completeId + '`\n\n';
  confirmMsg += '🔧 *Field yang direvisi:* ' + (r.updatedFields.length > 0 ? r.updatedFields.join(', ') : 'Tidak ada') + '\n\n';
  confirmMsg += '📊 *DATA TERKINI:*\n';
  confirmMsg += '━━━━━━━━━━━━━━━━━━━━━\n';
  confirmMsg += '🚢 *Fleet:* ' + escapeMarkdown(r.fleet) + '\n';
  confirmMsg += '📍 *From:* ' + escapeMarkdown(r.from) + '\n';
  confirmMsg += '📍 *To:* ' + escapeMarkdown(r.to) + '\n';
  confirmMsg += '🚤 *Towing Tug:* ' + escapeMarkdown(r.towingTug) + '\n';
  confirmMsg += '📅 *Plan Movement:*\n   ' + formatDateTimeForDisplay(r.planMovement) + '\n';
  confirmMsg += '🕐 *Timestamp Complete:*\n   ' + formatDateTimeForDisplay(r.timestampComplete) + '\n';
  confirmMsg += '📅 *Issued Date:*\n   ' + formatDateTimeForDisplay(r.issuedDate) + '\n';
  confirmMsg += '📝 *Remark:* ' + escapeMarkdown(r.remark ? r.remark.toString() : '-') + '\n';

  if (r.newFileUrl) {
    confirmMsg += '🔗 *File PDF Baru:* ' + r.newFileUrl + '\n';
  } else {
    confirmMsg += '🔗 *File PDF:* ' + escapeMarkdown(r.file ? r.file.toString() : '-') + '\n';
  }
  return confirmMsg;
}

function msgCancelSaved(data) {
  var confirmMsg = `✅ *DATA BERHASIL DISIMPAN*\n`;
  confirmMsg += `━━━━━━━━━━━━━━━━━━━━━\n\n`;
  confirmMsg += `📋 *Order ID:* \`${data.orderId}\`\n`;
  confirmMsg += `🚫 *Cancel ID:* \`${data.cancelId}\`\n\n`;
  confirmMsg += `📊 *DETAIL CANCEL ORDER:*\n`;
  confirmMsg += `━━━━━━━━━━━━━━━━━━━━━\n`;
  confirmMsg += `🚢 *Fleet:* ${data.fleet}\n`;
  confirmMsg += `📍 *From:* ${data.from}\n`;
  confirmMsg += `📍 *To:* ${data.to}\n`;
  confirmMsg += `🚤 *Towing Tug:* ${data.towingTug}\n`;
  confirmMsg += `📅 *Plan Movement:*\n   ${formatDateTimeForDisplay(data.planMovement)}\n`;
  confirmMsg += `🕐 *Timestamp Order:*\n   ${formatDateTimeForDisplay(data.timestampOrder)}\n`;
  confirmMsg += `🕐 *Timestamp Cancel:*\n   ${formatDateTimeForDisplay(data.timestampCancel)}\n`;
  confirmMsg += `📝 *Remark:* ${data.remark}`;
  return confirmMsg;
}

function msgAccCancelSaved(data) {
  var confirmMsg = `✅ *DATA BERHASIL DISIMPAN*\n`;
  confirmMsg += `━━━━━━━━━━━━━━━━━━━━━\n\n`;
  confirmMsg += `📋 *Order ID:* \`${data.orderId}\`\n`;
  confirmMsg += `🚫 *Cancel ID:* \`${data.cancelId}\`\n`;
  confirmMsg += `✔️ *Accept Cancel ID:* \`${data.acceptCancelId}\`\n\n`;
  confirmMsg += `📊 *DETAIL ACCEPT CANCEL ORDER:*\n`;
  confirmMsg += `━━━━━━━━━━━━━━━━━━━━━\n`;
  confirmMsg += `🚢 *Fleet:* ${data.fleet}\n`;
  confirmMsg += `📍 *From:* ${data.from}\n`;
  confirmMsg += `📍 *To:* ${data.to}\n`;
  confirmMsg += `🚤 *Towing Tug:* ${data.towingTug}\n`;
  confirmMsg += `📅 *Plan Movement:*\n   ${formatDateTimeForDisplay(data.planMovement)}\n`;
  confirmMsg += `🕐 *Timestamp Order:*\n   ${formatDateTimeForDisplay(data.timestampOrder)}\n`;
  confirmMsg += `🕐 *Timestamp Cancel:*\n   ${formatDateTimeForDisplay(data.timestampCancel)}\n`;
  confirmMsg += `✅ *Accept Cancel Status:* ${data.acceptCancelOrderStatus}\n`;
  confirmMsg += `🕐 *Timestamp Accept Cancel:*\n   ${formatDateTimeForDisplay(data.timestampAcceptCancelOrder)}\n`;
  confirmMsg += `📝 *Remark:* ${data.remark}`;
  return confirmMsg;
}

// Pesan hasil generate invoice (ORDER / CANCEL) untuk semua kemungkinan reason.
function msgInvoiceResult(r) {
  var isOrder = r.type === 'ORDER';
  var title = isOrder ? '📊 *GENERATE INVOICE ORDER*\n' : '📊 *GENERATE INVOICE CANCEL*\n';
  var unit = isOrder ? 'order' : 'cancel order';

  if (r.reason === 'NO_DATA') {
    return title + '━━━━━━━━━━━━━━━━━━━━━\n\n📅 Tanggal: ' + r.dateStr + '\n\n❌ Tidak ada data ' + (isOrder ? 'order' : 'cancel order') + '.';
  }
  if (r.reason === 'NO_ROWS') {
    return title + '━━━━━━━━━━━━━━━━━━━━━\n\n📅 Tanggal: ' + r.dateStr + '\n\n❌ Tidak ada ' + unit + ' pada tanggal ini.';
  }
  if (r.reason === 'ALL_PROCESSED') {
    var msg = title;
    msg += '━━━━━━━━━━━━━━━━━━━━━\n\n';
    msg += '📅 *Tanggal:* ' + r.dateStr + '\n\n';
    msg += '✅ Semua ' + unit + ' pada tanggal ini sudah diproses.\n\n';
    msg += `📦 *Total:* ${r.total} ${unit}\n`;
    msg += `⏭️ *Sudah diproses:* ${r.skipped} ${unit}`;
    return msg;
  }

  var confirmMsg = isOrder ? '✅ *INVOICE ORDER BERHASIL DIBUAT*\n' : '✅ *INVOICE CANCEL ORDER BERHASIL DIBUAT*\n';
  confirmMsg += '━━━━━━━━━━━━━━━━━━━━━\n\n';
  confirmMsg += `📋 *Invoice No:* \`${r.invoiceNo}\`\n`;
  confirmMsg += `📅 *Tanggal:* ${r.dateStr}\n`;
  confirmMsg += `🕐 *Timestamp:* ${formatDateTimeForDisplay(r.timestampInvoice)}\n\n`;
  confirmMsg += `📊 *RINGKASAN:*\n`;
  confirmMsg += `━━━━━━━━━━━━━━━━━━━━━\n`;
  confirmMsg += `✅ *Diproses:* ${r.processed} ${unit}\n`;
  if (r.skipped > 0) {
    confirmMsg += `⏭️ *Dilewati (duplikat):* ${r.skipped} ${unit}\n`;
  }
  confirmMsg += `\n🔗 *Link Invoice:*\n${r.sheetLink}\n\n`;
  confirmMsg += `📝 *Catatan:* Invoice hanya bisa diedit oleh owner, orang lain hanya bisa view & download.`;
  return confirmMsg;
}

// Kirim pesan dengan retry (dipakai untuk konfirmasi penting).
function sendMessageWithRetry(chatId, text, maxAttempts) {
  maxAttempts = maxAttempts || 3;
  for (var attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      if (sendMessage(chatId, text)) return true;
    } catch (e) {
      Logger.log('ERROR on attempt ' + attempt + ': ' + e.toString());
    }
    if (attempt < maxAttempts) Utilities.sleep(1000);
  }
  return false;
}

// ---------------------------------------------------------------------------
// /Order
// ---------------------------------------------------------------------------

function handleOrderCommand(chatId, text) {
  try {
    Logger.log('=== START handleOrderCommand ===');

    var data = parseMessage(text.substring(7).trim(), SHEET_ORDER); // Remove '/Order '
    if (!data) {
      sendMessage(chatId, MSG_INVALID_DATA);
      return;
    }

    var res = svcCreateOrder(data);
    if (!res.ok) {
      sendMessage(chatId, res.code === 'INVALID_DATE' ? MSG_INVALID_DATETIME : MSG_INVALID_DATA);
      return;
    }

    sendMessage(chatId, msgOrderSaved(res.data));
    Logger.log('=== END handleOrderCommand SUCCESS ===');

  } catch (error) {
    Logger.log('ERROR in handleOrderCommand: ' + error.toString());
    Logger.log('Error stack: ' + error.stack);
    sendMessage(chatId, '❌ Terjadi error saat memproses perintah /Order. Error: ' + error.toString());
  }
}

// ---------------------------------------------------------------------------
// /AccOrder
// ---------------------------------------------------------------------------

function handleAccOrderCommand(chatId, text) {
  try {
    Logger.log('=== START handleAccOrderCommand ===');

    var data = parseMessage(text.substring(10).trim(), SHEET_ACCEPT_ORDER); // Remove '/AccOrder '
    if (!data) {
      sendMessage(chatId, MSG_INVALID_DATA);
      return;
    }

    var res = svcAcceptOrder(data);
    if (!res.ok) {
      if (res.code === 'ORDER_NOT_FOUND') {
        sendMessage(chatId, msgOrderNotFound(res.orderId));
      } else if (res.code === 'INVALID_STATUS') {
        sendMessage(chatId, `⚠️ *ACCEPT ORDER STATUS TIDAK VALID*\n\nGunakan: YES`);
      } else {
        sendMessage(chatId, MSG_INVALID_DATA);
      }
      return;
    }

    sendMessage(chatId, msgAcceptOrderSaved(res.data));
    Logger.log('=== END handleAccOrderCommand SUCCESS ===');

  } catch (error) {
    Logger.log('ERROR in handleAccOrderCommand: ' + error.toString());
    Logger.log('Error stack: ' + error.stack);
    sendMessage(chatId, '❌ Terjadi error saat memproses perintah /AccOrder. Error: ' + error.toString());
  }
}

// ---------------------------------------------------------------------------
// /Complete
// ---------------------------------------------------------------------------

function handleCompleteCommand(chatId, text) {
  try {
    Logger.log('=== START handleCompleteCommand ===');

    // Perintah /Complete WAJIB dengan attachment
    sendMessage(chatId, '❌ *FILE PDF WAJIB DILAMPIRKAN*\n\nUntuk perintah /Complete, file SPOG (PDF) harus dilampirkan bersamaan.\n\n📝 *Cara penggunaan:*\n\n1. Pilih file PDF SPOG\n2. Di caption file, tulis:\n```\n/Complete\nOrder ID: [Order ID]\nOrder Status: ISSUED\nIssued Date: [DD/MM/YYYY HH:MM]\nREMARK: [Keterangan]\n```\n3. Kirim\n\n💡 *Contoh:*\n```\n/Complete\nOrder ID: Order-Ibu M-15-02-2026-08-30-001\nOrder Status: ISSUED\nIssued Date: 16/02/2026 05:00\nREMARK: Selesai tepat waktu\n```\n\n⚠️ REMARK boleh kosong, tapi field lainnya wajib diisi.');

    Logger.log('=== END handleCompleteCommand - NO FILE ===');

  } catch (error) {
    Logger.log('ERROR in handleCompleteCommand: ' + error.toString());
    Logger.log('Error stack: ' + error.stack);
    sendMessage(chatId, '❌ Terjadi error saat memproses perintah /Complete. Error: ' + error.toString());
  }
}

function telegramCompleteFailMessage(res) {
  switch (res.code) {
    case 'ALREADY_COMPLETE':
      return '⛔ *ORDER ID SUDAH COMPLETE*\n' +
        '━━━━━━━━━━━━━━━━━━━━━\n\n' +
        '📋 *Order ID:* `' + res.orderId + '`\n\n' +
        'Order ID tersebut sudah Complete dan *tidak dapat diproses kembali*.\n\n' +
        '⚠️ Apabila terdapat kesalahan, silakan hubungi *MBP Terminal*.';
    case 'ORDER_NOT_FOUND':
      return msgOrderNotFound(res.orderId);
    case 'NOT_ACCEPTED':
      return `❌ *ORDER ID TIDAK DITEMUKAN*\n\nOrder ID \`${res.orderId}\` tidak ditemukan di sheet AcceptOrder.\n\n💡 Pastikan order sudah di-accept terlebih dahulu.`;
    case 'INVALID_STATUS':
      return `⚠️ *ORDER STATUS TIDAK VALID*\n\nGunakan: ISSUED`;
    case 'INVALID_DATE':
      return MSG_INVALID_ISSUED_DATE;
    case 'UPLOAD_FAILED':
    case 'FILE_REQUIRED':
      return '❌ *GAGAL UPLOAD FILE*\n\nTerjadi error saat mengupload file ke Google Drive.\n\nSilakan coba lagi atau hubungi administrator.';
    default:
      return '❌ *DATA TIDAK VALID*\n\nPastikan semua field yang diperlukan terisi dengan benar.\n\n📝 *Field yang diperlukan:*\n• Order ID\n• Order Status (ISSUED)\n• Issued Date (DD/MM/YYYY HH:MM)\n• REMARK (opsional)\n\n💡 Gunakan /Format untuk melihat panduan.';
  }
}

function handleCompleteWithAttachment(chatId, text, document) {
  try {
    Logger.log('=== START handleCompleteWithAttachment ===');
    Logger.log('Full text/caption received: ' + text);
    Logger.log('Document info: ' + JSON.stringify(document));

    if (!document.mime_type || document.mime_type !== 'application/pdf') {
      sendMessage(chatId, '❌ *FILE TIDAK VALID*\n\nHanya file PDF yang diperbolehkan.\n\nFile yang dikirim: ' + (document.mime_type || 'unknown'));
      return;
    }

    var data = parseMessage(text.substring(10).trim(), SHEET_COMPLETE); // Remove '/Complete '
    if (!data) {
      sendMessage(chatId, telegramCompleteFailMessage({ code: 'INVALID_DATA' }));
      return;
    }

    // Validasi dulu sebelum download file
    var check = svcValidateComplete(data);
    if (!check.ok) {
      sendMessage(chatId, telegramCompleteFailMessage(check));
      return;
    }

    var ackMsg = '⏳ *MEMPROSES DATA...*\n\n';
    ackMsg += `📋 Order ID: \`${data.orderId}\`\n`;
    ackMsg += `📄 File: ${document.file_name}\n\n`;
    ackMsg += '🔄 Sedang mengupload file dan menyimpan data...\n';
    ackMsg += '_Mohon tunggu sebentar._';
    try {
      sendMessage(chatId, ackMsg);
    } catch (ackError) {
      Logger.log('WARNING: Failed to send acknowledgment: ' + ackError.toString());
    }

    var blob = downloadTelegramFile(document);
    if (!blob) {
      sendMessage(chatId, telegramCompleteFailMessage({ code: 'UPLOAD_FAILED' }));
      return;
    }

    var res = svcCompleteOrder(data, blob);
    if (!res.ok) {
      sendMessage(chatId, telegramCompleteFailMessage(res));
      return;
    }

    var r = res.data;
    var confirmSent = sendMessageWithRetry(chatId, msgCompleteSaved(r, { name: document.file_name, sizeBytes: document.file_size }), 3);

    if (!confirmSent) {
      Logger.log('All confirmation attempts failed, trying backup message...');
      var backupMsg = '✅ *COMPLETE TERSIMPAN*\n\n';
      backupMsg += '📋 Order: `' + r.orderId + '`\n';
      backupMsg += '📝 Complete: `' + r.completeId + '`\n';
      backupMsg += '⏱️ Durasi: ' + r.duration + '\n\n';
      backupMsg += '🔗 ' + r.file;
      try {
        if (!sendMessage(chatId, backupMsg)) Logger.log('CRITICAL: Even backup message failed to send');
      } catch (backupError) {
        Logger.log('CRITICAL ERROR: Backup message exception: ' + backupError.toString());
      }
    }

    Logger.log('=== END handleCompleteWithAttachment SUCCESS ===');

  } catch (error) {
    Logger.log('ERROR in handleCompleteWithAttachment: ' + error.toString());
    Logger.log('Error stack: ' + error.stack);
    sendMessage(chatId, '❌ Terjadi error saat memproses perintah /Complete.\n\nError: ' + error.toString() + '\n\nSilakan coba lagi atau hubungi administrator.');
  }
}

// ---------------------------------------------------------------------------
// /Editcomplete
// ---------------------------------------------------------------------------

function telegramEditCompleteFailMessage(res) {
  switch (res.code) {
    case 'ORDER_ID_REQUIRED':
      return '❌ *ORDER ID WAJIB DIISI*\n\n' +
        'Field `Order ID` tidak boleh kosong.\n\n' +
        '💡 Gunakan /Format untuk melihat panduan.';
    case 'NOT_FOUND':
      return '❌ *ORDER ID TIDAK DITEMUKAN*\n\n' +
        'Order ID `' + res.orderId + '` tidak ditemukan di sheet Complete.\n\n' +
        '⚠️ Bisa jadi Order ID tersebut salah atau belum complete.';
    case 'NOTHING_TO_CHANGE':
      return '⚠️ *TIDAK ADA DATA YANG DIUBAH*\n\n' +
        'Setidaknya satu field harus diisi:\n' +
        '• Issued Date\n' +
        '• REMARK\n' +
        '• File PDF baru (lampirkan bersamaan)\n\n' +
        '💡 Kosongkan field yang tidak ingin diubah.';
    case 'INVALID_DATE':
      return '⚠️ *FORMAT ISSUED DATE TIDAK VALID*\n\n' +
        'Format yang benar: DD/MM/YYYY HH:MM\n' +
        'Contoh: 15/03/2025 08:30';
    default:
      return '❌ ' + res.message;
  }
}

function handleEditCompleteCommand(chatId, text, document) {
  try {
    Logger.log('=== START handleEditCompleteCommand ===');
    Logger.log('Has document: ' + (document ? 'YES - ' + document.file_name : 'NO'));

    var editData = text.substring(14).trim(); // Remove '/Editcomplete '

    if (!editData) {
      sendMessage(chatId,
        '❌ *FORMAT TIDAK VALID*\n\n' +
        '📝 *Format /Editcomplete:*\n' +
        '```\n' +
        '/Editcomplete\n' +
        'Order ID: [Order ID yang ada di sheet Complete]\n' +
        'Issued Date: [DD/MM/YYYY HH:MM] (kosongkan jika tidak diubah)\n' +
        'REMARK: [Keterangan] (kosongkan jika tidak diubah)\n' +
        '```\n\n' +
        '💡 Lampirkan file PDF baru jika ingin mengganti file SPOG.'
      );
      return;
    }

    var lines = editData.split('\n');
    var fields = { orderId: null, issuedDate: null, remark: null, hasFile: !!document };

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      var lineLow = line.toLowerCase();
      if (lineLow.startsWith('order id:')) {
        fields.orderId = line.substring('order id:'.length).trim();
      } else if (lineLow.startsWith('issued date:')) {
        fields.issuedDate = line.substring('issued date:'.length).trim() || null;
      } else if (lineLow.startsWith('remark:')) {
        fields.remark = line.substring('remark:'.length).trim() || null;
      }
    }

    var check = svcValidateEditComplete(fields);
    if (!check.ok) {
      sendMessage(chatId, telegramEditCompleteFailMessage(check));
      return;
    }

    if (document && (!document.mime_type || document.mime_type !== 'application/pdf')) {
      sendMessage(chatId,
        '❌ *FILE TIDAK VALID*\n\n' +
        'Hanya file PDF yang diperbolehkan.\n' +
        'File yang dikirim: ' + (document.mime_type || 'unknown')
      );
      return;
    }

    var ackMsg = '⏳ *MEMPROSES EDIT DATA...*\n\n';
    ackMsg += '📋 Order ID: `' + check.data.orderId + '`\n';
    ackMsg += '🔄 Sedang memproses revisi...\n';
    ackMsg += '_Mohon tunggu sebentar._';
    try { sendMessage(chatId, ackMsg); } catch (e) {}

    var blob = document ? downloadTelegramFile(document) : null;
    var res = svcEditComplete(fields, blob);
    if (!res.ok) {
      sendMessage(chatId, telegramEditCompleteFailMessage(res));
      return;
    }

    if (res.data.uploadFailed) {
      sendMessage(chatId,
        '⚠️ *GAGAL UPLOAD FILE PDF*\n\n' +
        'Terjadi error saat mengupload file ke Google Drive.\n' +
        'Data lainnya (Issued Date / REMARK) tetap tersimpan.\n\n' +
        'Silakan coba kirim ulang dengan PDF baru.'
      );
    }

    sendMessage(chatId, msgEditCompleteSaved(res.data));
    Logger.log('=== END handleEditCompleteCommand SUCCESS ===');

  } catch (error) {
    Logger.log('ERROR in handleEditCompleteCommand: ' + error.toString());
    Logger.log('Error stack: ' + error.stack);
    sendMessage(chatId, '❌ Terjadi error saat memproses perintah /Editcomplete.\n\nError: ' + error.toString() + '\n\nSilakan coba lagi atau hubungi administrator.');
  }
}

// ---------------------------------------------------------------------------
// /Cancel
// ---------------------------------------------------------------------------

function handleCancelCommand(chatId, text) {
  try {
    Logger.log('=== START handleCancelCommand ===');

    var data = parseMessage(text.substring(8).trim(), SHEET_CANCEL_ORDER); // Remove '/Cancel '
    if (!data) {
      sendMessage(chatId, MSG_INVALID_DATA);
      return;
    }

    var res = svcCancelOrder(data);
    if (!res.ok) {
      if (res.code === 'ORDER_NOT_FOUND') {
        sendMessage(chatId, msgOrderNotFound(res.orderId));
      } else if (res.code === 'REMARK_REQUIRED') {
        sendMessage(chatId, '⚠️ *REMARK WAJIB DIISI*\n\nRemark tidak boleh kosong untuk Cancel Order.');
      } else {
        sendMessage(chatId, MSG_INVALID_DATA);
      }
      return;
    }

    sendMessage(chatId, msgCancelSaved(res.data));
    Logger.log('=== END handleCancelCommand SUCCESS ===');

  } catch (error) {
    Logger.log('ERROR in handleCancelCommand: ' + error.toString());
    Logger.log('Error stack: ' + error.stack);
    sendMessage(chatId, '❌ Terjadi error saat memproses perintah /Cancel. Error: ' + error.toString());
  }
}

// ---------------------------------------------------------------------------
// /AccCancel
// ---------------------------------------------------------------------------

function handleAccCancelCommand(chatId, text) {
  try {
    Logger.log('=== START handleAccCancelCommand ===');

    var data = parseMessage(text.substring(11).trim(), SHEET_ACCEPT_CANCEL_ORDER); // Remove '/AccCancel '
    if (!data) {
      sendMessage(chatId, MSG_INVALID_DATA);
      return;
    }

    var res = svcAcceptCancel(data);
    if (!res.ok) {
      if (res.code === 'CANCEL_NOT_FOUND') {
        sendMessage(chatId, `❌ *CANCEL ID TIDAK DITEMUKAN*\n\nCancel ID \`${res.cancelId}\` tidak ditemukan di sheet CancelOrder.\n\n💡 Pastikan Cancel ID sudah benar.`);
      } else if (res.code === 'ALREADY_ACC') {
        sendMessage(chatId, '⚠️ *ORDER ID SUDAH DI-ACC SEBELUMNYA*\n\nOrder ID `' + res.orderId + '` sudah pernah di-AccCancel sebelumnya.\n\n💡 Setiap Order ID hanya bisa di-AccCancel satu kali.');
      } else if (res.code === 'INVALID_STATUS') {
        sendMessage(chatId, `⚠️ *ACCEPT CANCEL ORDER STATUS TIDAK VALID*\n\nGunakan: YES`);
      } else {
        sendMessage(chatId, MSG_INVALID_DATA);
      }
      return;
    }

    sendMessage(chatId, msgAccCancelSaved(res.data));
    Logger.log('=== END handleAccCancelCommand SUCCESS ===');

  } catch (error) {
    Logger.log('ERROR in handleAccCancelCommand: ' + error.toString());
    Logger.log('Error stack: ' + error.stack);
    sendMessage(chatId, '❌ Terjadi error saat memproses perintah /AccCancel. Error: ' + error.toString());
  }
}

// ---------------------------------------------------------------------------
// /Pengajuan
// ---------------------------------------------------------------------------

function handlePengajuanCommand(chatId, text) {
  try {
    Logger.log('=== START handlePengajuanCommand ===');

    var res = svcPengajuan(text.substring(11).trim()); // Remove '/Pengajuan '
    if (!res.ok) {
      if (res.code === 'INVALID_FORMAT') {
        sendMessage(chatId, '⚠️ *FORMAT TIDAK VALID*\n\nGunakan: /Pengajuan DD/MM/YYYY\n\nContoh:\n/Pengajuan 15/03/2025');
      } else {
        sendMessage(chatId, '⚠️ *FORMAT TANGGAL TIDAK VALID*\n\nGunakan format: DD/MM/YYYY\n\nContoh: 15/03/2025');
      }
      return;
    }

    var r = res.data;
    if (r.reason === 'NO_DATA') {
      sendMessage(chatId, '📊 *PENGAJUAN SPOG*\n━━━━━━━━━━━━━━━━━━━━━\n\n📅 Tanggal: ' + r.dateStr + '\n\n❌ Tidak ada data order.');
      return;
    }
    if (r.reason === 'NO_ORDERS') {
      sendMessage(chatId, '📊 *PENGAJUAN SPOG*\n━━━━━━━━━━━━━━━━━━━━━\n\n📅 Tanggal: ' + r.dateStr + '\n\n❌ Tidak ada order pada tanggal ini.');
      return;
    }

    var resumeMsg = '📊 *PENGAJUAN SPOG*\n';
    resumeMsg += '━━━━━━━━━━━━━━━━━━━━━\n\n';
    resumeMsg += '📅 *Tanggal:* ' + r.dateStr + '\n';
    resumeMsg += '📌 *Referensi:* Timestamp Order\n';
    resumeMsg += '📦 *Total Order:* ' + r.orders.length + '\n\n';
    resumeMsg += '📋 *DAFTAR ORDER:*\n';
    resumeMsg += '━━━━━━━━━━━━━━━━━━━━━\n\n';

    for (var j = 0; j < r.orders.length; j++) {
      var order = r.orders[j];
      resumeMsg += (j + 1) + '. `' + order.orderId + '`\n';
      resumeMsg += '   🚢 *Fleet:* ' + escapeMarkdown(order.fleet) + '\n';
      resumeMsg += '   📍 *From:* ' + escapeMarkdown(order.from) + '\n';
      resumeMsg += '   📍 *To:* ' + escapeMarkdown(order.to) + '\n';
      resumeMsg += '   🚤 *Towing Tug:* ' + escapeMarkdown(order.towingTug) + '\n';
      resumeMsg += '   📅 *Plan Movement:* ' + formatDateTimeForDisplay(order.planMovement) + '\n';
      resumeMsg += '   📍 *Status:* ' + order.status + '\n\n';
    }

    sendMessage(chatId, resumeMsg);
    Logger.log('=== END handlePengajuanCommand SUCCESS ===');

  } catch (error) {
    Logger.log('ERROR in handlePengajuanCommand: ' + error.toString());
    Logger.log('Error stack: ' + error.stack);
    sendMessage(chatId, '❌ Terjadi error saat memproses perintah /Pengajuan. Error: ' + error.toString());
  }
}

// ---------------------------------------------------------------------------
// /ResumeOrderBulan & /ResumeDurasiBulan
// ---------------------------------------------------------------------------

function handleResumeOrderBulanCommand(chatId, text) {
  try {
    Logger.log('=== START handleResumeOrderBulanCommand ===');

    var res = svcResumeOrderBulan(text.substring(18).trim()); // Remove '/ResumeOrderBulan '
    if (!res.ok) {
      if (res.code === 'INVALID_FORMAT') {
        sendMessage(chatId, '⚠️ *FORMAT TIDAK VALID*\n\nGunakan: /ResumeOrderBulan MM/YYYY\n\nContoh:\n/ResumeOrderBulan 03/2025');
      } else {
        sendMessage(chatId, '⚠️ *FORMAT BULAN TIDAK VALID*\n\nGunakan format: MM/YYYY\n\nContoh: 03/2025');
      }
      return;
    }

    var r = res.data;
    var resumeMsg = '📊 *RESUME ORDER BULANAN*\n';
    resumeMsg += '━━━━━━━━━━━━━━━━━━━━━\n\n';
    resumeMsg += '📅 *Periode:* ' + r.monthName + ' ' + r.year + '\n';
    resumeMsg += '📌 *Referensi:* Timestamp Order\n\n';
    resumeMsg += '📈 *STATISTIK:*\n';
    resumeMsg += '━━━━━━━━━━━━━━━━━━━━━\n';
    resumeMsg += `📦 *Total Order:* ${r.totalOrder}\n`;
    resumeMsg += `✅ *Total SPOG Issued:* ${r.totalIssued}\n`;
    resumeMsg += `🚫 *Total Cancel Order:* ${r.totalCancel}`;

    sendMessage(chatId, resumeMsg);
    Logger.log('=== END handleResumeOrderBulanCommand SUCCESS ===');

  } catch (error) {
    Logger.log('ERROR in handleResumeOrderBulanCommand: ' + error.toString());
    Logger.log('Error stack: ' + error.stack);
    sendMessage(chatId, '❌ Terjadi error saat memproses perintah /ResumeOrderBulan. Error: ' + error.toString());
  }
}

function handleResumeDurasiBulanCommand(chatId, text) {
  try {
    Logger.log('=== START handleResumeDurasiBulanCommand ===');

    var res = svcResumeDurasiBulan(text.substring(20).trim()); // Remove '/ResumeDurasiBulan '
    if (!res.ok) {
      if (res.code === 'INVALID_FORMAT') {
        sendMessage(chatId, '⚠️ *FORMAT TIDAK VALID*\n\nGunakan: /ResumeDurasiBulan MM/YYYY\n\nContoh:\n/ResumeDurasiBulan 03/2025');
      } else {
        sendMessage(chatId, '⚠️ *FORMAT BULAN TIDAK VALID*\n\nGunakan format: MM/YYYY\n\nContoh: 03/2025');
      }
      return;
    }

    var r = res.data;
    if (r.reason === 'NO_DATA') {
      sendMessage(chatId, '📊 *RESUME DURASI BULANAN*\n━━━━━━━━━━━━━━━━━━━━━\n\n📅 Bulan: ' + r.monthStr + '\n\n❌ Tidak ada data complete.');
      return;
    }
    if (r.reason === 'NO_MONTH_DATA') {
      sendMessage(chatId, '📊 *RESUME DURASI BULANAN*\n━━━━━━━━━━━━━━━━━━━━━\n\n📅 Bulan: ' + r.monthStr + '\n\n❌ Tidak ada data complete pada bulan ini.');
      return;
    }

    var resumeMsg = '📊 *RESUME DURASI BULANAN*\n';
    resumeMsg += '━━━━━━━━━━━━━━━━━━━━━\n\n';
    resumeMsg += '📅 *Periode:* ' + r.monthName + ' ' + r.year + '\n';
    resumeMsg += '📌 *Referensi:* Timestamp Order → Timestamp Complete\n';
    resumeMsg += '📈 *Total Data:* ' + r.count + ' order\n\n';
    resumeMsg += '⏱️ *STATISTIK DURASI:*\n';
    resumeMsg += '━━━━━━━━━━━━━━━━━━━━━\n';
    resumeMsg += `⏫ *Durasi Terlama:*\n   ${formatDurationFromMinutes(r.maxMinutes)}\n\n`;
    resumeMsg += `⏬ *Durasi Tersingkat:*\n   ${formatDurationFromMinutes(r.minMinutes)}\n\n`;
    resumeMsg += `📊 *Durasi Rata-rata:*\n   ${formatDurationFromMinutes(r.avgMinutes)}`;

    sendMessage(chatId, resumeMsg);
    Logger.log('=== END handleResumeDurasiBulanCommand SUCCESS ===');

  } catch (error) {
    Logger.log('ERROR in handleResumeDurasiBulanCommand: ' + error.toString());
    Logger.log('Error stack: ' + error.stack);
    sendMessage(chatId, '❌ Terjadi error saat memproses perintah /ResumeDurasiBulan. Error: ' + error.toString());
  }
}

// ---------------------------------------------------------------------------
// /GenInvOrder & /GenInvCancel
// ---------------------------------------------------------------------------

function telegramInvoiceFailMessage(res, command) {
  if (res.code === 'INVALID_FORMAT') {
    return '⚠️ *FORMAT TIDAK VALID*\n\nGunakan: ' + command + ' DD/MM/YYYY\n\nContoh:\n' + command + ' 16/02/2026';
  }
  if (res.code === 'INVALID_DATE') {
    return '⚠️ *FORMAT TANGGAL TIDAK VALID*\n\nGunakan format: DD/MM/YYYY\n\nContoh: 16/02/2026';
  }
  return '❌ ' + res.message;
}

function handleGenInvOrderCommand(chatId, text) {
  try {
    Logger.log('=== START handleGenInvOrderCommand ===');

    var res = svcGenInvoiceOrder(text.substring(13)); // Remove '/GenInvOrder '
    if (!res.ok) {
      sendMessage(chatId, telegramInvoiceFailMessage(res, '/GenInvOrder'));
      return;
    }

    sendMessage(chatId, msgInvoiceResult(res.data));
    Logger.log('=== END handleGenInvOrderCommand SUCCESS ===');

  } catch (error) {
    Logger.log('ERROR in handleGenInvOrderCommand: ' + error.toString());
    Logger.log('Error stack: ' + error.stack);
    sendMessage(chatId, '❌ Terjadi error saat generate invoice. Error: ' + error.toString());
  }
}

function handleGenInvCancelCommand(chatId, text) {
  try {
    Logger.log('=== START handleGenInvCancelCommand ===');

    var res = svcGenInvoiceCancel(text.substring(14)); // Remove '/GenInvCancel '
    if (!res.ok) {
      sendMessage(chatId, telegramInvoiceFailMessage(res, '/GenInvCancel'));
      return;
    }

    sendMessage(chatId, msgInvoiceResult(res.data));
    Logger.log('=== END handleGenInvCancelCommand SUCCESS ===');

  } catch (error) {
    Logger.log('ERROR in handleGenInvCancelCommand: ' + error.toString());
    Logger.log('Error stack: ' + error.stack);
    sendMessage(chatId, '❌ Terjadi error saat generate invoice cancel. Error: ' + error.toString());
  }
}


function handleFormatCommand(chatId) {
  var formatMsg = `📖 *PANDUAN FORMAT PERINTAH*\n`;
  formatMsg += `━━━━━━━━━━━━━━━━━━━━━\n\n`;
  
  formatMsg += `1️⃣ *PERINTAH /Order*\n`;
  formatMsg += `Membuat order baru\n\n`;
  formatMsg += `📝 Format:\n`;
  formatMsg += `\`\`\`\n`;
  formatMsg += `/Order\n`;
  formatMsg += `Fleet: [Nama Fleet]\n`;
  formatMsg += `From: [Posisi Awal]\n`;
  formatMsg += `To: [Posisi Tujuan]\n`;
  formatMsg += `Towing Tug: [Nama Towing Tug]\n`;
  formatMsg += `Plan Movement: [DD/MM/YYYY HH:MM]\n`;
  formatMsg += `Remark: [Catatan order]\n`;
  formatMsg += `\`\`\`\n`;
  formatMsg += `💡 Contoh:\n`;
  formatMsg += `\`Fleet: TB Kalimantan\`\n`;
  formatMsg += `\`From: Jetty A\`\n`;
  formatMsg += `\`To: Jetty B\`\n`;
  formatMsg += `\`Towing Tug: TB Mentari\`\n`;
  formatMsg += `\`Plan Movement: 15/03/2025 08:30\`\n`;
  formatMsg += `\`Remark: Muat batubara\`\n\n`;

  formatMsg += `2️⃣ *PERINTAH /AccOrder*\n`;
  formatMsg += `Accept order dari agen\n\n`;
  formatMsg += `📝 Format:\n`;
  formatMsg += `\`\`\`\n`;
  formatMsg += `/AccOrder\n`;
  formatMsg += `Order ID: [Order ID dari /Order]\n`;
  formatMsg += `Accept Order Status: YES\n`;
  formatMsg += `\`\`\`\n\n`;
  
  formatMsg += `3️⃣ *PERINTAH /Complete*\n`;
  formatMsg += `⚠️ *WAJIB DENGAN FILE PDF*\n\n`;
  formatMsg += `Menandai order selesai dan upload SPOG\n\n`;
  formatMsg += `📝 *Cara Penggunaan:*\n`;
  formatMsg += `1. Pilih file PDF SPOG\n`;
  formatMsg += `2. Di caption file, tulis:\n`;
  formatMsg += `\`\`\`\n`;
  formatMsg += `/Complete\n`;
  formatMsg += `Order ID: [Order ID]\n`;
  formatMsg += `Order Status: ISSUED\n`;
  formatMsg += `Issued Date: [DD/MM/YYYY HH:MM]\n`;
  formatMsg += `REMARK: [Keterangan]\n`;
  formatMsg += `\`\`\`\n`;
  formatMsg += `3. Kirim\n\n`;
  formatMsg += `💡 *Contoh:*\n`;
  formatMsg += `\`Order ID: Order-TB Kalimantan-...\`\n`;
  formatMsg += `\`Order Status: ISSUED\`\n`;
  formatMsg += `\`Issued Date: 16/02/2026 05:00\`\n`;
  formatMsg += `\`REMARK: Selesai tepat waktu\`\n\n`;
  formatMsg += `📌 *REMARK boleh kosong*\n\n`;
  
  formatMsg += `4️⃣ *PERINTAH /Cancel*\n`;
  formatMsg += `Membatalkan order\n\n`;
  formatMsg += `📝 Format:\n`;
  formatMsg += `\`\`\`\n`;
  formatMsg += `/Cancel\n`;
  formatMsg += `Order ID: [Order ID]\n`;
  formatMsg += `REMARK: [Alasan pembatalan (wajib)]\n`;
  formatMsg += `\`\`\`\n\n`;
  
  formatMsg += `5️⃣ *PERINTAH /AccCancel*\n`;
  formatMsg += `Accept pembatalan order\n\n`;
  formatMsg += `📝 Format:\n`;
  formatMsg += `\`\`\`\n`;
  formatMsg += `/AccCancel\n`;
  formatMsg += `Cancel ID: [Cancel ID dari /Cancel]\n`;
  formatMsg += `Accept Cancel Order Status: YES\n`;
  formatMsg += `\`\`\`\n\n`;
  
  formatMsg += `6️⃣ *PERINTAH /Pengajuan*\n`;
  formatMsg += `Cek status pengajuan per tanggal\n\n`;
  formatMsg += `📝 Format:\n`;
  formatMsg += `\`/Pengajuan DD/MM/YYYY\`\n`;
  formatMsg += `Contoh: \`/Pengajuan 15/03/2025\`\n\n`;
  
  formatMsg += `7️⃣ *PERINTAH /ResumeOrderBulan*\n`;
  formatMsg += `Resume order bulanan\n\n`;
  formatMsg += `📝 Format:\n`;
  formatMsg += `\`/ResumeOrderBulan MM/YYYY\`\n`;
  formatMsg += `Contoh: \`/ResumeOrderBulan 03/2025\`\n\n`;
  
  formatMsg += `8️⃣ *PERINTAH /ResumeDurasiBulan*\n`;
  formatMsg += `Resume durasi proses bulanan\n\n`;
  formatMsg += `📝 Format:\n`;
  formatMsg += `\`/ResumeDurasiBulan MM/YYYY\`\n`;
  formatMsg += `Contoh: \`/ResumeDurasiBulan 03/2025\`\n\n`;
  
  formatMsg += `9️⃣ *PERINTAH /GenInvOrder*\n`;
  formatMsg += `Generate invoice order per tanggal\n\n`;
  formatMsg += `📝 Format:\n`;
  formatMsg += `\`/GenInvOrder DD/MM/YYYY\`\n`;
  formatMsg += `Contoh: \`/GenInvOrder 16/02/2026\`\n\n`;
  formatMsg += `📌 *Proses:*\n`;
  formatMsg += `• Cari order berdasarkan Timestamp Order\n`;
  formatMsg += `• Generate invoice di Google Sheets\n`;
  formatMsg += `• Skip order yang sudah pernah di-invoice\n`;
  formatMsg += `• Kirim link invoice\n\n`;
  
  formatMsg += `🔟 *PERINTAH /GenInvCancel*\n`;
  formatMsg += `Generate invoice cancel order per tanggal\n\n`;
  formatMsg += `📝 Format:\n`;
  formatMsg += `\`/GenInvCancel DD/MM/YYYY\`\n`;
  formatMsg += `Contoh: \`/GenInvCancel 16/02/2026\`\n\n`;
  formatMsg += `📌 *Proses:*\n`;
  formatMsg += `• Cari cancel order berdasarkan Timestamp Order\n`;
  formatMsg += `• Generate invoice di Google Sheets\n`;
  formatMsg += `• Skip order yang sudah pernah di-invoice\n`;
  formatMsg += `• Kirim link invoice\n\n`;
  
  formatMsg += `1️⃣1️⃣ *PERINTAH /Editcomplete*\n`;
  formatMsg += `Merevisi data Complete (Issued Date, REMARK, atau File PDF)\n\n`;
  formatMsg += `📝 Format:\n`;
  formatMsg += `\`\`\`\n`;
  formatMsg += `/Editcomplete\n`;
  formatMsg += `Order ID: [Order ID yang ada di sheet Complete]\n`;
  formatMsg += `Issued Date: [DD/MM/YYYY HH:MM] (kosongkan jika tidak diubah)\n`;
  formatMsg += `REMARK: [Keterangan] (kosongkan jika tidak diubah)\n`;
  formatMsg += `\`\`\`\n\n`;
  formatMsg += `💡 *Contoh (edit Issued Date saja):*\n`;
  formatMsg += `\`Order ID: Order-TB Ibu M-15-02-2026-08-30-001\`\n`;
  formatMsg += `\`Issued Date: 16/02/2026 06:00\`\n`;
  formatMsg += `\`REMARK:\`\n\n`;
  formatMsg += `📌 *Catatan:*\n`;
  formatMsg += `• Lampirkan PDF baru jika ingin mengganti file SPOG\n`;
  formatMsg += `• Field kosong = tidak diubah\n`;
  formatMsg += `• Order ID WAJIB diisi dan harus sudah ada di sheet Complete\n\n`;

  formatMsg += `⚠️ *ATURAN PENTING:*\n`;
  formatMsg += `━━━━━━━━━━━━━━━━━━━━━\n`;
  formatMsg += `📅 Format tanggal: DD/MM/YYYY HH:MM\n`;
  formatMsg += `📋 Semua field wajib diisi kecuali REMARK\n`;
  formatMsg += `📎 /Complete WAJIB dengan file PDF\n`;
  formatMsg += `✅ Status Order: ISSUED\n`;
  formatMsg += `✅ Accept Status: YES`;
  
  sendMessage(chatId, formatMsg);
}

// ============================================================================
// PARSING FUNCTIONS
// ============================================================================

function parseMessage(text, sheetName) {
  var data = {};
  var lines = text.split('\n');
  
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].trim();
    var lineLower = line.toLowerCase();
    
    // Helper function untuk extract value
    function extractValue(line, pattern) {
      var index = line.toLowerCase().indexOf(pattern.toLowerCase());
      if (index !== -1) {
        return line.substring(index + pattern.length).replace(/^:\s*/, '').trim();
      }
      return null;
    }
    
    // Parse berdasarkan sheet
    if (sheetName === SHEET_ORDER) {
      if (lineLower.startsWith('fleet:')) {
        data.fleet = extractValue(line, 'fleet');
      } else if (lineLower.startsWith('from:')) {
        data.from = extractValue(line, 'from');
      } else if (lineLower.startsWith('to:')) {
        data.to = extractValue(line, 'to');
      } else if (lineLower.startsWith('towing tug:')) {
        data.towingTug = extractValue(line, 'towing tug');
      } else if (lineLower.startsWith('plan movement:')) {
        data.planMovement = extractValue(line, 'plan movement');
      } else if (lineLower.startsWith('remark:')) {
        data.remark = extractValue(line, 'remark');
      }
    } else if (sheetName === SHEET_ACCEPT_ORDER) {
      if (lineLower.startsWith('order id:')) {
        data.orderId = extractValue(line, 'order id');
      } else if (lineLower.startsWith('accept order status:')) {
        data.acceptOrderStatus = extractValue(line, 'accept order status');
      }
    } else if (sheetName === SHEET_COMPLETE) {
      if (lineLower.startsWith('order id:')) {
        data.orderId = extractValue(line, 'order id');
      } else if (lineLower.startsWith('order status:')) {
        data.orderStatus = extractValue(line, 'order status');
      } else if (lineLower.startsWith('issued date:')) {
        data.issuedDate = extractValue(line, 'issued date');
      } else if (lineLower.startsWith('remark:')) {
        data.remark = extractValue(line, 'remark');
      }
    } else if (sheetName === SHEET_CANCEL_ORDER) {
      if (lineLower.startsWith('order id:')) {
        data.orderId = extractValue(line, 'order id');
      } else if (lineLower.startsWith('remark:')) {
        data.remark = extractValue(line, 'remark');
      }
    } else if (sheetName === SHEET_ACCEPT_CANCEL_ORDER) {
      if (lineLower.startsWith('cancel id:')) {
        data.cancelId = extractValue(line, 'cancel id');
      } else if (lineLower.startsWith('accept cancel order status:')) {
        data.acceptCancelOrderStatus = extractValue(line, 'accept cancel order status');
      }
    }
  }
  
  // Validasi kelengkapan field berdasarkan sheet
  var isValid = true;
  
  if (sheetName === SHEET_ORDER) {
    if (!data.fleet || !data.from || !data.to || !data.towingTug || !data.planMovement || !data.remark) {
      isValid = false;
    }
  } else if (sheetName === SHEET_ACCEPT_ORDER) {
    if (!data.orderId || !data.acceptOrderStatus) {
      isValid = false;
    }
  } else if (sheetName === SHEET_COMPLETE) {
    if (!data.orderId || !data.orderStatus || !data.issuedDate) {
      isValid = false;
    }
    // Remark opsional
    if (!data.remark) {
      data.remark = '';
    }
  } else if (sheetName === SHEET_CANCEL_ORDER) {
    if (!data.orderId || !data.remark) {
      isValid = false;
    }
  } else if (sheetName === SHEET_ACCEPT_CANCEL_ORDER) {
    if (!data.cancelId || !data.acceptCancelOrderStatus) {
      isValid = false;
    }
  }
  
  return isValid ? data : null;
}

// ============================================================================
// VALIDATION FUNCTIONS
// ============================================================================

function isValidDateTimeFormat(dateTimeString) {
  // Regex untuk format DD/MM/YYYY HH:MM
  var regex = /^\d{1,2}\/\d{1,2}\/\d{4}\s\d{1,2}:\d{2}$/;
  return regex.test(dateTimeString);
}

function isValidDateFormat(dateString) {
  // Regex untuk format DD/MM/YYYY
  var regex = /^\d{1,2}\/\d{1,2}\/\d{4}$/;
  return regex.test(dateString);
}

function isValidMonthFormat(monthString) {
  // Regex untuk format MM/YYYY
  var regex = /^\d{1,2}\/\d{4}$/;
  return regex.test(monthString);
}

// ============================================================================
// DATE/TIME UTILITY FUNCTIONS
// ============================================================================

function parseDateTime(dateTimeStr) {
  var parts = dateTimeStr.split(" ");
  var dateParts = parts[0].split("/");
  var timeParts = parts[1].split(":");
  
  // Format: DD/MM/YYYY HH:MM
  return new Date(
    parseInt(dateParts[2]), // Year
    parseInt(dateParts[1]) - 1, // Month (0-11)
    parseInt(dateParts[0]), // Day
    parseInt(timeParts[0]), // Hour
    parseInt(timeParts[1]) // Minute
  );
}

function formatDateTimeForDisplay(value) {
  if (!(value instanceof Date)) return 'N/A';
  
  var day = value.getDate().toString().padStart(2, '0');
  var monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var month = monthNames[value.getMonth()];
  var year = value.getFullYear();
  var hour = value.getHours().toString().padStart(2, '0');
  var minute = value.getMinutes().toString().padStart(2, '0');
  
  return `${day}-${month}-${year} ${hour}:${minute}`;
}

function calculateDuration(startDate, endDate) {
  if (!(startDate instanceof Date) || !(endDate instanceof Date)) {
    return 'Tidak Tersedia';
  }
  
  var diffMs = endDate - startDate;
  var diffMins = Math.round(diffMs / 60000);
  
  if (diffMins < 0) {
    return 'Tidak Tersedia';
  }
  
  return formatDurationFromMinutes(diffMins);
}

function formatDurationFromMinutes(totalMinutes) {
  var hours = Math.floor(totalMinutes / 60);
  var minutes = totalMinutes % 60;
  
  if (hours > 0) {
    return `${hours} jam ${minutes} menit`;
  } else {
    return `${minutes} menit`;
  }
}

// ============================================================================
// ID GENERATION FUNCTIONS
// ============================================================================

function generateOrderId(fleet, planMovementStr) {
  // Parse Plan Movement untuk mendapatkan tanggal
  var dateTime = parseDateTime(planMovementStr);
  
  var day = dateTime.getDate().toString().padStart(2, '0');
  var month = (dateTime.getMonth() + 1).toString().padStart(2, '0');
  var year = dateTime.getFullYear();
  var hour = dateTime.getHours().toString().padStart(2, '0');
  var minute = dateTime.getMinutes().toString().padStart(2, '0');
  
  var dateStr = `${day}-${month}-${year}-${hour}-${minute}`;
  
  // Get next sequence number global
  var seqNum = getNextGlobalSequenceNumber(SHEET_ORDER);
  
  return `Order-${fleet}-${dateStr}-${seqNum.toString().padStart(3, '0')}`;
}

function generateAcceptOrderId(orderId) {
  var seqNum = getNextGlobalSequenceNumber(SHEET_ACCEPT_ORDER);
  return `ACCORDER-${orderId}-${seqNum.toString().padStart(3, '0')}`;
}

function generateCompleteId(orderId) {
  var seqNum = getNextGlobalSequenceNumber(SHEET_COMPLETE);
  return `COMP-${orderId}-${seqNum.toString().padStart(3, '0')}`;
}

function generateCancelId(orderId) {
  var seqNum = getNextGlobalSequenceNumber(SHEET_CANCEL_ORDER);
  return `Cancel-${orderId}-${seqNum.toString().padStart(3, '0')}`;
}

function generateAcceptCancelId(orderId) {
  var seqNum = getNextGlobalSequenceNumber(SHEET_ACCEPT_CANCEL_ORDER);
  return `ACCCANCEL-${orderId}-${seqNum.toString().padStart(3, '0')}`;
}

function getNextGlobalSequenceNumber(sheetName) {
  var sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(sheetName);
  var lastRow = sheet.getLastRow();
  
  if (lastRow <= 1) {
    return 1;
  }
  
  // Hitung jumlah row yang ada (exclude header)
  return lastRow; // lastRow - 1 + 1 = lastRow
}

// ============================================================================
// SHEET OPERATIONS
// ============================================================================

function saveToSheet(data, sheetName) {
  var sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(sheetName);
  
  if (sheetName === SHEET_ORDER) {
    sheet.appendRow([
      data.orderId,
      data.timestampOrder,
      data.fleet,
      data.from,
      data.to,
      data.towingTug,
      data.planMovement
    ]);
    // Remark di kolom K (kolom H-J dipakai flag hapus: Deleted | Deleted By | Deleted At)
    var newRow = sheet.getLastRow();
    if (sheet.getRange(1, ORDER_REMARK_COL).getValue() !== 'Remark') {
      sheet.getRange(1, ORDER_REMARK_COL).setValue('Remark');
    }
    sheet.getRange(newRow, ORDER_REMARK_COL).setValue(data.remark || '');
  } else if (sheetName === SHEET_ACCEPT_ORDER) {
    sheet.appendRow([
      data.orderId,
      data.timestampOrder,
      data.fleet,
      data.from,
      data.to,
      data.towingTug,
      data.planMovement,
      data.acceptOrderId,
      data.timestampAcceptOrder,
      data.acceptOrderStatus
    ]);
  } else if (sheetName === SHEET_COMPLETE) {
    sheet.appendRow([
      data.orderId,
      data.timestampOrder,
      data.fleet,
      data.from,
      data.to,
      data.towingTug,
      data.planMovement,
      data.acceptOrderId,
      data.timestampAcceptOrder,
      data.acceptOrderStatus,
      data.completeId,
      data.timestampComplete,
      data.orderStatus,
      data.file,
      data.issuedDate,
      data.remark
    ]);
  } else if (sheetName === SHEET_CANCEL_ORDER) {
    sheet.appendRow([
      data.orderId,
      data.timestampOrder,
      data.fleet,
      data.from,
      data.to,
      data.towingTug,
      data.planMovement,
      data.cancelId,
      data.timestampCancel,
      data.remark
    ]);
  } else if (sheetName === SHEET_ACCEPT_CANCEL_ORDER) {
    sheet.appendRow([
      data.orderId,
      data.timestampOrder,
      data.fleet,
      data.from,
      data.to,
      data.towingTug,
      data.planMovement,
      data.cancelId,
      data.timestampCancel,
      data.remark,
      data.acceptCancelId,
      data.timestampAcceptCancelOrder,
      data.acceptCancelOrderStatus
    ]);
  }
}

function findOrderById(orderId, sheetName) {
  var sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(sheetName);
  var lastRow = sheet.getLastRow();
  
  if (lastRow <= 1) {
    return null;
  }
  
  var dataRange = sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn());
  var allData = dataRange.getValues();
  
  for (var i = 0; i < allData.length; i++) {
    if (allData[i][0] === orderId) { // Order ID di kolom A (index 0)
      if (sheetName === SHEET_ORDER) {
        // Order yang dihapus (kolom H) dianggap tidak ada
        if (isDeletedFlag(allData[i][7])) return null;
        return {
          orderId: allData[i][0],
          timestampOrder: allData[i][1],
          fleet: allData[i][2],
          from: allData[i][3],
          to: allData[i][4],
          towingTug: allData[i][5],
          planMovement: allData[i][6]
        };
      } else if (sheetName === SHEET_ACCEPT_ORDER) {
        return {
          orderId: allData[i][0],
          timestampOrder: allData[i][1],
          fleet: allData[i][2],
          from: allData[i][3],
          to: allData[i][4],
          towingTug: allData[i][5],
          planMovement: allData[i][6],
          acceptOrderId: allData[i][7],
          timestampAcceptOrder: allData[i][8],
          acceptOrderStatus: allData[i][9]
        };
      } else if (sheetName === SHEET_COMPLETE) {
        return {
          orderId: allData[i][0],
          timestampOrder: allData[i][1],
          fleet: allData[i][2],
          from: allData[i][3],
          to: allData[i][4],
          towingTug: allData[i][5],
          planMovement: allData[i][6],
          acceptOrderId: allData[i][7],
          timestampAcceptOrder: allData[i][8],
          acceptOrderStatus: allData[i][9],
          completeId: allData[i][10],
          timestampComplete: allData[i][11],
          orderStatus: allData[i][12],
          file: allData[i][13],
          issuedDate: allData[i][14],
          remark: allData[i][15]
        };
      } else if (sheetName === SHEET_CANCEL_ORDER) {
        return {
          orderId: allData[i][0],
          timestampOrder: allData[i][1],
          fleet: allData[i][2],
          from: allData[i][3],
          to: allData[i][4],
          towingTug: allData[i][5],
          planMovement: allData[i][6],
          cancelId: allData[i][7],
          timestampCancel: allData[i][8],
          remark: allData[i][9]
        };
      } else if (sheetName === SHEET_ACCEPT_CANCEL_ORDER) {
        return {
          orderId: allData[i][0],
          timestampOrder: allData[i][1],
          fleet: allData[i][2],
          from: allData[i][3],
          to: allData[i][4],
          towingTug: allData[i][5],
          planMovement: allData[i][6],
          cancelId: allData[i][7],
          timestampCancel: allData[i][8],
          remark: allData[i][9],
          acceptCancelId: allData[i][10],
          timestampAcceptCancelOrder: allData[i][11],
          acceptCancelOrderStatus: allData[i][12]
        };
      } 
    }
  }
  
  return null;
}

function findByCancelId(cancelId, sheetName) {
  var sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(sheetName);
  var lastRow = sheet.getLastRow();
  
  if (lastRow <= 1) {
    return null;
  }
  
  var dataRange = sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn());
  var allData = dataRange.getValues();
  var deleted = deletedOrderIds();

  for (var i = 0; i < allData.length; i++) {
    if (allData[i][7] === cancelId) { // Cancel ID di kolom H (index 7)
      if (deleted[allData[i][0]]) return null; // order sudah dihapus
      return {
        orderId: allData[i][0],
        timestampOrder: allData[i][1],
        fleet: allData[i][2],
        from: allData[i][3],
        to: allData[i][4],
        towingTug: allData[i][5],
        planMovement: allData[i][6],
        cancelId: allData[i][7],
        timestampCancel: allData[i][8],
        remark: allData[i][9]
      };
    }
  }
  
  return null;
}

function updateFileLink(orderId, fileUrl, sheetName) {
  try {
    Logger.log('=== START updateFileLink ===');
    Logger.log('Order ID: ' + orderId);
    Logger.log('File URL: ' + fileUrl);
    Logger.log('Sheet Name: ' + sheetName);
    
    var sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(sheetName);
    var lastRow = sheet.getLastRow();
    
    Logger.log('Last row: ' + lastRow);
    
    if (lastRow <= 1) {
      Logger.log('No data in sheet');
      return;
    }
    
    var dataRange = sheet.getRange(2, 1, lastRow - 1, 1); // Kolom A (Order ID)
    var orderIds = dataRange.getValues();
    
    Logger.log('Searching for Order ID in ' + orderIds.length + ' rows');
    
    for (var i = 0; i < orderIds.length; i++) {
      Logger.log('Row ' + (i + 2) + ': Order ID = ' + orderIds[i][0]);
      
      if (orderIds[i][0] === orderId) {
        // Update kolom File
        // Struktur sheet Complete:
        // A=Order ID, B=Timestamp Order, C=Fleet, D=From, E=To, F=Towing Tug, 
        // G=Plan Movement, H=Accept Order ID, I=Timestamp Accept Order, J=Accept Order Status,
        // K=Complete ID, L=Timestamp Complete, M=Order Status, N=File, O=Issued Date, P=Remark
        // Kolom N = index 14 (1-based)
        
        var rowNumber = i + 2; // +2 karena: +1 untuk header, +1 untuk index 0
        Logger.log('Found Order ID at row ' + rowNumber + ', updating column N (File)');
        
        sheet.getRange(rowNumber, 14).setValue(fileUrl);
        Logger.log('File link updated successfully');
        
        Logger.log('=== END updateFileLink SUCCESS ===');
        return;
      }
    }
    
    Logger.log('Order ID not found in sheet');
    Logger.log('=== END updateFileLink - NOT FOUND ===');
    
  } catch (error) {
    Logger.log('ERROR in updateFileLink: ' + error.toString());
    Logger.log('Error stack: ' + error.stack);
  }
}

// ============================================================================
// STATUS CHECKING FUNCTIONS
// ============================================================================

// ============================================================================
// MODIFIKASI 2: getOrderStatus - LENGKAPI 9 SCENARIOS
// ============================================================================
// REPLACE function getOrderStatus yang ada dengan function ini

function getOrderStatus(orderId) {
  var inOrder = findOrderById(orderId, SHEET_ORDER) !== null;
  var inAcceptOrder = findOrderById(orderId, SHEET_ACCEPT_ORDER) !== null;
  var inComplete = findOrderById(orderId, SHEET_COMPLETE) !== null;
  var inCancelOrder = findOrderById(orderId, SHEET_CANCEL_ORDER) !== null;
  var inAcceptCancelOrder = findOrderById(orderId, SHEET_ACCEPT_CANCEL_ORDER) !== null;

  return statusFromFlags({
    inOrder: inOrder,
    inAcceptOrder: inAcceptOrder,
    inComplete: inComplete,
    inCancelOrder: inCancelOrder,
    inAcceptCancelOrder: inAcceptCancelOrder
  });
}

// Logika status 9 skenario, dipakai getOrderStatus dan buildStatusIndex (Service.gs).
function statusFromFlags(f) {
  var inOrder = f.inOrder;
  var inAcceptOrder = f.inAcceptOrder;
  var inComplete = f.inComplete;
  var inCancelOrder = f.inCancelOrder;
  var inAcceptCancelOrder = f.inAcceptCancelOrder;

  // ============================================================================
  // LOGIKA STATUS LENGKAP - 9 SCENARIOS
  // ============================================================================
  
  // SCENARIO 1: Order + AcceptOrder + Complete + CancelOrder + AcceptCancelOrder
  // Status: "SPOG Issued, tapi Order Dibatalkan dan sudah diketahui Agen"
  if (inOrder && inAcceptOrder && inComplete && inCancelOrder && inAcceptCancelOrder) {
    return 'SPOG Issued, tapi Order Dibatalkan dan sudah diketahui Agen';
  }
  
  // SCENARIO 2: Order + AcceptOrder + Complete + CancelOrder
  // Status: "SPOG Issued, tapi Order Dibatalkan dan menunggu Acc Agen"
  if (inOrder && inAcceptOrder && inComplete && inCancelOrder && !inAcceptCancelOrder) {
    return 'SPOG Issued, tapi Order Dibatalkan dan menunggu Acc Agen';
  }
  
  // SCENARIO 3: Order + AcceptOrder + CancelOrder + AcceptCancelOrder
  // Status: "Order Dibatalkan dan sudah diketahui Agen"
  if (inOrder && inAcceptOrder && !inComplete && inCancelOrder && inAcceptCancelOrder) {
    return 'Order Dibatalkan dan sudah diketahui Agen';
  }
  
  // SCENARIO 4: Order + AcceptOrder + CancelOrder
  // Status: "Order Dibatalkan dan menunggu Acc Agen"
  if (inOrder && inAcceptOrder && !inComplete && inCancelOrder && !inAcceptCancelOrder) {
    return 'Order Dibatalkan dan menunggu Acc Agen';
  }
  
  // SCENARIO 5: Order + CancelOrder + AcceptCancelOrder (TANPA AcceptOrder) - BARU!
  // Status: "Order Dibatalkan sebelum sampai ke Agen dan sudah Acc Cancel oleh Agen"
  if (inOrder && !inAcceptOrder && inCancelOrder && inAcceptCancelOrder) {
    return 'Order Dibatalkan sebelum sampai ke Agen dan sudah Acc Cancel oleh Agen';
  }
  
  // SCENARIO 6: Order + CancelOrder (TANPA AcceptOrder) - BARU!
  // Status: "Order Dibatalkan sebelum sampai ke Agen. Saat ini menunggu Acc Cancel oleh Agen"
  if (inOrder && !inAcceptOrder && inCancelOrder && !inAcceptCancelOrder) {
    return 'Order Dibatalkan sebelum sampai ke Agen. Saat ini menunggu Acc Cancel oleh Agen';
  }
  
  // SCENARIO 7: Order + AcceptOrder + Complete
  // Status: "Issued"
  if (inOrder && inAcceptOrder && inComplete && !inCancelOrder) {
    return 'Issued';
  }
  
  // SCENARIO 8: Order + AcceptOrder
  // Status: "Sedang diproses Agen"
  if (inOrder && inAcceptOrder && !inComplete && !inCancelOrder) {
    return 'Sedang diproses Agen';
  }
  
  // SCENARIO 9: Order saja
  // Status: "Menunggu Acc Agen"
  if (inOrder && !inAcceptOrder && !inCancelOrder) {
    return 'Menunggu Acc Agen';
  }
  
  return 'Status Tidak Diketahui';
}


function countOrdersByMonth(sheetName, targetMonth, targetYear) {
  var sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(sheetName);
  var lastRow = sheet.getLastRow();
  
  if (lastRow <= 1) {
    return 0;
  }
  
  var dataRange = sheet.getRange(2, 1, lastRow - 1, 2); // Kolom A (Order ID) & B (Timestamp Order)
  var timestamps = dataRange.getValues();
  var deleted = deletedOrderIds(); // order yang dihapus tidak dihitung

  var count = 0;

  for (var i = 0; i < timestamps.length; i++) {
    var timestamp = timestamps[i][1];
    if (deleted[timestamps[i][0]]) continue;

    if (timestamp instanceof Date) {
      if (timestamp.getMonth() === targetMonth &&
          timestamp.getFullYear() === targetYear) {
        count++;
      }
    }
  }
  
  return count;
}

// ============================================================================
// GOOGLE DRIVE FILE UPLOAD
// ============================================================================

function generateSpogFileName(orderId, orderData) {
  try {
    // Format: {Order ID}-{From}-{To}-{Towing Tug (skip jika kosong)}-{Plan Movement DD-MM-YY-HH-MM}
    
    var from      = (orderData.from      || '').trim();
    var to        = (orderData.to        || '').trim();
    var towingTug = (orderData.towingTug || '').trim();
    var planMovement = orderData.planMovement;
    
    // Format Plan Movement: DD-MM-YY-HH-MM
    var planStr = '';
    if (planMovement instanceof Date) {
      var dd   = planMovement.getDate().toString().padStart(2, '0');
      var mm   = (planMovement.getMonth() + 1).toString().padStart(2, '0');
      var yy   = planMovement.getFullYear().toString().slice(-2);
      var hh   = planMovement.getHours().toString().padStart(2, '0');
      var min  = planMovement.getMinutes().toString().padStart(2, '0');
      planStr  = dd + '-' + mm + '-' + yy + '-' + hh + '-' + min;
    }
    
    // Susun bagian-bagian nama file
    var parts = [orderId];
    if (from)        parts.push(from);
    if (to)          parts.push(to);
    if (towingTug)   parts.push(towingTug); // Skip jika kosong / "0"
    if (planStr)     parts.push(planStr);
    
    // Gabungkan dengan "-" lalu bersihkan karakter tidak valid untuk nama file
    var rawName = parts.join('-');
    var safeName = rawName.replace(/[\/\\:*?"<>|]/g, '').replace(/\s+/g, ' ').trim();
    
    var fileName = safeName + '.pdf';
    
    Logger.log('Generated file name: ' + fileName);
    return fileName;
    
  } catch (error) {
    Logger.log('ERROR in generateSpogFileName: ' + error.toString());
    // Fallback ke nama default
    return 'SPOG_' + orderId + '.pdf';
  }
}

// Download file dari Telegram lalu simpan ke Drive (dipertahankan untuk kompatibilitas).
function uploadFileToGoogleDrive(document, orderId, orderData) {
  var blob = downloadTelegramFile(document);
  if (!blob) return null;
  return saveSpogBlob(blob, orderId, orderData);
}

// Download file dokumen dari Telegram. Mengembalikan Blob atau null.
function downloadTelegramFile(document) {
  try {
    var fileId = document.file_id;
    var getFileUrl = TELEGRAM_API_URL + '/getFile?file_id=' + fileId;
    
    var fileInfoResponse = UrlFetchApp.fetch(getFileUrl);
    var fileInfo = JSON.parse(fileInfoResponse.getContentText());
    
    if (!fileInfo.ok) {
      Logger.log('Failed to get file info from Telegram');
      return null;
    }
    
    var filePath = fileInfo.result.file_path;
    var downloadUrl = 'https://api.telegram.org/file/bot' + BOT_TOKEN + '/' + filePath;
    
    Logger.log('Downloading file from: ' + downloadUrl);
    
    return UrlFetchApp.fetch(downloadUrl).getBlob();

  } catch (error) {
    Logger.log('ERROR in downloadTelegramFile: ' + error.toString());
    Logger.log('Error stack: ' + error.stack);
    return null;
  }
}

// Simpan Blob PDF SPOG ke folder Drive dengan nama standar. Mengembalikan URL atau null.
function saveSpogBlob(fileBlob, orderId, orderData) {
  try {
    Logger.log('Saving SPOG file for Order ID: ' + orderId);

    var fileName;
    if (orderData) {
      fileName = generateSpogFileName(orderId, orderData);
    } else {
      fileName = 'SPOG_' + orderId + '.pdf';
    }
    
    fileBlob.setName(fileName);
    Logger.log('File will be saved as: ' + fileName);
    
    // Upload ke Google Drive
    var folder = DriveApp.getFolderById(DRIVE_FOLDER_ID);
    var file = folder.createFile(fileBlob);
    
    // Set file to be viewable by anyone with the link
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    
    var fileUrl = file.getUrl();
    
    Logger.log('File uploaded successfully: ' + fileUrl);
    
    return fileUrl;
    
  } catch (error) {
    Logger.log('ERROR in saveSpogBlob: ' + error.toString());
    Logger.log('Error stack: ' + error.stack);
    return null;
  }
}

// ============================================================================
// INVOICE GENERATION FUNCTIONS
// ============================================================================

function generateInvoiceOrderNo(dateStr) {
  // Format: Inv-Order-{dd/mmm/yyyy}-{nomor urut}
  var dateParts = dateStr.split('/');
  var day = dateParts[0];
  var monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var month = monthNames[parseInt(dateParts[1]) - 1];
  var year = dateParts[2];
  
  var dateFormatted = day + '/' + month + '/' + year;
  
  // CEK NOMOR URUT DARI GOOGLE DRIVE FOLDER (BUKAN DARI SHEET)
  var folder = DriveApp.getFolderById(INVOICE_ORDER_FOLDER_ID);
  var files = folder.getFiles();
  
  var highestNum = 0;
  var targetPrefix = 'Invoice - Inv-Order-' + dateFormatted + '-';
  
  Logger.log('Checking existing files in folder for date: ' + dateFormatted);
  
  while (files.hasNext()) {
    var file = files.next();
    var fileName = file.getName();
    
    // Check jika file untuk tanggal yang sama
    if (fileName.indexOf(targetPrefix) === 0) {
      // Extract nomor urut dari nama file
      // Format: "Invoice - Inv-Order-23/Feb/2026-001"
      var numStr = fileName.substring(targetPrefix.length);
      var num = parseInt(numStr, 10);
      
      if (!isNaN(num) && num > highestNum) {
        highestNum = num;
        Logger.log('Found existing file: ' + fileName + ', number: ' + num);
      }
    }
  }
  
  var nextNum = highestNum + 1;
  var invoiceNo = 'Inv-Order-' + dateFormatted + '-' + nextNum.toString().padStart(3, '0');
  
  Logger.log('Generated Invoice No: ' + invoiceNo + ' (next number: ' + nextNum + ')');
  
  return invoiceNo;
}

function generateInvoiceCancelNo(dateStr) {
  // Format: Inv-CancelOrder-{dd/mmm/yyyy}-{nomor urut}
  var dateParts = dateStr.split('/');
  var day = dateParts[0];
  var monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var month = monthNames[parseInt(dateParts[1]) - 1];
  var year = dateParts[2];
  
  var dateFormatted = day + '/' + month + '/' + year;
  
  // CEK NOMOR URUT DARI GOOGLE DRIVE FOLDER (BUKAN DARI SHEET)
  var folder = DriveApp.getFolderById(INVOICE_CANCEL_FOLDER_ID);
  var files = folder.getFiles();
  
  var highestNum = 0;
  var targetPrefix = 'Invoice - Inv-CancelOrder-' + dateFormatted + '-';
  
  Logger.log('Checking existing files in folder for date: ' + dateFormatted);
  
  while (files.hasNext()) {
    var file = files.next();
    var fileName = file.getName();
    
    // Check jika file untuk tanggal yang sama
    if (fileName.indexOf(targetPrefix) === 0) {
      // Extract nomor urut dari nama file
      // Format: "Invoice - Inv-CancelOrder-23/Feb/2026-001"
      var numStr = fileName.substring(targetPrefix.length);
      var num = parseInt(numStr, 10);
      
      if (!isNaN(num) && num > highestNum) {
        highestNum = num;
        Logger.log('Found existing file: ' + fileName + ', number: ' + num);
      }
    }
  }
  
  var nextNum = highestNum + 1;
  var invoiceNo = 'Inv-CancelOrder-' + dateFormatted + '-' + nextNum.toString().padStart(3, '0');
  
  Logger.log('Generated Invoice No: ' + invoiceNo + ' (next number: ' + nextNum + ')');
  
  return invoiceNo;
}

function generateInvoiceOrderNoHybrid(dateStr) {
  var dateParts = dateStr.split('/');
  var day = dateParts[0];
  var monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var month = monthNames[parseInt(dateParts[1]) - 1];
  var year = dateParts[2];
  
  var dateFormatted = day + '/' + month + '/' + year;
  
  var highestNum = 0;
  
  // CEK 1: Dari Sheet InvoiceOrder
  var sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_INVOICE_ORDER);
  if (sheet && sheet.getLastRow() > 1) {
    var lastRow = sheet.getLastRow();
    var invoiceNos = sheet.getRange(2, 8, lastRow - 1, 1).getValues(); // Kolom H: Invoice Order No
    
    for (var i = 0; i < invoiceNos.length; i++) {
      var invNo = invoiceNos[i][0];
      if (invNo && invNo.toString().indexOf(dateFormatted) !== -1) {
        var parts = invNo.toString().split('-');
        var num = parseInt(parts[parts.length - 1], 10);
        if (!isNaN(num) && num > highestNum) {
          highestNum = num;
        }
      }
    }
  }
  
  Logger.log('Highest number from sheet: ' + highestNum);
  
  // CEK 2: Dari Google Drive Folder
  var folder = DriveApp.getFolderById(INVOICE_ORDER_FOLDER_ID);
  var files = folder.getFiles();
  var targetPrefix = 'Invoice - Inv-Order-' + dateFormatted + '-';
  
  while (files.hasNext()) {
    var file = files.next();
    var fileName = file.getName();
    
    if (fileName.indexOf(targetPrefix) === 0) {
      var numStr = fileName.substring(targetPrefix.length);
      var num = parseInt(numStr, 10);
      
      if (!isNaN(num) && num > highestNum) {
        highestNum = num;
      }
    }
  }
  
  Logger.log('Highest number from Drive folder: ' + highestNum);
  
  var nextNum = highestNum + 1;
  var invoiceNo = 'Inv-Order-' + dateFormatted + '-' + nextNum.toString().padStart(3, '0');
  
  Logger.log('Generated Invoice No: ' + invoiceNo);
  
  return invoiceNo;
}

function generateInvoiceCancelNoHybrid(dateStr) {
  var dateParts = dateStr.split('/');
  var day = dateParts[0];
  var monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var month = monthNames[parseInt(dateParts[1]) - 1];
  var year = dateParts[2];
  
  var dateFormatted = day + '/' + month + '/' + year;
  
  var highestNum = 0;
  
  // CEK 1: Dari Sheet InvoiceCancel
  var sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_INVOICE_CANCEL);
  if (sheet && sheet.getLastRow() > 1) {
    var lastRow = sheet.getLastRow();
    var invoiceNos = sheet.getRange(2, 11, lastRow - 1, 1).getValues(); // Kolom K: Invoice Cancel Order No
    
    for (var i = 0; i < invoiceNos.length; i++) {
      var invNo = invoiceNos[i][0];
      if (invNo && invNo.toString().indexOf(dateFormatted) !== -1) {
        var parts = invNo.toString().split('-');
        var num = parseInt(parts[parts.length - 1], 10);
        if (!isNaN(num) && num > highestNum) {
          highestNum = num;
        }
      }
    }
  }
  
  Logger.log('Highest number from sheet: ' + highestNum);
  
  // CEK 2: Dari Google Drive Folder
  var folder = DriveApp.getFolderById(INVOICE_CANCEL_FOLDER_ID);
  var files = folder.getFiles();
  var targetPrefix = 'Invoice - Inv-CancelOrder-' + dateFormatted + '-';
  
  while (files.hasNext()) {
    var file = files.next();
    var fileName = file.getName();
    
    if (fileName.indexOf(targetPrefix) === 0) {
      var numStr = fileName.substring(targetPrefix.length);
      var num = parseInt(numStr, 10);
      
      if (!isNaN(num) && num > highestNum) {
        highestNum = num;
      }
    }
  }
  
  Logger.log('Highest number from Drive folder: ' + highestNum);
  
  var nextNum = highestNum + 1;
  var invoiceNo = 'Inv-CancelOrder-' + dateFormatted + '-' + nextNum.toString().padStart(3, '0');
  
  Logger.log('Generated Invoice No: ' + invoiceNo);
  
  return invoiceNo;
}


function createInvoiceSheet(invoiceNo, dateValue, orders, type) {
  try {
    Logger.log('Creating invoice sheet for: ' + invoiceNo + ', type: ' + type);
    
    // ======================================
    // PILIH TEMPLATE & FOLDER
    // ======================================
    
    var templateId = (type === 'ORDER') 
      ? INVOICE_ORDER_TEMPLATE_ID 
      : INVOICE_CANCEL_TEMPLATE_ID;
      
    var folderId = (type === 'ORDER') 
      ? INVOICE_ORDER_FOLDER_ID 
      : INVOICE_CANCEL_FOLDER_ID;
    
    var templateFile = DriveApp.getFileById(templateId);
    var folder = DriveApp.getFolderById(folderId);
    var copiedFile = templateFile.makeCopy('Invoice - ' + invoiceNo, folder);
    
    Logger.log('Template copied, file ID: ' + copiedFile.getId());
    
    var ss = SpreadsheetApp.openById(copiedFile.getId());
    var sheet = ss.getSheets()[0];
    
    // ======================================
    // POPULATE HEADER
    // ======================================
    
    sheet.getRange('B1').setValue(invoiceNo);
    
    // 🔥 FIX UTAMA: gunakan Date object + paksa format
    sheet.getRange('B5')
         .setValue(dateValue)
         .setNumberFormat("dd mmmm yyyy");
    
    sheet.getRange('B6').setValue(INVOICE_TO);
    sheet.getRange('B7').setValue(INVOICE_ORDER_BY);
    sheet.getRange('B8').setValue(INVOICE_JABATAN);
    
    Logger.log('Header populated');
    
    // ======================================
    // POPULATE DATA ROW
    // ======================================
    
    var startRow = 11;
    
    for (var i = 0; i < orders.length; i++) {
      var order = orders[i];
      var rowNum = startRow + i;
      
      sheet.getRange(rowNum, 1).setValue(i + 1); // No
      sheet.getRange(rowNum, 2).setValue(order.orderId || '');
      
      // Plan Movement aman dari null
      if (order.planMovement instanceof Date) {
        sheet.getRange(rowNum, 3)
             .setValue(order.planMovement)
             .setNumberFormat("dd/mm/yyyy hh:mm");
      } else {
        sheet.getRange(rowNum, 3).setValue('');
      }
      
      sheet.getRange(rowNum, 4).setValue(order.fleet || '');
      sheet.getRange(rowNum, 5).setValue(order.from || '');
      sheet.getRange(rowNum, 6).setValue(order.to || '');
      sheet.getRange(rowNum, 7).setValue(order.towingTug || '0');
      
      // Border per baris
      sheet.getRange(rowNum, 1, 1, 7)
           .setBorder(true, true, true, true, true, true);
    }
    
    Logger.log('All rows populated');
    
    // ======================================
    // SET SHARING (VIEW ONLY)
    // ======================================
    
    copiedFile.setSharing(
      DriveApp.Access.ANYONE_WITH_LINK,
      DriveApp.Permission.VIEW
    );
    
    var sheetUrl = copiedFile.getUrl();
    
    Logger.log('Invoice sheet created successfully: ' + sheetUrl);
    
    return sheetUrl;
    
  } catch (error) {
    Logger.log('ERROR in createInvoiceSheet: ' + error.toString());
    Logger.log('Error stack: ' + error.stack);
    throw error;
  }
}

// ============================================================================
// TELEGRAM API
// ============================================================================

function sendMessage(chatId, text) {
  var url = TELEGRAM_API_URL + '/sendMessage';
  var payload = {
    chat_id: chatId,
    text: text,
    parse_mode: 'Markdown'
  };
  
  var options = {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };
  
  try {
    Logger.log('Sending message to chat ' + chatId + ' (length: ' + text.length + ' chars)');
    var response = UrlFetchApp.fetch(url, options);
    var responseCode = response.getResponseCode();
    var responseText = response.getContentText();
    
    Logger.log('Telegram API response code: ' + responseCode);
    
    if (responseCode === 200) {
      var result = JSON.parse(responseText);
      if (result.ok) {
        Logger.log('Message sent successfully');
        return true;
      } else {
        Logger.log('Telegram API returned ok=false: ' + responseText);
        return false;
      }
    } else {
      Logger.log('Telegram API returned error code ' + responseCode + ': ' + responseText);
      return false;
    }
  } catch (error) {
    Logger.log('ERROR sending message: ' + error.toString());
    Logger.log('Error stack: ' + error.stack);
    return false;
  }
}

// ============================================================================
// SCHEDULED TRIGGER - Auto GenInv setiap hari 00:01
// ============================================================================
function scheduledDailyGenInv() {
  try {
    Logger.log('=== START scheduledDailyGenInv ===');
    
    // Ambil tanggal KEMARIN (hari sebelumnya)
    // Karena order biasanya sudah complete di hari sebelumnya
    var today = new Date();
    
    // Kurangi 1 hari untuk mendapat tanggal kemarin
    var yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    
    // Format DD/MM/YYYY untuk tanggal kemarin
    var dd = yesterday.getDate().toString().padStart(2, '0');
    var mm = (yesterday.getMonth() + 1).toString().padStart(2, '0');
    var yyyy = yesterday.getFullYear();
    var dateStr = dd + '/' + mm + '/' + yyyy;
    
    Logger.log('Today is: ' + today.toDateString());
    Logger.log('Running auto GenInv for YESTERDAY: ' + dateStr);
    
    // Ambil Chat ID tujuan (ganti dengan Chat ID grup/channel Anda)
    var targetChatId = TELEGRAM_GROUP_CHAT_ID;
    
    // Jalankan GenInvOrder
    Logger.log('Running GenInvOrder for date: ' + dateStr);
    handleGenInvOrderCommand(targetChatId, '/GenInvOrder ' + dateStr);
    
    // Jeda 3 detik sebelum GenInvCancel
    Utilities.sleep(3000);
    
    // Jalankan GenInvCancel
    Logger.log('Running GenInvCancel for date: ' + dateStr);
    handleGenInvCancelCommand(targetChatId, '/GenInvCancel ' + dateStr);
    
    Logger.log('=== END scheduledDailyGenInv SUCCESS ===');
    
  } catch (error) {
    Logger.log('ERROR in scheduledDailyGenInv: ' + error.toString());
    Logger.log('Error stack: ' + error.stack);
  }
}

// ============================================================================
// SETUP TRIGGER - Jalankan sekali untuk setup auto schedule
// ============================================================================
function setupDailyTrigger() {
  // Hapus trigger lama jika ada
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'scheduledDailyGenInv') {
      ScriptApp.deleteTrigger(triggers[i]);
      Logger.log('Deleted old trigger');
    }
  }
  
  // Buat trigger baru - jalan setiap hari jam 00:01
  ScriptApp.newTrigger('scheduledDailyGenInv')
    .timeBased()
    .atHour(0)  // Jam 00:00 - 01:00 (sistem akan pilih waktu dalam range ini)
    .everyDays(1)
    .create();
  
  Logger.log('Daily trigger created successfully!');
  Logger.log('Will run scheduledDailyGenInv every day at ~00:01');
}

// ============================================================================
// TEST FUNCTION - Untuk test tanpa tunggu trigger
// ============================================================================
function testScheduledGenInv() {
  Logger.log('=== TESTING SCHEDULED GENINV ===');
  
  // Simulasi: Anggap sekarang tanggal 24/02/2026 jam 00:01
  // Maka akan generate invoice untuk tanggal 23/02/2026
  
  var today = new Date();
  var yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  
  var dd = yesterday.getDate().toString().padStart(2, '0');
  var mm = (yesterday.getMonth() + 1).toString().padStart(2, '0');
  var yyyy = yesterday.getFullYear();
  var dateStr = dd + '/' + mm + '/' + yyyy;
  
  Logger.log('Today: ' + today.toDateString());
  Logger.log('Will generate invoice for: ' + dateStr);
  
  // Call the actual function
  scheduledDailyGenInv();
  
  Logger.log('=== TEST COMPLETED ===');
}