import type { FormPayload, ServerSubmissionRecord } from '../types/sheets';

export class ApiRequestError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
  }
}

const APPS_SCRIPT_URL_REGEX =
  /^https:\/\/script\.google\.com\/macros\/s\/[a-zA-Z0-9_-]{20,}\/exec$/;

// Public write-only Google Apps Script form intake endpoint bound to the fixed Google Sheet.
// Used automatically as a fallback when the app is opened via a static-only Share URL where /api/* is unavailable (404).
const FALLBACK_PUBLIC_INTAKE_URL =
  'https://script.google.com/macros/s/AKfycbzHGNJ8Mc0G67aY-lJFGyk2kCpTatXxSEGN5p4kg6NmB4OtmC9SedPCPpv833IffaIy/exec';

let backendAvailableHint: boolean | null = null;

function getPublicIntakeWebhookUrl(): string | null {
  const envUrl = (
    (import.meta as unknown as { env?: Record<string, string | undefined> })
      .env?.VITE_SHEET_WEBHOOK_URL ?? ''
  ).trim();
  if (envUrl && APPS_SCRIPT_URL_REGEX.test(envUrl)) {
    return envUrl;
  }
  if (APPS_SCRIPT_URL_REGEX.test(FALLBACK_PUBLIC_INTAKE_URL)) {
    return FALLBACK_PUBLIC_INTAKE_URL;
  }
  return null;
}

export function isDirectIntakeAvailable(): boolean {
  return Boolean(getPublicIntakeWebhookUrl());
}

/**
 * Derives a stable per-person SID when a valid phone number is present so
 * multiple people submitting on the same device never overwrite each other,
 * while edits by the same person update their exact row in-place.
 */
