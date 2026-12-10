import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  LayoutTemplate,
  Loader2,
  Lock,
  LogOut,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import {
  clearAccessToken,
  getAccessToken,
  initAuth,
  signInWithGoogle,
  signOutGoogle,
  subscribeAccessToken,
} from './services/googleAuth';
import {
  createSpreadsheetInDrive,
  fetchSheetPreview,
  getSpreadsheetMetadata,
  GoogleApiError,
  hasMeaningfulPayloadData,
  invalidateSheetCache,
  listAppSpreadsheets,
  upsertPayloadAuto,
} from './services/sheetsService';
import {
  ApiRequestError,
  deriveStablePersonSid,
  fetchServerSubmissions,
  fetchSheetViaAppsScript,
  getWebhookConfig,
  isDirectIntakeAvailable,
  markServerSubmissionsSynced,
  sendBeaconPayload,
  submitPayloadToServer,
  type AdminAuthBackend,
  type WebhookConfigStatus,
} from './services/submissionApi';
import type {
  DriveSpreadsheetFile,
  FormPayload,
  ServerSubmissionRecord,
  SpreadsheetMetadata,
  SyncRecord,
} from './types/sheets';
import { AdminPasswordModal } from './components/AdminPasswordModal';
import { AppsScriptSetupModal } from './components/AppsScriptSetupModal';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { LiveSheetViewer } from './components/LiveSheetViewer';
import { SheetManagerModal } from './components/SheetManagerModal';
import {
  isValidDob,
  isValidPhoneNumber,
  RegistrationGateModal,
  type RegistrationProfileInput,
} from './components/RegistrationGateModal';
import { generateRandomTestPayloads } from './utils/adminAuth';

const ORIGINAL_HTML_URL = '/assets/aistudio/Index_f88e0bfb.html';
const FIXED_SPREADSHEET_ID = '15wawOLtIIn4JUVIYoB3jtlwkjksKQR63aeIrfkTR9dE';
const FIXED_SPREADSHEET_URL =
  'https://docs.google.com/spreadsheets/d/15wawOLtIIn4JUVIYoB3jtlwkjksKQR63aeIrfkTR9dE/edit?usp=sharing';
const TARGET_STORAGE_KEY = 'kttv27_sheet_target';
const SYNC_QUEUE_STORAGE_KEY = 'kttv27_sync_queue';
const SERVER_RETRY_STORAGE_KEY = 'kttv27_server_retry';
const SAVED_HISTORY_STORAGE_KEY = 'kttv27_saved_history';
const DEFAULT_SHEET_TITLE = 'Kiến Tạo Thịnh Vượng 2027 - Dữ liệu học viên';
const DEFAULT_TAB_TITLE = 'DuLieu_KTTV2027';

interface SavedTargetRef {
  spreadsheetId: string;
  sheetTitle?: string;
}

interface GasRunner {
  withSuccessHandler: (
    cb: (res: { ok: boolean; error?: string }) => void
  ) => GasRunner;
  withFailureHandler: (cb: (err: Error) => void) => GasRunner;
  saveData: (payload: FormPayload) => void;
}

interface UntouchedHtmlWindow extends Window {
  Event: typeof Event;
  calc?: () => void;
  payload?: () => FormPayload;
  google?: {
    script?: {
      run?: GasRunner;
    };
  };
}

function loadSavedTarget(): SavedTargetRef {
  try {
    const raw = localStorage.getItem(TARGET_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SavedTargetRef;
      if (parsed?.spreadsheetId === FIXED_SPREADSHEET_ID) {
        return parsed;
      }
    }
  } catch {
    // Fallback to fixed spreadsheet
  }
  return { spreadsheetId: FIXED_SPREADSHEET_ID };
}

function saveTargetRef(target: SavedTargetRef | null): void {
  try {
    if (!target) {
      localStorage.removeItem(TARGET_STORAGE_KEY);
    } else {
      localStorage.setItem(TARGET_STORAGE_KEY, JSON.stringify(target));
    }
  } catch {
    // Ignore storage errors
  }
}

