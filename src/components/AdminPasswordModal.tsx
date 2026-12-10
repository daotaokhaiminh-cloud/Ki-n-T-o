import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Loader2, Lock, ShieldCheck, X } from 'lucide-react';
import {
  ApiRequestError,
  getAdminAuthStatus,
  loginAdmin,
  setupAdminPassword,
} from '../services/submissionApi';
import { GoogleSignInButton } from './GoogleSignInButton';

interface AdminPasswordModalProps {
  isOpen: boolean;
  onSuccess: (adminToken: string) => void;
  onGoogleOwnerUnlock: () => Promise<void>;
  onClose: () => void;
}

export function AdminPasswordModal({
  isOpen,
  onSuccess,
  onGoogleOwnerUnlock,
  onClose,
}: AdminPasswordModalProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [backendAvailable, setBackendAvailable] = useState(true);
  const [isLoadingStatus, setIsLoadingStatus] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleAuthenticating, setIsGoogleAuthenticating] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setError(null);
    setIsLoadingStatus(true);

    getAdminAuthStatus()
      .then((status) => {
        if (cancelled) return;
        setBackendAvailable(status.backendAvailable);
        setNeedsSetup(status.needsSetup);
      })
      .catch(() => {
        if (cancelled) return;
        setBackendAvailable(false);
        setNeedsSetup(false);
      })
      .finally(() => {
        if (cancelled) return;
        setIsLoadingStatus(false);
        window.setTimeout(() => {
          inputRef.current?.focus();
        }, 40);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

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
        ? await setupAdminPassword(password)
        : await loginAdmin(password);
      setPassword('');
      setConfirmPassword('');
      onSuccess(res.token);
    } catch (err) {
      if (
        err instanceof ApiRequestError &&
        (err.status === 404 || err.status === 405)
      ) {
        setBackendAvailable(false);
        setError(null);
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

  const handleGoogleLoginClick = async () => {
    setIsGoogleAuthenticating(true);
    setError(null);
    try {
      await onGoogleOwnerUnlock();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Không thể xác thực tài khoản Google Quản trị viên.'
      );
    } finally {
      setIsGoogleAuthenticating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#01130c]/85 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-modal-title"
    >
      <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-[#c9a227]/70 bg-[#052d1f] text-[#f6f3e8] shadow-2xl">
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
                {!backendAvailable
                  ? 'Xác thực Admin bằng Google'
                  : needsSetup
                    ? 'Thiết lập mật khẩu Admin'
                    : 'Đăng nhập Admin'}
              </h2>
              <p className="text-[11px] text-[#9ec4b0]">
                {!backendAvailable
                  ? 'Đăng nhập tài khoản Google chủ sở hữu Sheet để mở Admin'
                  : needsSetup
                    ? 'Tạo mật khẩu quản trị lần đầu để bảo vệ dữ liệu'
                    : 'Nhập mật khẩu để mở tab quản trị & xem dữ liệu lưu'}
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
            <span>Đang kiểm tra trạng thái Admin…</span>
          </div>
        ) : !backendAvailable ? (
          <div className="space-y-4 p-5">
            <p className="rounded-xl border border-[#1f7a57]/80 bg-[#03251a] p-3 text-xs leading-relaxed text-[#d8efe2]">
              Link chia sẻ tĩnh không chạy máy chủ mật khẩu riêng. Bấm nút bên
              dưới để xác thực nhanh bằng{' '}
              <strong className="text-[#f5d062]">
                tài khoản Google chủ sở hữu Google Sheet
              </strong>{' '}
              — dữ liệu học viên vẫn tự động đổ về Google Sheet 24/7.
            </p>

            {error && (
              <p className="rounded-lg border border-red-400/50 bg-red-950/70 px-3 py-1.5 text-xs text-red-100">
                {error}
              </p>
            )}

            <div className="flex flex-col gap-2">
              <GoogleSignInButton
                onClick={handleGoogleLoginClick}
                disabled={isGoogleAuthenticating}
                label={
                  isGoogleAuthenticating
                    ? 'Đang xác thực Google…'
                    : 'Đăng nhập Admin bằng Google'
                }
              />
              <button
                type="button"
                onClick={onClose}
                className="w-full rounded-xl border border-[#1f7a57] bg-[#042419] px-4 py-2 text-xs font-bold text-[#b9d7c6] transition hover:bg-[#0a4a32] hover:text-white cursor-pointer"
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