export function deriveStablePersonSid(payload: FormPayload): string {
  const existingSid = (payload.sid || '').trim();
  if (existingSid.startsWith('test_') || existingSid.startsWith('p_')) {
    return existingSid;
  }
  const phoneDigits = (payload.profile?.phone || '').replace(/\D/g, '');
  if (phoneDigits.length >= 9 && phoneDigits.length <= 12) {
    return `p_${phoneDigits}`;
  }
  if (existingSid && /^[a-zA-Z0-9_-]{3,80}$/.test(existingSid)) {
    return existingSid;
  }
  return `sid_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.toLowerCase().includes('application/json');
  const data = isJson
    ? ((await res.json().catch(() => ({}))) as T & { error?: string })
    : ({} as T & { error?: string });

  if (!res.ok) {
    throw new ApiRequestError(
      data?.error || `Lỗi máy chủ (${res.status})`,
      res.status
    );
  }
  if (!isJson) {
    throw new ApiRequestError('Máy chủ API không khả dụng trên liên kết tĩnh này.', 404);
  }
  return data;
}

function formatLocalVietnamNow(): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date());
  } catch {
    return new Date().toLocaleString('vi-VN');
  }
}

/**
 * Sends a student submission directly to the public write-only Google Apps Script Web App
 * using a CORS-simple text/plain POST. Used automatically when /api/submissions is unavailable (e.g., static Share URL).
 */
async function submitPayloadDirectToAppsScript(payload: FormPayload): Promise<{
  ok: boolean;
  sid: string;
  seq: number;
  receivedAt: string;
  syncedToSheet: boolean;
  sheetRowNumber: number | null;
}> {
  const intakeUrl = getPublicIntakeWebhookUrl();
  if (!intakeUrl) {
    throw new ApiRequestError('Chưa cấu hình đường dẫn nhận dữ liệu 24/7.', 503);
  }

  const body = JSON.stringify(payload);
  const res = await fetch(intakeUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body,
    redirect: 'follow',
    keepalive: body.length < 60_000,
  });

  if (!res.ok) {
    throw new ApiRequestError(
      `Không thể gửi dữ liệu tới Google Sheet (${res.status}).`,
      res.status
    );
  }

  const parsed = (await res.json().catch(() => null)) as {
    ok?: boolean;
    rowNumber?: number;
    timestamp?: string;
    error?: string;
  } | null;

  if (!parsed || parsed.ok !== true) {
    throw new ApiRequestError(
      parsed?.error || 'Google Sheet từ chối bản ghi.',
      502
    );
  }

  return {
    ok: true,
    sid: payload.sid,
    seq: payload.seq,
    receivedAt: parsed.timestamp || formatLocalVietnamNow(),
    syncedToSheet: true,
    sheetRowNumber:
      typeof parsed.rowNumber === 'number' && parsed.rowNumber >= 2
        ? parsed.rowNumber
        : null,
  };
}

export async function submitPayloadToServer(payload: FormPayload): Promise<{
  ok: boolean;
  sid: string;
  seq: number;
  receivedAt: string;
  syncedToSheet?: boolean;
  sheetRowNumber?: number | null;
}> {
  const body = JSON.stringify(payload);

  // If we already detected static-only hosting (no Express backend), send directly to Apps Script without hitting 404
  if (backendAvailableHint === false) {
    return submitPayloadDirectToAppsScript(payload);
  }

  try {
    const res = await fetch('/api/submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: body.length < 60_000,
    });
    const parsed = await parseJsonResponse<{
      ok: boolean;
      sid: string;
      seq: number;
      receivedAt: string;
      syncedToSheet?: boolean;
      sheetRowNumber?: number | null;
    }>(res);
    backendAvailableHint = true;
    return parsed;
  } catch (err) {
    // On static-only Share URLs where /api/* returns 404/405 or HTML, seamlessly fall back to direct Apps Script delivery
    if (
      err instanceof ApiRequestError &&
      (err.status === 404 || err.status === 405)
    ) {
      backendAvailableHint = false;
      return submitPayloadDirectToAppsScript(payload);
    }
    // Also fall back to direct Apps Script if the Express server is unreachable
    if (isDirectIntakeAvailable()) {
      try {
        return await submitPayloadDirectToAppsScript(payload);
      } catch {
        // Re-throw original error below if direct fallback also fails
      }
    }
    throw err;
  }
}

export function sendBeaconPayload(payload: FormPayload): boolean {
  if (typeof navigator === 'undefined' || !navigator.sendBeacon) {
    return false;
  }
  try {
    const serialized = JSON.stringify(payload);
    if (serialized.length > 60_000) return false;
    const blob = new Blob([serialized], {
      type: 'text/plain;charset=utf-8',
    });

    if (backendAvailableHint === false) {
      const intakeUrl = getPublicIntakeWebhookUrl();
      return intakeUrl ? navigator.sendBeacon(intakeUrl, blob) : false;
    }

    const sentToServer = navigator.sendBeacon('/api/submissions', blob);
    if (!sentToServer) {
      const intakeUrl = getPublicIntakeWebhookUrl();
      if (intakeUrl) {
        return navigator.sendBeacon(intakeUrl, blob);
      }
    }
    return sentToServer;
  } catch {
    return false;
  }
}

export async function getAdminAuthStatus(): Promise<{
  configured: boolean;
  needsSetup: boolean;
  backendAvailable: boolean;
}> {
  try {
    const res = await fetch('/api/admin/status');
    const data = await parseJsonResponse<{
      configured: boolean;
      needsSetup: boolean;
    }>(res);
    backendAvailableHint = true;
    return {
      configured: Boolean(data.configured),
      needsSetup: Boolean(data.needsSetup),
      backendAvailable: true,
    };
  } catch (err) {
    if (
      err instanceof ApiRequestError &&
      (err.status === 404 || err.status === 405)
    ) {
      backendAvailableHint = false;
      return {
        configured: false,
        needsSetup: false,
        backendAvailable: false,
      };
    }
    throw err;
  }
}

export async function setupAdminPassword(
  password: string
): Promise<{ ok: boolean; token: string; expiresAt: number }> {
  const res = await fetch('/api/admin/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  return parseJsonResponse(res);
}

export async function loginAdmin(
  password: string
): Promise<{ ok: boolean; token: string; expiresAt: number }> {
  const res = await fetch('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  return parseJsonResponse(res);
}

export async function logoutAdmin(adminToken: string): Promise<void> {
  await fetch('/api/admin/logout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
  }).catch(() => {});
}

export async function fetchServerSubmissions(
  adminToken: string,
  onlyPending = false
): Promise<{
  submissions: ServerSubmissionRecord[];
  total: number;
  pendingCount: number;
  syncedCount: number;
}> {
  const url = onlyPending
    ? '/api/admin/submissions?pending=1'
    : '/api/admin/submissions';
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  return parseJsonResponse(res);
}

export async function markServerSubmissionsSynced(
  adminToken: string,
  items: Array<{
    sid: string;
    seq: number;
    rowNumber: number;
    syncedAt: string;
  }>
): Promise<{ ok: boolean; updated: number }> {
  const res = await fetch('/api/admin/submissions/mark-synced', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ items }),
  });
  return parseJsonResponse(res);
}

export interface WebhookConfigStatus {
  configured: boolean;
  source: 'env' | 'saved' | 'default' | 'none';
  maskedUrl: string;
  lastSuccessAt: string | null;
  lastError: string | null;
}

export async function getWebhookConfig(
  adminToken: string
): Promise<WebhookConfigStatus> {
  const res = await fetch('/api/admin/webhook', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  return parseJsonResponse(res);
}

export async function saveWebhookConfig(
  adminToken: string,
  webhookUrl: string
): Promise<{
  ok: boolean;
  status: WebhookConfigStatus;
  flushedCount: number;
}> {
  const res = await fetch('/api/admin/webhook', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ webhookUrl }),
  });
  return parseJsonResponse(res);
}

export async function testWebhookConfig(
  adminToken: string,
  webhookUrl?: string
): Promise<{ ok: boolean; message: string; rowNumber?: number }> {
  const res = await fetch('/api/admin/webhook/test', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify(webhookUrl ? { webhookUrl } : {}),
  });
  return parseJsonResponse(res);
}
