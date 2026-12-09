import {
  FileSpreadsheet,
  UploadCloud,
  ExternalLink,
  LogOut,
  Settings2,
  RefreshCw,
  Loader2,
  CheckCircle2,
  AlertCircle,
  X,
  ShieldCheck,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { SpreadsheetMetadata, SyncRecord } from '../types/sheets';
import { GoogleSignInButton } from './GoogleSignInButton';

interface AdminSheetsModalProps {
  isOpen: boolean;
  user: User | null;
  hasAccessToken: boolean;
  isAuthenticating: boolean;
  isPreparingSync: boolean;
  selectedSpreadsheet: SpreadsheetMetadata | null;
  selectedSheetTitle: string;
  hasUnsyncedChanges: boolean;
  lastSync: SyncRecord | null;
  errorMessage: string | null;
  onClose: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenSheetManager: () => void;
  onRequestSync: () => void;
  onDismissError: () => void;
}

export function AdminSheetsModal({
  isOpen,
  user,
  hasAccessToken,
  isAuthenticating,
  isPreparingSync,
  selectedSpreadsheet,
  selectedSheetTitle,
  hasUnsyncedChanges,
  lastSync,
  errorMessage,
  onClose,
  onSignIn,
  onSignOut,
  onOpenSheetManager,
  onRequestSync,
  onDismissError,
}: AdminSheetsModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-sheets-title"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#c9a227]/60 bg-[#05291c] text-[#f6f3e8] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#1f7a57] bg-[#031d13] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#c9a227]/50 bg-[#0a4a32] text-[#f5d062]">
              <FileSpreadsheet className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="admin-sheets-title"
                className="text-base font-bold text-[#f5d062]"
              >
                Quản trị Google Sheets (Drive)
              </h2>
              <p className="text-xs text-[#9ec4b0]">
                Bảng điều khiển ẩn dành cho quản trị viên (Ctrl + Shift + G)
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

        <div className="space-y-4 p-5">
          {errorMessage && (
            <div className="flex items-start justify-between gap-2.5 rounded-xl border border-red-400/50 bg-red-950/60 px-3.5 py-3 text-xs text-red-100">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
                <span>{errorMessage}</span>
              </div>
              <button
                type="button"
                onClick={onDismissError}
                className="shrink-0 text-red-200 hover:text-white cursor-pointer"
              >
                Đóng
              </button>
            </div>
          )}

          {!user ? (
            <div className="rounded-xl border border-[#1f7a57] bg-[#083b28] p-4 text-center">
              <ShieldCheck className="mx-auto h-8 w-8 text-[#f5d062]" />
              <p className="mt-2 text-sm font-semibold text-white">
                Kết nối tài khoản Google Drive
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#b9d7c6]">
                Đăng nhập tài khoản Google quản trị để chọn bảng tính và đổ dữ
                liệu học viên về Google Sheets.
              </p>
              <div className="mt-4 flex justify-center">
                <GoogleSignInButton
                  onClick={onSignIn}
                  disabled={isAuthenticating}
                  label={
                    isAuthenticating
                      ? 'Đang đăng nhập…'
                      : 'Đăng nhập với Google'
                  }
                />
              </div>
            </div>
          ) : !hasAccessToken ? (
            <div className="rounded-xl border border-[#c9a227]/50 bg-[#083b28] p-4">
              <p className="text-sm font-semibold text-white">
                Tài khoản: {user.email}
              </p>
              <p className="mt-1 text-xs text-[#b9d7c6]">
                Phiên cấp quyền tạm thời cần được làm mới để đọc và ghi vào
                Google Sheets.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={isAuthenticating}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-linear-to-b from-[#f8dd7a] to-[#c9a227] px-3.5 py-2 text-xs font-bold text-[#06301f] transition hover:brightness-105 disabled:opacity-60 cursor-pointer"
                >
                  {isAuthenticating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  <span>Kết nối lại Google Drive</span>
                </button>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#1f7a57] bg-[#03251a] px-3 py-2 text-xs text-[#b9d7c6] hover:text-white cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Đăng xuất</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-[#1f7a57] bg-[#083b28] p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs text-[#9ec4b0]">Tài khoản đã kết nối</p>
                    <p className="truncate text-sm font-bold text-white">
                      {user.email}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#1f7a57] bg-[#03251a] px-2.5 py-1.5 text-xs text-[#b9d7c6] transition hover:text-white cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Đăng xuất</span>
                  </button>
                </div>

                <div className="mt-3 border-t border-[#1f7a57]/70 pt-3">
                  <p className="text-xs text-[#9ec4b0]">Bảng tính đích</p>
                  {selectedSpreadsheet ? (
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-[#f5d062]">
                          {selectedSpreadsheet.title}
                        </p>
                        <p className="text-xs text-[#d8efe2]">
                          Trang tính (Tab): {selectedSheetTitle}
                        </p>
                      </div>
                      <a
                        href={selectedSpreadsheet.spreadsheetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#c9a227]/60 bg-[#03251a] px-2.5 py-1 text-xs font-semibold text-[#f5d062] hover:bg-[#063a28]"
                      >
                        <span>Mở Drive</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  ) : (
                    <p className="mt-1 text-xs text-amber-200">
                      Chưa chọn Google Sheet nào.
                    </p>
                  )}
                </div>
              </div>

              {lastSync && (
                <div className="flex items-start gap-2 rounded-xl border border-[#1f7a57] bg-[#03251a] px-3.5 py-2.5 text-xs text-[#b9d7c6]">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#3fd2a0]" />
                  <span>
                    Lần lưu gần nhất: đã{' '}
                    {lastSync.action === 'update' ? 'cập nhật' : 'thêm mới'}{' '}
                    dòng <strong>{lastSync.rowNumber}</strong> ({lastSync.profileName})
                    lúc {lastSync.timestamp}.
                  </span>
                </div>
              )}

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={onOpenSheetManager}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#c9a227]/60 bg-[#0a4a32] px-4 py-2.5 text-xs font-bold text-[#f6f3e8] transition hover:bg-[#0e5c3f] cursor-pointer"
                >
                  <Settings2 className="h-4 w-4 text-[#f5d062]" />
                  <span>
                    {selectedSpreadsheet ? 'Đổi / Tạo Sheet' : 'Chọn / Tạo Sheet'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onRequestSync}
                  disabled={isPreparingSync}
                  className="relative inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-linear-to-b from-[#f8dd7a] to-[#c9a227] px-4 py-2.5 text-xs font-extrabold text-[#06301f] transition hover:brightness-105 disabled:opacity-60 cursor-pointer"
                >
                  {isPreparingSync ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <UploadCloud className="h-4 w-4" />
                  )}
                  <span>
                    {isPreparingSync
                      ? 'Đang kiểm tra Sheet…'
                      : 'Đổ dữ liệu về Sheet'}
                  </span>
                  {hasUnsyncedChanges && !isPreparingSync && (
                    <span
                      className="h-2 w-2 rounded-full bg-[#b3150f]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
