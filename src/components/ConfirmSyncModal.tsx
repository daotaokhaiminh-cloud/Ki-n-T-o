import {
  FileSpreadsheet,
  CheckCircle2,
  X,
  ExternalLink,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import type { UpsertPlan } from '../types/sheets';

interface ConfirmSyncModalProps {
  plan: UpsertPlan | null;
  isExecuting: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

function formatMoneyPreview(val: string | number | undefined): string {
  if (val === undefined || val === '') return '—';
  if (typeof val === 'number') {
    return `${Math.round(val).toLocaleString('vi-VN')}đ`;
  }
  return String(val);
}

export function ConfirmSyncModal({
  plan,
  isExecuting,
  onConfirm,
  onCancel,
}: ConfirmSyncModalProps) {
  if (!plan) return null;

  const { payload } = plan;
  const profileName = payload.profile?.name || '(Chưa nhập họ tên)';
  const profilePhone = payload.profile?.phone || '—';
  const profileDob = payload.profile?.dob || '—';

  const summaryIncome =
    payload.fields['TÓM TẮT | Thu nhập chịu thuế cả năm [t_i]'];
  const summaryTax = payload.fields['TÓM TẮT | Thuế phải nộp [t_tax]'];
  const summaryRefund =
    payload.fields['TÓM TẮT | Hoàn (+) hoặc nộp thêm (-) [t_d2]'];

  const nonEmptyFieldCount = Object.values(payload.fields).filter(
    (v) => v !== '' && v !== 0 && v !== 'Không'
  ).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-sync-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#f5d062]/70 bg-[#05291c] text-[#f6f3e8] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#1f7a57] bg-[#031d13] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="h-5 w-5 text-[#f5d062]" />
            <h2
              id="confirm-sync-title"
              className="text-base font-bold text-[#f5d062]"
            >
              Xác nhận đổ dữ liệu về Google Sheet
            </h2>
          </div>
          <button
            type="button"
            disabled={isExecuting}
            onClick={onCancel}
            className="rounded-lg p-1.5 text-[#b9d7c6] transition hover:bg-white/10 hover:text-white disabled:opacity-40 cursor-pointer"
            aria-label="Hủy"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-5 text-sm">
          {/* Target Sheet */}
          <div className="rounded-xl border border-[#c9a227]/50 bg-[#083b28] p-3.5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs text-[#b9d7c6]">Bảng tính đích trên Drive</p>
                <p className="mt-0.5 font-bold text-white">
                  {plan.spreadsheetTitle}
                </p>
                <p className="mt-0.5 text-xs text-[#f5d062]">
                  Trang tính (Tab): {plan.sheetTitle}
                </p>
              </div>
              <a
                href={plan.spreadsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#c9a227]/50 bg-[#03251a] px-2.5 py-1 text-xs font-medium text-[#f5d062] hover:bg-[#063a28]"
              >
                <span>Xem Sheet</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>

          {/* Exact Change Description */}
          <div className="rounded-xl border border-[#1f7a57] bg-[#03251a] p-3.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#f5d062]">
              Thao tác sẽ thực hiện
            </p>
            <ul className="mt-2 space-y-1.5 text-xs text-[#d8efe2]">
              <li>
                •{' '}
                {plan.action === 'update' ? (
                  <>
                    <strong className="text-[#f5d062]">
                      Cập nhật dòng số {plan.targetRowNumber}
                    </strong>{' '}
                    (đã có bản ghi trùng mã phiên{' '}
                    <code className="rounded bg-white/10 px-1 py-0.5 text-white">
                      {payload.sid}
                    </code>
                    ).
                  </>
                ) : (
                  <>
                    <strong className="text-[#3fd2a0]">
                      Thêm mới 1 dòng tại dòng số {plan.targetRowNumber}
                    </strong>{' '}
                    (mã phiên{' '}
                    <code className="rounded bg-white/10 px-1 py-0.5 text-white">
                      {payload.sid}
                    </code>
                    ).
                  </>
                )}
              </li>
              <li>
                • Tổng số cột dữ liệu ghi vào bảng tính:{' '}
                <strong className="text-white">
                  {plan.mergedHeaders.length} cột
                </strong>{' '}
                (toàn bộ hồ sơ, ô nhập liệu và kết quả tính toán từ 4 tab).
              </li>
              {plan.isNewHeaderInit && (
                <li>
                  • Khởi tạo hàng tiêu đề (dòng 1) và cố định hàng tiêu đề tự
                  động.
                </li>
              )}
              {!plan.isNewHeaderInit && plan.newHeaderCount > 0 && (
                <li>
                  • Bổ sung thêm{' '}
                  <strong className="text-white">
                    {plan.newHeaderCount} cột tiêu đề mới
                  </strong>{' '}
                  vào cuối dòng 1 mà không ghi đè các cột hiện có.
                </li>
              )}
            </ul>
          </div>

          {/* Captured Form Summary */}
          <div className="rounded-xl border border-[#1f7a57] bg-[#083b28]/60 p-3.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#f5d062]">
              Tóm tắt dữ liệu từ ứng dụng HTML
            </p>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
              <div>
                <dt className="text-[#9ec4b0]">Họ và tên</dt>
                <dd className="font-semibold text-white">{profileName}</dd>
              </div>
              <div>
                <dt className="text-[#9ec4b0]">Số điện thoại</dt>
                <dd className="font-semibold text-white">{profilePhone}</dd>
              </div>
              <div>
                <dt className="text-[#9ec4b0]">Ngày sinh</dt>
                <dd className="font-semibold text-white">{profileDob}</dd>
              </div>
              <div>
                <dt className="text-[#9ec4b0]">Số liệu mẫu (Demo)</dt>
                <dd className="font-semibold text-white">
                  {payload.demo === 'Có' ? 'Có (Dữ liệu mẫu)' : 'Không'}
                </dd>
              </div>
              <div>
                <dt className="text-[#9ec4b0]">Thu nhập chịu thuế năm</dt>
                <dd className="font-semibold text-[#f5d062]">
                  {formatMoneyPreview(summaryIncome)}
                </dd>
              </div>
              <div>
                <dt className="text-[#9ec4b0]">Thuế TNCN phải nộp</dt>
                <dd className="font-semibold text-[#f5d062]">
                  {formatMoneyPreview(summaryTax)}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-[#9ec4b0]">Hoàn (+) / Nộp thêm (-)</dt>
                <dd className="font-semibold text-[#3fd2a0]">
                  {formatMoneyPreview(summaryRefund)}
                </dd>
              </div>
            </dl>
          </div>

          {nonEmptyFieldCount < 3 && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-400/50 bg-amber-950/50 px-3.5 py-2.5 text-xs text-amber-100">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <span>
                Biểu mẫu hiện tại chưa có nhiều số liệu nhập. Bạn vẫn có thể lưu
                hoặc bấm Hủy để nhập thêm trong chương trình trước.
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#1f7a57] bg-[#031d13] px-5 py-3.5">
          <button
            type="button"
            disabled={isExecuting}
            onClick={onCancel}
            className="rounded-xl border border-[#1f7a57] bg-[#0a4a32] px-4 py-2 text-sm font-semibold text-[#f6f3e8] transition hover:bg-[#0e5c3f] disabled:opacity-50 cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={isExecuting}
            onClick={onConfirm}
            className="inline-flex items-center gap-2 rounded-xl bg-linear-to-b from-[#f8dd7a] to-[#c9a227] px-5 py-2 text-sm font-bold text-[#06301f] shadow-md transition hover:brightness-105 disabled:opacity-60 cursor-pointer"
          >
            {isExecuting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            <span>
              {isExecuting
                ? 'Đang ghi vào Sheet…'
                : 'Xác nhận đổ dữ liệu về Sheet'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
