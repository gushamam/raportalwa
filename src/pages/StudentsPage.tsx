import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Award,
  BarChart3,
  Briefcase,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  Eye,
  FileText,
  GraduationCap,
  HeartHandshake,
  Landmark,
  Loader2,
  Pencil,
  Plus,
  Printer,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
  User,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { DateInputDDMMYYYY } from '../components/DateInputDDMMYYYY';
import { DynamicTabs } from '../components/DynamicTabs';
import { ExcelIcon } from '../components/ExcelIcon';
import { SortableTh } from '../components/SortableTh';
import { SpotlightCard } from '../components/SpotlightCard';
import { TabContentReveal } from '../components/TabContentReveal';
import type {
  ERaporDatabase,
  Gender,
  KkExtractedData,
  KkFamilyMember,
  PublicUser,
  SchoolClass,
  Student,
  StudentAchievementItem,
  StudentStatus,
  WaliMode,
} from '../types';
import { apiFetch, extractReadableErrorMessage } from '../utils/api';
import { compareAcademicYears, formatDateDDMMYYYY, normalizeDateToISO } from '../utils/date';
import {
  downloadStudentTemplate,
  exportStudentsToExcel,
  parseStudentsExcelFile,
} from '../utils/excel';
import { SortState, getClassSortKey, sortClasses, sortRows, toggleSort } from '../utils/sort';
import {
  cleanHumanTextValue,
  findStudentIdentityConflicts,
  getEnrollmentInactiveTransition,
  getInactiveReasonLabel,
  isInactivePromotion,
  normalizeStudentWaliFields,
  normalizeValidKkNumber,
  normParentName,
  resolveStudentEntryYear,
  resolveStudentsForYear,
  stripDeceasedSuffix,
} from '../utils/students';
import { toProperCase } from '../utils/text';

type StudentSortKey =
  | 'nisn'
  | 'name'
  | 'className'
  | 'birthDate'
  | 'region';

interface StudentsPageProps {
  db: Omit<ERaporDatabase, 'initialized'>;
  user: PublicUser;
  workingYear: string;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

interface VillageOption {
  code: string;
  name: string;
  type: string;
}

interface WilayahOption {
  code: string;
  name: string;
  type: string;
}

interface NikRegionInfo {
  valid: boolean;
  provinceCode?: string;
  regencyCode?: string;
  districtCode?: string;
  province: string;
  regency: string;
  district: string;
  villages: VillageOption[];
}

type AddressInputMode = 'NIK' | 'CASCADE';

function normalizeWilayahName(val?: string): string {
  return (val || '')
    .trim()
    .toLowerCase()
    .replace(/^daerah khusus ibukota\s+/i, 'dki ')
    .replace(/^daerah istimewa\s+/i, 'di ')
    .replace(/^(?:kabupaten|kab\.?|kota)\s+(?:administrasi\s+)?/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isSameWilayahName(a?: string, b?: string): boolean {
  const na = (a || '').trim().toLowerCase();
  const nb = (b || '').trim().toLowerCase();
  if (!na && !nb) return true;
  if (!na || !nb) return false;
  if (na === nb) return true;
  return normalizeWilayahName(na) === normalizeWilayahName(nb);
}

function findWilayahMatch<T extends { name: string }>(items: T[], targetName?: string): T | undefined {
  const target = (targetName || '').trim();
  if (!target) return undefined;
  const exact = items.find((item) => item.name.trim().toLowerCase() === target.toLowerCase());
  if (exact) return exact;
  const norm = normalizeWilayahName(target);
  if (!norm) return undefined;
  return items.find((item) => normalizeWilayahName(item.name) === norm);
}

const EDU_LEVEL_OPTIONS = [
  'Tidak Sekolah',
  'SD / MI / Sederajat',
  'SMP / MTs / Sederajat',
  'SMA / MA / SMK / Sederajat',
  'D1 / D2 / D3',
  'D4 / S1',
  'S2',
  'S3',
  'Lainnya',
];

const DEFAULT_ACHIEVEMENT_CATEGORIES = [
  "Al-Qur'an",
  'Dirosah Islam',
  'Bahasa',
  'Olahraga',
  'Umum',
];

const PARENT_JOB_SUGGESTIONS = [
  'Wiraswasta',
  'Pedagang',
  'Petani / Pekebun',
  'Guru / Ustadz / Dosen',
  'PNS / ASN',
  'Karyawan Swasta',
  'TNI / Polri',
  'Buruh Harian Lepas',
  'Ibu Rumah Tangga',
  'Tidak Bekerja',
];

const ISLAMIC_ORG_SUGGESTIONS = [
  'Nahdlatul Ulama (NU)',
  'Muhammadiyah',
  'Persatuan Islam (Persis)',
  'Al-Irsyad Al-Islamiyyah',
  'Salafi',
  'Hidayatullah',
  'Al-Khairaat',
  'Nahdlatul Wathan (NW)',
  'Perti',
  'Tarbiyah/IM',
  'Umum / Tidak Terafiliasi',
];

function canonicalizeLabel(raw: string, suggestions: string[]): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return '';
  const match = suggestions.find((s) => s.toLowerCase() === trimmed.toLowerCase());
  return match || trimmed;
}

const emptyStudentForm = (defaultClassId: string): Omit<Student, 'STUDENT_ID'> & { STUDENT_ID?: string } => ({
  NIS: '',
  NISN: '',
  NIK: '',
  KK_NUMBER: '',
  NAME: '',
  FATHER_NAME: '',
  MOTHER_NAME: '',
  FATHER_DECEASED: false,
  MOTHER_DECEASED: false,
  GENDER: 'L',
  BIRTH_PLACE: '',
  BIRTH_DATE: '',
  CHILD_ORDER: '',
  SIBLING_COUNT: '',
  RELIGION: 'Islam',
  CLASS_ID: defaultClassId,
  ADDRESS: '',
  RT_RW: '',
  VILLAGE: '',
  DISTRICT: '',
  REGENCY: '',
  PROVINCE: '',
  KEDATANGAN: new Date().toISOString().slice(0, 10),
  PARENT_NAME: '',
  WALI_MODE: 'AYAH',
  WALI_NAME: '',
  WALI_RELATION: 'Ayah Kandung',
  WALI_ADDRESS: '',
  WALI_SOURCE_KEY: '',
  PHOTO: '',
  PHONE: '',
  STATUS: 'AKTIF',
  STATUS_DATE: new Date().toISOString().slice(0, 10),
  ENTRY_YEAR: '',
  FATHER_NIK: '',
  MOTHER_NIK: '',
  FATHER_EDU_LEVEL: '',
  FATHER_EDU_SCHOOL: '',
  MOTHER_EDU_LEVEL: '',
  MOTHER_EDU_SCHOOL: '',
  FATHER_JOB: '',
  MOTHER_JOB: '',
  FATHER_INCOME: '',
  MOTHER_INCOME: '',
  FATHER_ISLAMIC_ORG: '',
  MOTHER_ISLAMIC_ORG: '',
  FATHER_NONFORMAL_EDU: '',
  MOTHER_NONFORMAL_EDU: '',
  KK_MEMBERS: [],
  PESANTREN_HISTORY: [],
  ACHIEVEMENTS: [],
  MEDICAL_HISTORY: [],
});

function isParentDeceased(name?: string, flag?: boolean): boolean {
  if (flag) return true;
  return /\b(?:alm\.?|almarhum(?:ah)?)\s*\)?$/i.test((name || '').trim());
}

function applyDeceasedSuffix(name: string, deceased?: boolean): string {
  const base = stripDeceasedSuffix(name);
  if (!base) return '';
  return deceased ? `${base} alm` : base;
}

function namesLikelyMatch(a?: string, b?: string): boolean {
  const na = normParentName(a).replace(/[.,']/g, '');
  const nb = normParentName(b).replace(/[.,']/g, '');
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length >= 4 && nb.length >= 4 && (na.includes(nb) || nb.includes(na))) return true;
  return false;
}

function mapKkEducationToLevel(rawEdu?: string): string {
  const s = (rawEdu || '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('tidak') && s.includes('sekolah')) return 'Tidak Sekolah';
  if (s.includes('belum sekolah')) return 'Tidak Sekolah';
  if (s.includes('sd') || /\bmi\b/.test(s)) return 'SD / MI / Sederajat';
  if (s.includes('sltp') || s.includes('smp') || s.includes('mts')) return 'SMP / MTs / Sederajat';
  if (s.includes('slta') || s.includes('sma') || s.includes('smk') || /\bma\b/.test(s)) {
    return 'SMA / MA / SMK / Sederajat';
  }
  if (
    s.includes('diploma iv') ||
    s.includes('strata i') ||
    /\bd4\b/.test(s) ||
    /\bs1\b/.test(s) ||
    s.includes('sarjana')
  ) {
    return 'D4 / S1';
  }
  if (s.includes('strata ii') || /\bs2\b/.test(s) || s.includes('magister')) return 'S2';
  if (s.includes('strata iii') || /\bs3\b/.test(s) || s.includes('doktor')) return 'S3';
  if (
    s.includes('diploma') ||
    s.includes('akademi') ||
    /\bd1\b|\bd2\b|\bd3\b/.test(s)
  ) {
    return 'D1 / D2 / D3';
  }
  return 'Lainnya';
}

function resolveKkMimeType(file: File): string {
  const raw = (file.type || '').trim().toLowerCase();
  if (raw === 'image/jpg') return 'image/jpeg';
  if (['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(raw)) {
    return raw;
  }
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.pdf')) return 'application/pdf';
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.webp')) return 'image/webp';
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg';
  return raw;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Gagal membaca file yang dipilih.'));
    reader.readAsDataURL(file);
  });
}

async function prepareKkPayload(
  file: File,
  mimeType: string
): Promise<{ base64Data: string; mimeType: string }> {
  const rawBase64 = await readFileAsBase64(file);
  if (mimeType === 'application/pdf' || file.size <= 700 * 1024) {
    return { base64Data: rawBase64, mimeType };
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 2048;
        let { width, height } = img;
        if (width <= maxDim && height <= maxDim && file.size <= 1.2 * 1024 * 1024) {
          resolve({ base64Data: rawBase64, mimeType });
          return;
        }
        const scale = Math.min(maxDim / width, maxDim / height, 1);
        const w = Math.max(1, Math.round(width * scale));
        const h = Math.max(1, Math.round(height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ base64Data: rawBase64, mimeType });
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
        const commaIdx = dataUrl.indexOf(',');
        const optimized = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
        if (optimized && optimized.length < rawBase64.length) {
          resolve({ base64Data: optimized, mimeType: 'image/jpeg' });
        } else {
          resolve({ base64Data: rawBase64, mimeType });
        }
      } catch {
        resolve({ base64Data: rawBase64, mimeType });
      }
    };
    img.onerror = () => resolve({ base64Data: rawBase64, mimeType });
    img.src = `data:${mimeType};base64,${rawBase64}`;
  });
}

function detectKkRoles(params: {
  members: KkFamilyMember[];
  currentNik?: string;
  currentName?: string;
  currentFatherName?: string;
  currentMotherName?: string;
  preferredStudentNo?: number | null;
}): {
  studentMember: KkFamilyMember | null;
  fatherMember: KkFamilyMember | null;
  motherMember: KkFamilyMember | null;
} {
  const { members, currentNik, currentName, currentFatherName, currentMotherName, preferredStudentNo } =
    params;
  if (members.length === 0) {
    return { studentMember: null, fatherMember: null, motherMember: null };
  }

  const cleanNik = (currentNik || '').replace(/\D/g, '');
  let studentMember: KkFamilyMember | null = null;
  if (preferredStudentNo != null) {
    studentMember = members.find((m) => m.no === preferredStudentNo) || null;
  }
  if (!studentMember && cleanNik.length === 16) {
    studentMember = members.find((m) => m.nik === cleanNik) || null;
  }
  if (!studentMember && currentName?.trim()) {
    studentMember = members.find((m) => namesLikelyMatch(m.nama_lengkap, currentName)) || null;
  }
  if (!studentMember && !currentName?.trim() && cleanNik.length !== 16) {
    const childRows = members.filter((m) => /anak/i.test(m.status_hubungan_keluarga));
    if (childRows.length === 1) {
      studentMember = childRows[0];
    }
  }

  let fatherMember: KkFamilyMember | null = null;
  if (studentMember?.nama_ayah) {
    fatherMember =
      members.find((m) => namesLikelyMatch(m.nama_lengkap, studentMember?.nama_ayah)) || null;
  }
  if (!fatherMember && currentFatherName?.trim()) {
    fatherMember =
      members.find((m) => namesLikelyMatch(m.nama_lengkap, currentFatherName)) || null;
  }
  if (!fatherMember) {
    fatherMember =
      members.find(
        (m) =>
          /suami/i.test(m.status_hubungan_keluarga) ||
          (/kepala\s+keluarga/i.test(m.status_hubungan_keluarga) &&
            !/perempuan/i.test(m.jenis_kelamin))
      ) || null;
  }

  let motherMember: KkFamilyMember | null = null;
  if (studentMember?.nama_ibu) {
    motherMember =
      members.find((m) => namesLikelyMatch(m.nama_lengkap, studentMember?.nama_ibu)) || null;
  }
  if (!motherMember && currentMotherName?.trim()) {
    motherMember =
      members.find((m) => namesLikelyMatch(m.nama_lengkap, currentMotherName)) || null;
  }
  if (!motherMember) {
    motherMember =
      members.find((m) => /istri/i.test(m.status_hubungan_keluarga)) ||
      members.find(
        (m) =>
          /kepala\s+keluarga/i.test(m.status_hubungan_keluarga) &&
          /perempuan/i.test(m.jenis_kelamin)
      ) ||
      null;
  }

  return { studentMember, fatherMember, motherMember };
}

async function compressPhotoToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 300;
        const maxH = 400;
        let w = img.width;
        let h = img.height;
        const scale = Math.min(maxW / w, maxH / h, 1);
        w = Math.round(w * scale);
        h = Math.round(h * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        let dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        if (dataUrl.length > 650000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.58);
        }
        resolve(dataUrl);
      };
      img.onerror = () => reject(new Error('Gagal membaca gambar'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Gagal membaca file'));
    reader.readAsDataURL(file);
  });
}

