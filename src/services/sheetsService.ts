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

function sanitizeCellValue(value: unknown): string | number {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : '';
  }
  return String(value);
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
      map.set(key, sanitizeCellValue(value));
    }
  }

  if (payload.results && typeof payload.results === 'object') {
    for (const [key, value] of Object.entries(payload.results)) {
      map.set(key, sanitizeCellValue(value));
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

  // IMPORTANT: Search SID_HEADER only in existingHeaders (columns already present in the sheet grid)
  const existingSidColIndex = hasExistingHeaders
    ? existingHeaders.indexOf(SID_HEADER)
    : -1;
  let matchedRowNumber: number | null = null;
  let totalExistingRows = 0;
  const existingSidRows: Array<[string, number]> = [];

  if (
    hasExistingHeaders &&
    existingSidColIndex >= 0 &&
    existingSidColIndex < targetSheet.columnCount
  ) {
    const sidColLetter = columnIndexToLetter(existingSidColIndex);
    const colRange = encodeURIComponent(
      `${quoteSheetTitle(targetSheet.title)}!${sidColLetter}:${sidColLetter}`
    );
    const colResp = await fetchGoogleJson<{ values?: string[][] }>(
      `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/${colRange}`,
      accessToken
    );

    const colValues = colResp.values ?? [];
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
      if (cellSid) {
        existingSidRows.push([cellSid, i + 1]);
        if (cellSid === payload.sid && matchedRowNumber === null) {
          matchedRowNumber = i + 1;
        }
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
    existingSidRows,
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
        valueInputOption: 'RAW',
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

interface SheetRuntimeCache {
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  sheetId: number;
  sheetTitle: string;
  rowCount: number;
  columnCount: number;
  headers: string[];
  sidToRow: Map<string, number>;
  nextAppendRow: number;
}

const sheetCacheMap = new Map<string, SheetRuntimeCache>();

function getCacheKey(spreadsheetId: string, sheetTitle: string): string {
  return `${spreadsheetId}::${sheetTitle}`;
}

export function invalidateSheetCache(
  spreadsheetId?: string,
  sheetTitle?: string
): void {
  if (!spreadsheetId) {
    sheetCacheMap.clear();
    return;
  }
  if (sheetTitle) {
    sheetCacheMap.delete(getCacheKey(spreadsheetId, sheetTitle));
    return;
  }
  for (const key of sheetCacheMap.keys()) {
    if (key.startsWith(`${spreadsheetId}::`)) {
      sheetCacheMap.delete(key);
    }
  }
}

export function hasMeaningfulPayloadData(payload: FormPayload): boolean {
  if (!payload) return false;
  if (
    payload.profile?.name?.trim() ||
    payload.profile?.dob?.trim() ||
    payload.profile?.phone?.trim()
  ) {
    return true;
  }

  if (payload.fields && typeof payload.fields === 'object') {
    for (const [key, value] of Object.entries(payload.fields)) {
      if (key.startsWith('TÓM TẮT |')) continue;
      if (typeof value === 'number' && value > 0) return true;
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (
          trimmed !== '' &&
          trimmed !== '0' &&
          trimmed !== '5' &&
          trimmed !== 'Nam' &&
          trimmed !== 'Có' &&
          trimmed !== 'Không'
        ) {
          return true;
        }
      }
    }
  }

  return false;
}

export async function upsertPayloadAuto(
  accessToken: string,
  spreadsheetId: string,
  preferredSheetTitle: string | undefined,
  payload: FormPayload
): Promise<{
  action: 'append' | 'update';
  rowNumber: number;
  columnCount: number;
  timestamp: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  sheetTitle: string;
}> {
  const initialCacheKey = preferredSheetTitle
    ? getCacheKey(spreadsheetId, preferredSheetTitle)
    : null;
  const cached = initialCacheKey ? sheetCacheMap.get(initialCacheKey) : undefined;

  // Cold path: inspect spreadsheet & populate in-memory row/header index
  if (!cached) {
    const plan = await prepareUpsertPlan(
      accessToken,
      spreadsheetId,
      preferredSheetTitle,
      payload
    );
    const res = await executeUpsertPlan(accessToken, plan);

    const sidToRow = new Map<string, number>(plan.existingSidRows);
    if (payload.sid) {
      sidToRow.set(payload.sid, res.rowNumber);
    }

    const nextAppendRow = Math.max(
      plan.totalExistingRows + 2,
      res.rowNumber + 1
    );

    sheetCacheMap.set(getCacheKey(plan.spreadsheetId, plan.sheetTitle), {
      spreadsheetTitle: plan.spreadsheetTitle,
      spreadsheetUrl: plan.spreadsheetUrl,
      sheetId: plan.sheetId,
      sheetTitle: plan.sheetTitle,
      rowCount: Math.max(plan.currentRowCount, res.rowNumber + 50),
      columnCount: Math.max(plan.currentColumnCount, plan.mergedHeaders.length + 10),
      headers: [...plan.mergedHeaders],
      sidToRow,
      nextAppendRow,
    });

    return {
      ...res,
      spreadsheetTitle: plan.spreadsheetTitle,
      spreadsheetUrl: plan.spreadsheetUrl,
      sheetTitle: plan.sheetTitle,
    };
  }

  // Warm fast-path: single write request for same SID with no structural changes
  const savedAtLabel = formatVietnamTimestamp();
  const payloadMap = buildPayloadColumnMap(payload, savedAtLabel);

  const mergedHeaders = [...cached.headers];
  const headerSet = new Set(mergedHeaders);
  let headersChanged = false;
  for (const key of payloadMap.keys()) {
    if (!headerSet.has(key)) {
      mergedHeaders.push(key);
      headerSet.add(key);
      headersChanged = true;
    }
  }

  const existingRow = payload.sid ? cached.sidToRow.get(payload.sid) : undefined;
  const action: 'append' | 'update' = existingRow ? 'update' : 'append';
  const targetRowNumber = existingRow ?? cached.nextAppendRow;

  const rowValues = mergedHeaders.map((header) => {
    const val = payloadMap.get(header);
    return val !== undefined ? val : '';
  });

  try {
    const neededCols = mergedHeaders.length;
    if (neededCols > cached.columnCount || targetRowNumber > cached.rowCount) {
      const nextColCount = Math.max(cached.columnCount, neededCols + 10);
      const nextRowCount = Math.max(cached.rowCount, targetRowNumber + 50);
      await fetchGoogleJson(
        `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
        accessToken,
        {
          method: 'POST',
          body: JSON.stringify({
            requests: [
              {
                updateSheetProperties: {
                  properties: {
                    sheetId: cached.sheetId,
                    gridProperties: {
                      columnCount: nextColCount,
                      rowCount: nextRowCount,
                      frozenRowCount: 1,
                    },
                  },
                  fields:
                    'gridProperties.columnCount,gridProperties.rowCount,gridProperties.frozenRowCount',
                },
              },
            ],
          }),
        }
      );
      cached.columnCount = nextColCount;
      cached.rowCount = nextRowCount;
    }

    const endColLetter = columnIndexToLetter(neededCols - 1);
    const quotedTitle = quoteSheetTitle(cached.sheetTitle);
    const valueUpdates: Array<{
      range: string;
      majorDimension: 'ROWS';
      values: Array<Array<string | number>>;
    }> = [];

    if (headersChanged) {
      valueUpdates.push({
        range: `${quotedTitle}!A1:${endColLetter}1`,
        majorDimension: 'ROWS',
        values: [mergedHeaders],
      });
    }

    valueUpdates.push({
      range: `${quotedTitle}!A${targetRowNumber}:${endColLetter}${targetRowNumber}`,
      majorDimension: 'ROWS',
      values: [rowValues],
    });

    await fetchGoogleJson(
      `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'RAW',
          data: valueUpdates,
        }),
      }
    );

    cached.headers = mergedHeaders;
    if (payload.sid) {
      cached.sidToRow.set(payload.sid, targetRowNumber);
    }
    if (action === 'append') {
      cached.nextAppendRow = Math.max(cached.nextAppendRow, targetRowNumber + 1);
    }

    return {
      action,
      rowNumber: targetRowNumber,
      columnCount: neededCols,
      timestamp: savedAtLabel,
      spreadsheetTitle: cached.spreadsheetTitle,
      spreadsheetUrl: cached.spreadsheetUrl,
      sheetTitle: cached.sheetTitle,
    };
  } catch (err) {
    // If cache went stale (e.g., sheet tab renamed/cleared), clear cache and retry once on cold path
    if (err instanceof GoogleApiError && err.status === 400) {
      invalidateSheetCache(spreadsheetId, cached.sheetTitle);
      return upsertPayloadAuto(
        accessToken,
        spreadsheetId,
        preferredSheetTitle,
        payload
      );
    }
    throw err;
  }
}

export async function fetchSheetPreview(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  maxRows = 100
): Promise<{ headers: string[]; rows: string[][] }> {
  const safeMaxRows = Math.max(2, Math.min(maxRows, 200));
  const range = encodeURIComponent(
    `${quoteSheetTitle(sheetTitle)}!1:${safeMaxRows}`
  );
  const resp = await fetchGoogleJson<{ values?: string[][] }>(
    `${SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/${range}`,
    accessToken
  );

  const values = resp.values ?? [];
  if (values.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = values[0].map((cell) => String(cell ?? ''));
  const rows = values.slice(1).map((row) =>
    headers.map((_, idx) => String(row[idx] ?? ''))
  );

  return { headers, rows };
}