function loadRecordMap(storageKey: string): Record<string, FormPayload> {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, FormPayload>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveRecordMap(
  storageKey: string,
  map: Record<string, FormPayload>,
  maxItems = 40
): void {
  try {
    const keys = Object.keys(map);
    if (keys.length === 0) {
      localStorage.removeItem(storageKey);
      return;
    }
    if (keys.length > maxItems) {
      keys
        .sort((a, b) => (map[a]?.seq || 0) - (map[b]?.seq || 0))
        .slice(0, keys.length - maxItems)
        .forEach((oldKey) => {
          delete map[oldKey];
        });
    }
    localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

function getSortedQueuedRecords(): FormPayload[] {
  return Object.values(loadRecordMap(SYNC_QUEUE_STORAGE_KEY)).sort(
    (a, b) => (b.seq || 0) - (a.seq || 0)
  );
}

function recordSavedHistory(payload: FormPayload): FormPayload[] {
  const history = loadRecordMap(SAVED_HISTORY_STORAGE_KEY);
  history[payload.sid] = payload;
  saveRecordMap(SAVED_HISTORY_STORAGE_KEY, history, 50);
  return Object.values(history).sort((a, b) => (b.seq || 0) - (a.seq || 0));
}

function getSortedSavedHistory(): FormPayload[] {
  return Object.values(loadRecordMap(SAVED_HISTORY_STORAGE_KEY)).sort(
    (a, b) => (b.seq || 0) - (a.seq || 0)
  );
}

function readProfileFromIframeDoc(doc: Document): {
  name: string;
  dob: string;
  genderIndex: string;
  phone: string;
} {
  const fTen = doc.getElementById('f_ten') as HTMLInputElement | null;
  const fNs = doc.getElementById('f_ns') as HTMLInputElement | null;
  const fGt = doc.getElementById('f_gt') as HTMLSelectElement | null;
  const fSdt = doc.getElementById('f_sdt') as HTMLInputElement | null;

  return {
    name: fTen?.value ?? '',
    dob: fNs?.value ?? '',
    genderIndex:
      fGt && fGt.selectedIndex >= 0 ? String(fGt.selectedIndex) : '0',
    phone: fSdt?.value ?? '',
  };
}

function formatIsoDobToDisplay(isoDob: string): string {
  const parts = isoDob.split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return isoDob;
}

export default function App() {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const cleanupIframeListenersRef = useRef<(() => void) | null>(null);
  const iframeDebounceTimerRef = useRef<number | null>(null);
  const lastCapturedPayloadRef = useRef<FormPayload | null>(null);

  // Live refs for single-flight automatic sync (kept in memory even after Admin locks UI)
  const adminTokenRef = useRef<string | null>(null);
  const adminBackendRef = useRef<AdminAuthBackend>('express');
  const accessTokenRef = useRef<string | null>(getAccessToken());
  const selectedSpreadsheetRef = useRef<SpreadsheetMetadata | null>(null);
  const selectedSheetTitleRef = useRef<string>('');
  const isDrainingRef = useRef<boolean>(false);
  const drainAgainRef = useRef<boolean>(false);
  const isFlushingServerRef = useRef<boolean>(false);

  const [isAdminUnlocked, setIsAdminUnlocked] = useState(false);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminBackend, setAdminBackend] = useState<AdminAuthBackend>('express');
  const [isAdminPasswordOpen, setIsAdminPasswordOpen] = useState(false);

  const [activeView, setActiveView] = useState<'program' | 'sheet'>('program');
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(() =>
    getAccessToken()
  );
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [isConnectingSheet, setIsConnectingSheet] = useState(false);
  const [isQuickCreatingSheet, setIsQuickCreatingSheet] = useState(false);

  const [driveFiles, setDriveFiles] = useState<DriveSpreadsheetFile[]>([]);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);

  const [selectedSpreadsheet, setSelectedSpreadsheet] =
    useState<SpreadsheetMetadata | null>(null);
  const [selectedSheetTitle, setSelectedSheetTitle] = useState<string>('');

  // Live Google Sheet preview & Server multi-device inbox state
  const [sheetHeaders, setSheetHeaders] = useState<string[]>([]);
  const [sheetRows, setSheetRows] = useState<string[][]>([]);
  const [serverSubmissions, setServerSubmissions] = useState<
    ServerSubmissionRecord[]
  >([]);
  const [serverPendingCount, setServerPendingCount] = useState(0);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [isRunningBatchTest, setIsRunningBatchTest] = useState(false);
  const [batchTestStatus, setBatchTestStatus] = useState<string | null>(null);

  const [isSyncing, setIsSyncing] = useState(false);
  const [queuedRecords, setQueuedRecords] = useState<FormPayload[]>(() =>
    getSortedQueuedRecords()
  );
  const [savedLocalRecords, setSavedLocalRecords] = useState<FormPayload[]>(
    () => getSortedSavedHistory()
  );
  const [lastSync, setLastSync] = useState<SyncRecord | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSheetManagerOpen, setIsSheetManagerOpen] = useState(false);
  const [webhookStatus, setWebhookStatus] =
    useState<WebhookConfigStatus | null>(null);
  const [isWebhookSetupOpen, setIsWebhookSetupOpen] = useState(false);

  // Mandatory 4-field student registration gate
  const [isGateOpen, setIsGateOpen] = useState(false);
  const [gateInitialValues, setGateInitialValues] = useState({
    name: '',
    dob: '',
    genderIndex: '',
    phone: '',
  });

  useEffect(() => {
    adminTokenRef.current = adminToken;
  }, [adminToken]);

  useEffect(() => {
    adminBackendRef.current = adminBackend;
  }, [adminBackend]);

  useEffect(() => {
    accessTokenRef.current = accessToken;
  }, [accessToken]);

  useEffect(() => {
    selectedSpreadsheetRef.current = selectedSpreadsheet;
  }, [selectedSpreadsheet]);

  useEffect(() => {
    selectedSheetTitleRef.current = selectedSheetTitle;
  }, [selectedSheetTitle]);

  const handleApiError = useCallback((err: unknown, fallback: string) => {
    if (err instanceof ApiRequestError && err.status === 401) {
      adminTokenRef.current = null;
      setAdminToken(null);
      setIsAdminUnlocked(false);
      setActiveView('program');
      return;
    }
    if (err instanceof GoogleApiError) {
      if (err.status === 401) {
        clearAccessToken();
        setErrorMessage(
          'Phiên Google Drive đã hết hạn. Vui lòng bấm "Kết nối Google Drive" để tiếp tục.'
        );
        return;
      }
      if (err.status === 403) {
        setErrorMessage(
          'Tài khoản Google chưa có quyền chỉnh sửa bảng tính này.'
        );
        return;
      }
      setErrorMessage(err.message || fallback);
      return;
    }
    setErrorMessage(err instanceof Error ? err.message : fallback);
  }, []);

  // Retry flushing any locally cached student submissions to /api/submissions
  const flushLocalServerRetryQueue = useCallback(async () => {
    if (isFlushingServerRef.current) return;
    isFlushingServerRef.current = true;
    try {
      const retryMap = loadRecordMap(SERVER_RETRY_STORAGE_KEY);
      const sids = Object.keys(retryMap);
      for (const sid of sids) {
        const item = retryMap[sid];
        if (!item) continue;
        try {
          await submitPayloadToServer(item);
          const latest = loadRecordMap(SERVER_RETRY_STORAGE_KEY);
          if (latest[sid] && (latest[sid].seq || 0) <= (item.seq || 0)) {
            delete latest[sid];
            saveRecordMap(SERVER_RETRY_STORAGE_KEY, latest, 40);
          }
        } catch {
          // Stop retry loop until network recovers
          break;
        }
      }
    } finally {
      isFlushingServerRef.current = false;
    }
  }, []);

  // Fetch all multi-device submissions from Express backend server (Admin only)
  const refreshServerInbox = useCallback(
    async (tokenOverride?: string | null) => {
      if (adminBackendRef.current !== 'express') return null;
      const token = tokenOverride ?? adminTokenRef.current;
      if (!token) return null;
      try {
        const data = await fetchServerSubmissions(token, false);
        setServerSubmissions(data.submissions);
        setServerPendingCount(data.pendingCount);
        return data;
      } catch (err) {
        handleApiError(err, 'Không thể tải danh sách hồ sơ từ máy chủ.');
        return null;
      }
    },
    [handleApiError]
  );

  const refreshLivePreview = useCallback(
    async (
      tokenArg?: string | null,
      sheetArg?: SpreadsheetMetadata | null,
      tabArg?: string
    ) => {
      const token = tokenArg ?? accessTokenRef.current;
      const sheet = sheetArg ?? selectedSpreadsheetRef.current;
      const tab = tabArg ?? selectedSheetTitleRef.current;

      if (adminTokenRef.current && adminBackendRef.current === 'express') {
        void refreshServerInbox();
      }

      // If Google Drive OAuth is connected, read live preview from Sheets API
      if (token && sheet && tab) {
        setIsLoadingPreview(true);
        try {
          const preview = await fetchSheetPreview(
            token,
            sheet.spreadsheetId,
            tab,
            150
          );
          setSheetHeaders(preview.headers);
          setSheetRows(preview.rows);
        } catch (err) {
          handleApiError(err, 'Không thể tải nội dung Google Sheet.');
        } finally {
          setIsLoadingPreview(false);
        }
        return;
      }

      // Otherwise, if unlocked via Google Apps Script Admin backend, read live Sheet directly via Apps Script (no Drive popup needed!)
      if (adminTokenRef.current && adminBackendRef.current === 'apps_script') {
        setIsLoadingPreview(true);
        try {
          const snapshot = await fetchSheetViaAppsScript(adminTokenRef.current);
          const meta: SpreadsheetMetadata = {
            spreadsheetId: snapshot.spreadsheetId || FIXED_SPREADSHEET_ID,
            title: snapshot.spreadsheetTitle || DEFAULT_SHEET_TITLE,
            spreadsheetUrl: snapshot.spreadsheetUrl || FIXED_SPREADSHEET_URL,
            sheets: [
              {
                sheetId: 0,
                title: snapshot.sheetTitle || DEFAULT_TAB_TITLE,
                index: 0,
                rowCount: snapshot.rows.length + 1,
                columnCount: snapshot.headers.length,
              },
            ],
          };
          setSelectedSpreadsheet(meta);
          selectedSpreadsheetRef.current = meta;
          setSelectedSheetTitle(snapshot.sheetTitle || DEFAULT_TAB_TITLE);
          selectedSheetTitleRef.current =
            snapshot.sheetTitle || DEFAULT_TAB_TITLE;
          setSheetHeaders(snapshot.headers);
          setSheetRows(snapshot.rows);
        } catch (err) {
          handleApiError(err, 'Không thể tải nội dung Google Sheet từ Apps Script.');
        } finally {
          setIsLoadingPreview(false);
        }
      }
    },
    [handleApiError, refreshServerInbox]
  );

  // Serialized single-flight automatic writer to Google Sheets on Drive:
  // Drains BOTH local queue AND all pending multi-device submissions from /api/admin/submissions!
  const drainSyncQueue = useCallback(async () => {
    if (!accessTokenRef.current || !selectedSpreadsheetRef.current) {
      return;
    }

    if (isDrainingRef.current) {
      drainAgainRef.current = true;
      return;
    }

    isDrainingRef.current = true;
    setIsSyncing(true);
    let wroteAny = false;

    try {
      // 1) Drain local queue first
      const localQueue = loadRecordMap(SYNC_QUEUE_STORAGE_KEY);
      const localSids = Object.keys(localQueue);

      for (const sid of localSids) {
        const token = accessTokenRef.current;
        const sheet = selectedSpreadsheetRef.current;
        const tabTitle = selectedSheetTitleRef.current;
        if (!token || !sheet) break;

        const payload = localQueue[sid];
        if (!payload || !hasMeaningfulPayloadData(payload)) {
          const latestQueue = loadRecordMap(SYNC_QUEUE_STORAGE_KEY);
          delete latestQueue[sid];
          saveRecordMap(SYNC_QUEUE_STORAGE_KEY, latestQueue, 40);
          setQueuedRecords(getSortedQueuedRecords());
          continue;
        }

        const result = await upsertPayloadAuto(
          token,
          sheet.spreadsheetId,
          tabTitle,
          payload
        );
        wroteAny = true;

        const latestQueue = loadRecordMap(SYNC_QUEUE_STORAGE_KEY);
        if (
          latestQueue[sid] &&
          (latestQueue[sid].seq || 0) <= (payload.seq || 0)
        ) {
          delete latestQueue[sid];
          saveRecordMap(SYNC_QUEUE_STORAGE_KEY, latestQueue, 40);
        }

        if (adminTokenRef.current) {
          await markServerSubmissionsSynced(adminTokenRef.current, [
            {
              sid: payload.sid,
              seq: payload.seq,
              rowNumber: result.rowNumber,
              syncedAt: result.timestamp,
            },
          ]).catch(() => {});
        }

        setQueuedRecords(getSortedQueuedRecords());
        setLastSync({
          timestamp: result.timestamp,
          action: result.action,
          rowNumber: result.rowNumber,
          columnCount: result.columnCount,
          spreadsheetTitle: result.spreadsheetTitle,
          sheetTitle: result.sheetTitle,
          profileName: payload.profile?.name || 'Học viên',
          sid: payload.sid,
        });
      }

      // 2) Drain ALL pending submissions from ALL remote users/devices via Express backend server
      const aToken =
        adminBackendRef.current === 'express' ? adminTokenRef.current : null;
      if (aToken && accessTokenRef.current && selectedSpreadsheetRef.current) {
        const pendingData = await fetchServerSubmissions(aToken, true);
        setServerPendingCount(pendingData.pendingCount);

        const syncedBatch: Array<{
          sid: string;
          seq: number;
          rowNumber: number;
          syncedAt: string;
        }> = [];

        // Sync oldest first so sheet row order matches chronological arrival
        const chronologicalPending = [...pendingData.submissions].reverse();

        for (const rec of chronologicalPending) {
          const token = accessTokenRef.current;
          const sheet = selectedSpreadsheetRef.current;
          const tabTitle = selectedSheetTitleRef.current;
          if (!token || !sheet) break;

          if (!hasMeaningfulPayloadData(rec.payload)) continue;

          const result = await upsertPayloadAuto(
            token,
            sheet.spreadsheetId,
            tabTitle,
            rec.payload
          );
          wroteAny = true;

          syncedBatch.push({
            sid: rec.sid,
            seq: rec.payload.seq,
            rowNumber: result.rowNumber,
            syncedAt: result.timestamp,
          });

          setLastSync({
            timestamp: result.timestamp,
            action: result.action,
            rowNumber: result.rowNumber,
            columnCount: result.columnCount,
            spreadsheetTitle: result.spreadsheetTitle,
            sheetTitle: result.sheetTitle,
            profileName: rec.payload.profile?.name || 'Học viên',
            sid: rec.sid,
          });
        }

        if (syncedBatch.length > 0 && adminTokenRef.current) {
          await markServerSubmissionsSynced(adminTokenRef.current, syncedBatch);
        }
      }
    } catch (err) {
      handleApiError(err, 'Không thể đổ dữ liệu vào Google Sheet.');
    } finally {
      isDrainingRef.current = false;
      setIsSyncing(false);

      if (drainAgainRef.current) {
        drainAgainRef.current = false;
        if (accessTokenRef.current && selectedSpreadsheetRef.current) {
          void drainSyncQueue();
        }
      } else if (wroteAny) {
        void refreshLivePreview();
      }
    }
  }, [handleApiError, refreshLivePreview]);

  // Every user input on ANY device immediately persists to Express server AND local queue
  const stageAndSyncPayload = useCallback(
    (payload: FormPayload) => {
      if (!hasMeaningfulPayloadData(payload)) {
        return;
      }

      const sid = deriveStablePersonSid(payload);
      const normalized: FormPayload = {
        ...payload,
        sid,
        seq: Math.max(Date.now(), payload.seq || 0),
      };

      lastCapturedPayloadRef.current = normalized;

      // 1. Always persist immediately to backend server so Admin on ANY device receives it
      const retryMap = loadRecordMap(SERVER_RETRY_STORAGE_KEY);
      retryMap[sid] = normalized;
      saveRecordMap(SERVER_RETRY_STORAGE_KEY, retryMap, 40);

      void submitPayloadToServer(normalized)
        .then((serverRes) => {
          const latestRetry = loadRecordMap(SERVER_RETRY_STORAGE_KEY);
          if (
            latestRetry[sid] &&
            (latestRetry[sid].seq || 0) <= normalized.seq
          ) {
            delete latestRetry[sid];
            saveRecordMap(SERVER_RETRY_STORAGE_KEY, latestRetry, 40);
          }

          // If the 24/7 server webhook already wrote directly to Google Sheet, clear local queue & avoid double-writing
          if (serverRes.syncedToSheet) {
            const latestQueue = loadRecordMap(SYNC_QUEUE_STORAGE_KEY);
            if (
              latestQueue[sid] &&
              (latestQueue[sid].seq || 0) <= normalized.seq
            ) {
              delete latestQueue[sid];
              saveRecordMap(SYNC_QUEUE_STORAGE_KEY, latestQueue, 40);
              setQueuedRecords(getSortedQueuedRecords());
            }
            if (
              typeof serverRes.sheetRowNumber === 'number' &&
              serverRes.sheetRowNumber >= 2
            ) {
              setLastSync({
                timestamp: serverRes.receivedAt,
                action: 'update',
                rowNumber: serverRes.sheetRowNumber,
                columnCount: 0,
                spreadsheetTitle:
                  selectedSpreadsheetRef.current?.title ?? DEFAULT_SHEET_TITLE,
                sheetTitle: selectedSheetTitleRef.current || DEFAULT_TAB_TITLE,
                profileName: normalized.profile?.name || 'Học viên',
                sid: normalized.sid,
              });
            }
            return;
          }

          if (accessTokenRef.current && selectedSpreadsheetRef.current) {
            void drainSyncQueue();
          }
        })
        .catch(() => {
          // Automatic retry after 3s handles mobile network hiccups or Cloud Run cold starts
          window.setTimeout(() => {
            void flushLocalServerRetryQueue();
          }, 3000);
          if (accessTokenRef.current && selectedSpreadsheetRef.current) {
            void drainSyncQueue();
          }
        });

      // 2. Also update local history + local direct-to-Sheet fallback queue
      const queue = loadRecordMap(SYNC_QUEUE_STORAGE_KEY);
      queue[sid] = normalized;
      saveRecordMap(SYNC_QUEUE_STORAGE_KEY, queue, 40);
      setQueuedRecords(getSortedQueuedRecords());
      setSavedLocalRecords(recordSavedHistory(normalized));
    },
    [drainSyncQueue, flushLocalServerRetryQueue]
  );

  const readLivePayloadFromIframe = useCallback((): FormPayload | null => {
    try {
      const win = iframeRef.current?.contentWindow as UntouchedHtmlWindow | null;
      if (win && typeof win.payload === 'function') {
        const snapshot = win.payload();
        if (snapshot && typeof snapshot === 'object') {
          return snapshot;
        }
      }
    } catch {
      // Ignore read errors
    }
    return null;
  }, []);

  // Retry server uploads on mount & whenever device reconnects, and sendBeacon on page hide/unload
  useEffect(() => {
    void flushLocalServerRetryQueue();

    const handleOnline = () => {
      void flushLocalServerRetryQueue();
    };

    const handlePageHideOrHidden = () => {
      const live = readLivePayloadFromIframe() ?? lastCapturedPayloadRef.current;
      if (live && hasMeaningfulPayloadData(live)) {
        const normalized: FormPayload = {
          ...live,
          sid: deriveStablePersonSid(live),
          seq: Math.max(Date.now(), live.seq || 0),
        };
        sendBeaconPayload(normalized);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        handlePageHideOrHidden();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('pagehide', handlePageHideOrHidden);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('pagehide', handlePageHideOrHidden);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [flushLocalServerRetryQueue, readLivePayloadFromIframe]);

  // Background polling while Admin session is active:
  // Even after Admin clicks "Khóa Admin", keep auto-syncing remote student submissions to Google Sheet every 5s!
  useEffect(() => {
    if (!adminToken || adminBackend !== 'express') return;

    const tick = async () => {
      if (accessTokenRef.current && selectedSpreadsheetRef.current) {
        await drainSyncQueue();
      } else if (isAdminUnlocked) {
        await refreshServerInbox();
      }
    };

    void tick();
    const timer = window.setInterval(() => {
      void tick();
    }, 5000);

    return () => {
      window.clearInterval(timer);
    };
  }, [adminToken, adminBackend, isAdminUnlocked, drainSyncQueue, refreshServerInbox]);

  // Clean up iframe listeners & timers on unmount
  useEffect(() => {
    return () => {
      cleanupIframeListenersRef.current?.();
      cleanupIframeListenersRef.current = null;
      if (iframeDebounceTimerRef.current !== null) {
        window.clearTimeout(iframeDebounceTimerRef.current);
      }
    };
  }, []);

  // Subscribe to Firebase Auth & in-memory Workspace OAuth token
  useEffect(() => {
    const unsubAuth = initAuth((authUser) => {
      setUser(authUser);
      if (!authUser) {
        setSelectedSpreadsheet(null);
        selectedSpreadsheetRef.current = null;
        setSelectedSheetTitle('');
        selectedSheetTitleRef.current = '';
        setDriveFiles([]);
        setSheetHeaders([]);
        setSheetRows([]);
        invalidateSheetCache();
      }
    });
    const unsubToken = subscribeAccessToken((token) => {
      setAccessToken(token);
      accessTokenRef.current = token;
    });
    return () => {
      unsubAuth();
      unsubToken();
    };
  }, []);

  const connectSpreadsheetById = useCallback(
    async (
      token: string,
      spreadsheetId: string,
      preferredTab?: string
    ): Promise<SpreadsheetMetadata> => {
      const metadata = await getSpreadsheetMetadata(token, spreadsheetId);
      const chosenTab =
        metadata.sheets.find((s) => s.title === preferredTab)?.title ??
        metadata.sheets[0]?.title ??
        '';
      invalidateSheetCache();
      setSelectedSpreadsheet(metadata);
      selectedSpreadsheetRef.current = metadata;
      setSelectedSheetTitle(chosenTab);
      selectedSheetTitleRef.current = chosenTab;
      saveTargetRef({
        spreadsheetId: metadata.spreadsheetId,
        sheetTitle: chosenTab,
      });

      // Immediately push any entered data + all pending multi-device submissions from server
      const live = readLivePayloadFromIframe();
      if (live && hasMeaningfulPayloadData(live)) {
        stageAndSyncPayload(live);
      }
      void drainSyncQueue();
      void refreshLivePreview(token, metadata, chosenTab);

      return metadata;
    },
    [
      drainSyncQueue,
      readLivePayloadFromIframe,
      refreshLivePreview,
      stageAndSyncPayload,
    ]
  );

  const connectFixedSpreadsheet = useCallback(
    async (token: string) => {
      setIsConnectingSheet(true);
      setErrorMessage(null);
      try {
        const saved = loadSavedTarget();
        await connectSpreadsheetById(
          token,
          FIXED_SPREADSHEET_ID,
          saved.sheetTitle
        );
      } catch (err) {
        handleApiError(
          err,
          'Không thể kết nối vào Google Sheet đích. Hãy kiểm tra quyền chỉnh sửa của tài khoản Google với bảng tính này.'
        );
      } finally {
        setIsConnectingSheet(false);
      }
    },
    [connectSpreadsheetById, handleApiError]
  );

  const refreshDriveFiles = useCallback(async (token: string) => {
    setIsLoadingFiles(true);
    try {
      const files = await listAppSpreadsheets(token);
      setDriveFiles(files);
    } catch {
      // Non-blocking
    } finally {
      setIsLoadingFiles(false);
    }
  }, []);

  // Immediately connect directly to the user's fixed Google Sheet on sign-in
  useEffect(() => {
    if (user && accessToken) {
      void connectFixedSpreadsheet(accessToken);
      void refreshDriveFiles(accessToken);
    }
  }, [user, accessToken, connectFixedSpreadsheet, refreshDriveFiles]);

  // Refresh live Sheet preview whenever Admin switches to the "Xem Google Sheet" tab
  useEffect(() => {
    if (isAdminUnlocked && activeView === 'sheet') {
      void refreshLivePreview();
    }
  }, [isAdminUnlocked, activeView, refreshLivePreview]);

  // Attach runtime google.script.run bridge + direct input/change/blur capture + mandatory 4-field gate
  const handleIframeLoad = useCallback(() => {
    cleanupIframeListenersRef.current?.();
    cleanupIframeListenersRef.current = null;

    const iframe = iframeRef.current;
    if (!iframe) return;

    try {
      const win = iframe.contentWindow as UntouchedHtmlWindow | null;
      const doc = iframe.contentDocument;
      if (!win || !doc) return;

      const createRunner = (
        onSuccess?: (res: { ok: boolean; error?: string }) => void
      ): GasRunner => ({
        withSuccessHandler(cb) {
          return createRunner(cb);
        },
        withFailureHandler() {
          return createRunner(onSuccess);
        },
        saveData(incomingPayload: FormPayload) {
          stageAndSyncPayload(incomingPayload);
          if (onSuccess) {
            onSuccess({ ok: true });
          }
        },
      });

      win.google = {
        ...(win.google ?? {}),
        script: {
          ...(win.google?.script ?? {}),
          run: createRunner(),
        },
      };

      const captureSnapshotNow = () => {
        try {
          if (typeof win.payload === 'function') {
            const snapshot = win.payload();
            if (snapshot && typeof snapshot === 'object') {
              stageAndSyncPayload(snapshot);
            }
          }
        } catch {
          // Ignore transient read errors
        }
      };

      const scheduleDirectCapture = () => {
        if (iframeDebounceTimerRef.current !== null) {
          window.clearTimeout(iframeDebounceTimerRef.current);
        }
        iframeDebounceTimerRef.current = window.setTimeout(() => {
          iframeDebounceTimerRef.current = null;
          captureSnapshotNow();
        }, 800);
      };

      const handleBlurCapture = () => {
        if (iframeDebounceTimerRef.current !== null) {
          window.clearTimeout(iframeDebounceTimerRef.current);
          iframeDebounceTimerRef.current = null;
        }
        captureSnapshotNow();
      };

      // Require 4 fields (Họ tên, Ngày sinh, Giới tính, SĐT) when clicking "Vào chương trình" (#go, #go2)
      const onDocumentClickCapture = (e: Event) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('#demo')) {
          window.setTimeout(() => {
            captureSnapshotNow();
          }, 150);
          return;
        }
        const enterButton = target?.closest('#go, #go2');
        if (!enterButton) return;

        const profile = readProfileFromIframeDoc(doc);
        const isProfileComplete =
          profile.name.trim().length >= 2 &&
          isValidDob(profile.dob) &&
          (profile.genderIndex === '0' ||
            profile.genderIndex === '1' ||
            profile.genderIndex === '2') &&
          isValidPhoneNumber(profile.phone.trim());

        if (!isProfileComplete) {
          e.preventDefault();
          e.stopImmediatePropagation();
          e.stopPropagation();

          const hasPartialInput =
            Boolean(profile.name.trim()) ||
            Boolean(profile.dob) ||
            Boolean(profile.phone.trim());

          setGateInitialValues({
            name: profile.name,
            dob: profile.dob,
            genderIndex: hasPartialInput ? profile.genderIndex : '',
            phone: profile.phone,
          });
          setIsGateOpen(true);
        } else {
          // Even when returning users already have all 4 fields filled, immediately sync their profile!
          captureSnapshotNow();
        }
      };

      doc.addEventListener('click', onDocumentClickCapture, true);
      doc.addEventListener('input', scheduleDirectCapture);
      doc.addEventListener('change', scheduleDirectCapture);
      doc.addEventListener('focusout', handleBlurCapture);

      cleanupIframeListenersRef.current = () => {
        doc.removeEventListener('click', onDocumentClickCapture, true);
        doc.removeEventListener('input', scheduleDirectCapture);
        doc.removeEventListener('change', scheduleDirectCapture);
        doc.removeEventListener('focusout', handleBlurCapture);
      };
    } catch (err) {
      console.warn('Could not attach iframe bridge:', err);
    }
  }, [stageAndSyncPayload]);

  // Guard against cached iframe loads
  useEffect(() => {
    const iframe = iframeRef.current;
    if (iframe?.contentDocument?.readyState === 'complete') {
      handleIframeLoad();
    }
  }, [handleIframeLoad]);

  // Submit 4 mandatory profile fields -> link to Tab Tài chính (#t1) -> enter program -> immediately save to server & Sheet
  const handleRegistrationSubmit = useCallback(
    (profile: RegistrationProfileInput) => {
      const iframe = iframeRef.current;
      const win = iframe?.contentWindow as UntouchedHtmlWindow | null;
      const doc = iframe?.contentDocument;

      const genderLabels = ['Nam', 'Nữ', 'Khác'];
      const genderLabel = genderLabels[profile.genderIndex] ?? 'Nam';
      const dobDisplay = formatIsoDobToDisplay(profile.dob);

      let capturedPayload: FormPayload | null = null;

      if (win && doc) {
        const IframeEvent = win.Event || Event;
        const fTen = doc.getElementById('f_ten') as HTMLInputElement | null;
        const fNs = doc.getElementById('f_ns') as HTMLInputElement | null;
        const fGt = doc.getElementById('f_gt') as HTMLSelectElement | null;
        const fSdt = doc.getElementById('f_sdt') as HTMLInputElement | null;

        if (fTen) {
          fTen.value = profile.name;
          fTen.dispatchEvent(new IframeEvent('input', { bubbles: true }));
          fTen.dispatchEvent(new IframeEvent('change', { bubbles: true }));
        }
        if (fNs) {
          fNs.value = profile.dob;
          fNs.dispatchEvent(new IframeEvent('input', { bubbles: true }));
          fNs.dispatchEvent(new IframeEvent('change', { bubbles: true }));
        }
        if (fGt) {
          fGt.selectedIndex = profile.genderIndex;
          fGt.dispatchEvent(new IframeEvent('change', { bubbles: true }));
        }
        if (fSdt) {
          fSdt.value = profile.phone;
          fSdt.dispatchEvent(new IframeEvent('input', { bubbles: true }));
          fSdt.dispatchEvent(new IframeEvent('change', { bubbles: true }));
        }

        try {
          if (typeof win.calc === 'function') {
            win.calc();
          }
          if (typeof win.payload === 'function') {
            const fresh = win.payload();
            if (fresh && typeof fresh === 'object') {
              capturedPayload = {
                ...fresh,
                profile: {
                  name: fresh.profile?.name || profile.name,
                  dob: fresh.profile?.dob || dobDisplay,
                  gender: fresh.profile?.gender || genderLabel,
                  phone: fresh.profile?.phone || profile.phone,
                },
              };
            }
          }
        } catch {
          // Will fall back to direct profile payload below
        }

        const profileSection = fTen?.closest('section.acc');
        if (profileSection) {
          profileSection.classList.add('open');
          const heading = profileSection.querySelector('h3');
          heading?.setAttribute('aria-expanded', 'true');
        }

        doc.body.classList.add('in');
        win.scrollTo(0, 0);
      }

      // Guaranteed fallback so registration data NEVER gets dropped even if iframe JS wasn't ready
      if (!capturedPayload) {
        capturedPayload = {
          token: '',
          sid: '',
          seq: Date.now(),
          demo: '',
          profile: {
            name: profile.name,
            dob: dobDisplay,
            gender: genderLabel,
            phone: profile.phone,
          },
          fields: {
            'Tài chính | Họ và tên [f_ten]': profile.name,
            'Tài chính | Ngày tháng năm sinh [f_ns]': profile.dob,
            'Tài chính | Giới tính [f_gt]': genderLabel,
            'Tài chính | Số điện thoại [f_sdt]': profile.phone,
          },
          results: {},
        };
      }

      stageAndSyncPayload(capturedPayload);
      setIsGateOpen(false);
    },
    [stageAndSyncPayload]
  );

  const handleSignIn = async () => {
    setErrorMessage(null);
    setIsAuthenticating(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      handleApiError(
        err,
        'Đăng nhập Google không thành công. Vui lòng thử lại.'
      );
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleSignOut = async () => {
    setErrorMessage(null);
    setIsSheetManagerOpen(false);
    invalidateSheetCache();
    try {
      await signOutGoogle();
    } catch (err) {
      handleApiError(err, 'Không thể đăng xuất.');
    }
  };

  const handleCreateSpreadsheet = async (
    title = DEFAULT_SHEET_TITLE,
    tabTitle = DEFAULT_TAB_TITLE
  ) => {
    if (!accessToken) {
      throw new Error('Vui lòng kết nối Google Drive trước.');
    }
    setErrorMessage(null);
    const created = await createSpreadsheetInDrive(
      accessToken,
      title,
      tabTitle
    );
    const firstTab = created.sheets[0]?.title ?? tabTitle;
    invalidateSheetCache();
    setSelectedSpreadsheet(created);
    selectedSpreadsheetRef.current = created;
    setSelectedSheetTitle(firstTab);
    selectedSheetTitleRef.current = firstTab;
    saveTargetRef({
      spreadsheetId: created.spreadsheetId,
      sheetTitle: firstTab,
    });
    void refreshDriveFiles(accessToken);

    const live = readLivePayloadFromIframe();
    if (live && hasMeaningfulPayloadData(live)) {
      stageAndSyncPayload(live);
    }
    void drainSyncQueue();
    void refreshLivePreview(accessToken, created, firstTab);
  };

  const handleQuickCreateFromBar = async () => {
    setIsQuickCreatingSheet(true);
    try {
      await handleCreateSpreadsheet();
      setActiveView('sheet');
    } catch (err) {
      handleApiError(err, 'Không thể tạo Google Sheet mới trên Drive.');
    } finally {
      setIsQuickCreatingSheet(false);
    }
  };

  const handleSelectTab = (tabTitle: string) => {
    invalidateSheetCache();
    setSelectedSheetTitle(tabTitle);
    selectedSheetTitleRef.current = tabTitle;
    if (selectedSpreadsheet) {
      saveTargetRef({
        spreadsheetId: selectedSpreadsheet.spreadsheetId,
        sheetTitle: tabTitle,
      });
      void refreshLivePreview(accessToken, selectedSpreadsheet, tabTitle);
    }
  };

  const handleAdminUnlockSuccess = (
    token: string,
    backend: AdminAuthBackend
  ) => {
    adminTokenRef.current = token;
    adminBackendRef.current = backend;
    setAdminToken(token);
    setAdminBackend(backend);
    setIsAdminPasswordOpen(false);
    setIsAdminUnlocked(true);
    setActiveView('sheet');

    if (backend === 'express') {
      void refreshServerInbox(token);
      void getWebhookConfig(token)
        .then((status) => setWebhookStatus(status))
        .catch(() => {});
      if (accessTokenRef.current && selectedSpreadsheetRef.current) {
        void drainSyncQueue();
        void refreshLivePreview();
      }
    } else if (backend === 'apps_script') {
      if (isDirectIntakeAvailable()) {
        setWebhookStatus({
          configured: true,
          source: 'default',
          maskedUrl: 'https://script.google.com/macros/s/…/exec',
          lastSuccessAt: null,
          lastError: null,
        });
      }
      void refreshLivePreview();
    }
  };

  // Lock Admin UI back to normal user mode WITHOUT clearing adminToken or Drive accessToken,
  // so background auto-sync from server -> Google Sheet continues seamlessly.
  const handleLockAdmin = () => {
    setIsAdminUnlocked(false);
    setIsSheetManagerOpen(false);
    setIsWebhookSetupOpen(false);
    setActiveView('program');
  };

  // Full end-to-end 6 random user test: works via 24/7 Apps Script OR Google Drive OAuth
  const handleRunRandomTests = async () => {
    const token = accessTokenRef.current;
    const sheet = selectedSpreadsheetRef.current;
    const tabTitle = selectedSheetTitleRef.current;
    if (!isDirectIntakeAvailable() && (!token || !sheet)) {
      setErrorMessage('Vui lòng kết nối Google Drive trước khi chạy test.');
      return;
    }

    setIsRunningBatchTest(true);
    setErrorMessage(null);
    const samples = generateRandomTestPayloads(6);

    try {
      const savedRows: number[] = [];
      for (let i = 0; i < samples.length; i++) {
        const sample = samples[i];
        setBatchTestStatus(
          `Đang gửi & đổ mẫu ${i + 1}/${samples.length}: ${sample.profile.name}…`
        );
        // 1) Post through server/Apps Script 24/7 intake
        const serverRes = await submitPayloadToServer(sample);
        let rowNumber = serverRes.sheetRowNumber ?? 0;
        let action: 'append' | 'update' = 'append';
        let timestamp = serverRes.receivedAt;
        let columnCount = 0;

        // 2) Fallback to Drive OAuth direct upsert only if 24/7 webhook didn't already write it
        if (!serverRes.syncedToSheet && token && sheet) {
          const result = await upsertPayloadAuto(
            token,
            sheet.spreadsheetId,
            tabTitle,
            sample
          );
          rowNumber = result.rowNumber;
          action = result.action;
          timestamp = result.timestamp;
          columnCount = result.columnCount;

          if (adminTokenRef.current && adminBackendRef.current === 'express') {
            await markServerSubmissionsSynced(adminTokenRef.current, [
              {
                sid: sample.sid,
                seq: sample.seq,
                rowNumber: result.rowNumber,
                syncedAt: result.timestamp,
              },
            ]).catch(() => {});
          }
        }

        if (rowNumber >= 2) {
          savedRows.push(rowNumber);
        }
        setSavedLocalRecords(recordSavedHistory(sample));
        setLastSync({
          timestamp,
          action,
          rowNumber: rowNumber || 2,
          columnCount,
          spreadsheetTitle: sheet?.title ?? DEFAULT_SHEET_TITLE,
          sheetTitle: tabTitle || DEFAULT_TAB_TITLE,
          profileName: sample.profile.name,
          sid: sample.sid,
        });
      }
      setBatchTestStatus(
        savedRows.length > 0
          ? `Đã test và lưu thành công 6/6 mẫu ngẫu nhiên vào Google Sheet (dòng ${savedRows[0]}–${savedRows[savedRows.length - 1]}).`
          : 'Đã test và lưu thành công 6/6 mẫu ngẫu nhiên vào Google Sheet.'
      );
      await refreshLivePreview(token, sheet, tabTitle);
    } catch (err) {
      setBatchTestStatus(null);
      handleApiError(err, 'Lỗi khi chạy test 6 mẫu ngẫu nhiên.');
    } finally {
      setIsRunningBatchTest(false);
    }
  };

  const isDriveConnected = Boolean(user && accessToken);
  const badgeCount =
    sheetRows.length > 0
      ? sheetRows.length
      : serverSubmissions.length > 0
        ? serverSubmissions.length
        : savedLocalRecords.length;

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-[#03251a]">
      {/* Top navigation bar: normal users only see Chương trình + Admin; all Sheet/Drive tabs are inside Admin */}
      <header className="shrink-0 border-b border-[#c9a227]/40 bg-[#021a10] px-3 py-1.5 text-[#f6f3e8]">
        {!isAdminUnlocked ? (
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setActiveView('program')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-linear-to-b from-[#f8dd7a] to-[#c9a227] px-3 py-1.5 text-xs font-bold text-[#06301f] transition cursor-pointer"
            >
              <LayoutTemplate className="h-3.5 w-3.5" />
              <span>Chương trình</span>
            </button>

            <button
              type="button"
              onClick={() => setIsAdminPasswordOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1f7a57] bg-[#063322] px-3 py-1.5 text-xs font-bold text-[#d8efe2] transition hover:border-[#c9a227] hover:bg-[#0a4a32] hover:text-[#f5d062] cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5 text-[#f5d062]" />
              <span>Admin</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Admin tabs (matching screenshot) */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setActiveView('program')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  activeView === 'program'
                    ? 'bg-linear-to-b from-[#f8dd7a] to-[#c9a227] text-[#06301f]'
                    : 'border border-[#1f7a57] bg-[#063322] text-[#d8efe2] hover:bg-[#0a4a32]'
                }`}
              >
                <LayoutTemplate className="h-3.5 w-3.5" />
                <span>Chương trình</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveView('sheet')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  activeView === 'sheet'
                    ? 'bg-linear-to-b from-[#f8dd7a] to-[#c9a227] text-[#06301f]'
                    : 'border border-[#1f7a57] bg-[#063322] text-[#d8efe2] hover:bg-[#0a4a32]'
                }`}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Xem Google Sheet</span>
                {badgeCount > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                      activeView === 'sheet'
                        ? 'bg-[#06301f] text-[#f8dd7a]'
                        : 'bg-[#0e5c3f] text-[#f5d062]'
                    }`}
                  >
                    {badgeCount}
                  </span>
                )}
              </button>
            </div>

            {/* Admin right status, Drive controls & lock button */}
            <div className="flex flex-wrap items-center gap-2">
              {!isDriveConnected && !selectedSpreadsheet ? (
                <>
                  {(serverPendingCount > 0 || queuedRecords.length > 0) && (
                    <span className="hidden text-[11px] text-[#f5d062] sm:inline">
                      {Math.max(serverPendingCount, queuedRecords.length)} hồ sơ
                      chờ đổ về Sheet
                    </span>
                  )}
                  <GoogleSignInButton
                    onClick={handleSignIn}
                    disabled={isAuthenticating}
                    label={
                      isAuthenticating
                        ? 'Đang kết nối…'
                        : 'Kết nối Google Drive'
                    }
                  />
                </>
              ) : isConnectingSheet && !selectedSpreadsheet ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#1f7a57] bg-[#063322] px-3 py-1.5 text-xs font-semibold text-[#f5d062]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Đang kết nối Sheet…</span>
                </span>
              ) : !selectedSpreadsheet ? (
                <button
                  type="button"
                  disabled={isQuickCreatingSheet}
                  onClick={handleQuickCreateFromBar}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-linear-to-b from-[#f8dd7a] to-[#c9a227] px-3 py-1.5 text-xs font-extrabold text-[#06301f] transition hover:brightness-105 disabled:opacity-60 cursor-pointer"
                >
                  {isQuickCreatingSheet ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  <span>Tạo Sheet trên Drive</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setActiveView('sheet')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#1f7a57] bg-[#063322] px-2.5 py-1 text-[11px] font-semibold text-[#d8efe2] transition hover:border-[#c9a227] cursor-pointer"
                  >
                    {isSyncing || isRunningBatchTest ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin text-[#f5d062]" />
                        <span className="text-[#f5d062]">
                          Đang đổ về Sheet…
                        </span>
                      </>
                    ) : lastSync ? (
                      <>
                        <CheckCircle2 className="h-3 w-3 text-[#3fd2a0]" />
                        <span>Đã đổ dòng {lastSync.rowNumber}</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-3 w-3 text-[#3fd2a0]" />
                        <span>Tự động đổ về Sheet</span>
                      </>
                    )}
                  </button>

                  <a
                    href={selectedSpreadsheet.spreadsheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-[#c9a227]/60 bg-[#0a4a32] px-2.5 py-1 text-xs font-bold text-[#f5d062] transition hover:bg-[#0e5c3f]"
                  >
                    <span>Mở Drive</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>

                  {isDriveConnected && (
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="rounded-lg border border-[#1f7a57] bg-[#063322] p-1.5 text-[#9ec4b0] transition hover:text-white cursor-pointer"
                      title={`Đăng xuất Google (${user?.email ?? ''})`}
                      aria-label="Đăng xuất Google"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                    </button>
                  )}
                </>
              )}

              <button
                type="button"
                onClick={handleLockAdmin}
                className="inline-flex items-center gap-1 rounded-lg border border-[#c9a227]/60 bg-[#063322] px-2.5 py-1 text-xs font-bold text-[#f5d062] transition hover:bg-[#0a4a32] cursor-pointer"
                title="Ẩn tab Admin (vẫn giữ tự động lưu ngầm cho người dùng)"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-[#3fd2a0]" />
                <span>Khóa Admin</span>
              </button>
            </div>
          </div>
        )}

        {isAdminUnlocked && errorMessage && (
          <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg border border-red-400/50 bg-red-950/80 px-3 py-1.5 text-xs text-red-100">
            <div className="flex items-center gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-300" />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="shrink-0 font-semibold text-red-200 hover:text-white cursor-pointer"
            >
              Đóng
            </button>
          </div>
        )}
      </header>

      {/* Main area: keep untouched HTML iframe always mounted so switching tabs never loses form state */}
      <div className="relative flex-1 overflow-hidden">
        <iframe
          ref={iframeRef}
          src={ORIGINAL_HTML_URL}
          title="Kiến Tạo Thịnh Vượng 2027"
          onLoad={handleIframeLoad}
          className={`h-full w-full border-0 bg-[#03251a] ${
            !isAdminUnlocked || activeView === 'program' ? 'block' : 'hidden'
          }`}
        />

        {isAdminUnlocked && activeView === 'sheet' && (
          <LiveSheetViewer
            user={user}
            hasAccessToken={Boolean(accessToken)}
            isAuthenticating={isAuthenticating}
            isConnectingSheet={isConnectingSheet}
            isSyncing={isSyncing}
            isLoadingPreview={isLoadingPreview}
            isRunningBatchTest={isRunningBatchTest}
            batchTestStatus={batchTestStatus}
            fixedSpreadsheetUrl={FIXED_SPREADSHEET_URL}
            selectedSpreadsheet={selectedSpreadsheet}
            selectedSheetTitle={selectedSheetTitle}
            sheetHeaders={sheetHeaders}
            sheetRows={sheetRows}
            serverSubmissions={serverSubmissions}
            serverPendingCount={serverPendingCount}
            queuedRecords={queuedRecords}
            savedLocalRecords={savedLocalRecords}
            lastSync={lastSync}
            onSignIn={handleSignIn}
            onRetryConnectFixedSheet={() => {
              if (accessToken) {
                void connectFixedSpreadsheet(accessToken);
              }
            }}
            onCreateDefaultSheet={() => handleCreateSpreadsheet()}
            onConnectById={async (id) => {
              if (!accessToken) {
                throw new Error('Vui lòng kết nối Google Drive trước.');
              }
              await connectSpreadsheetById(accessToken, id);
            }}
            onSelectTab={handleSelectTab}
            onRefreshPreview={() => {
              void refreshLivePreview();
            }}
            onSyncAllPendingNow={() => {
              void drainSyncQueue();
            }}
            onOpenSheetManager={() => setIsSheetManagerOpen(true)}
            onRunRandomTests={() => {
              void handleRunRandomTests();
            }}
            webhookStatus={webhookStatus}
            onOpenWebhookSetup={() => setIsWebhookSetupOpen(true)}
          />
        )}
      </div>

      {/* Mandatory 4-field registration gate when clicking "Vào chương trình" */}
      <RegistrationGateModal
        isOpen={isGateOpen}
        initialValues={gateInitialValues}
        onSubmit={handleRegistrationSubmit}
        onClose={() => setIsGateOpen(false)}
      />

      {/* Admin password modal */}
      <AdminPasswordModal
        isOpen={isAdminPasswordOpen}
        fixedSpreadsheetUrl={FIXED_SPREADSHEET_URL}
        onSuccess={handleAdminUnlockSuccess}
        onClose={() => setIsAdminPasswordOpen(false)}
      />

      {/* 24/7 Apps Script direct webhook setup modal (Admin only) */}
      <AppsScriptSetupModal
        isOpen={isAdminUnlocked && isWebhookSetupOpen}
        adminToken={adminBackend === 'express' ? adminToken : null}
        fixedSpreadsheetUrl={FIXED_SPREADSHEET_URL}
        webhookStatus={webhookStatus}
        onClose={() => setIsWebhookSetupOpen(false)}
        onSaved={(status) => {
          setWebhookStatus(status);
          void refreshLivePreview();
        }}
      />

      {/* Optional Sheet switcher / creator modal (Admin only) */}
      <SheetManagerModal
        isOpen={isAdminUnlocked && isSheetManagerOpen}
        userEmail={user?.email ?? ''}
        driveFiles={driveFiles}
        isLoadingFiles={isLoadingFiles}
        selectedSpreadsheet={selectedSpreadsheet}
        selectedSheetTitle={selectedSheetTitle}
        onClose={() => setIsSheetManagerOpen(false)}
        onRefreshFiles={() => {
          if (accessToken) {
            void refreshDriveFiles(accessToken);
          }
        }}
        onSelectSpreadsheetById={async (id, tab) => {
          if (!accessToken) {
            throw new Error('Vui lòng kết nối Google Drive trước.');
          }
          await connectSpreadsheetById(accessToken, id, tab);
          setIsSheetManagerOpen(false);
        }}
        onSelectTab={handleSelectTab}
        onCreateSpreadsheet={handleCreateSpreadsheet}
      />
    </div>
  );
}
