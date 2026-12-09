import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { CheckCircle2, ExternalLink, X } from 'lucide-react';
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
  executeUpsertPlan,
  getSpreadsheetMetadata,
  GoogleApiError,
  hasMeaningfulPayloadData,
  invalidateSheetCache,
  listAppSpreadsheets,
  prepareUpsertPlan,
  upsertPayloadAuto,
} from './services/sheetsService';
import type {
  DriveSpreadsheetFile,
  FormPayload,
  SpreadsheetMetadata,
  SyncRecord,
  UpsertPlan,
} from './types/sheets';
import { AdminSheetsModal } from './components/AdminSheetsModal';
import { SheetManagerModal } from './components/SheetManagerModal';
import { ConfirmSyncModal } from './components/ConfirmSyncModal';
import {
  isValidDob,
  isValidPhoneNumber,
  RegistrationGateModal,
  type RegistrationProfileInput,
} from './components/RegistrationGateModal';

const ORIGINAL_HTML_URL = '/assets/aistudio/Index_f88e0bfb.html';
const TARGET_STORAGE_KEY = 'kttv27_sheet_target';
const SYNC_QUEUE_STORAGE_KEY = 'kttv27_sync_queue';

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

function loadSavedTarget(): SavedTargetRef | null {
  try {
    const raw = localStorage.getItem(TARGET_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedTargetRef;
    return parsed?.spreadsheetId ? parsed : null;
  } catch {
    return null;
  }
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
    // Keep at most 25 most recent sessions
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
  const latestPayloadRef = useRef<FormPayload | null>(null);
  const cleanupIframeListenersRef = useRef<(() => void) | null>(null);
  const adminTapTimestampsRef = useRef<number[]>([]);

  // Live refs for single-flight automatic sync queue
  const accessTokenRef = useRef<string | null>(getAccessToken());
  const selectedSpreadsheetRef = useRef<SpreadsheetMetadata | null>(null);
  const selectedSheetTitleRef = useRef<string>('');
  const autoSyncEnabledRef = useRef<boolean>(false);
  const isDrainingRef = useRef<boolean>(false);
  const drainAgainRef = useRef<boolean>(false);

  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(() =>
    getAccessToken()
  );
  const [isAuthenticating, setIsAuthenticating] = useState(false);

  const [driveFiles, setDriveFiles] = useState<DriveSpreadsheetFile[]>([]);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);

  const [selectedSpreadsheet, setSelectedSpreadsheet] =
    useState<SpreadsheetMetadata | null>(null);
  const [selectedSheetTitle, setSelectedSheetTitle] = useState<string>('');

  // Auto-sync state (enabled only after explicit admin confirmation for the active Sheet)
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(false);
  const [isAutoSyncing, setIsAutoSyncing] = useState(false);
  const [queuedCount, setQueuedCount] = useState(
    () => Object.keys(loadSyncQueue()).length
  );

  // Hidden admin panel state (kept invisible to students)
  const [isAdminPanelOpen, setIsAdminPanelOpen] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return (
        params.get('admin') === 'sheet' ||
        window.location.hash === '#admin-sheet'
      );
    } catch {
      return false;
    }
  });
  const [isSheetManagerOpen, setIsSheetManagerOpen] = useState(false);
  const [isPreparingSync, setIsPreparingSync] = useState(false);
  const [pendingPlan, setPendingPlan] = useState<UpsertPlan | null>(null);
  const [isExecutingSync, setIsExecutingSync] = useState(false);

  // Mandatory student registration gate state
  const [isGateOpen, setIsGateOpen] = useState(false);
  const [gateInitialValues, setGateInitialValues] = useState({
    name: '',
    dob: '',
    genderIndex: '',
    phone: '',
  });

  const [hasUnsyncedChanges, setHasUnsyncedChanges] = useState(
    () => Object.keys(loadSyncQueue()).length > 0
  );
  const [lastSync, setLastSync] = useState<SyncRecord | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<{
    message: string;
    url: string;
  } | null>(null);

  // Keep refs synchronized with latest state
  useEffect(() => {
    accessTokenRef.current = accessToken;
  }, [accessToken]);

  useEffect(() => {
    selectedSpreadsheetRef.current = selectedSpreadsheet;
  }, [selectedSpreadsheet]);

  useEffect(() => {
    selectedSheetTitleRef.current = selectedSheetTitle;
  }, [selectedSheetTitle]);

  useEffect(() => {
    autoSyncEnabledRef.current = autoSyncEnabled;
  }, [autoSyncEnabled]);

  const handleApiError = useCallback((err: unknown, fallback: string) => {
    if (err instanceof GoogleApiError) {
      if (err.status === 401) {
        clearAccessToken();
        setAutoSyncEnabled(false);
        autoSyncEnabledRef.current = false;
        setErrorMessage(
          'Phiên kết nối Google Drive đã hết hạn. Vui lòng nhấn "Kết nối lại Google Drive" để tiếp tục.'
        );
        return;
      }
      if (err.status === 403) {
        setErrorMessage(
          'Tài khoản Google chưa có quyền chỉnh sửa bảng tính này hoặc chưa cấp đủ quyền Google Sheets/Drive.'
        );
        return;
      }
      setErrorMessage(err.message || fallback);
      return;
    }
    setErrorMessage(err instanceof Error ? err.message : fallback);
  }, []);

  // Serialized single-flight queue drainer for automatic Drive sync
  const drainSyncQueue = useCallback(async () => {
    if (
      !autoSyncEnabledRef.current ||
      !accessTokenRef.current ||
      !selectedSpreadsheetRef.current
    ) {
      return;
    }

    if (isDrainingRef.current) {
      drainAgainRef.current = true;
      return;
    }

    isDrainingRef.current = true;
    setIsAutoSyncing(true);

    try {
      const queue = loadSyncQueue();
      const sids = Object.keys(queue);

      for (const sid of sids) {
        const token = accessTokenRef.current;
        const sheet = selectedSpreadsheetRef.current;
        const tabTitle = selectedSheetTitleRef.current;

        if (!autoSyncEnabledRef.current || !token || !sheet) {
          break;
        }

        const payload = queue[sid];
        if (!payload || !hasMeaningfulPayloadData(payload)) {
          const latestQueue = loadSyncQueue();
          delete latestQueue[sid];
          saveSyncQueue(latestQueue);
          setQueuedCount(Object.keys(latestQueue).length);
          continue;
        }

        const result = await upsertPayloadAuto(
          token,
          sheet.spreadsheetId,
          tabTitle,
          payload
        );

        // Remove from queue only if no newer payload arrived for this SID during upload
        const latestQueue = loadSyncQueue();
        if (latestQueue[sid] && (latestQueue[sid].seq || 0) <= (payload.seq || 0)) {
          delete latestQueue[sid];
          saveSyncQueue(latestQueue);
        }

        const remainingCount = Object.keys(latestQueue).length;
        setQueuedCount(remainingCount);
        setHasUnsyncedChanges(remainingCount > 0);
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
      handleApiError(err, 'Không thể tự động đổ dữ liệu vào Google Sheet.');
    } finally {
      isDrainingRef.current = false;
      setIsAutoSyncing(false);

      if (drainAgainRef.current) {
        drainAgainRef.current = false;
        if (
          autoSyncEnabledRef.current &&
          accessTokenRef.current &&
          selectedSpreadsheetRef.current
        ) {
          void drainSyncQueue();
        }
      }
    }
  }, [handleApiError]);

  const stagePayloadForSync = useCallback(
    (payload: FormPayload) => {
      latestPayloadRef.current = payload;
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
      setQueuedCount(Object.keys(queue).length);
      setHasUnsyncedChanges(true);

      if (
        autoSyncEnabledRef.current &&
        accessTokenRef.current &&
        selectedSpreadsheetRef.current
      ) {
        void drainSyncQueue();
      }
    },
    [drainSyncQueue]
  );

  // Hidden keyboard shortcut (Ctrl+Shift+G / Cmd+Shift+G) to open organizer Google Sheets panel
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        setIsAdminPanelOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Clean up iframe listeners on unmount
  useEffect(() => {
    return () => {
      cleanupIframeListenersRef.current?.();
      cleanupIframeListenersRef.current = null;
    };
  }, []);

  // Subscribe to Firebase Auth & in-memory Workspace OAuth token
  useEffect(() => {
    const unsubAuth = initAuth((authUser) => {
      setUser(authUser);
      if (!authUser) {
        setSelectedSpreadsheet(null);
        setSelectedSheetTitle('');
        setDriveFiles([]);
        setAutoSyncEnabled(false);
        autoSyncEnabledRef.current = false;
        invalidateSheetCache();
      }
    });
    const unsubToken = subscribeAccessToken((token) => {
      setAccessToken(token);
      accessTokenRef.current = token;
      if (!token) {
        setAutoSyncEnabled(false);
        autoSyncEnabledRef.current = false;
      }
    });
    return () => {
      unsubAuth();
      unsubToken();
    };
  }, []);

  const loadSpreadsheetById = useCallback(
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
      // Switching sheets requires re-confirming auto-sync for the newly selected target
      setAutoSyncEnabled(false);
      autoSyncEnabledRef.current = false;
      saveTargetRef({
        spreadsheetId: metadata.spreadsheetId,
        sheetTitle: chosenTab,
      });
      return metadata;
    },
    []
  );

  const refreshDriveFiles = useCallback(
    async (token: string, autoConnectIfUnselected = false) => {
      setIsLoadingFiles(true);
      try {
        const files = await listAppSpreadsheets(token);
        setDriveFiles(files);

        if (autoConnectIfUnselected) {
          const saved = loadSavedTarget();
          if (saved?.spreadsheetId) {
            try {
              await loadSpreadsheetById(
                token,
                saved.spreadsheetId,
                saved.sheetTitle
              );
              return;
            } catch {
              saveTargetRef(null);
            }
          }

          if (files.length > 0) {
            try {
              await loadSpreadsheetById(token, files[0].id);
            } catch {
              // Ignore auto-select failure; admin can pick manually
            }
          }
        }
      } catch (err) {
        handleApiError(err, 'Không thể tải danh sách Google Sheets từ Drive.');
      } finally {
        setIsLoadingFiles(false);
      }
    },
    [handleApiError, loadSpreadsheetById]
  );

  // Load Drive spreadsheets whenever we obtain a fresh in-memory access token
  useEffect(() => {
    if (user && accessToken) {
      void refreshDriveFiles(accessToken, true);
    }
  }, [user, accessToken, refreshDriveFiles]);

  // Auto-dismiss manual admin success banner
  useEffect(() => {
    if (!successBanner) return;
    const timer = window.setTimeout(() => setSuccessBanner(null), 9000);
    return () => window.clearTimeout(timer);
  }, [successBanner]);

  // Attach runtime google.script.run bridge + mandatory registration gate to untouched HTML iframe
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
          stagePayloadForSync(incomingPayload);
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

      // Capture clicks on "Vào chương trình" (#go and #go2) before HTML's handler runs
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

      // Also support hidden shortcut Ctrl+Shift+G when focus is inside the iframe
      const onIframeKeyDown = (e: KeyboardEvent) => {
        if (
          (e.ctrlKey || e.metaKey) &&
          e.shiftKey &&
          e.key.toLowerCase() === 'g'
        ) {
          e.preventDefault();
          setIsAdminPanelOpen((prev) => !prev);
        }
      };

      doc.addEventListener('click', onDocumentClickCapture, true);
      win.addEventListener('keydown', onIframeKeyDown);

      cleanupIframeListenersRef.current = () => {
        doc.removeEventListener('click', onDocumentClickCapture, true);
        win.removeEventListener('keydown', onIframeKeyDown);
      };
    } catch (err) {
      console.warn('Could not attach iframe bridge:', err);
    }
  }, [stagePayloadForSync]);

  // Write the 4 required registration fields straight into Tab Tài chính (#t1), enter program, and auto-sync to Drive Sheet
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

        // Recalculate & persist inside untouched HTML immediately
        if (typeof win.calc === 'function') {
          win.calc();
        }
        if (typeof win.payload === 'function') {
          const freshPayload = win.payload();
          if (freshPayload && typeof freshPayload === 'object') {
            stagePayloadForSync(freshPayload);
          }
        }

        // Open the "Hồ sơ học viên" accordion in Tab Tài chính so linked fields are immediately visible
        const profileSection = fTen?.closest('section.acc');
        if (profileSection) {
          profileSection.classList.add('open');
          const heading = profileSection.querySelector('h3');
          heading?.setAttribute('aria-expanded', 'true');
        }

        // Enter program (same action as #go/#go2 inside untouched HTML)
        doc.body.classList.add('in');
        win.scrollTo(0, 0);
      }

      setIsGateOpen(false);
    },
    [stagePayloadForSync]
  );

  const readCurrentPayloadFromIframe = useCallback((): FormPayload | null => {
    try {
      const win = iframeRef.current?.contentWindow as UntouchedHtmlWindow | null;
      if (win && typeof win.payload === 'function') {
        const fresh = win.payload();
        if (fresh && typeof fresh === 'object') {
          latestPayloadRef.current = fresh;
          return fresh;
        }
      }
    } catch {
      // Fallback below
    }

    if (latestPayloadRef.current) {
      return latestPayloadRef.current;
    }

    const queue = loadSyncQueue();
    const queuedEntries = Object.values(queue);
    if (queuedEntries.length > 0) {
      queuedEntries.sort((a, b) => (b.seq || 0) - (a.seq || 0));
      return queuedEntries[0];
    }

    try {
      const pendRaw = localStorage.getItem('f27pend');
      if (pendRaw) {
        const pend = JSON.parse(pendRaw) as Record<string, FormPayload>;
        const entries = Object.values(pend);
        if (entries.length > 0) {
          entries.sort((a, b) => (b.seq || 0) - (a.seq || 0));
          return entries[0];
        }
      }
    } catch {
      // Ignore parse errors
    }

    return null;
  }, []);

  const handleHiddenCornerTap = () => {
    const now = Date.now();
    const recent = adminTapTimestampsRef.current.filter((t) => now - t < 2500);
    recent.push(now);
    adminTapTimestampsRef.current = recent;
    if (recent.length >= 5) {
      adminTapTimestampsRef.current = [];
      setIsAdminPanelOpen(true);
    }
  };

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
    setPendingPlan(null);
    setIsSheetManagerOpen(false);
    setAutoSyncEnabled(false);
    autoSyncEnabledRef.current = false;
    invalidateSheetCache();
    try {
      await signOutGoogle();
    } catch (err) {
      handleApiError(err, 'Không thể đăng xuất.');
    }
  };

  const handleSelectSpreadsheetById = async (
    spreadsheetId: string,
    preferredTab?: string
  ) => {
    if (!accessToken) {
      throw new Error('Vui lòng kết nối lại Google Drive trước.');
    }
    await loadSpreadsheetById(accessToken, spreadsheetId, preferredTab);
  };

  const handleSelectTab = (tabTitle: string) => {
    invalidateSheetCache();
    setSelectedSheetTitle(tabTitle);
    selectedSheetTitleRef.current = tabTitle;
    setAutoSyncEnabled(false);
    autoSyncEnabledRef.current = false;
    if (selectedSpreadsheet) {
      saveTargetRef({
        spreadsheetId: selectedSpreadsheet.spreadsheetId,
        sheetTitle: tabTitle,
      });
    }
  };

  const handleCreateSpreadsheet = async (title: string, tabTitle: string) => {
    if (!accessToken) {
      throw new Error('Vui lòng kết nối lại Google Drive trước.');
    }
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
    setAutoSyncEnabled(false);
    autoSyncEnabledRef.current = false;
    saveTargetRef({
      spreadsheetId: created.spreadsheetId,
      sheetTitle: firstTab,
    });
    setSuccessBanner({
      message: `Đã tạo bảng tính "${created.title}" trên Google Drive.`,
      url: created.spreadsheetUrl,
    });
    void refreshDriveFiles(accessToken, false);
  };

  // Explicit admin confirmation to enable real-time automatic sync on registration & data input
  const handleConfirmEnableAutoSync = () => {
    if (!accessToken || !selectedSpreadsheet) return;
    setErrorMessage(null);
    setAutoSyncEnabled(true);
    autoSyncEnabledRef.current = true;

    // Also stage the current live form payload if meaningful and flush everything queued
    const live = readCurrentPayloadFromIframe();
    if (live && hasMeaningfulPayloadData(live)) {
      stagePayloadForSync(live);
    } else {
      void drainSyncQueue();
    }
  };

  const handleDisableAutoSync = () => {
    setAutoSyncEnabled(false);
    autoSyncEnabledRef.current = false;
  };

  const handleRequestSync = async () => {
    setErrorMessage(null);

    if (!accessToken) {
      setErrorMessage('Vui lòng đăng nhập và kết nối Google Drive trước.');
      return;
    }

    if (!selectedSpreadsheet) {
      setIsSheetManagerOpen(true);
      return;
    }

    const livePayload = readCurrentPayloadFromIframe();
    if (!livePayload) {
      setErrorMessage(
        'Chưa đọc được dữ liệu từ chương trình HTML. Vui lòng chờ trang tải xong rồi thử lại.'
      );
      return;
    }

    setIsPreparingSync(true);
    try {
      const plan = await prepareUpsertPlan(
        accessToken,
        selectedSpreadsheet.spreadsheetId,
        selectedSheetTitle,
        livePayload
      );
      setPendingPlan(plan);
    } catch (err) {
      handleApiError(
        err,
        'Không thể kiểm tra cấu trúc Google Sheet. Vui lòng thử lại.'
      );
    } finally {
      setIsPreparingSync(false);
    }
  };

  const handleConfirmSync = async () => {
    if (!pendingPlan || !accessToken) return;

    setIsExecutingSync(true);
    setErrorMessage(null);
    try {
      const result = await executeUpsertPlan(accessToken, pendingPlan);
      invalidateSheetCache(pendingPlan.spreadsheetId, pendingPlan.sheetTitle);

      // Remove synced SID from local queue
      const queue = loadSyncQueue();
      if (pendingPlan.payload.sid && queue[pendingPlan.payload.sid]) {
        delete queue[pendingPlan.payload.sid];
        saveSyncQueue(queue);
      }
      const remaining = Object.keys(queue).length;
      setQueuedCount(remaining);
      setHasUnsyncedChanges(remaining > 0);

      setLastSync({
        timestamp: result.timestamp,
        action: result.action,
        rowNumber: result.rowNumber,
        columnCount: result.columnCount,
        spreadsheetTitle: pendingPlan.spreadsheetTitle,
        sheetTitle: pendingPlan.sheetTitle,
        profileName: pendingPlan.payload.profile?.name || 'Học viên',
        sid: pendingPlan.payload.sid,
      });
      setSuccessBanner({
        message: `Đã ${
          result.action === 'update' ? 'cập nhật' : 'thêm mới'
        } dòng ${result.rowNumber} (${result.columnCount} cột) vào "${
          pendingPlan.spreadsheetTitle
        }" · Tab ${pendingPlan.sheetTitle}.`,
        url: pendingPlan.spreadsheetUrl,
      });
      setPendingPlan(null);
      setIsAdminPanelOpen(false);
    } catch (err) {
      handleApiError(err, 'Không thể ghi dữ liệu vào Google Sheet.');
      setPendingPlan(null);
    } finally {
      setIsExecutingSync(false);
    }
  };

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#03251a]">
      {/* Untouched HTML rendered full-screen without visible Google Drive/Sheets header */}
      <iframe
        ref={iframeRef}
        src={ORIGINAL_HTML_URL}
        title="Kiến Tạo Thịnh Vượng 2027"
        onLoad={handleIframeLoad}
        className="h-full w-full border-0 bg-[#03251a]"
      />

      {/* Invisible 5-tap corner trigger for organizer Google Sheets panel on mobile/desktop */}
      <button
        type="button"
        onClick={handleHiddenCornerTap}
        tabIndex={-1}
        aria-hidden="true"
        className="fixed top-0 right-0 z-20 h-7 w-7 opacity-0"
      />

      {/* Mandatory registration gate when clicking "Vào chương trình" */}
      <RegistrationGateModal
        isOpen={isGateOpen}
        initialValues={gateInitialValues}
        onSubmit={handleRegistrationSubmit}
        onClose={() => setIsGateOpen(false)}
      />

      {/* Hidden Organizer Google Drive & Sheets Panel (Ctrl+Shift+G / 5-tap corner / ?admin=sheet) */}
      <AdminSheetsModal
        isOpen={isAdminPanelOpen}
        user={user}
        hasAccessToken={Boolean(accessToken)}
        isAuthenticating={isAuthenticating}
        isPreparingSync={isPreparingSync}
        isAutoSyncing={isAutoSyncing}
        autoSyncEnabled={autoSyncEnabled}
        queuedCount={queuedCount}
        selectedSpreadsheet={selectedSpreadsheet}
        selectedSheetTitle={selectedSheetTitle}
        hasUnsyncedChanges={hasUnsyncedChanges}
        lastSync={lastSync}
        errorMessage={errorMessage}
        onClose={() => setIsAdminPanelOpen(false)}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        onOpenSheetManager={() => setIsSheetManagerOpen(true)}
        onRequestSync={handleRequestSync}
        onConfirmEnableAutoSync={handleConfirmEnableAutoSync}
        onDisableAutoSync={handleDisableAutoSync}
        onDismissError={() => setErrorMessage(null)}
      />

      <SheetManagerModal
        isOpen={isSheetManagerOpen}
        userEmail={user?.email ?? ''}
        driveFiles={driveFiles}
        isLoadingFiles={isLoadingFiles}
        selectedSpreadsheet={selectedSpreadsheet}
        selectedSheetTitle={selectedSheetTitle}
        onClose={() => setIsSheetManagerOpen(false)}
        onRefreshFiles={() => {
          if (accessToken) {
            void refreshDriveFiles(accessToken, false);
          }
        }}
        onSelectSpreadsheetById={handleSelectSpreadsheetById}
        onSelectTab={handleSelectTab}
        onCreateSpreadsheet={handleCreateSpreadsheet}
      />

      <ConfirmSyncModal
        plan={pendingPlan}
        isExecuting={isExecutingSync}
        onConfirm={handleConfirmSync}
        onCancel={() => {
          if (!isExecutingSync) {
            setPendingPlan(null);
          }
        }}
      />

      {successBanner && (
        <div
          role="status"
          className="fixed bottom-4 left-4 z-40 flex max-w-md items-start gap-2.5 rounded-2xl border border-[#f5d062]/70 bg-[#021a10]/95 px-4 py-3 text-xs text-[#f6f3e8] shadow-2xl backdrop-blur-sm"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#3fd2a0]" />
          <div className="min-w-0 flex-1">
            <p className="leading-relaxed">{successBanner.message}</p>
            <a
              href={successBanner.url}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex items-center gap-1 font-bold text-[#f5d062] underline-offset-2 hover:underline"
            >
              <span>Mở Google Sheet trên Drive</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
          <button
            type="button"
            onClick={() => setSuccessBanner(null)}
            className="rounded p-0.5 text-[#9ec4b0] hover:text-white cursor-pointer"
            aria-label="Đóng thông báo"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
