import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  ApiRequestError,
  getAdminAuthStatus,
  loginAdmin,
  setupAdminPassword,
  type AdminAuthBackend,
} from '../services/submissionApi';
import { APPS_SCRIPT_CODE } from '../utils/appsScriptTemplate';

interface AdminPasswordModalProps {
  isOpen: boolean;
  fixedSpreadsheetUrl: string;
  onSuccess: (adminToken: string, backend: AdminAuthBackend) => void;
  onClose: () => void;
}

export function AdminPasswordModal({
  isOpen,
  fixedSpreadsheetUrl,
  onSuccess,
  onClose,
}: AdminPasswordModalProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [authBackend, setAuthBackend] = useState<AdminAuthBackend>('express');
  const [isLoadingStatus, setIsLoadingStatus] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const checkStatus = useCallback(async (signal?: { cancelled: boolean }) => {
    setIsLoadingStatus(true);
    setError(null);
    try {
      const status = await getAdminAuthStatus();
      if (signal?.cancelled) return;
      setAuthBackend(status.backend);
      setNeedsSetup(status.needsSetup);
    } catch {
      if (signal?.cancelled) return;
      setAuthBackend('none');
      setNeedsSetup(false);
    } finally {
      if (!signal?.cancelled) {
        setIsLoadingStatus(false);
        window.setTimeout(() => {
          inputRef.current?.focus();
        }, 40);
      }
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const signal = { cancelled: false };
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setCopiedCode(false);
    setError(null);
    void checkStatus(signal);
    return () => {
      signal.cancelled = true;
    };
  }, [isOpen, checkStatus]);

  if (!isOpen) return null;

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_CODE);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2500);
    } catch {
      setError('Không thể tự sao chép. Vui lòng chọn và copy đoạn mã thủ công.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError('Vui lòng nhập mật khẩu Admin.');
      return;
    }

    if (needsSetup) {
      if (password.length < 6) {
        setError('Mật khẩu Admin cần ít nhất 6 ký tự.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Mật khẩu nhập lại chưa khớp.');
        return;
      }
    }

    setIsSubmitting(true);
    setError(null);
    try {
      const res = needsSetup
        ? await setupAdminPassword(password, authBackend)
        : await loginAdmin(password, authBackend);
      setPassword('');
      setConfirmPassword('');
      onSuccess(res.token, authBackend);
    } catch (err) {
      if (
        err instanceof ApiRequestError &&
        (err.status === 404 || err.status === 405)
      ) {
        await checkStatus();
        return;
      }
      setError(
        err instanceof Error
          ? err.message
          : 'Không thể xác thực Admin. Vui lòng thử lại.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#01130c]/85 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-modal-title"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-[#c9a227]/70 bg-[#052d1f] text-[#f6f3e8] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#1f7a57] bg-[#042419] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#c9a227]/60 bg-[#0a4a32] text-[#f5d062]">
              <Lock className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2
                id="admin-modal-title"
                className="text-sm font-extrabold text-[#f5d062]"
              >
                {authBackend === 'none'
                  ? 'Kích hoạt đăng nhập Admin trên link chia sẻ'
                  : needsSetup
                    ? 'Thiết lập mật khẩu Admin'
                    : 'Đăng nhập Admin'}
              </h2>
              <p className="text-[11px] text-[#9ec4b0]">
                {authBackend === 'none'
                  ? 'Cập nhật 1 lần trong Apps Script để đăng nhập mật khẩu trên mọi link'
                  : needsSetup
                    ? 'Nhập mật khẩu quản trị lần đầu để bảo vệ dữ liệu'
                    : 'Nhập mật khẩu để mở tab quản trị & xem dữ liệu Google Sheet'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#9ec4b0] transition hover:bg-[#0a4a32] hover:text-white cursor-pointer"
            aria-label="Đóng"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {isLoadingStatus ? (
          <div className="flex items-center justify-center gap-2 p-8 text-xs text-[#b9d7c6]">
            <Loader2 className="h-4 w-4 animate-spin text-[#f5d062]" />
            <span>Đang kiểm tra kết nối Admin…</span>
          </div>
        ) : authBackend === 'none' ? (
          <div className="space-y-3.5 p-5 text-xs">
            <div className="rounded-xl border border-[#1f7a57]/80 bg-[#03251a] p-3 leading-relaxed text-[#d8efe2]">
              <p className="font-bold text-[#3fd2a0]">
                Dữ liệu học viên vẫn đang tự động đổ về Google Sheet 24/7.
              </p>
              <p className="mt-1 text-[#b9d7c6]">
                Để mở tab <strong className="text-white">Admin bằng mật khẩu</strong> ngay trên link chia sẻ này (không cần cửa sổ Google và không bao giờ lỗi 404), bạn chỉ cần cập nhật mã Apps Script 1 lần theo 2 bước:
              </p>
            </div>

            <div className="space-y-2 rounded-xl border border-[#c9a227]/50 bg-[#042419] p-3 leading-relaxed text-[#d8efe2]">
              <p>
                <strong className="text-[#f5d062]">Bước 1:</strong> Bấm{' '}
                <strong>Copy mã mới</strong> bên dưới → mở Google Sheet →{' '}
                <strong>Tiện ích mở rộng → Apps Script</strong> → dán đè toàn bộ mã.
              </p>
              <p>
                <strong className="text-[#f5d062]">Bước 2:</strong> Bấm{' '}
                <strong>Triển khai → Quản lý các bản triển khai → Sửa (bút chì) → Phiên bản mới → Triển khai</strong>{' '}
                (giữ nguyên link cũ), rồi bấm <strong>Kiểm tra lại ngay</strong>.
              </p>
            </div>

            {error && (
              <p className="rounded-lg border border-red-400/50 bg-red-950/70 px-3 py-1.5 text-xs text-red-100">
                {error}
              </p>
            )}

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={handleCopyScript}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-linear-to-b from-[#f8dd7a] to-[#c9a227] px-3 py-2.5 text-xs font-extrabold text-[#06301f] shadow-md transition hover:brightness-105 cursor-pointer"
              >
                {copiedCode ? (
                  <>
                    <Check className="h-4 w-4" />
                    <span>Đã copy mã mới!</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    <span>Copy mã Apps Script mới</span>
                  </>
                )}
              </button>

              <a
                href={fixedSpreadsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#c9a227]/60 bg-[#0a4a32] px-3 py-2.5 text-xs font-bold text-[#f5d062] transition hover:bg-[#0e5c3f]"
              >
                <span>Mở Google Sheet</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => void checkStatus()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#3fd2a0]/70 bg-[#083e2a] px-3.5 py-2 text-xs font-bold text-[#3fd2a0] transition hover:bg-[#0d563b] cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Kiểm tra lại ngay</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-[#1f7a57] bg-[#042419] px-4 py-2 text-xs font-bold text-[#b9d7c6] transition hover:bg-[#0a4a32] hover:text-white cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 p-5">
            <div>
              <label
                htmlFor="admin-password-input"
                className="mb-1.5 block text-xs font-bold text-[#d8efe2]"
              >
                {needsSetup ? 'Mật khẩu Admin mới' : 'Mật khẩu Admin'}
              </label>
              <div className="relative">
                <input
                  ref={inputRef}
                  id="admin-password-input"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  autoComplete={needsSetup ? 'new-password' : 'current-password'}
                  placeholder="Nhập mật khẩu quản trị…"
                  className="w-full rounded-xl border border-[#1f7a57] bg-[#03251a] py-2.5 pr-10 pl-3.5 text-sm text-white placeholder-[#7fa893] focus:border-[#f5d062] focus:outline-none focus:ring-2 focus:ring-[#f5d062]/40"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-[#9ec4b0] hover:text-white cursor-pointer"
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {needsSetup && (
              <div>
                <label
                  htmlFor="admin-password-confirm"
                  className="mb-1.5 block text-xs font-bold text-[#d8efe2]"
                >
                  Nhập lại mật khẩu Admin
                </label>
                <input
                  id="admin-password-confirm"
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  autoComplete="new-password"
                  placeholder="Xác nhận lại mật khẩu…"
                  className="w-full rounded-xl border border-[#1f7a57] bg-[#03251a] px-3.5 py-2.5 text-sm text-white placeholder-[#7fa893] focus:border-[#f5d062] focus:outline-none focus:ring-2 focus:ring-[#f5d062]/40"
                />
              </div>
            )}

            {error && (
              <p className="rounded-lg border border-red-400/50 bg-red-950/70 px-3 py-1.5 text-xs text-red-100">
                {error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-[#1f7a57] bg-[#042419] px-4 py-2 text-xs font-bold text-[#b9d7c6] transition hover:bg-[#0a4a32] hover:text-white cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex items-center gap-1.5 rounded-xl bg-linear-to-b from-[#f8dd7a] to-[#c9a227] px-4 py-2 text-xs font-extrabold text-[#06301f] shadow-md transition hover:brightness-105 disabled:opacity-60 cursor-pointer"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>
                  {isSubmitting
                    ? 'Đang xác thực…'
                    : needsSetup
                      ? 'Lưu & Mở Admin'
                      : 'Mở Admin'}
                </span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
