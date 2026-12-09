import type { FormPayload } from '../types/sheets';

// SHA-256 hex digest of the configured Admin password
const ADMIN_PASSWORD_SHA256 =
  'f43e1e4e21cfb9bad6a2b5ce57a11f825fd06693d637e79da604cf96c7a28736';

// Pure-JS SHA-256 fallback for environments where crypto.subtle is unavailable
function sha256Fallback(message: string): string {
  const bytes = new TextEncoder().encode(message);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
    0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
    0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
    0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
    0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);

  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const W = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

export async function sha256Hex(value: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle?.digest) {
    try {
      const encoded = new TextEncoder().encode(value);
      const digest = await crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      return sha256Fallback(value);
    }
  }
  return sha256Fallback(value);
}

export async function verifyAdminPassword(input: string): Promise<boolean> {
  const hash = await sha256Hex(input);
  return hash === ADMIN_PASSWORD_SHA256;
}

const LAST_NAMES = [
  'Nguyễn',
  'Trần',
  'Lê',
  'Phạm',
  'Hoàng',
  'Huỳnh',
  'Phan',
  'Vũ',
  'Đặng',
  'Bùi',
  'Đỗ',
  'Hồ',
];

const MIDDLE_NAMES_MALE = ['Văn', 'Minh', 'Quốc', 'Đức', 'Thành', 'Hữu'];
const FIRST_NAMES_MALE = ['Hùng', 'Tuấn', 'Nam', 'Khoa', 'Long', 'Dũng', 'An'];

const MIDDLE_NAMES_FEMALE = ['Thị', 'Ngọc', 'Thanh', 'Thùy', 'Phương', 'Khánh'];
const FIRST_NAMES_FEMALE = ['Linh', 'Hà', 'Trang', 'Anh', 'Thảo', 'Lan', 'Vy'];

const PHONE_PREFIXES = ['090', '091', '093', '097', '098', '035', '038', '083', '086'];

const DEPENDENT_RELATIONS = ['Con dưới 18 tuổi', 'Cha/mẹ hết tuổi LĐ', 'Con đang học ĐH'];

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pickRandom<T>(arr: readonly T[]): T {
  return arr[randomInt(0, arr.length - 1)];
}

function formatVnd(value: number): string {
  return `${Math.round(value).toLocaleString('vi-VN')} đ`;
}

// Simplified progressive PIT calculation matching Vietnam 2027 5-bracket schedule
function calculateAnnualTax2027(annualTaxable: number): number {
  if (annualTaxable <= 0) return 0;
  const m = annualTaxable / 12;
  let monthlyTax = 0;
  if (m <= 10_000_000) {
    monthlyTax = m * 0.05;
  } else if (m <= 30_000_000) {
    monthlyTax = 500_000 + (m - 10_000_000) * 0.1;
  } else if (m <= 60_000_000) {
    monthlyTax = 2_500_000 + (m - 30_000_000) * 0.2;
  } else if (m <= 100_000_000) {
    monthlyTax = 8_500_000 + (m - 60_000_000) * 0.3;
  } else {
    monthlyTax = 20_500_000 + (m - 100_000_000) * 0.35;
  }
  return Math.round(monthlyTax * 12);
}

/**
 * Generates diverse realistic Vietnamese student payloads (default: 6 cases)
 * matching the exact schema emitted by the untouched HTML `payload()` function.
 */
