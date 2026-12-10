// Ready-to-deploy Google Apps Script bound to Google Sheet 15wawOLtIIn4JUVIYoB3jtlwkjksKQR63aeIrfkTR9dE
// Supports 24/7 direct student data intake + server-side Admin password auth + live Sheet reading (works on ANY domain without 404 or Firebase domain errors)
export const APPS_SCRIPT_CODE = `// Dán toàn bộ đoạn mã này vào: Google Sheet -> Tiện ích mở rộng -> Apps Script
// Nếu đã triển khai trước đó: bấm Triển khai -> Quản lý các bản triển khai -> biểu tượng bút chì (Sửa)
// -> Phiên bản: Phiên bản mới -> Triển khai (giữ nguyên URL cũ!)
// Nếu triển khai lần đầu: Triển khai -> Tùy chọn triển khai mới -> Ứng dụng web
// Thực thi dưới tên: Tôi (Me) | Ai có quyền truy cập: Bất kỳ ai (Anyone)

const SID_HEADER = 'Mã phiên [sid]';
const PROP_ADMIN_SALT = 'KTTV27_ADMIN_SALT';
const PROP_ADMIN_HASH = 'KTTV27_ADMIN_HASH';
const PROP_SESSION_SECRET = 'KTTV27_SESSION_SECRET';
const SESSION_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const MAX_LOGIN_ATTEMPTS = 10;
const LOGIN_WINDOW_SEC = 900; // 15 minutes

function doGet() {
  return jsonOut({ ok: true, service: 'KTTV2027_SHEET_WEBHOOK', adminSupported: true });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const payload = JSON.parse(raw);

    // 1) Safe health ping & Admin capability probe (never writes any row)
    if (payload && payload.ping === true) {
      const configured = isAdminConfigured_();
      return jsonOut({
        ok: true,
        pong: true,
        adminSupported: true,
        configured: configured,
        needsSetup: !configured,
      });
    }

    // 2) Server-side Admin status check
    if (payload && payload.action === 'admin_status') {
      const configured = isAdminConfigured_();
      return jsonOut({
        ok: true,
        adminSupported: true,
        configured: configured,
        needsSetup: !configured,
      });
    }

    // 3) One-time Admin password setup (stored salted+hashed in Script Properties)
    if (payload && payload.action === 'admin_setup') {
      if (isAdminConfigured_()) {
        return jsonOut({ ok: false, error: 'Mật khẩu Admin đã được thiết lập trước đó.' });
      }
      const password = typeof payload.password === 'string' ? payload.password : '';
      if (password.length < 6 || password.length > 128) {
        return jsonOut({ ok: false, error: 'Mật khẩu Admin cần dài từ 6 đến 128 ký tự.' });
      }
      const salt = randomHex_(16);
      const hash = hashPassword_(password, salt);
      const props = PropertiesService.getScriptProperties();
      props.setProperty(PROP_ADMIN_SALT, salt);
      props.setProperty(PROP_ADMIN_HASH, hash);
      const session = issueSessionToken_();
      return jsonOut({ ok: true, token: session.token, expiresAt: session.expiresAt });
    }

    // 4) Server-side Admin password login with rate limiting
    if (payload && payload.action === 'admin_login') {
      if (!isAdminConfigured_()) {
        return jsonOut({ ok: false, needsSetup: true, error: 'Chưa thiết lập mật khẩu Admin lần đầu.' });
      }
      if (isLoginRateLimited_()) {
        return jsonOut({ ok: false, error: 'Quá nhiều lần nhập sai. Vui lòng thử lại sau 15 phút.' });
      }
      const password = typeof payload.password === 'string' ? payload.password : '';
      if (!password) {
        return jsonOut({ ok: false, error: 'Vui lòng nhập mật khẩu Admin.' });
      }
      const props = PropertiesService.getScriptProperties();
      const salt = props.getProperty(PROP_ADMIN_SALT) || '';
      const expectedHash = props.getProperty(PROP_ADMIN_HASH) || '';
      const computedHash = hashPassword_(password, salt);
      if (!salt || !expectedHash || !constantTimeEqual_(computedHash, expectedHash)) {
        recordFailedLogin_();
        return jsonOut({ ok: false, error: 'Mật khẩu Admin không đúng. Vui lòng thử lại.' });
      }
      clearFailedLogins_();
      const session = issueSessionToken_();
      return jsonOut({ ok: true, token: session.token, expiresAt: session.expiresAt });
    }

    // 5) Protected Admin sheet reader (requires valid HMAC session token)
    if (payload && payload.action === 'admin_read_sheet') {
      const token = typeof payload.token === 'string' ? payload.token : '';
      if (!verifySessionToken_(token)) {
        return jsonOut({ ok: false, unauthorized: true, error: 'Phiên Admin đã hết hạn. Vui lòng đăng nhập lại.' });
      }
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      const sheet = ss.getSheets()[0];
      if (!sheet) {
        return jsonOut({ ok: false, error: 'Không tìm thấy trang tính nào.' });
      }
      const lastCol = sheet.getLastColumn();
      const lastRow = sheet.getLastRow();
      let headers = [];
      let rows = [];
      if (lastCol > 0 && lastRow >= 1) {
        const maxRows = Math.min(lastRow, 501);
        const values = sheet.getRange(1, 1, maxRows, lastCol).getDisplayValues();
        headers = values[0].map(function (h) { return String(h || '').trim(); });
        rows = values.slice(1).filter(function (r) {
          return r.some(function (cell) { return String(cell || '').trim() !== ''; });
        });
      }
      return jsonOut({
        ok: true,
        spreadsheetId: ss.getId(),
        spreadsheetTitle: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        sheetTitle: sheet.getName(),
        headers: headers,
        rows: rows,
      });
    }

    // 6) Public student submission intake (write/upsert directly into Row N)
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheets()[0];
    if (!sheet) {
      return jsonOut({ ok: false, error: 'Không tìm thấy trang tính nào.' });
    }

    const nowVN = Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'HH:mm:ss dd/MM/yyyy');
    const dataMap = buildDataMap(payload, nowVN);
    const sid = String(payload.sid || '').trim();

    const lastCol = sheet.getLastColumn();
    const lastRow = sheet.getLastRow();
    let headers = lastCol > 0
      ? sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) { return String(h || '').trim(); })
      : [];

    const hasHeaders = headers.some(function (h) { return h.length > 0; });
    if (!hasHeaders) headers = [];

    const headerSet = {};
    headers.forEach(function (h) { if (h) headerSet[h] = true; });

    let headersChanged = !hasHeaders;
    Object.keys(dataMap).forEach(function (key) {
      if (!headerSet[key]) {
        headers.push(key);
        headerSet[key] = true;
        headersChanged = true;
      }
    });

    if (headersChanged) {
      if (sheet.getMaxColumns() < headers.length) {
        sheet.insertColumnsAfter(sheet.getMaxColumns(), headers.length - sheet.getMaxColumns() + 5);
      }
      const headerRange = sheet.getRange(1, 1, 1, headers.length);
      headerRange.setValues([headers]);
      if (!hasHeaders) {
        headerRange.setBackground('#06432c').setFontColor('#f5d062').setFontWeight('bold');
        sheet.setFrozenRows(1);
      }
    }

    // Tìm dòng trùng Mã phiên [sid] để cập nhật tại chỗ, nếu chưa có thì thêm dòng mới
    const sidColIdx = headers.indexOf(SID_HEADER);
    let targetRow = -1;
    if (sid && sidColIdx >= 0 && lastRow >= 2) {
      const sidVals = sheet.getRange(2, sidColIdx + 1, lastRow - 1, 1).getValues();
      for (let i = 0; i < sidVals.length; i++) {
        if (String(sidVals[i][0] || '').trim() === sid) {
          targetRow = i + 2;
          break;
        }
      }
    }

    const action = targetRow >= 2 ? 'update' : 'append';
    if (targetRow < 2) {
      targetRow = Math.max(2, sheet.getLastRow() + 1);
    }

    const rowValues = headers.map(function (h) {
      const v = dataMap[h];
      return v === undefined || v === null ? '' : v;
    });

    const rowRange = sheet.getRange(targetRow, 1, 1, headers.length);
    const phoneColIdx = headers.indexOf('Số điện thoại');
    if (phoneColIdx >= 0) {
      sheet.getRange(targetRow, phoneColIdx + 1).setNumberFormat('@');
    }
    const fSdtIdx = headers.indexOf('Tài chính | Số điện thoại [f_sdt]');
    if (fSdtIdx >= 0) {
      sheet.getRange(targetRow, fSdtIdx + 1).setNumberFormat('@');
    }

    rowRange.setValues([rowValues]);

    return jsonOut({
      ok: true,
      action: action,
      rowNumber: targetRow,
      columnCount: headers.length,
      timestamp: nowVN,
      sheetTitle: sheet.getName(),
    });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    lock.releaseLock();
  }
}

function isAdminConfigured_() {
  const props = PropertiesService.getScriptProperties();
  return Boolean(props.getProperty(PROP_ADMIN_SALT) && props.getProperty(PROP_ADMIN_HASH));
}

function getOrCreateSessionSecret_() {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty(PROP_SESSION_SECRET);
  if (!secret) {
    secret = randomHex_(32);
    props.setProperty(PROP_SESSION_SECRET, secret);
  }
  return secret;
}

function randomHex_(bytesLen) {
  let out = '';
  for (let i = 0; i < bytesLen; i++) {
    const seed = Utilities.getUuid() + ':' + Date.now() + ':' + Math.random() + ':' + i;
    const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, seed);
    const b = (digest[i % digest.length] + 256) % 256;
    out += ('0' + b.toString(16)).slice(-2);
  }
  return out;
}

function bytesToHex_(bytes) {
  return bytes.map(function (b) {
    return ('0' + ((b + 256) % 256).toString(16)).slice(-2);
  }).join('');
}

function hashPassword_(password, salt) {
  let acc = salt + ':' + password;
  for (let i = 0; i < 64; i++) {
    acc = bytesToHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, acc + ':' + salt));
  }
  return acc;
}

function constantTimeEqual_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function issueSessionToken_() {
  const expiresAt = Date.now() + SESSION_TTL_MS;
  const nonce = randomHex_(12);
  const body = Utilities.base64EncodeWebSafe(JSON.stringify({ exp: expiresAt, jti: nonce }));
  const secret = getOrCreateSessionSecret_();
  const sigBytes = Utilities.computeHmacSha256Signature(body, secret);
  const sig = Utilities.base64EncodeWebSafe(sigBytes);
  return { token: body + '.' + sig, expiresAt: expiresAt };
}

function verifySessionToken_(token) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const body = parts[0];
  const sig = parts[1];
  const secret = getOrCreateSessionSecret_();
  const expectedSig = Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(body, secret));
  if (!constantTimeEqual_(sig, expectedSig)) return false;
  try {
    const decoded = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(body)).getDataAsString());
    return Boolean(decoded && typeof decoded.exp === 'number' && decoded.exp > Date.now());
  } catch (e) {
    return false;
  }
}

function isLoginRateLimited_() {
  const cache = CacheService.getScriptCache();
  const count = Number(cache.get('KTTV27_LOGIN_FAILS') || '0');
  return count >= MAX_LOGIN_ATTEMPTS;
}

function recordFailedLogin_() {
  const cache = CacheService.getScriptCache();
  const count = Number(cache.get('KTTV27_LOGIN_FAILS') || '0') + 1;
  cache.put('KTTV27_LOGIN_FAILS', String(count), LOGIN_WINDOW_SEC);
}

function clearFailedLogins_() {
  CacheService.getScriptCache().remove('KTTV27_LOGIN_FAILS');
}

function buildDataMap(payload, savedAt) {
  const map = {};
  const p = (payload && payload.profile) ? payload.profile : {};
  map['Thời gian lưu'] = savedAt;
  map[SID_HEADER] = String(payload.sid || '');
  map['Số liệu mẫu [demo]'] = String(payload.demo || '');
  map['Họ và tên'] = String(p.name || '');
  map['Ngày sinh'] = String(p.dob || '');
  map['Giới tính'] = String(p.gender || '');
  map['Số điện thoại'] = String(p.phone || '');

  if (payload && payload.fields && typeof payload.fields === 'object') {
    Object.keys(payload.fields).forEach(function (k) {
      map[k] = payload.fields[k];
    });
  }
  if (payload && payload.results && typeof payload.results === 'object') {
    Object.keys(payload.results).forEach(function (k) {
      map[k] = String(payload.results[k] == null ? '' : payload.results[k]);
    });
  }
  return map;
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
`;
