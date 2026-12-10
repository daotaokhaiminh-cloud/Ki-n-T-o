import type { FormPayload } from '../types/sheets';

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

const DEPENDENT_RELATIONS = [
  'Con dưới 18 tuổi',
  'Cha/mẹ hết tuổi LĐ',
  'Con đang học ĐH',
];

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
    const hasMandatoryInsurance = i !== 4;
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
    const withheldTax = Math.round(annualTax * (i % 2 === 0 ? 1.12 : 0.88));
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
      'Tài chính | Ngày tháng năm sinh [f_ns]': dobIso,
      'Tài chính | Giới tính [f_gt]': gender,
      'Tài chính | Số điện thoại [f_sdt]': phone,
      'Tài chính | Thu nhập thực nhận (NET)/tháng [f_net]': monthlyNet,
      'Tài chính | Chi phí thiết yếu (ăn ở, đi lại, học, y tế) [f_ty]':
        Math.round(monthlyNet * 0.45),
      'Tài chính | Quỹ dự phòng hiện có [f_q]': Math.round(monthlyNet * 4),
      'Quyết toán | Phí BHNT/hưu trí bạn tự đóng cả năm [y_bt]': bhntAnnual,
      'Quyết toán | Chi phí khám chữa bệnh tự trả [y_yt]': Math.round(
        medicalEducation * 0.6
      ),
      'Quyết toán | Chi phí giáo dục, đào tạo [y_gd]': Math.round(
        medicalEducation * 0.4
      ),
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
      'KQ Tài chính | Tỷ lệ tích lũy [o_tl]': `${randomInt(22, 42)}%`,
      'KQ Quyết toán | Thuế TNCN phải nộp cả năm [y_8]': formatVnd(annualTax),
      'KQ Quyết toán | Chênh lệch = đã khấu trừ − phải nộp [y_cl3]':
        refundOrPayable >= 0
          ? `+${formatVnd(refundOrPayable)}`
          : `-${formatVnd(Math.abs(refundOrPayable))}`,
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
