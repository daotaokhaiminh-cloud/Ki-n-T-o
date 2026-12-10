export interface FormProfile {
  name: string;
  dob: string;
  gender: string;
  phone: string;
}

export interface FormPayload {
  token: string;
  sid: string;
  seq: number;
  demo: string;
  profile: FormProfile;
  fields: Record<string, string | number>;
  results: Record<string, string>;
}

export interface DriveSpreadsheetFile {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface SheetTabInfo {
  sheetId: number;
  title: string;
  index: number;
  rowCount: number;
  columnCount: number;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  sheets: SheetTabInfo[];
}

export interface UpsertPlan {
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  sheetId: number;
  sheetTitle: string;
  currentRowCount: number;
  currentColumnCount: number;
  action: 'append' | 'update';
  targetRowNumber: number;
  existingHeaders: string[];
  mergedHeaders: string[];
  newHeaderCount: number;
  headersChanged: boolean;
  isNewHeaderInit: boolean;
  rowValues: (string | number)[];
  totalExistingRows: number;
  existingSidRows: Array<[string, number]>;
  payload: FormPayload;
  savedAtLabel: string;
}

export interface SyncRecord {
  timestamp: string;
  action: 'append' | 'update';
  rowNumber: number;
  columnCount: number;
  spreadsheetTitle: string;
  sheetTitle: string;
  profileName: string;
  sid: string;
}

export interface SyncLogEntry {
  id: string;
  timestamp: string;
  status: 'success' | 'error';
  message: string;
}

export interface ServerSubmissionRecord {
  sid: string;
  payload: FormPayload;
  receivedAt: string;
  updatedAt: string;
  syncedToSheet: boolean;
  syncedSeq: number;
  sheetRowNumber: number | null;
  syncedAt: string | null;
}

