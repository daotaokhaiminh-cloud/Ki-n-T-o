import { useEffect, useState, type FormEvent } from 'react';
import { UserCheck, Calendar, Phone, Users, ArrowRight, X, AlertCircle } from 'lucide-react';

export interface RegistrationProfileInput {
  name: string;
  dob: string;
  genderIndex: number;
  phone: string;
}

interface RegistrationGateModalProps {
  isOpen: boolean;
  initialValues: {
    name: string;
    dob: string;
    genderIndex: string; // '' | '0' | '1' | '2'
    phone: string;
  };
  onSubmit: (profile: RegistrationProfileInput) => void;
  onClose: () => void;
}

interface FieldErrors {
  name?: string;
  dob?: string;
  gender?: string;
  phone?: string;
}

const GENDER_OPTIONS = [
  { value: '0', label: 'Nam' },
  { value: '1', label: 'Nữ' },
  { value: '2', label: 'Khác' },
] as const;

export function isValidPhoneNumber(raw: string): boolean {
  const cleaned = raw.replace(/[\s.-]/g, '');
  return /^(0|\+84|84)\d{8,10}$/.test(cleaned);
}

export function isValidDob(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const year = Number(raw.slice(0, 4));
  return year >= 1920 && year <= 2026;
}

export function RegistrationGateModal({
  isOpen,
  initialValues,
  onSubmit,
  onClose,
}: RegistrationGateModalProps) {
  const [name, setName] = useState(initialValues.name);
  const [dob, setDob] = useState(initialValues.dob);
  const [gender, setGender] = useState(initialValues.genderIndex);
  const [phone, setPhone] = useState(initialValues.phone);
  const [errors, setErrors] = useState<FieldErrors>({});

  useEffect(() => {
    if (isOpen) {
      setName(initialValues.name);
      setDob(initialValues.dob);
      setGender(initialValues.genderIndex);
      setPhone(initialValues.phone);
      setErrors({});
    }
  }, [isOpen, initialValues]);

  if (!isOpen) return null;

  const validate = (): FieldErrors => {
    const next: FieldErrors = {};
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      next.name = 'Vui lòng nhập họ và tên đầy đủ.';
    }
    if (!dob || !isValidDob(dob)) {
      next.dob = 'Vui lòng chọn ngày tháng năm sinh hợp lệ.';
    }
    if (gender !== '0' && gender !== '1' && gender !== '2') {
      next.gender = 'Vui lòng chọn giới tính.';
    }
    if (!phone.trim() || !isValidPhoneNumber(phone.trim())) {
      next.phone = 'Vui lòng nhập số điện thoại hợp lệ (ví dụ: 0915654069).';
    }
    return next;
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const validationErrors = validate();
    setErrors(validationErrors);

    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    onSubmit({
      name: name.trim(),
      dob,
      genderIndex: Number(gender),
      phone: phone.trim(),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reg-gate-title"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border-2 border-[#c9a227] bg-[#05291c] text-[#f6f3e8] shadow-2xl">
        {/* Header */}
        <div className="relative border-b border-[#1f7a57] bg-linear-to-b from-[#0b4f36] to-[#031d13] px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#f5d062]">
                Kiến Tạo Thịnh Vượng 2027
              </p>
              <h2
                id="reg-gate-title"
                className="mt-1 text-lg font-extrabold text-white"
              >
                Cập nhật thông tin để vào chương trình
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#b9d7c6]">
                Vui lòng nhập đầy đủ 4 thông tin bắt buộc bên dưới. Dữ liệu sẽ tự
                động liên kết với mục <strong className="text-[#f5d062]">Hồ sơ học viên</strong> tại tab Tài chính.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-[#b9d7c6] transition hover:bg-white/10 hover:text-white cursor-pointer"
              aria-label="Ở lại trang bìa"
              title="Ở lại trang bìa"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} noValidate className="space-y-4 p-5">
          {/* Họ và tên */}
          <div>
            <label
              htmlFor="gate-name"
              className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-[#f6f3e8]"
            >
              <UserCheck className="h-4 w-4 text-[#f5d062]" />
              <span>Họ và tên</span>
              <span className="text-red-400">*</span>
            </label>
            <input
              id="gate-name"
              type="text"
              autoFocus
              autoComplete="name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
              }}
              placeholder="Ví dụ: Nguyễn Văn A"
              className={`w-full rounded-xl border-2 bg-[#fff8d6] px-3.5 py-2.5 text-sm font-semibold text-[#0c3a28] placeholder-[#6b7f72] focus:outline-none focus:ring-3 focus:ring-[#f5d062]/70 ${
                errors.name ? 'border-red-400' : 'border-[#e0c65a]'
              }`}
            />
            {errors.name && (
              <p className="mt-1 flex items-center gap-1 text-xs text-red-300">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{errors.name}</span>
              </p>
            )}
          </div>

          {/* Ngày tháng năm sinh */}
          <div>
            <label
              htmlFor="gate-dob"
              className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-[#f6f3e8]"
            >
              <Calendar className="h-4 w-4 text-[#f5d062]" />
              <span>Ngày tháng năm sinh</span>
              <span className="text-red-400">*</span>
            </label>
            <input
              id="gate-dob"
              type="date"
              max="2026-12-31"
              min="1920-01-01"
              value={dob}
              onChange={(e) => {
                setDob(e.target.value);
                if (errors.dob) setErrors((prev) => ({ ...prev, dob: undefined }));
              }}
              className={`w-full rounded-xl border-2 bg-[#fff8d6] px-3.5 py-2.5 text-sm font-semibold text-[#0c3a28] focus:outline-none focus:ring-3 focus:ring-[#f5d062]/70 ${
                errors.dob ? 'border-red-400' : 'border-[#e0c65a]'
              }`}
            />
            {errors.dob && (
              <p className="mt-1 flex items-center gap-1 text-xs text-red-300">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{errors.dob}</span>
              </p>
            )}
          </div>

          {/* Giới tính */}
          <div>
            <span className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-[#f6f3e8]">
              <Users className="h-4 w-4 text-[#f5d062]" />
              <span>Giới tính</span>
              <span className="text-red-400">*</span>
            </span>
            <div className="grid grid-cols-3 gap-2">
              {GENDER_OPTIONS.map((opt) => {
                const active = gender === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setGender(opt.value);
                      if (errors.gender) {
                        setErrors((prev) => ({ ...prev, gender: undefined }));
                      }
                    }}
                    className={`rounded-xl border-2 px-3 py-2.5 text-sm font-bold transition cursor-pointer ${
                      active
                        ? 'border-[#fff3b0] bg-linear-to-b from-[#f8dd7a] to-[#c9a227] text-[#06301f] shadow-sm'
                        : 'border-[#1f7a57] bg-[#0a4a32] text-[#f6f3e8] hover:border-[#c9a227]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {errors.gender && (
              <p className="mt-1 flex items-center gap-1 text-xs text-red-300">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{errors.gender}</span>
              </p>
            )}
          </div>

          {/* Số điện thoại */}
          <div>
            <label
              htmlFor="gate-phone"
              className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-[#f6f3e8]"
            >
              <Phone className="h-4 w-4 text-[#f5d062]" />
              <span>Số điện thoại</span>
              <span className="text-red-400">*</span>
            </label>
            <input
              id="gate-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                if (errors.phone) {
                  setErrors((prev) => ({ ...prev, phone: undefined }));
                }
              }}
              placeholder="09xx xxx xxx"
              className={`w-full rounded-xl border-2 bg-[#fff8d6] px-3.5 py-2.5 text-sm font-semibold text-[#0c3a28] placeholder-[#6b7f72] focus:outline-none focus:ring-3 focus:ring-[#f5d062]/70 ${
                errors.phone ? 'border-red-400' : 'border-[#e0c65a]'
              }`}
            />
            {errors.phone && (
              <p className="mt-1 flex items-center gap-1 text-xs text-red-300">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{errors.phone}</span>
              </p>
            )}
          </div>

          {/* Actions */}
          <div className="flex flex-col gap-2 pt-2 sm:flex-row-reverse">
            <button
              type="submit"
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-linear-to-b from-[#fff3b0] via-[#e2b93b] to-[#a87c14] px-5 py-3 text-sm font-extrabold text-[#063104] shadow-[0_4px_0_#5b4207] transition hover:brightness-105 active:translate-y-0.5 cursor-pointer"
            >
              <span>Cập nhật &amp; Vào chương trình</span>
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#1f7a57] bg-[#0a4a32] px-4 py-3 text-sm font-semibold text-[#d8efe2] transition hover:bg-[#0e5c3f] cursor-pointer"
            >
              Để sau
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
