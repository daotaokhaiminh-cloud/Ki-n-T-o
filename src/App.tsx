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
import type {
  DriveSpreadsheetFile,
  FormPayload,
  SpreadsheetMetadata,
  SyncRecord,
} from './types/sheets';
import { AdminPasswordModal } from './components/AdminPasswordModal';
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

function loadSyncQueue(): Record<string, FormPayload> {
  try {
    const raw = localStorage.getItem(SYNC_QUEUE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, FormPayload>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveSyncQueue(queue: Record<string, FormPayload>): void {
  try {
    const keys = Object.keys(queue);
    if (keys.length === 0) {
      localStorage.removeItem(SYNC_QUEUE_STORAGE_KEY);
      return;
    }
    if (keys.length > 25) {
      keys
        .sort((a, b) => (queue[a]?.seq || 0) - (queue[b]?.seq || 0))
        .slice(0, keys.length - 25)
        .forEach((oldKey) => {
          delete queue[oldKey];
        });
    }
    localStorage.setItem(SYNC_QUEUE_STORAGE_KEY, JSON.stringify(queue));
  } catch {
    // Ignore storage errors
  }
}

function getSortedQueuedRecords(): FormPayload[] {
  return Object.values(loadSyncQueue()).sort(
    (a, b) => (b.seq || 0) - (a.seq || 0)
  );
}

function loadSavedHistory(): Record<string, FormPayload> {
  try {
    const raw = localStorage.getItem(SAVED_HISTORY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, FormPayload>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function recordSavedHistory(payload: FormPayload): FormPayload[] {
  const history = loadSavedHistory();
  history[payload.sid] = payload;
  const keys = Object.keys(history);
  if (keys.length > 50) {
    keys
      .sort((a, b) => (history[a]?.seq || 0) - (history[b]?.seq || 0))
      .slice(0, keys.length - 50)
      .forEach((oldKey) => {
        delete history[oldKey];
      });
  }
  try {
    localStorage.setItem(SAVED_HISTORY_STORAGE_KEY, JSON.stringify(history));
  } catch {
    // Ignore storage errors
  }
  return Object.values(history).sort((a, b) => (b.seq || 0) - (a.seq || 0));
}

function getSortedSavedHistory(): FormPayload[] {
  return Object.values(loadSavedHistory()).sort(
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

export default function App() {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const cleanupIframeListenersRef = useRef<(() => void) | null>(null);
  const iframeDebounceTimerRef = useRef<number | null>(null);

  // Live refs for single-flight automatic sync
  const accessTokenRef = useRef<string | null>(getAccessToken());
  const selectedSpreadsheetRef = useRef<SpreadsheetMetadata | null>(null);
  const selectedSheetTitleRef = useRef<string>('');
  const isDrainingRef = useRef<boolean>(false);
  const drainAgainRef = useRef<boolean>(false);

  const [isAdminUnlocked, setIsAdminUnlocked] = useState(false);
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

  // Live Google Sheet preview state
  const [sheetHeaders, setSheetHeaders] = useState<string[]>([]);
  const [sheetRows, setSheetRows] = useState<string[][]>([]);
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

  // Mandatory 4-field student registration gate
  const [isGateOpen, setIsGateOpen] = useState(false);
  const [gateInitialValues, setGateInitialValues] = useState({
    name: '',
    dob: '',
    genderIndex: '',
    phone: '',
  });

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

  const refreshLivePreview = useCallback(
    async (
      tokenArg?: string | null,
      sheetArg?: SpreadsheetMetadata | null,
      tabArg?: string
    ) => {
      const token = tokenArg ?? accessTokenRef.current;
      const sheet = sheetArg ?? selectedSpreadsheetRef.current;
      const tab = tabArg ?? selectedSheetTitleRef.current;
      if (!token || !sheet || !tab) return;

      setIsLoadingPreview(true);
      try {
        const preview = await fetchSheetPreview(
          token,
          sheet.spreadsheetId,
          tab,
          100
        );
        setSheetHeaders(preview.headers);
        setSheetRows(preview.rows);
      } catch (err) {
        handleApiError(err, 'Không thể tải nội dung Google Sheet.');
      } finally {
        setIsLoadingPreview(false);
      }
    },
    [handleApiError]
  );

  // Serialized single-flight automatic writer to Google Sheets on Drive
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
      const queue = loadSyncQueue();
      const sids = Object.keys(queue);

      for (const sid of sids) {
        const token = accessTokenRef.current;
        const sheet = selectedSpreadsheetRef.current;
        const tabTitle = selectedSheetTitleRef.current;

        if (!token || !sheet) break;

        const payload = queue[sid];
        if (!payload || !hasMeaningfulPayloadData(payload)) {
          const latestQueue = loadSyncQueue();
          delete latestQueue[sid];
          saveSyncQueue(latestQueue);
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

        const latestQueue = loadSyncQueue();
        if (
          latestQueue[sid] &&
          (latestQueue[sid].seq || 0) <= (payload.seq || 0)
        ) {
          delete latestQueue[sid];
          saveSyncQueue(latestQueue);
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

  const stageAndSyncPayload = useCallback(
    (payload: FormPayload) => {
      if (!hasMeaningfulPayloadData(payload)) {
        return;
      }

      const sid = payload.sid || `sid_${Date.now()}`;
      const normalized: FormPayload = {
        ...payload,
        sid,
        seq: payload.seq || Date.now(),
      };

      const queue = loadSyncQueue();
      queue[sid] = normalized;
      saveSyncQueue(queue);
      setQueuedRecords(getSortedQueuedRecords());
      setSavedLocalRecords(recordSavedHistory(normalized));

      if (accessTokenRef.current && selectedSpreadsheetRef.current) {
        void drainSyncQueue();
      }
    },
    [drainSyncQueue]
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

      // Immediately push any entered data and load live Sheet rows
      const live = readLivePayloadFromIframe();
      if (live && hasMeaningfulPayloadData(live)) {
        stageAndSyncPayload(live);
      } else if (getSortedQueuedRecords().length > 0) {
        void drainSyncQueue();
      }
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

  const refreshDriveFiles = useCallback(
    async (token: string) => {
      setIsLoadingFiles(true);
      try {
        const files = await listAppSpreadsheets(token);
        setDriveFiles(files);
      } catch {
        // Non-blocking: fixed spreadsheet connection does not depend on listing Drive files
      } finally {
        setIsLoadingFiles(false);
      }
    },
    []
  );

  // Immediately connect directly to the user's fixed Google Sheet on sign-in
  useEffect(() => {
    if (user && accessToken) {
      void connectFixedSpreadsheet(accessToken);
      void refreshDriveFiles(accessToken);
    }
  }, [user, accessToken, connectFixedSpreadsheet, refreshDriveFiles]);

  // Refresh live Sheet preview whenever user switches to the "Xem Google Sheet" tab
  useEffect(() => {
    if (
      activeView === 'sheet' &&
      accessTokenRef.current &&
      selectedSpreadsheetRef.current &&
      selectedSheetTitleRef.current
    ) {
      void refreshLivePreview();
    }
  }, [activeView, refreshLivePreview]);

  // Attach runtime google.script.run bridge + direct input/change capture + mandatory 4-field gate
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

      // Direct debounced input/change capture on the untouched HTML so EVERY edit flows straight to Drive Sheet
      const scheduleDirectCapture = () => {
        if (iframeDebounceTimerRef.current !== null) {
          window.clearTimeout(iframeDebounceTimerRef.current);
        }
        iframeDebounceTimerRef.current = window.setTimeout(() => {
          iframeDebounceTimerRef.current = null;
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
        }, 1000);
      };

      // Require 4 fields (Họ tên, Ngày sinh, Giới tính, SĐT) when clicking "Vào chương trình" (#go, #go2)
      const onDocumentClickCapture = (e: Event) => {
        const target = e.target as HTMLElement | null;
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
        }
      };

      doc.addEventListener('click', onDocumentClickCapture, true);
      doc.addEventListener('input', scheduleDirectCapture);
      doc.addEventListener('change', scheduleDirectCapture);

      cleanupIframeListenersRef.current = () => {
        doc.removeEventListener('click', onDocumentClickCapture, true);
        doc.removeEventListener('input', scheduleDirectCapture);
        doc.removeEventListener('change', scheduleDirectCapture);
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

  // Submit 4 mandatory profile fields -> link to Tab Tài chính (#t1) -> enter program -> immediately push to Drive Sheet
  const handleRegistrationSubmit = useCallback(
    (profile: RegistrationProfileInput) => {
      const iframe = iframeRef.current;
      const win = iframe?.contentWindow as UntouchedHtmlWindow | null;
      const doc = iframe?.contentDocument;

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

        if (typeof win.calc === 'function') {
          win.calc();
        }
        if (typeof win.payload === 'function') {
          const fresh = win.payload();
          if (fresh && typeof fresh === 'object') {
            stageAndSyncPayload(fresh);
          }
        }

        // Open "Hồ sơ học viên" accordion in Tab Tài chính so linked fields are immediately visible
        const profileSection = fTen?.closest('section.acc');
        if (profileSection) {
          profileSection.classList.add('open');
          const heading = profileSection.querySelector('h3');
          heading?.setAttribute('aria-expanded', 'true');
        }

        doc.body.classList.add('in');
        win.scrollTo(0, 0);
      }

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

    // Immediately flush any already entered/queued data into the new Sheet
    const live = readLivePayloadFromIframe();
    if (live && hasMeaningfulPayloadData(live)) {
      stageAndSyncPayload(live);
    } else if (getSortedQueuedRecords().length > 0) {
      void drainSyncQueue();
    } else {
      void refreshLivePreview(accessToken, created, firstTab);
    }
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

  const handleAdminUnlockSuccess = () => {
    setIsAdminPasswordOpen(false);
    setIsAdminUnlocked(true);
    setActiveView('sheet');
    if (accessTokenRef.current && selectedSpreadsheetRef.current) {
      if (getSortedQueuedRecords().length > 0) {
        void drainSyncQueue();
      }
      void refreshLivePreview();
    }
  };

  // Lock Admin UI back to normal user mode WITHOUT signing out of Google Drive,
  // so student inputs keep silently auto-saving to the fixed Google Sheet.
  const handleLockAdmin = () => {
    setIsAdminUnlocked(false);
    setIsSheetManagerOpen(false);
    setActiveView('program');
  };

  const handleRunRandomTests = async () => {
    const token = accessTokenRef.current;
    const sheet = selectedSpreadsheetRef.current;
    const tabTitle = selectedSheetTitleRef.current;
    if (!token || !sheet) {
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
          `Đang đổ mẫu ngẫu nhiên ${i + 1}/${samples.length}: ${sample.profile.name}…`
        );
        const result = await upsertPayloadAuto(
          token,
          sheet.spreadsheetId,
          tabTitle,
          sample
        );
        savedRows.push(result.rowNumber);
        setSavedLocalRecords(recordSavedHistory(sample));
        setLastSync({
          timestamp: result.timestamp,
          action: result.action,
          rowNumber: result.rowNumber,
          columnCount: result.columnCount,
          spreadsheetTitle: result.spreadsheetTitle,
          sheetTitle: result.sheetTitle,
          profileName: sample.profile.name,
          sid: sample.sid,
        });
      }
      setBatchTestStatus(
        `Đã test và lưu thành công 6/6 mẫu ngẫu nhiên vào Google Sheet (dòng ${savedRows[0]}–${savedRows[savedRows.length - 1]}).`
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
                {(sheetRows.length > 0 || savedLocalRecords.length > 0) && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                      activeView === 'sheet'
                        ? 'bg-[#06301f] text-[#f8dd7a]'
                        : 'bg-[#0e5c3f] text-[#f5d062]'
                    }`}
                  >
                    {sheetRows.length > 0
                      ? sheetRows.length
                      : savedLocalRecords.length}
                  </span>
                )}
              </button>
            </div>

            {/* Admin right status, Drive controls & lock button */}
            <div className="flex flex-wrap items-center gap-2">
              {!isDriveConnected ? (
                <>
                  {queuedRecords.length > 0 && (
                    <span className="hidden text-[11px] text-[#f5d062] sm:inline">
                      {queuedRecords.length} bản ghi chờ đổ về Sheet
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

                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="rounded-lg border border-[#1f7a57] bg-[#063322] p-1.5 text-[#9ec4b0] transition hover:text-white cursor-pointer"
                    title={`Đăng xuất Google (${user?.email ?? ''})`}
                    aria-label="Đăng xuất Google"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                  </button>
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
            onOpenSheetManager={() => setIsSheetManagerOpen(true)}
            onRunRandomTests={() => {
              void handleRunRandomTests();
            }}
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
        onSuccess={handleAdminUnlockSuccess}
        onClose={() => setIsAdminPasswordOpen(false)}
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