export function generateRandomTestPayloads(count = 6): FormPayload[] {
  const genders: Array<'Nam' | 'Nữ' | 'Khác'> = [
    'Nam',
    'Nữ',
    'Nam',
    'Nữ',
    'Khác',
    'Nữ',
  ];
  const dependentCounts = [0, 1, 2, 1, 3, 2];
  const monthlyNetPresets = [
    22_000_000, 35_000_000, 48_000_000, 62_000_000, 85_000_000, 29_500_000,
  ];

  const batchSeed = Date.now();
  const payloads: FormPayload[] = [];

  for (let i = 0; i < count; i++) {
    const gender = genders[i % genders.length];
    const lastName = pickRandom(LAST_NAMES);
    const isFemale = gender === 'Nữ';
    const middleName = pickRandom(
      isFemale ? MIDDLE_NAMES_FEMALE : MIDDLE_NAMES_MALE
    );
    const firstName = pickRandom(
      isFemale ? FIRST_NAMES_FEMALE : FIRST_NAMES_MALE
    );
    const fullName = `${lastName} ${middleName} ${firstName} (Test #${i + 1})`;

    const birthYear = randomInt(1978, 2001);
    const birthMonth = String(randomInt(1, 12)).padStart(2, '0');
    const birthDay = String(randomInt(1, 28)).padStart(2, '0');
    const dobDisplay = `${birthDay}/${birthMonth}/${birthYear}`;
    const dobIso = `${birthYear}-${birthMonth}-${birthDay}`;

    const phone = `${pickRandom(PHONE_PREFIXES)}${String(
      randomInt(1_000_000, 9_999_999)
    )}`;

    const monthlyNet =
      monthlyNetPresets[i % monthlyNetPresets.length] +
      randomInt(-2, 4) * 500_000;
    const annualIncome = Math.round(monthlyNet * 12.8);
    const hasMandatoryInsurance = i !== 4; // Test both Có & Không insurance cases
    const annualInsurance = hasMandatoryInsurance
      ? Math.round(Math.min(monthlyNet, 46_800_000) * 0.105 * 12)
      : 0;

    const depCount = dependentCounts[i % dependentCounts.length];
    const selfDeduction = 15_500_000 * 12;
    const dependentDeduction = depCount * 6_200_000 * 12;
    const bhntAnnual = i % 2 === 0 ? randomInt(15, 36) * 1_000_000 : 0;
    const medicalEducation = randomInt(0, 24) * 1_000_000;
    const taxReductionBenefit = Math.round((bhntAnnual + medicalEducation) * 0.15);

    const taxableIncome = Math.max(
      0,
      annualIncome -
        annualInsurance -
        selfDeduction -
        dependentDeduction -
        Math.round(bhntAnnual * 0.5)
    );
    const annualTax = calculateAnnualTax2027(taxableIncome);
    const withheldTax = Math.round(
      annualTax * (i % 2 === 0 ? 1.12 : 0.88)
    );
    const refundOrPayable = withheldTax - annualTax;

    const sid = `test_${batchSeed.toString(36)}_${i + 1}_${Math.random()
      .toString(36)
      .slice(2, 6)}`;

    const fields: Record<string, string | number> = {
      'TÓM TẮT | Đóng BH bắt buộc [t_d]': hasMandatoryInsurance
        ? 'Có'
        : 'Không',
      'TÓM TẮT | Thu nhập chịu thuế cả năm [t_i]': annualIncome,
      'TÓM TẮT | Bảo hiểm bắt buộc cả năm [t_bh]': annualInsurance,
      'TÓM TẮT | Thu nhập tính thuế [t_tt]': taxableIncome,
      'TÓM TẮT | Thuế phải nộp [t_tax]': annualTax,
      'TÓM TẮT | Thuế đã khấu trừ [t_w]': withheldTax,
      'TÓM TẮT | Nguồn số đã khấu trừ [t_ws]':
        i % 2 === 0 ? 'Chứng từ' : 'Ước tính',
      'TÓM TẮT | Hoàn (+) hoặc nộp thêm (-) [t_d2]': refundOrPayable,
      'TÓM TẮT | Thuế giảm nhờ BHNT, y tế, giáo dục [t_sv]':
        taxReductionBenefit,
      'Tài chính | Họ và tên [f_ten]': fullName,
      'Tài chính | Ngày sinh [f_ns]': dobIso,
      'Tài chính | Giới tính [f_gt]': gender,
      'Tài chính | Số điện thoại [f_sdt]': phone,
      'Tài chính | Thu nhập thực nhận (NET)/tháng [f_net]': monthlyNet,
      'Tài chính | Chi tiêu thiết yếu/tháng [f_cp]': Math.round(
        monthlyNet * 0.45
      ),
      'Tài chính | Quỹ dự phòng hiện có [f_dp]': Math.round(monthlyNet * 4),
      'Quyết toán | Phí BHNT đã đóng trong năm [y_bhnt]': bhntAnnual,
      'Quyết toán | Chi phí y tế & giáo dục hợp lệ [y_yt]': medicalEducation,
    };

    for (let d = 0; d < depCount; d++) {
      fields[`Quyết toán | Họ tên người phụ thuộc ${d + 1} [yn${d}]`] =
        `${lastName} Gia Bảo ${d + 1}`;
      fields[`Quyết toán | Quan hệ người phụ thuộc ${d + 1} [yr${d}]`] =
        DEPENDENT_RELATIONS[d % DEPENDENT_RELATIONS.length];
      fields[`Quyết toán | Số tháng người phụ thuộc ${d + 1} [ym${d}]`] =
        d === 0 ? 12 : randomInt(6, 12);
    }

    const results: Record<string, string> = {
      'KQ Tài chính | Tỷ lệ tiết kiệm dự kiến [r_tk]': `${randomInt(22, 42)}%`,
      'KQ Quyết toán | Tổng thuế TNCN 2027 phải nộp [yc0]':
        formatVnd(annualTax),
      'KQ Quyết toán | Kết quả quyết toán [yc1]':
        refundOrPayable >= 0
          ? `Được hoàn ${formatVnd(refundOrPayable)}`
          : `Nộp thêm ${formatVnd(Math.abs(refundOrPayable))}`,
    };

    payloads.push({
      token: '',
      sid,
      seq: batchSeed + i + 1,
      demo: 'Test ngẫu nhiên',
      profile: {
        name: fullName,
        dob: dobDisplay,
        gender,
        phone,
      },
      fields,
      results,
    });
  }

  return payloads;
}
