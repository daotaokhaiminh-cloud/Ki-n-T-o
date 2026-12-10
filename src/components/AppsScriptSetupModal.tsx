import { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  Radio,
  X,
} from 'lucide-react';
import { APPS_SCRIPT_CODE } from '../utils/appsScriptTemplate';
import {
  saveWebhookConfig,
  type WebhookConfigStatus,
} from '../services/submissionApi';

interface AppsScriptSetupModalProps {
  isOpen: boolean;
  adminToken: string | null;
  fixedSpreadsheetUrl: string;
  webhookStatus: WebhookConfigStatus | null;
  onClose: () => void;
  onSaved: (status: WebhookConfigStatus, flushedCount: number) => void;
}

export function AppsScriptSetupModal({
  isOpen,
  adminToken,
  fixedSpreadsheetUrl,
  webhookStatus,
  onClose,
  onSaved,
}: AppsScriptSetupModalProps) {
  const [webhookUrl, setWebhookUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setError(null);
      setSuccessMsg(null);
      setCopied(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_CODE);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('Không thể tự sao chép. Bạn hãy chọn và copy đoạn mã thủ công.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) {
      setError(
        'Liên kết tĩnh đang chạy sẵn đường dẫn Apps Script 24/7 mặc định. Để đổi đường dẫn khác, hãy cập nhật trên bản quản trị có máy chủ.'
      );
      return;
    }
    const trimmed = webhookUrl.trim();
    if (!trimmed) {
      setError('Vui lòng dán link Apps Script (https://script.google.com/macros/s/.../exec).');
      return;
    }

    setIsSaving(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await saveWebhookConfig(adminToken, trimmed);
      setSuccessMsg(
        res.flushedCount > 0
          ? `Kết nối 24/7 thành công và đã đổ ngay ${res.flushedCount} hồ sơ chờ lên Google Sheet!`
          : 'Kết nối 24/7 thành công! Mọi người dùng nhập từ bất kỳ thiết bị nào sẽ đổ thẳng vào Google Sheet ngay lập tức.'
      );
      setWebhookUrl('');
      onSaved(res.status, res.flushedCount);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Không thể lưu link Apps Script. Vui lòng kiểm tra lại.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#01130c]/85 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="apps-script-modal-title"
    >
      <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#c9a227]/70 bg-[#052d1f] text-[#f6f3e8] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#1f7a57] bg-[#042419] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#c9a227]/60 bg-[#0a4a32] text-[#3fd2a0]">
              <Radio className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="apps-script-modal-title"
                className="text-sm font-extrabold text-[#f5d062]"
              >
                Bật đổ dữ liệu 100% trực tiếp 24/7 vào Google Sheet
              </h2>
              <p className="text-[11px] text-[#9ec4b0]">
                Mọi người dùng trên mọi điện thoại nhập là đổ thẳng lên Sheet
                ngay cả khi bạn tắt máy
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

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {webhookStatus?.configured && (
            <div className="rounded-xl border border-[#3fd2a0]/60 bg-[#083e2a] p-3 text-[#d8efe2]">
              <p className="flex items-center gap-1.5 font-bold text-[#3fd2a0]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>
                  Đang bật đổ trực tiếp 24/7 (
                  {webhookStatus.source === 'env'
                    ? 'từ Secrets'
                    : webhookStatus.source === 'default'
                      ? 'mặc định trên máy chủ'
                      : 'đã lưu trên máy chủ'}
                  )
                </span>
              </p>
              <p className="mt-1 font-mono text-[11px] text-[#b9d7c6]">
                {webhookStatus.maskedUrl}
              </p>
              {webhookStatus.lastSuccessAt && (
                <p className="mt-0.5 text-[11px] text-[#9ec4b0]">
                  Lần đổ thành công gần nhất: {webhookStatus.lastSuccessAt}
                </p>
              )}
            </div>
          )}

          {/* Step 1 */}
          <div className="rounded-xl border border-[#1f7a57] bg-[#042419] p-3.5">
            <p className="font-extrabold text-[#f5d062]">
              Bước 1: Mở Google Sheet đích → Tiện ích mở rộng → Apps Script
            </p>
            <p className="mt-1 text-[#b9d7c6]">
              Mở đúng file Google Sheet của bạn, trên thanh menu chọn{' '}
              <strong className="text-white">Tiện ích mở rộng (Extensions)</strong>{' '}
              → <strong className="text-white">Apps Script</strong>.
            </p>
            <a
              href={fixedSpreadsheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-[#c9a227]/60 bg-[#0a4a32] px-3 py-1.5 text-xs font-bold text-[#f5d062] hover:bg-[#0e5c3f]"
            >
              <span>Mở Google Sheet đích ngay</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          {/* Step 2 */}
          <div className="rounded-xl border border-[#1f7a57] bg-[#042419] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-extrabold text-[#f5d062]">
                Bước 2: Dán đoạn mã sau vào Apps Script &amp; bấm Triển khai (Deploy)
              </p>
              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex items-center gap-1 rounded-lg bg-linear-to-b from-[#f8dd7a] to-[#c9a227] px-3 py-1 text-[11px] font-extrabold text-[#06301f] hover:brightness-105 cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>Đã copy mã!</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy toàn bộ mã</span>
                  </>
                )}
              </button>
            </div>
            <p className="mt-1.5 text-[#b9d7c6]">
              Xóa hết code mặc định trong Apps Script, dán đoạn mã bên dưới vào,
              bấm <strong className="text-white">Triển khai → Tùy chọn triển khai mới → Ứng dụng web</strong>,
              chọn <strong className="text-white">Thực thi dưới tên: Tôi (Me)</strong> và{' '}
              <strong className="text-[#f5d062]">Ai có quyền truy cập: Bất kỳ ai (Anyone)</strong>, rồi copy{' '}
              <strong className="text-white">URL ứng dụng web</strong>.
            </p>
            <pre className="mt-2 max-h-40 overflow-auto rounded-lg border border-[#1f7a57]/70 bg-[#02170f] p-2.5 font-mono text-[10px] leading-relaxed text-[#b9d7c6]">
              {APPS_SCRIPT_CODE}
            </pre>
          </div>

          {/* Step 3 */}
          <form
            onSubmit={handleSave}
            className="rounded-xl border border-[#c9a227]/60 bg-[#042419] p-3.5"
          >
            <label
              htmlFor="webhook-url-input"
              className="block font-extrabold text-[#f5d062]"
            >
              Bước 3: Dán URL ứng dụng web Apps Script vào đây
            </label>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input
                id="webhook-url-input"
                type="url"
                value={webhookUrl}
                onChange={(e) => {
                  setWebhookUrl(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="flex-1 rounded-xl border border-[#1f7a57] bg-[#03251a] px-3 py-2 text-xs text-white placeholder-[#7fa893] focus:border-[#f5d062] focus:outline-none focus:ring-2 focus:ring-[#f5d062]/40"
              />
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-linear-to-b from-[#f8dd7a] to-[#c9a227] px-4 py-2 text-xs font-extrabold text-[#06301f] shadow-md hover:brightness-105 disabled:opacity-60 cursor-pointer"
              >
                {isSaving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                <span>{isSaving ? 'Đang kiểm tra…' : 'Lưu & Kích hoạt 24/7'}</span>
              </button>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-[#9ec4b0]">
              <strong className="text-[#f5d062]">Mẹo quan trọng để chạy 100% trên cả link chia sẻ:</strong>{' '}
              Sau khi có link Apps Script, bạn hãy dán thêm link đó vào mục{' '}
              <strong className="text-white">Settings → Secrets</strong> của AI Studio với tên biến{' '}
              <code className="rounded bg-[#063322] px-1 py-0.5 text-[#f5d062]">
                GOOGLE_SHEET_WEBHOOK_URL
              </code>{' '}
              để mọi máy chủ chia sẻ luôn tự động đổ về Sheet vĩnh viễn.
            </p>

            {error && (
              <p className="mt-2 rounded-lg border border-red-400/50 bg-red-950/70 px-3 py-1.5 text-xs text-red-100">
                {error}
              </p>
            )}
            {successMsg && (
              <p className="mt-2 rounded-lg border border-[#3fd2a0]/60 bg-[#083e2a] px-3 py-1.5 text-xs font-semibold text-[#3fd2a0]">
                {successMsg}
              </p>
            )}
          </form>
        </div>
      </div>
    </div>
  );
}
