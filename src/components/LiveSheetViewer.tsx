import { useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  ExternalLink,
  RefreshCw,
  Plus,
  Link2,
  Loader2,
  CheckCircle2,
  Search,
  Settings2,
  Clock,
  FlaskConical,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  FormPayload,
  SpreadsheetMetadata,
  SyncRecord,
} from '../types/sheets';
import { extractSpreadsheetId } from '../services/sheetsService';
import { GoogleSignInButton } from './GoogleSignInButton';

interface LiveSheetViewerProps {
  user: User | null;
  hasAccessToken: boolean;
  isAuthenticating: boolean;
  isConnectingSheet: boolean;
  isSyncing: boolean;
  isLoadingPreview: boolean;
  isRunningBatchTest: boolean;
  batchTestStatus: string | null;
  fixedSpreadsheetUrl: string;
  selectedSpreadsheet: SpreadsheetMetadata | null;
  selectedSheetTitle: string;
  sheetHeaders: string[];
  sheetRows: string[][];
  queuedRecords: FormPayload[];
  savedLocalRecords: FormPayload[];
  lastSync: SyncRecord | null;
  onSignIn: () => void;
  onRetryConnectFixedSheet: () => void;
  onCreateDefaultSheet: () => Promise<void>;
  onConnectById: (spreadsheetId: string) => Promise<void>;
  onSelectTab: (tabTitle: string) => void;
  onRefreshPreview: () => void;
  onOpenSheetManager: () => void;
  onRunRandomTests: () => void;
}

const KEY_COLUMN_NAMES = [
  'Thời gian lưu',
  'Họ và tên',
  'Ngày sinh',
  'Giới tính',
  'Số điện thoại',
  'Số liệu mẫu [demo]',
  'TÓM TẮT | Thu nhập chịu thuế cả năm [t_i]',
  'TÓM TẮT | Thuế phải nộp [t_tax]',
  'TÓM TẮT | Hoàn (+) hoặc nộp thêm (-) [t_d2]',
  'Tài chính | Thu nhập thực nhận (NET)/tháng [f_net]',
  'Mã phiên [sid]',
];

