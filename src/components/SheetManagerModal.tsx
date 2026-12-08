import { useState } from 'react';
import {
  FileSpreadsheet,
  Plus,
  Link2,
  RefreshCw,
  ExternalLink,
  X,
  Check,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import type {
  DriveSpreadsheetFile,
  SpreadsheetMetadata,
} from '../types/sheets';
import { extractSpreadsheetId } from '../services/sheetsService';

interface SheetManagerModalProps {
  isOpen: boolean;
  userEmail: string;
  driveFiles: DriveSpreadsheetFile[];
  isLoadingFiles: boolean;
  selectedSpreadsheet: SpreadsheetMetadata | null;
  selectedSheetTitle: string;
  onClose: () => void;
  onRefreshFiles: () => void;
  onSelectSpreadsheetById: (
    spreadsheetId: string,
    preferredTab?: string
  ) => Promise<void>;
  onSelectTab: (tabTitle: string) => void;
  onCreateSpreadsheet: (title: string, tabTitle: string) => Promise<void>;
}

export function SheetManagerModal({
  isOpen,
  userEmail,
  driveFiles,
  isLoadingFiles,
  selectedSpreadsheet,
  selectedSheetTitle,
  onClose,
  onRefreshFiles,
  onSelectSpreadsheetById,
  onSelectTab,
  onCreateSpreadsheet,
}: SheetManagerModalProps) {
  const [urlInput, setUrlInput] = useState('');
  const [newTitle, setNewTitle] = useState(
    'Kiến Tạo Thịnh Vượng 2027 - Dữ liệu học viên'
  );
  const [newTabTitle, setNewTabTitle] = useState('DuLieu_KTTV2027');
  const [confirmCreateMode, setConfirmCreateMode] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleConnectByUrl = async () => {
    setLocalError(null);
    const id = extractSpreadsheetId(urlInput);
    if (!id) {
      setLocalError(
        'Link hoặc ID Google Sheet không hợp lệ. Vui lòng dán nguyên đường dẫn Google Sheets.'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      await onSelectSpreadsheetById(id);
      setUrlInput('');
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Không thể kết nối Google Sheet này.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSelectExisting = async (fileId: string) => {
    setLocalError(null);
    setIsSubmitting(true);
    try {
      await onSelectSpreadsheetById(fileId);
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Không thể mở thông tin bảng tính.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmCreate = async () => {
    setLocalError(null);
    setIsSubmitting(true);
    try {
      await onCreateSpreadsheet(newTitle, newTabTitle);
      setConfirmCreateMode(false);
      onClose();
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Không thể tạo bảng tính mới.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sheet-manager-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#c9a227]/60 bg-[#05291c] text-[#f6f3e8] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#1f7a57] bg-[#031d13] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="h-5 w-5 text-[#f5d062]" />
            <div>
              <h2
                id="sheet-manager-title"
                className="text-base font-bold text-[#f5d062]"
              >
                Chọn hoặc tạo Google Sheet trên Drive
              </h2>
              <p className="text-xs text-[#b9d7c6]">
                Tài khoản Google Drive: {userEmail}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#b9d7c6] transition hover:bg-white/10 hover:text-white cursor-pointer"
            aria-label="Đóng"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 overflow-y-auto p-5">
          {localError && (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-400/50 bg-red-950/60 px-3.5 py-3 text-sm text-red-100">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
              <span>{localError}</span>
            </div>
          )}

          {selectedSpreadsheet && (
            <div className="rounded-xl border border-[#c9a227]/50 bg-[#0a4a32]/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#f5d062]">
                    Bảng tính đang kết nối
                  </p>
                  <p className="mt-0.5 font-bold text-white">
                    {selectedSpreadsheet.title}
                  </p>
                </div>
                <a
                  href={selectedSpreadsheet.spreadsheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#c9a227]/60 bg-[#03251a] px-3 py-1.5 text-xs font-semibold text-[#f5d062] transition hover:bg-[#063a28]"
                >
                  <span>Mở trên Drive</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>

              {selectedSpreadsheet.sheets.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#1f7a57]/70 pt-3">
                  <label
                    htmlFor="sheet-tab-select"
                    className="text-xs text-[#b9d7c6]"
                  >
                    Trang tính (Tab) nhận dữ liệu:
                  </label>
                  <select
                    id="sheet-tab-select"
                    value={selectedSheetTitle}
                    onChange={(e) => onSelectTab(e.target.value)}
                    className="rounded-lg border border-[#c9a227]/60 bg-[#03251a] px-2.5 py-1 text-xs font-semibold text-[#f5d062] focus:outline-none focus:ring-2 focus:ring-[#f5d062]"
                  >
                    {selectedSpreadsheet.sheets.map((tab) => (
                      <option key={tab.sheetId} value={tab.title}>
                        {tab.title}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Create new Sheet in Drive */}
          <div className="rounded-xl border border-[#1f7a57] bg-[#083b28] p-4">
            <h3 className="flex items-center gap-2 text-sm font-bold text-[#f5d062]">
              <Plus className="h-4 w-4" />
              <span>Tạo Google Sheet mới trên Drive</span>
            </h3>

            {!confirmCreateMode ? (
              <div className="mt-3 space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="new-sheet-title"
                      className="mb-1 block text-xs text-[#b9d7c6]"
                    >
                      Tên file Google Sheet
                    </label>
                    <input
                      id="new-sheet-title"
                      type="text"
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      className="w-full rounded-lg border border-[#c9a227]/50 bg-[#03251a] px-3 py-2 text-sm text-white placeholder-[#7fa893] focus:outline-none focus:ring-2 focus:ring-[#f5d062]"
                      placeholder="Kiến Tạo Thịnh Vượng 2027"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="new-tab-title"
                      className="mb-1 block text-xs text-[#b9d7c6]"
                    >
                      Tên trang tính (Tab)
                    </label>
                    <input
                      id="new-tab-title"
                      type="text"
                      value={newTabTitle}
                      onChange={(e) => setNewTabTitle(e.target.value)}
                      className="w-full rounded-lg border border-[#c9a227]/50 bg-[#03251a] px-3 py-2 text-sm text-white placeholder-[#7fa893] focus:outline-none focus:ring-2 focus:ring-[#f5d062]"
                      placeholder="DuLieu_KTTV2027"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isSubmitting || !newTitle.trim()}
                  onClick={() => {
                    setLocalError(null);
                    setConfirmCreateMode(true);
                  }}
                  className="inline-flex items-center gap-2 rounded-lg bg-linear-to-b from-[#f8dd7a] to-[#c9a227] px-4 py-2 text-sm font-bold text-[#06301f] transition hover:brightness-105 disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>Tạo bảng tính mới</span>
                </button>
              </div>
            ) : (
              <div className="mt-3 rounded-xl border border-[#f5d062] bg-[#042217] p-3.5">
                <p className="text-sm font-semibold text-[#f5d062]">
                  Xác nhận tạo file mới trên Google Drive?
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#d8efe2]">
                  Ứng dụng sẽ tạo 1 file Google Sheets mới trong Google Drive của{' '}
                  <strong className="text-white">{userEmail}</strong> với tên{' '}
                  <strong className="text-white">“{newTitle.trim()}”</strong> và
                  trang tính{' '}
                  <strong className="text-white">
                    “{newTabTitle.trim() || 'DuLieu_KTTV2027'}”
                  </strong>
                  .
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleConfirmCreate}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-linear-to-b from-[#f8dd7a] to-[#c9a227] px-3.5 py-2 text-xs font-bold text-[#06301f] transition hover:brightness-105 disabled:opacity-50 cursor-pointer"
                  >
                    {isSubmitting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    <span>Xác nhận tạo trên Drive</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => setConfirmCreateMode(false)}
                    className="rounded-lg border border-[#1f7a57] bg-[#0a4a32] px-3.5 py-2 text-xs font-semibold text-[#f6f3e8] transition hover:bg-[#0e5c3f] cursor-pointer"
                  >
                    Quay lại
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Connect existing Sheet via URL / ID */}
          <div className="rounded-xl border border-[#1f7a57] bg-[#083b28] p-4">
            <h3 className="flex items-center gap-2 text-sm font-bold text-[#f5d062]">
              <Link2 className="h-4 w-4" />
              <span>Kết nối Google Sheet có sẵn (Link hoặc ID)</span>
            </h3>
            <p className="mt-1 text-xs text-[#b9d7c6]">
              Dán đường dẫn Google Sheets bất kỳ mà tài khoản của bạn có quyền chỉnh
              sửa.
            </p>
            <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/..."
                className="flex-1 rounded-lg border border-[#c9a227]/50 bg-[#03251a] px-3 py-2 text-sm text-white placeholder-[#7fa893] focus:outline-none focus:ring-2 focus:ring-[#f5d062]"
              />
              <button
                type="button"
                disabled={isSubmitting || !urlInput.trim()}
                onClick={handleConnectByUrl}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#c9a227] bg-[#0a4a32] px-4 py-2 text-sm font-semibold text-[#f5d062] transition hover:bg-[#0e5c3f] disabled:opacity-50 cursor-pointer"
              >
                {isSubmitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Link2 className="h-4 w-4" />
                )}
                <span>Kết nối</span>
              </button>
            </div>
          </div>

          {/* List Drive files created/used with this app */}
          <div className="rounded-xl border border-[#1f7a57] bg-[#083b28] p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#f5d062]">
                Bảng tính đã tạo cùng ứng dụng trên Drive
              </h3>
              <button
                type="button"
                onClick={onRefreshFiles}
                disabled={isLoadingFiles}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#1f7a57] bg-[#03251a] px-2.5 py-1 text-xs font-medium text-[#b9d7c6] transition hover:text-white cursor-pointer"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isLoadingFiles ? 'animate-spin' : ''}`}
                />
                <span>Làm mới</span>
              </button>
            </div>

            {isLoadingFiles ? (
              <div className="flex items-center gap-2 py-4 text-xs text-[#b9d7c6]">
                <Loader2 className="h-4 w-4 animate-spin text-[#f5d062]" />
                <span>Đang tải danh sách từ Google Drive…</span>
              </div>
            ) : driveFiles.length === 0 ? (
              <p className="py-3 text-xs text-[#b9d7c6]">
                Chưa có bảng tính nào được tạo qua ứng dụng này. Bạn có thể tạo mới ở
                trên hoặc dán link Google Sheet có sẵn.
              </p>
            ) : (
              <ul className="mt-2.5 divide-y divide-[#1f7a57]/60 overflow-hidden rounded-lg border border-[#1f7a57]/70 bg-[#03251a]">
                {driveFiles.map((file) => {
                  const isSelected =
                    selectedSpreadsheet?.spreadsheetId === file.id;
                  return (
                    <li
                      key={file.id}
                      className="flex items-center justify-between gap-3 px-3 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-white">
                          {file.name}
                        </p>
                        {file.modifiedTime && (
                          <p className="text-[11px] text-[#9ec4b0]">
                            Cập nhật:{' '}
                            {new Date(file.modifiedTime).toLocaleString('vi-VN')}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => handleSelectExisting(file.id)}
                        className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                          isSelected
                            ? 'bg-[#12805a] text-[#fff3b0]'
                            : 'border border-[#c9a227]/60 bg-[#0a4a32] text-[#f5d062] hover:bg-[#0e5c3f]'
                        }`}
                      >
                        {isSelected ? 'Đang chọn' : 'Chọn Sheet'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
