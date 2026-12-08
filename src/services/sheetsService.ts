import type {
  DriveSpreadsheetFile,
  FormPayload,
  SheetTabInfo,
  SpreadsheetMetadata,
  UpsertPlan,
} from '../types/sheets';

const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';

export const SID_HEADER = 'Mã phiên [sid]';

export class GoogleApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'GoogleApiError';
    this.status = status;
  }
}

async function fetchGoogleJson<T>(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let errorMessage = `Lỗi kết nối Google API (${response.status})`;
    try {
      const errBody = await response.json();
      if (errBody?.error?.message) {
        errorMessage = errBody.error.message;
      }
    } catch {
      // Ignore JSON parse errors on error response
    }
    throw new GoogleApiError(errorMessage, response.status);
  }

  return (await response.json()) as T;
}

export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch?.[1]) {
    return urlMatch[1];
  }

  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

export function columnIndexToLetter(index: number): string {
  let n = index + 1;
  let letters = '';
  while (n > 0) {
    const remainder = (n - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function quoteSheetTitle(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

export function formatVietnamTimestamp(date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  return formatter.format(date);
}

export async function listAppSpreadsheets(
  accessToken: string
): Promise<DriveSpreadsheetFile[]> {
  const query = encodeURIComponent(
    "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false"
  );
  const fields = encodeURIComponent(
    'files(id,name,modifiedTime,webViewLink)'
  );
  const orderBy = encodeURIComponent('modifiedTime desc');

  const data = await fetchGoogleJson<{ files?: DriveSpreadsheetFile[] }>(
    `${DRIVE_FILES_API}?q=${query}&fields=${fields}&orderBy=${orderBy}&pageSize=25`,
    accessToken
  );

  return data.files ?? [];
}

interface RawSpreadsheetResponse {
  spreadsheetId: string;
  spreadsheetUrl?: string;
  properties?: { title?: string };
  sheets?: Array<{
    properties?: {
      sheetId?: number;
      title?: string;
      index?: number;
      gridProperties?: {
        rowCount?: number;
        columnCount?: number;
      };
    };
  }>;
}

function mapSpreadsheetMetadata(raw: RawSpreadsheetResponse): SpreadsheetMetadata {
  const sheets: SheetTabInfo[] = (raw.sheets ?? []).map((s, idx) => ({
    sheetId: s.properties?.sheetId ?? 0,
    title: s.properties?.title ?? `Trang ${idx + 1}`,
    index: s.properties?.index ?? idx,
    rowCount: s.properties?.gridProperties?.rowCount ?? 1000,
    columnCount: s.properties?.gridProperties?.columnCount ?? 26,
  }));

  return {
    spreadsheetId: raw.spreadsheetId,
    title: raw.properties?.title ?? 'Bảng tính Google Sheets',
    spreadsheetUrl:
      raw.spreadsheetUrl ??
      `https://docs.google.com/spreadsheets/d/${raw.spreadsheetId}/edit`,
    sheets,
  };
}

export async function getSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetMetadata> {
  const fields = encodeURIComponent(
    'spreadsheetId,spreadsheetUrl,properties.title,sheets(properties(sheetId,title,index,gridProperties(rowCount,columnCount)))'
  );
  const raw = await fetchGoogleJson<RawSpreadsheetResponse>(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}?fields=${fields}`,
    accessToken
  );
  return mapSpreadsheetMetadata(raw);
}

export async function createSpreadsheetInDrive(
  accessToken: string,
  title: string,
  tabTitle = 'DuLieu_KTTV2027'
): Promise<SpreadsheetMetadata> {
  const raw = await fetchGoogleJson<RawSpreadsheetResponse>(
    SHEETS_API,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        properties: {
          title: title.trim() || 'Kiến Tạo Thịnh Vượng 2027 - Dữ liệu học viên',
          locale: 'vi_VN',
          timeZone: 'Asia/Ho_Chi_Minh',
        },
        sheets: [
          {
            properties: {
              title: tabTitle.trim() || 'DuLieu_KTTV2027',
              gridProperties: {
                rowCount: 1000,
                columnCount: 180,
                frozenRowCount: 1,
              },
            },
          },
        ],
      }),
    }
  );

  return mapSpreadsheetMetadata(raw);
}

function buildPayloadColumnMap(
  payload: FormPayload,
  savedAtLabel: string
): Map<string, string | number> {
  const map = new Map<string, string | number>();

  map.set('Thời gian lưu', savedAtLabel);
  map.set(SID_HEADER, payload.sid || '');
  map.set('Số liệu mẫu [demo]', payload.demo || '');
  map.set('Họ và tên', payload.profile?.name || '');
  map.set('Ngày sinh', payload.profile?.dob || '');
  map.set('Giới tính', payload.profile?.gender || '');
  map.set('Số điện thoại', payload.profile?.phone || '');

  if (payload.fields && typeof payload.fields === 'object') {
    for (const [key, value] of Object.entries(payload.fields)) {
      map.set(key, value === null || value === undefined ? '' : value);
    }
  }

  if (payload.results && typeof payload.results === 'object') {
    for (const [key, value] of Object.entries(payload.results)) {
      map.set(key, value === null || value === undefined ? '' : value);
    }
  }

  return map;
}

export async function prepareUpsertPlan(
  accessToken: string,
  spreadsheetId: string,
  preferredSheetTitle: string | undefined,
  payload: FormPayload
): Promise<UpsertPlan> {
  const metadata = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  if (metadata.sheets.length === 0) {
    throw new Error('Bảng tính không có trang tính (tab) nào để lưu dữ liệu.');
  }

  const targetSheet =
    metadata.sheets.find((s) => s.title === preferredSheetTitle) ??
    metadata.sheets[0];

  const savedAtLabel = formatVietnamTimestamp();
  const payloadMap = buildPayloadColumnMap(payload, savedAtLabel);

  // Read row 1 headers
  const headerRange = encodeURIComponent(
    `${quoteSheetTitle(targetSheet.title)}!1:1`
  );
  const headerResp = await fetchGoogleJson<{ values?: string[][] }>(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/${headerRange}`,
    accessToken
  );

  const rawHeaders = headerResp.values?.[0] ?? [];
  const existingHeaders = rawHeaders.map((h) => String(h ?? '').trim());
  const hasExistingHeaders = existingHeaders.some((h) => h.length > 0);

  const mergedHeaders = hasExistingHeaders ? [...existingHeaders] : [];
  const existingHeaderSet = new Set(mergedHeaders);

  let newHeaderCount = 0;
  for (const key of payloadMap.keys()) {
    if (!existingHeaderSet.has(key)) {
      mergedHeaders.push(key);
      existingHeaderSet.add(key);
      newHeaderCount++;
    }
  }

  const sidColumnIndex = mergedHeaders.indexOf(SID_HEADER);
  let matchedRowNumber: number | null = null;
  let totalExistingRows = 0;

  if (hasExistingHeaders && sidColumnIndex >= 0) {
    const sidColLetter = columnIndexToLetter(sidColumnIndex);
    const colRange = encodeURIComponent(
      `${quoteSheetTitle(targetSheet.title)}!${sidColLetter}:${sidColLetter}`
    );
    const colResp = await fetchGoogleJson<{ values?: string[][] }>(
      `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/${colRange}`,
      accessToken
    );

    const colValues = colResp.values ?? [];
    // Also check column A in case existing rows have empty SID
    const colARange = encodeURIComponent(
      `${quoteSheetTitle(targetSheet.title)}!A:A`
    );
    const colAResp = await fetchGoogleJson<{ values?: string[][] }>(
      `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/${colARange}`,
      accessToken
    );
    const colAValues = colAResp.values ?? [];
    const maxRowLen = Math.max(colValues.length, colAValues.length);
    totalExistingRows = Math.max(0, maxRowLen - 1);

    for (let i = 1; i < colValues.length; i++) {
      const cellSid = String(colValues[i]?.[0] ?? '').trim();
      if (cellSid && cellSid === payload.sid) {
        matchedRowNumber = i + 1;
        break;
      }
    }
  } else if (hasExistingHeaders) {
    const colARange = encodeURIComponent(
      `${quoteSheetTitle(targetSheet.title)}!A:A`
    );
    const colAResp = await fetchGoogleJson<{ values?: string[][] }>(
      `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/${colARange}`,
      accessToken
    );
    totalExistingRows = Math.max(0, (colAResp.values?.length ?? 1) - 1);
  }

  const targetRowNumber =
    matchedRowNumber !== null ? matchedRowNumber : totalExistingRows + 2;

  const rowValues = mergedHeaders.map((header) => {
    const val = payloadMap.get(header);
    return val !== undefined ? val : '';
  });

  return {
    spreadsheetId: metadata.spreadsheetId,
    spreadsheetTitle: metadata.title,
    spreadsheetUrl: metadata.spreadsheetUrl,
    sheetId: targetSheet.sheetId,
    sheetTitle: targetSheet.title,
    currentRowCount: targetSheet.rowCount,
    currentColumnCount: targetSheet.columnCount,
    action: matchedRowNumber !== null ? 'update' : 'append',
    targetRowNumber,
    existingHeaders: hasExistingHeaders ? existingHeaders : [],
    mergedHeaders,
    newHeaderCount,
    headersChanged: !hasExistingHeaders || newHeaderCount > 0,
    isNewHeaderInit: !hasExistingHeaders,
    rowValues,
    totalExistingRows,
    payload,
    savedAtLabel,
  };
}

export async function executeUpsertPlan(
  accessToken: string,
  plan: UpsertPlan
): Promise<{
  action: 'append' | 'update';
  rowNumber: number;
  columnCount: number;
  timestamp: string;
}> {
  const neededCols = plan.mergedHeaders.length;
  const neededRows = plan.targetRowNumber;

  const structuralRequests: unknown[] = [];

  if (
    neededCols > plan.currentColumnCount ||
    neededRows > plan.currentRowCount
  ) {
    structuralRequests.push({
      updateSheetProperties: {
        properties: {
          sheetId: plan.sheetId,
          gridProperties: {
            columnCount: Math.max(plan.currentColumnCount, neededCols + 10),
            rowCount: Math.max(plan.currentRowCount, neededRows + 50),
            frozenRowCount: 1,
          },
        },
        fields:
          'gridProperties.columnCount,gridProperties.rowCount,gridProperties.frozenRowCount',
      },
    });
  }

  if (plan.isNewHeaderInit) {
    structuralRequests.push({
      repeatCell: {
        range: {
          sheetId: plan.sheetId,
          startRowIndex: 0,
          endRowIndex: 1,
          startColumnIndex: 0,
          endColumnIndex: neededCols,
        },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 0.024, green: 0.263, blue: 0.173 },
            textFormat: {
              bold: true,
              foregroundColor: { red: 0.961, green: 0.816, blue: 0.384 },
            },
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat)',
      },
    });
  }

  if (structuralRequests.length > 0) {
    await fetchGoogleJson(
      `${SHEETS_API}/${encodeURIComponent(plan.spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ requests: structuralRequests }),
      }
    );
  }

  const endColLetter = columnIndexToLetter(neededCols - 1);
  const quotedTitle = quoteSheetTitle(plan.sheetTitle);

  const valueUpdates: Array<{
    range: string;
    majorDimension: 'ROWS';
    values: Array<Array<string | number>>;
  }> = [];

  if (plan.headersChanged) {
    valueUpdates.push({
      range: `${quotedTitle}!A1:${endColLetter}1`,
      majorDimension: 'ROWS',
      values: [plan.mergedHeaders],
    });
  }

  valueUpdates.push({
    range: `${quotedTitle}!A${plan.targetRowNumber}:${endColLetter}${plan.targetRowNumber}`,
    majorDimension: 'ROWS',
    values: [plan.rowValues],
  });

  await fetchGoogleJson(
    `${SHEETS_API}/${encodeURIComponent(plan.spreadsheetId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: valueUpdates,
      }),
    }
  );

  return {
    action: plan.action,
    rowNumber: plan.targetRowNumber,
    columnCount: neededCols,
    timestamp: plan.savedAtLabel,
  };
}