export function LiveSheetViewer({
  user,
  hasAccessToken,
  isAuthenticating,
  isConnectingSheet,
  isSyncing,
  isLoadingPreview,
  isRunningBatchTest,
  batchTestStatus,
  fixedSpreadsheetUrl,
  selectedSpreadsheet,
  selectedSheetTitle,
  sheetHeaders,
  sheetRows,
  queuedRecords,
  savedLocalRecords,
  lastSync,
  onSignIn,
  onRetryConnectFixedSheet,
  onCreateDefaultSheet,
  onConnectById,
  onSelectTab,
  onRefreshPreview,
  onOpenSheetManager,
  onRunRandomTests,
}: LiveSheetViewerProps) {
  const [viewMode, setViewMode] = useState<'summary' | 'all'>('summary');
  const [searchQuery, setSearchQuery] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);

  const visibleColumnIndices = useMemo(() => {
    if (sheetHeaders.length === 0) return [];
    if (viewMode === 'all') {
      return sheetHeaders.map((_, idx) => idx);
    }
    const indices: number[] = [];
    for (const keyName of KEY_COLUMN_NAMES) {
      const idx = sheetHeaders.indexOf(keyName);
      if (idx >= 0) indices.push(idx);
    }
    if (indices.length === 0) {
      return sheetHeaders.slice(0, 12).map((_, idx) => idx);
    }
    return indices;
  }, [sheetHeaders, viewMode]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const indexed = sheetRows.map((cells, idx) => ({
      rowNumber: idx + 2,
      cells,
    }));
    if (!q) return indexed;
    return indexed.filter(({ cells }) =>
      cells.some((c) => c.toLowerCase().includes(q))
    );
  }, [sheetRows, searchQuery]);

  const handleQuickCreate = async () => {
    setIsCreating(true);
    setUrlError(null);
    try {
      await onCreateDefaultSheet();
    } catch (err) {
      setUrlError(
        err instanceof Error ? err.message : 'Không thể tạo Google Sheet.'
      );
    } finally {
      setIsCreating(false);
    }
  };

  const handleQuickConnect = async () => {
    setUrlError(null);
    const id = extractSpreadsheetId(urlInput);
    if (!id) {
      setUrlError('Link hoặc ID Google Sheet không hợp lệ.');
      return;
    }
    setIsCreating(true);
    try {
      await onConnectById(id);
      setUrlInput('');
    } catch (err) {
      setUrlError(
        err instanceof Error ? err.message : 'Không thể kết nối Google Sheet này.'
      );
    } finally {
      setIsCreating(false);
    }
  };

  // State 1: Not connected to Google Drive yet
  if (!user || !hasAccessToken) {
    const previewRecords =
      queuedRecords.length > 0 ? queuedRecords : savedLocalRecords;
    return (
      <div className="flex h-full w-full flex-col items-center overflow-y-auto bg-[#03251a] p-6 text-[#f6f3e8]">
        <div className="w-full max-w-2xl space-y-4">
          <div className="rounded-2xl border border-[#c9a227]/60 bg-[#063322] p-6 text-center shadow-2xl">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#c9a227]/60 bg-[#0a4a32] text-[#f5d062]">
              <FileSpreadsheet className="h-6 w-6" />
            </div>
            <h2 className="mt-3 text-lg font-extrabold text-[#f5d062]">
              Kết nối Google Drive để đồng bộ &amp; xem Google Sheet
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[#b9d7c6]">
              Đăng nhập Google một lần trong tab Admin — sau đó kể cả khi bạn
              khóa lại tab Admin, mọi dữ liệu người dùng nhập sẽ tự động đổ âm
              thầm về Google Sheet trên Drive.
            </p>

            <div className="mt-5 flex flex-col items-center gap-3">
              <GoogleSignInButton
                onClick={onSignIn}
                disabled={isAuthenticating}
                label={
                  isAuthenticating
                    ? 'Đang kết nối…'
                    : user
                      ? 'Kết nối lại Google Drive'
                      : 'Đăng nhập Google Drive'
                }
              />
              <a
                href={fixedSpreadsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#f5d062] hover:underline"
              >
                <span>Mở Google Sheet đích trên Drive</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>

          {previewRecords.length > 0 && (
            <div className="rounded-2xl border border-[#1f7a57] bg-[#042419] p-4 shadow-xl">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs font-extrabold text-[#f5d062]">
                  <Clock className="h-4 w-4" />
                  <span>
                    {queuedRecords.length > 0
                      ? `Dữ liệu người dùng đã lưu (${queuedRecords.length} bản ghi chờ đổ lên Sheet)`
                      : `Lịch sử người dùng đã lưu trên máy (${previewRecords.length} bản ghi)`}
                  </span>
                </p>
              </div>
              <div className="overflow-x-auto rounded-xl border border-[#1f7a57]/70">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#c9a227]/40 bg-[#06432c] text-[#f5d062]">
                      <th className="px-3 py-2 font-bold">#</th>
                      <th className="px-3 py-2 font-bold">Họ và tên</th>
                      <th className="px-3 py-2 font-bold">Ngày sinh</th>
                      <th className="px-3 py-2 font-bold">Giới tính</th>
                      <th className="px-3 py-2 font-bold">Số điện thoại</th>
                      <th className="px-3 py-2 font-bold">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1f7a57]/40">
                    {previewRecords.slice(0, 20).map((r, idx) => {
                      const isPending = queuedRecords.some(
                        (q) => q.sid === r.sid
                      );
                      return (
                        <tr key={r.sid} className="hover:bg-[#0a4a32]/50">
                          <td className="px-3 py-2 font-mono text-[11px] text-[#9ec4b0]">
                            {idx + 1}
                          </td>
                          <td className="px-3 py-2 font-semibold text-white">
                            {r.profile?.name || '—'}
                          </td>
                          <td className="px-3 py-2 text-[#d8efe2]">
                            {r.profile?.dob || '—'}
                          </td>
                          <td className="px-3 py-2 text-[#d8efe2]">
                            {r.profile?.gender || '—'}
                          </td>
                          <td className="px-3 py-2 font-mono text-[#d8efe2]">
                            {r.profile?.phone || '—'}
                          </td>
                          <td className="px-3 py-2">
                            <span
                              className={`inline-block rounded-md px-2 py-0.5 text-[10px] font-bold ${
                                isPending
                                  ? 'bg-[#c9a227]/20 text-[#f5d062]'
                                  : 'bg-[#0e5c3f] text-[#3fd2a0]'
                              }`}
                            >
                              {isPending ? 'Chờ đổ lên Sheet' : 'Đã lưu'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // State 2: Connecting to the fixed Google Sheet
  if (isConnectingSheet && !selectedSpreadsheet) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#03251a] p-6 text-[#f6f3e8]">
        <div className="flex items-center gap-3 rounded-2xl border border-[#c9a227]/50 bg-[#063322] px-6 py-4 text-sm font-semibold text-[#f5d062] shadow-xl">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>Đang kết nối tới Google Sheet trên Drive…</span>
        </div>
      </div>
    );
  }

  // State 3: Signed in, failed to open fixed spreadsheet
  if (!selectedSpreadsheet) {
    return (
      <div className="flex h-full w-full items-center justify-center overflow-y-auto bg-[#03251a] p-6 text-[#f6f3e8]">
        <div className="w-full max-w-lg rounded-2xl border border-[#c9a227]/60 bg-[#063322] p-6 shadow-2xl">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#c9a227]/60 bg-[#0a4a32] text-[#f5d062]">
              <FileSpreadsheet className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-[#f5d062]">
                Chưa mở được Google Sheet đích
              </h2>
              <p className="text-xs text-[#b9d7c6]">
                Tài khoản: {user.email}
              </p>
            </div>
          </div>

          {urlError && (
            <p className="mt-3 rounded-lg border border-red-400/50 bg-red-950/60 px-3 py-2 text-xs text-red-100">
              {urlError}
            </p>
          )}

          <div className="mt-5 space-y-4">
            <button
              type="button"
              onClick={onRetryConnectFixedSheet}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-linear-to-b from-[#fff3b0] via-[#e2b93b] to-[#a87c14] px-4 py-3 text-sm font-extrabold text-[#063104] shadow-md transition hover:brightness-105 cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
              <span>Thử kết nối lại Google Sheet đích</span>
            </button>

            <button
              type="button"
              disabled={isCreating}
              onClick={handleQuickCreate}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#c9a227]/60 bg-[#0a4a32] px-4 py-2.5 text-xs font-bold text-[#f5d062] transition hover:bg-[#0e5c3f] disabled:opacity-60 cursor-pointer"
            >
              {isCreating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              <span>Hoặc tạo Google Sheet mới trên Drive</span>
            </button>

            <div className="border-t border-[#1f7a57] pt-4">
              <p className="mb-2 text-xs text-[#b9d7c6]">
                Hoặc dán link Google Sheet khác:
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                  className="flex-1 rounded-xl border border-[#c9a227]/50 bg-[#03251a] px-3 py-2 text-xs text-white placeholder-[#7fa893] focus:outline-none focus:ring-2 focus:ring-[#f5d062]"
                />
                <button
                  type="button"
                  disabled={isCreating || !urlInput.trim()}
                  onClick={handleQuickConnect}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#c9a227] bg-[#0a4a32] px-4 py-2 text-xs font-bold text-[#f5d062] hover:bg-[#0e5c3f] disabled:opacity-50 cursor-pointer"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  <span>Gắn Sheet</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // State 3: Connected -> Live Google Sheet table view
  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[#03251a] text-[#f6f3e8]">
      {/* Sheet toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#1f7a57] bg-[#052d1f] px-4 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <FileSpreadsheet className="h-5 w-5 shrink-0 text-[#3fd2a0]" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-sm font-extrabold text-[#f5d062]">
                {selectedSpreadsheet.title}
              </h2>
              {selectedSpreadsheet.sheets.length > 1 ? (
                <select
                  value={selectedSheetTitle}
                  onChange={(e) => onSelectTab(e.target.value)}
                  className="rounded-md border border-[#c9a227]/60 bg-[#03251a] px-2 py-0.5 text-xs font-semibold text-[#f5d062]"
                >
                  {selectedSpreadsheet.sheets.map((t) => (
                    <option key={t.sheetId} value={t.title}>
                      {t.title}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="rounded-md border border-[#1f7a57] bg-[#03251a] px-2 py-0.5 text-xs text-[#b9d7c6]">
                  Tab: {selectedSheetTitle}
                </span>
              )}
              <span className="text-xs text-[#9ec4b0]">
                {sheetRows.length} dòng · {sheetHeaders.length} cột
              </span>
            </div>

            {batchTestStatus ? (
              <p className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-[#f5d062]">
                {isRunningBatchTest ? (
                  <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3 w-3 shrink-0 text-[#3fd2a0]" />
                )}
                <span>{batchTestStatus}</span>
              </p>
            ) : lastSync ? (
              <p className="mt-0.5 flex items-center gap-1 text-[11px] text-[#3fd2a0]">
                <CheckCircle2 className="h-3 w-3 shrink-0" />
                <span>
                  Tự động {lastSync.action === 'update' ? 'cập nhật' : 'thêm'}{' '}
                  dòng {lastSync.rowNumber} ({lastSync.profileName}) lúc{' '}
                  {lastSync.timestamp}
                </span>
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#9ec4b0]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tên, SĐT…"
              className="w-36 rounded-lg border border-[#1f7a57] bg-[#03251a] py-1.5 pr-2.5 pl-8 text-xs text-white placeholder-[#7fa893] focus:border-[#c9a227] focus:outline-none sm:w-44"
            />
          </div>

          <div className="inline-flex overflow-hidden rounded-lg border border-[#1f7a57] bg-[#03251a] text-xs">
            <button
              type="button"
              onClick={() => setViewMode('summary')}
              className={`px-2.5 py-1.5 font-semibold transition cursor-pointer ${
                viewMode === 'summary'
                  ? 'bg-[#0e5c3f] text-[#f5d062]'
                  : 'text-[#b9d7c6] hover:text-white'
              }`}
            >
              Cột chính
            </button>
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className={`px-2.5 py-1.5 font-semibold transition cursor-pointer ${
                viewMode === 'all'
                  ? 'bg-[#0e5c3f] text-[#f5d062]'
                  : 'text-[#b9d7c6] hover:text-white'
              }`}
            >
              Tất cả ({sheetHeaders.length})
            </button>
          </div>

          <button
            type="button"
            onClick={onRunRandomTests}
            disabled={isRunningBatchTest || isSyncing}
            className="inline-flex items-center gap-1 rounded-lg border border-[#c9a227]/70 bg-[#0a4a32] px-2.5 py-1.5 text-xs font-bold text-[#f5d062] transition hover:bg-[#0e5c3f] disabled:opacity-50 cursor-pointer"
            title="Đổ thử 6 hồ sơ ngẫu nhiên trực tiếp vào Google Sheet để kiểm tra lưu"
          >
            {isRunningBatchTest ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <FlaskConical className="h-3.5 w-3.5" />
            )}
            <span>Test 6 mẫu ngẫu nhiên</span>
          </button>

          <button
            type="button"
            onClick={onRefreshPreview}
            disabled={isLoadingPreview || isSyncing || isRunningBatchTest}
            className="inline-flex items-center gap-1 rounded-lg border border-[#1f7a57] bg-[#0a4a32] px-2.5 py-1.5 text-xs font-semibold text-[#f6f3e8] hover:bg-[#0e5c3f] disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${
                isLoadingPreview || isSyncing ? 'animate-spin' : ''
              }`}
            />
            <span>Làm mới</span>
          </button>

          <button
            type="button"
            onClick={onOpenSheetManager}
            className="inline-flex items-center gap-1 rounded-lg border border-[#1f7a57] bg-[#0a4a32] px-2.5 py-1.5 text-xs font-semibold text-[#f6f3e8] hover:bg-[#0e5c3f] cursor-pointer"
          >
            <Settings2 className="h-3.5 w-3.5 text-[#f5d062]" />
            <span>Đổi Sheet</span>
          </button>

          <a
            href={selectedSpreadsheet.spreadsheetUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-linear-to-b from-[#f8dd7a] to-[#c9a227] px-3 py-1.5 text-xs font-extrabold text-[#06301f] transition hover:brightness-105"
          >
            <span>Mở trên Drive</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {/* Live table body */}
      <div className="flex-1 overflow-auto p-3 sm:p-4">
        {isLoadingPreview && sheetHeaders.length === 0 ? (
          <div className="flex h-48 items-center justify-center gap-2 text-sm text-[#b9d7c6]">
            <Loader2 className="h-5 w-5 animate-spin text-[#f5d062]" />
            <span>Đang tải dữ liệu trực tiếp từ Google Sheet…</span>
          </div>
        ) : sheetHeaders.length === 0 || sheetRows.length === 0 ? (
          <div className="mx-auto mt-10 max-w-md rounded-2xl border border-dashed border-[#c9a227]/50 bg-[#063322]/70 p-6 text-center">
            <FileSpreadsheet className="mx-auto h-9 w-9 text-[#f5d062]/80" />
            <p className="mt-2 text-sm font-bold text-white">
              Bảng tính chưa có dòng dữ liệu nào
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[#b9d7c6]">
              Hãy chuyển sang tab <strong className="text-[#f5d062]">Chương trình</strong>, bấm{' '}
              <strong>Vào chương trình</strong> và nhập Họ tên, Ngày sinh, Giới
              tính, Số điện thoại — dữ liệu sẽ tự động đổ về đây ngay lập tức.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[#1f7a57] bg-[#042419] shadow-lg">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#c9a227]/50 bg-[#06432c] text-[#f5d062]">
                  <th className="sticky left-0 z-10 w-10 border-r border-[#1f7a57] bg-[#06432c] px-2.5 py-2.5 text-center font-bold">
                    #
                  </th>
                  {visibleColumnIndices.map((colIdx) => (
                    <th
                      key={colIdx}
                      className="max-w-[240px] border-r border-[#1f7a57]/60 px-3 py-2.5 font-bold whitespace-nowrap"
                    >
                      {sheetHeaders[colIdx]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1f7a57]/50">
                {filteredRows.map(({ rowNumber, cells }) => (
                  <tr
                    key={rowNumber}
                    className="transition hover:bg-[#0a4a32]/60"
                  >
                    <td className="sticky left-0 border-r border-[#1f7a57] bg-[#042419] px-2.5 py-2 text-center font-mono text-[11px] text-[#9ec4b0]">
                      {rowNumber}
                    </td>
                    {visibleColumnIndices.map((colIdx) => (
                      <td
                        key={colIdx}
                        className="max-w-[260px] truncate border-r border-[#1f7a57]/40 px-3 py-2 text-[#f6f3e8]"
                        title={cells[colIdx] || ''}
                      >
                        {cells[colIdx] || '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
