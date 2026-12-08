import * as XLSX from 'xlsx';
import type {
  ERaporDatabase,
  Gender,
  SchoolClass,
  Student,
  StudentStatus,
  Subject,
  Teacher,
  TeacherDomicile,
  TeacherEmploymentStatus,
  TeacherProgramStatus,
  TeacherStatus,
} from '../types';
import { calculateStudyDuration, formatDateDDMMYYYY, normalizeDateToISO } from './date';
import { sortClasses } from './sort';
import { cleanHumanTextValue } from './students';
import { toProperCase } from './text';

export { toProperCase };

/**
 * Cleans Excel string values (strips leading apostrophes, normalizes whitespace).
 */
export function cleanExcelString(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).trim().replace(/^'+/, '').replace(/\s+/g, ' ').trim();
}

/**
 * Strips leading apostrophes and non-digit characters for numeric IDs like NIS, NISN, NIK, KK, Phone.
 */
export function cleanIdentityDigits(val: unknown): string {
  if (val === null || val === undefined) return '';
  const raw = String(val).trim().replace(/^'+/, '');
  return raw.replace(/\s+/g, '');
}

/**
 * Normalizes Latin names/places to clean Proper Case.
 */
export function toTitleCase(val: string): string {
  return toProperCase(cleanExcelString(val));
}

export function normalizeGender(val: unknown): Gender {
  const s = cleanExcelString(val).toUpperCase();
  if (s === 'P' || s.startsWith('PEREMPUAN') || s === 'PR' || s === 'WANITA' || s === 'F') {
    return 'P';
  }
  return 'L';
}

export function normalizeOptionalGender(val: unknown): Gender | '' {
  const s = cleanExcelString(val).toUpperCase();
  if (!s) return '';
  if (s === 'P' || s.startsWith('PEREMPUAN') || s === 'PR' || s === 'WANITA' || s === 'F') {
    return 'P';
  }
  if (s === 'L' || s.startsWith('LAKI') || s === 'LK' || s === 'PRIA' || s === 'M') {
    return 'L';
  }
  return '';
}

export function normalizeStatus(val: unknown): StudentStatus {
  const s = cleanExcelString(val).toUpperCase();
  if (
    s === 'SKORS' ||
    s === 'SKORSING' ||
    s === 'DIBEKUKAN' ||
    s === 'SUSPEND' ||
    s === 'SUSPENDED'
  ) {
    return 'SKORS';
  }
  if (
    s === 'NONAKTIF' ||
    s === 'NON AKTIF' ||
    s === 'NON-AKTIF' ||
    s === 'TIDAK AKTIF' ||
    s === 'KELUAR' ||
    s === 'PINDAH' ||
    s === 'LULUS'
  ) {
    return 'NONAKTIF';
  }
  return 'AKTIF';
}

export function normalizeOptionalStatus(val: unknown): StudentStatus | '' {
  const s = cleanExcelString(val).toUpperCase();
  if (!s) return '';
  return normalizeStatus(s);
}

const STUDENT_EXPORT_HEADERS = [
  'NIS',
  'NISN',
  'NIK',
  'NO_KK',
  'NAMA_LENGKAP',
  'JK',
  'TEMPAT_LAHIR',
  'TANGGAL_LAHIR',
  'AGAMA',
  'KELAS',
  'ALAMAT',
  'RT_RW',
  'DESA_KELURAHAN',
  'KECAMATAN',
  'KABUPATEN_KOTA',
  'PROVINSI',
  'KEDATANGAN',
  'NAMA_AYAH',
  'NAMA_IBU',
  'NAMA_WALI',
  'HUBUNGAN_WALI',
  'ALAMAT_WALI',
  'NO_HP',
  'STATUS',
  'TANGGAL_STATUS',
];

export function downloadStudentTemplate(classes: SchoolClass[]) {
  const sortedClasses = sortClasses(classes);
  const sampleClass = sortedClasses[0]?.CLASS_NAME || '1 Wustha A';
  const rows = [
    {
      NIS: "'2026001",
      NISN: "'0091234567",
      NIK: "'3302011505120001",
      NO_KK: "'3302011001100001",
      NAMA_LENGKAP: 'Ahmad Fauzan',
      JK: 'L',
      TEMPAT_LAHIR: 'Banyumas',
      TANGGAL_LAHIR: '15/05/2012',
      AGAMA: 'Islam',
      KELAS: sampleClass,
      ALAMAT: 'Jl. Pesantren No. 12',
      RT_RW: '002/004',
      DESA_KELURAHAN: 'Karangpucung',
      KECAMATAN: 'Purwokerto Selatan',
      KABUPATEN_KOTA: 'Kabupaten Banyumas',
      PROVINSI: 'Jawa Tengah',
      KEDATANGAN: '15/07/2024',
      NAMA_AYAH: 'H. Abdullah',
      NAMA_IBU: 'Hj. Siti Aminah',
      NAMA_WALI: 'H. Abdullah',
      HUBUNGAN_WALI: 'Ayah Kandung',
      ALAMAT_WALI: 'Jl. Pesantren No. 12',
      NO_HP: "'081234567890",
      STATUS: 'AKTIF',
      TANGGAL_STATUS: '15/07/2026',
    },
  ];

  const ws = XLSX.utils.json_to_sheet(rows, { header: STUDENT_EXPORT_HEADERS });
  ws['!cols'] = STUDENT_EXPORT_HEADERS.map(() => ({ wch: 20 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template_Siswa');
  XLSX.writeFile(wb, 'Template_Impor_Siswa_eRapor.xlsx');
}

export function exportStudentsToExcel(
  students: Student[],
  classes: SchoolClass[],
  fileName = 'Data_Siswa_eRapor.xlsx'
) {
  const classMap = new Map(classes.map((c) => [c.CLASS_ID, c.CLASS_NAME]));
  const exportHeaders = [...STUDENT_EXPORT_HEADERS, 'MASA_BELAJAR'];
  const rows = students.map((s) => {
    const kedatanganISO = normalizeDateToISO(s.KEDATANGAN);
    const masa = calculateStudyDuration(s.KEDATANGAN, s.STATUS, s.STATUS_DATE);
    return {
      NIS: s.NIS,
      NISN: s.NISN,
      NIK: s.NIK,
      NO_KK: s.KK_NUMBER,
      NAMA_LENGKAP: s.NAME,
      JK: s.GENDER,
      TEMPAT_LAHIR: s.BIRTH_PLACE,
      TANGGAL_LAHIR: formatDateDDMMYYYY(s.BIRTH_DATE),
      AGAMA: s.RELIGION,
      KELAS: classMap.get(s.CLASS_ID) || '',
      ALAMAT: s.ADDRESS,
      RT_RW: s.RT_RW,
      DESA_KELURAHAN: s.VILLAGE,
      KECAMATAN: s.DISTRICT,
      KABUPATEN_KOTA: s.REGENCY,
      PROVINSI: s.PROVINCE,
      KEDATANGAN: kedatanganISO ? formatDateDDMMYYYY(kedatanganISO) : s.KEDATANGAN,
      NAMA_AYAH: s.FATHER_NAME,
      NAMA_IBU: s.MOTHER_NAME,
      NAMA_WALI: s.WALI_NAME,
      HUBUNGAN_WALI: s.WALI_RELATION,
      ALAMAT_WALI: s.WALI_ADDRESS,
      NO_HP: s.PHONE,
      STATUS: s.STATUS,
      TANGGAL_STATUS: formatDateDDMMYYYY(s.STATUS_DATE),
      MASA_BELAJAR: masa.label,
    };
  });

  const ws = XLSX.utils.json_to_sheet(rows, { header: exportHeaders });
  ws['!cols'] = exportHeaders.map(() => ({ wch: 20 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data_Siswa');
  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

export function exportSubjectsToExcel(
  subjects: Subject[],
  fileName = 'Data_Mapel_eRapor.xlsx'
) {
  const headers = [
    'URUT',
    'KODE',
    'NAMA_INDONESIA',
    'NAMA_ARAB',
    'JENJANG',
    'KELOMPOK',
    'STATUS',
  ];
  const rows = subjects.map((sub) => ({
    URUT: sub.DISPLAY_ORDER,
    KODE: sub.CODE || '',
    NAMA_INDONESIA: sub.SUBJECT_NAME,
    NAMA_ARAB: sub.SUBJECT_NAME_ARAB,
    JENJANG: sub.LEVEL,
    KELOMPOK: sub.GROUP_NAME || '',
    STATUS: sub.ACTIVE ? 'Aktif' : 'Nonaktif',
  }));

  const ws = XLSX.utils.json_to_sheet(rows, { header: headers });
  ws['!cols'] = [
    { wch: 8 },
    { wch: 14 },
    { wch: 28 },
    { wch: 28 },
    { wch: 22 },
    { wch: 22 },
    { wch: 12 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data_Mapel');
  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

export interface ImportedStudentRow {
  NIS: string;
  NISN: string;
  NIK: string;
  KK_NUMBER: string;
  NAME: string;
  GENDER: Gender | '';
  BIRTH_PLACE: string;
  BIRTH_DATE: string;
  RELIGION: string;
  CLASS_NAME: string;
  ADDRESS: string;
  RT_RW: string;
  VILLAGE: string;
  DISTRICT: string;
  REGENCY: string;
  PROVINCE: string;
  KEDATANGAN: string;
  FATHER_NAME: string;
  MOTHER_NAME: string;
  WALI_NAME: string;
  WALI_RELATION: string;
  WALI_ADDRESS: string;
  PHONE: string;
  STATUS: StudentStatus | '';
  STATUS_DATE: string;
}

function normalizeHeaderKey(key: string): string {
  return String(key || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

const KNOWN_HEADER_ALIASES = new Set([
  'NIS',
  'NISN',
  'NIK',
  'NOKK',
  'NOMORKK',
  'KK',
  'KKNUMBER',
  'NAMALENGKAP',
  'NAMA',
  'NAME',
  'NAMASISWA',
  'NAMASANTRI',
  'JK',
  'JENISKELAMIN',
  'LP',
  'GENDER',
  'TEMPATLAHIR',
  'BIRTHPLACE',
  'TMPLAHIR',
  'TANGGALLAHIR',
  'TGLLAHIR',
  'BIRTHDATE',
  'TTL',
  'AGAMA',
  'KELAS',
  'CLASSNAME',
  'NAMAKELAS',
  'ALAMAT',
  'DESA',
  'KELURAHAN',
  'DESAKELURAHAN',
  'KECAMATAN',
  'KABUPATEN',
  'KOTA',
  'KABUPATENKOTA',
  'PROVINSI',
  'NAMAAYAH',
  'AYAH',
  'NAMAIBU',
  'IBU',
  'NAMAWALI',
  'WALI',
  'NOHP',
  'HP',
  'STATUS',
]);

export async function parseStudentsExcelFile(file: File): Promise<ImportedStudentRow[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheetName =
    wb.SheetNames.find((sn) => {
      const sheet = wb.Sheets[sn];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
      return rows.some((row) => Array.isArray(row) && row.some((c) => cleanExcelString(c) !== ''));
    }) || wb.SheetNames[0];
  if (!sheetName) return [];

  const ws = wb.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
  if (matrix.length === 0) return [];

  // Auto-detect header row within top 15 rows (handles title banners above header row)
  let headerRowIdx = 0;
  let bestScore = -1;
  const maxScan = Math.min(matrix.length, 15);
  for (let i = 0; i < maxScan; i++) {
    const row = matrix[i];
    if (!Array.isArray(row)) continue;
    let score = 0;
    for (const cell of row) {
      const norm = normalizeHeaderKey(String(cell ?? ''));
      if (norm && KNOWN_HEADER_ALIASES.has(norm)) score++;
    }
    if (score > bestScore) {
      bestScore = score;
      headerRowIdx = i;
    }
  }

  const rawHeaders = (matrix[headerRowIdx] || []).map((h) => String(h ?? '').trim());
  const normalizedHeaders = rawHeaders.map(normalizeHeaderKey);

  const dataRows: Record<string, unknown>[] = [];
  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const rowArr = matrix[r];
    if (!Array.isArray(rowArr)) continue;
    const obj: Record<string, unknown> = {};
    let hasValue = false;
    for (let c = 0; c < rawHeaders.length; c++) {
      const normKey = normalizedHeaders[c];
      if (!normKey) continue;
      const val = rowArr[c] ?? '';
      if (cleanExcelString(val) !== '') hasValue = true;
      if (obj[normKey] === undefined || obj[normKey] === '') {
        obj[normKey] = val;
      }
    }
    if (hasValue) dataRows.push(obj);
  }

  const getField = (row: Record<string, unknown>, keys: string[]): unknown => {
    for (const k of keys) {
      const norm = normalizeHeaderKey(k);
      if (row[norm] !== undefined && cleanExcelString(row[norm]) !== '') return row[norm];
    }
    return '';
  };

  return dataRows
    .map((r) => {
      const name = toTitleCase(
        cleanExcelString(
          getField(r, [
            'NAMA_LENGKAP',
            'NAMA LENGKAP',
            'NAMA',
            'NAME',
            'NAMA_SISWA',
            'NAMA SISWA',
            'NAMA_SANTRI',
            'NAMA_PESERTA_DIDIK',
          ])
        )
      );
      const nis = cleanIdentityDigits(getField(r, ['NIS', 'NO_INDUK', 'NOMOR_INDUK']));
      const nisn = cleanIdentityDigits(getField(r, ['NISN']));
      const nik = cleanIdentityDigits(getField(r, ['NIK', 'NO_NIK', 'NOMOR_NIK', 'NO_KTP']));
      const kk = cleanIdentityDigits(
        getField(r, [
          'NO_KK',
          'NOMOR_KK',
          'NOMOR KK',
          'KK_NUMBER',
          'NO KK',
          'KK',
          'NO_KARTU_KELUARGA',
          'NOMOR_KARTU_KELUARGA',
        ])
      );

      let birthPlace = toTitleCase(
        cleanExcelString(getField(r, ['TEMPAT_LAHIR', 'TEMPAT LAHIR', 'BIRTH_PLACE', 'TMP_LAHIR']))
      );
      let birthDate = normalizeDateToISO(
        getField(r, ['TANGGAL_LAHIR', 'TANGGAL LAHIR', 'BIRTH_DATE', 'TGL_LAHIR'])
      );
      const ttlRaw = cleanExcelString(getField(r, ['TTL', 'TEMPAT_TANGGAL_LAHIR']));
      if (ttlRaw && (!birthPlace || !birthDate)) {
        const parts = ttlRaw.split(',');
        if (parts.length >= 2) {
          if (!birthPlace) birthPlace = toTitleCase(parts[0]);
          if (!birthDate) birthDate = normalizeDateToISO(parts.slice(1).join(','));
        } else if (!birthDate) {
          birthDate = normalizeDateToISO(ttlRaw);
        }
      }

      const kedRaw = getField(r, [
        'KEDATANGAN',
        'TANGGAL_MASUK',
        'TGL_MASUK',
        'TANGGAL_KEDATANGAN',
        'TGL_KEDATANGAN',
      ]);

      return {
        NIS: nis,
        NISN: nisn,
        NIK: nik,
        KK_NUMBER: kk,
        NAME: name,
        GENDER: normalizeOptionalGender(
          getField(r, ['JK', 'J/K', 'GENDER', 'JENIS_KELAMIN', 'JENIS KELAMIN', 'L/P', 'KELAMIN'])
        ),
        BIRTH_PLACE: birthPlace,
        BIRTH_DATE: birthDate,
        RELIGION: toTitleCase(cleanExcelString(getField(r, ['AGAMA', 'RELIGION']))),
        CLASS_NAME: cleanExcelString(
          getField(r, ['KELAS', 'CLASS_NAME', 'NAMA_KELAS', 'ROMBEL'])
        ),
        ADDRESS: cleanExcelString(getField(r, ['ALAMAT', 'ADDRESS', 'ALAMAT_JALAN', 'ALAMAT_LENGKAP'])),
        RT_RW: cleanExcelString(getField(r, ['RT_RW', 'RT/RW'])),
        VILLAGE: toTitleCase(
          cleanExcelString(
            getField(r, ['DESA_KELURAHAN', 'DESA/KELURAHAN', 'DESA', 'KELURAHAN', 'VILLAGE'])
          )
        ),
        DISTRICT: toTitleCase(cleanExcelString(getField(r, ['KECAMATAN', 'DISTRICT', 'KEC']))),
        REGENCY: toTitleCase(
          cleanExcelString(
            getField(r, ['KABUPATEN_KOTA', 'KABUPATEN/KOTA', 'KABUPATEN', 'KOTA', 'KAB_KOTA', 'REGENCY'])
          )
        ),
        PROVINCE: toTitleCase(
          cleanExcelString(getField(r, ['PROVINSI', 'PROVINCE', 'PROPINSI', 'PROV']))
        ),
        KEDATANGAN: normalizeDateToISO(kedRaw) || cleanExcelString(kedRaw),
        FATHER_NAME: toTitleCase(
          cleanExcelString(getField(r, ['NAMA_AYAH', 'NAMA AYAH', 'FATHER_NAME', 'AYAH', 'AYAH_KANDUNG']))
        ),
        MOTHER_NAME: toTitleCase(
          cleanExcelString(getField(r, ['NAMA_IBU', 'NAMA IBU', 'MOTHER_NAME', 'IBU', 'IBU_KANDUNG']))
        ),
        WALI_NAME: toTitleCase(
          cleanHumanTextValue(getField(r, ['NAMA_WALI', 'NAMA WALI', 'WALI_NAME', 'WALI']))
        ),
        WALI_RELATION: toTitleCase(
          cleanHumanTextValue(getField(r, ['HUBUNGAN_WALI', 'HUBUNGAN WALI', 'WALI_RELATION']))
        ),
        WALI_ADDRESS: cleanHumanTextValue(
          getField(r, ['ALAMAT_WALI', 'ALAMAT WALI', 'WALI_ADDRESS'])
        ),
        PHONE: cleanIdentityDigits(
          getField(r, ['NO_HP', 'NO HP', 'NOMOR_HP', 'PHONE', 'HP', 'TELP', 'NO_TELP', 'WA'])
        ),
        STATUS: normalizeOptionalStatus(getField(r, ['STATUS', 'STATUS_SISWA'])),
        STATUS_DATE: normalizeDateToISO(
          getField(r, ['TANGGAL_STATUS', 'TANGGAL STATUS', 'STATUS_DATE', 'TGL_STATUS'])
        ),
      };
    })
    .filter((row) => Boolean(row.NAME || row.NIS || row.NISN || row.NIK));
}

export function exportRecapToExcel(params: {
  fileName: string;
  className: string;
  semester: 1 | 2;
  academicYear: string;
  subjects: Subject[];
  rows: Array<{
    no: number;
    nis: string;
    nisn: string;
    name: string;
    gender: Gender;
    subjectScores: Record<string, number | null>;
    tahfidzScore: number | null;
    total: number;
    average: number;
    rank: number;
    predicate: string;
    promotion: string;
  }>;
}) {
  const sheetRows = params.rows.map((r) => {
    const base: Record<string, string | number> = {
      No: r.no,
      NIS: r.nis,
      NISN: r.nisn,
      'Nama Siswa': r.name,
      JK: r.gender,
    };
    params.subjects.forEach((sub) => {
      base[sub.SUBJECT_NAME] = r.subjectScores[sub.SUBJECT_ID] ?? '';
    });
    base['Tahfidz'] = r.tahfidzScore ?? '';
    base['Total Nilai'] = r.total;
    base['Rata-rata'] = r.average;
    base['Peringkat'] = r.rank;
    base['Predikat'] = r.predicate;
    base['Keterangan'] = r.promotion;
    return base;
  });

  const ws = XLSX.utils.json_to_sheet(sheetRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Rekapitulasi');
  XLSX.writeFile(wb, `${params.fileName}.xlsx`);
}

export function exportTranscriptToExcel(params: {
  fileName: string;
  studentName: string;
  nisn: string;
  periods: Array<{ label: string }>;
  rows: Array<{
    no: number;
    subjectName: string;
    scores: Array<number | null>;
    average: number | null;
  }>;
  tahfidzRow?: {
    label: string;
    scores: Array<number | null>;
    average: number | null;
  };
  cumulativeAverage: number;
  classHistory?: Array<{
    no: number;
    academicYear: string;
    level: string;
    className: string;
    homeroomTeacher: string;
    statusLabel: string;
  }>;
  sheetName?: string;
}) {
  const sheetRows = params.rows.map((r) => {
    const obj: Record<string, string | number> = {
      No: r.no,
      'Mata Pelajaran': r.subjectName.toUpperCase(),
      'Rata-rata': r.average ?? '',
    };
    params.periods.forEach((p, idx) => {
      obj[p.label] = r.scores[idx] ?? '';
    });
    return obj;
  });
  if (params.tahfidzRow) {
    const tObj: Record<string, string | number> = {
      No: params.rows.length + 1,
      'Mata Pelajaran': params.tahfidzRow.label,
      'Rata-rata': params.tahfidzRow.average ?? '',
    };
    params.periods.forEach((p, idx) => {
      tObj[p.label] = params.tahfidzRow?.scores[idx] ?? '';
    });
    sheetRows.push(tObj);
  }
  sheetRows.push({
    No: '',
    'Mata Pelajaran': 'Rata-rata Kumulatif',
    'Rata-rata': params.cumulativeAverage,
  });

  const ws = XLSX.utils.json_to_sheet(sheetRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, params.sheetName || 'Transkrip_Nilai');
  if (params.classHistory && params.classHistory.length > 0) {
    const historyRows = params.classHistory.map((h) => ({
      No: h.no,
      'Tahun Ajaran': h.academicYear,
      Jenjang: h.level,
      Kelas: h.className,
    }));
    const hWs = XLSX.utils.json_to_sheet(historyRows);
    XLSX.utils.book_append_sheet(wb, hWs, 'Riwayat_Kelas');
  }
  XLSX.writeFile(wb, `${params.fileName}.xlsx`);
}

const TEACHER_EXPORT_HEADERS = [
  'NIP_NIY',
  'NIK',
  'NUPTK',
  'NO_KK',
  'GELAR_DEPAN',
  'NAMA_GURU',
  'GELAR_BELAKANG',
  'JK',
  'TEMPAT_LAHIR',
  'TANGGAL_LAHIR',
  'ALAMAT_LENGKAP',
  'KECAMATAN',
  'KABUPATEN_KOTA',
  'NO_HP_WA',
  'EMAIL',
  'MEDSOS',
  'NAMA_ISTRI',
  'JUMLAH_ANAK',
  'NAMA_ANAK',
  'STATUS_KEPEGAWAIAN',
  'PANGKAT_GOLONGAN',
  'JABATAN_STRUKTURAL',
  'STATUS_PROGRAM',
  'DOMISILI',
  'PENDIDIKAN_TERAKHIR',
  'PT_SEKOLAH_ASAL',
  'PROGRAM_STUDI',
  'PENDIDIKAN_LAINNYA',
  'TAHUN_MULAI_MENGAJAR',
  'STATUS_GURU',
];

export interface ImportedTeacherRow {
  NIP: string;
  NIK: string;
  NUPTK: string;
  KK_NUMBER: string;
  FRONT_TITLE: string;
  NAME: string;
  BACK_TITLE: string;
  GENDER: Gender | '';
  BIRTH_PLACE: string;
  BIRTH_DATE: string;
  ADDRESS: string;
  DISTRICT: string;
  REGENCY: string;
  PHONE: string;
  EMAIL: string;
  SOCIAL_MEDIA: string;
  SPOUSE_NAME: string;
  CHILDREN_COUNT: string;
  CHILDREN_NAMES: string;
  EMPLOYMENT_STATUS: TeacherEmploymentStatus;
  RANK_GRADE: string;
  STRUCTURAL_POSITION: string;
  PROGRAM_STATUS: TeacherProgramStatus;
  DOMICILE: TeacherDomicile;
  LAST_EDUCATION: string;
  INSTITUTION: string;
  STUDY_PROGRAM: string;
  OTHER_EDUCATION: string;
  START_YEAR: string;
  STATUS: TeacherStatus;
}

export function downloadTeacherTemplate() {
  const rows = [
    {
      NIP_NIY: "'198501012010011001",
      NIK: "'3302011505850001",
      NUPTK: "'1234567890123456",
      NO_KK: "'3302011505850099",
      GELAR_DEPAN: 'Ust.',
      NAMA_GURU: 'Ahmad Hidayat',
      GELAR_BELAKANG: 'S.Pd.I',
      JK: 'L',
      TEMPAT_LAHIR: 'Banyumas',
      TANGGAL_LAHIR: '15/05/1985',
      ALAMAT_LENGKAP: 'Jl. Pesantren No. 5, Purwokerto Selatan, Kabupaten Banyumas',
      KECAMATAN: 'Purwokerto Selatan',
      KABUPATEN_KOTA: 'Kabupaten Banyumas',
      NO_HP_WA: "'081234567890",
      EMAIL: 'ahmad@pesantren.sch.id',
      MEDSOS: '@ust.ahmad',
      NAMA_ISTRI: 'Siti Aminah',
      JUMLAH_ANAK: '2',
      NAMA_ANAK: '1. Muhammad Ali, 2. Aisyah Zahra',
      STATUS_KEPEGAWAIAN: 'GTY',
      PANGKAT_GOLONGAN: 'Penata / IIIc',
      JABATAN_STRUKTURAL: 'Wali Kelas',
      STATUS_PROGRAM: 'MT',
      DOMISILI: 'MUKIM',
      PENDIDIKAN_TERAKHIR: 'S1',
      PT_SEKOLAH_ASAL: 'UIN Prof. KH. Saifuddin Zuhri',
      PROGRAM_STUDI: 'Pendidikan Agama Islam',
      PENDIDIKAN_LAINNYA: "Ponpes Al-Hidayah (2003-2009), Ma'had Aly",
      TAHUN_MULAI_MENGAJAR: '2012',
      STATUS_GURU: 'AKTIF',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(rows, { header: TEACHER_EXPORT_HEADERS });
  ws['!cols'] = TEACHER_EXPORT_HEADERS.map(() => ({ wch: 22 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template_Guru');
  XLSX.writeFile(wb, 'Template_Impor_Data_Guru_eRapor.xlsx');
}

export function exportTeachersToExcel(
  teachers: Teacher[],
  fileName = 'Data_Guru_eRapor.xlsx'
) {
  const rows = teachers.map((t) => ({
    NIP_NIY: t.NIP,
    NIK: t.NIK,
    NUPTK: t.NUPTK,
    NO_KK: t.KK_NUMBER || '',
    GELAR_DEPAN: t.FRONT_TITLE,
    NAMA_GURU: t.NAME,
    GELAR_BELAKANG: t.BACK_TITLE,
    JK: t.GENDER,
    TEMPAT_LAHIR: t.BIRTH_PLACE,
    TANGGAL_LAHIR: formatDateDDMMYYYY(t.BIRTH_DATE),
    ALAMAT_LENGKAP: t.ADDRESS,
    KECAMATAN: t.DISTRICT || '',
    KABUPATEN_KOTA: t.REGENCY || '',
    NO_HP_WA: t.PHONE,
    EMAIL: t.EMAIL,
    MEDSOS: t.SOCIAL_MEDIA,
    NAMA_ISTRI: t.SPOUSE_NAME || '',
    JUMLAH_ANAK: t.CHILDREN_COUNT || '',
    NAMA_ANAK: t.CHILDREN_NAMES || '',
    STATUS_KEPEGAWAIAN: t.EMPLOYMENT_STATUS,
    PANGKAT_GOLONGAN: t.RANK_GRADE,
    JABATAN_STRUKTURAL: t.STRUCTURAL_POSITION,
    STATUS_PROGRAM: t.PROGRAM_STATUS,
    DOMISILI: t.DOMICILE,
    PENDIDIKAN_TERAKHIR: t.LAST_EDUCATION,
    PT_SEKOLAH_ASAL: t.INSTITUTION,
    PROGRAM_STUDI: t.STUDY_PROGRAM,
    PENDIDIKAN_LAINNYA: t.OTHER_EDUCATION,
    TAHUN_MULAI_MENGAJAR: t.START_YEAR,
    STATUS_GURU: t.STATUS,
  }));

  const ws = XLSX.utils.json_to_sheet(rows, { header: TEACHER_EXPORT_HEADERS });
  ws['!cols'] = TEACHER_EXPORT_HEADERS.map(() => ({ wch: 22 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data_Guru');
  XLSX.writeFile(wb, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

function normalizeTeacherEmpExcel(val: unknown): TeacherEmploymentStatus {
  const s = cleanExcelString(val).toUpperCase();
  if (s === 'PNS') return 'PNS';
  if (s === 'PPPK' || s === 'P3K') return 'PPPK';
  if (s === 'GTY') return 'GTY';
  if (s === 'GTT') return 'GTT';
  return 'Honorer';
}

function normalizeTeacherProgramExcel(val: unknown): TeacherProgramStatus {
  const s = cleanExcelString(val).toUpperCase();
  if (s === 'M' || s === 'MUADALAH') return 'M';
  if (s === 'T' || s === 'TAHFIDZ') return 'T';
  if (s === 'MT' || s === 'TM' || s === 'M+T') return 'MT';
  return '';
}

function normalizeTeacherDomicileExcel(val: unknown): TeacherDomicile {
  const s = cleanExcelString(val).toUpperCase().replace(/[\s_-]+/g, '');
  if (s === 'NONMUKIM' || s === 'TIDAKMUKIM' || s === 'LUAR') return 'NONMUKIM';
  return 'MUKIM';
}

function normalizeTeacherStatusExcel(val: unknown): TeacherStatus {
  const s = cleanExcelString(val).toUpperCase();
  if (s === 'NONAKTIF' || s === 'NON AKTIF' || s === 'NON-AKTIF' || s === 'TIDAK AKTIF') {
    return 'NONAKTIF';
  }
  return 'AKTIF';
}

const TEACHER_HEADER_ALIASES = new Set([
  'NIP', 'NIY', 'NIPNIY', 'NIK', 'NOKTP', 'NUPTK', 'NOKK', 'KKNUMBER', 'NAMAGURU', 'NAMA', 'NAMALENGKAP', 'NAME',
  'GELARDEPAN', 'FRONTTITLE', 'GELARBELAKANG', 'BACKTITLE', 'JK', 'JENISKELAMIN', 'GENDER',
  'TEMPATLAHIR', 'TMPLAHIR', 'BIRTHPLACE', 'TANGGALLAHIR', 'TGLLAHIR', 'BIRTHDATE',
  'ALAMAT', 'ALAMATLENGKAP', 'ADDRESS', 'KECAMATAN', 'DISTRICT', 'KABUPATEN', 'KABUPATENKOTA', 'KOTA', 'REGENCY',
  'NOHP', 'NOHPWA', 'NOWA', 'HP', 'WA', 'PHONE', 'EMAIL', 'MEDSOS', 'SOCIALMEDIA',
  'NAMAISTRI', 'SPOUSENAME', 'ISTRI', 'JUMLAHANAK', 'CHILDRENCOUNT', 'NAMAANAK', 'CHILDRENNAMES',
  'STATUSKEPEGAWAIAN', 'KEPEGAWAIAN', 'EMPLOYMENTSTATUS', 'PANGKATGOLONGAN', 'RANKGRADE',
  'JABATANSTRUKTURAL', 'JABATAN', 'STRUCTURALPOSITION', 'STATUSPROGRAM', 'STATUSMT', 'PROGRAMSTATUS',
  'DOMISILI', 'DOMICILE', 'PENDIDIKANTERAKHIR', 'PENDIDIKAN', 'LASTEDUCATION',
  'PTSEKOLAHASAL', 'INSTITUTION', 'PROGRAMSTUDI', 'PRODI', 'STUDYPROGRAM',
  'PENDIDIKANLAINNYA', 'OTHEREDUCATION', 'TAHUNMULAIMENGAJAR', 'TAHUNMULAI', 'STARTYEAR',
  'STATUSGURU', 'STATUS',
]);

export async function parseTeachersExcelFile(file: File): Promise<ImportedTeacherRow[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheetName =
    wb.SheetNames.find((sn) => {
      const sheet = wb.Sheets[sn];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
      return rows.some((row) => Array.isArray(row) && row.some((c) => cleanExcelString(c) !== ''));
    }) || wb.SheetNames[0];
  if (!sheetName) return [];

  const ws = wb.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
  if (matrix.length === 0) return [];

  let headerRowIdx = 0;
  let bestScore = -1;
  const maxScan = Math.min(matrix.length, 15);
  for (let i = 0; i < maxScan; i++) {
    const row = matrix[i];
    if (!Array.isArray(row)) continue;
    let score = 0;
    for (const cell of row) {
      const norm = normalizeHeaderKey(String(cell ?? ''));
      if (norm && TEACHER_HEADER_ALIASES.has(norm)) score++;
    }
    if (score > bestScore) {
      bestScore = score;
      headerRowIdx = i;
    }
  }

  const rawHeaders = (matrix[headerRowIdx] || []).map((h) => String(h ?? '').trim());
  const normalizedHeaders = rawHeaders.map(normalizeHeaderKey);
  const dataRows: Record<string, unknown>[] = [];
  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const rowArr = matrix[r];
    if (!Array.isArray(rowArr)) continue;
    const obj: Record<string, unknown> = {};
    let hasValue = false;
    for (let c = 0; c < rawHeaders.length; c++) {
      const normKey = normalizedHeaders[c];
      if (!normKey) continue;
      const val = rowArr[c] ?? '';
      if (cleanExcelString(val) !== '') hasValue = true;
      if (obj[normKey] === undefined || obj[normKey] === '') {
        obj[normKey] = val;
      }
    }
    if (hasValue) dataRows.push(obj);
  }

  const pickVal = (obj: Record<string, unknown>, keys: string[]): unknown => {
    for (const k of keys) {
      if (obj[k] !== undefined && cleanExcelString(obj[k]) !== '') return obj[k];
    }
    return '';
  };

  return dataRows
    .map((n) => ({
      NIP: cleanIdentityDigits(pickVal(n, ['NIPNIY', 'NIP', 'NIY'])),
      NIK: cleanIdentityDigits(pickVal(n, ['NIK', 'NOKTP'])),
      NUPTK: cleanIdentityDigits(pickVal(n, ['NUPTK'])),
      KK_NUMBER: cleanIdentityDigits(pickVal(n, ['NOKK', 'KKNUMBER', 'KK'])),
      FRONT_TITLE: cleanExcelString(pickVal(n, ['GELARDEPAN', 'FRONTTITLE'])),
      NAME: toTitleCase(String(pickVal(n, ['NAMAGURU', 'NAMALENGKAP', 'NAMA', 'NAME']))),
      BACK_TITLE: cleanExcelString(pickVal(n, ['GELARBELAKANG', 'BACKTITLE'])),
      GENDER: normalizeOptionalGender(pickVal(n, ['JK', 'JENISKELAMIN', 'LP', 'GENDER'])),
      BIRTH_PLACE: toTitleCase(String(pickVal(n, ['TEMPATLAHIR', 'TMPLAHIR', 'BIRTHPLACE']))),
      BIRTH_DATE: normalizeDateToISO(pickVal(n, ['TANGGALLAHIR', 'TGLLAHIR', 'BIRTHDATE'])),
      ADDRESS: cleanExcelString(pickVal(n, ['ALAMATLENGKAP', 'ALAMAT', 'ADDRESS'])),
      DISTRICT: cleanExcelString(pickVal(n, ['KECAMATAN', 'DISTRICT'])),
      REGENCY: cleanExcelString(pickVal(n, ['KABUPATENKOTA', 'KABUPATEN', 'KOTA', 'REGENCY'])),
      PHONE: cleanIdentityDigits(pickVal(n, ['NOHPWA', 'NOHP', 'NOWA', 'HP', 'TELEPON', 'PHONE'])),
      EMAIL: cleanExcelString(pickVal(n, ['EMAIL', 'SUREL'])),
      SOCIAL_MEDIA: cleanExcelString(pickVal(n, ['MEDSOS', 'SOCIALMEDIA', 'SOSIALMEDIA'])),
      SPOUSE_NAME: toTitleCase(String(pickVal(n, ['NAMAISTRI', 'ISTRI', 'SPOUSENAME']))),
      CHILDREN_COUNT: cleanExcelString(pickVal(n, ['JUMLAHANAK', 'CHILDRENCOUNT'])),
      CHILDREN_NAMES: cleanExcelString(pickVal(n, ['NAMAANAK', 'CHILDRENNAMES'])),
      EMPLOYMENT_STATUS: normalizeTeacherEmpExcel(pickVal(n, ['STATUSKEPEGAWAIAN', 'KEPEGAWAIAN', 'EMPLOYMENTSTATUS'])),
      RANK_GRADE: cleanExcelString(pickVal(n, ['PANGKATGOLONGAN', 'PANGKAT', 'GOLONGAN', 'RANKGRADE'])),
      STRUCTURAL_POSITION: cleanExcelString(pickVal(n, ['JABATANSTRUKTURAL', 'JABATAN', 'STRUCTURALPOSITION'])),
      PROGRAM_STATUS: normalizeTeacherProgramExcel(pickVal(n, ['STATUSPROGRAM', 'STATUSMT', 'PROGRAM', 'PROGRAMSTATUS'])),
      DOMICILE: normalizeTeacherDomicileExcel(pickVal(n, ['DOMISILI', 'DOMICILE'])),
      LAST_EDUCATION: cleanExcelString(pickVal(n, ['PENDIDIKANTERAKHIR', 'PENDIDIKAN', 'LASTEDUCATION'])),
      INSTITUTION: cleanExcelString(pickVal(n, ['PTSEKOLAHASAL', 'ASALPT', 'PERGURUANTINGGI', 'SEKOLAHASAL', 'INSTITUTION'])),
      STUDY_PROGRAM: cleanExcelString(pickVal(n, ['PROGRAMSTUDI', 'PRODI', 'JURUSAN', 'STUDYPROGRAM'])),
      OTHER_EDUCATION: cleanExcelString(pickVal(n, ['PENDIDIKANLAINNYA', 'PESANTREN', 'OTHEREDUCATION'])),
      START_YEAR: cleanExcelString(pickVal(n, ['TAHUNMULAIMENGAJAR', 'TAHUNMULAI', 'STARTYEAR'])),
      STATUS: normalizeTeacherStatusExcel(pickVal(n, ['STATUSGURU', 'STATUS'])),
    }))
    .filter((t) => Boolean(t.NAME) || Boolean(t.NIP) || Boolean(t.NIK));
}

export function exportFullDatabaseWorkbook(db: ERaporDatabase) {
  const wb = XLSX.utils.book_new();

  const settingsRows = Object.entries(db.SETTINGS).map(([KEY, VAL]) => ({
    KEY,
    VALUE: typeof VAL === 'object' ? JSON.stringify(VAL) : String(VAL ?? ''),
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(settingsRows), 'SETTINGS');

  const tableEntries: Array<[string, Record<string, unknown>[]]> = [
    ['ACADEMIC_YEARS', db.ACADEMIC_YEARS as unknown as Record<string, unknown>[]],
    ['USERS', db.USERS as unknown as Record<string, unknown>[]],
    ['CLASSES', sortClasses(db.CLASSES) as unknown as Record<string, unknown>[]],
    ['data_guru', (db.TEACHERS || []) as unknown as Record<string, unknown>[]],
    ['STUDENTS', db.STUDENTS as unknown as Record<string, unknown>[]],
    ['ENROLLMENTS', db.ENROLLMENTS as unknown as Record<string, unknown>[]],
    ['SUBJECTS', db.SUBJECTS as unknown as Record<string, unknown>[]],
    ['SCORES', db.SCORES as unknown as Record<string, unknown>[]],
    ['RECAP', db.RECAP as unknown as Record<string, unknown>[]],
    ['EXTRACURRICULAR', db.EXTRACURRICULAR as unknown as Record<string, unknown>[]],
    ['TEACHER_NOTES', db.TEACHER_NOTES as unknown as Record<string, unknown>[]],
    ['REPORT_FILES', db.REPORT_FILES as unknown as Record<string, unknown>[]],
    ['AUDIT_LOGS', db.AUDIT_LOGS as unknown as Record<string, unknown>[]],
  ];

  tableEntries.forEach(([name, rows]) => {
    const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{}]);
    XLSX.utils.book_append_sheet(wb, ws, name);
  });

  const dateTag = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `eRapor_Database_${dateTag}.xlsx`);
}

export async function parseFullDatabaseWorkbook(file: File): Promise<Record<string, unknown[]>> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const result: Record<string, unknown[]> = {};
  wb.SheetNames.forEach((name) => {
    const ws = wb.Sheets[name];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
    result[name] = rows.filter((r) => Object.keys(r).some((k) => r[k] !== ''));
  });
  return result;
}
