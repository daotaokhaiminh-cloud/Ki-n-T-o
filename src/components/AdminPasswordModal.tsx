import { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck, X } from 'lucide-react';
import { verifyAdminPassword } from '../utils/adminAuth';

interface AdminPasswordModalProps {
  isOpen: boolean;
  onSuccess: () => void;
  onClose: () => void;
}

export function AdminPasswordModal({
  isOpen,
  onSuccess,
  onClose,
}: AdminPasswordModalProps) {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setPassword('');
      setShowPassword(false);
      setError(null);
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 40);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError('Vui lòng nhập mật khẩu Admin.');
      return;
    }

    setIsChecking(true);
    setError(null);
    try {
      const ok = await verifyAdminPassword(password);
      if (ok) {
        setPassword('');
        onSuccess();
      } else {
        setError('Mật khẩu Admin không đúng. Vui lòng thử lại.');
      }
    } finally {
      setIsChecking(false);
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
                Đăng nhập Admin
              </h2>
              <p className="text-[11px] text-[#9ec4b0]">
                Nhập mật khẩu để mở tab quản trị &amp; xem dữ liệu lưu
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

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div>
            <label
              htmlFor="admin-password-input"
              className="mb-1.5 block text-xs font-bold text-[#d8efe2]"
            >
              Mật khẩu Admin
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
                autoComplete="current-password"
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
            {error && (
              <p className="mt-2 rounded-lg border border-red-400/50 bg-red-950/70 px-3 py-1.5 text-xs text-red-100">
                {error}
              </p>
            )}
          </div>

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
              disabled={isChecking}
              className="inline-flex items-center gap-1.5 rounded-xl bg-linear-to-b from-[#f8dd7a] to-[#c9a227] px-4 py-2 text-xs font-extrabold text-[#06301f] shadow-md transition hover:brightness-105 disabled:opacity-60 cursor-pointer"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>{isChecking ? 'Đang kiểm tra…' : 'Mở Admin'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
