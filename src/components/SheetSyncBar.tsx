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
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { SpreadsheetMetadata, SyncRecord } from '../types/sheets';
import { GoogleSignInButton } from './GoogleSignInButton';

interface SheetSyncBarProps {
  user: User | null;
  hasAccessToken: boolean;
  isAuthenticating: boolean;
  isPreparingSync: boolean;
  selectedSpreadsheet: SpreadsheetMetadata | null;
  selectedSheetTitle: string;
  hasUnsyncedChanges: boolean;
  lastSync: SyncRecord | null;
  errorMessage: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenSheetManager: () => void;
  onRequestSync: () => void;
  onDismissError: () => void;
}

export function SheetSyncBar({
  user,
  hasAccessToken,
  isAuthenticating,
  isPreparingSync,
  selectedSpreadsheet,
  selectedSheetTitle,
  hasUnsyncedChanges,
  lastSync,
  errorMessage,
  onSignIn,
  onSignOut,
  onOpenSheetManager,
  onRequestSync,
  onDismissError,
}: SheetSyncBarProps) {
  return (
    <header className="relative z-30 shrink-0 border-b border-[#c9a227]/45 bg-[#021a10] text-[#f6f3e8]">
      <div className="mx-auto flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4">
        {/* Left: Google Drive Sheet connection info */}
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#c9a227]/50 bg-[#0a4a32] text-[#f5d062]">
            <FileSpreadsheet className="h-4 w-4" />
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold tracking-wide text-[#f5d062] sm:text-sm">
                Google Sheets (Drive)
              </span>
              {selectedSpreadsheet && hasAccessToken && (
                <a
                  href={selectedSpreadsheet.spreadsheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex max-w-[210px] items-center gap-1 truncate rounded-md border border-[#1f7a57] bg-[#063322] px-2 py-0.5 text-xs text-[#d8efe2] transition hover:border-[#c9a227] hover:text-[#f5d062] sm:max-w-[300px]"
                  title={`${selectedSpreadsheet.title} (${selectedSheetTitle})`}
                >
                  <span className="truncate">{selectedSpreadsheet.title}</span>
                  <span className="shrink-0 text-[#9ec4b0]">
                    / {selectedSheetTitle}
                  </span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
              )}
            </div>

            {lastSync ? (
              <p className="flex items-center gap-1 text-[11px] text-[#9ec4b0]">
                <CheckCircle2 className="h-3 w-3 shrink-0 text-[#3fd2a0]" />
                <span className="truncate">
                  Đã {lastSync.action === 'update' ? 'cập nhật' : 'thêm'} dòng{' '}
                  {lastSync.rowNumber} lúc {lastSync.timestamp}
                  {hasUnsyncedChanges ? ' · Có thay đổi mới chưa đổ về Sheet' : ''}
                </span>
              </p>
            ) : (
              <p className="truncate text-[11px] text-[#9ec4b0]">
                {!user
                  ? 'Đăng nhập Google để kết nối và đổ dữ liệu trực tiếp về Sheet trên Drive'
                  : !hasAccessToken
                    ? 'Nhấn kết nối lại để cấp quyền ghi vào Google Sheets'
                    : selectedSpreadsheet
                      ? hasUnsyncedChanges
                        ? 'Đã ghi nhận dữ liệu mới từ giao diện HTML · Sẵn sàng đổ về Sheet'
                        : 'Sẵn sàng đổ dữ liệu từ giao diện HTML về bảng tính'
                      : 'Chưa chọn bảng tính đích — bấm Chọn / Tạo Sheet'}
              </p>
            )}
          </div>
        </div>

        {/* Right: Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {!user ? (
            <GoogleSignInButton
              onClick={onSignIn}
              disabled={isAuthenticating}
              label={
                isAuthenticating ? 'Đang đăng nhập…' : 'Đăng nhập với Google'
              }
            />
          ) : !hasAccessToken ? (
            <>
              <button
                type="button"
                onClick={onSignIn}
                disabled={isAuthenticating}
                className="inline-flex items-center gap-1.5 rounded-lg bg-linear-to-b from-[#f8dd7a] to-[#c9a227] px-3 py-1.5 text-xs font-bold text-[#06301f] transition hover:brightness-105 disabled:opacity-60 cursor-pointer"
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
                className="inline-flex items-center gap-1 rounded-lg border border-[#1f7a57] bg-[#063322] px-2.5 py-1.5 text-xs text-[#b9d7c6] transition hover:bg-[#0a4a32] hover:text-white cursor-pointer"
                title={`Đăng xuất (${user.email ?? ''})`}
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onOpenSheetManager}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#c9a227]/50 bg-[#0a4a32] px-3 py-1.5 text-xs font-semibold text-[#f6f3e8] transition hover:bg-[#0e5c3f] cursor-pointer"
              >
                <Settings2 className="h-3.5 w-3.5 text-[#f5d062]" />
                <span>
                  {selectedSpreadsheet ? 'Đổi / Tạo Sheet' : 'Chọn / Tạo Sheet'}
                </span>
              </button>

              <button
                type="button"
                onClick={onRequestSync}
                disabled={isPreparingSync}
                className="relative inline-flex items-center gap-1.5 rounded-lg bg-linear-to-b from-[#f8dd7a] to-[#c9a227] px-3.5 py-1.5 text-xs font-extrabold text-[#06301f] shadow-sm transition hover:brightness-105 disabled:opacity-60 cursor-pointer"
              >
                {isPreparingSync ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <UploadCloud className="h-3.5 w-3.5" />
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

              <div className="flex items-center gap-1.5 border-l border-[#1f7a57]/80 pl-2">
                <span
                  className="hidden max-w-[140px] truncate text-xs text-[#b9d7c6] md:inline"
                  title={user.email ?? ''}
                >
                  {user.email}
                </span>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#1f7a57] bg-[#063322] px-2 py-1.5 text-xs text-[#b9d7c6] transition hover:bg-[#0a4a32] hover:text-white cursor-pointer"
                  title="Đăng xuất Google"
                  aria-label="Đăng xuất Google"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {errorMessage && (
        <div className="border-t border-red-400/40 bg-red-950/85 px-4 py-2 text-xs text-red-100">
          <div className="mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-red-300" />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={onDismissError}
              className="shrink-0 rounded px-2 py-0.5 text-red-200 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              Đóng
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
