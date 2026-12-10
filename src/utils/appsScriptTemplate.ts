// Ready-to-deploy Google Apps Script bound to Google Sheet 15wawOLtIIn4JUVIYoB3jtlwkjksKQR63aeIrfkTR9dE
export const APPS_SCRIPT_CODE = `// Dán toàn bộ đoạn mã này vào: Google Sheet -> Tiện ích mở rộng -> Apps Script
// Sau đó bấm: Triển khai (Deploy) -> Tùy chọn triển khai mới -> Loại: Ứng dụng web
// Thực thi dưới tên: Tôi (Me) | Ai có quyền truy cập: Bất kỳ ai (Anyone)

const SID_HEADER = 'Mã phiên [sid]';

function doGet() {
  return ContentService
    .createTextOutput(JSON.stringify({ ok: true, service: 'KTTV2027_SHEET_WEBHOOK' }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const payload = JSON.parse(raw);

    if (payload && payload.ping === true) {
      return jsonOut({ ok: true, pong: true });
    }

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
    // Giữ nguyên số 0 đầu của số điện thoại bằng định dạng văn bản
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
