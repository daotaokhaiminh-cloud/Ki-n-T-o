import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';

interface FormProfile {
  name: string;
  dob: string;
  gender: string;
  phone: string;
}

interface FormPayload {
  token: string;
  sid: string;
  seq: number;
  demo: string;
  profile: FormProfile;
  fields: Record<string, string | number>;
  results: Record<string, string>;
}

interface ServerSubmissionRecord {
  sid: string;
  payload: FormPayload;
  receivedAt: string;
  updatedAt: string;
  syncedToSheet: boolean;
  syncedSeq: number;
  sheetRowNumber: number | null;
  syncedAt: string | null;
}

interface StoredAdminCredential {
  salt: string;
  hash: string;
  createdAt: string;
}

interface StoredWebhookConfig {
  webhookUrl: string;
  updatedAt: string;
}

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

// Confinement base directory for durable runtime files
const DATA_DIR = path.resolve(process.cwd(), '.data');
const SUBMISSIONS_FILE = resolveConfinedPath('submissions.json');
const ADMIN_AUTH_FILE = resolveConfinedPath('admin-auth.json');
const WEBHOOK_CONFIG_FILE = resolveConfinedPath('webhook-config.json');

function resolveConfinedPath(filename: string): string {
  const resolved = path.resolve(DATA_DIR, filename);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Resolved path escapes base data directory');
  }
  return resolved;
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  ensureDataDir();
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  if (!tmpPath.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Temp file escapes base data directory');
  }
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function formatVietnamIsoNow(): string {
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
}

// --- Durable in-memory + disk submission store ---
const submissionsMap = new Map<string, ServerSubmissionRecord>();

function loadSubmissionsFromDisk(): void {
  try {
    if (!fs.existsSync(SUBMISSIONS_FILE)) return;
    const raw = fs.readFileSync(SUBMISSIONS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return;
    for (const item of parsed) {
      if (
        item &&
        typeof item === 'object' &&
        typeof (item as ServerSubmissionRecord).sid === 'string' &&
        (item as ServerSubmissionRecord).payload
      ) {
        const rec = item as ServerSubmissionRecord;
        submissionsMap.set(rec.sid, rec);
      }
    }
  } catch (err) {
    console.warn('Could not load submissions store:', err);
  }
}

function persistSubmissionsToDisk(): void {
  try {
    const records = Array.from(submissionsMap.values());
    writeJsonAtomic(SUBMISSIONS_FILE, records);
  } catch (err) {
    console.error('Failed to persist submissions to disk:', err);
  }
}

loadSubmissionsFromDisk();

// --- SSRF-safe Google Apps Script Webhook Bridge (24/7 direct server-to-Sheet) ---
const APPS_SCRIPT_PATH_REGEX = /^\/macros\/s\/[a-zA-Z0-9_-]{20,}\/exec$/;
// Default deployed Apps Script Web App bound to target Google Sheet 15wawOLtIIn4JUVIYoB3jtlwkjksKQR63aeIrfkTR9dE
// Kept strictly on server side (never sent to client bundle); overridable via GOOGLE_SHEET_WEBHOOK_URL env or Admin tab.
const DEFAULT_SHEET_WEBHOOK_URL =
  'https://script.google.com/macros/s/AKfycbzHGNJ8Mc0G67aY-lJFGyk2kCpTatXxSEGN5p4kg6NmB4OtmC9SedPCPpv833IffaIy/exec';
let lastWebhookSuccessAt: string | null = null;
let lastWebhookError: string | null = null;
let isWebhookFlushing = false;

export function validateAppsScriptWebhookUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname !== 'script.google.com') return null;
    if (parsed.port !== '') return null;
    if (parsed.username || parsed.password) return null;
    if (!APPS_SCRIPT_PATH_REGEX.test(parsed.pathname)) return null;
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return null;
  }
}

