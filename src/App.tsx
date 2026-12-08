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
  listAppSpreadsheets,
  prepareUpsertPlan,
} from './services/sheetsService';
import type {
  DriveSpreadsheetFile,
  FormPayload,
  SpreadsheetMetadata,
  SyncRecord,
  UpsertPlan,
} from './types/sheets';
import { SheetSyncBar } from './components/SheetSyncBar';
import { SheetManagerModal } from './components/SheetManagerModal';
import { ConfirmSyncModal } from './components/ConfirmSyncModal';

const ORIGINAL_HTML_URL = '/assets/aistudio/Index_f88e0bfb.html';
const TARGET_STORAGE_KEY = 'kttv27_sheet_target';

interface SavedTargetRef {
  spreadsheetId: string;
  sheetTitle?: string;
}

interface GasRunner {
  withSuccessHandler: (cb: (res: { ok: boolean; error?: string }) => void) => GasRunner;
  withFailureHandler: (cb: (err: Error) => void) => GasRunner;
  saveData: (payload: FormPayload) => void;
}

interface UntouchedHtmlWindow extends Window {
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

export default function App() {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const latestPayloadRef = useRef<FormPayload | null>(null);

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

  const [isSheetManagerOpen, setIsSheetManagerOpen] = useState(false);
  const [isPreparingSync, setIsPreparingSync] = useState(false);
  const [pendingPlan, setPendingPlan] = useState<UpsertPlan | null>(null);
  const [isExecutingSync, setIsExecutingSync] = useState(false);

  const [hasUnsyncedChanges, setHasUnsyncedChanges] = useState(false);
  const [lastSync, setLastSync] = useState<SyncRecord | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<{
    message: string;
    url: string;
  } | null>(null);

  const handleApiError = useCallback((err: unknown, fallback: string) => {
    if (err instanceof GoogleApiError) {
      if (err.status === 401) {
        clearAccessToken();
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

  // Subscribe to Firebase Auth & in-memory Workspace OAuth token
  useEffect(() => {
    const unsubAuth = initAuth((authUser) => {
      setUser(authUser);
      if (!authUser) {
        setSelectedSpreadsheet(null);
        setSelectedSheetTitle('');
        setDriveFiles([]);
      }
    });
    const unsubToken = subscribeAccessToken((token) => {
      setAccessToken(token);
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
      setSelectedSpreadsheet(metadata);
      setSelectedSheetTitle(chosenTab);
      saveTargetRef({ spreadsheetId: metadata.spreadsheetId, sheetTitle: chosenTab });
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
              await loadSpreadsheetById(token, saved.spreadsheetId, saved.sheetTitle);
              return;
            } catch {
              saveTargetRef(null);
            }
          }

          if (files.length > 0) {
            try {
              await loadSpreadsheetById(token, files[0].id);
            } catch {
              // Ignore auto-select failure; user can pick manually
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

  // Auto-dismiss success banner
  useEffect(() => {
    if (!successBanner) return;
    const timer = window.setTimeout(() => setSuccessBanner(null), 9000);
    return () => window.clearTimeout(timer);
  }, [successBanner]);

  // Attach runtime google.script.run bridge to the untouched HTML iframe
  const handleIframeLoad = useCallback(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;

    try {
      const win = iframe.contentWindow as UntouchedHtmlWindow | null;
      if (!win) return;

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
          latestPayloadRef.current = incomingPayload;
          setHasUnsyncedChanges(true);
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
    } catch (err) {
      console.warn('Could not attach iframe bridge:', err);
    }
  }, []);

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

  const handleSignIn = async () => {
    setErrorMessage(null);
    setIsAuthenticating(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      handleApiError(err, 'Đăng nhập Google không thành công. Vui lòng thử lại.');
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleSignOut = async () => {
    setErrorMessage(null);
    setPendingPlan(null);
    setIsSheetManagerOpen(false);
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
    setSelectedSheetTitle(tabTitle);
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
    const created = await createSpreadsheetInDrive(accessToken, title, tabTitle);
    const firstTab = created.sheets[0]?.title ?? tabTitle;
    setSelectedSpreadsheet(created);
    setSelectedSheetTitle(firstTab);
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
      setHasUnsyncedChanges(false);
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
    } catch (err) {
      handleApiError(err, 'Không thể ghi dữ liệu vào Google Sheet.');
      setPendingPlan(null);
    } finally {
      setIsExecutingSync(false);
    }
  };

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-[#03251a]">
      <SheetSyncBar
        user={user}
        hasAccessToken={Boolean(accessToken)}
        isAuthenticating={isAuthenticating}
        isPreparingSync={isPreparingSync}
        selectedSpreadsheet={selectedSpreadsheet}
        selectedSheetTitle={selectedSheetTitle}
        hasUnsyncedChanges={hasUnsyncedChanges}
        lastSync={lastSync}
        errorMessage={errorMessage}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        onOpenSheetManager={() => setIsSheetManagerOpen(true)}
        onRequestSync={handleRequestSync}
        onDismissError={() => setErrorMessage(null)}
      />

      <main className="relative flex-1 overflow-hidden">
        <iframe
          ref={iframeRef}
          src={ORIGINAL_HTML_URL}
          title="Kiến Tạo Thịnh Vượng 2027"
          onLoad={handleIframeLoad}
          className="h-full w-full border-0 bg-[#03251a]"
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
      </main>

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
    </div>
  );
}
