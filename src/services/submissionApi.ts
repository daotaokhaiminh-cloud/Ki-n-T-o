import type { FormPayload, ServerSubmissionRecord } from '../types/sheets';

export class ApiRequestError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
  }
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
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new ApiRequestError(
      data?.error || `Lỗi máy chủ (${res.status})`,
      res.status
    );
  }
  return data;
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
  const res = await fetch('/api/submissions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: body.length < 60_000,
  });
  return parseJsonResponse(res);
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
    return navigator.sendBeacon('/api/submissions', blob);
  } catch {
    return false;
  }
}

export async function getAdminAuthStatus(): Promise<{
  configured: boolean;
  needsSetup: boolean;
}> {
  const res = await fetch('/api/admin/status');
  return parseJsonResponse(res);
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