function loadSavedWebhookUrl(): string | null {
  try {
    if (!fs.existsSync(WEBHOOK_CONFIG_FILE)) return null;
    const raw = fs.readFileSync(WEBHOOK_CONFIG_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredWebhookConfig>;
    if (typeof parsed.webhookUrl === 'string') {
      return validateAppsScriptWebhookUrl(parsed.webhookUrl);
    }
    return null;
  } catch {
    return null;
  }
}

function getActiveWebhookConfig(): {
  url: string | null;
  source: 'env' | 'saved' | 'default' | 'none';
} {
  const envRaw = (process.env.GOOGLE_SHEET_WEBHOOK_URL ?? '').trim();
  if (envRaw) {
    const validEnv = validateAppsScriptWebhookUrl(envRaw);
    if (validEnv) return { url: validEnv, source: 'env' };
  }
  const saved = loadSavedWebhookUrl();
  if (saved) return { url: saved, source: 'saved' };
  const validDefault = validateAppsScriptWebhookUrl(DEFAULT_SHEET_WEBHOOK_URL);
  if (validDefault) return { url: validDefault, source: 'default' };
  return { url: null, source: 'none' };
}

function maskWebhookUrl(url: string | null): string {
  if (!url) return '';
  if (url.length <= 48) return url;
  return `${url.slice(0, 38)}…${url.slice(-10)}`;
}

function getWebhookStatusPayload() {
  const active = getActiveWebhookConfig();
  return {
    configured: Boolean(active.url),
    source: active.source,
    maskedUrl: maskWebhookUrl(active.url),
    lastSuccessAt: lastWebhookSuccessAt,
    lastError: lastWebhookError,
  };
}

async function postToAppsScriptWebhook(
  webhookUrl: string,
  bodyObj: unknown
): Promise<{
  ok: boolean;
  action?: string;
  rowNumber?: number;
  timestamp?: string;
  error?: string;
}> {
  const validUrl = validateAppsScriptWebhookUrl(webhookUrl);
  if (!validUrl) {
    throw new Error('URL Apps Script không hợp lệ (phải là https://script.google.com/macros/s/.../exec).');
  }

  const res = await fetch(validUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(bodyObj),
    redirect: 'manual',
    signal: AbortSignal.timeout(18_000),
  });

  let finalResponse = res;
  if (res.status >= 300 && res.status < 400) {
    const location = res.headers.get('location');
    if (!location) {
      throw new Error(`Apps Script chuyển hướng không hợp lệ (${res.status}).`);
    }
    const redirectUrl = new URL(location, validUrl);
    if (
      redirectUrl.protocol !== 'https:' ||
      (redirectUrl.hostname !== 'script.googleusercontent.com' &&
        redirectUrl.hostname !== 'script.google.com')
    ) {
      throw new Error('Địa chỉ chuyển hướng không thuộc Google Apps Script.');
    }
    finalResponse = await fetch(redirectUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(18_000),
    });
  }

  const text = await finalResponse.text();
  if (!finalResponse.ok) {
    throw new Error(`Apps Script trả lỗi HTTP ${finalResponse.status}`);
  }

  let parsed: {
    ok?: boolean;
    action?: string;
    rowNumber?: number;
    timestamp?: string;
    error?: string;
  };
  try {
    parsed = JSON.parse(text) as typeof parsed;
  } catch {
    throw new Error(
      'Apps Script không trả JSON hợp lệ. Hãy kiểm tra mục "Ai có quyền truy cập" đã chọn "Bất kỳ ai (Anyone)" chưa.'
    );
  }

  if (!parsed.ok) {
    throw new Error(parsed.error || 'Apps Script báo lỗi khi ghi Google Sheet.');
  }

  return {
    ok: true,
    action: parsed.action,
    rowNumber: parsed.rowNumber,
    timestamp: parsed.timestamp,
  };
}

async function deliverRecordViaWebhook(
  record: ServerSubmissionRecord
): Promise<boolean> {
  const active = getActiveWebhookConfig();
  if (!active.url) return false;

  const targetSeq = record.payload.seq;
  try {
    const result = await postToAppsScriptWebhook(active.url, record.payload);
    const latest = submissionsMap.get(record.sid);
    if (latest) {
      if (typeof result.rowNumber === 'number' && result.rowNumber >= 2) {
        latest.sheetRowNumber = Math.floor(result.rowNumber);
      }
      if (targetSeq >= latest.syncedSeq) {
        latest.syncedSeq = targetSeq;
      }
      latest.syncedAt = result.timestamp || formatVietnamIsoNow();
      latest.syncedToSheet = latest.syncedSeq >= latest.payload.seq;
      persistSubmissionsToDisk();
    }
    lastWebhookSuccessAt = formatVietnamIsoNow();
    lastWebhookError = null;
    return true;
  } catch (err) {
    lastWebhookError =
      err instanceof Error ? err.message : 'Lỗi gửi tới Apps Script.';
    return false;
  }
}