export const StudentsPage: React.FC<StudentsPageProps> = ({
  db,
  user,
  workingYear,
  searchValue,
  onSearchChange,
  onRefresh,
  onToast,
}) => {
  const isArchiveYear = workingYear !== db.SETTINGS.ACTIVE_YEAR;
  const isPublik = user.ROLE === 'PUBLIK';
  const canEdit = (user.ROLE === 'ADMIN' || user.ROLE === 'WALI_KELAS') && !isArchiveYear;
  const workingSemester = workingYear === db.SETTINGS.ACTIVE_YEAR ? db.SETTINGS.ACTIVE_SEMESTER : 2;

  const yearClasses = useMemo(
    () => sortClasses(db.CLASSES.filter((c) => c.ACADEMIC_YEAR === workingYear)),
    [db.CLASSES, workingYear]
  );

  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'AKTIF_SKORS' | StudentStatus>('AKTIF_SKORS');
  const [localSearch, setLocalSearch] = useState('');
  const search = searchValue !== undefined ? searchValue : localSearch;
  const setSearch = (next: string) => {
    if (onSearchChange) {
      onSearchChange(next);
    } else {
      setLocalSearch(next);
    }
  };
  const [sort, setSort] = useState<SortState<StudentSortKey>>({
    key: 'name',
    direction: 'asc',
  });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [modalOpen, setModalOpen] = useState(false);
  const [studentModalTab, setStudentModalTab] = useState<'biodata' | 'keluarga' | 'tambahan'>('biodata');
  const [form, setForm] = useState(() => emptyStudentForm(yearClasses[0]?.CLASS_ID || ''));
  const [editInactiveReason, setEditInactiveReason] = useState<string>('');
  const [villages, setVillages] = useState<VillageOption[]>([]);
  const [addressMode, setAddressMode] = useState<AddressInputMode>('NIK');
  const addressModeRef = useRef<AddressInputMode>('NIK');
  const [nikRegion, setNikRegion] = useState<NikRegionInfo | null>(null);
  const [provinceOptions, setProvinceOptions] = useState<WilayahOption[]>([]);
  const [regencyOptions, setRegencyOptions] = useState<WilayahOption[]>([]);
  const [districtOptions, setDistrictOptions] = useState<WilayahOption[]>([]);
  const [cascadeVillages, setCascadeVillages] = useState<VillageOption[]>([]);
  const [selectedProvinceCode, setSelectedProvinceCode] = useState('');
  const [selectedRegencyCode, setSelectedRegencyCode] = useState('');
  const [selectedDistrictCode, setSelectedDistrictCode] = useState('');
  const [loadingWilayah, setLoadingWilayah] = useState<{
    provinces?: boolean;
    regencies?: boolean;
    districts?: boolean;
    villages?: boolean;
  }>({});
  const wilayahCacheRef = useRef<Map<string, WilayahOption[]>>(new Map());
  const cascadeHydrateSeqRef = useRef(0);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Student | null>(null);
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [printStudents, setPrintStudents] = useState<Student[]>([]);
  const [previewBio, setPreviewBio] = useState<Student | null>(null);
  const [familyModalTarget, setFamilyModalTarget] = useState<Student | null>(null);
  const [statsModalOpen, setStatsModalOpen] = useState(false);
  const [statScope, setStatScope] = useState<'AKTIF' | 'ALL'>('AKTIF');
  const [selectedStatTab, setSelectedStatTab] = useState<
    | 'MULTI_CHILD'
    | 'WALI_OTHER'
    | 'ORPHAN'
    | 'ACHIEVEMENT'
    | 'PARENT_JOB'
    | 'PARENT_EDU'
    | 'ISLAMIC_ORG'
    | null
  >(null);
  const [orphanSubFilter, setOrphanSubFilter] = useState<'ALL' | 'YATIM' | 'PIATU' | 'YATIM_PIATU'>('ALL');
  const [statAchievementCatFilter, setStatAchievementCatFilter] = useState<string>('ALL');
  const [statParentRoleFilter, setStatParentRoleFilter] = useState<'ALL' | 'AYAH' | 'IBU'>('ALL');
  const [statJobFilter, setStatJobFilter] = useState<string>('ALL');
  const [statEduFilter, setStatEduFilter] = useState<string>('ALL');
  const [statOrgFilter, setStatOrgFilter] = useState<string>('ALL');

  const [customAchievementCategories, setCustomAchievementCategories] = useState<string[]>([]);
  const [addingAchievementCategoryIdx, setAddingAchievementCategoryIdx] = useState<number | null>(null);
  const [newAchievementCategoryText, setNewAchievementCategoryText] = useState('');

  const [parentDropdownOpen, setParentDropdownOpen] = useState(false);
  const [parentSearch, setParentSearch] = useState('');
  const parentDropdownRef = useRef<HTMLDivElement | null>(null);

  const [kkExtracting, setKkExtracting] = useState(false);
  const [kkExtractError, setKkExtractError] = useState('');
  const [kkExtractedResult, setKkExtractedResult] = useState<KkExtractedData | null>(null);
  const [kkShowJson, setKkShowJson] = useState(false);
  const [kkCopiedJson, setKkCopiedJson] = useState(false);
  const [kkSelectedStudentNo, setKkSelectedStudentNo] = useState<number | null>(null);
  const kkFileInputRef = useRef<HTMLInputElement | null>(null);
  const lastKkFileRef = useRef<File | null>(null);

  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const [excelMenuOpen, setExcelMenuOpen] = useState(false);
  const excelMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!excelMenuOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (excelMenuRef.current && !excelMenuRef.current.contains(e.target as Node)) {
        setExcelMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExcelMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [excelMenuOpen]);

  useEffect(() => {
    if (!parentDropdownOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (parentDropdownRef.current && !parentDropdownRef.current.contains(e.target as Node)) {
        setParentDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [parentDropdownOpen]);

  const classMap = useMemo(() => {
    const m = new Map<string, SchoolClass>();
    db.CLASSES.forEach((c) => m.set(c.CLASS_ID, c));
    return m;
  }, [db.CLASSES]);

  const yearResolvedStudents = useMemo(
    () =>
      resolveStudentsForYear(
        db.STUDENTS,
        db.ENROLLMENTS,
        workingYear,
        db.SETTINGS.ACTIVE_YEAR,
        workingSemester,
        db.CLASSES
      ).filter((s) => s.inWorkingYear),
    [db.STUDENTS, db.ENROLLMENTS, workingYear, db.SETTINGS.ACTIVE_YEAR, workingSemester, db.CLASSES]
  );

  const visibleUpToWorkingYearStudents = useMemo(
    () =>
      db.STUDENTS.filter((s) => {
        const ey = resolveStudentEntryYear(s, db.ENROLLMENTS, db.SETTINGS.ACTIVE_YEAR);
        return !ey || !workingYear || compareAcademicYears(ey, workingYear) <= 0;
      }),
    [db.STUDENTS, db.ENROLLMENTS, db.SETTINGS.ACTIVE_YEAR, workingYear]
  );

  // Students mapped to workingYear via unified resolver (no cross-year class or status bleed)
  const yearStudents = useMemo(() => {
    return yearResolvedStudents
      .filter((s) => {
        if (classFilter !== 'ALL' && s.CLASS_ID !== classFilter) return false;
        if (statusFilter === 'AKTIF_SKORS') {
          if (s.STATUS !== 'AKTIF' && s.STATUS !== 'SKORS') return false;
        } else if (statusFilter !== 'ALL' && s.STATUS !== statusFilter) {
          return false;
        }
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          const hay =
            `${s.NAME} ${s.NIS} ${s.NISN} ${s.NIK} ${s.FATHER_NAME} ${s.MOTHER_NAME} ${s.WALI_NAME}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .map((s) => ({
        ...s,
        _promotionResult: s.promotionResult,
      }));
  }, [
    yearResolvedStudents,
    classFilter,
    statusFilter,
    search,
  ]);

  const sortedYearStudents = useMemo(() => {
    return sortRows(yearStudents, sort, {
      nisn: (s) => s.NISN || '',
      name: (s) => s.NAME,
      className: (s) => {
        const cls = classMap.get(s.CLASS_ID);
        return cls ? getClassSortKey(cls) : '';
      },
      birthDate: (s) => normalizeDateToISO(s.BIRTH_DATE) || '',
      region: (s) => s.REGENCY || '',
    });
  }, [yearStudents, sort, classMap]);

  const totalPages = Math.max(1, Math.ceil(sortedYearStudents.length / pageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    setPage(1);
  }, [workingYear, classFilter, statusFilter, search, pageSize]);

  const pagedYearStudents = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return sortedYearStudents.slice(start, start + pageSize);
  }, [sortedYearStudents, safePage, pageSize]);

  const areSameParentsByKk = (a: Pick<Student, 'KK_NUMBER'>, b: Pick<Student, 'KK_NUMBER'>): boolean => {
    const aKK = normalizeValidKkNumber(a.KK_NUMBER);
    const bKK = normalizeValidKkNumber(b.KK_NUMBER);
    return Boolean(aKK && bKK && aKK === bKK);
  };

  const getOwnParentKeys = (st: Student): string[] => {
    const kk = normalizeValidKkNumber(st.KK_NUMBER);
    const keys: string[] = [];
    if (normParentName(st.FATHER_NAME).length >= 2) {
      keys.push(kk ? `AYAH|KK:${kk}` : `AYAH|STU:${st.STUDENT_ID}`);
    }
    if (normParentName(st.MOTHER_NAME).length >= 2) {
      keys.push(kk ? `IBU|KK:${kk}` : `IBU|STU:${st.STUDENT_ID}`);
    }
    return keys;
  };

  const resolveLinkedWaliKey = (ward: Student): string | null => {
    if (ward.WALI_MODE !== 'ORANG_TUA_LAIN') return null;

    const rawSourceKey = cleanHumanTextValue(ward.WALI_SOURCE_KEY);
    if (rawSourceKey) {
      const match = /^(AYAH|IBU)\|(KK|STU):(.+)$/.exec(rawSourceKey);
      if (match) {
        const [, role, kind, val] = match;
        if (kind === 'STU') {
          const srcStudent = db.STUDENTS.find((s) => s.STUDENT_ID === val);
          if (srcStudent && srcStudent.STUDENT_ID !== ward.STUDENT_ID && !areSameParentsByKk(srcStudent, ward)) {
            const srcKk = normalizeValidKkNumber(srcStudent.KK_NUMBER);
            return srcKk ? `${role}|KK:${srcKk}` : `${role}|STU:${srcStudent.STUDENT_ID}`;
          }
          return null;
        }
        const wardKk = normalizeValidKkNumber(ward.KK_NUMBER);
        if (wardKk && wardKk === val) return null;
        const hasSourceStudent = db.STUDENTS.some(
          (s) =>
            s.STUDENT_ID !== ward.STUDENT_ID &&
            !areSameParentsByKk(s, ward) &&
            normalizeValidKkNumber(s.KK_NUMBER) === val &&
            normParentName(role === 'AYAH' ? s.FATHER_NAME : s.MOTHER_NAME).length >= 2
        );
        return hasSourceStudent ? `${role}|KK:${val}` : null;
      }
      return rawSourceKey;
    }

    // Legacy fallback: only if WALI_MODE === 'ORANG_TUA_LAIN' and matches a unique non-sibling parent
    const waliNorm = normParentName(ward.WALI_NAME);
    if (waliNorm.length < 3) return null;
    const matchingKeys = new Set<string>();
    for (const st of db.STUDENTS) {
      if (st.STUDENT_ID === ward.STUDENT_ID || areSameParentsByKk(st, ward)) continue;
      const stKk = normalizeValidKkNumber(st.KK_NUMBER);
      if (normParentName(st.FATHER_NAME) === waliNorm) {
        matchingKeys.add(stKk ? `AYAH|KK:${stKk}` : `AYAH|STU:${st.STUDENT_ID}`);
      }
      if (normParentName(st.MOTHER_NAME) === waliNorm) {
        matchingKeys.add(stKk ? `IBU|KK:${stKk}` : `IBU|STU:${st.STUDENT_ID}`);
      }
    }
    if (matchingKeys.size === 1) {
      return Array.from(matchingKeys)[0];
    }
    return null;
  };

  const relatedStudentsMap = useMemo(() => {
    const parentKeysById = new Map<string, string[]>();
    const linkedWaliById = new Map<string, string | null>();
    for (const s of visibleUpToWorkingYearStudents) {
      parentKeysById.set(s.STUDENT_ID, getOwnParentKeys(s));
      linkedWaliById.set(s.STUDENT_ID, resolveLinkedWaliKey(s));
    }

    const map = new Map<string, Array<{ student: Student; reason: 'ORANG_TUA' | 'WALI' }>>();

    for (const s of visibleUpToWorkingYearStudents) {
      const sParentKeys = parentKeysById.get(s.STUDENT_ID) || [];
      const sWaliKey = linkedWaliById.get(s.STUDENT_ID) || null;
      const matches: Array<{ student: Student; reason: 'ORANG_TUA' | 'WALI' }> = [];

      for (const o of visibleUpToWorkingYearStudents) {
        if (o.STUDENT_ID === s.STUDENT_ID) continue;

        // Parent / sibling relation strictly requires matching valid No. KK
        if (areSameParentsByKk(s, o)) {
          matches.push({ student: o, reason: 'ORANG_TUA' });
          continue;
        }

        // Wali relation strictly requires explicit selection from existing parent data
        const oParentKeys = parentKeysById.get(o.STUDENT_ID) || [];
        const oWaliKey = linkedWaliById.get(o.STUDENT_ID) || null;
        const isLinkedWali = Boolean(
          (sWaliKey && oParentKeys.includes(sWaliKey)) ||
            (oWaliKey && sParentKeys.includes(oWaliKey)) ||
            (sWaliKey && oWaliKey && sWaliKey === oWaliKey)
        );

        if (isLinkedWali) {
          matches.push({ student: o, reason: 'WALI' });
        }
      }

      if (matches.length > 0) {
        map.set(s.STUDENT_ID, matches);
      }
    }

    return map;
  }, [visibleUpToWorkingYearStudents]);

  // Searchable list of other students' parents for WaliMode = 'ORANG_TUA_LAIN'
  const otherParentOptions = useMemo(() => {
    const currentKk = normalizeValidKkNumber(form.KK_NUMBER);
    const byKey = new Map<
      string,
      {
        sourceKey: string;
        role: 'AYAH' | 'IBU';
        parentName: string;
        roleLabel: 'Ayah' | 'Ibu';
        childrenLabels: string[];
        address: string;
        phone: string;
        deceased: boolean;
      }
    >();

    for (const st of visibleUpToWorkingYearStudents) {
      if (st.STUDENT_ID === form.STUDENT_ID) continue;
      const stKk = normalizeValidKkNumber(st.KK_NUMBER);
      if (currentKk && stKk && currentKk === stKk) continue;

      const clsName = classMap.get(st.CLASS_ID)?.CLASS_NAME || '-';
      const childTag = `${st.NAME} (${clsName})`;
      const fullAddr = [
        st.ADDRESS,
        st.RT_RW ? `RT/RW ${st.RT_RW}` : '',
        st.VILLAGE,
        st.DISTRICT,
        st.REGENCY,
      ]
        .filter(Boolean)
        .join(', ');

      const fNorm = normParentName(st.FATHER_NAME);
      if (fNorm.length >= 2) {
        const sourceKey = stKk ? `AYAH|KK:${stKk}` : `AYAH|STU:${st.STUDENT_ID}`;
        const existing = byKey.get(sourceKey);
        if (existing) {
          if (!existing.childrenLabels.includes(childTag)) existing.childrenLabels.push(childTag);
        } else {
          byKey.set(sourceKey, {
            sourceKey,
            role: 'AYAH',
            parentName: cleanHumanTextValue(st.FATHER_NAME),
            roleLabel: 'Ayah',
            childrenLabels: [childTag],
            address: fullAddr || st.ADDRESS || '',
            phone: st.PHONE || '',
            deceased: isParentDeceased(st.FATHER_NAME, st.FATHER_DECEASED),
          });
        }
      }

      const mNorm = normParentName(st.MOTHER_NAME);
      if (mNorm.length >= 2) {
        const sourceKey = stKk ? `IBU|KK:${stKk}` : `IBU|STU:${st.STUDENT_ID}`;
        const existing = byKey.get(sourceKey);
        if (existing) {
          if (!existing.childrenLabels.includes(childTag)) existing.childrenLabels.push(childTag);
        } else {
          byKey.set(sourceKey, {
            sourceKey,
            role: 'IBU',
            parentName: cleanHumanTextValue(st.MOTHER_NAME),
            roleLabel: 'Ibu',
            childrenLabels: [childTag],
            address: fullAddr || st.ADDRESS || '',
            phone: st.PHONE || '',
            deceased: isParentDeceased(st.MOTHER_NAME, st.MOTHER_DECEASED),
          });
        }
      }
    }

    return Array.from(byKey.values()).sort((a, b) => a.parentName.localeCompare(b.parentName));
  }, [visibleUpToWorkingYearStudents, form.STUDENT_ID, form.KK_NUMBER, classMap]);

  const filteredOtherParentOptions = useMemo(() => {
    const q = parentSearch.trim().toLowerCase();
    if (!q) return otherParentOptions;
    return otherParentOptions.filter(
      (opt) =>
        opt.parentName.toLowerCase().includes(q) ||
        opt.childrenLabels.some((c) => c.toLowerCase().includes(q)) ||
        opt.address.toLowerCase().includes(q)
    );
  }, [otherParentOptions, parentSearch]);

  // Comprehensive Statistics computed for Statistik Modal (scoped strictly to workingYear)
  const studentStatistics = useMemo(() => {
    const scopedStudents =
      statScope === 'AKTIF'
        ? yearResolvedStudents.filter((s) => s.STATUS === 'AKTIF')
        : yearResolvedStudents;

    // 1. Parent groups with > 1 child strictly by matching valid No. KK
    const kkGroups = new Map<string, Student[]>();
    for (const s of scopedStudents) {
      const kk = normalizeValidKkNumber(s.KK_NUMBER);
      if (!kk) continue;
      const list = kkGroups.get(kk) || [];
      list.push(s);
      kkGroups.set(kk, list);
    }

    const multiChildFamilies = Array.from(kkGroups.values())
      .filter((group) => group.length > 1)
      .map((group, idx) => {
        const first = group[0];
        const fatherName =
          group.find((g) => cleanHumanTextValue(g.FATHER_NAME))?.FATHER_NAME || '-';
        const motherName =
          group.find((g) => cleanHumanTextValue(g.MOTHER_NAME))?.MOTHER_NAME || '-';
        const kkNumber =
          group.find((g) => cleanHumanTextValue(g.KK_NUMBER))?.KK_NUMBER || '';
        return {
          id: `FAM-${idx}-${first.STUDENT_ID}`,
          fatherName,
          motherName,
          kkNumber,
          students: group,
        };
      });

    // 2. Parents who are explicitly chosen as guardian (wali) of another student (never manual)
    const waliGroupsMap = new Map<
      string,
      {
        id: string;
        waliDisplayName: string;
        ownChildren: Student[];
        wards: Student[];
      }
    >();

    for (const ward of scopedStudents) {
      const waliKey = resolveLinkedWaliKey(ward);
      if (!waliKey) continue;

      const role = waliKey.startsWith('IBU|') ? 'IBU' : 'AYAH';
      const ownNonSiblingChildren = visibleUpToWorkingYearStudents.filter(
        (c) =>
          c.STUDENT_ID !== ward.STUDENT_ID &&
          !areSameParentsByKk(c, ward) &&
          getOwnParentKeys(c).includes(waliKey)
      );
      if (ownNonSiblingChildren.length === 0) continue;

      const sampleChild = ownNonSiblingChildren[0];
      const waliDisplayName =
        cleanHumanTextValue(role === 'IBU' ? sampleChild.MOTHER_NAME : sampleChild.FATHER_NAME) ||
        cleanHumanTextValue(ward.WALI_NAME);

      const existing = waliGroupsMap.get(waliKey);
      if (existing) {
        existing.wards.push(ward);
      } else {
        waliGroupsMap.set(waliKey, {
          id: `WALI-${waliKey}`,
          waliDisplayName,
          ownChildren: ownNonSiblingChildren,
          wards: [ward],
        });
      }
    }

    const waliOtherParents = Array.from(waliGroupsMap.values());

    // 3. Yatim / Piatu / Yatim Piatu students
    const orphanStudents: Array<{
      student: Student;
      category: 'YATIM' | 'PIATU' | 'YATIM_PIATU';
    }> = [];
    for (const s of scopedStudents) {
      const fDec = isParentDeceased(s.FATHER_NAME, s.FATHER_DECEASED);
      const mDec = isParentDeceased(s.MOTHER_NAME, s.MOTHER_DECEASED);
      if (fDec && mDec) {
        orphanStudents.push({ student: s, category: 'YATIM_PIATU' });
      } else if (fDec) {
        orphanStudents.push({ student: s, category: 'YATIM' });
      } else if (mDec) {
        orphanStudents.push({ student: s, category: 'PIATU' });
      }
    }

    const yatimCount = orphanStudents.filter((o) => o.category === 'YATIM').length;
    const piatuCount = orphanStudents.filter((o) => o.category === 'PIATU').length;
    const yatimPiatuCount = orphanStudents.filter((o) => o.category === 'YATIM_PIATU').length;

    // 4. Siswa berdasar prestasi
    const achievementStudents: Array<{
      student: Student;
      achievements: StudentAchievementItem[];
    }> = [];
    const achCategoryMap = new Map<
      string,
      { label: string; studentIds: Set<string>; achievementCount: number }
    >();
    let totalAchievements = 0;

    for (const s of scopedStudents) {
      const validList = (Array.isArray(s.ACHIEVEMENTS) ? s.ACHIEVEMENTS : []).filter(
        (a) =>
          Boolean(a.title?.trim()) ||
          Boolean(a.category?.trim()) ||
          Boolean(a.level?.trim()) ||
          Boolean(a.year?.trim()) ||
          Boolean(a.notes?.trim())
      );
      if (validList.length === 0) continue;
      achievementStudents.push({ student: s, achievements: validList });
      totalAchievements += validList.length;

      for (const a of validList) {
        const label = canonicalizeLabel(a.category || '', DEFAULT_ACHIEVEMENT_CATEGORIES) || 'Belum Diisi';
        const key = label.toLowerCase();
        const cur = achCategoryMap.get(key) || {
          label,
          studentIds: new Set<string>(),
          achievementCount: 0,
        };
        cur.studentIds.add(s.STUDENT_ID);
        cur.achievementCount += 1;
        achCategoryMap.set(key, cur);
      }
    }

    achievementStudents.sort((a, b) => {
      if (b.achievements.length !== a.achievements.length) {
        return b.achievements.length - a.achievements.length;
      }
      return a.student.NAME.localeCompare(b.student.NAME, 'id');
    });

    const achievementCategories = Array.from(achCategoryMap.values())
      .map((item) => ({
        label: item.label,
        studentCount: item.studentIds.size,
        achievementCount: item.achievementCount,
      }))
      .sort((a, b) => {
        if (a.label === 'Belum Diisi' && b.label !== 'Belum Diisi') return 1;
        if (b.label === 'Belum Diisi' && a.label !== 'Belum Diisi') return -1;
        return b.achievementCount - a.achievementCount;
      });

    // 5. Unique Parent Profiles (deduplicated per KK + role, keeping sibling list)
    type ParentProfile = {
      key: string;
      role: 'AYAH' | 'IBU';
      parentName: string;
      job: string;
      eduLevel: string;
      eduSchool: string;
      islamicOrg: string;
      students: Student[];
    };
    const parentProfileMap = new Map<string, ParentProfile>();

    for (const s of scopedStudents) {
      const kk = normalizeValidKkNumber(s.KK_NUMBER);
      const roles: Array<{
        role: 'AYAH' | 'IBU';
        rawName: string;
        job: string;
        eduLevel: string;
        eduSchool: string;
        islamicOrg: string;
      }> = [
        {
          role: 'AYAH',
          rawName: cleanHumanTextValue(s.FATHER_NAME),
          job: canonicalizeLabel(cleanHumanTextValue(s.FATHER_JOB), PARENT_JOB_SUGGESTIONS),
          eduLevel: canonicalizeLabel(cleanHumanTextValue(s.FATHER_EDU_LEVEL), EDU_LEVEL_OPTIONS),
          eduSchool: cleanHumanTextValue(s.FATHER_EDU_SCHOOL),
          islamicOrg: canonicalizeLabel(cleanHumanTextValue(s.FATHER_ISLAMIC_ORG), ISLAMIC_ORG_SUGGESTIONS),
        },
        {
          role: 'IBU',
          rawName: cleanHumanTextValue(s.MOTHER_NAME),
          job: canonicalizeLabel(cleanHumanTextValue(s.MOTHER_JOB), PARENT_JOB_SUGGESTIONS),
          eduLevel: canonicalizeLabel(cleanHumanTextValue(s.MOTHER_EDU_LEVEL), EDU_LEVEL_OPTIONS),
          eduSchool: cleanHumanTextValue(s.MOTHER_EDU_SCHOOL),
          islamicOrg: canonicalizeLabel(cleanHumanTextValue(s.MOTHER_ISLAMIC_ORG), ISLAMIC_ORG_SUGGESTIONS),
        },
      ];

      for (const entry of roles) {
        const key = kk ? `${entry.role}|KK:${kk}` : `${entry.role}|STU:${s.STUDENT_ID}`;
        const existing = parentProfileMap.get(key);
        if (existing) {
          if (!existing.parentName && entry.rawName) existing.parentName = entry.rawName;
          if (!existing.job && entry.job) existing.job = entry.job;
          if (!existing.eduLevel && entry.eduLevel) existing.eduLevel = entry.eduLevel;
          if (!existing.eduSchool && entry.eduSchool) existing.eduSchool = entry.eduSchool;
          if (!existing.islamicOrg && entry.islamicOrg) existing.islamicOrg = entry.islamicOrg;
          if (!existing.students.some((st) => st.STUDENT_ID === s.STUDENT_ID)) {
            existing.students.push(s);
          }
        } else {
          parentProfileMap.set(key, {
            key,
            role: entry.role,
            parentName: entry.rawName,
            job: entry.job,
            eduLevel: entry.eduLevel,
            eduSchool: entry.eduSchool,
            islamicOrg: entry.islamicOrg,
            students: [s],
          });
        }
      }
    }

    const uniqueParentProfiles = Array.from(parentProfileMap.values()).map((p) => ({
      ...p,
      parentName:
        p.parentName ||
        `${p.role === 'AYAH' ? 'Ayah' : 'Ibu'} (${p.students[0]?.NAME || '-'})`,
    }));

    const jobFilledParents = uniqueParentProfiles.filter((p) => Boolean(p.job));
    const distinctJobs = new Set(jobFilledParents.map((p) => p.job.toLowerCase()));
    const eduFilledParents = uniqueParentProfiles.filter((p) => Boolean(p.eduLevel));
    const distinctEdus = new Set(eduFilledParents.map((p) => p.eduLevel.toLowerCase()));
    const orgFilledParents = uniqueParentProfiles.filter((p) => Boolean(p.islamicOrg));
    const distinctOrgs = new Set(orgFilledParents.map((p) => p.islamicOrg.toLowerCase()));

    return {
      scopedCount: scopedStudents.length,
      multiChildFamilies,
      totalMultiChildStudents: multiChildFamilies.reduce((sum, f) => sum + f.students.length, 0),
      waliOtherParents,
      totalWaliWards: waliOtherParents.reduce((sum, w) => sum + w.wards.length, 0),
      orphanStudents,
      yatimCount,
      piatuCount,
      yatimPiatuCount,
      achievementStudents,
      totalAchievements,
      achievementCategories,
      uniqueParentProfiles,
      jobFilledCount: jobFilledParents.length,
      distinctJobCount: distinctJobs.size,
      eduFilledCount: eduFilledParents.length,
      distinctEduCount: distinctEdus.size,
      orgFilledCount: orgFilledParents.length,
      distinctOrgCount: distinctOrgs.size,
    };
  }, [yearResolvedStudents, visibleUpToWorkingYearStudents, statScope]);

  const achievementCategoryOptions = useMemo(() => {
    const seen = new Map<string, string>();
    const addOpt = (raw?: string) => {
      const clean = canonicalizeLabel(raw || '', DEFAULT_ACHIEVEMENT_CATEGORIES);
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!seen.has(key)) seen.set(key, clean);
    };
    DEFAULT_ACHIEVEMENT_CATEGORIES.forEach(addOpt);
    customAchievementCategories.forEach(addOpt);
    db.STUDENTS.forEach((s) => {
      (s.ACHIEVEMENTS || []).forEach((a) => addOpt(a.category));
    });
    (form.ACHIEVEMENTS || []).forEach((a) => addOpt(a.category));
    return Array.from(seen.values());
  }, [customAchievementCategories, db.STUDENTS, form.ACHIEVEMENTS]);

  const parentBreakdownData = useMemo(() => {
    const roleFiltered =
      statParentRoleFilter === 'ALL'
        ? studentStatistics.uniqueParentProfiles
        : studentStatistics.uniqueParentProfiles.filter((p) => p.role === statParentRoleFilter);

    const buildGroups = (
      extractor: (p: (typeof roleFiltered)[number]) => string,
      preferredOrder?: string[]
    ) => {
      const map = new Map<
        string,
        { label: string; items: typeof roleFiltered; studentCount: number }
      >();
      for (const p of roleFiltered) {
        const label = extractor(p) || 'Belum Diisi';
        const key = label.toLowerCase();
        const cur = map.get(key) || { label, items: [], studentCount: 0 };
        cur.items.push(p);
        cur.studentCount += p.students.length;
        map.set(key, cur);
      }
      const list = Array.from(map.values());
      list.sort((a, b) => {
        if (a.label === 'Belum Diisi' && b.label !== 'Belum Diisi') return 1;
        if (b.label === 'Belum Diisi' && a.label !== 'Belum Diisi') return -1;
        if (preferredOrder) {
          const ia = preferredOrder.findIndex((o) => o.toLowerCase() === a.label.toLowerCase());
          const ib = preferredOrder.findIndex((o) => o.toLowerCase() === b.label.toLowerCase());
          if (ia !== -1 && ib !== -1) return ib - ia; // Higher education (S3 -> Tidak Sekolah) first
          if (ia !== -1) return -1;
          if (ib !== -1) return 1;
        }
        return b.items.length - a.items.length || a.label.localeCompare(b.label, 'id');
      });
      return list;
    };

    return {
      totalParents: roleFiltered.length,
      jobs: buildGroups((p) => p.job),
      edus: buildGroups((p) => p.eduLevel, EDU_LEVEL_OPTIONS),
      orgs: buildGroups((p) => p.islamicOrg),
    };
  }, [studentStatistics.uniqueParentProfiles, statParentRoleFilter]);

  const siblingMatch = useMemo(() => {
    const kk = normalizeValidKkNumber(form.KK_NUMBER);
    if (kk.length < 10) return null;
    const matches = db.STUDENTS.filter(
      (s) => normalizeValidKkNumber(s.KK_NUMBER) === kk && s.STUDENT_ID !== form.STUDENT_ID
    );
    if (matches.length === 0) return null;
    return matches.find((s) => cleanHumanTextValue(s.FATHER_NAME) || cleanHumanTextValue(s.MOTHER_NAME)) || matches[0];
  }, [form.KK_NUMBER, form.STUDENT_ID, db.STUDENTS]);

  const handleKkNumberChange = (rawValue: string) => {
    const nextKk = rawValue.replace(/\D/g, '');
    const validNextKk = normalizeValidKkNumber(nextKk);
    const validPrevKk = normalizeValidKkNumber(form.KK_NUMBER);
    const isNewKkMatch = validNextKk.length >= 10 && validNextKk !== validPrevKk;
    const matches = isNewKkMatch
      ? db.STUDENTS.filter(
          (s) => normalizeValidKkNumber(s.KK_NUMBER) === validNextKk && s.STUDENT_ID !== form.STUDENT_ID
        )
      : [];
    const match =
      matches.find((s) => cleanHumanTextValue(s.FATHER_NAME) || cleanHumanTextValue(s.MOTHER_NAME)) || matches[0] || null;

    const matchFatherDec = match ? isParentDeceased(match.FATHER_NAME, match.FATHER_DECEASED) : false;
    const matchMotherDec = match ? isParentDeceased(match.MOTHER_NAME, match.MOTHER_DECEASED) : false;
    const matchFather = match ? applyDeceasedSuffix(match.FATHER_NAME, matchFatherDec) : '';
    const matchMother = match ? applyDeceasedSuffix(match.MOTHER_NAME, matchMotherDec) : '';

    setForm((prev) => {
      let next: typeof prev = { ...prev, KK_NUMBER: nextKk };
      if (match) {
        if (matchFather && (!prev.FATHER_NAME.trim() || !prev.STUDENT_ID || normalizeValidKkNumber(prev.KK_NUMBER) !== validNextKk)) {
          next.FATHER_NAME = matchFather;
          next.FATHER_DECEASED = matchFatherDec;
        }
        if (matchMother && (!prev.MOTHER_NAME.trim() || !prev.STUDENT_ID || normalizeValidKkNumber(prev.KK_NUMBER) !== validNextKk)) {
          next.MOTHER_NAME = matchMother;
          next.MOTHER_DECEASED = matchMotherDec;
        }
        if (
          (matchFather || matchMother) &&
          (next.WALI_MODE === 'AYAH' || next.WALI_MODE === 'IBU' || next.WALI_MODE === 'ORANG_TUA')
        ) {
          next = applyWaliMode(next.WALI_MODE, next);
        }
      }
      return next;
    });

    if (match && (matchFather || matchMother)) {
      onToast('info', `No. KK sama dengan ${match.NAME}. Nama Ayah & Ibu otomatis diisi.`);
    }
  };

  const applyWaliMode = (
    mode: WaliMode,
    draft: typeof form
  ): typeof form => {
    const resolvedMode: WaliMode = mode === 'ORANG_TUA' ? 'AYAH' : mode;
    const prevMode = draft.WALI_MODE;
    const next = { ...draft, WALI_MODE: resolvedMode };

    if (resolvedMode === 'AYAH') {
      const father = cleanHumanTextValue(next.FATHER_NAME);
      next.WALI_NAME = father;
      next.WALI_RELATION = father ? 'Ayah Kandung' : '';
      next.WALI_ADDRESS = next.ADDRESS;
      next.WALI_SOURCE_KEY = '';
    } else if (resolvedMode === 'IBU') {
      const mother = cleanHumanTextValue(next.MOTHER_NAME);
      next.WALI_NAME = mother;
      next.WALI_RELATION = mother ? 'Ibu Kandung' : '';
      next.WALI_ADDRESS = next.ADDRESS;
      next.WALI_SOURCE_KEY = '';
    } else if (resolvedMode === 'ORANG_TUA_LAIN') {
      if (prevMode !== 'ORANG_TUA_LAIN') {
        next.WALI_NAME = '';
        next.WALI_ADDRESS = '';
        next.WALI_SOURCE_KEY = '';
        next.WALI_RELATION = 'Wali (Orang Tua Siswa Lain)';
      } else if (
        !next.WALI_RELATION ||
        next.WALI_RELATION === 'Ayah Kandung' ||
        next.WALI_RELATION === 'Ibu Kandung' ||
        next.WALI_RELATION === 'Orang Tua Kandung'
      ) {
        next.WALI_RELATION = 'Wali (Orang Tua Siswa Lain)';
      }
    } else if (resolvedMode === 'MANUAL') {
      next.WALI_SOURCE_KEY = '';
      if (prevMode !== 'MANUAL') {
        const curWaliNorm = normParentName(next.WALI_NAME);
        if (
          prevMode === 'ORANG_TUA_LAIN' ||
          prevMode === 'AYAH' ||
          prevMode === 'IBU' ||
          prevMode === 'ORANG_TUA' ||
          (curWaliNorm &&
            (curWaliNorm === normParentName(next.FATHER_NAME) ||
              curWaliNorm === normParentName(next.MOTHER_NAME)))
        ) {
          next.WALI_NAME = '';
        }
        if (
          !next.WALI_RELATION ||
          next.WALI_RELATION === 'Ayah Kandung' ||
          next.WALI_RELATION === 'Ibu Kandung' ||
          next.WALI_RELATION === 'Orang Tua Kandung' ||
          next.WALI_RELATION === 'Wali (Orang Tua Siswa Lain)'
        ) {
          next.WALI_RELATION = 'Wali';
        }
        if (prevMode === 'ORANG_TUA_LAIN') {
          next.WALI_ADDRESS = next.ADDRESS;
        }
      }
    }
    return next;
  };

  const updateAddressMode = (mode: AddressInputMode) => {
    addressModeRef.current = mode;
    setAddressMode(mode);
  };

  const fetchWilayahChildren = async (parentCode?: string): Promise<WilayahOption[]> => {
    const cacheKey = parentCode || '__PROVINCES__';
    const cached = wilayahCacheRef.current.get(cacheKey);
    if (cached) return cached;
    const url = parentCode
      ? `/api/wilayah/children?parent=${encodeURIComponent(parentCode)}`
      : '/api/wilayah/children';
    try {
      const res = await apiFetch<{ items?: WilayahOption[] }>(url);
      const sorted = [...(res.items || [])].sort((a, b) => a.name.localeCompare(b.name, 'id'));
      wilayahCacheRef.current.set(cacheKey, sorted);
      return sorted;
    } catch {
      return [];
    }
  };

  const ensureProvincesLoaded = async (): Promise<WilayahOption[]> => {
    if (provinceOptions.length > 0) return provinceOptions;
    setLoadingWilayah((p) => ({ ...p, provinces: true }));
    try {
      const list = await fetchWilayahChildren();
      setProvinceOptions(list);
      return list;
    } finally {
      setLoadingWilayah((p) => ({ ...p, provinces: false }));
    }
  };

  const hydrateCascadeFromNames = async (
    provinceName?: string,
    regencyName?: string,
    districtName?: string
  ) => {
    const seq = ++cascadeHydrateSeqRef.current;
    setSelectedProvinceCode('');
    setSelectedRegencyCode('');
    setSelectedDistrictCode('');
    setRegencyOptions([]);
    setDistrictOptions([]);
    setCascadeVillages([]);

    const provinces = await ensureProvincesLoaded();
    if (seq !== cascadeHydrateSeqRef.current) return;

    const matchedProv = findWilayahMatch(provinces, provinceName);
    if (!matchedProv) return;
    setSelectedProvinceCode(matchedProv.code);

    setLoadingWilayah((p) => ({ ...p, regencies: true }));
    const regencies = await fetchWilayahChildren(matchedProv.code);
    setLoadingWilayah((p) => ({ ...p, regencies: false }));
    if (seq !== cascadeHydrateSeqRef.current) return;
    setRegencyOptions(regencies);

    const matchedReg = findWilayahMatch(regencies, regencyName);
    if (!matchedReg) return;
    setSelectedRegencyCode(matchedReg.code);

    setLoadingWilayah((p) => ({ ...p, districts: true }));
    const districts = await fetchWilayahChildren(matchedReg.code);
    setLoadingWilayah((p) => ({ ...p, districts: false }));
    if (seq !== cascadeHydrateSeqRef.current) return;
    setDistrictOptions(districts);

    const matchedDist = findWilayahMatch(districts, districtName);
    if (!matchedDist) return;
    setSelectedDistrictCode(matchedDist.code);

    setLoadingWilayah((p) => ({ ...p, villages: true }));
    const distVillages = await fetchWilayahChildren(matchedDist.code);
    setLoadingWilayah((p) => ({ ...p, villages: false }));
    if (seq !== cascadeHydrateSeqRef.current) return;
    setCascadeVillages(distVillages);
  };

  const handleNikLookup = async (nikVal: string, forceApplyRegion = false) => {
    const clean = nikVal.replace(/\D/g, '');
    if (clean.length !== 16) {
      setNikRegion(null);
      setVillages([]);
      if (addressModeRef.current === 'NIK' || forceApplyRegion) {
        setForm((prev) => ({
          ...prev,
          PROVINCE: '',
          REGENCY: '',
          DISTRICT: '',
          VILLAGE: '',
        }));
      }
      return;
    }
    try {
      const res = await apiFetch<{
        valid: boolean;
        gender?: Gender;
        birthDate?: string;
        provinceCode?: string;
        regencyCode?: string;
        districtCode?: string;
        province?: string;
        regency?: string;
        district?: string;
        villages?: VillageOption[];
      }>(`/api/wilayah/parse-nik?nik=${encodeURIComponent(clean)}`);
      const sortedVillages = [...(res.villages || [])].sort((a, b) => a.name.localeCompare(b.name, 'id'));
      setNikRegion({
        valid: Boolean(res.valid),
        provinceCode: res.provinceCode || '',
        regencyCode: res.regencyCode || '',
        districtCode: res.districtCode || '',
        province: res.province || '',
        regency: res.regency || '',
        district: res.district || '',
        villages: sortedVillages,
      });
      setVillages(sortedVillages);
      const shouldApplyRegion = forceApplyRegion || addressModeRef.current === 'NIK';
      setForm((prev) => {
        if (!shouldApplyRegion) {
          return {
            ...prev,
            GENDER: res.gender || prev.GENDER,
            BIRTH_DATE: res.birthDate || prev.BIRTH_DATE,
          };
        }
        const matchedVillage = findWilayahMatch(sortedVillages, prev.VILLAGE);
        return {
          ...prev,
          GENDER: res.gender || prev.GENDER,
          BIRTH_DATE: res.birthDate || prev.BIRTH_DATE,
          PROVINCE: res.province || '',
          REGENCY: res.regency || '',
          DISTRICT: res.district || '',
          VILLAGE: matchedVillage ? matchedVillage.name : '',
        };
      });
      if (res.province && shouldApplyRegion) {
        onToast('info', `Wilayah NIK terdeteksi: ${res.district}, ${res.regency}, ${res.province}`);
      }
    } catch {
      // silent ignore
    }
  };

  const handleSwitchAddressMode = async (nextMode: AddressInputMode) => {
    if (nextMode === addressMode) return;
    updateAddressMode(nextMode);
    if (nextMode === 'NIK') {
      cascadeHydrateSeqRef.current += 1;
      if (nikRegion) {
        const nikVillages = nikRegion.villages || [];
        setVillages(nikVillages);
        setForm((prev) => {
          const matchedVillage = findWilayahMatch(nikVillages, prev.VILLAGE);
          return {
            ...prev,
            PROVINCE: nikRegion.province || '',
            REGENCY: nikRegion.regency || '',
            DISTRICT: nikRegion.district || '',
            VILLAGE: matchedVillage ? matchedVillage.name : '',
          };
        });
      } else if (form.NIK.replace(/\D/g, '').length === 16) {
        await handleNikLookup(form.NIK, true);
      } else {
        setVillages([]);
        setForm((prev) => ({
          ...prev,
          PROVINCE: '',
          REGENCY: '',
          DISTRICT: '',
          VILLAGE: '',
        }));
      }
    } else {
      await hydrateCascadeFromNames(form.PROVINCE, form.REGENCY, form.DISTRICT);
    }
  };

  const handleCascadeProvinceChange = async (code: string) => {
    cascadeHydrateSeqRef.current += 1;
    const item = provinceOptions.find((p) => p.code === code);
    setSelectedProvinceCode(code);
    setSelectedRegencyCode('');
    setSelectedDistrictCode('');
    setRegencyOptions([]);
    setDistrictOptions([]);
    setCascadeVillages([]);
    setForm((prev) => ({
      ...prev,
      PROVINCE: item?.name || '',
      REGENCY: '',
      DISTRICT: '',
      VILLAGE: '',
    }));
    if (!code) return;
    setLoadingWilayah((p) => ({ ...p, regencies: true }));
    try {
      const list = await fetchWilayahChildren(code);
      setRegencyOptions(list);
    } finally {
      setLoadingWilayah((p) => ({ ...p, regencies: false }));
    }
  };

  const handleCascadeRegencyChange = async (code: string) => {
    cascadeHydrateSeqRef.current += 1;
    const item = regencyOptions.find((r) => r.code === code);
    setSelectedRegencyCode(code);
    setSelectedDistrictCode('');
    setDistrictOptions([]);
    setCascadeVillages([]);
    setForm((prev) => ({
      ...prev,
      REGENCY: item?.name || '',
      DISTRICT: '',
      VILLAGE: '',
    }));
    if (!code) return;
    setLoadingWilayah((p) => ({ ...p, districts: true }));
    try {
      const list = await fetchWilayahChildren(code);
      setDistrictOptions(list);
    } finally {
      setLoadingWilayah((p) => ({ ...p, districts: false }));
    }
  };

  const handleCascadeDistrictChange = async (code: string) => {
    cascadeHydrateSeqRef.current += 1;
    const item = districtOptions.find((d) => d.code === code);
    setSelectedDistrictCode(code);
    setCascadeVillages([]);
    setForm((prev) => ({
      ...prev,
      DISTRICT: item?.name || '',
      VILLAGE: '',
    }));
    if (!code) return;
    setLoadingWilayah((p) => ({ ...p, villages: true }));
    try {
      const list = await fetchWilayahChildren(code);
      setCascadeVillages(list);
    } finally {
      setLoadingWilayah((p) => ({ ...p, villages: false }));
    }
  };

  const openAdd = () => {
    cascadeHydrateSeqRef.current += 1;
    setStudentModalTab('biodata');
    setForm({
      ...emptyStudentForm(classFilter !== 'ALL' ? classFilter : yearClasses[0]?.CLASS_ID || ''),
      ENTRY_YEAR: workingYear,
    });
    setEditInactiveReason('');
    setVillages([]);
    setNikRegion(null);
    setSelectedProvinceCode('');
    setSelectedRegencyCode('');
    setSelectedDistrictCode('');
    setRegencyOptions([]);
    setDistrictOptions([]);
    setCascadeVillages([]);
    updateAddressMode('NIK');
    void ensureProvincesLoaded();
    setParentSearch('');
    setParentDropdownOpen(false);
    setKkExtracting(false);
    setKkExtractError('');
    setKkExtractedResult(null);
    setKkShowJson(false);
    setKkCopiedJson(false);
    setKkSelectedStudentNo(null);
    lastKkFileRef.current = null;
    setAddingAchievementCategoryIdx(null);
    setNewAchievementCategoryText('');
    setModalOpen(true);
  };

  const openEdit = (stu: Student) => {
    cascadeHydrateSeqRef.current += 1;
    setStudentModalTab('biodata');
    const fatherDec = isParentDeceased(stu.FATHER_NAME, stu.FATHER_DECEASED);
    const motherDec = isParentDeceased(stu.MOTHER_NAME, stu.MOTHER_DECEASED);
    const yearEnr = db.ENROLLMENTS.find(
      (e) => e.STUDENT_ID === stu.STUDENT_ID && e.ACADEMIC_YEAR === workingYear
    );
    const transition = yearEnr ? getEnrollmentInactiveTransition(yearEnr) : null;
    const inactiveInYearAndSem = Boolean(transition && transition.semester <= workingSemester);
    const effectiveStatus: StudentStatus =
      stu.STATUS === 'NONAKTIF' || inactiveInYearAndSem
        ? 'NONAKTIF'
        : stu.STATUS === 'SKORS'
        ? 'SKORS'
        : 'AKTIF';

    setEditInactiveReason(
      inactiveInYearAndSem && yearEnr && isInactivePromotion(yearEnr)
        ? getInactiveReasonLabel(yearEnr)
        : ''
    );
    const resolvedEntryYear = resolveStudentEntryYear(stu, db.ENROLLMENTS, db.SETTINGS.ACTIVE_YEAR);
    const initialDraft = normalizeStudentWaliFields({
      ...emptyStudentForm(stu.CLASS_ID || yearClasses[0]?.CLASS_ID || ''),
      ...stu,
      ENTRY_YEAR: resolvedEntryYear,
      NAME: toProperCase(stu.NAME),
      STATUS: effectiveStatus,
      FATHER_DECEASED: fatherDec,
      MOTHER_DECEASED: motherDec,
      FATHER_NAME: applyDeceasedSuffix(stu.FATHER_NAME, fatherDec),
      MOTHER_NAME: applyDeceasedSuffix(stu.MOTHER_NAME, motherDec),
      CHILD_ORDER: stu.CHILD_ORDER || '',
      SIBLING_COUNT: stu.SIBLING_COUNT || '',
      KK_MEMBERS: Array.isArray(stu.KK_MEMBERS) ? stu.KK_MEMBERS.map((x) => ({ ...x })) : [],
      PESANTREN_HISTORY: Array.isArray(stu.PESANTREN_HISTORY) ? stu.PESANTREN_HISTORY.map((x) => ({ ...x })) : [],
      ACHIEVEMENTS: Array.isArray(stu.ACHIEVEMENTS) ? stu.ACHIEVEMENTS.map((x) => ({ ...x })) : [],
      MEDICAL_HISTORY: Array.isArray(stu.MEDICAL_HISTORY) ? stu.MEDICAL_HISTORY.map((x) => ({ ...x })) : [],
    });
    if (initialDraft.WALI_MODE === 'ORANG_TUA_LAIN' && !initialDraft.WALI_SOURCE_KEY) {
      const resolvedKey = resolveLinkedWaliKey(stu);
      if (resolvedKey) {
        initialDraft.WALI_SOURCE_KEY = resolvedKey;
      }
    }
    setForm(initialDraft);
    setKkExtracting(false);
    setKkExtractError('');
    setKkShowJson(false);
    setKkCopiedJson(false);
    lastKkFileRef.current = null;
    setAddingAchievementCategoryIdx(null);
    setNewAchievementCategoryText('');
    if (Array.isArray(stu.KK_MEMBERS) && stu.KK_MEMBERS.length > 0) {
      const roles = detectKkRoles({
        members: stu.KK_MEMBERS,
        currentNik: stu.NIK,
        currentName: stu.NAME,
        currentFatherName: stu.FATHER_NAME,
        currentMotherName: stu.MOTHER_NAME,
      });
      setKkSelectedStudentNo(roles.studentMember?.no ?? null);
      setKkExtractedResult({
        no_kk: stu.KK_NUMBER || '',
        nama_kepala_keluarga:
          stu.KK_MEMBERS.find((m) => /kepala\s+keluarga/i.test(m.status_hubungan_keluarga))
            ?.nama_lengkap || '',
        alamat: stu.ADDRESS || '',
        rt_rw: stu.RT_RW || '',
        desa_kelurahan: stu.VILLAGE || '',
        kecamatan: stu.DISTRICT || '',
        kabupaten_kota: stu.REGENCY || '',
        provinsi: stu.PROVINCE || '',
        kode_pos: '',
        anggota_keluarga: stu.KK_MEMBERS.map((x) => ({ ...x })),
      });
    } else {
      setKkSelectedStudentNo(null);
      setKkExtractedResult(null);
    }
    setVillages([]);
    setNikRegion(null);
    setSelectedProvinceCode('');
    setSelectedRegencyCode('');
    setSelectedDistrictCode('');
    setRegencyOptions([]);
    setDistrictOptions([]);
    setCascadeVillages([]);
    updateAddressMode('NIK');
    void ensureProvincesLoaded();
    setParentSearch(initialDraft.WALI_MODE === 'ORANG_TUA_LAIN' ? initialDraft.WALI_NAME : '');
    setParentDropdownOpen(false);
    const cleanNik = stu.NIK.replace(/\D/g, '');
    const hasSavedRegion = Boolean(stu.PROVINCE.trim() || stu.REGENCY.trim() || stu.DISTRICT.trim());
    if (cleanNik.length === 16) {
      void apiFetch<{
        valid: boolean;
        provinceCode?: string;
        regencyCode?: string;
        districtCode?: string;
        province?: string;
        regency?: string;
        district?: string;
        villages?: VillageOption[];
      }>(`/api/wilayah/parse-nik?nik=${encodeURIComponent(cleanNik)}`)
        .then((r) => {
          const sortedVillages = [...(r.villages || [])].sort((a, b) => a.name.localeCompare(b.name, 'id'));
          setNikRegion({
            valid: Boolean(r.valid),
            provinceCode: r.provinceCode || '',
            regencyCode: r.regencyCode || '',
            districtCode: r.districtCode || '',
            province: r.province || '',
            regency: r.regency || '',
            district: r.district || '',
            villages: sortedVillages,
          });
          setVillages(sortedVillages);
          const differsFromNik =
            hasSavedRegion &&
            Boolean(r.province || r.regency || r.district) &&
            (!isSameWilayahName(stu.PROVINCE, r.province) ||
              !isSameWilayahName(stu.REGENCY, r.regency) ||
              !isSameWilayahName(stu.DISTRICT, r.district));
          const nikFailedWithSavedAddress = hasSavedRegion && !r.province && !r.regency && !r.district;
          if (differsFromNik || nikFailedWithSavedAddress) {
            updateAddressMode('CASCADE');
            void hydrateCascadeFromNames(stu.PROVINCE, stu.REGENCY, stu.DISTRICT);
          } else {
            updateAddressMode('NIK');
            if (!hasSavedRegion && (r.province || r.regency || r.district)) {
              setForm((prev) => ({
                ...prev,
                PROVINCE: r.province || '',
                REGENCY: r.regency || '',
                DISTRICT: r.district || '',
              }));
            }
          }
        })
        .catch(() => {
          if (hasSavedRegion) {
            updateAddressMode('CASCADE');
            void hydrateCascadeFromNames(stu.PROVINCE, stu.REGENCY, stu.DISTRICT);
          }
        });
    } else if (hasSavedRegion) {
      updateAddressMode('CASCADE');
      void hydrateCascadeFromNames(stu.PROVINCE, stu.REGENCY, stu.DISTRICT);
    }
    setModalOpen(true);
  };

  const applyKkToForm = (
    extracted: KkExtractedData,
    options: {
      overwriteExisting?: boolean;
      replaceStudentFields?: boolean;
      preferredStudentNo?: number | null;
    } = {}
  ) => {
    const overwrite = Boolean(options.overwriteExisting);
    const replaceStudent = overwrite || Boolean(options.replaceStudentFields);
    const preferredStudentNo =
      options.preferredStudentNo !== undefined ? options.preferredStudentNo : kkSelectedStudentNo;

    const roles = detectKkRoles({
      members: extracted.anggota_keluarga,
      currentNik: replaceStudent ? '' : form.NIK,
      currentName: replaceStudent ? '' : form.NAME,
      currentFatherName: form.FATHER_NAME,
      currentMotherName: form.MOTHER_NAME,
      preferredStudentNo,
    });

    setKkSelectedStudentNo(roles.studentMember?.no ?? null);

    const pickVal = (existing: string | undefined, incoming: string | undefined, force = false) => {
      const cur = (existing || '').trim();
      const inc = (incoming || '').trim();
      if (!inc) return cur;
      if (overwrite || force) return inc;
      return cur ? cur : inc;
    };

    const resolvedProv = pickVal(form.PROVINCE, extracted.provinsi);
    const resolvedReg = pickVal(form.REGENCY, extracted.kabupaten_kota);
    const resolvedDist = pickVal(form.DISTRICT, extracted.kecamatan);
    const resolvedVillage = pickVal(form.VILLAGE, extracted.desa_kelurahan);

    setForm((prev) => {
      const studentM = roles.studentMember;
      const fatherM = roles.fatherMember;
      const motherM = roles.motherMember;

      const rawFatherName = fatherM?.nama_lengkap || studentM?.nama_ayah || '';
      const rawMotherName = motherM?.nama_lengkap || studentM?.nama_ibu || '';

      const nextFatherName = prev.FATHER_NAME.trim() && !overwrite
        ? prev.FATHER_NAME
        : rawFatherName
          ? applyDeceasedSuffix(rawFatherName, prev.FATHER_DECEASED)
          : prev.FATHER_NAME;
      const nextMotherName = prev.MOTHER_NAME.trim() && !overwrite
        ? prev.MOTHER_NAME
        : rawMotherName
          ? applyDeceasedSuffix(rawMotherName, prev.MOTHER_DECEASED)
          : prev.MOTHER_NAME;

      const studentBirthIso = normalizeDateToISO(studentM?.tanggal_lahir || '');
      const studentGender: Gender = studentM?.jenis_kelamin
        ? /perempuan/i.test(studentM.jenis_kelamin)
          ? 'P'
          : /laki/i.test(studentM.jenis_kelamin)
            ? 'L'
            : prev.GENDER
        : prev.GENDER;

      const shouldApplyStudentGender =
        Boolean(studentM?.jenis_kelamin) &&
        (replaceStudent || !prev.NAME.trim() || !prev.STUDENT_ID);

      let next: typeof prev = {
        ...prev,
        KK_NUMBER: pickVal(prev.KK_NUMBER, extracted.no_kk),
        ADDRESS: pickVal(prev.ADDRESS, extracted.alamat),
        RT_RW: pickVal(prev.RT_RW, extracted.rt_rw),
        VILLAGE: pickVal(prev.VILLAGE, extracted.desa_kelurahan),
        DISTRICT: pickVal(prev.DISTRICT, extracted.kecamatan),
        REGENCY: pickVal(prev.REGENCY, extracted.kabupaten_kota),
        PROVINCE: pickVal(prev.PROVINCE, extracted.provinsi),
        NAME: studentM ? pickVal(prev.NAME, studentM.nama_lengkap, replaceStudent) : prev.NAME,
        NIK: studentM ? pickVal(prev.NIK, studentM.nik, replaceStudent) : prev.NIK,
        GENDER: shouldApplyStudentGender ? studentGender : prev.GENDER,
        BIRTH_PLACE: studentM
          ? pickVal(prev.BIRTH_PLACE, studentM.tempat_lahir, replaceStudent)
          : prev.BIRTH_PLACE,
        BIRTH_DATE: studentM
          ? pickVal(prev.BIRTH_DATE, studentBirthIso, replaceStudent)
          : prev.BIRTH_DATE,
        RELIGION:
          studentM?.agama && (replaceStudent || !prev.RELIGION.trim())
            ? studentM.agama
            : prev.RELIGION,
        FATHER_NAME: nextFatherName,
        MOTHER_NAME: nextMotherName,
        FATHER_NIK: fatherM?.nik
          ? overwrite || !(prev.FATHER_NIK || '').trim()
            ? fatherM.nik
            : prev.FATHER_NIK
          : prev.FATHER_NIK,
        MOTHER_NIK: motherM?.nik
          ? overwrite || !(prev.MOTHER_NIK || '').trim()
            ? motherM.nik
            : prev.MOTHER_NIK
          : prev.MOTHER_NIK,
        FATHER_JOB: pickVal(prev.FATHER_JOB, fatherM?.jenis_pekerjaan),
        MOTHER_JOB: pickVal(prev.MOTHER_JOB, motherM?.jenis_pekerjaan),
        FATHER_EDU_LEVEL: pickVal(
          prev.FATHER_EDU_LEVEL,
          mapKkEducationToLevel(fatherM?.pendidikan)
        ),
        MOTHER_EDU_LEVEL: pickVal(
          prev.MOTHER_EDU_LEVEL,
          mapKkEducationToLevel(motherM?.pendidikan)
        ),
        KK_MEMBERS: extracted.anggota_keluarga.map((m) => ({ ...m })),
      };

      if (
        next.WALI_MODE === 'AYAH' ||
        next.WALI_MODE === 'IBU' ||
        next.WALI_MODE === 'ORANG_TUA'
      ) {
        next = applyWaliMode(next.WALI_MODE, next);
      }

      return next;
    });

    const hasRegion = Boolean(resolvedProv || resolvedReg || resolvedDist || resolvedVillage);
    if (hasRegion) {
      const matchesNikRegion =
        Boolean(nikRegion?.province || nikRegion?.regency || nikRegion?.district) &&
        isSameWilayahName(resolvedProv, nikRegion?.province) &&
        isSameWilayahName(resolvedReg, nikRegion?.regency) &&
        isSameWilayahName(resolvedDist, nikRegion?.district);

      if (matchesNikRegion && nikRegion) {
        updateAddressMode('NIK');
        const matchedV = findWilayahMatch(nikRegion.villages || [], resolvedVillage);
        if (matchedV) {
          setForm((prev) => ({
            ...prev,
            VILLAGE: overwrite || !prev.VILLAGE.trim() ? matchedV.name : prev.VILLAGE,
          }));
        }
      } else {
        updateAddressMode('CASCADE');
        void hydrateCascadeFromNames(resolvedProv, resolvedReg, resolvedDist);
      }
    }
  };

  const handleUploadKkFile = async (file: File | null | undefined) => {
    if (!file || kkExtracting) return;
    const mimeType = resolveKkMimeType(file);
    if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(mimeType)) {
      const msg = 'Format file harus gambar (JPG, PNG, WEBP) atau PDF.';
      setKkExtractError(msg);
      onToast('error', msg);
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      const msg = 'Ukuran file KK maksimal 12 MB.';
      setKkExtractError(msg);
      onToast('error', msg);
      return;
    }

    lastKkFileRef.current = file;
    setKkExtracting(true);
    setKkExtractError('');
    try {
      const prepared = await prepareKkPayload(file, mimeType);
      const res = await apiFetch<{ ok: boolean; data: KkExtractedData }>('/api/kk/extract', {
        method: 'POST',
        body: JSON.stringify({ fileData: prepared.base64Data, mimeType: prepared.mimeType }),
      });
      const extracted = res.data;
      setKkExtractedResult(extracted);
      applyKkToForm(extracted, { overwriteExisting: false, preferredStudentNo: null });
      onToast(
        'success',
        `KK berhasil diekstrak (${extracted.anggota_keluarga.length} anggota keluarga) & disinkronkan.`
      );
    } catch (err) {
      const msg = extractReadableErrorMessage(err, 'Gagal membaca dokumen Kartu Keluarga.');
      setKkExtractError(msg);
      onToast('error', msg);
    } finally {
      setKkExtracting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isArchiveYear) {
      onToast('error', `Tahun ajaran ${workingYear} berstatus arsip (hanya lihat). Perubahan dibatalkan.`);
      return;
    }
    if (!form.NAME.trim()) {
      setStudentModalTab('biodata');
      onToast('error', 'Nama lengkap siswa wajib diisi.');
      return;
    }
    if (form.PHOTO && form.PHOTO.length > 700000) {
      onToast('error', 'Ukuran foto terlalu besar. Silakan pilih foto yang lebih kecil.');
      return;
    }
    const conflicts = findStudentIdentityConflicts(db.STUDENTS, {
      STUDENT_ID: form.STUDENT_ID || undefined,
      NIK: form.NIK,
      NISN: form.NISN,
    });
    if (conflicts.length > 0) {
      const msg = conflicts
        .map(
          (c) =>
            `${c.field} "${c.value}" sudah terdaftar pada siswa ${c.student.NAME}${
              c.student.NIS ? ` (NIS: ${c.student.NIS})` : ''
            }`
        )
        .join(' & ');
      onToast('error', `${msg}. Penyimpanan dibatalkan.`);
      return;
    }
    if (form.WALI_MODE === 'ORANG_TUA_LAIN') {
      const cleanWali = cleanHumanTextValue(form.WALI_NAME);
      const hasSourceKey = Boolean(cleanHumanTextValue(form.WALI_SOURCE_KEY));
      const fallbackResolved = !hasSourceKey
        ? resolveLinkedWaliKey({
            ...form,
            STUDENT_ID: form.STUDENT_ID || '__NEW__',
          } as Student)
        : null;
      if (!cleanWali || (!hasSourceKey && !fallbackResolved)) {
        setStudentModalTab('biodata');
        onToast(
          'error',
          'Pilih wali dari daftar "Dari Data Orang Tua Lain", atau pilih mode Ayah / Ibu / Manual.'
        );
        return;
      }
    }
    setSaving(true);
    try {
      const normalizedFather = applyDeceasedSuffix(form.FATHER_NAME, form.FATHER_DECEASED);
      const normalizedMother = applyDeceasedSuffix(form.MOTHER_NAME, form.MOTHER_DECEASED);
      let payload = {
        ...form,
        NAME: toProperCase(form.NAME),
        FATHER_NAME: normalizedFather,
        MOTHER_NAME: normalizedMother,
      };
      if (payload.WALI_MODE === 'ORANG_TUA_LAIN' && !cleanHumanTextValue(payload.WALI_SOURCE_KEY)) {
        const fallbackResolved = resolveLinkedWaliKey({
          ...payload,
          STUDENT_ID: payload.STUDENT_ID || '__NEW__',
        } as Student);
        if (fallbackResolved) {
          payload.WALI_SOURCE_KEY = fallbackResolved;
        }
      }
      if (payload.WALI_MODE === 'AYAH' || payload.WALI_MODE === 'IBU' || payload.WALI_MODE === 'ORANG_TUA') {
        payload = applyWaliMode(payload.WALI_MODE, payload);
      }
      payload = normalizeStudentWaliFields(payload);

      await apiFetch('/api/students', {
        method: 'POST',
        body: JSON.stringify({ ...payload, WORKING_YEAR: workingYear }),
      });
      await onRefresh();
      setModalOpen(false);
      onToast('success', 'Biodata siswa berhasil disimpan.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menyimpan siswa');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(
        `/api/students/${deleteTarget.STUDENT_ID}?workingYear=${encodeURIComponent(workingYear)}`,
        { method: 'DELETE' }
      );
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(deleteTarget.STUDENT_ID);
        return next;
      });
      await onRefresh();
      onToast('success', `Siswa ${deleteTarget.NAME} dihapus.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menghapus siswa');
    } finally {
      setDeleteTarget(null);
    }
  };

  const selectedVisibleStudents = useMemo(
    () => sortedYearStudents.filter((s) => selectedIds.has(s.STUDENT_ID)),
    [sortedYearStudents, selectedIds]
  );

  const handleBulkDelete = async () => {
    const ids = selectedVisibleStudents.map((s) => s.STUDENT_ID);
    if (ids.length === 0) {
      setBulkDeleteConfirmOpen(false);
      return;
    }
    setBulkDeleting(true);
    try {
      const res = await apiFetch<{ deleted: number }>('/api/students/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ studentIds: ids, workingYear }),
      });
      setSelectedIds(new Set());
      await onRefresh();
      onToast('success', `Berhasil menghapus ${res.deleted} data siswa terpilih.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menghapus data siswa terpilih');
    } finally {
      setBulkDeleting(false);
      setBulkDeleteConfirmOpen(false);
    }
  };

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsedRows = await parseStudentsExcelFile(file);
      if (parsedRows.length === 0) {
        onToast(
          'error',
          'File Excel tidak memiliki baris data siswa. Pastikan ada header kolom seperti Nama Lengkap, NIS, NISN, atau NIK.'
        );
        return;
      }

      // Enrich NIK via offline backend @lokal-id/core (best-effort; never blocks partial/foreign NIKs)
      const niks = parsedRows.map((r) => r.NIK);
      let nikResults: Array<{
        valid?: boolean;
        gender?: Gender;
        birthDate?: string;
        province?: string;
        regency?: string;
        district?: string;
      }> = [];
      if (niks.some((n) => String(n || '').replace(/\D/g, '').length === 16)) {
        try {
          const nikRes = await apiFetch<{ results: typeof nikResults }>('/api/wilayah/parse-niks', {
            method: 'POST',
            body: JSON.stringify({ niks }),
          });
          nikResults = Array.isArray(nikRes.results) ? nikRes.results : [];
        } catch {
          nikResults = [];
        }
      }

      const enriched = parsedRows.map((row, idx) => {
        const info = nikResults[idx];
        const hasNikInfo = Boolean(info && (info.valid || info.province || info.birthDate));
        return {
          ...row,
          GENDER: row.GENDER || (info?.valid && info.gender ? info.gender : '') || '',
          BIRTH_DATE: row.BIRTH_DATE || (hasNikInfo ? info?.birthDate : '') || '',
          PROVINCE: row.PROVINCE || (hasNikInfo ? info?.province : '') || '',
          REGENCY: row.REGENCY || (hasNikInfo ? info?.regency : '') || '',
          DISTRICT: row.DISTRICT || (hasNikInfo ? info?.district : '') || '',
        };
      });

      const res = await apiFetch<{
        created: number;
        updated: number;
        skipped?: number;
        skippedDetails?: string[];
      }>('/api/students/import', {
        method: 'POST',
        body: JSON.stringify({
          rows: enriched,
          academicYear: workingYear,
          defaultClassId: classFilter !== 'ALL' ? classFilter : '',
        }),
      });
      if (res.created > 0) {
        await onRefresh();
      }
      const skippedCount = res.skipped || 0;
      const sampleReason = res.skippedDetails?.[0] ? ` (${res.skippedDetails[0]})` : '';
      if (res.created === 0 && skippedCount > 0) {
        onToast(
          'info',
          `Tidak ada siswa baru ditambahkan. ${skippedCount} baris dilewati agar tidak menimpa data lama${sampleReason}.`
        );
      } else if (res.created === 0) {
        onToast(
          'error',
          'Tidak ada data siswa yang dapat disimpan. Pastikan kolom Nama Lengkap terisi untuk siswa baru.'
        );
      } else if (skippedCount > 0) {
        onToast(
          'success',
          `Impor berhasil: ${res.created} siswa baru ditambahkan. ${skippedCount} baris dilewati agar tidak menimpa data lama${sampleReason}.`
        );
      } else {
        onToast('success', `Impor berhasil: ${res.created} siswa baru ditambahkan.`);
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal mengimpor file Excel');
    }
  };

  const triggerPrintBiodata = (studentsToPrint: Student[]) => {
    if (studentsToPrint.length === 0) return;
    setPrintStudents(studentsToPrint);
    const prevTitle = document.title;
    if (studentsToPrint.length === 1) {
      const s = studentsToPrint[0];
      const kab = (s.REGENCY || 'Indonesia').replace(/^(Kabupaten|Kota)\s+/i, '').trim();
      document.title = `${s.NAME}-${kab}-bio`;
    } else {
      document.title = `Biodata-Siswa-${workingYear}`;
    }
    setTimeout(() => {
      window.print();
      setTimeout(() => {
        document.title = prevTitle;
        setPrintStudents([]);
      }, 400);
    }, 150);
  };

  const toggleAll = () => {
    if (selectedVisibleStudents.length === sortedYearStudents.length && sortedYearStudents.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(sortedYearStudents.map((s) => s.STUDENT_ID)));
    }
  };

  const toggleOne = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const renderBiodataSheet = (stu: Student) => {
    const arabicTitle =
      stu.GENDER === 'P' ? 'بيانات الطالبة الشخصية' : 'بيانات الطالب الشخصية';
    const fullAddress = [stu.ADDRESS, stu.RT_RW ? `RT/RW ${stu.RT_RW}` : '', stu.VILLAGE, stu.DISTRICT, stu.REGENCY, stu.PROVINCE]
      .filter(Boolean)
      .join(', ');

    const rowsA: Array<[string, string, boolean?]> = [
      ['1. Nama Lengkap', stu.NAME, true],
      ['2. NIS / NISN', `${stu.NIS || '-'} / ${stu.NISN || '-'}`],
      ['3. NIK', stu.NIK || '-'],
      ['4. Nomor KK', stu.KK_NUMBER || '-'],
      ['5. Jenis Kelamin', stu.GENDER === 'P' ? 'Perempuan' : 'Laki-laki'],
      [
        '6. Tempat, Tanggal Lahir',
        `${stu.BIRTH_PLACE || '-'}, ${formatDateDDMMYYYY(stu.BIRTH_DATE) || '-'}`,
      ],
      ['7. Agama', stu.RELIGION || 'Islam'],
      ['8. Nomor Telepon / HP', stu.PHONE || '-'],
    ];

    const rowsB: Array<[string, string]> = [
      ['9. Alamat Lengkap', fullAddress || '-'],
      ['10. Desa / Kelurahan', stu.VILLAGE || '-'],
      ['11. Kecamatan', stu.DISTRICT || '-'],
      ['12. Kabupaten / Kota', stu.REGENCY || '-'],
      ['13. Provinsi', stu.PROVINCE || '-'],
    ];

    const rowsC: Array<[string, string]> = [
      ['14. Nama Ayah', stu.FATHER_NAME || '-'],
      ['15. Nama Ibu', stu.MOTHER_NAME || '-'],
      ['16. Nama Wali', stu.WALI_NAME || '-'],
      ['17. Hubungan Wali', stu.WALI_RELATION || '-'],
      ['18. Alamat Wali', stu.WALI_ADDRESS || '-'],
    ];

    const hasLogo = Boolean(db.SETTINGS.LOGO_FILE_ID);

    return (
      <div
        key={stu.STUDENT_ID}
        data-paper-sheet="true"
        className="print-page-break mx-auto flex w-full max-w-[210mm] flex-col justify-between bg-white px-8 py-7 font-sans text-[13.5px] leading-[1.4] text-black print:min-h-[275mm] print:max-w-none print:px-4 print:py-3"
      >
        <div>
          {/* Top Kop: Nama Pondok & Logo di paling atas */}
          <div className="mb-5 flex items-center justify-between gap-4 border-b-2 border-black pb-3.5">
            {hasLogo && (
              <div className="flex h-[22mm] w-[22mm] shrink-0 items-center justify-center">
                <img
                  src={db.SETTINGS.LOGO_FILE_ID}
                  alt="Logo Pondok"
                  className="h-full w-full object-contain"
                />
              </div>
            )}
            <div className="flex-1 text-center">
              <p className="font-arabic text-[22px] font-bold leading-snug text-black" dir="auto">
                {db.SETTINGS.SCHOOL_NAME}
              </p>
              {db.SETTINGS.INSTITUTION_NAME?.trim() && (
                <p className="mt-0.5 whitespace-pre-line text-[13px] font-bold uppercase leading-snug text-black">
                  {db.SETTINGS.INSTITUTION_NAME.trim()}
                </p>
              )}
              <p className="font-arabic mt-1 text-[20px] font-bold leading-snug text-black" dir="rtl">
                {arabicTitle}
              </p>
            </div>
            {hasLogo && <div className="h-[22mm] w-[22mm] shrink-0" aria-hidden="true" />}
          </div>

          {/* Section A with Photo 3x4 on the right */}
          <div className="mb-5">
            <h3 className="mb-2.5 border-b border-black pb-1 text-[14.5px] font-bold uppercase text-black">
              A. Identitas Peserta Didik
            </h3>
            <div className="flex items-start justify-between gap-5">
              <table className="flex-1 border-collapse font-sans text-[13.5px] text-black">
                <tbody>
                  {rowsA.map(([label, val, isUpperBold]) => (
                    <tr key={label}>
                      <td className="w-[58mm] py-[5px] align-top font-sans text-[13.5px] text-black">
                        {label}
                      </td>
                      <td className="w-[4mm] py-[5px] align-top font-sans text-[13.5px] text-black">
                        :
                      </td>
                      <td
                        className={`py-[5px] align-top font-sans text-[13.5px] text-black ${
                          isUpperBold ? 'font-bold uppercase' : ''
                        }`}
                      >
                        {val}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="mt-1 flex h-[40mm] w-[30mm] shrink-0 items-center justify-center overflow-hidden border border-black bg-white">
                {stu.PHOTO ? (
                  <img
                    src={stu.PHOTO}
                    alt={stu.NAME}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="text-center text-[12px] font-medium text-black">Foto 3x4</span>
                )}
              </div>
            </div>
          </div>

          {/* Section B */}
          <div className="mb-5">
            <h3 className="mb-2.5 border-b border-black pb-1 text-[14.5px] font-bold uppercase text-black">
              B. Alamat Domisili
            </h3>
            <table className="w-full border-collapse font-sans text-[13.5px] text-black">
              <tbody>
                {rowsB.map(([label, val]) => (
                  <tr key={label}>
                    <td className="w-[58mm] py-[5px] align-top font-sans text-[13.5px] text-black">
                      {label}
                    </td>
                    <td className="w-[4mm] py-[5px] align-top font-sans text-[13.5px] text-black">
                      :
                    </td>
                    <td className="py-[5px] align-top font-sans text-[13.5px] text-black">
                      {val}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Section C */}
          <div className="mb-6">
            <h3 className="mb-2.5 border-b border-black pb-1 text-[14.5px] font-bold uppercase text-black">
              C. Identitas Orang Tua &amp; Wali
            </h3>
            <table className="w-full border-collapse font-sans text-[13.5px] text-black">
              <tbody>
                {rowsC.map(([label, val]) => (
                  <tr key={label}>
                    <td className="w-[58mm] py-[5px] align-top font-sans text-[13.5px] text-black">
                      {label}
                    </td>
                    <td className="w-[4mm] py-[5px] align-top font-sans text-[13.5px] text-black">
                      :
                    </td>
                    <td className="py-[5px] align-top font-sans text-[13.5px] text-black">
                      {val}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Signature Block */}
        <div className="mt-6 flex justify-end font-sans text-[13.5px] text-black">
          <div className="w-72 text-center">
            <p>
              {db.SETTINGS.CITY || 'Kota'},{' '}
              {formatDateDDMMYYYY(normalizeDateToISO(stu.KEDATANGAN) || stu.KEDATANGAN) || '-'}
            </p>
            <p className="mt-1">Kepala Sekolah,</p>
            <div className="my-0.5 flex h-20 items-center justify-center overflow-hidden py-1">
              {db.SETTINGS.PRINCIPAL_SIGNATURE && (
                <img
                  src={db.SETTINGS.PRINCIPAL_SIGNATURE}
                  alt="Tanda tangan Kepala Muadalah"
                  className="max-h-full max-w-[155px] object-contain mix-blend-multiply"
                />
              )}
            </div>
            <p className="font-bold underline">{db.SETTINGS.PRINCIPAL_NAME}</p>
            {db.SETTINGS.PRINCIPAL_NIP && <p>NIP. {db.SETTINGS.PRINCIPAL_NIP}</p>}
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="no-print space-y-5">
        {/* Action Toolbar — 1 Baris (Pencarian digabung di Header) */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DED7C8] bg-white p-3.5 shadow-[0_1px_3px_rgba(0,0,0,0.02)] lg:flex-nowrap">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 lg:flex-nowrap">
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              aria-label="Filter Kelas"
              className="max-w-[150px] shrink-0 rounded-lg border border-[#DED7C8] bg-white px-2.5 py-2 text-xs text-[#1B2421] focus:border-[#0A5C43] focus:outline-none sm:text-sm"
            >
              <option value="ALL">Semua Kelas</option>
              {yearClasses.map((c) => (
                <option key={c.CLASS_ID} value={c.CLASS_ID}>
                  {c.CLASS_NAME}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'AKTIF_SKORS' | StudentStatus)}
              aria-label="Filter Status"
              className="shrink-0 rounded-lg border border-[#DED7C8] bg-white px-2.5 py-2 text-xs text-[#1B2421] focus:border-[#0A5C43] focus:outline-none sm:text-sm"
            >
              <option value="AKTIF_SKORS">Status: Aktif &amp; Skors</option>
              <option value="AKTIF">Status: Aktif</option>
              <option value="SKORS">Status: Skors</option>
              <option value="NONAKTIF">Status: Nonaktif</option>
              <option value="ALL">Semua Status</option>
            </select>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5 lg:flex-nowrap">
            {!isPublik && selectedVisibleStudents.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => triggerPrintBiodata(selectedVisibleStudents)}
                  title={`Cetak Biodata (${selectedVisibleStudents.length} siswa)`}
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#0A5C43] bg-white px-2.5 py-2 text-xs font-semibold text-[#0A5C43] hover:bg-[#E8F3EE]"
                >
                  <Printer className="h-3.5 w-3.5 shrink-0" />
                  <span>Cetak ({selectedVisibleStudents.length})</span>
                </button>
                {canEdit && (
                  <button
                    type="button"
                    disabled={bulkDeleting}
                    onClick={() => setBulkDeleteConfirmOpen(true)}
                    title={`Hapus Terpilih (${selectedVisibleStudents.length} siswa)`}
                    className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-red-300 bg-red-50 px-2.5 py-2 text-xs font-semibold text-[#C53030] hover:bg-red-100 disabled:opacity-60"
                  >
                    <Trash2 className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {bulkDeleting
                        ? 'Menghapus...'
                        : `Hapus (${selectedVisibleStudents.length})`}
                    </span>
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => {
                setStatScope(statusFilter === 'NONAKTIF' || statusFilter === 'SKORS' || statusFilter === 'ALL' ? 'ALL' : 'AKTIF');
                setSelectedStatTab(null);
                setOrphanSubFilter('ALL');
                setStatsModalOpen(true);
              }}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#DED7C8] bg-[#FCFAF6] px-2.5 py-2 text-xs font-semibold text-[#0A5C43] hover:bg-[#E8F3EE]"
            >
              <BarChart3 className="h-3.5 w-3.5 shrink-0" />
              <span>Statistik</span>
            </button>

            {!isPublik && (
              <div className="relative shrink-0" ref={excelMenuRef}>
                <input
                  ref={excelInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,.ods"
                  onChange={handleImportExcel}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => setExcelMenuOpen((prev) => !prev)}
                  aria-expanded={excelMenuOpen}
                  aria-haspopup="menu"
                  title="Menu Excel (Template, Impor, Ekspor)"
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#DED7C8] bg-white px-2.5 py-2 text-xs font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
                >
                  <ExcelIcon className="h-3.5 w-3.5 shrink-0" />
                  <span>Excel</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-[#53625C] transition-transform ${
                      excelMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {excelMenuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 z-40 mt-2 w-48 overflow-hidden rounded-xl border border-[#DED7C8] bg-white py-1.5 shadow-xl"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setExcelMenuOpen(false);
                        downloadStudentTemplate(yearClasses);
                      }}
                      className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-[#1B2421] hover:bg-[#E8F3EE]"
                    >
                      <ExcelIcon className="h-4 w-4 shrink-0" />
                      <span>Template Excel</span>
                    </button>
                    {canEdit && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setExcelMenuOpen(false);
                          excelInputRef.current?.click();
                        }}
                        className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-[#1B2421] hover:bg-[#E8F3EE]"
                      >
                        <Upload className="h-4 w-4 shrink-0 text-[#0A5C43]" />
                        <span>Import Excel</span>
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setExcelMenuOpen(false);
                        exportStudentsToExcel(sortedYearStudents, db.CLASSES);
                      }}
                      className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-[#1B2421] hover:bg-[#E8F3EE]"
                    >
                      <ExcelIcon className="h-4 w-4 shrink-0" />
                      <span>Export Excel</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {canEdit && (
              <button
                type="button"
                onClick={openAdd}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0A5C43] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#074532]"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span>Tambah Siswa</span>
              </button>
            )}
          </div>
        </div>

        {/* Students Table */}
        <div className="overflow-hidden rounded-xl border border-[#DED7C8] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.02)]">
          <div className="max-h-[70vh] overflow-auto">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 z-20 bg-[#063828] text-white">
                <tr className="border-b border-[#042419] bg-[#063828] text-xs font-semibold text-white">
                  {!isPublik && (
                    <th className="w-10 px-4 py-3">
                      <button type="button" onClick={toggleAll} aria-label="Pilih semua">
                        {selectedVisibleStudents.length === sortedYearStudents.length && sortedYearStudents.length > 0 ? (
                          <CheckSquare className="h-4 w-4 text-white" />
                        ) : (
                          <Square className="h-4 w-4 text-white/75" />
                        )}
                      </button>
                    </th>
                  )}
                  <th className="w-16 px-3 py-3 text-center">Foto</th>
                  <th className="w-12 px-3 py-3 text-center">No</th>
                  <SortableTh
                    label="NISN"
                    sortKey="nisn"
                    sort={sort}
                    onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                    className="px-3 py-3"
                  />
                  <SortableTh
                    label="Nama"
                    sortKey="name"
                    sort={sort}
                    onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                    className="px-3 py-3"
                  />
                  <SortableTh
                    label="Kelas"
                    sortKey="className"
                    sort={sort}
                    onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                    className="px-3 py-3"
                  />
                  <SortableTh
                    label="Tgl Lahir"
                    sortKey="birthDate"
                    sort={sort}
                    onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                    className="px-3 py-3"
                  />
                  <SortableTh
                    label="Kabupaten"
                    sortKey="region"
                    sort={sort}
                    onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                    className="px-3 py-3"
                  />
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE6DA]">
                {sortedYearStudents.length === 0 ? (
                  <tr>
                    <td colSpan={isPublik ? 8 : 9} className="py-10 text-center text-sm text-[#53625C]">
                      Tidak ada data siswa yang sesuai filter.
                    </td>
                  </tr>
                ) : (
                  pagedYearStudents.map((s, idx) => {
                    const rowNo = (safePage - 1) * pageSize + idx + 1;
                    const isSkors = s.STATUS === 'SKORS';
                    const skorsTextClass = 'text-yellow-600 dark:text-yellow-400';

                    return (
                    <tr
                      key={s.STUDENT_ID}
                      className={isSkors ? 'bg-yellow-500/10 hover:bg-yellow-500/15' : 'hover:bg-[#FCFAF6]'}
                    >
                      {!isPublik && (
                        <td className="px-4 py-2.5">
                          <button type="button" onClick={() => toggleOne(s.STUDENT_ID)}>
                            {selectedIds.has(s.STUDENT_ID) ? (
                              <CheckSquare className="h-4 w-4 text-[#0A5C43]" />
                            ) : (
                              <Square className="h-4 w-4 text-[#53625C]" />
                            )}
                          </button>
                        </td>
                      )}
                      <td className="px-3 py-2 text-center">
                        {s.PHOTO ? (
                          <img
                            src={s.PHOTO}
                            alt={`Foto ${toProperCase(s.NAME)}`}
                            className="mx-auto h-11 w-9 rounded-md border border-[#DED7C8] object-cover shadow-2xs"
                            loading="lazy"
                          />
                        ) : (
                          <div
                            aria-label={`Belum ada foto ${toProperCase(s.NAME)}`}
                            className="mx-auto flex h-11 w-9 items-center justify-center rounded-md border border-[#DED7C8] bg-[#ECE6DA] text-[#53625C] dark:border-white/15 dark:bg-white/[0.06]"
                          >
                            <User className="h-4 w-4" />
                          </div>
                        )}
                      </td>
                      <td className={`px-3 py-2.5 text-center font-mono text-xs tabular-nums ${isSkors ? skorsTextClass : 'text-[#53625C]'}`}>
                        {rowNo}
                      </td>
                      <td className={`px-3 py-2.5 font-mono text-xs tabular-nums ${isSkors ? skorsTextClass : 'text-[#1B2421]'}`}>
                        {s.NISN || '-'}
                      </td>
                      <td className={`px-3 py-2.5 font-semibold ${isSkors ? skorsTextClass : 'text-[#1B2421]'}`}>
                        <div>{toProperCase(s.NAME)}</div>
                        {s.STATUS !== 'AKTIF' && (
                          <div className={`font-mono text-xs font-normal ${isSkors ? 'text-yellow-600/80 dark:text-yellow-400/80' : 'text-[#C53030]'}`}>
                            {s.STATUS === 'NONAKTIF' ? 'NON AKTIF' : 'SKORS'}
                          </div>
                        )}
                      </td>
                      <td className={`px-3 py-2.5 text-xs font-medium ${isSkors ? skorsTextClass : 'text-[#1B2421]'}`}>
                        {classMap.get(s.CLASS_ID)?.CLASS_NAME || '-'}
                      </td>
                      <td className={`px-3 py-2.5 font-mono text-xs tabular-nums ${isSkors ? skorsTextClass : 'text-[#1B2421]'}`}>
                        {formatDateDDMMYYYY(s.BIRTH_DATE) || '-'}
                      </td>
                      <td className={`px-3 py-2.5 text-xs ${isSkors ? skorsTextClass : 'text-[#1B2421]'}`}>
                        {s.REGENCY || '-'}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewBio(s)}
                            className="rounded-lg border border-[#DED7C8] bg-white p-1.5 text-[#0A5C43] transition-colors hover:bg-[#E8F3EE]"
                            title={isPublik ? 'Lihat Biodata Siswa' : 'Lihat & Cetak Biodata'}
                            aria-label="Biodata"
                          >
                            {isPublik ? <Eye className="h-3.5 w-3.5" /> : <Printer className="h-3.5 w-3.5" />}
                          </button>
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEdit(s)}
                                className="rounded-lg border border-[#DED7C8] bg-white p-1.5 text-[#0A5C43] transition-colors hover:bg-[#E8F3EE]"
                                title="Edit Biodata Siswa"
                                aria-label="Edit"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(s)}
                                className="rounded-lg border border-red-200 bg-white p-1.5 text-[#C53030] transition-colors hover:bg-red-50"
                                title="Hapus"
                                aria-label="Hapus"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#DED7C8] bg-[#FCFAF6] px-4 py-3">
            <div className="flex flex-wrap items-center gap-3 text-sm text-[#53625C]">
              <span>
                Menampilkan{' '}
                <strong className="font-mono text-[#1B2421]">
                  {sortedYearStudents.length === 0 ? 0 : (safePage - 1) * pageSize + 1}
                </strong>
                {' – '}
                <strong className="font-mono text-[#1B2421]">
                  {Math.min(safePage * pageSize, sortedYearStudents.length)}
                </strong>{' '}
                dari{' '}
                <strong className="font-mono text-[#1B2421]">{sortedYearStudents.length}</strong>{' '}
                siswa
              </span>
              <select
                aria-label="Jumlah baris per halaman"
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                className="rounded-lg border border-[#DED7C8] bg-white px-2.5 py-1 text-sm font-medium text-[#1B2421]"
              >
                {[10, 25, 50, 100].map((sz) => (
                  <option key={sz} value={sz}>
                    {sz} / halaman
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-[#DED7C8] bg-white px-3 py-1.5 text-sm font-semibold text-[#1B2421] hover:bg-[#FCFAF6] disabled:opacity-45"
              >
                <ChevronLeft className="h-4 w-4" />
                <span>Sebelumnya</span>
              </button>
              <span className="px-2.5 font-mono text-sm font-semibold text-[#1B2421]">
                Hal {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-[#DED7C8] bg-white px-3 py-1.5 text-sm font-semibold text-[#1B2421] hover:bg-[#FCFAF6] disabled:opacity-45"
              >
                <span>Berikutnya</span>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Add/Edit Student Modal */}
        {modalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
            <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-[#DED7C8] bg-white shadow-2xl">
              <div className="sticky top-0 z-10 border-b border-[#DED7C8] bg-white px-6 pt-4 pb-0">
                <div className="flex items-center justify-between pb-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h3 className="text-base font-bold text-[#1B2421]">
                      {form.STUDENT_ID ? 'Edit Biodata Siswa' : 'Tambah Siswa Baru'}
                    </h3>
                    <span className="rounded-md border border-[#0A5C43]/25 bg-[#E8F3EE] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#0A5C43]">
                      Riwayat dari TA {form.ENTRY_YEAR || workingYear}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="rounded-lg p-1 text-[#53625C] hover:bg-[#ECE6DA]"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div className="pb-3">
                  <DynamicTabs
                    layoutId="student-modal-tabs"
                    size="sm"
                    value={studentModalTab}
                    onChange={setStudentModalTab}
                    tabs={[
                      { id: 'biodata', label: '1. Biodata Utama' },
                      { id: 'keluarga', label: '2. Data Keluarga' },
                      { id: 'tambahan', label: '3. Data Tambahan Siswa' },
                    ]}
                  />
                </div>
              </div>

              <form onSubmit={handleSave} className="space-y-6 p-6">
                <TabContentReveal activeKey={studentModalTab}>
                {studentModalTab === 'biodata' && (
                <>
                {/* Identity & Photo */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                      NIK (16 Digit — Auto Deteksi Wilayah &amp; TTL)
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        value={form.NIK}
                        maxLength={16}
                        onChange={(e) => {
                          const v = e.target.value.replace(/\D/g, '');
                          if (v.length === 16) {
                            setForm((prev) => ({ ...prev, NIK: v }));
                            void handleNikLookup(v);
                          } else {
                            setNikRegion(null);
                            setVillages([]);
                            setForm((prev) => ({
                              ...prev,
                              NIK: v,
                              ...(addressModeRef.current === 'NIK'
                                ? { PROVINCE: '', REGENCY: '', DISTRICT: '', VILLAGE: '' }
                                : {}),
                            }));
                          }
                        }}
                        placeholder="330201..."
                        className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 font-mono text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleNikLookup(form.NIK)}
                        className="shrink-0 rounded-lg border border-[#DED7C8] bg-white px-2.5 text-xs font-semibold text-[#0A5C43] hover:bg-[#E8F3EE]"
                        title="Deteksi Wilayah NIK"
                      >
                        <Sparkles className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                      Nomor Kartu Keluarga (KK)
                    </label>
                    <input
                      value={form.KK_NUMBER}
                      maxLength={16}
                      onChange={(e) => handleKkNumberChange(e.target.value)}
                      className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 font-mono text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                      NIS / NISN
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        placeholder="NIS"
                        value={form.NIS}
                        onChange={(e) => setForm({ ...form, NIS: e.target.value })}
                        className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 font-mono text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                      />
                      <input
                        placeholder="NISN"
                        value={form.NISN}
                        onChange={(e) => setForm({ ...form, NISN: e.target.value })}
                        className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 font-mono text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {siblingMatch && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#0A5C43]/25 bg-[#E8F3EE] px-4 py-3 text-xs text-[#1B2421]">
                    <div className="flex items-center gap-2">
                      <UserCheck className="h-4 w-4 text-[#0A5C43]" />
                      <span>
                        No. KK cocok dengan <strong>{siblingMatch.NAME}</strong> (saudara). Nama Ayah &amp; Ibu otomatis diisi; salin juga alamat &amp; no. HP?
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const copiedProv = siblingMatch.PROVINCE || '';
                        const copiedReg = siblingMatch.REGENCY || '';
                        const copiedDist = siblingMatch.DISTRICT || '';
                        const differsFromNik =
                          Boolean(copiedProv || copiedReg || copiedDist) &&
                          (!nikRegion?.province ||
                            !isSameWilayahName(copiedProv, nikRegion.province) ||
                            !isSameWilayahName(copiedReg, nikRegion.regency) ||
                            !isSameWilayahName(copiedDist, nikRegion.district));
                        if (differsFromNik) {
                          updateAddressMode('CASCADE');
                          void hydrateCascadeFromNames(copiedProv, copiedReg, copiedDist);
                        }
                        setForm((prev) => {
                          const fatherDec = isParentDeceased(siblingMatch.FATHER_NAME, siblingMatch.FATHER_DECEASED);
                          const motherDec = isParentDeceased(siblingMatch.MOTHER_NAME, siblingMatch.MOTHER_DECEASED);
                          const next = {
                            ...prev,
                            FATHER_DECEASED: fatherDec,
                            MOTHER_DECEASED: motherDec,
                            FATHER_NAME: applyDeceasedSuffix(siblingMatch.FATHER_NAME, fatherDec),
                            MOTHER_NAME: applyDeceasedSuffix(siblingMatch.MOTHER_NAME, motherDec),
                            SIBLING_COUNT: prev.SIBLING_COUNT || siblingMatch.SIBLING_COUNT || '',
                            ADDRESS: siblingMatch.ADDRESS,
                            RT_RW: siblingMatch.RT_RW,
                            VILLAGE: siblingMatch.VILLAGE,
                            DISTRICT: copiedDist,
                            REGENCY: copiedReg,
                            PROVINCE: copiedProv,
                            PHONE: siblingMatch.PHONE,
                            FATHER_NIK: prev.FATHER_NIK || siblingMatch.FATHER_NIK || '',
                            MOTHER_NIK: prev.MOTHER_NIK || siblingMatch.MOTHER_NIK || '',
                            FATHER_EDU_LEVEL: prev.FATHER_EDU_LEVEL || siblingMatch.FATHER_EDU_LEVEL || '',
                            FATHER_EDU_SCHOOL: prev.FATHER_EDU_SCHOOL || siblingMatch.FATHER_EDU_SCHOOL || '',
                            MOTHER_EDU_LEVEL: prev.MOTHER_EDU_LEVEL || siblingMatch.MOTHER_EDU_LEVEL || '',
                            MOTHER_EDU_SCHOOL: prev.MOTHER_EDU_SCHOOL || siblingMatch.MOTHER_EDU_SCHOOL || '',
                            FATHER_JOB: prev.FATHER_JOB || siblingMatch.FATHER_JOB || '',
                            MOTHER_JOB: prev.MOTHER_JOB || siblingMatch.MOTHER_JOB || '',
                            FATHER_INCOME: prev.FATHER_INCOME || siblingMatch.FATHER_INCOME || '',
                            MOTHER_INCOME: prev.MOTHER_INCOME || siblingMatch.MOTHER_INCOME || '',
                            FATHER_ISLAMIC_ORG: prev.FATHER_ISLAMIC_ORG || siblingMatch.FATHER_ISLAMIC_ORG || '',
                            MOTHER_ISLAMIC_ORG: prev.MOTHER_ISLAMIC_ORG || siblingMatch.MOTHER_ISLAMIC_ORG || '',
                            FATHER_NONFORMAL_EDU: prev.FATHER_NONFORMAL_EDU || siblingMatch.FATHER_NONFORMAL_EDU || '',
                            MOTHER_NONFORMAL_EDU: prev.MOTHER_NONFORMAL_EDU || siblingMatch.MOTHER_NONFORMAL_EDU || '',
                          };
                          return next.WALI_MODE === 'AYAH' ||
                            next.WALI_MODE === 'IBU' ||
                            next.WALI_MODE === 'ORANG_TUA'
                            ? applyWaliMode(next.WALI_MODE, next)
                            : next;
                        });
                      }}
                      className="rounded-lg bg-[#0A5C43] px-3 py-1.5 font-semibold text-white hover:bg-[#074532]"
                    >
                      Salin Alamat &amp; Keluarga
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div className="md:col-span-2">
                    <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                      Nama Lengkap Siswa *
                    </label>
                    <input
                      required
                      value={form.NAME}
                      onChange={(e) => setForm({ ...form, NAME: e.target.value })}
                      onBlur={() =>
                        setForm((prev) => ({
                          ...prev,
                          NAME: toProperCase(prev.NAME),
                        }))
                      }
                      className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                      Jenis Kelamin
                    </label>
                    <select
                      value={form.GENDER}
                      onChange={(e) => setForm({ ...form, GENDER: e.target.value as Gender })}
                      className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                    >
                      <option value="L">Laki-laki (L)</option>
                      <option value="P">Perempuan (P)</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                      Tempat Lahir
                    </label>
                    <input
                      value={form.BIRTH_PLACE}
                      onChange={(e) => setForm({ ...form, BIRTH_PLACE: e.target.value })}
                      className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                      Tanggal Lahir (dd/mm/yyyy)
                    </label>
                    <DateInputDDMMYYYY
                      value={form.BIRTH_DATE}
                      onChange={(v) => setForm({ ...form, BIRTH_DATE: v })}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                      Kelas ({workingYear})
                    </label>
                    <select
                      value={form.CLASS_ID}
                      onChange={(e) => setForm({ ...form, CLASS_ID: e.target.value })}
                      className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                    >
                      <option value="">-- Pilih Kelas --</option>
                      {yearClasses.map((c) => (
                        <option key={c.CLASS_ID} value={c.CLASS_ID}>
                          {c.CLASS_NAME}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-3">
                    <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                      Urutan Anak dalam Keluarga
                    </label>
                    <div className="flex flex-wrap items-center gap-2 text-sm text-[#1B2421]">
                      <span>Anak ke</span>
                      <input
                        type="number"
                        min={1}
                        max={99}
                        value={form.CHILD_ORDER || ''}
                        onChange={(e) =>
                          setForm({ ...form, CHILD_ORDER: e.target.value.replace(/\D/g, '') })
                        }
                        placeholder="1"
                        className="w-24 rounded-lg border border-[#DED7C8] bg-white px-3 py-1.5 text-center font-mono text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                      />
                      <span>dari</span>
                      <input
                        type="number"
                        min={1}
                        max={99}
                        value={form.SIBLING_COUNT || ''}
                        onChange={(e) =>
                          setForm({ ...form, SIBLING_COUNT: e.target.value.replace(/\D/g, '') })
                        }
                        placeholder="2"
                        className="w-24 rounded-lg border border-[#DED7C8] bg-white px-3 py-1.5 text-center font-mono text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                      />
                      <span>bersaudara</span>
                    </div>
                  </div>
                </div>

                {/* Address */}
                <div className="space-y-4 rounded-xl border border-[#DED7C8] bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wide text-[#1B2421]">
                      Alamat Domisili
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSwitchAddressMode('NIK')}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                          addressMode === 'NIK'
                            ? 'bg-[#0A5C43] text-white'
                            : 'border border-[#DED7C8] bg-[#FCFAF6] text-[#1B2421] hover:bg-[#E8F3EE]'
                        }`}
                      >
                        Sesuai NIK (Default)
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSwitchAddressMode('CASCADE')}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                          addressMode === 'CASCADE'
                            ? 'bg-[#0A5C43] text-white'
                            : 'border border-[#DED7C8] bg-[#FCFAF6] text-[#1B2421] hover:bg-[#E8F3EE]'
                        }`}
                      >
                        Berbeda dengan NIK (Pilih Wilayah)
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <div className="md:col-span-2">
                      <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                        Alamat Jalan / Dusun
                      </label>
                      <input
                        value={form.ADDRESS}
                        onChange={(e) => {
                          const nextAddress = e.target.value;
                          setForm((prev) => ({
                            ...prev,
                            ADDRESS: nextAddress,
                            ...(prev.WALI_MODE === 'AYAH' ||
                            prev.WALI_MODE === 'IBU' ||
                            prev.WALI_MODE === 'ORANG_TUA'
                              ? { WALI_ADDRESS: nextAddress }
                              : {}),
                          }));
                        }}
                        className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#1B2421]">RT / RW</label>
                      <input
                        value={form.RT_RW}
                        placeholder="001/002"
                        onChange={(e) => setForm({ ...form, RT_RW: e.target.value })}
                        className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 font-mono text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                      />
                    </div>
                  </div>

                  {addressMode === 'NIK' ? (
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                            1. Provinsi <span className="font-normal text-[#53625C]">(Otomatis dari NIK)</span>
                          </label>
                          <input
                            readOnly
                            value={form.PROVINCE}
                            placeholder="Otomatis terisi dari 16 digit NIK"
                            className="w-full rounded-lg border border-[#DED7C8] bg-[#FCFAF6] px-3 py-2 text-sm text-[#1B2421] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                            2. Kabupaten / Kota <span className="font-normal text-[#53625C]">(Otomatis dari NIK)</span>
                          </label>
                          <input
                            readOnly
                            value={form.REGENCY}
                            placeholder="Otomatis terisi dari 16 digit NIK"
                            className="w-full rounded-lg border border-[#DED7C8] bg-[#FCFAF6] px-3 py-2 text-sm text-[#1B2421] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                            3. Kecamatan <span className="font-normal text-[#53625C]">(Otomatis dari NIK)</span>
                          </label>
                          <input
                            readOnly
                            value={form.DISTRICT}
                            placeholder="Otomatis terisi dari 16 digit NIK"
                            className="w-full rounded-lg border border-[#DED7C8] bg-[#FCFAF6] px-3 py-2 text-sm text-[#1B2421] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                            4. Desa / Kelurahan
                          </label>
                          {villages.length > 0 ? (
                            <select
                              value={form.VILLAGE}
                              onChange={(e) => setForm({ ...form, VILLAGE: e.target.value })}
                              className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            >
                              <option value="">-- Pilih Desa/Kelurahan --</option>
                              {form.VILLAGE &&
                                !villages.some((v) => v.name === form.VILLAGE) && (
                                  <option value={form.VILLAGE}>{form.VILLAGE}</option>
                                )}
                              {villages.map((v) => (
                                <option key={v.code} value={v.name}>
                                  {v.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              value={form.VILLAGE}
                              onChange={(e) => setForm({ ...form, VILLAGE: e.target.value })}
                              placeholder="Isi NIK 16 digit atau tulis desa/kelurahan"
                              className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                          )}
                        </div>
                      </div>
                      {form.NIK.replace(/\D/g, '').length === 16 && nikRegion && !nikRegion.province && (
                        <p className="text-[11px] font-medium text-[#8A6112]">
                          Wilayah NIK tidak terdeteksi secara otomatis. Silakan klik &ldquo;Berbeda dengan NIK (Pilih Wilayah)&rdquo; untuk memilih Provinsi–Desa.
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                          1. Provinsi
                        </label>
                        <select
                          value={selectedProvinceCode}
                          disabled={Boolean(loadingWilayah.provinces)}
                          onChange={(e) => void handleCascadeProvinceChange(e.target.value)}
                          className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none disabled:bg-[#ECE6DA]"
                        >
                          <option value="">
                            {loadingWilayah.provinces
                              ? 'Memuat daftar provinsi...'
                              : form.PROVINCE && !selectedProvinceCode
                                ? `${form.PROVINCE} (Pilih ulang provinsi)`
                                : '-- Pilih Provinsi --'}
                          </option>
                          {provinceOptions.map((p) => (
                            <option key={p.code} value={p.code}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                          2. Kabupaten / Kota
                        </label>
                        <select
                          value={selectedRegencyCode}
                          disabled={!selectedProvinceCode || Boolean(loadingWilayah.regencies)}
                          onChange={(e) => void handleCascadeRegencyChange(e.target.value)}
                          className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none disabled:bg-[#ECE6DA] disabled:text-[#53625C]"
                        >
                          <option value="">
                            {!selectedProvinceCode
                              ? '-- Pilih Provinsi dahulu --'
                              : loadingWilayah.regencies
                                ? 'Memuat kabupaten/kota...'
                                : form.REGENCY && !selectedRegencyCode
                                  ? `${form.REGENCY} (Pilih ulang kabupaten/kota)`
                                  : '-- Pilih Kabupaten / Kota --'}
                          </option>
                          {regencyOptions.map((r) => (
                            <option key={r.code} value={r.code}>
                              {r.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                          3. Kecamatan
                        </label>
                        <select
                          value={selectedDistrictCode}
                          disabled={!selectedRegencyCode || Boolean(loadingWilayah.districts)}
                          onChange={(e) => void handleCascadeDistrictChange(e.target.value)}
                          className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none disabled:bg-[#ECE6DA] disabled:text-[#53625C]"
                        >
                          <option value="">
                            {!selectedRegencyCode
                              ? '-- Pilih Kabupaten/Kota dahulu --'
                              : loadingWilayah.districts
                                ? 'Memuat kecamatan...'
                                : form.DISTRICT && !selectedDistrictCode
                                  ? `${form.DISTRICT} (Pilih ulang kecamatan)`
                                  : '-- Pilih Kecamatan --'}
                          </option>
                          {districtOptions.map((d) => (
                            <option key={d.code} value={d.code}>
                              {d.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                          4. Desa / Kelurahan
                        </label>
                        <select
                          value={form.VILLAGE}
                          disabled={!selectedDistrictCode || Boolean(loadingWilayah.villages)}
                          onChange={(e) => setForm({ ...form, VILLAGE: e.target.value })}
                          className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none disabled:bg-[#ECE6DA] disabled:text-[#53625C]"
                        >
                          <option value="">
                            {!selectedDistrictCode
                              ? '-- Pilih Kecamatan dahulu --'
                              : loadingWilayah.villages
                                ? 'Memuat desa/kelurahan...'
                                : '-- Pilih Desa / Kelurahan --'}
                          </option>
                          {form.VILLAGE &&
                            !cascadeVillages.some((v) => v.name === form.VILLAGE) && (
                              <option value={form.VILLAGE}>{form.VILLAGE}</option>
                            )}
                          {cascadeVillages.map((v) => (
                            <option key={v.code} value={v.name}>
                              {v.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                        Kedatangan / Tanggal Masuk (dd/mm/yyyy)
                      </label>
                      <DateInputDDMMYYYY
                        value={normalizeDateToISO(form.KEDATANGAN)}
                        onChange={(v) => setForm({ ...form, KEDATANGAN: v })}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                        No. HP Orang Tua / Wali
                      </label>
                      <input
                        value={form.PHONE}
                        onChange={(e) => setForm({ ...form, PHONE: e.target.value })}
                        className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 font-mono text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Parents & Wali Mode */}
                <div className="space-y-4 rounded-xl border border-[#DED7C8] bg-white p-4">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <label className="block text-xs font-semibold text-[#1B2421]">
                          Nama Ayah Kandung
                        </label>
                        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[#1B2421]">
                          <input
                            type="checkbox"
                            checked={Boolean(form.FATHER_DECEASED)}
                            onChange={(e) => {
                              const deceased = e.target.checked;
                              const nextName = applyDeceasedSuffix(form.FATHER_NAME, deceased);
                              const updated = {
                                ...form,
                                FATHER_DECEASED: deceased,
                                FATHER_NAME: nextName,
                              };
                              setForm(
                                updated.WALI_MODE === 'AYAH' || updated.WALI_MODE === 'ORANG_TUA'
                                  ? applyWaliMode(updated.WALI_MODE, updated)
                                  : updated
                              );
                            }}
                            className="h-3.5 w-3.5 rounded border-[#DED7C8] text-[#0A5C43] focus:ring-[#0A5C43]"
                          />
                          <span>Sudah wafat (alm)</span>
                        </label>
                      </div>
                      <input
                        value={form.FATHER_NAME}
                        onChange={(e) => {
                          const updated = { ...form, FATHER_NAME: e.target.value };
                          setForm(
                            updated.WALI_MODE === 'AYAH' || updated.WALI_MODE === 'ORANG_TUA'
                              ? applyWaliMode(updated.WALI_MODE, updated)
                              : updated
                          );
                        }}
                        onBlur={() => {
                          if (form.FATHER_DECEASED && form.FATHER_NAME.trim()) {
                            const nextName = applyDeceasedSuffix(form.FATHER_NAME, true);
                            const updated = { ...form, FATHER_NAME: nextName };
                            setForm(
                              updated.WALI_MODE === 'AYAH' || updated.WALI_MODE === 'ORANG_TUA'
                                ? applyWaliMode(updated.WALI_MODE, updated)
                                : updated
                            );
                          }
                        }}
                        className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <label className="block text-xs font-semibold text-[#1B2421]">
                          Nama Ibu Kandung
                        </label>
                        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[#1B2421]">
                          <input
                            type="checkbox"
                            checked={Boolean(form.MOTHER_DECEASED)}
                            onChange={(e) => {
                              const deceased = e.target.checked;
                              const nextName = applyDeceasedSuffix(form.MOTHER_NAME, deceased);
                              const updated = {
                                ...form,
                                MOTHER_DECEASED: deceased,
                                MOTHER_NAME: nextName,
                              };
                              setForm(
                                updated.WALI_MODE === 'IBU' || updated.WALI_MODE === 'ORANG_TUA'
                                  ? applyWaliMode(updated.WALI_MODE, updated)
                                  : updated
                              );
                            }}
                            className="h-3.5 w-3.5 rounded border-[#DED7C8] text-[#0A5C43] focus:ring-[#0A5C43]"
                          />
                          <span>Sudah wafat (alm)</span>
                        </label>
                      </div>
                      <input
                        value={form.MOTHER_NAME}
                        onChange={(e) => {
                          const updated = { ...form, MOTHER_NAME: e.target.value };
                          setForm(
                            updated.WALI_MODE === 'IBU' || updated.WALI_MODE === 'ORANG_TUA'
                              ? applyWaliMode(updated.WALI_MODE, updated)
                              : updated
                          );
                        }}
                        onBlur={() => {
                          if (form.MOTHER_DECEASED && form.MOTHER_NAME.trim()) {
                            const nextName = applyDeceasedSuffix(form.MOTHER_NAME, true);
                            const updated = { ...form, MOTHER_NAME: nextName };
                            setForm(
                              updated.WALI_MODE === 'IBU' || updated.WALI_MODE === 'ORANG_TUA'
                                ? applyWaliMode(updated.WALI_MODE, updated)
                                : updated
                            );
                          }
                        }}
                        className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <span className="mb-1.5 block text-xs font-semibold text-[#1B2421]">
                      Input Wali
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          { mode: 'AYAH', label: 'Ayah (Default)' },
                          { mode: 'IBU', label: 'Ibu' },
                          { mode: 'ORANG_TUA_LAIN', label: 'Dari Data Orang Tua Lain' },
                          { mode: 'MANUAL', label: 'Manual' },
                        ] as Array<{ mode: WaliMode; label: string }>
                      ).map(({ mode, label }) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => {
                            setForm((prev) => applyWaliMode(mode, prev));
                            if (mode === 'ORANG_TUA_LAIN') {
                              if (form.WALI_MODE !== 'ORANG_TUA_LAIN') {
                                setParentSearch('');
                              }
                              setParentDropdownOpen(true);
                            } else {
                              setParentSearch('');
                              setParentDropdownOpen(false);
                            }
                          }}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                            form.WALI_MODE === mode
                              ? 'bg-[#0A5C43] text-white'
                              : 'border border-[#DED7C8] bg-[#FCFAF6] text-[#1B2421] hover:bg-[#E8F3EE]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {form.WALI_MODE === 'ORANG_TUA_LAIN' && (
                    <div ref={parentDropdownRef} className="relative rounded-xl border border-[#0A5C43]/25 bg-[#E8F3EE]/60 p-3">
                      <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                        Cari &amp; Pilih dari Data Orang Tua Siswa Lain
                      </label>
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#53625C]" />
                        <input
                          value={parentSearch}
                          onFocus={() => setParentDropdownOpen(true)}
                          onChange={(e) => {
                            setParentSearch(e.target.value);
                            setParentDropdownOpen(true);
                          }}
                          placeholder="Ketik nama orang tua atau nama siswa lain..."
                          className="w-full rounded-lg border border-[#DED7C8] bg-white py-2 pl-9 pr-9 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setParentDropdownOpen((o) => !o)}
                          aria-label="Buka daftar orang tua"
                          className="absolute right-2 top-1.5 rounded p-1 text-[#53625C] hover:bg-[#ECE6DA]"
                        >
                          <ChevronDown className="h-4 w-4" />
                        </button>
                      </div>

                      {parentDropdownOpen && (
                        <div className="mt-1.5 max-h-52 w-full overflow-y-auto rounded-xl border border-[#DED7C8] bg-white shadow-lg">
                          {filteredOtherParentOptions.length === 0 ? (
                            <div className="px-3 py-4 text-center text-xs text-[#53625C]">
                              Tidak ada data orang tua yang cocok.
                            </div>
                          ) : (
                            filteredOtherParentOptions.map((opt) => (
                              <button
                                key={opt.sourceKey}
                                type="button"
                                onClick={() => {
                                  setForm((prev) => ({
                                    ...prev,
                                    WALI_MODE: 'ORANG_TUA_LAIN',
                                    WALI_SOURCE_KEY: opt.sourceKey,
                                    WALI_NAME: opt.parentName,
                                    WALI_RELATION:
                                      prev.WALI_RELATION &&
                                      prev.WALI_RELATION !== 'Ayah Kandung' &&
                                      prev.WALI_RELATION !== 'Ibu Kandung' &&
                                      prev.WALI_RELATION !== 'Orang Tua Kandung'
                                        ? prev.WALI_RELATION
                                        : 'Wali (Orang Tua Siswa Lain)',
                                    WALI_ADDRESS: opt.address || prev.WALI_ADDRESS,
                                  }));
                                  setParentSearch(opt.parentName);
                                  setParentDropdownOpen(false);
                                }}
                                className="flex w-full flex-col items-start gap-0.5 border-b border-[#ECE6DA] px-3 py-2 text-left text-xs last:border-b-0 hover:bg-[#E8F3EE]"
                              >
                                <div className="flex items-center gap-2">
                                  <span className="font-semibold text-[#1B2421]">
                                    {opt.parentName}
                                  </span>
                                  <span className="rounded bg-[#E8F3EE] px-1.5 py-0.5 text-[10px] font-semibold text-[#0A5C43]">
                                    {opt.roleLabel}
                                  </span>
                                  {opt.deceased && (
                                    <span className="rounded bg-[#ECE6DA] px-1.5 py-0.5 text-[10px] font-semibold text-[#1B2421]">
                                      Alm
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-[#53625C]">
                                  Orang tua dari: {opt.childrenLabels.join(', ')}
                                </div>
                                {opt.address && (
                                  <div className="text-[11px] text-[#53625C]">{opt.address}</div>
                                )}
                              </button>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                        Nama Wali
                      </label>
                      <input
                        value={form.WALI_NAME}
                        onChange={(e) => {
                          const nextVal = e.target.value;
                          setParentSearch('');
                          setParentDropdownOpen(false);
                          setForm((prev) => ({
                            ...prev,
                            WALI_MODE: 'MANUAL',
                            WALI_SOURCE_KEY: '',
                            WALI_NAME: nextVal,
                            WALI_RELATION:
                              prev.WALI_RELATION === 'Ayah Kandung' ||
                              prev.WALI_RELATION === 'Ibu Kandung' ||
                              prev.WALI_RELATION === 'Orang Tua Kandung' ||
                              prev.WALI_RELATION === 'Wali (Orang Tua Siswa Lain)'
                                ? 'Wali'
                                : prev.WALI_RELATION,
                          }));
                        }}
                        className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                        Hubungan Wali
                      </label>
                      <input
                        value={form.WALI_RELATION}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            WALI_MODE:
                              prev.WALI_MODE === 'ORANG_TUA_LAIN' ? 'ORANG_TUA_LAIN' : 'MANUAL',
                            WALI_SOURCE_KEY:
                              prev.WALI_MODE === 'ORANG_TUA_LAIN' ? prev.WALI_SOURCE_KEY || '' : '',
                            WALI_RELATION: e.target.value,
                          }))
                        }
                        className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                        Alamat Wali
                      </label>
                      <input
                        value={form.WALI_ADDRESS}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            WALI_MODE:
                              prev.WALI_MODE === 'ORANG_TUA_LAIN' ? 'ORANG_TUA_LAIN' : 'MANUAL',
                            WALI_SOURCE_KEY:
                              prev.WALI_MODE === 'ORANG_TUA_LAIN' ? prev.WALI_SOURCE_KEY || '' : '',
                            WALI_ADDRESS: e.target.value,
                          }))
                        }
                        className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Photo & Status */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                      Pas Foto 3x4
                    </label>
                    <div className="flex items-center gap-3">
                      {form.PHOTO && (
                        <img
                          src={form.PHOTO}
                          alt="Preview"
                          className="h-14 w-11 rounded border border-[#DED7C8] object-cover"
                        />
                      )}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          try {
                            const b64 = await compressPhotoToBase64(file);
                            setForm((prev) => ({ ...prev, PHOTO: b64 }));
                          } catch {
                            onToast('error', 'Gagal memproses foto siswa.');
                          }
                        }}
                        className="text-xs text-[#53625C] file:mr-2 file:rounded-lg file:border-0 file:bg-[#0A5C43] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#1B2421]">Status</label>
                    <select
                      value={form.STATUS}
                      onChange={(e) =>
                        setForm({ ...form, STATUS: e.target.value as StudentStatus })
                      }
                      className={`w-full rounded-lg border px-3 py-2 text-sm focus:border-[#0A5C43] focus:outline-none ${
                        form.STATUS === 'NONAKTIF'
                          ? 'border-red-300 bg-red-50/40 font-bold text-[#C53030]'
                          : form.STATUS === 'SKORS'
                          ? 'border-yellow-400 bg-yellow-50/50 font-bold text-yellow-600 dark:border-yellow-500/50 dark:bg-yellow-950/30 dark:text-yellow-400'
                          : 'border-[#DED7C8] bg-white font-semibold text-[#0A5C43]'
                      }`}
                    >
                      <option value="AKTIF" className="font-semibold text-[#0A5C43]">
                        AKTIF
                      </option>
                      <option value="SKORS" className="font-bold text-yellow-600 dark:text-yellow-400">
                        SKORS
                      </option>
                      <option value="NONAKTIF" className="font-bold text-[#C53030]">
                        NON AKTIF
                      </option>
                    </select>
                    {form.STATUS === 'SKORS' && (
                      <p className="mt-1 text-[11px] font-semibold text-yellow-600 dark:text-yellow-400">
                        Siswa ditandai kuning dan input nilai, catatan, ekskul, rapor, serta kenaikan kelas dibekukan.
                      </p>
                    )}
                    {form.STATUS === 'NONAKTIF' && editInactiveReason && (
                      <p className="mt-1 text-[11px] font-semibold text-[#C53030]">
                        Otomatis NON AKTIF (Keputusan kenaikan: {editInactiveReason})
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                      {form.STATUS === 'NONAKTIF'
                        ? 'Tanggal Nonaktif / Lulus / Pindah (dd/mm/yyyy)'
                        : form.STATUS === 'SKORS'
                        ? 'Tanggal Skors (dd/mm/yyyy)'
                        : 'Tanggal Status (dd/mm/yyyy)'}
                    </label>
                    <DateInputDDMMYYYY
                      value={form.STATUS_DATE}
                      onChange={(v) => setForm({ ...form, STATUS_DATE: v })}
                    />
                  </div>
                </div>
                </>
                )}

                {studentModalTab === 'keluarga' && (
                  <div className="space-y-5">
                    {/* Upload KK (Gambar / PDF) */}
                    <div className="space-y-3.5 rounded-xl border border-[#0A5C43]/25 bg-[#E8F3EE]/60 p-4 dark:border-emerald-400/35 dark:from-emerald-950/75 dark:via-[#061f19]/90 dark:to-teal-950/60">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <FileText className="h-4 w-4 text-[#0A5C43]" />
                            <h4 className="text-xs font-bold uppercase tracking-wide text-[#0A5C43]">
                              Input Otomatis dari Upload Kartu Keluarga (KK)
                            </h4>
                          </div>
                          <p className="text-[11px] leading-relaxed text-[#53625C]">
                            Unggah foto/scan (JPG, PNG, WEBP) atau PDF Kartu Keluarga. Sistem membaca No. KK (16 digit),
                            alamat lengkap (disinkronkan ke Biodata Utama untuk kolom yang masih kosong), NIK Ayah &amp; Ibu otomatis,
                            serta seluruh tabel anggota keluarga.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            ref={kkFileInputRef}
                            type="file"
                            accept="image/jpeg,image/jpg,image/png,image/webp,application/pdf"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              void handleUploadKkFile(file);
                            }}
                          />
                          <button
                            type="button"
                            disabled={kkExtracting}
                            onClick={() => kkFileInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0A5C43] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#074532] disabled:opacity-60"
                          >
                            {kkExtracting ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                <span>Membaca KK...</span>
                              </>
                            ) : (
                              <>
                                <Upload className="h-3.5 w-3.5" />
                                <span>Upload KK (Gambar / PDF)</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      {kkExtractError && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-[#C53030]">
                          <span className="min-w-0 flex-1">{kkExtractError}</span>
                          {lastKkFileRef.current && (
                            <button
                              type="button"
                              disabled={kkExtracting}
                              onClick={() => void handleUploadKkFile(lastKkFileRef.current)}
                              className="shrink-0 rounded-md border border-red-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#C53030] hover:bg-red-100 disabled:opacity-50"
                            >
                              Coba Lagi
                            </button>
                          )}
                        </div>
                      )}

                      {kkExtractedResult && (
                        <div className="space-y-3 rounded-xl border border-[#DED7C8] bg-white p-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECE6DA] pb-2.5">
                            <div className="text-xs">
                              <span className="font-bold text-[#0A5C43]">Hasil Ekstraksi KK</span>
                              {kkExtractedResult.no_kk && (
                                <span className="ml-2 rounded bg-[#E8F3EE] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#0A5C43]">
                                  No. KK: {kkExtractedResult.no_kk}
                                </span>
                              )}
                              {kkExtractedResult.nama_kepala_keluarga && (
                                <span className="ml-2 text-[#53625C]">
                                  Kepala Keluarga: <strong className="text-[#1B2421]">{kkExtractedResult.nama_kepala_keluarga}</strong>
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  applyKkToForm(kkExtractedResult, { overwriteExisting: false });
                                  onToast('info', 'Kolom kosong telah disinkronkan dari data KK.');
                                }}
                                className="rounded-lg bg-[#0A5C43] px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-[#074532]"
                              >
                                Lengkapi Kolom Kosong
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  applyKkToForm(kkExtractedResult, { overwriteExisting: true });
                                  onToast('success', 'Seluruh data form diperbarui dari hasil KK.');
                                }}
                                className="rounded-lg border border-[#0A5C43]/25 bg-[#E8F3EE] px-2.5 py-1 text-[11px] font-semibold text-[#0A5C43] transition-colors hover:bg-[#D5EAE1]"
                              >
                                Timpa Semua ke Form
                              </button>
                              <button
                                type="button"
                                onClick={() => setKkShowJson((v) => !v)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#DED7C8] bg-[#FCFAF6] px-2.5 py-1 text-[11px] font-semibold text-[#1B2421] hover:bg-[#E8F3EE]"
                              >
                                <Code2 className="h-3.5 w-3.5" />
                                <span>{kkShowJson ? 'Tutup JSON' : 'Lihat JSON'}</span>
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-2 rounded-lg bg-[#FCFAF6] p-2.5 text-[11px] text-[#1B2421] sm:grid-cols-2 lg:grid-cols-3">
                            <div>
                              <span className="font-semibold text-[#53625C]">Alamat:</span>{' '}
                              {kkExtractedResult.alamat || '-'}
                            </div>
                            <div>
                              <span className="font-semibold text-[#53625C]">RT / RW:</span>{' '}
                              <span className="font-mono">{kkExtractedResult.rt_rw || '-'}</span>
                            </div>
                            <div>
                              <span className="font-semibold text-[#53625C]">Desa/Kelurahan:</span>{' '}
                              {kkExtractedResult.desa_kelurahan || '-'}
                            </div>
                            <div>
                              <span className="font-semibold text-[#53625C]">Kecamatan:</span>{' '}
                              {kkExtractedResult.kecamatan || '-'}
                            </div>
                            <div>
                              <span className="font-semibold text-[#53625C]">Kabupaten/Kota:</span>{' '}
                              {kkExtractedResult.kabupaten_kota || '-'}
                            </div>
                            <div>
                              <span className="font-semibold text-[#53625C]">Provinsi:</span>{' '}
                              {kkExtractedResult.provinsi || '-'}
                            </div>
                          </div>

                          {kkShowJson && (
                            <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-900 p-3 text-slate-100">
                              <div className="flex items-center justify-between">
                                <span className="text-[11px] font-semibold text-emerald-300">
                                  Output JSON Ekstraksi KK
                                </span>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await navigator.clipboard.writeText(
                                        JSON.stringify(kkExtractedResult, null, 2)
                                      );
                                      setKkCopiedJson(true);
                                      setTimeout(() => setKkCopiedJson(false), 1800);
                                    } catch {
                                      onToast('error', 'Gagal menyalin JSON ke clipboard.');
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
                                >
                                  {kkCopiedJson ? (
                                    <>
                                      <Check className="h-3 w-3 text-emerald-400" />
                                      <span>Tersalin</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3 w-3" />
                                      <span>Salin JSON</span>
                                    </>
                                  )}
                                </button>
                              </div>
                              <pre className="max-h-60 overflow-auto font-mono text-[11px] leading-relaxed text-slate-200">
                                {JSON.stringify(kkExtractedResult, null, 2)}
                              </pre>
                            </div>
                          )}

                          {kkExtractedResult.anggota_keluarga.length > 0 && (
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold text-[#1B2421]">
                                  Daftar Anggota Keluarga ({kkExtractedResult.anggota_keluarga.length} orang)
                                </span>
                                <span className="text-[11px] text-[#53625C]">
                                  Klik &ldquo;Pilih Siswa&rdquo; jika siswa belum terpilih otomatis untuk sinkronisasi NIK, TTL &amp; Orang Tua.
                                </span>
                              </div>
                              <div className="max-h-64 overflow-auto rounded-lg border border-[#DED7C8]">
                                <table className="w-full min-w-[980px] text-left text-[11px]">
                                  <thead className="sticky top-0 z-20 bg-[#063828] text-white">
                                    <tr className="border-b border-[#042419]">
                                      <th className="px-2 py-2 text-center">No</th>
                                      <th className="px-2 py-2">Nama Lengkap</th>
                                      <th className="px-2 py-2">NIK</th>
                                      <th className="px-2 py-2">JK</th>
                                      <th className="px-2 py-2">Tempat, Tgl Lahir</th>
                                      <th className="px-2 py-2">Agama</th>
                                      <th className="px-2 py-2">Pendidikan</th>
                                      <th className="px-2 py-2">Pekerjaan</th>
                                      <th className="px-2 py-2">Status Kawin</th>
                                      <th className="px-2 py-2">Hub. Keluarga</th>
                                      <th className="px-2 py-2">WNI/WNA</th>
                                      <th className="px-2 py-2">Nama Ayah</th>
                                      <th className="px-2 py-2">Nama Ibu</th>
                                      <th className="px-2 py-2 text-center">Siswa</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[#ECE6DA] bg-white">
                                    {kkExtractedResult.anggota_keluarga.map((m) => {
                                      const isSelectedStudent = kkSelectedStudentNo === m.no;
                                      return (
                                        <tr
                                          key={`${m.no}-${m.nik || m.nama_lengkap}`}
                                          className={
                                            isSelectedStudent ? 'bg-[#E8F3EE]' : 'hover:bg-[#FCFAF6]'
                                          }
                                        >
                                          <td className="px-2 py-1.5 text-center font-mono text-[#53625C]">
                                            {m.no}
                                          </td>
                                          <td className="px-2 py-1.5 font-semibold text-[#1B2421]">
                                            {m.nama_lengkap || '-'}
                                          </td>
                                          <td className="px-2 py-1.5 font-mono text-[#1B2421]">
                                            {m.nik || '-'}
                                          </td>
                                          <td className="px-2 py-1.5 text-[#1B2421]">
                                            {m.jenis_kelamin || '-'}
                                          </td>
                                          <td className="px-2 py-1.5 text-[#1B2421]">
                                            {[m.tempat_lahir, m.tanggal_lahir].filter(Boolean).join(', ') || '-'}
                                          </td>
                                          <td className="px-2 py-1.5 text-[#1B2421]">
                                            {m.agama || '-'}
                                          </td>
                                          <td className="px-2 py-1.5 text-[#1B2421]">
                                            {m.pendidikan || '-'}
                                          </td>
                                          <td className="px-2 py-1.5 text-[#1B2421]">
                                            {m.jenis_pekerjaan || '-'}
                                          </td>
                                          <td className="px-2 py-1.5 text-[#1B2421]">
                                            {m.status_perkawinan || '-'}
                                          </td>
                                          <td className="px-2 py-1.5 text-[#1B2421]">
                                            {m.status_hubungan_keluarga || '-'}
                                          </td>
                                          <td className="px-2 py-1.5 text-[#1B2421]">
                                            {m.kewarganegaraan || '-'}
                                          </td>
                                          <td className="px-2 py-1.5 text-[#1B2421]">
                                            {m.nama_ayah || '-'}
                                          </td>
                                          <td className="px-2 py-1.5 text-[#1B2421]">
                                            {m.nama_ibu || '-'}
                                          </td>
                                          <td className="px-2 py-1.5 text-center">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                applyKkToForm(kkExtractedResult, {
                                                  overwriteExisting: false,
                                                  replaceStudentFields: true,
                                                  preferredStudentNo: m.no,
                                                });
                                                onToast(
                                                  'info',
                                                  `${m.nama_lengkap || `Baris ${m.no}`} dipilih sebagai siswa & disinkronkan.`
                                                );
                                              }}
                                              className={`rounded px-2 py-1 text-[10px] font-semibold transition-colors ${
                                                isSelectedStudent
                                                  ? 'bg-[#0A5C43] text-white'
                                                  : 'border border-[#DED7C8] bg-[#FCFAF6] text-[#1B2421] hover:bg-[#E8F3EE]'
                                              }`}
                                            >
                                              {isSelectedStudent ? 'Siswa Terpilih' : 'Pilih Siswa'}
                                            </button>
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl border border-[#DED7C8] bg-[#FCFAF6] px-4 py-2.5 text-xs text-[#1B2421]">
                      Nama Ayah dan Nama Ibu di bawah otomatis mengikuti data pada Tab <strong>Biodata Utama</strong>.
                    </div>

                    <datalist id="parent-job-suggestions">
                      <option value="Wiraswasta" />
                      <option value="Pedagang" />
                      <option value="Petani / Pekebun" />
                      <option value="Guru / Ustadz / Dosen" />
                      <option value="PNS / ASN" />
                      <option value="Karyawan Swasta" />
                      <option value="TNI / Polri" />
                      <option value="Buruh Harian Lepas" />
                      <option value="Ibu Rumah Tangga" />
                      <option value="Tidak Bekerja" />
                    </datalist>
                    <datalist id="parent-income-suggestions">
                      <option value="Tidak Berpenghasilan" />
                      <option value="< Rp 1.000.000" />
                      <option value="Rp 1.000.000 - Rp 2.500.000" />
                      <option value="Rp 2.500.000 - Rp 5.000.000" />
                      <option value="Rp 5.000.000 - Rp 10.000.000" />
                      <option value="> Rp 10.000.000" />
                    </datalist>
                    <datalist id="islamic-org-suggestions">
                      <option value="Nahdlatul Ulama (NU)" />
                      <option value="Muhammadiyah" />
                      <option value="Persatuan Islam (Persis)" />
                      <option value="Al-Irsyad Al-Islamiyyah" />
                      <option value="Salafi" />
                      <option value="Hidayatullah" />
                      <option value="Al-Khairaat" />
                      <option value="Nahdlatul Wathan (NW)" />
                      <option value="Perti" />
                      <option value="Tarbiyah/IM" />
                      <option value="Umum / Tidak Terafiliasi" />
                    </datalist>

                    <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                      {/* Data Ayah */}
                      <div className="space-y-3.5 rounded-xl border border-[#DED7C8] bg-white p-4">
                        <h4 className="border-b border-[#ECE6DA] pb-2 text-xs font-bold uppercase tracking-wide text-[#0A5C43]">
                          Data Keluarga — Ayah
                        </h4>

                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                            Nama Ayah <span className="font-normal text-[#53625C]">(Otomatis dari Biodata Utama)</span>
                          </label>
                          <input
                            readOnly
                            value={form.FATHER_NAME || '-'}
                            className="w-full rounded-lg border border-[#DED7C8] bg-[#FCFAF6] px-3 py-2 text-sm font-semibold text-[#1B2421] focus:outline-none"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                            NIK Ayah (16 Digit)
                          </label>
                          <input
                            value={form.FATHER_NIK || ''}
                            maxLength={16}
                            onChange={(e) =>
                              setForm({ ...form, FATHER_NIK: e.target.value.replace(/\D/g, '') })
                            }
                            placeholder="330201..."
                            className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 font-mono text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                          />
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                              Pendidikan Terakhir Formal (Jenjang)
                            </label>
                            <select
                              value={form.FATHER_EDU_LEVEL || ''}
                              onChange={(e) => setForm({ ...form, FATHER_EDU_LEVEL: e.target.value })}
                              className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            >
                              <option value="">-- Pilih Jenjang --</option>
                              {EDU_LEVEL_OPTIONS.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                              Nama Sekolah / PT
                            </label>
                            <input
                              value={form.FATHER_EDU_SCHOOL || ''}
                              onChange={(e) => setForm({ ...form, FATHER_EDU_SCHOOL: e.target.value })}
                              placeholder="Nama sekolah / universitas..."
                              className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                              Pekerjaan Ayah
                            </label>
                            <input
                              list="parent-job-suggestions"
                              value={form.FATHER_JOB || ''}
                              onChange={(e) => setForm({ ...form, FATHER_JOB: e.target.value })}
                              placeholder="Pilih atau ketik pekerjaan..."
                              className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                              Penghasilan Ayah
                            </label>
                            <input
                              list="parent-income-suggestions"
                              value={form.FATHER_INCOME || ''}
                              onChange={(e) => setForm({ ...form, FATHER_INCOME: e.target.value })}
                              placeholder="Pilih atau ketik nominal..."
                              className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                            Latar Belakang Ormas / Kelompok Keislaman
                          </label>
                          <input
                            list="islamic-org-suggestions"
                            value={form.FATHER_ISLAMIC_ORG || ''}
                            onChange={(e) => setForm({ ...form, FATHER_ISLAMIC_ORG: e.target.value })}
                            placeholder="Contoh: NU, Muhammadiyah, Persis, Salafi, dll."
                            className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                            Pengalaman Pendidikan Nonformal Ayah
                          </label>
                          <textarea
                            rows={2}
                            value={form.FATHER_NONFORMAL_EDU || ''}
                            onChange={(e) => setForm({ ...form, FATHER_NONFORMAL_EDU: e.target.value })}
                            placeholder="Pesantren, Madrasah Diniyah, Majelis Taklim, kursus, dll."
                            className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                          />
                        </div>
                      </div>

                      {/* Data Ibu */}
                      <div className="space-y-3.5 rounded-xl border border-[#DED7C8] bg-white p-4">
                        <h4 className="border-b border-[#ECE6DA] pb-2 text-xs font-bold uppercase tracking-wide text-[#0A5C43]">
                          Data Keluarga — Ibu
                        </h4>

                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                            Nama Ibu <span className="font-normal text-[#53625C]">(Otomatis dari Biodata Utama)</span>
                          </label>
                          <input
                            readOnly
                            value={form.MOTHER_NAME || '-'}
                            className="w-full rounded-lg border border-[#DED7C8] bg-[#FCFAF6] px-3 py-2 text-sm font-semibold text-[#1B2421] focus:outline-none"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                            NIK Ibu (16 Digit)
                          </label>
                          <input
                            value={form.MOTHER_NIK || ''}
                            maxLength={16}
                            onChange={(e) =>
                              setForm({ ...form, MOTHER_NIK: e.target.value.replace(/\D/g, '') })
                            }
                            placeholder="330201..."
                            className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 font-mono text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                          />
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                              Pendidikan Terakhir Formal (Jenjang)
                            </label>
                            <select
                              value={form.MOTHER_EDU_LEVEL || ''}
                              onChange={(e) => setForm({ ...form, MOTHER_EDU_LEVEL: e.target.value })}
                              className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            >
                              <option value="">-- Pilih Jenjang --</option>
                              {EDU_LEVEL_OPTIONS.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                              Nama Sekolah / PT
                            </label>
                            <input
                              value={form.MOTHER_EDU_SCHOOL || ''}
                              onChange={(e) => setForm({ ...form, MOTHER_EDU_SCHOOL: e.target.value })}
                              placeholder="Nama sekolah / universitas..."
                              className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                              Pekerjaan Ibu
                            </label>
                            <input
                              list="parent-job-suggestions"
                              value={form.MOTHER_JOB || ''}
                              onChange={(e) => setForm({ ...form, MOTHER_JOB: e.target.value })}
                              placeholder="Pilih atau ketik pekerjaan..."
                              className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                              Penghasilan Ibu
                            </label>
                            <input
                              list="parent-income-suggestions"
                              value={form.MOTHER_INCOME || ''}
                              onChange={(e) => setForm({ ...form, MOTHER_INCOME: e.target.value })}
                              placeholder="Pilih atau ketik nominal..."
                              className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                            Latar Belakang Ormas / Kelompok Keislaman
                          </label>
                          <input
                            list="islamic-org-suggestions"
                            value={form.MOTHER_ISLAMIC_ORG || ''}
                            onChange={(e) => setForm({ ...form, MOTHER_ISLAMIC_ORG: e.target.value })}
                            placeholder="Contoh: NU, Muhammadiyah, Persis, Salafi, dll."
                            className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                            Pengalaman Pendidikan Nonformal Ibu
                          </label>
                          <textarea
                            rows={2}
                            value={form.MOTHER_NONFORMAL_EDU || ''}
                            onChange={(e) => setForm({ ...form, MOTHER_NONFORMAL_EDU: e.target.value })}
                            placeholder="Pesantren, Madrasah Diniyah, Majelis Taklim, kursus, dll."
                            className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {studentModalTab === 'tambahan' && (
                  <div className="space-y-6">
                    <datalist id="achievement-level-suggestions">
                      <option value="Pesantren / Sekolah" />
                      <option value="Kecamatan" />
                      <option value="Kabupaten / Kota" />
                      <option value="Provinsi" />
                      <option value="Nasional" />
                      <option value="Internasional" />
                    </datalist>

                    {/* 1. Pengalaman Pesantren Lain */}
                    <div className="space-y-3 rounded-xl border border-[#DED7C8] bg-white p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="text-xs font-bold uppercase tracking-wide text-[#0A5C43]">
                            Pengalaman Pesantren Lain
                          </h4>
                          <p className="text-[11px] text-[#53625C]">
                            Riwayat pondok pesantren yang pernah diikuti siswa sebelumnya.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              PESANTREN_HISTORY: [
                                ...(prev.PESANTREN_HISTORY || []),
                                { name: '', address: '', entryYear: '', exitYear: '' },
                              ],
                            }))
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-[#0A5C43] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#074532]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Tambah Pesantren</span>
                        </button>
                      </div>

                      {(form.PESANTREN_HISTORY || []).length === 0 ? (
                        <div className="rounded-lg border border-dashed border-[#DED7C8] bg-[#FCFAF6] px-4 py-4 text-center text-xs text-[#53625C]">
                          Belum ada data pengalaman pesantren lain.
                        </div>
                      ) : (
                        <div className="max-h-64 overflow-auto rounded-lg border border-[#DED7C8]">
                          <table className="w-full text-left text-xs">
                            <thead className="sticky top-0 z-20 bg-[#063828] text-white">
                              <tr className="border-b border-[#042419] bg-[#063828] text-white">
                                <th className="w-10 px-2.5 py-2 text-center">No</th>
                                <th className="px-2.5 py-2">Nama Pesantren</th>
                                <th className="px-2.5 py-2">Alamat</th>
                                <th className="w-28 px-2.5 py-2">Tahun Masuk</th>
                                <th className="w-28 px-2.5 py-2">Tahun Keluar</th>
                                <th className="w-12 px-2.5 py-2 text-center">Hapus</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#ECE6DA]">
                              {(form.PESANTREN_HISTORY || []).map((item, idx) => (
                                <tr key={idx}>
                                  <td className="px-2.5 py-2 text-center font-mono text-[#53625C]">
                                    {idx + 1}
                                  </td>
                                  <td className="px-2 py-2">
                                    <input
                                      value={item.name}
                                      onChange={(e) => {
                                        const list = [...(form.PESANTREN_HISTORY || [])];
                                        list[idx] = { ...list[idx], name: e.target.value };
                                        setForm({ ...form, PESANTREN_HISTORY: list });
                                      }}
                                      placeholder="Nama pesantren..."
                                      className="w-full rounded-lg border border-[#DED7C8] bg-white px-2.5 py-1.5 text-xs text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                                    />
                                  </td>
                                  <td className="px-2 py-2">
                                    <input
                                      value={item.address}
                                      onChange={(e) => {
                                        const list = [...(form.PESANTREN_HISTORY || [])];
                                        list[idx] = { ...list[idx], address: e.target.value };
                                        setForm({ ...form, PESANTREN_HISTORY: list });
                                      }}
                                      placeholder="Kota / alamat..."
                                      className="w-full rounded-lg border border-[#DED7C8] bg-white px-2.5 py-1.5 text-xs text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                                    />
                                  </td>
                                  <td className="px-2 py-2">
                                    <input
                                      value={item.entryYear}
                                      maxLength={10}
                                      onChange={(e) => {
                                        const list = [...(form.PESANTREN_HISTORY || [])];
                                        list[idx] = { ...list[idx], entryYear: e.target.value };
                                        setForm({ ...form, PESANTREN_HISTORY: list });
                                      }}
                                      placeholder="2020"
                                      className="w-full rounded-lg border border-[#DED7C8] bg-white px-2.5 py-1.5 font-mono text-xs text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                                    />
                                  </td>
                                  <td className="px-2 py-2">
                                    <input
                                      value={item.exitYear}
                                      maxLength={10}
                                      onChange={(e) => {
                                        const list = [...(form.PESANTREN_HISTORY || [])];
                                        list[idx] = { ...list[idx], exitYear: e.target.value };
                                        setForm({ ...form, PESANTREN_HISTORY: list });
                                      }}
                                      placeholder="2023"
                                      className="w-full rounded-lg border border-[#DED7C8] bg-white px-2.5 py-1.5 font-mono text-xs text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                                    />
                                  </td>
                                  <td className="px-2 py-2 text-center">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setForm((prev) => ({
                                          ...prev,
                                          PESANTREN_HISTORY: (prev.PESANTREN_HISTORY || []).filter((_, i) => i !== idx),
                                        }))
                                      }
                                      className="rounded-lg border border-red-200 bg-white p-1.5 text-[#C53030] hover:bg-red-50"
                                      title="Hapus baris"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    {/* 2. Prestasi */}
                    <div className="space-y-3 rounded-xl border border-[#DED7C8] bg-white p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="text-xs font-bold uppercase tracking-wide text-[#0A5C43]">
                            Prestasi Siswa
                          </h4>
                          <p className="text-[11px] text-[#53625C]">
                            Catatan kejuaraan, lomba, atau penghargaan akademik/non-akademik siswa.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              ACHIEVEMENTS: [
                                ...(prev.ACHIEVEMENTS || []),
                                { title: '', category: '', level: '', year: '', notes: '' },
                              ],
                            }))
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-[#0A5C43] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#074532]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Tambah Prestasi</span>
                        </button>
                      </div>

                      {(form.ACHIEVEMENTS || []).length === 0 ? (
                        <div className="rounded-lg border border-dashed border-[#DED7C8] bg-[#FCFAF6] px-4 py-4 text-center text-xs text-[#53625C]">
                          Belum ada data prestasi siswa.
                        </div>
                      ) : (
                        <div className="max-h-64 overflow-auto rounded-lg border border-[#DED7C8]">
                          <table className="w-full text-left text-xs">
                            <thead className="sticky top-0 z-20 bg-[#063828] text-white">
                              <tr className="border-b border-[#042419] bg-[#063828] text-white">
                                <th className="w-10 px-2.5 py-2 text-center">No</th>
                                <th className="px-2.5 py-2">Nama Prestasi</th>
                                <th className="px-2.5 py-2">Jenis / Bidang</th>
                                <th className="px-2.5 py-2">Tingkat</th>
                                <th className="w-24 px-2.5 py-2">Tahun</th>
                                <th className="px-2.5 py-2">Keterangan</th>
                                <th className="w-12 px-2.5 py-2 text-center">Hapus</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#ECE6DA]">
                              {(form.ACHIEVEMENTS || []).map((item, idx) => (
                                <tr key={idx}>
                                  <td className="px-2.5 py-2 text-center font-mono text-[#53625C]">
                                    {idx + 1}
                                  </td>
                                  <td className="px-2 py-2">
                                    <input
                                      value={item.title}
                                      onChange={(e) => {
                                        const list = [...(form.ACHIEVEMENTS || [])];
                                        list[idx] = { ...list[idx], title: e.target.value };
                                        setForm({ ...form, ACHIEVEMENTS: list });
                                      }}
                                      placeholder="Juara 1 MHQ..."
                                      className="w-full rounded-lg border border-[#DED7C8] bg-white px-2.5 py-1.5 text-xs text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                                    />
                                  </td>
                                  <td className="px-2 py-2">
                                    {addingAchievementCategoryIdx === idx ? (
                                      <div className="flex items-center gap-1">
                                        <input
                                          autoFocus
                                          value={newAchievementCategoryText}
                                          onChange={(e) => setNewAchievementCategoryText(e.target.value)}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                              e.preventDefault();
                                              const val = canonicalizeLabel(
                                                newAchievementCategoryText,
                                                achievementCategoryOptions
                                              );
                                              if (val) {
                                                setCustomAchievementCategories((prev) =>
                                                  prev.some((c) => c.toLowerCase() === val.toLowerCase())
                                                    ? prev
                                                    : [...prev, val]
                                                );
                                                const list = [...(form.ACHIEVEMENTS || [])];
                                                list[idx] = { ...list[idx], category: val };
                                                setForm({ ...form, ACHIEVEMENTS: list });
                                              }
                                              setAddingAchievementCategoryIdx(null);
                                              setNewAchievementCategoryText('');
                                            } else if (e.key === 'Escape') {
                                              setAddingAchievementCategoryIdx(null);
                                              setNewAchievementCategoryText('');
                                            }
                                          }}
                                          placeholder="Ketik bidang baru..."
                                          className="w-full min-w-[120px] rounded-lg border border-[#0A5C43] bg-white px-2.5 py-1.5 text-xs text-[#1B2421] focus:outline-none"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const val = canonicalizeLabel(
                                              newAchievementCategoryText,
                                              achievementCategoryOptions
                                            );
                                            if (val) {
                                              setCustomAchievementCategories((prev) =>
                                                prev.some((c) => c.toLowerCase() === val.toLowerCase())
                                                  ? prev
                                                  : [...prev, val]
                                              );
                                              const list = [...(form.ACHIEVEMENTS || [])];
                                              list[idx] = { ...list[idx], category: val };
                                              setForm({ ...form, ACHIEVEMENTS: list });
                                            }
                                            setAddingAchievementCategoryIdx(null);
                                            setNewAchievementCategoryText('');
                                          }}
                                          title="Simpan bidang baru"
                                          className="shrink-0 rounded-lg bg-[#0A5C43] p-1.5 text-white hover:bg-[#074532]"
                                        >
                                          <Check className="h-3.5 w-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setAddingAchievementCategoryIdx(null);
                                            setNewAchievementCategoryText('');
                                          }}
                                          title="Batal"
                                          className="shrink-0 rounded-lg border border-[#DED7C8] bg-white p-1.5 text-[#53625C] hover:bg-[#ECE6DA]"
                                        >
                                          <X className="h-3.5 w-3.5" />
                                        </button>
                                      </div>
                                    ) : (
                                      <select
                                        value={
                                          canonicalizeLabel(
                                            item.category || '',
                                            achievementCategoryOptions
                                          ) || ''
                                        }
                                        onChange={(e) => {
                                          const val = e.target.value;
                                          if (val === '__ADD_NEW__') {
                                            setAddingAchievementCategoryIdx(idx);
                                            setNewAchievementCategoryText('');
                                            return;
                                          }
                                          const list = [...(form.ACHIEVEMENTS || [])];
                                          list[idx] = { ...list[idx], category: val };
                                          setForm({ ...form, ACHIEVEMENTS: list });
                                        }}
                                        className="w-full min-w-[155px] rounded-lg border border-[#DED7C8] bg-white px-2.5 py-1.5 text-xs text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                                      >
                                        <option value="">-- Pilih Bidang --</option>
                                        {achievementCategoryOptions.map((cat) => (
                                          <option key={cat} value={cat}>
                                            {cat}
                                          </option>
                                        ))}
                                        <option value="__ADD_NEW__">+ Tambah Bidang Baru...</option>
                                      </select>
                                    )}
                                  </td>
                                  <td className="px-2 py-2">
                                    <input
                                      list="achievement-level-suggestions"
                                      value={item.level}
                                      onChange={(e) => {
                                        const list = [...(form.ACHIEVEMENTS || [])];
                                        list[idx] = { ...list[idx], level: e.target.value };
                                        setForm({ ...form, ACHIEVEMENTS: list });
                                      }}
                                      placeholder="Kabupaten / Provinsi..."
                                      className="w-full rounded-lg border border-[#DED7C8] bg-white px-2.5 py-1.5 text-xs text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                                    />
                                  </td>
                                  <td className="px-2 py-2">
                                    <input
                                      value={item.year}
                                      maxLength={10}
                                      onChange={(e) => {
                                        const list = [...(form.ACHIEVEMENTS || [])];
                                        list[idx] = { ...list[idx], year: e.target.value };
                                        setForm({ ...form, ACHIEVEMENTS: list });
                                      }}
                                      placeholder="2025"
                                      className="w-full rounded-lg border border-[#DED7C8] bg-white px-2.5 py-1.5 font-mono text-xs text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                                    />
                                  </td>
                                  <td className="px-2 py-2">
                                    <input
                                      value={item.notes}
                                      onChange={(e) => {
                                        const list = [...(form.ACHIEVEMENTS || [])];
                                        list[idx] = { ...list[idx], notes: e.target.value };
                                        setForm({ ...form, ACHIEVEMENTS: list });
                                      }}
                                      placeholder="Catatan tambahan..."
                                      className="w-full rounded-lg border border-[#DED7C8] bg-white px-2.5 py-1.5 text-xs text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                                    />
                                  </td>
                                  <td className="px-2 py-2 text-center">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setForm((prev) => ({
                                          ...prev,
                                          ACHIEVEMENTS: (prev.ACHIEVEMENTS || []).filter((_, i) => i !== idx),
                                        }))
                                      }
                                      className="rounded-lg border border-red-200 bg-white p-1.5 text-[#C53030] hover:bg-red-50"
                                      title="Hapus baris"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    {/* 3. Riwayat Medis */}
                    <div className="space-y-3 rounded-xl border border-[#DED7C8] bg-white p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="text-xs font-bold uppercase tracking-wide text-[#0A5C43]">
                            Riwayat Medis
                          </h4>
                          <p className="text-[11px] text-[#53625C]">
                            Catatan kesehatan, alergi, penyakit bawaan, atau riwayat perawatan siswa.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              MEDICAL_HISTORY: [
                                ...(prev.MEDICAL_HISTORY || []),
                                { description: '' },
                              ],
                            }))
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-[#0A5C43] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#074532]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Tambah Riwayat Medis</span>
                        </button>
                      </div>

                      {(form.MEDICAL_HISTORY || []).length === 0 ? (
                        <div className="rounded-lg border border-dashed border-[#DED7C8] bg-[#FCFAF6] px-4 py-4 text-center text-xs text-[#53625C]">
                          Belum ada catatan riwayat medis.
                        </div>
                      ) : (
                        <div className="max-h-64 overflow-auto rounded-lg border border-[#DED7C8]">
                          <table className="w-full text-left text-xs">
                            <thead className="sticky top-0 z-20 bg-[#063828] text-white">
                              <tr className="border-b border-[#042419] bg-[#063828] text-white">
                                <th className="w-12 px-2.5 py-2 text-center">No</th>
                                <th className="px-2.5 py-2">Deskripsi</th>
                                <th className="w-12 px-2.5 py-2 text-center">Hapus</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#ECE6DA]">
                              {(form.MEDICAL_HISTORY || []).map((item, idx) => (
                                <tr key={idx}>
                                  <td className="px-2.5 py-2 text-center font-mono text-[#53625C]">
                                    {idx + 1}
                                  </td>
                                  <td className="px-2 py-2">
                                    <input
                                      value={item.description}
                                      onChange={(e) => {
                                        const list = [...(form.MEDICAL_HISTORY || [])];
                                        list[idx] = { ...list[idx], description: e.target.value };
                                        setForm({ ...form, MEDICAL_HISTORY: list });
                                      }}
                                      placeholder="Alergi obat / makanan, asma, riwayat rawat inap, dll..."
                                      className="w-full rounded-lg border border-[#DED7C8] bg-white px-2.5 py-1.5 text-xs text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                                    />
                                  </td>
                                  <td className="px-2 py-2 text-center">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setForm((prev) => ({
                                          ...prev,
                                          MEDICAL_HISTORY: (prev.MEDICAL_HISTORY || []).filter((_, i) => i !== idx),
                                        }))
                                      }
                                      className="rounded-lg border border-red-200 bg-white p-1.5 text-[#C53030] hover:bg-red-50"
                                      title="Hapus baris"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                )}
                </TabContentReveal>

                <div className="flex justify-end gap-2.5 border-t border-[#DED7C8] pt-4">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="rounded-lg border border-[#DED7C8] bg-white px-4 py-2 text-sm font-medium text-[#1B2421] hover:bg-[#FCFAF6]"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={saving || isArchiveYear}
                    className="rounded-lg bg-[#0A5C43] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#074532] disabled:opacity-60"
                  >
                    {saving ? 'Menyimpan...' : 'Simpan Data Siswa'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Single Biodata Preview Modal */}
        {previewBio &&
          createPortal(
            <div
              className="no-print fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
              onClick={() => setPreviewBio(null)}
            >
              <div
                className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#DED7C8] bg-white shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#DED7C8] bg-white px-5 py-3">
                  <span className="truncate text-sm font-bold text-[#1B2421]">
                    Pratinjau Biodata A4 — {previewBio.NAME}
                  </span>
                  <div className="flex shrink-0 items-center gap-2">
                    {!isPublik && (
                      <button
                        type="button"
                        onClick={() => triggerPrintBiodata([previewBio])}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0A5C43] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#074532]"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        <span>Cetak PDF</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPreviewBio(null)}
                      aria-label="Tutup pratinjau biodata"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#DED7C8] bg-white text-[#53625C] hover:bg-[#ECE6DA] hover:text-[#1B2421]"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto bg-[#F4F1EA] p-4">
                  {renderBiodataSheet(previewBio)}
                </div>
              </div>
            </div>,
            document.body
          )}

        {/* Related Children / Wali Modal */}
        {familyModalTarget &&
          createPortal(
            <div
              className="no-print fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
              onClick={() => setFamilyModalTarget(null)}
            >
              <div
                className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#DED7C8] bg-white shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#DED7C8] bg-white px-5 py-3.5">
                  <div className="flex items-center gap-2.5">
                    <Users className="h-5 w-5 text-[#0A5C43]" />
                    <div>
                      <h3 className="text-sm font-bold text-[#1B2421]">
                        Daftar Anak / Siswa dengan Orang Tua atau Wali yang Sama
                      </h3>
                      <p className="text-xs text-[#53625C]">
                        Ayah: {familyModalTarget.FATHER_NAME || '-'} · Ibu:{' '}
                        {familyModalTarget.MOTHER_NAME || '-'}
                        {familyModalTarget.WALI_NAME ? ` · Wali: ${familyModalTarget.WALI_NAME}` : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFamilyModalTarget(null)}
                    aria-label="Tutup daftar keluarga"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#DED7C8] bg-white text-[#53625C] hover:bg-[#ECE6DA] hover:text-[#1B2421]"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-5">
                  <div className="space-y-2.5">
                    {[
                      { student: familyModalTarget, reason: 'CURRENT' as const },
                      ...(relatedStudentsMap.get(familyModalTarget.STUDENT_ID) || []),
                    ].map(({ student: item, reason }) => {
                      const clsName = classMap.get(item.CLASS_ID)?.CLASS_NAME || '-';
                      return (
                        <div
                          key={item.STUDENT_ID}
                          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 ${
                            reason === 'CURRENT'
                              ? 'border-[#0A5C43]/25 bg-[#E8F3EE]'
                              : 'border-[#DED7C8] bg-white'
                          }`}
                        >
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`font-semibold ${
                                  item.STATUS === 'SKORS'
                                    ? 'text-yellow-600 dark:text-yellow-400'
                                    : 'text-[#1B2421]'
                                }`}
                              >
                                {item.NAME}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                                  item.STATUS === 'AKTIF'
                                    ? 'bg-[#E8F3EE] text-[#0A5C43]'
                                    : item.STATUS === 'SKORS'
                                    ? 'bg-yellow-500/20 text-yellow-700 dark:text-yellow-400'
                                    : 'bg-red-100 text-[#C53030]'
                                }`}
                              >
                                {item.STATUS}
                              </span>
                              <span className="rounded border border-[#EEDBB3] bg-[#FDF7E7] px-1.5 py-0.5 text-[11px] font-semibold text-[#8A6112]">
                                {reason === 'CURRENT'
                                  ? 'Siswa Dipilih'
                                  : reason === 'ORANG_TUA'
                                  ? 'Saudara / Orang Tua Sama'
                                  : 'Wali Siswa Sama'}
                              </span>
                            </div>
                            <div className="mt-1 text-xs text-[#53625C]">
                              <span className="font-mono">
                                NIS: {item.NIS || '-'} / NISN: {item.NISN || '-'}
                              </span>{' '}
                              · Kelas: <span className="font-medium text-[#1B2421]">{clsName}</span>
                            </div>
                            <div className="mt-0.5 text-xs text-[#53625C]">
                              Ayah: {item.FATHER_NAME || '-'} · Ibu: {item.MOTHER_NAME || '-'}
                              {item.WALI_NAME ? ` · Wali: ${item.WALI_NAME}` : ''}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setFamilyModalTarget(null);
                                setClassFilter('ALL');
                                setStatusFilter('ALL');
                                setSearch(item.NISN || item.NIS || item.NAME);
                              }}
                              className="rounded-lg border border-[#DED7C8] bg-white px-2.5 py-1 text-xs font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
                            >
                              Tampilkan
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setFamilyModalTarget(null);
                                setPreviewBio(item);
                              }}
                              className="rounded-lg border border-[#DED7C8] bg-white px-2.5 py-1 text-xs font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
                            >
                              Biodata
                            </button>
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => {
                                  setFamilyModalTarget(null);
                                  openEdit(item);
                                }}
                                className="rounded-lg bg-[#0A5C43] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#074532]"
                              >
                                Edit
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>,
            document.body
          )}

        {/* Statistics Modal */}
        {statsModalOpen &&
          createPortal(
            <div
              className="no-print fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
              onClick={() => setStatsModalOpen(false)}
            >
              <div
                className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#DED7C8] bg-white shadow-2xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#DED7C8] bg-white px-5 py-3.5">
                  <div className="flex items-center gap-2.5">
                    <BarChart3 className="h-5 w-5 text-[#0A5C43]" />
                    <div>
                      <h3 className="text-sm font-bold text-[#1B2421]">
                        Statistik Siswa, Orang Tua &amp; Wali
                      </h3>
                      <p className="text-xs text-[#53625C]">
                        Cakupan: {studentStatistics.scopedCount} siswa ({statScope === 'AKTIF' ? 'Status Aktif' : 'Semua Status'})
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="inline-flex rounded-lg border border-[#DED7C8] bg-[#FCFAF6] p-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setStatScope('AKTIF')}
                        className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                          statScope === 'AKTIF'
                            ? 'bg-[#0A5C43] text-white'
                            : 'text-[#53625C] hover:text-[#1B2421]'
                        }`}
                      >
                        Siswa Aktif
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatScope('ALL')}
                        className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                          statScope === 'ALL'
                            ? 'bg-[#0A5C43] text-white'
                            : 'text-[#53625C] hover:text-[#1B2421]'
                        }`}
                      >
                        Semua Siswa
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => setStatsModalOpen(false)}
                      aria-label="Tutup statistik"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#DED7C8] bg-white text-[#53625C] hover:bg-[#ECE6DA] hover:text-[#1B2421]"
                    >
                      <X className="h-5 w-5" />
                    </button>
                  </div>
                </div>

                <div className="flex-1 space-y-4 overflow-y-auto p-5">
                  {/* Row 1: 3 Family / Wali / Orphan Summary Cards */}
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                    <button
                      type="button"
                      onClick={() => setSelectedStatTab('MULTI_CHILD')}
                      className="cursor-pointer text-left focus:outline-none"
                    >
                      <SpotlightCard
                        className={`p-4 ${
                          selectedStatTab === 'MULTI_CHILD'
                            ? 'border-[#0A5C43] bg-[#E8F3EE] ring-2 ring-[#0A5C43]/25'
                            : ''
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-[#53625C]">
                            Orang Tua Punya Anak &gt; 1
                          </span>
                          <Users className="h-4 w-4 text-[#0A5C43]" />
                        </div>
                        <div className="mt-2 font-mono text-2xl font-bold text-[#0A5C43] tabular-nums">
                          {studentStatistics.multiChildFamilies.length}
                        </div>
                        <div className="mt-1 text-xs text-[#53625C]">
                          Total {studentStatistics.totalMultiChildStudents} anak · Klik untuk lihat data
                        </div>
                      </SpotlightCard>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedStatTab('WALI_OTHER')}
                      className="cursor-pointer text-left focus:outline-none"
                    >
                      <SpotlightCard
                        className={`p-4 ${
                          selectedStatTab === 'WALI_OTHER'
                            ? 'border-[#C28B1E] bg-[#FDF7E7] ring-2 ring-[#C28B1E]/35'
                            : ''
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-[#53625C]">
                            Orang Tua Jadi Wali Siswa Lain
                          </span>
                          <UserCheck className="h-4 w-4 text-[#8A6112]" />
                        </div>
                        <div className="mt-2 font-mono text-2xl font-bold text-[#8A6112] tabular-nums">
                          {studentStatistics.waliOtherParents.length}
                        </div>
                        <div className="mt-1 text-xs text-[#53625C]">
                          Mengasuh {studentStatistics.totalWaliWards} siswa lain · Klik untuk lihat data
                        </div>
                      </SpotlightCard>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectedStatTab('ORPHAN')}
                      className="cursor-pointer text-left focus:outline-none"
                    >
                      <SpotlightCard
                        className={`p-4 ${
                          selectedStatTab === 'ORPHAN'
                            ? 'border-rose-600 bg-rose-50/70 ring-2 ring-rose-300/60'
                            : ''
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-[#53625C]">
                            Anak Yatim / Piatu
                          </span>
                          <HeartHandshake className="h-4 w-4 text-rose-700" />
                        </div>
                        <div className="mt-2 font-mono text-2xl font-bold text-rose-800 tabular-nums">
                          {studentStatistics.orphanStudents.length}
                        </div>
                        <div className="mt-1 text-xs text-[#53625C]">
                          Yatim: {studentStatistics.yatimCount} · Piatu: {studentStatistics.piatuCount} · Yatim Piatu: {studentStatistics.yatimPiatuCount}
                        </div>
                      </SpotlightCard>
                    </button>
                  </div>

                  {/* Row 2: 4 New Student & Parent Background Cards */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedStatTab('ACHIEVEMENT');
                        setStatAchievementCatFilter('ALL');
                      }}
                      className="cursor-pointer text-left focus:outline-none"
                    >
                      <SpotlightCard
                        className={`p-4 ${
                          selectedStatTab === 'ACHIEVEMENT'
                            ? 'border-purple-600 bg-purple-50/70 ring-2 ring-purple-300/70'
                            : ''
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-[#53625C]">
                            Siswa Berdasar Prestasi
                          </span>
                          <Award className="h-4 w-4 text-purple-700" />
                        </div>
                        <div className="mt-2 font-mono text-2xl font-bold text-purple-800 tabular-nums">
                          {studentStatistics.achievementStudents.length}
                        </div>
                        <div className="mt-1 text-xs text-[#53625C]">
                          {studentStatistics.totalAchievements} prestasi · {studentStatistics.achievementCategories.length} bidang
                        </div>
                      </SpotlightCard>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedStatTab('PARENT_JOB');
                        setStatJobFilter('ALL');
                      }}
                      className="cursor-pointer text-left focus:outline-none"
                    >
                      <SpotlightCard
                        className={`p-4 ${
                          selectedStatTab === 'PARENT_JOB'
                            ? 'border-sky-600 bg-sky-50/70 ring-2 ring-sky-300/70'
                            : ''
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-[#53625C]">
                            Orang Tua Berdasar Pekerjaan
                          </span>
                          <Briefcase className="h-4 w-4 text-sky-700" />
                        </div>
                        <div className="mt-2 font-mono text-2xl font-bold text-sky-800 tabular-nums">
                          {studentStatistics.jobFilledCount}
                        </div>
                        <div className="mt-1 text-xs text-[#53625C]">
                          {studentStatistics.distinctJobCount} jenis pekerjaan terdata
                        </div>
                      </SpotlightCard>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedStatTab('PARENT_EDU');
                        setStatEduFilter('ALL');
                      }}
                      className="cursor-pointer text-left focus:outline-none"
                    >
                      <SpotlightCard
                        className={`p-4 ${
                          selectedStatTab === 'PARENT_EDU'
                            ? 'border-indigo-600 bg-indigo-50/70 ring-2 ring-indigo-300/70'
                            : ''
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-[#53625C]">
                            Pendidikan Formal Terakhir
                          </span>
                          <GraduationCap className="h-4 w-4 text-indigo-700" />
                        </div>
                        <div className="mt-2 font-mono text-2xl font-bold text-indigo-800 tabular-nums">
                          {studentStatistics.eduFilledCount}
                        </div>
                        <div className="mt-1 text-xs text-[#53625C]">
                          {studentStatistics.distinctEduCount} jenjang pendidikan terdata
                        </div>
                      </SpotlightCard>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedStatTab('ISLAMIC_ORG');
                        setStatOrgFilter('ALL');
                      }}
                      className="cursor-pointer text-left focus:outline-none"
                    >
                      <SpotlightCard
                        className={`p-4 ${
                          selectedStatTab === 'ISLAMIC_ORG'
                            ? 'border-[#0A5C43] bg-[#E8F3EE] ring-2 ring-[#0A5C43]/25'
                            : ''
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-[#53625C]">
                            Ormas / Kelompok Keislaman
                          </span>
                          <Landmark className="h-4 w-4 text-[#0A5C43]" />
                        </div>
                        <div className="mt-2 font-mono text-2xl font-bold text-[#0A5C43] tabular-nums">
                          {studentStatistics.orgFilledCount}
                        </div>
                        <div className="mt-1 text-xs text-[#53625C]">
                          {studentStatistics.distinctOrgCount} ormas/kelompok terdata
                        </div>
                      </SpotlightCard>
                    </button>
                  </div>

                  {/* Detail Panel */}
                  {selectedStatTab === null && (
                    <div className="rounded-xl border border-dashed border-[#DED7C8] bg-white px-4 py-8 text-center text-xs text-[#53625C]">
                      Klik salah satu kartu statistik di atas untuk menampilkan rincian datanya.
                    </div>
                  )}

                  {selectedStatTab === 'MULTI_CHILD' && (
                    <div className="space-y-3">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-[#1B2421]">
                        Rincian Orang Tua dengan Anak Lebih dari 1 ({studentStatistics.multiChildFamilies.length})
                      </h4>
                      {studentStatistics.multiChildFamilies.length === 0 ? (
                        <div className="rounded-xl border border-[#DED7C8] bg-white p-6 text-center text-xs text-[#53625C]">
                          Belum ada data orang tua yang memiliki lebih dari 1 anak.
                        </div>
                      ) : (
                        studentStatistics.multiChildFamilies.map((fam) => (
                          <div
                            key={fam.id}
                            className="rounded-xl border border-[#DED7C8] bg-white p-4"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECE6DA] pb-2.5">
                              <div>
                                <div className="text-sm font-bold text-[#1B2421]">
                                  Ayah: {fam.fatherName} · Ibu: {fam.motherName}
                                </div>
                                {fam.kkNumber && (
                                  <div className="font-mono text-xs text-[#53625C]">
                                    No. KK: {fam.kkNumber}
                                  </div>
                                )}
                              </div>
                              <span className="rounded-md bg-[#E8F3EE] px-2.5 py-1 text-xs font-bold text-[#0A5C43]">
                                {fam.students.length} Anak
                              </span>
                            </div>
                            <div className="mt-2.5 space-y-2">
                              {fam.students.map((child) => (
                                <div
                                  key={child.STUDENT_ID}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#FCFAF6] px-3 py-2 text-xs"
                                >
                                  <div>
                                    <span
                                      className={`font-semibold ${
                                        child.STATUS === 'SKORS'
                                          ? 'text-yellow-600 dark:text-yellow-400'
                                          : 'text-[#1B2421]'
                                      }`}
                                    >
                                      {child.NAME}
                                    </span>
                                    <span className="ml-2 font-mono text-[#53625C]">
                                      ({child.NIS || '-'} / {child.NISN || '-'})
                                    </span>
                                    <span className="ml-2 font-medium text-[#1B2421]">
                                      · {classMap.get(child.CLASS_ID)?.CLASS_NAME || '-'}
                                    </span>
                                    <span
                                      className={`ml-2 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                        child.STATUS === 'AKTIF'
                                          ? 'bg-[#E8F3EE] text-[#0A5C43]'
                                          : child.STATUS === 'SKORS'
                                          ? 'bg-yellow-500/20 text-yellow-700 dark:text-yellow-400'
                                          : 'bg-red-100 text-[#C53030]'
                                      }`}
                                    >
                                      {child.STATUS}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setStatsModalOpen(false);
                                        setClassFilter('ALL');
                                        setStatusFilter('ALL');
                                        setSearch(child.NISN || child.NIS || child.NAME);
                                      }}
                                      className="rounded border border-[#DED7C8] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
                                    >
                                      Tampilkan
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setStatsModalOpen(false);
                                        setPreviewBio(child);
                                      }}
                                      className="rounded border border-[#DED7C8] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
                                    >
                                      Biodata
                                    </button>
                                    {canEdit && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setStatsModalOpen(false);
                                          openEdit(child);
                                        }}
                                        className="rounded bg-[#0A5C43] px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-[#074532]"
                                      >
                                        Edit
                                      </button>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {selectedStatTab === 'WALI_OTHER' && (
                    <div className="space-y-3">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-[#1B2421]">
                        Rincian Orang Tua yang Menjadi Wali Siswa Lain ({studentStatistics.waliOtherParents.length})
                      </h4>
                      {studentStatistics.waliOtherParents.length === 0 ? (
                        <div className="rounded-xl border border-[#DED7C8] bg-white p-6 text-center text-xs text-[#53625C]">
                          Belum ada data orang tua siswa yang menjadi wali bagi siswa lain.
                        </div>
                      ) : (
                        studentStatistics.waliOtherParents.map((entry) => (
                          <div
                            key={entry.id}
                            className="rounded-xl border border-[#DED7C8] bg-white p-4"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECE6DA] pb-2.5">
                              <div>
                                <div className="text-sm font-bold text-[#1B2421]">
                                  {entry.waliDisplayName}
                                </div>
                                <div className="text-xs text-[#53625C]">
                                  Orang tua dari:{' '}
                                  <span className="font-medium text-[#1B2421]">
                                    {entry.ownChildren
                                      .map(
                                        (c) =>
                                          `${c.NAME} (${classMap.get(c.CLASS_ID)?.CLASS_NAME || '-'})`
                                      )
                                      .join(', ')}
                                  </span>
                                </div>
                              </div>
                              <span className="rounded-md border border-[#EEDBB3] bg-[#FDF7E7] px-2.5 py-1 text-xs font-bold text-[#8A6112]">
                                Wali {entry.wards.length} Siswa Lain
                              </span>
                            </div>

                            <div className="mt-2.5 space-y-2">
                              {entry.wards.map((ward) => (
                                <div
                                  key={ward.STUDENT_ID}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#FCFAF6] px-3 py-2 text-xs"
                                >
                                  <div>
                                    <span
                                      className={`font-semibold ${
                                        ward.STATUS === 'SKORS'
                                          ? 'text-yellow-600 dark:text-yellow-400'
                                          : 'text-[#1B2421]'
                                      }`}
                                    >
                                      {ward.NAME}
                                    </span>
                                    <span className="ml-2 font-mono text-[#53625C]">
                                      ({ward.NIS || '-'} / {ward.NISN || '-'})
                                    </span>
                                    <span className="ml-2 font-medium text-[#1B2421]">
                                      · {classMap.get(ward.CLASS_ID)?.CLASS_NAME || '-'}
                                    </span>
                                    <span className="ml-2 text-[#53625C]">
                                      · Hubungan: {ward.WALI_RELATION || '-'}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setStatsModalOpen(false);
                                        setClassFilter('ALL');
                                        setStatusFilter('ALL');
                                        setSearch(ward.NISN || ward.NIS || ward.NAME);
                                      }}
                                      className="rounded border border-[#DED7C8] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
                                    >
                                      Tampilkan
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setStatsModalOpen(false);
                                        setPreviewBio(ward);
                                      }}
                                      className="rounded border border-[#DED7C8] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
                                    >
                                      Biodata
                                    </button>
                                    {canEdit && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setStatsModalOpen(false);
                                          openEdit(ward);
                                        }}
                                        className="rounded bg-[#0A5C43] px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-[#074532]"
                                      >
                                        Edit
                                      </button>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {selectedStatTab === 'ORPHAN' && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-[#1B2421]">
                          Rincian Anak Yatim / Piatu ({studentStatistics.orphanStudents.length})
                        </h4>
                        <div className="flex flex-wrap gap-1.5 text-xs">
                          {(
                            [
                              { id: 'ALL', label: `Semua (${studentStatistics.orphanStudents.length})` },
                              { id: 'YATIM', label: `Yatim (${studentStatistics.yatimCount})` },
                              { id: 'PIATU', label: `Piatu (${studentStatistics.piatuCount})` },
                              { id: 'YATIM_PIATU', label: `Yatim Piatu (${studentStatistics.yatimPiatuCount})` },
                            ] as const
                          ).map((tab) => (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setOrphanSubFilter(tab.id)}
                              className={`rounded-lg px-2.5 py-1 font-semibold ${
                                orphanSubFilter === tab.id
                                  ? 'bg-[#0A5C43] text-white'
                                  : 'border border-[#DED7C8] bg-white text-[#1B2421] hover:bg-[#FCFAF6]'
                              }`}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {studentStatistics.orphanStudents.filter(
                        (o) => orphanSubFilter === 'ALL' || o.category === orphanSubFilter
                      ).length === 0 ? (
                        <div className="rounded-xl border border-[#DED7C8] bg-white p-6 text-center text-xs text-[#53625C]">
                          Tidak ada data anak yatim/piatu pada kategori ini.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {studentStatistics.orphanStudents
                            .filter(
                              (o) => orphanSubFilter === 'ALL' || o.category === orphanSubFilter
                            )
                            .map(({ student: item, category }) => (
                              <div
                                key={item.STUDENT_ID}
                                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DED7C8] bg-white p-3.5 text-xs"
                              >
                                <div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span
                                      className={`text-sm font-semibold ${
                                        item.STATUS === 'SKORS'
                                          ? 'text-yellow-600 dark:text-yellow-400'
                                          : 'text-[#1B2421]'
                                      }`}
                                    >
                                      {item.NAME}
                                    </span>
                                    <span
                                      className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                                        category === 'YATIM_PIATU'
                                          ? 'bg-rose-100 text-rose-800'
                                          : category === 'YATIM'
                                          ? 'border border-[#EEDBB3] bg-[#FDF7E7] text-[#8A6112]'
                                          : 'bg-sky-100 text-sky-900'
                                      }`}
                                    >
                                      {category === 'YATIM_PIATU'
                                        ? 'Yatim Piatu'
                                        : category === 'YATIM'
                                        ? 'Yatim'
                                        : 'Piatu'}
                                    </span>
                                    <span className="font-medium text-[#1B2421]">
                                      {classMap.get(item.CLASS_ID)?.CLASS_NAME || '-'}
                                    </span>
                                  </div>
                                  <div className="mt-1 text-[#53625C]">
                                    Ayah: <span className="font-medium text-[#1B2421]">{item.FATHER_NAME || '-'}</span> · Ibu:{' '}
                                    <span className="font-medium text-[#1B2421]">{item.MOTHER_NAME || '-'}</span>
                                    {item.WALI_NAME ? ` · Wali: ${item.WALI_NAME}` : ''}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setStatsModalOpen(false);
                                      setClassFilter('ALL');
                                      setStatusFilter('ALL');
                                      setSearch(item.NISN || item.NIS || item.NAME);
                                    }}
                                    className="rounded border border-[#DED7C8] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
                                  >
                                    Tampilkan
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setStatsModalOpen(false);
                                      setPreviewBio(item);
                                    }}
                                    className="rounded border border-[#DED7C8] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
                                  >
                                    Biodata
                                  </button>
                                  {canEdit && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setStatsModalOpen(false);
                                        openEdit(item);
                                      }}
                                      className="rounded bg-[#0A5C43] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#074532]"
                                    >
                                      Edit
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                        </div>
                      )}
                    </div>
                  )}

                  {selectedStatTab === 'ACHIEVEMENT' && (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-[#1B2421]">
                          Rincian Siswa Berdasar Prestasi ({studentStatistics.achievementStudents.length} siswa · {studentStatistics.totalAchievements} prestasi)
                        </h4>
                      </div>

                      {studentStatistics.achievementCategories.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 text-xs">
                          <button
                            type="button"
                            onClick={() => setStatAchievementCatFilter('ALL')}
                            className={`rounded-lg px-2.5 py-1 font-semibold transition-colors ${
                              statAchievementCatFilter === 'ALL'
                                ? 'bg-[#0A5C43] text-white'
                                : 'border border-[#DED7C8] bg-white text-[#1B2421] hover:bg-[#FCFAF6]'
                            }`}
                          >
                            Semua Bidang ({studentStatistics.achievementStudents.length})
                          </button>
                          {studentStatistics.achievementCategories.map((cat) => (
                            <button
                              key={cat.label}
                              type="button"
                              onClick={() => setStatAchievementCatFilter(cat.label)}
                              className={`rounded-lg px-2.5 py-1 font-semibold transition-colors ${
                                statAchievementCatFilter.toLowerCase() === cat.label.toLowerCase()
                                  ? 'bg-[#0A5C43] text-white'
                                  : 'border border-[#DED7C8] bg-white text-[#1B2421] hover:bg-[#FCFAF6]'
                              }`}
                            >
                              {cat.label} ({cat.studentCount} siswa / {cat.achievementCount})
                            </button>
                          ))}
                        </div>
                      )}

                      {(() => {
                        const filtered = studentStatistics.achievementStudents
                          .map((entry) => ({
                            student: entry.student,
                            achievements:
                              statAchievementCatFilter === 'ALL'
                                ? entry.achievements
                                : entry.achievements.filter((a) => {
                                    const label =
                                      canonicalizeLabel(a.category || '', DEFAULT_ACHIEVEMENT_CATEGORIES) ||
                                      'Belum Diisi';
                                    return label.toLowerCase() === statAchievementCatFilter.toLowerCase();
                                  }),
                          }))
                          .filter((entry) => entry.achievements.length > 0);

                        if (filtered.length === 0) {
                          return (
                            <div className="rounded-xl border border-[#DED7C8] bg-white p-6 text-center text-xs text-[#53625C]">
                              Belum ada data prestasi siswa pada filter ini.
                            </div>
                          );
                        }

                        return (
                          <div className="space-y-2.5">
                            {filtered.map(({ student: stu, achievements }) => (
                              <div
                                key={stu.STUDENT_ID}
                                className="rounded-xl border border-[#DED7C8] bg-white p-3.5 text-xs"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECE6DA] pb-2">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span
                                      className={`text-sm font-semibold ${
                                        stu.STATUS === 'SKORS'
                                          ? 'text-yellow-600 dark:text-yellow-400'
                                          : 'text-[#1B2421]'
                                      }`}
                                    >
                                      {stu.NAME}
                                    </span>
                                    <span className="font-mono text-[#53625C]">
                                      ({stu.NIS || '-'} / {stu.NISN || '-'})
                                    </span>
                                    <span className="font-medium text-[#1B2421]">
                                      · {classMap.get(stu.CLASS_ID)?.CLASS_NAME || '-'}
                                    </span>
                                    <span className="rounded bg-purple-100 px-2 py-0.5 text-[11px] font-bold text-purple-800">
                                      {achievements.length} Prestasi
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setStatsModalOpen(false);
                                        setClassFilter('ALL');
                                        setStatusFilter('ALL');
                                        setSearch(stu.NISN || stu.NIS || stu.NAME);
                                      }}
                                      className="rounded border border-[#DED7C8] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
                                    >
                                      Tampilkan
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setStatsModalOpen(false);
                                        setPreviewBio(stu);
                                      }}
                                      className="rounded border border-[#DED7C8] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
                                    >
                                      Biodata
                                    </button>
                                    {canEdit && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setStatsModalOpen(false);
                                          openEdit(stu);
                                        }}
                                        className="rounded bg-[#0A5C43] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#074532]"
                                      >
                                        Edit
                                      </button>
                                    )}
                                  </div>
                                </div>
                                <div className="mt-2 space-y-1.5">
                                  {achievements.map((ach, aIdx) => (
                                    <div
                                      key={aIdx}
                                      className="flex flex-wrap items-center gap-2 rounded-lg bg-[#FCFAF6] px-3 py-1.5"
                                    >
                                      <span className="rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-semibold text-purple-900">
                                        {canonicalizeLabel(ach.category || '', DEFAULT_ACHIEVEMENT_CATEGORIES) ||
                                          'Umum'}
                                      </span>
                                      <span className="font-semibold text-[#1B2421]">
                                        {ach.title || '-'}
                                      </span>
                                      {ach.level && (
                                        <span className="rounded bg-[#E8F3EE] px-1.5 py-0.5 text-[10px] font-medium text-[#0A5C43]">
                                          {ach.level}
                                        </span>
                                      )}
                                      {ach.year && (
                                        <span className="font-mono text-[11px] text-[#53625C]">
                                          ({ach.year})
                                        </span>
                                      )}
                                      {ach.notes && (
                                        <span className="text-[11px] text-[#53625C]">
                                          · {ach.notes}
                                        </span>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {(selectedStatTab === 'PARENT_JOB' ||
                    selectedStatTab === 'PARENT_EDU' ||
                    selectedStatTab === 'ISLAMIC_ORG') &&
                    (() => {
                      const modeConfig =
                        selectedStatTab === 'PARENT_JOB'
                          ? {
                              title: 'Rincian Orang Tua Berdasar Pekerjaan',
                              groups: parentBreakdownData.jobs,
                              activeFilter: statJobFilter,
                              setFilter: setStatJobFilter,
                              badgeClass: 'bg-sky-100 text-sky-900',
                              barClass: 'bg-sky-600',
                              activeBtnClass: 'bg-sky-700 text-white',
                              getAttr: (p: (typeof studentStatistics.uniqueParentProfiles)[number]) =>
                                p.job || 'Belum Diisi',
                              getSubAttr: () => '',
                            }
                          : selectedStatTab === 'PARENT_EDU'
                            ? {
                                title: 'Rincian Orang Tua Berdasar Pendidikan Formal Terakhir',
                                groups: parentBreakdownData.edus,
                                activeFilter: statEduFilter,
                                setFilter: setStatEduFilter,
                                badgeClass: 'bg-indigo-100 text-indigo-900',
                                barClass: 'bg-indigo-600',
                                activeBtnClass: 'bg-indigo-700 text-white',
                                getAttr: (p: (typeof studentStatistics.uniqueParentProfiles)[number]) =>
                                  p.eduLevel || 'Belum Diisi',
                                getSubAttr: (p: (typeof studentStatistics.uniqueParentProfiles)[number]) =>
                                  p.eduSchool,
                              }
                            : {
                                title: 'Rincian Orang Tua Berdasar Ormas / Kelompok Keislaman',
                                groups: parentBreakdownData.orgs,
                                activeFilter: statOrgFilter,
                                setFilter: setStatOrgFilter,
                                badgeClass: 'bg-[#E8F3EE] text-[#0A5C43]',
                                barClass: 'bg-[#0A5C43]',
                                activeBtnClass: 'bg-[#0A5C43] text-white',
                                getAttr: (p: (typeof studentStatistics.uniqueParentProfiles)[number]) =>
                                  p.islamicOrg || 'Belum Diisi',
                                getSubAttr: () => '',
                              };

                      const totalParentEntries = parentBreakdownData.totalParents || 1;
                      const filteredGroups =
                        modeConfig.activeFilter === 'ALL'
                          ? modeConfig.groups
                          : modeConfig.groups.filter(
                              (g) => g.label.toLowerCase() === modeConfig.activeFilter.toLowerCase()
                            );
                      const flatParents = filteredGroups.flatMap((g) => g.items);

                      return (
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="text-xs font-bold uppercase tracking-wider text-[#1B2421]">
                              {modeConfig.title} ({flatParents.length} orang tua)
                            </h4>
                            <div className="inline-flex rounded-lg border border-[#DED7C8] bg-white p-0.5 text-xs">
                              {(
                                [
                                  { id: 'ALL', label: 'Ayah & Ibu' },
                                  { id: 'AYAH', label: 'Ayah Saja' },
                                  { id: 'IBU', label: 'Ibu Saja' },
                                ] as const
                              ).map((roleTab) => (
                                <button
                                  key={roleTab.id}
                                  type="button"
                                  onClick={() => setStatParentRoleFilter(roleTab.id)}
                                  className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                                    statParentRoleFilter === roleTab.id
                                      ? 'bg-[#0A5C43] text-white'
                                      : 'text-[#53625C] hover:text-[#1B2421]'
                                  }`}
                                >
                                  {roleTab.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* Category distribution summary */}
                          {modeConfig.groups.length > 0 && (
                            <div className="space-y-2 rounded-xl border border-[#DED7C8] bg-white p-3.5">
                              <div className="flex flex-wrap gap-1.5 text-xs">
                                <button
                                  type="button"
                                  onClick={() => modeConfig.setFilter('ALL')}
                                  className={`rounded-lg px-2.5 py-1 font-semibold transition-colors ${
                                    modeConfig.activeFilter === 'ALL'
                                      ? 'bg-[#0A5C43] text-white'
                                      : 'border border-[#DED7C8] bg-[#FCFAF6] text-[#1B2421] hover:bg-[#E8F3EE]'
                                  }`}
                                >
                                  Semua ({parentBreakdownData.totalParents})
                                </button>
                                {modeConfig.groups.map((grp) => (
                                  <button
                                    key={grp.label}
                                    type="button"
                                    onClick={() => modeConfig.setFilter(grp.label)}
                                    className={`rounded-lg px-2.5 py-1 font-semibold transition-colors ${
                                      modeConfig.activeFilter.toLowerCase() === grp.label.toLowerCase()
                                        ? modeConfig.activeBtnClass
                                        : 'border border-[#DED7C8] bg-[#FCFAF6] text-[#1B2421] hover:bg-[#E8F3EE]'
                                    }`}
                                  >
                                    {grp.label} ({grp.items.length})
                                  </button>
                                ))}
                              </div>

                              <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                                {modeConfig.groups.map((grp) => {
                                  const pct = Math.round((grp.items.length / totalParentEntries) * 100);
                                  return (
                                    <button
                                      key={grp.label}
                                      type="button"
                                      onClick={() =>
                                        modeConfig.setFilter(
                                          modeConfig.activeFilter.toLowerCase() === grp.label.toLowerCase()
                                            ? 'ALL'
                                            : grp.label
                                        )
                                      }
                                      className="rounded-lg border border-[#ECE6DA] bg-[#FCFAF6] p-2 text-left transition-colors hover:border-[#DED7C8]"
                                    >
                                      <div className="flex items-center justify-between gap-2 text-xs">
                                        <span className="truncate font-semibold text-[#1B2421]">
                                          {grp.label}
                                        </span>
                                        <span className="shrink-0 font-mono text-[11px] font-semibold text-[#53625C] tabular-nums">
                                          {grp.items.length} org ({pct}%) · {grp.studentCount} siswa
                                        </span>
                                      </div>
                                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#ECE6DA]">
                                        <div
                                          className={`h-full rounded-full ${
                                            grp.label === 'Belum Diisi' ? 'bg-[#53625C]/50' : modeConfig.barClass
                                          }`}
                                          style={{ width: `${Math.max(pct, 2)}%` }}
                                        />
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {flatParents.length === 0 ? (
                            <div className="rounded-xl border border-[#DED7C8] bg-white p-6 text-center text-xs text-[#53625C]">
                              Belum ada data pada kategori ini.
                            </div>
                          ) : (
                            <div className="space-y-2">
                              {flatParents.map((parent) => {
                                const attrVal = modeConfig.getAttr(parent);
                                const subAttr = modeConfig.getSubAttr(parent);
                                const primaryStudent = parent.students[0];
                                return (
                                  <div
                                    key={parent.key}
                                    className="rounded-xl border border-[#DED7C8] bg-white p-3.5 text-xs"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span
                                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                            parent.role === 'AYAH'
                                              ? 'bg-[#E8F3EE] text-[#0A5C43]'
                                              : 'border border-[#EEDBB3] bg-[#FDF7E7] text-[#8A6112]'
                                          }`}
                                        >
                                          {parent.role === 'AYAH' ? 'Ayah' : 'Ibu'}
                                        </span>
                                        <span className="text-sm font-bold text-[#1B2421]">
                                          {parent.parentName}
                                        </span>
                                        <span
                                          className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                                            attrVal === 'Belum Diisi'
                                              ? 'bg-[#ECE6DA] text-[#53625C]'
                                              : modeConfig.badgeClass
                                          }`}
                                        >
                                          {attrVal}
                                        </span>
                                        {subAttr && (
                                          <span className="text-[#53625C]">· {subAttr}</span>
                                        )}
                                      </div>
                                      {primaryStudent && (
                                        <div className="flex items-center gap-1.5">
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setStatsModalOpen(false);
                                              setClassFilter('ALL');
                                              setStatusFilter('ALL');
                                              setSearch(
                                                primaryStudent.NISN ||
                                                  primaryStudent.NIS ||
                                                  primaryStudent.NAME
                                              );
                                            }}
                                            className="rounded border border-[#DED7C8] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
                                          >
                                            Tampilkan
                                          </button>
                                          {canEdit && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setStatsModalOpen(false);
                                                openEdit(primaryStudent);
                                              }}
                                              className="rounded bg-[#0A5C43] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#074532]"
                                            >
                                              Edit
                                            </button>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                    <div className="mt-2 flex flex-wrap gap-1.5">
                                      {parent.students.map((child) => (
                                        <button
                                          key={child.STUDENT_ID}
                                          type="button"
                                          onClick={() => {
                                            setStatsModalOpen(false);
                                            setPreviewBio(child);
                                          }}
                                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#DED7C8] bg-[#FCFAF6] px-2.5 py-1 text-[11px] hover:bg-[#E8F3EE]"
                                          title="Lihat Biodata Siswa"
                                        >
                                          <span
                                            className={`font-semibold ${
                                              child.STATUS === 'SKORS'
                                                ? 'text-yellow-600 dark:text-yellow-400'
                                                : 'text-[#1B2421]'
                                            }`}
                                          >
                                            {child.NAME}
                                          </span>
                                          <span className="text-[#53625C]">
                                            ({classMap.get(child.CLASS_ID)?.CLASS_NAME || '-'})
                                          </span>
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                </div>
              </div>
            </div>,
            document.body
          )}

        <ConfirmModal
          open={Boolean(deleteTarget)}
          danger
          title="Hapus Data Siswa"
          message={`Apakah Anda yakin ingin menghapus data siswa "${deleteTarget?.NAME}"? Seluruh nilai dan catatan rapor siswa ini juga akan dihapus.`}
          confirmLabel="Hapus Siswa"
          onConfirm={handleDelete}
          onCancel={() => setDeleteTarget(null)}
        />

        <ConfirmModal
          open={bulkDeleteConfirmOpen}
          danger
          title="Hapus Semua Siswa yang Diceklis"
          message={`Apakah Anda yakin ingin menghapus ${selectedVisibleStudents.length} data siswa yang diceklis? Seluruh nilai, rekap, dan catatan rapor siswa tersebut juga akan dihapus.`}
          confirmLabel="Hapus Semua Terpilih"
          onConfirm={handleBulkDelete}
          onCancel={() => setBulkDeleteConfirmOpen(false)}
        />
      </div>

      {/* Print-Only Container for Biodata PDF */}
      {printStudents.length > 0 && (
        <div className="print-only hidden">
          {printStudents.map((stu) => renderBiodataSheet(stu))}
        </div>
      )}
    </>
  );
};