async function flushAllPendingViaWebhook(): Promise<number> {
  if (isWebhookFlushing) return 0;
  const active = getActiveWebhookConfig();
  if (!active.url) return 0;

  isWebhookFlushing = true;
  let flushed = 0;
  try {
    const pending = Array.from(submissionsMap.values())
      .filter((r) => !r.syncedToSheet || r.syncedSeq < r.payload.seq)
      .sort((a, b) => (a.payload.seq || 0) - (b.payload.seq || 0));

    for (const rec of pending) {
      const ok = await deliverRecordViaWebhook(rec);
      if (ok) flushed++;
      else break;
    }
  } finally {
    isWebhookFlushing = false;
  }
  return flushed;
}

// --- Admin credential storage (env passcode overrides first-run scrypt claim) ---
function loadClaimedAdminCredential(): StoredAdminCredential | null {
  try {
    if (!fs.existsSync(ADMIN_AUTH_FILE)) return null;
    const raw = fs.readFileSync(ADMIN_AUTH_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredAdminCredential>;
    if (
      typeof parsed.salt === 'string' &&
      parsed.salt.length >= 16 &&
      typeof parsed.hash === 'string' &&
      parsed.hash.length >= 64
    ) {
      return {
        salt: parsed.salt,
        hash: parsed.hash,
        createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : '',
      };
    }
    return null;
  } catch {
    return null;
  }
}

function getEnvAdminPasscode(): string {
  return (process.env.ADMIN_PASSCODE ?? '').trim();
}

function isAdminConfigured(): boolean {
  return getEnvAdminPasscode().length > 0 || loadClaimedAdminCredential() !== null;
}

function hashPasscodeScrypt(passcode: string, saltHex?: string): {
  salt: string;
  hash: string;
} {
  const salt = saltHex ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function safeEqualStrings(a: string, b: string): boolean {
  const aHash = crypto.createHash('sha256').update(a).digest();
  const bHash = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(aHash, bHash);
}

function verifyAdminPasscodeOnServer(candidate: string): boolean {
  const envPasscode = getEnvAdminPasscode();
  if (envPasscode.length > 0) {
    return safeEqualStrings(candidate, envPasscode);
  }

  const claimed = loadClaimedAdminCredential();
  if (!claimed) {
    return false;
  }
  const derived = hashPasscodeScrypt(candidate, claimed.salt).hash;
  const aBuf = Buffer.from(derived, 'hex');
  const bBuf = Buffer.from(claimed.hash, 'hex');
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

// --- Signed Bearer Session Tokens (in-memory signing key fallback) ---
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const revokedSessionIds = new Set<string>();

function issueAdminSessionToken(): { token: string; expiresAt: number } {
  const exp = Date.now() + SESSION_TTL_MS;
  const jti = crypto.randomBytes(16).toString('hex');
  const payloadB64 = Buffer.from(
    JSON.stringify({ role: 'admin', jti, exp }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return { token: `${payloadB64}.${sig}`, expiresAt: exp };
}

function verifyAdminSessionToken(
  token: string
): { jti: string; exp: number } | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx === token.length - 1) return null;
  const payloadB64 = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as { role?: string; jti?: string; exp?: number };
    if (
      parsed.role !== 'admin' ||
      typeof parsed.jti !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (Date.now() > parsed.exp) return null;
    if (revokedSessionIds.has(parsed.jti)) return null;
    return { jti: parsed.jti, exp: parsed.exp };
  } catch {
    return null;
  }
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token.length > 0 ? token : null;
}

function requireAdminAuth(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Vui lòng đăng nhập Admin.' });
    return;
  }
  const session = verifyAdminSessionToken(token);
  if (!session) {
    res.status(401).json({ error: 'Phiên Admin đã hết hạn. Vui lòng đăng nhập lại.' });
    return;
  }
  next();
}

// --- Simple per-IP rate limiter ---
interface RateBucket {
  count: number;
  resetAt: number;
}

function createRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, RateBucket>();
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const existing = buckets.get(ip);

    if (!existing || now > existing.resetAt) {
      buckets.set(ip, { count: 1, resetAt: now + windowMs });
      if (buckets.size > 2000) {
        for (const [key, bucket] of buckets) {
          if (now > bucket.resetAt) buckets.delete(key);
        }
      }
      next();
      return;
    }

    existing.count++;
    if (existing.count > maxRequests) {
      res.status(429).json({
        error: 'Quá nhiều yêu cầu trong thời gian ngắn. Vui lòng thử lại sau.',
      });
      return;
    }
    next();
  };
}

// --- Payload validation & sanitization ---
const SID_REGEX = /^[a-zA-Z0-9_-]{3,80}$/;

function clampString(val: unknown, maxLen: number): string {
  if (typeof val === 'string') return val.trim().slice(0, maxLen);
  if (typeof val === 'number' && Number.isFinite(val)) {
    return String(val).slice(0, maxLen);
  }
  return '';
}

function sanitizeRecordMap(
  raw: unknown,
  allowNumbers: boolean
): Record<string, string | number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries = Object.entries(raw as Record<string, unknown>).slice(0, 300);
  const clean: Record<string, string | number> = {};
  for (const [k, v] of entries) {
    const key = k.trim().slice(0, 200);
    if (!key || key === '__proto__' || key === 'constructor' || key === 'prototype') {
      continue;
    }
    if (allowNumbers && typeof v === 'number' && Number.isFinite(v)) {
      clean[key] = v;
    } else if (typeof v === 'string') {
      clean[key] = v.slice(0, 300);
    } else if (v !== null && v !== undefined && typeof v !== 'object') {
      clean[key] = String(v).slice(0, 300);
    } else {
      clean[key] = '';
    }
  }
  return clean;
}

function hasMeaningfulPayload(payload: FormPayload): boolean {
  if (
    payload.profile.name.length > 0 ||
    payload.profile.dob.length > 0 ||
    payload.profile.phone.length > 0
  ) {
    return true;
  }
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
  return false;
}

function validateAndNormalizePayload(raw: unknown): FormPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const rawSid = clampString(obj.sid, 80);
  const sid = SID_REGEX.test(rawSid)
    ? rawSid
    : `sid_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;

  const rawSeq = Number(obj.seq);
  const seq = Number.isFinite(rawSeq) && rawSeq > 0 ? rawSeq : Date.now();

  const rawProfile =
    obj.profile && typeof obj.profile === 'object' && !Array.isArray(obj.profile)
      ? (obj.profile as Record<string, unknown>)
      : {};

  const profile: FormProfile = {
    name: clampString(rawProfile.name, 120),
    dob: clampString(rawProfile.dob, 30),
    gender: clampString(rawProfile.gender, 20),
    phone: clampString(rawProfile.phone, 30),
  };

  const fields = sanitizeRecordMap(obj.fields, true);
  const resultsRaw = sanitizeRecordMap(obj.results, false);
  const results: Record<string, string> = {};
  for (const [k, v] of Object.entries(resultsRaw)) {
    results[k] = String(v);
  }

  const payload: FormPayload = {
    token: '',
    sid,
    seq,
    demo: clampString(obj.demo, 40),
    profile,
    fields,
    results,
  };

  if (!hasMeaningfulPayload(payload)) {
    return null;
  }

  return payload;
}

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '512kb' }));
  // Support navigator.sendBeacon with text/plain payloads on page unload
  app.use(express.text({ type: 'text/plain', limit: '512kb' }));

  const loginRateLimit = createRateLimiter(15, 15 * 60 * 1000);
  const submissionRateLimit = createRateLimiter(180, 60 * 1000);

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, count: submissionsMap.size });
  });

  // Public student submission intake (works from ANY phone/device without Google login)
  app.post('/api/submissions', submissionRateLimit, async (req, res) => {
    let bodyObj: unknown = req.body;
    if (typeof bodyObj === 'string') {
      try {
        bodyObj = JSON.parse(bodyObj);
      } catch {
        res.status(400).json({ error: 'Dữ liệu gửi lên không hợp lệ.' });
        return;
      }
    }

    const normalized = validateAndNormalizePayload(bodyObj);
    if (!normalized) {
      res.status(400).json({ error: 'Dữ liệu trống hoặc không hợp lệ.' });
      return;
    }

    const nowLabel = formatVietnamIsoNow();
    const existing = submissionsMap.get(normalized.sid);

    // Ignore stale out-of-order updates
    if (existing && normalized.seq < existing.payload.seq) {
      res.json({
        ok: true,
        sid: existing.sid,
        seq: existing.payload.seq,
        receivedAt: existing.updatedAt,
        syncedToSheet: existing.syncedToSheet,
        sheetRowNumber: existing.sheetRowNumber,
        ignoredStale: true,
      });
      return;
    }

    const existingSyncedSeq = existing?.syncedSeq ?? 0;
    const record: ServerSubmissionRecord = {
      sid: normalized.sid,
      payload: normalized,
      receivedAt: existing?.receivedAt ?? nowLabel,
      updatedAt: nowLabel,
      syncedToSheet: existingSyncedSeq >= normalized.seq,
      syncedSeq: existingSyncedSeq,
      sheetRowNumber: existing?.sheetRowNumber ?? null,
      syncedAt: existing?.syncedAt ?? null,
    };

    submissionsMap.set(normalized.sid, record);
    persistSubmissionsToDisk();

    // If 24/7 Apps Script Webhook is configured, immediately forward straight to Google Sheet!
    if (!record.syncedToSheet && getActiveWebhookConfig().url) {
      await deliverRecordViaWebhook(record);
    }

    const latest = submissionsMap.get(normalized.sid) ?? record;
    res.json({
      ok: true,
      sid: latest.sid,
      seq: latest.payload.seq,
      receivedAt: latest.updatedAt,
      syncedToSheet: latest.syncedToSheet,
      sheetRowNumber: latest.sheetRowNumber,
    });
  });

  // Admin auth status (does not expose secrets)
  app.get('/api/admin/status', (_req, res) => {
    const configured = isAdminConfigured();
    res.json({
      configured,
      needsSetup: !configured,
    });
  });

  // One-time first-run Admin password claim when ADMIN_PASSCODE env is unset
  app.post('/api/admin/setup', loginRateLimit, (req, res) => {
    if (isAdminConfigured()) {
      res.status(409).json({
        error: 'Mật khẩu Admin đã được thiết lập trước đó.',
      });
      return;
    }

    const password =
      req.body && typeof req.body.password === 'string'
        ? req.body.password
        : '';
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({
        error: 'Mật khẩu Admin cần dài từ 6 đến 128 ký tự.',
      });
      return;
    }

    const { salt, hash } = hashPasscodeScrypt(password);
    const credential: StoredAdminCredential = {
      salt,
      hash,
      createdAt: formatVietnamIsoNow(),
    };
    writeJsonAtomic(ADMIN_AUTH_FILE, credential);

    const session = issueAdminSessionToken();
    res.json({ ok: true, token: session.token, expiresAt: session.expiresAt });
  });

  // Admin password login
  app.post('/api/admin/login', loginRateLimit, (req, res) => {
    if (!isAdminConfigured()) {
      res.status(409).json({
        error: 'Chưa thiết lập mật khẩu Admin lần đầu.',
        needsSetup: true,
      });
      return;
    }

    const password =
      req.body && typeof req.body.password === 'string'
        ? req.body.password
        : '';
    if (!password) {
      res.status(400).json({ error: 'Vui lòng nhập mật khẩu Admin.' });
      return;
    }

    if (!verifyAdminPasscodeOnServer(password)) {
      res.status(401).json({
        error: 'Mật khẩu Admin không đúng. Vui lòng thử lại.',
      });
      return;
    }

    const session = issueAdminSessionToken();
    res.json({ ok: true, token: session.token, expiresAt: session.expiresAt });
  });

  app.post('/api/admin/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) {
      const session = verifyAdminSessionToken(token);
      if (session) {
        revokedSessionIds.add(session.jti);
      }
    }
    res.json({ ok: true });
  });

  // Protected: list ALL student submissions received from ALL devices
  app.get('/api/admin/submissions', requireAdminAuth, (req, res) => {
    const onlyPending = req.query.pending === '1';
    const all = Array.from(submissionsMap.values()).sort(
      (a, b) => (b.payload.seq || 0) - (a.payload.seq || 0)
    );
    const pendingCount = all.filter(
      (r) => !r.syncedToSheet || r.syncedSeq < r.payload.seq
    ).length;
    const syncedCount = all.length - pendingCount;
    const submissions = onlyPending
      ? all.filter((r) => !r.syncedToSheet || r.syncedSeq < r.payload.seq)
      : all;

    res.json({
      submissions,
      total: all.length,
      pendingCount,
      syncedCount,
    });
  });

  // Protected: mark submissions as synced to Google Sheet
  app.post('/api/admin/submissions/mark-synced', requireAdminAuth, (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    let updated = 0;

    for (const rawItem of items) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const sid = clampString(rawItem.sid, 80);
      const seq = Number(rawItem.seq);
      const rowNumber = Number(rawItem.rowNumber);
      const syncedAt = clampString(rawItem.syncedAt, 40) || formatVietnamIsoNow();

      const record = submissionsMap.get(sid);
      if (!record) continue;

      if (Number.isFinite(rowNumber) && rowNumber >= 2) {
        record.sheetRowNumber = Math.floor(rowNumber);
      }
      if (Number.isFinite(seq) && seq >= record.syncedSeq) {
        record.syncedSeq = seq;
      }
      record.syncedAt = syncedAt;
      record.syncedToSheet = record.syncedSeq >= record.payload.seq;
      updated++;
    }

    if (updated > 0) {
      persistSubmissionsToDisk();
    }

    res.json({ ok: true, updated });
  });

  // Protected: delete a single submission by SID
  app.delete('/api/admin/submissions/:sid', requireAdminAuth, (req, res) => {
    const sid = clampString(req.params.sid, 80);
    if (!SID_REGEX.test(sid)) {
      res.status(400).json({ error: 'Mã phiên không hợp lệ.' });
      return;
    }
    const deleted = submissionsMap.delete(sid);
    if (deleted) {
      persistSubmissionsToDisk();
    }
    res.json({ ok: true, deleted });
  });

  // Protected: view 24/7 Apps Script webhook status
  app.get('/api/admin/webhook', requireAdminAuth, (_req, res) => {
    res.json(getWebhookStatusPayload());
  });

  // Protected: save Apps Script Web App URL & immediately flush all pending submissions
  app.post('/api/admin/webhook', requireAdminAuth, async (req, res) => {
    const rawUrl =
      req.body && typeof req.body.webhookUrl === 'string'
        ? req.body.webhookUrl.trim()
        : '';

    if (!rawUrl) {
      try {
        if (fs.existsSync(WEBHOOK_CONFIG_FILE)) {
          fs.unlinkSync(WEBHOOK_CONFIG_FILE);
        }
      } catch {
        // Ignore
      }
      lastWebhookError = null;
      res.json({ ok: true, status: getWebhookStatusPayload(), flushedCount: 0 });
      return;
    }

    const validUrl = validateAppsScriptWebhookUrl(rawUrl);
    if (!validUrl) {
      res.status(400).json({
        error:
          'Link Apps Script không hợp lệ. Link đúng có dạng: https://script.google.com/macros/s/.../exec',
      });
      return;
    }

    // Verify the webhook responds cleanly before saving
    try {
      await postToAppsScriptWebhook(validUrl, { ping: true });
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'Không kết nối được tới link Apps Script này.',
      });
      return;
    }

    const config: StoredWebhookConfig = {
      webhookUrl: validUrl,
      updatedAt: formatVietnamIsoNow(),
    };
    writeJsonAtomic(WEBHOOK_CONFIG_FILE, config);
    lastWebhookSuccessAt = formatVietnamIsoNow();
    lastWebhookError = null;

    const flushedCount = await flushAllPendingViaWebhook();
    res.json({
      ok: true,
      status: getWebhookStatusPayload(),
      flushedCount,
    });
  });

  // Protected: send a live test check to Apps Script webhook
  app.post('/api/admin/webhook/test', requireAdminAuth, async (req, res) => {
    const rawUrl =
      req.body && typeof req.body.webhookUrl === 'string'
        ? req.body.webhookUrl.trim()
        : '';
    const targetUrl = rawUrl
      ? validateAppsScriptWebhookUrl(rawUrl)
      : getActiveWebhookConfig().url;

    if (!targetUrl) {
      res.status(400).json({
        error:
          'Chưa có link Apps Script hợp lệ (https://script.google.com/macros/s/.../exec).',
      });
      return;
    }

    try {
      await postToAppsScriptWebhook(targetUrl, { ping: true });
      lastWebhookSuccessAt = formatVietnamIsoNow();
      lastWebhookError = null;
      res.json({
        ok: true,
        message: 'Kết nối Apps Script thành công! Dữ liệu từ mọi thiết bị sẽ đổ trực tiếp 24/7 vào Google Sheet.',
      });
    } catch (err) {
      lastWebhookError =
        err instanceof Error ? err.message : 'Không kết nối được Apps Script.';
      res.status(400).json({ error: lastWebhookError });
    }
  });

  return app;
}

async function startServer() {
  const app = createApp();

  // Periodic background retry for any pending records when 24/7 webhook is active
  const retryInterval = setInterval(() => {
    if (getActiveWebhookConfig().url) {
      void flushAllPendingViaWebhook();
    }
  }, 15_000);
  retryInterval.unref();

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use('/api', (_req, res) => {
      res.status(404).json({ error: 'Không tìm thấy API được yêu cầu.' });
    });
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

// Only start listening when executed directly (allows importing createApp in tests)
const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
