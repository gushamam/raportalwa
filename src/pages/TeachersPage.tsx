import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  GraduationCap,
  Loader2,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { DateInputDDMMYYYY } from '../components/DateInputDDMMYYYY';
import { DynamicTabs } from '../components/DynamicTabs';
import { ExcelIcon } from '../components/ExcelIcon';
import { SortableTh } from '../components/SortableTh';
import { TabContentReveal } from '../components/TabContentReveal';
import type {
  ERaporDatabase,
  Gender,
  PublicUser,
  Student,
  Teacher,
  TeacherDomicile,
  TeacherEmploymentStatus,
  TeacherProgramStatus,
  TeacherStatus,
} from '../types';
import { apiFetch, extractReadableErrorMessage } from '../utils/api';
import { formatDateDDMMYYYY, normalizeDateToISO } from '../utils/date';
import {
  downloadTeacherTemplate,
  exportTeachersToExcel,
  parseTeachersExcelFile,
} from '../utils/excel';
import { SortState, sortRows, toggleSort } from '../utils/sort';
import { cleanHumanTextValue, normalizeValidKkNumber } from '../utils/students';

type TeacherSortKey = 'nip' | 'name';
type TeacherFormTab = 'identitas' | 'kepegawaian';

interface MatchedStudentNikData {
  sourceLabel: string;
  name: string;
  kkNumber: string;
  address: string;
  district: string;
  regency: string;
  gender?: Gender;
  birthPlace?: string;
  birthDate?: string;
  phone?: string;
  spouseName?: string;
  studentNames: string;
  studentCount: string;
}

interface TeachersPageProps {
  db: Omit<ERaporDatabase, 'initialized'>;
  user: PublicUser;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

interface VillageOption {
  code: string;
  name: string;
  type: string;
}

interface NikParsedResponse {
  valid: boolean;
  gender?: Gender;
  birthDate?: string;
  province?: string;
  regency?: string;
  district?: string;
  villages?: VillageOption[];
}

const EMPLOYMENT_OPTIONS: TeacherEmploymentStatus[] = [
  'PNS',
  'PPPK',
  'GTY',
  'GTT',
  'Honorer',
];

const EDUCATION_OPTIONS = [
  'SMA / MA / Sederajat',
  'D1 / D2 / D3',
  'D4 / S1',
  'S2',
  'S3',
  "Ma'had Aly",
  'Pesantren / Salafiyah',
  'Lainnya',
];

const POSITION_SUGGESTIONS = [
  'Kepala Madrasah / Muadalah',
  'Wakil Kepala Kurikulum',
  'Wakil Kepala Kesiswaan',
  'Wali Kelas',
  'Guru Mata Pelajaran',
  'Guru Tahfidz',
  'Pembina Asrama',
  'Tata Usaha / Operator',
  'Bendahara',
];

function emptyTeacherForm(): Omit<Teacher, 'TEACHER_ID'> & { TEACHER_ID?: string } {
  return {
    NIP: '',
    NIK: '',
    NUPTK: '',
    KK_NUMBER: '',
    NAME: '',
    FRONT_TITLE: '',
    BACK_TITLE: '',
    GENDER: 'L',
    BIRTH_PLACE: '',
    BIRTH_DATE: '',
    ADDRESS: '',
    DISTRICT: '',
    REGENCY: '',
    PHONE: '',
    EMAIL: '',
    SOCIAL_MEDIA: '',
    SPOUSE_NAME: '',
    CHILDREN_COUNT: '',
    CHILDREN_NAMES: '',
    PHOTO: '',
    EMPLOYMENT_STATUS: 'GTY',
    RANK_GRADE: '',
    STRUCTURAL_POSITION: '',
    PROGRAM_STATUS: 'M',
    DOMICILE: 'MUKIM',
    LAST_EDUCATION: '',
    INSTITUTION: '',
    STUDY_PROGRAM: '',
    OTHER_EDUCATION: '',
    START_YEAR: '',
    STATUS: 'AKTIF',
  };
}

export function formatTeacherDisplayName(teacher: {
  FRONT_TITLE?: string;
  NAME: string;
  BACK_TITLE?: string;
}): string {
  const front = (teacher.FRONT_TITLE || '').trim();
  const base = (teacher.NAME || '').trim();
  const back = (teacher.BACK_TITLE || '').trim();
  const left = [front, base].filter(Boolean).join(' ');
  return back ? `${left}, ${back}` : left;
}

function normIdVal(v?: string): string {
  return String(v || '')
    .trim()
    .replace(/\s+/g, '')
    .toUpperCase();
}

function normDigits(v?: string): string {
  return String(v || '').replace(/\D/g, '');
}

function formatDistrictLabel(raw?: string): string {
  const clean = cleanHumanTextValue(raw);
  if (!clean) return '';
  return /^kec(?:amatan)?\.?\s+/i.test(clean) ? clean : `Kec. ${clean}`;
}

function extractTeacherKecKab(
  teacher: Pick<Teacher, 'DISTRICT' | 'REGENCY' | 'ADDRESS'>
): string {
  const d = formatDistrictLabel(teacher.DISTRICT);
  const r = cleanHumanTextValue(teacher.REGENCY);
  if (d || r) {
    return [d, r].filter(Boolean).join(', ');
  }
  const addr = cleanHumanTextValue(teacher.ADDRESS);
  if (!addr) return '';
  const parts = addr
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const kecPart = parts.find((p) => /^kec(?:amatan)?\.?\s+/i.test(p));
  const kabPart = parts.find((p) => /^(?:kab(?:upaten)?|kota)\.?\s+/i.test(p));
  if (kecPart || kabPart) {
    return [kecPart || '', kabPart || ''].filter(Boolean).join(', ');
  }
  if (parts.length >= 4) {
    return parts.slice(-3, -1).join(', ');
  }
  if (parts.length === 3) {
    return parts.slice(1).join(', ');
  }
  return parts.join(', ');
}

function buildStudentFullAddress(s: Student): string {
  const addr = cleanHumanTextValue(s.ADDRESS);
  const rtRw = cleanHumanTextValue(s.RT_RW);
  const village = cleanHumanTextValue(s.VILLAGE);
  const district = formatDistrictLabel(s.DISTRICT);
  const regency = cleanHumanTextValue(s.REGENCY);
  const province = cleanHumanTextValue(s.PROVINCE);
  return [addr, rtRw ? `RT/RW ${rtRw}` : '', village, district, regency, province]
    .filter(Boolean)
    .join(', ');
}

function findStudentOrParentByNik(
  students: Student[],
  nikDigits: string
): MatchedStudentNikData | null {
  const target = normDigits(nikDigits);
  if (!target || target.length < 6) return null;

  interface CandidateMatch {
    priority: number; // 1 = parent / head, 2 = other KK member, 3 = student
    sourceLabel: string;
    name: string;
    kkNumber: string;
    address: string;
    district: string;
    regency: string;
    gender?: Gender;
    birthPlace?: string;
    birthDate?: string;
    phone?: string;
    spouseName?: string;
    student: Student;
  }

  const candidates: CandidateMatch[] = [];

  for (const s of students) {
    const kkMembers = Array.isArray(s.KK_MEMBERS) ? s.KK_MEMBERS : [];
    const matchingMember = kkMembers.find((m) => normDigits(m.nik) === target);
    const kkNumber = cleanHumanTextValue(s.KK_NUMBER);
    const address = buildStudentFullAddress(s);
    const district = cleanHumanTextValue(s.DISTRICT);
    const regency = cleanHumanTextValue(s.REGENCY);
    const phone = cleanHumanTextValue(s.PHONE);
    const wifeMember = kkMembers.find((m) =>
      /istri/i.test(cleanHumanTextValue(m.status_hubungan_keluarga))
    );
    const wifeNameFromStu =
      cleanHumanTextValue(wifeMember?.nama_lengkap) || cleanHumanTextValue(s.MOTHER_NAME);

    if (normDigits(s.FATHER_NIK) === target) {
      candidates.push({
        priority: 1,
        sourceLabel: `Data Ayah Siswa (${s.NAME})`,
        name:
          cleanHumanTextValue(s.FATHER_NAME) ||
          cleanHumanTextValue(matchingMember?.nama_lengkap),
        kkNumber,
        address,
        district,
        regency,
        gender: 'L',
        birthPlace: cleanHumanTextValue(matchingMember?.tempat_lahir),
        birthDate: normalizeDateToISO(matchingMember?.tanggal_lahir) || '',
        phone,
        spouseName: wifeNameFromStu,
        student: s,
      });
      continue;
    }

    if (normDigits(s.MOTHER_NIK) === target) {
      candidates.push({
        priority: 1,
        sourceLabel: `Data Ibu Siswa (${s.NAME})`,
        name:
          cleanHumanTextValue(s.MOTHER_NAME) ||
          cleanHumanTextValue(matchingMember?.nama_lengkap),
        kkNumber,
        address,
        district,
        regency,
        gender: 'P',
        birthPlace: cleanHumanTextValue(matchingMember?.tempat_lahir),
        birthDate: normalizeDateToISO(matchingMember?.tanggal_lahir) || '',
        phone,
        student: s,
      });
      continue;
    }

    if (matchingMember) {
      const rel = cleanHumanTextValue(matchingMember.status_hubungan_keluarga);
      const rawSex = String(matchingMember.jenis_kelamin || '').trim().toUpperCase();
      const memberGender: Gender | undefined = rawSex.startsWith('P')
        ? 'P'
        : rawSex.startsWith('L')
          ? 'L'
          : undefined;
      const isHeadOrSpouse = /kepala\s+keluarga|istri|suami|ayah|ibu/i.test(rel);
      const isMaleHead =
        /kepala\s+keluarga|suami|ayah/i.test(rel) || memberGender === 'L';
      candidates.push({
        priority: isHeadOrSpouse ? 1 : 2,
        sourceLabel: `Data Orang Tua / Anggota KK Siswa ${s.NAME}${rel ? ` (${rel})` : ''}`,
        name: cleanHumanTextValue(matchingMember.nama_lengkap),
        kkNumber,
        address,
        district,
        regency,
        gender: memberGender,
        birthPlace: cleanHumanTextValue(matchingMember.tempat_lahir),
        birthDate: normalizeDateToISO(matchingMember.tanggal_lahir) || '',
        phone,
        spouseName: isMaleHead ? wifeNameFromStu : '',
        student: s,
      });
      continue;
    }

    if (normDigits(s.NIK) === target) {
      candidates.push({
        priority: 3,
        sourceLabel: `Data Siswa (${s.NAME})`,
        name: cleanHumanTextValue(s.NAME),
        kkNumber,
        address,
        district,
        regency,
        gender: s.GENDER,
        birthPlace: cleanHumanTextValue(s.BIRTH_PLACE),
        birthDate: normalizeDateToISO(s.BIRTH_DATE) || s.BIRTH_DATE || '',
        phone,
        student: s,
      });
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => a.priority - b.priority);
  const primary = candidates[0];
  const mergedName = candidates.find((c) => c.name)?.name || '';
  const mergedKkNumber = candidates.find((c) => normalizeValidKkNumber(c.kkNumber))?.kkNumber ||
    candidates.find((c) => c.kkNumber)?.kkNumber ||
    '';
  const mergedAddress = candidates.find((c) => c.address)?.address || '';
  const mergedDistrict = candidates.find((c) => c.district)?.district || '';
  const mergedRegency = candidates.find((c) => c.regency)?.regency || '';
  const mergedGender = candidates.find((c) => c.gender)?.gender;
  const mergedBirthPlace = candidates.find((c) => c.birthPlace)?.birthPlace || '';
  const mergedBirthDate = candidates.find((c) => c.birthDate)?.birthDate || '';
  const mergedPhone = candidates.find((c) => c.phone)?.phone || '';
  const mergedSpouseName = candidates.find((c) => c.spouseName)?.spouseName || '';

  const matchedKkKey = normalizeValidKkNumber(mergedKkNumber);
  const matchedStudentMap = new Map<string, Student>();
  for (const s of students) {
    const sKkKey = normalizeValidKkNumber(s.KK_NUMBER);
    const sameKk = Boolean(matchedKkKey && sKkKey === matchedKkKey);
    const sameParentNik =
      normDigits(s.FATHER_NIK) === target ||
      normDigits(s.MOTHER_NIK) === target ||
      (Array.isArray(s.KK_MEMBERS) && s.KK_MEMBERS.some((m) => normDigits(m.nik) === target));
    if (sameKk || sameParentNik) {
      // Exclude if matched purely as the student's own NIK without parent link
      if (primary.priority === 3 && normDigits(s.NIK) === target && !sameKk) {
        continue;
      }
      matchedStudentMap.set(s.STUDENT_ID, s);
    }
  }

  const sameKkNames: string[] = [];
  const seenNames = new Set<string>();
  for (const s of matchedStudentMap.values()) {
    const cleanStuName = cleanHumanTextValue(s.NAME);
    if (!cleanStuName) continue;
    const key = cleanStuName.toLowerCase();
    if (seenNames.has(key)) continue;
    seenNames.add(key);
    sameKkNames.push(cleanStuName);
  }

  return {
    sourceLabel: primary.sourceLabel,
    name: mergedName,
    kkNumber: mergedKkNumber,
    address: mergedAddress,
    district: mergedDistrict,
    regency: mergedRegency,
    gender: mergedGender,
    birthPlace: mergedBirthPlace,
    birthDate: mergedBirthDate,
    phone: mergedPhone,
    spouseName: mergedSpouseName,
    studentNames: sameKkNames.join(', '),
    studentCount: sameKkNames.length > 0 ? String(sameKkNames.length) : '',
  };
}

function formatProgramLabel(status: TeacherProgramStatus): string {
  if (status === 'M') return 'M (Muadalah)';
  if (status === 'T') return 'T (Tahfidz)';
  if (status === 'MT') return 'MT (Muadalah & Tahfidz)';
  return '-';
}

function formatDomicileLabel(dom: TeacherDomicile): string {
  return dom === 'NONMUKIM' ? 'Nonmukim' : 'Mukim';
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
        w = Math.max(1, Math.round(w * scale));
        h = Math.max(1, Math.round(h * scale));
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

export const TeachersPage: React.FC<TeachersPageProps> = ({
  db,
  user,
  onRefresh,
  onToast,
}) => {
  const isAdmin = user.ROLE === 'ADMIN';
  const isPublik = user.ROLE === 'PUBLIK';
  const teachers = useMemo(() => db.TEACHERS || [], [db.TEACHERS]);
  const students = useMemo(() => db.STUDENTS || [], [db.STUDENTS]);

  const teachersByKk = useMemo(() => {
    const map = new Map<string, Teacher[]>();
    for (const t of teachers) {
      const kkKey = normalizeValidKkNumber(t.KK_NUMBER);
      if (!kkKey) continue;
      const list = map.get(kkKey) || [];
      list.push(t);
      map.set(kkKey, list);
    }
    return map;
  }, [teachers]);

  const getSameKkOtherTeachers = (kkRaw?: string, excludeTeacherId?: string): Teacher[] => {
    const kkKey = normalizeValidKkNumber(kkRaw);
    if (!kkKey) return [];
    return (teachersByKk.get(kkKey) || []).filter((t) => t.TEACHER_ID !== excludeTeacherId);
  };

  const studentsByKk = useMemo(() => {
    const map = new Map<string, Student[]>();
    for (const s of students) {
      const kkKey = normalizeValidKkNumber(s.KK_NUMBER);
      if (!kkKey) continue;
      const list = map.get(kkKey) || [];
      list.push(s);
      map.set(kkKey, list);
    }
    return map;
  }, [students]);

  const getLinkedStudentsForTeacher = (kkRaw?: string, nikRaw?: string): Student[] => {
    const byId = new Map<string, Student>();
    const kkKey = normalizeValidKkNumber(kkRaw);
    if (kkKey) {
      for (const s of studentsByKk.get(kkKey) || []) {
        byId.set(s.STUDENT_ID, s);
      }
    }
    const nikDigits = normDigits(nikRaw);
    if (nikDigits.length >= 6) {
      for (const s of students) {
        const isParent =
          normDigits(s.FATHER_NIK) === nikDigits ||
          normDigits(s.MOTHER_NIK) === nikDigits ||
          (Array.isArray(s.KK_MEMBERS) &&
            s.KK_MEMBERS.some((m) => normDigits(m.nik) === nikDigits));
        if (isParent) {
          byId.set(s.STUDENT_ID, s);
        }
      }
    }
    return Array.from(byId.values());
  };

  const [search, setSearch] = useState('');
  const [empFilter, setEmpFilter] = useState<string>('ALL');
  const [teacherStatusFilter, setTeacherStatusFilter] = useState<string>('ALL');
  const [genderFilter, setGenderFilter] = useState<string>('ALL');
  const [domicileFilter, setDomicileFilter] = useState<string>('ALL');
  const [programFilter, setProgramFilter] = useState<string>('ALL');
  const [sort, setSort] = useState<SortState<TeacherSortKey> | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [modalOpen, setModalOpen] = useState(false);
  const [formTab, setFormTab] = useState<TeacherFormTab>('identitas');
  const [form, setForm] = useState(emptyTeacherForm);
  const [saving, setSaving] = useState(false);
  const [nikLoading, setNikLoading] = useState(false);
  const [nikRegionText, setNikRegionText] = useState('');
  const [nikParsedRegion, setNikParsedRegion] = useState<{ district: string; regency: string }>({
    district: '',
    regency: '',
  });
  const [nikVillages, setNikVillages] = useState<VillageOption[]>([]);
  const [selectedVillage, setSelectedVillage] = useState('');
  const [matchedStudentInfo, setMatchedStudentInfo] = useState<MatchedStudentNikData | null>(null);

  const [detailTarget, setDetailTarget] = useState<Teacher | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Teacher | null>(null);
  const [importing, setImporting] = useState(false);
  const [dataMenuOpen, setDataMenuOpen] = useState(false);

  const [printMode, setPrintMode] = useState<'none' | 'single' | 'list'>('none');
  const [printTeacher, setPrintTeacher] = useState<Teacher | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const dataMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!dataMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (dataMenuRef.current && !dataMenuRef.current.contains(e.target as Node)) {
        setDataMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDataMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [dataMenuOpen]);

  // Base filtered teachers (search + toggle aktif/tidak aktif) before 4-step cascade
  const baseTeachers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return teachers.filter((t) => {
      if (teacherStatusFilter !== 'ALL' && t.STATUS !== teacherStatusFilter) return false;
      if (q) {
        const displayName = formatTeacherDisplayName(t).toLowerCase();
        const kecKab = extractTeacherKecKab(t).toLowerCase();
        const hit =
          displayName.includes(q) ||
          (t.NAME || '').toLowerCase().includes(q) ||
          (t.NIK || '').toLowerCase().includes(q) ||
          (t.NIP || '').toLowerCase().includes(q) ||
          (t.NUPTK || '').toLowerCase().includes(q) ||
          (t.KK_NUMBER || '').toLowerCase().includes(q) ||
          kecKab.includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [teachers, search, teacherStatusFilter]);

  // Step 1: L/P (Gender)
  const genderCounts = useMemo(() => {
    let l = 0;
    let p = 0;
    for (const t of baseTeachers) {
      if (t.GENDER === 'P') p++;
      else l++;
    }
    return { total: baseTeachers.length, L: l, P: p };
  }, [baseTeachers]);

  const afterGenderTeachers = useMemo(() => {
    if (genderFilter === 'ALL') return baseTeachers;
    return baseTeachers.filter((t) => t.GENDER === genderFilter);
  }, [baseTeachers, genderFilter]);

  // Step 2: Domisili (cascaded from L/P)
  const domicileCounts = useMemo(() => {
    let mukim = 0;
    let nonmukim = 0;
    for (const t of afterGenderTeachers) {
      if (t.DOMICILE === 'NONMUKIM') nonmukim++;
      else mukim++;
    }
    return { total: afterGenderTeachers.length, MUKIM: mukim, NONMUKIM: nonmukim };
  }, [afterGenderTeachers]);

  const afterDomicileTeachers = useMemo(() => {
    if (domicileFilter === 'ALL') return afterGenderTeachers;
    return afterGenderTeachers.filter((t) => {
      const dom = t.DOMICILE === 'NONMUKIM' ? 'NONMUKIM' : 'MUKIM';
      return dom === domicileFilter;
    });
  }, [afterGenderTeachers, domicileFilter]);

  // Step 3: Status Program (cascaded from L/P -> Domisili)
  const programCounts = useMemo(() => {
    let m = 0;
    let tCount = 0;
    let mt = 0;
    let other = 0;
    for (const t of afterDomicileTeachers) {
      const prog = (t.PROGRAM_STATUS || '').trim().toUpperCase();
      if (prog === 'M') m++;
      else if (prog === 'T') tCount++;
      else if (prog === 'MT') mt++;
      else other++;
    }
    return { total: afterDomicileTeachers.length, M: m, T: tCount, MT: mt, OTHER: other };
  }, [afterDomicileTeachers]);

  const afterProgramTeachers = useMemo(() => {
    if (programFilter === 'ALL') return afterDomicileTeachers;
    return afterDomicileTeachers.filter((t) => {
      const prog = (t.PROGRAM_STATUS || '').trim().toUpperCase();
      if (programFilter === 'M') return prog === 'M';
      if (programFilter === 'T') return prog === 'T';
      if (programFilter === 'MT') return prog === 'MT';
      if (programFilter === 'OTHER') return prog !== 'M' && prog !== 'T' && prog !== 'MT';
      return true;
    });
  }, [afterDomicileTeachers, programFilter]);

  // Step 4: Kepegawaian (cascaded from L/P -> Domisili -> Status Program)
  const employmentCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const opt of EMPLOYMENT_OPTIONS) map[opt] = 0;
    for (const t of afterProgramTeachers) {
      const emp = t.EMPLOYMENT_STATUS || '';
      if (emp in map) map[emp]++;
    }
    return { total: afterProgramTeachers.length, byOption: map };
  }, [afterProgramTeachers]);

  const filteredTeachers = useMemo(() => {
    if (empFilter === 'ALL') return afterProgramTeachers;
    return afterProgramTeachers.filter((t) => t.EMPLOYMENT_STATUS === empFilter);
  }, [afterProgramTeachers, empFilter]);

  const handleGenderFilterChange = (value: string) => {
    setGenderFilter(value);
    setDomicileFilter('ALL');
    setProgramFilter('ALL');
    setEmpFilter('ALL');
  };

  const handleDomicileFilterChange = (value: string) => {
    setDomicileFilter(value);
    setProgramFilter('ALL');
    setEmpFilter('ALL');
  };

  const handleProgramFilterChange = (value: string) => {
    setProgramFilter(value);
    setEmpFilter('ALL');
  };

  const sortedTeachers = useMemo(
    () =>
      sortRows(filteredTeachers, sort, {
        nip: (t) => t.NIP || '',
        name: (t) => t.NAME || '',
      }),
    [filteredTeachers, sort]
  );

  const totalPages = Math.max(1, Math.ceil(sortedTeachers.length / pageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    setPage(1);
  }, [search, empFilter, teacherStatusFilter, genderFilter, domicileFilter, programFilter, pageSize]);

  const pagedTeachers = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return sortedTeachers.slice(start, start + pageSize);
  }, [sortedTeachers, safePage, pageSize]);

  const duplicateWarnings = useMemo(() => {
    const excludeId = form.TEACHER_ID || '';
    const nipKey = normIdVal(form.NIP);
    const nikDigits = normDigits(form.NIK) || normIdVal(form.NIK);
    const nuptkKey = normIdVal(form.NUPTK);

    const dupNip = nipKey
      ? teachers.find((t) => t.TEACHER_ID !== excludeId && normIdVal(t.NIP) === nipKey)
      : undefined;
    const dupNik = nikDigits
      ? teachers.find(
          (t) =>
            t.TEACHER_ID !== excludeId &&
            (normDigits(t.NIK) || normIdVal(t.NIK)) === nikDigits
        )
      : undefined;
    const dupNuptk = nuptkKey
      ? teachers.find((t) => t.TEACHER_ID !== excludeId && normIdVal(t.NUPTK) === nuptkKey)
      : undefined;

    return { dupNip, dupNik, dupNuptk };
  }, [form.TEACHER_ID, form.NIP, form.NIK, form.NUPTK, teachers]);

  const resetFilters = () => {
    setSearch('');
    setEmpFilter('ALL');
    setTeacherStatusFilter('ALL');
    setGenderFilter('ALL');
    setDomicileFilter('ALL');
    setProgramFilter('ALL');
  };

  const hasActiveFilter =
    Boolean(search.trim()) ||
    empFilter !== 'ALL' ||
    teacherStatusFilter !== 'ALL' ||
    genderFilter !== 'ALL' ||
    domicileFilter !== 'ALL' ||
    programFilter !== 'ALL';

  const applyStudentMatchToForm = (
    match: MatchedStudentNikData,
    forceOverwrite = false
  ) => {
    setForm((prev) => ({
      ...prev,
      NAME:
        match.name && (forceOverwrite || !prev.NAME.trim())
          ? match.name
          : prev.NAME,
      KK_NUMBER:
        match.kkNumber && (forceOverwrite || !(prev.KK_NUMBER || '').trim())
          ? match.kkNumber
          : prev.KK_NUMBER,
      SPOUSE_NAME:
        match.spouseName && (forceOverwrite || !(prev.SPOUSE_NAME || '').trim())
          ? match.spouseName
          : prev.SPOUSE_NAME,
      CHILDREN_COUNT:
        match.studentCount && (forceOverwrite || !(prev.CHILDREN_COUNT || '').trim())
          ? match.studentCount
          : prev.CHILDREN_COUNT,
      CHILDREN_NAMES:
        match.studentNames && (forceOverwrite || !(prev.CHILDREN_NAMES || '').trim())
          ? match.studentNames
          : prev.CHILDREN_NAMES,
      ADDRESS:
        match.address && (forceOverwrite || !prev.ADDRESS.trim())
          ? match.address
          : prev.ADDRESS,
      DISTRICT:
        match.district && (forceOverwrite || !(prev.DISTRICT || '').trim())
          ? match.district
          : prev.DISTRICT,
      REGENCY:
        match.regency && (forceOverwrite || !(prev.REGENCY || '').trim())
          ? match.regency
          : prev.REGENCY,
      GENDER: match.gender || prev.GENDER,
      BIRTH_PLACE:
        match.birthPlace && (forceOverwrite || !prev.BIRTH_PLACE.trim())
          ? match.birthPlace
          : prev.BIRTH_PLACE,
      BIRTH_DATE:
        match.birthDate && (forceOverwrite || !prev.BIRTH_DATE.trim())
          ? match.birthDate
          : prev.BIRTH_DATE,
      PHONE:
        match.phone && (forceOverwrite || !prev.PHONE.trim())
          ? match.phone
          : prev.PHONE,
    }));
  };

  const lookupNikInfo = async (nikRaw: string, forceOverwriteAddress = false) => {
    const clean = nikRaw.replace(/\D/g, '');
    if (clean.length !== 16) {
      setNikVillages([]);
      setNikRegionText('');
      setNikParsedRegion({ district: '', regency: '' });
      setMatchedStudentInfo(null);
      return;
    }

    const studentMatch = findStudentOrParentByNik(students, clean);
    setMatchedStudentInfo(studentMatch);
    if (studentMatch) {
      applyStudentMatchToForm(studentMatch, forceOverwriteAddress);
      onToast(
        'success',
        `NIK ditemukan di ${studentMatch.sourceLabel}. Nama, No. KK, alamat${studentMatch.studentNames ? ', dan nama siswa satu KK' : ''} ditarik otomatis.`
      );
    }

    setNikLoading(true);
    try {
      const res = await apiFetch<NikParsedResponse>(
        `/api/wilayah/parse-nik?nik=${encodeURIComponent(clean)}`
      );
      const sortedVillages = [...(res.villages || [])].sort((a, b) =>
        a.name.localeCompare(b.name, 'id')
      );
      setNikVillages(sortedVillages);
      const regionParts = [
        res.district ? `Kec. ${res.district}` : '',
        res.regency || '',
        res.province || '',
      ].filter(Boolean);
      const regionSummary = regionParts.join(', ');
      setNikRegionText(regionSummary);
      setNikParsedRegion({
        district: res.district || '',
        regency: res.regency || '',
      });

      setForm((prev) => {
        const shouldFillAddress =
          (forceOverwriteAddress && !studentMatch?.address) || !prev.ADDRESS.trim();
        const shouldFillDistrict =
          (forceOverwriteAddress && !studentMatch?.district) || !(prev.DISTRICT || '').trim();
        const shouldFillRegency =
          (forceOverwriteAddress && !studentMatch?.regency) || !(prev.REGENCY || '').trim();
        return {
          ...prev,
          GENDER: studentMatch?.gender || res.gender || prev.GENDER,
          BIRTH_DATE: prev.BIRTH_DATE.trim()
            ? forceOverwriteAddress && !studentMatch?.birthDate
              ? res.birthDate || prev.BIRTH_DATE
              : prev.BIRTH_DATE
            : res.birthDate || prev.BIRTH_DATE,
          ADDRESS: shouldFillAddress && regionSummary ? regionSummary : prev.ADDRESS,
          DISTRICT:
            shouldFillDistrict && res.district ? res.district : prev.DISTRICT,
          REGENCY:
            shouldFillRegency && res.regency ? res.regency : prev.REGENCY,
        };
      });

      if (!studentMatch) {
        if (res.valid) {
          onToast(
            'info',
            regionSummary
              ? `Data NIK terbaca (${res.gender === 'P' ? 'Perempuan' : 'Laki-laki'}, ${regionSummary}).`
              : `Tanggal lahir & jenis kelamin berhasil dideteksi dari NIK.`
          );
        } else if (forceOverwriteAddress) {
          onToast('error', 'Format 16 digit NIK tidak valid atau kode wilayah tidak ditemukan.');
        }
      }
    } catch {
      if (forceOverwriteAddress && !studentMatch) {
        onToast('error', 'Gagal memproses wilayah dari NIK.');
      }
    } finally {
      setNikLoading(false);
    }
  };

  const openAdd = () => {
    setForm(emptyTeacherForm());
    setFormTab('identitas');
    setNikVillages([]);
    setNikRegionText('');
    setNikParsedRegion({ district: '', regency: '' });
    setSelectedVillage('');
    setMatchedStudentInfo(null);
    setModalOpen(true);
  };

  const openEdit = (t: Teacher) => {
    const nikDigits = normDigits(t.NIK);
    const nikMatch =
      nikDigits.length >= 6 ? findStudentOrParentByNik(students, nikDigits) : null;
    setForm({
      TEACHER_ID: t.TEACHER_ID,
      NIP: t.NIP || '',
      NIK: t.NIK || '',
      NUPTK: t.NUPTK || '',
      KK_NUMBER: t.KK_NUMBER || nikMatch?.kkNumber || '',
      NAME: t.NAME || nikMatch?.name || '',
      FRONT_TITLE: t.FRONT_TITLE || '',
      BACK_TITLE: t.BACK_TITLE || '',
      GENDER: t.GENDER === 'P' ? 'P' : 'L',
      BIRTH_PLACE: t.BIRTH_PLACE || nikMatch?.birthPlace || '',
      BIRTH_DATE:
        normalizeDateToISO(t.BIRTH_DATE) || t.BIRTH_DATE || nikMatch?.birthDate || '',
      ADDRESS: t.ADDRESS || nikMatch?.address || '',
      DISTRICT: t.DISTRICT || nikMatch?.district || '',
      REGENCY: t.REGENCY || nikMatch?.regency || '',
      PHONE: t.PHONE || nikMatch?.phone || '',
      EMAIL: t.EMAIL || '',
      SOCIAL_MEDIA: t.SOCIAL_MEDIA || '',
      SPOUSE_NAME: t.SPOUSE_NAME || nikMatch?.spouseName || '',
      CHILDREN_COUNT: t.CHILDREN_COUNT || nikMatch?.studentCount || '',
      CHILDREN_NAMES: t.CHILDREN_NAMES || nikMatch?.studentNames || '',
      PHOTO: t.PHOTO || '',
      EMPLOYMENT_STATUS: t.EMPLOYMENT_STATUS || 'GTY',
      RANK_GRADE: t.RANK_GRADE || '',
      STRUCTURAL_POSITION: t.STRUCTURAL_POSITION || '',
      PROGRAM_STATUS: t.PROGRAM_STATUS || '',
      DOMICILE: t.DOMICILE || 'MUKIM',
      LAST_EDUCATION: t.LAST_EDUCATION || '',
      INSTITUTION: t.INSTITUTION || '',
      STUDY_PROGRAM: t.STUDY_PROGRAM || '',
      OTHER_EDUCATION: t.OTHER_EDUCATION || '',
      START_YEAR: t.START_YEAR || '',
      STATUS: t.STATUS || 'AKTIF',
    });
    setFormTab('identitas');
    setNikVillages([]);
    setNikRegionText('');
    setNikParsedRegion({ district: '', regency: '' });
    setSelectedVillage('');
    setMatchedStudentInfo(nikMatch);
    setModalOpen(true);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onToast('error', 'Pilih file foto berformat JPG atau PNG.');
      return;
    }
    try {
      const base64 = await compressPhotoToBase64(file);
      setForm((prev) => ({ ...prev, PHOTO: base64 }));
      onToast('success', 'Foto guru siap disimpan.');
    } catch (err) {
      onToast('error', extractReadableErrorMessage(err, 'Gagal memproses foto'));
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;

    if (!form.NIP.trim()) {
      setFormTab('identitas');
      onToast('error', 'NIP./NIY wajib diisi.');
      return;
    }
    if (!form.NIK.trim()) {
      setFormTab('identitas');
      onToast('error', 'NIK wajib diisi.');
      return;
    }
    if (!form.NAME.trim()) {
      setFormTab('identitas');
      onToast('error', 'Nama guru wajib diisi.');
      return;
    }
    if (duplicateWarnings.dupNip) {
      setFormTab('identitas');
      onToast('error', `NIP./NIY sudah digunakan oleh ${duplicateWarnings.dupNip.NAME}.`);
      return;
    }
    if (duplicateWarnings.dupNik) {
      setFormTab('identitas');
      onToast('error', `NIK sudah terdaftar atas nama ${duplicateWarnings.dupNik.NAME}.`);
      return;
    }
    if (duplicateWarnings.dupNuptk) {
      setFormTab('identitas');
      onToast('error', `NUPTK sudah digunakan oleh ${duplicateWarnings.dupNuptk.NAME}.`);
      return;
    }

    setSaving(true);
    try {
      await apiFetch('/api/teachers', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      await onRefresh();
      setModalOpen(false);
      onToast(
        'success',
        form.TEACHER_ID ? 'Data guru berhasil diperbarui.' : 'Data guru baru berhasil ditambahkan.'
      );
    } catch (err) {
      onToast('error', extractReadableErrorMessage(err, 'Gagal menyimpan data guru.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !isAdmin) return;
    try {
      await apiFetch(`/api/teachers/${encodeURIComponent(deleteTarget.TEACHER_ID)}`, {
        method: 'DELETE',
      });
      await onRefresh();
      onToast('success', `Data guru "${deleteTarget.NAME}" berhasil dihapus.`);
    } catch (err) {
      onToast('error', extractReadableErrorMessage(err, 'Gagal menghapus data guru.'));
    } finally {
      setDeleteTarget(null);
    }
  };

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !isAdmin) return;
    setImporting(true);
    try {
      const rows = await parseTeachersExcelFile(file);
      if (rows.length === 0) {
        onToast('error', 'File Excel kosong atau format kolom tidak sesuai template.');
        return;
      }
      const res = await apiFetch<{
        created: number;
        updated: number;
        skipped: number;
        duplicates: number;
        skippedDetails?: string[];
      }>('/api/teachers/import', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
      if (res.created > 0 || res.updated > 0) {
        await onRefresh();
      }
      const parts = [
        res.created > 0 ? `${res.created} guru baru` : '',
        res.updated > 0 ? `${res.updated} diperbarui` : '',
        res.duplicates > 0 ? `${res.duplicates} duplikat dilewati` : '',
        res.skipped > 0 ? `${res.skipped} baris tidak lengkap` : '',
      ].filter(Boolean);
      const firstDetail = res.skippedDetails?.[0] ? ` (${res.skippedDetails[0]})` : '';
      if (res.created === 0 && res.updated === 0) {
        onToast(
          res.duplicates > 0 || res.skipped > 0 ? 'info' : 'error',
          `Tidak ada data guru baru yang diimpor: ${parts.join(', ') || 'periksa isi file Excel'}${firstDetail}.`
        );
      } else {
        onToast('success', `Impor selesai: ${parts.join(', ') || 'selesai'}${firstDetail}.`);
      }
    } catch (err) {
      onToast('error', extractReadableErrorMessage(err, 'Gagal mengimpor file Excel guru.'));
    } finally {
      setImporting(false);
    }
  };

  const handleExportExcel = () => {
    if (sortedTeachers.length === 0) {
      onToast('info', 'Tidak ada data guru untuk diekspor.');
      return;
    }
    exportTeachersToExcel(sortedTeachers, 'Data_Guru_eRapor.xlsx');
    onToast('success', `Berhasil mengekspor ${sortedTeachers.length} data guru ke Excel.`);
  };

  const triggerPrintSingle = (t: Teacher) => {
    setPrintTeacher(t);
    setPrintMode('single');
    const prevTitle = document.title;
    document.title = `Profil-Guru-${t.NAME}`;
    setTimeout(() => {
      window.print();
      setTimeout(() => {
        document.title = prevTitle;
        setPrintMode('none');
        setPrintTeacher(null);
      }, 400);
    }, 150);
  };

  const triggerPrintAll = () => {
    if (sortedTeachers.length === 0) {
      onToast('info', 'Tidak ada data guru untuk dicetak.');
      return;
    }
    setPrintTeacher(null);
    setPrintMode('list');
    const prevTitle = document.title;
    document.title = `Daftar-Data-Guru-${db.SETTINGS.ACTIVE_YEAR}`;
    setTimeout(() => {
      window.print();
      setTimeout(() => {
        document.title = prevTitle;
        setPrintMode('none');
      }, 400);
    }, 150);
  };

  const hasLogo = Boolean(db.SETTINGS.LOGO_FILE_ID);

  return (
    <>
      <div className="no-print space-y-5">
        {/* 4-Step Cascade Filter (L/P -> Domisili -> Status Program -> Kepegawaian) + Excel & PDF + Tambah Guru */}
        <div className="rounded-xl border border-[#DED7C8] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.02)]">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#53625C]">
            <span className="font-semibold text-[#1B2421]">
              Filter 
            </span>
            <div className="flex items-center gap-3">
              <span className="font-mono tabular-nums">
                Menampilkan <strong className="text-[#0A5C43]">{filteredTeachers.length}</strong> dari{' '}
                {teachers.length} guru
              </span>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={resetFilters}
                  title="Reset semua filter"
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#DED7C8] bg-white px-2 py-1 text-xs font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-end">
            <div className="flex min-w-0 flex-1 flex-col gap-2 md:flex-row md:items-center">
              {/* Step 1: L/P */}
              <div className="min-w-0 flex-1">
                <label
                  htmlFor="teacher-cascade-gender"
                  className="mb-1 block text-[11px] font-semibold text-[#53625C]"
                >
                  1. JK
                </label>
                <select
                  id="teacher-cascade-gender"
                  aria-label="Filter Cascade L/P"
                  value={genderFilter}
                  onChange={(e) => handleGenderFilterChange(e.target.value)}
                  className="w-full rounded-xl border border-[#DED7C8] bg-white px-3 py-2 text-sm font-medium text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                >
                  <option value="ALL">Semua L/P ({genderCounts.total})</option>
                  <option value="L" disabled={genderCounts.L === 0}>
                    L — Laki-laki ({genderCounts.L})
                  </option>
                  <option value="P" disabled={genderCounts.P === 0}>
                    P — Perempuan ({genderCounts.P})
                  </option>
                </select>
              </div>

              <ChevronRight
                aria-hidden="true"
                className="mt-5 hidden h-4 w-4 shrink-0 text-[#53625C] md:block"
              />

              {/* Step 2: Domisili */}
              <div className="min-w-0 flex-1">
                <label
                  htmlFor="teacher-cascade-domicile"
                  className="mb-1 block text-[11px] font-semibold text-[#53625C]"
                >
                  2. Domisili
                </label>
                <select
                  id="teacher-cascade-domicile"
                  aria-label="Filter Cascade Domisili"
                  value={domicileFilter}
                  onChange={(e) => handleDomicileFilterChange(e.target.value)}
                  className="w-full rounded-xl border border-[#DED7C8] bg-white px-3 py-2 text-sm font-medium text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                >
                  <option value="ALL">Semua Domisili ({domicileCounts.total})</option>
                  <option value="MUKIM" disabled={domicileCounts.MUKIM === 0}>
                    Mukim ({domicileCounts.MUKIM})
                  </option>
                  <option value="NONMUKIM" disabled={domicileCounts.NONMUKIM === 0}>
                    Nonmukim ({domicileCounts.NONMUKIM})
                  </option>
                </select>
              </div>

              <ChevronRight
                aria-hidden="true"
                className="mt-5 hidden h-4 w-4 shrink-0 text-[#53625C] md:block"
              />

              {/* Step 3: Status Program */}
              <div className="min-w-0 flex-1">
                <label
                  htmlFor="teacher-cascade-program"
                  className="mb-1 block text-[11px] font-semibold text-[#53625C]"
                >
                  3. Status Program
                </label>
                <select
                  id="teacher-cascade-program"
                  aria-label="Filter Cascade Status Program"
                  value={programFilter}
                  onChange={(e) => handleProgramFilterChange(e.target.value)}
                  className="w-full rounded-xl border border-[#DED7C8] bg-white px-3 py-2 text-sm font-medium text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                >
                  <option value="ALL">Semua Program ({programCounts.total})</option>
                  <option value="M" disabled={programCounts.M === 0}>
                    M — Muadalah ({programCounts.M})
                  </option>
                  <option value="T" disabled={programCounts.T === 0}>
                    T — Tahfidz ({programCounts.T})
                  </option>
                  <option value="MT" disabled={programCounts.MT === 0}>
                    MT — Muadalah &amp; Tahfidz ({programCounts.MT})
                  </option>
                  <option value="OTHER" disabled={programCounts.OTHER === 0}>
                    Umum / Lainnya ({programCounts.OTHER})
                  </option>
                </select>
              </div>

              <ChevronRight
                aria-hidden="true"
                className="mt-5 hidden h-4 w-4 shrink-0 text-[#53625C] md:block"
              />

              {/* Step 4: Kepegawaian */}
              <div className="min-w-0 flex-1">
                <label
                  htmlFor="teacher-cascade-emp"
                  className="mb-1 block text-[11px] font-semibold text-[#53625C]"
                >
                  4. Kepegawaian
                </label>
                <select
                  id="teacher-cascade-emp"
                  aria-label="Filter Cascade Kepegawaian"
                  value={empFilter}
                  onChange={(e) => setEmpFilter(e.target.value)}
                  className="w-full rounded-xl border border-[#DED7C8] bg-white px-3 py-2 text-sm font-medium text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                >
                  <option value="ALL">Semua Kepegawaian ({employmentCounts.total})</option>
                  {EMPLOYMENT_OPTIONS.map((opt) => {
                    const count = employmentCounts.byOption[opt] ?? 0;
                    return (
                      <option key={opt} value={opt} disabled={count === 0}>
                        {opt} ({count})
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            {(isAdmin || !isPublik) && (
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <div className="relative" ref={dataMenuRef}>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="hidden"
                    onChange={handleImportExcel}
                  />
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => setDataMenuOpen((prev) => !prev)}
                    aria-expanded={dataMenuOpen}
                    aria-haspopup="menu"
                    className="inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border border-[#DED7C8] bg-white px-3.5 py-2 text-sm font-semibold text-[#1B2421] shadow-2xs transition-colors hover:bg-[#FCFAF6] disabled:opacity-60"
                  >
                    {importing ? (
                      <Loader2 className="h-4 w-4 animate-spin text-[#0A5C43]" />
                    ) : (
                      <ExcelIcon className="h-4 w-4 shrink-0" />
                    )}
                    <span>{importing ? 'Mengimpor...' : 'Excel & PDF'}</span>
                    <ChevronDown
                      className={`h-4 w-4 text-[#53625C] transition-transform ${
                        dataMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {dataMenuOpen && (
                    <div
                      role="menu"
                      className="absolute right-0 z-40 mt-2 w-52 overflow-hidden rounded-xl border border-[#DED7C8] bg-white py-1.5 shadow-xl"
                    >
                      {isAdmin && (
                        <>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setDataMenuOpen(false);
                              downloadTeacherTemplate();
                            }}
                            className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-sm font-medium text-[#1B2421] hover:bg-[#FCFAF6]"
                          >
                            <ExcelIcon className="h-4 w-4 shrink-0" />
                            <span>Template Excel</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setDataMenuOpen(false);
                              fileInputRef.current?.click();
                            }}
                            className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-sm font-medium text-[#1B2421] hover:bg-[#FCFAF6]"
                          >
                            <Upload className="h-4 w-4 shrink-0 text-[#0A5C43]" />
                            <span>Import Excel</span>
                          </button>
                        </>
                      )}
                      {!isPublik && (
                        <>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setDataMenuOpen(false);
                              handleExportExcel();
                            }}
                            className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-sm font-medium text-[#1B2421] hover:bg-[#FCFAF6]"
                          >
                            <ExcelIcon className="h-4 w-4 shrink-0" />
                            <span>Export Excel</span>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setDataMenuOpen(false);
                              triggerPrintAll();
                            }}
                            className="flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2 text-left text-sm font-medium text-[#1B2421] hover:bg-[#FCFAF6]"
                          >
                            <Printer className="h-4 w-4 shrink-0 text-[#0A5C43]" />
                            <span>Cetak PDF</span>
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {isAdmin && (
                  <button
                    type="button"
                    onClick={openAdd}
                    className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[#0A5C43] px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#074532]"
                  >
                    <Plus className="h-4 w-4 shrink-0" />
                    <span>Tambah Guru</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Table (Exact 11 Columns) */}
        <div className="overflow-hidden rounded-xl border border-[#DED7C8] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.02)]">
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#063828] text-white">
                <tr className="border-b border-[#042419]">
                  <th className="w-14 px-3 py-3.5 text-center">No.</th>
                  <th className="w-16 px-3 py-3.5 text-center">Foto</th>
                  <SortableTh
                    label="NIP."
                    sortKey="nip"
                    sort={sort}
                    onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                    className="px-3 py-3.5"
                  />
                  <th className="px-3 py-3.5">NIK</th>
                  <th className="px-3 py-3.5">NUPTK</th>
                  <th
                    aria-sort={
                      sort?.key === 'name'
                        ? sort.direction === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : 'none'
                    }
                    className="min-w-[270px] px-3 py-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSort((p) => toggleSort(p, 'name'))}
                        title="Klik untuk mengurutkan Nama Guru"
                        className={`inline-flex shrink-0 cursor-pointer items-center gap-1 transition-colors hover:text-[#fde047] ${
                          sort?.key === 'name' ? 'font-bold text-[#fde047]' : 'text-white'
                        }`}
                      >
                        <span>Nama Guru</span>
                        {sort?.key === 'name' ? (
                          sort.direction === 'asc' ? (
                            <ArrowUp className="h-4 w-4" />
                          ) : (
                            <ArrowDown className="h-4 w-4" />
                          )
                        ) : (
                          <ArrowUpDown className="h-4 w-4 text-emerald-200/85" />
                        )}
                      </button>

                      <div className="relative min-w-[130px] flex-1 max-w-[190px]">
                        <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-emerald-100/80" />
                        <input
                          type="text"
                          value={search}
                          onChange={(e) => setSearch(e.target.value)}
                          placeholder="Cari nama/NIP..."
                          aria-label="Cari nama guru, NIK, NIP, atau NUPTK"
                          className="w-full rounded-lg border border-white/25 bg-white/15 py-1 pr-6 pl-7 text-xs font-normal text-white placeholder:text-emerald-100/75 focus:border-amber-300 focus:bg-white/20 focus:outline-none"
                        />
                        {search && (
                          <button
                            type="button"
                            onClick={() => setSearch('')}
                            aria-label="Hapus pencarian"
                            className="absolute top-1/2 right-1.5 -translate-y-1/2 text-emerald-100/80 hover:text-white"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </th>
                  <th className="px-3 py-3.5 text-center">Jenis Kelamin</th>
                  <th className="px-3 py-3.5">Jabatan</th>
                  <th className="min-w-[170px] px-3 py-3.5">Alamat (Kec, Kab)</th>
                  <th className="px-2.5 py-2.5 text-center">
                    <div
                      role="group"
                      aria-label="Toggle filter guru aktif atau tidak aktif"
                      className="inline-flex items-center rounded-lg border border-white/20 bg-black/25 p-0.5 text-xs font-semibold"
                    >
                      <button
                        type="button"
                        aria-pressed={teacherStatusFilter === 'AKTIF'}
                        onClick={() =>
                          setTeacherStatusFilter((prev) => (prev === 'AKTIF' ? 'ALL' : 'AKTIF'))
                        }
                        title="Filter guru Aktif (klik lagi untuk tampilkan semua)"
                        className={`cursor-pointer rounded-md px-2 py-1 whitespace-nowrap transition-colors ${
                          teacherStatusFilter === 'AKTIF'
                            ? 'bg-emerald-400 text-[#063828] shadow-2xs'
                            : 'text-emerald-100/90 hover:text-white'
                        }`}
                      >
                        Aktif
                      </button>
                      <button
                        type="button"
                        aria-pressed={teacherStatusFilter === 'NONAKTIF'}
                        onClick={() =>
                          setTeacherStatusFilter((prev) =>
                            prev === 'NONAKTIF' ? 'ALL' : 'NONAKTIF'
                          )
                        }
                        title="Filter guru Tidak Aktif (klik lagi untuk tampilkan semua)"
                        className={`cursor-pointer rounded-md px-2 py-1 whitespace-nowrap transition-colors ${
                          teacherStatusFilter === 'NONAKTIF'
                            ? 'bg-red-500 text-white shadow-2xs'
                            : 'text-emerald-100/90 hover:text-white'
                        }`}
                      >
                        Tidak
                      </button>
                    </div>
                  </th>
                  <th className="w-40 px-3 py-3.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE6DA]">
                {pagedTeachers.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="px-4 py-12 text-center text-base text-[#53625C]">
                      {teachers.length === 0
                        ? 'Belum ada data guru. Klik "Tambah Guru" atau "Import Excel" untuk memulai.'
                        : 'Tidak ada data guru yang sesuai dengan pencarian atau filter.'}
                    </td>
                  </tr>
                ) : (
                  pagedTeachers.map((t, idx) => {
                    const rowNo = (safePage - 1) * pageSize + idx + 1;
                    const displayName = formatTeacherDisplayName(t);
                    const isInactive = t.STATUS !== 'AKTIF';
                    const kecKab = extractTeacherKecKab(t);
                    const sameKkOthers = getSameKkOtherTeachers(t.KK_NUMBER, t.TEACHER_ID);
                    const linkedStudents = getLinkedStudentsForTeacher(t.KK_NUMBER, t.NIK);
                    return (
                      <tr
                        key={t.TEACHER_ID}
                        className={
                          isInactive
                            ? 'bg-red-50/85 text-red-700 hover:bg-red-100/75'
                            : 'hover:bg-[#FCFAF6]'
                        }
                      >
                        <td
                          className={`px-3 py-3 text-center font-mono tabular-nums ${
                            isInactive ? 'text-red-700' : 'text-[#53625C]'
                          }`}
                        >
                          {rowNo}
                        </td>
                        <td className="px-3 py-3">
                          <div
                            className={`mx-auto flex h-11 w-11 items-center justify-center overflow-hidden rounded-full border ${
                              isInactive
                                ? 'border-red-300 bg-red-50'
                                : 'border-[#DED7C8] bg-white'
                            }`}
                          >
                            {t.PHOTO ? (
                              <img
                                src={t.PHOTO}
                                alt={t.NAME}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <span
                                className={`text-sm font-bold ${
                                  isInactive ? 'text-red-700' : 'text-[#0A5C43]'
                                }`}
                              >
                                {(t.NAME || 'G').slice(0, 2).toUpperCase()}
                              </span>
                            )}
                          </div>
                        </td>
                        <td
                          className={`px-3 py-3 font-mono whitespace-nowrap ${
                            isInactive ? 'text-red-700' : 'text-[#1B2421]'
                          }`}
                        >
                          {t.NIP || '-'}
                        </td>
                        <td
                          className={`px-3 py-3 font-mono whitespace-nowrap ${
                            isInactive ? 'text-red-700' : 'text-[#1B2421]'
                          }`}
                        >
                          {t.NIK || '-'}
                        </td>
                        <td
                          className={`px-3 py-3 font-mono whitespace-nowrap ${
                            isInactive ? 'text-red-700' : 'text-[#53625C]'
                          }`}
                        >
                          {t.NUPTK || '-'}
                        </td>
                        <td className="px-3 py-3">
                          <div
                            className={`font-semibold ${
                              isInactive ? 'text-red-800' : 'text-[#1B2421]'
                            }`}
                          >
                            {displayName}
                          </div>
                          <div
                            className={`mt-0.5 text-sm ${
                              isInactive ? 'text-red-600' : 'text-[#53625C]'
                            }`}
                          >
                            {t.PROGRAM_STATUS ? `${t.PROGRAM_STATUS} · ` : ''}
                            {formatDomicileLabel(t.DOMICILE)}
                          </div>
                          {sameKkOthers.length > 0 && (
                            <div className="mt-1 inline-block rounded-md border border-[#EEDBB3] bg-[#FDF7E7] px-2 py-0.5 text-xs font-medium text-[#8A6112]">
                              No. KK sama dengan{' '}
                              {sameKkOthers.map((o) => formatTeacherDisplayName(o)).join(', ')}
                            </div>
                          )}
                          {linkedStudents.length > 0 && (
                            <div
                              className={`mt-1 block text-xs font-medium ${
                                isInactive ? 'text-red-700' : 'text-[#0A5C43]'
                              }`}
                            >
                              Siswa satu KK: {linkedStudents.map((s) => s.NAME).join(', ')}
                            </div>
                          )}
                        </td>
                        <td
                          className={`px-3 py-3 text-center whitespace-nowrap ${
                            isInactive ? 'text-red-700' : 'text-[#1B2421]'
                          }`}
                        >
                          {t.GENDER === 'P' ? 'Perempuan' : 'Laki-laki'}
                        </td>
                        <td
                          className={`px-3 py-3 ${
                            isInactive ? 'text-red-700' : 'text-[#1B2421]'
                          }`}
                        >
                          {t.STRUCTURAL_POSITION || '-'}
                        </td>
                        <td
                          title={t.ADDRESS || undefined}
                          className={`px-3 py-3 text-sm ${
                            isInactive ? 'text-red-700' : 'text-[#1B2421]'
                          }`}
                        >
                          {kecKab || '-'}
                        </td>
                        <td className="px-3 py-3 text-center">
                          <span
                            className={`inline-block rounded-lg px-2.5 py-1 text-sm font-semibold ${
                              t.STATUS === 'AKTIF'
                                ? 'bg-[#E8F3EE] text-[#0A5C43]'
                                : 'border border-red-200 bg-red-100 text-red-700'
                            }`}
                          >
                            {t.STATUS === 'AKTIF' ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDetailTarget(t)}
                              title={`Detail profil ${t.NAME}`}
                              aria-label={`Detail profil ${t.NAME}`}
                              className="rounded-lg border border-[#DED7C8] bg-white p-2 text-[#1B2421] hover:bg-[#FCFAF6]"
                            >
                              <Eye className="h-4 w-4" />
                            </button>
                            {!isPublik && (
                              <button
                                type="button"
                                onClick={() => triggerPrintSingle(t)}
                                title={`Cetak profil ${t.NAME}`}
                                aria-label={`Cetak profil ${t.NAME}`}
                                className="rounded-lg border border-[#DED7C8] bg-white p-2 text-[#1B2421] hover:bg-[#FCFAF6]"
                              >
                                <Printer className="h-4 w-4" />
                              </button>
                            )}
                            {isAdmin && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEdit(t)}
                                  title={`Edit ${t.NAME}`}
                                  aria-label={`Edit ${t.NAME}`}
                                  className="rounded-lg border border-[#DED7C8] bg-white p-2 text-[#0A5C43] hover:bg-[#E8F3EE]"
                                >
                                  <Pencil className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(t)}
                                  title={`Hapus ${t.NAME}`}
                                  aria-label={`Hapus ${t.NAME}`}
                                  className="rounded-lg border border-red-200 bg-white p-2 text-[#C53030] hover:bg-red-50"
                                >
                                  <Trash2 className="h-4 w-4" />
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
                  {sortedTeachers.length === 0 ? 0 : (safePage - 1) * pageSize + 1}
                </strong>
                {' – '}
                <strong className="font-mono text-[#1B2421]">
                  {Math.min(safePage * pageSize, sortedTeachers.length)}
                </strong>{' '}
                dari <strong className="font-mono text-[#1B2421]">{sortedTeachers.length}</strong> guru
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
      </div>

      {/* Add / Edit Teacher Modal */}
      {modalOpen &&
        createPortal(
          <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
            <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#DED7C8] bg-white shadow-2xl">
              {/* Modal Header */}
              <div className="flex items-center justify-between border-b border-[#042419] bg-[#063828] px-6 py-4 text-white">
                <div>
                  <h3 className="text-xl font-bold">
                    {form.TEACHER_ID ? 'Edit Data Guru' : 'Tambah Data Guru'}
                  </h3>
                  <p className="text-sm text-emerald-100">
                    Lengkapi identitas guru dan data kepegawaian dengan benar.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg p-1.5 text-emerald-100 hover:bg-white/15 hover:text-white"
                  aria-label="Tutup form guru"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Tabs */}
              <div className="border-b border-[#DED7C8] bg-[#FCFAF6] px-6 py-3">
                <DynamicTabs
                  layoutId="teacher-form-tabs"
                  value={formTab}
                  onChange={setFormTab}
                  tabs={[
                    {
                      id: 'identitas',
                      label: 'A. Identitas Guru',
                      icon: <User className="h-4 w-4" />,
                    },
                    {
                      id: 'kepegawaian',
                      label: 'B. Data Kepegawaian',
                      icon: <Briefcase className="h-4 w-4" />,
                    },
                  ]}
                />
              </div>

              {/* Form Body */}
              <form onSubmit={handleSave} className="flex flex-1 flex-col overflow-hidden">
                <div className="flex-1 overflow-y-auto px-6 py-5">
                  {(duplicateWarnings.dupNip ||
                    duplicateWarnings.dupNik ||
                    duplicateWarnings.dupNuptk) && (
                    <div className="mb-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
                      {duplicateWarnings.dupNip && (
                        <div>• NIP./NIY sudah digunakan oleh {duplicateWarnings.dupNip.NAME}.</div>
                      )}
                      {duplicateWarnings.dupNik && (
                        <div>• NIK sudah digunakan oleh {duplicateWarnings.dupNik.NAME}.</div>
                      )}
                      {duplicateWarnings.dupNuptk && (
                        <div>• NUPTK sudah digunakan oleh {duplicateWarnings.dupNuptk.NAME}.</div>
                      )}
                    </div>
                  )}

                  <TabContentReveal activeKey={formTab}>
                    {formTab === 'identitas' ? (
                      <div className="space-y-5">
                        {/* Photo Upload + Core IDs */}
                        <div className="flex flex-col gap-5 sm:flex-row">
                          <div className="flex shrink-0 flex-col items-center gap-2.5 rounded-xl border border-[#DED7C8] bg-[#FCFAF6] p-4 sm:w-48">
                            <div className="flex h-36 w-28 items-center justify-center overflow-hidden rounded-xl border border-dashed border-[#DED7C8] bg-white">
                              {form.PHOTO ? (
                                <img
                                  src={form.PHOTO}
                                  alt="Foto Guru"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="px-2 text-center text-sm text-[#53625C]">
                                  Belum ada foto
                                </div>
                              )}
                            </div>
                            <input
                              ref={photoInputRef}
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={handlePhotoUpload}
                            />
                            <button
                              type="button"
                              onClick={() => photoInputRef.current?.click()}
                              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
                            >
                              <Upload className="h-4 w-4 text-[#0A5C43]" />
                              <span>Upload Foto</span>
                            </button>
                            {form.PHOTO && (
                              <button
                                type="button"
                                onClick={() => setForm((p) => ({ ...p, PHOTO: '' }))}
                                className="text-sm font-medium text-[#C53030] hover:underline"
                              >
                                Hapus Foto
                              </button>
                            )}
                          </div>

                          <div className="grid flex-1 grid-cols-1 gap-4 sm:grid-cols-2">
                            <div>
                              <label className="mb-1.5 block font-semibold text-[#1B2421]">
                                NIP. / NIY <span className="text-[#C53030]">*</span>
                              </label>
                              <input
                                required
                                value={form.NIP}
                                onChange={(e) => setForm({ ...form, NIP: e.target.value })}
                                placeholder="Wajib diisi"
                                className={`w-full rounded-xl border bg-white px-3.5 py-2.5 font-mono text-[#1B2421] focus:outline-none ${
                                  duplicateWarnings.dupNip
                                    ? 'border-red-500 focus:border-red-600'
                                    : 'border-[#DED7C8] focus:border-[#0A5C43]'
                                }`}
                              />
                            </div>

                            <div>
                              <label className="mb-1.5 block font-semibold text-[#1B2421]">
                                NUPTK
                              </label>
                              <input
                                value={form.NUPTK}
                                onChange={(e) => setForm({ ...form, NUPTK: e.target.value })}
                                placeholder="Opsional (16 digit)"
                                className={`w-full rounded-xl border bg-white px-3.5 py-2.5 font-mono text-[#1B2421] focus:outline-none ${
                                  duplicateWarnings.dupNuptk
                                    ? 'border-red-500 focus:border-red-600'
                                    : 'border-[#DED7C8] focus:border-[#0A5C43]'
                                }`}
                              />
                            </div>

                            <div className="sm:col-span-2">
                              <label className="mb-1.5 block font-semibold text-[#1B2421]">
                                NIK <span className="text-[#C53030]">*</span>{' '}
                                <span className="text-sm font-normal text-[#53625C]">
                                  (16 digit — otomatis cek data siswa/orang tua &amp; wilayah NIK)
                                </span>
                              </label>
                              <div className="flex gap-2">
                                <input
                                  required
                                  maxLength={20}
                                  value={form.NIK}
                                  onChange={(e) => {
                                    const nextNik = e.target.value;
                                    setForm((prev) => ({ ...prev, NIK: nextNik }));
                                    const digits = nextNik.replace(/\D/g, '');
                                    if (digits.length === 16) {
                                      void lookupNikInfo(digits, false);
                                    } else {
                                      setMatchedStudentInfo(null);
                                    }
                                  }}
                                  placeholder="Masukkan 16 digit NIK"
                                  className={`min-w-0 flex-1 rounded-xl border bg-white px-3.5 py-2.5 font-mono text-[#1B2421] focus:outline-none ${
                                    duplicateWarnings.dupNik
                                      ? 'border-red-500 focus:border-red-600'
                                      : 'border-[#DED7C8] focus:border-[#0A5C43]'
                                  }`}
                                />
                                <button
                                  type="button"
                                  disabled={nikLoading || form.NIK.replace(/\D/g, '').length !== 16}
                                  onClick={() => void lookupNikInfo(form.NIK, true)}
                                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-sm font-semibold text-[#0A5C43] hover:bg-[#E8F3EE] disabled:opacity-50"
                                >
                                  {nikLoading ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                  ) : (
                                    <Sparkles className="h-4 w-4" />
                                  )}
                                  <span>Deteksi NIK</span>
                                </button>
                              </div>
                              {matchedStudentInfo && (
                                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#0A5C43]/25 bg-[#E8F3EE] px-3 py-2 text-xs text-[#0A5C43]">
                                  <span>
                                    NIK terdeteksi pada <strong>{matchedStudentInfo.sourceLabel}</strong>.
                                    Nama guru, No. KK
                                    {matchedStudentInfo.studentNames
                                      ? `, dan siswa satu KK (${matchedStudentInfo.studentNames})`
                                      : ''}{' '}
                                    tersedia otomatis.
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      applyStudentMatchToForm(matchedStudentInfo, true);
                                      onToast(
                                        'success',
                                        'Nama guru, No. KK, alamat, dan nama siswa satu KK ditarik ulang.'
                                      );
                                    }}
                                    className="cursor-pointer font-semibold text-[#0A5C43] underline hover:text-[#074532]"
                                  >
                                    Tarik Ulang Semua Data
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Nama & Gelar */}
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                          <div className="sm:col-span-3">
                            <label className="mb-1.5 block font-semibold text-[#1B2421]">
                              Gelar Depan
                            </label>
                            <input
                              value={form.FRONT_TITLE}
                              onChange={(e) => setForm({ ...form, FRONT_TITLE: e.target.value })}
                              placeholder="Ust. / H. / Dr."
                              className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </div>
                          <div className="sm:col-span-6">
                            <label className="mb-1.5 block font-semibold text-[#1B2421]">
                              Nama Lengkap <span className="text-[#C53030]">*</span>
                            </label>
                            <input
                              required
                              value={form.NAME}
                              onChange={(e) => setForm({ ...form, NAME: e.target.value })}
                              placeholder="Nama lengkap tanpa gelar"
                              className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <label className="mb-1.5 block font-semibold text-[#1B2421]">
                              Gelar Belakang
                            </label>
                            <input
                              value={form.BACK_TITLE}
                              onChange={(e) => setForm({ ...form, BACK_TITLE: e.target.value })}
                              placeholder="S.Pd.I / M.Ag."
                              className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </div>
                        </div>

                        {/* JK, Tempat Lahir, Tanggal Lahir */}
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                          <div>
                            <label className="mb-1.5 block font-semibold text-[#1B2421]">
                              Jenis Kelamin (otomatis NIK)
                            </label>
                            <select
                              value={form.GENDER}
                              onChange={(e) =>
                                setForm({ ...form, GENDER: e.target.value as Gender })
                              }
                              className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            >
                              <option value="L">Laki-laki (L)</option>
                              <option value="P">Perempuan (P)</option>
                            </select>
                          </div>
                          <div>
                            <label className="mb-1.5 block font-semibold text-[#1B2421]">
                              Tempat Lahir
                            </label>
                            <input
                              value={form.BIRTH_PLACE}
                              onChange={(e) => setForm({ ...form, BIRTH_PLACE: e.target.value })}
                              placeholder="Kota / Kabupaten"
                              className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="mb-1.5 block font-semibold text-[#1B2421]">
                              Tanggal Lahir (otomatis NIK)
                            </label>
                            <DateInputDDMMYYYY
                              value={form.BIRTH_DATE}
                              onChange={(val) => setForm({ ...form, BIRTH_DATE: val })}
                              className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </div>
                        </div>

                        {/* Alamat Lengkap + Kecamatan/Kabupaten + Desa helper dari NIK */}
                        <div className="space-y-3">
                          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <div>
                              <label className="mb-1.5 block font-semibold text-[#1B2421]">
                                Kecamatan
                              </label>
                              <input
                                value={form.DISTRICT || ''}
                                onChange={(e) => setForm({ ...form, DISTRICT: e.target.value })}
                                placeholder="Contoh: Sumberbaru"
                                className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                              />
                            </div>
                            <div>
                              <label className="mb-1.5 block font-semibold text-[#1B2421]">
                                Kabupaten / Kota
                              </label>
                              <input
                                value={form.REGENCY || ''}
                                onChange={(e) => setForm({ ...form, REGENCY: e.target.value })}
                                placeholder="Contoh: Kab. Jember"
                                className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                              />
                            </div>
                          </div>

                          <div>
                            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                              <label className="font-semibold text-[#1B2421]">
                                Alamat Lengkap (NIK,edit)
                              </label>
                              {nikRegionText && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setForm((prev) => ({
                                      ...prev,
                                      ADDRESS: selectedVillage
                                        ? `${selectedVillage}, ${nikRegionText}`
                                        : nikRegionText,
                                      DISTRICT: nikParsedRegion.district || prev.DISTRICT,
                                      REGENCY: nikParsedRegion.regency || prev.REGENCY,
                                    }))
                                  }
                                  className="text-sm font-semibold text-[#0A5C43] hover:underline"
                                >
                                  Gunakan wilayah NIK
                                </button>
                              )}
                            </div>
                            {nikVillages.length > 0 && (
                              <div className="mb-2 flex flex-wrap items-center gap-2">
                                <select
                                  value={selectedVillage}
                                  onChange={(e) => {
                                    const vName = e.target.value;
                                    setSelectedVillage(vName);
                                    if (vName && nikRegionText) {
                                      setForm((prev) => ({
                                        ...prev,
                                        ADDRESS: `Desa/Kel. ${vName}, ${nikRegionText}`,
                                        DISTRICT: nikParsedRegion.district || prev.DISTRICT,
                                        REGENCY: nikParsedRegion.regency || prev.REGENCY,
                                      }));
                                    }
                                  }}
                                  className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2 text-sm text-[#1B2421] sm:w-80"
                                >
                                  <option value="">-- Pilih Desa/Kelurahan dari NIK (Opsional) --</option>
                                  {nikVillages.map((v) => (
                                    <option key={v.code} value={v.name}>
                                      {v.name}
                                    </option>
                                  ))}
                                </select>
                                <span className="text-sm text-[#53625C]">{nikRegionText}</span>
                              </div>
                            )}
                            <textarea
                              rows={2}
                              value={form.ADDRESS}
                              onChange={(e) => setForm({ ...form, ADDRESS: e.target.value })}
                              placeholder="Jalan, RT/RW, Desa/Kelurahan, Kecamatan, Kabupaten/Kota, Provinsi"
                              className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </div>
                        </div>

                        {/* Data Keluarga */}
                        <div className="rounded-xl border border-[#DED7C8] bg-[#FCFAF6] p-4">
                          <h4 className="mb-3 text-sm font-bold uppercase tracking-wide text-[#0A5C43]">
                            Data Keluarga (Kartu Keluarga)
                          </h4>
                          <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                            <div className="sm:col-span-5">
                              <label className="mb-1.5 block font-semibold text-[#1B2421]">
                                No. KK
                              </label>
                              <input
                                maxLength={40}
                                value={form.KK_NUMBER || ''}
                                onChange={(e) => {
                                  const nextKk = e.target.value;
                                  const kkKey = normalizeValidKkNumber(nextKk);
                                  const sameKkStudents = kkKey ? studentsByKk.get(kkKey) || [] : [];
                                  const studentNames = sameKkStudents
                                    .map((s) => cleanHumanTextValue(s.NAME))
                                    .filter(Boolean)
                                    .join(', ');
                                  setForm((prev) => ({
                                    ...prev,
                                    KK_NUMBER: nextKk,
                                    CHILDREN_NAMES:
                                      studentNames && !(prev.CHILDREN_NAMES || '').trim()
                                        ? studentNames
                                        : prev.CHILDREN_NAMES,
                                    CHILDREN_COUNT:
                                      sameKkStudents.length > 0 && !(prev.CHILDREN_COUNT || '').trim()
                                        ? String(sameKkStudents.length)
                                        : prev.CHILDREN_COUNT,
                                  }));
                                }}
                                placeholder="16 digit No. Kartu Keluarga"
                                className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 font-mono text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                              />
                              {(() => {
                                const sameKk = getSameKkOtherTeachers(
                                  form.KK_NUMBER,
                                  form.TEACHER_ID
                                );
                                if (sameKk.length === 0) return null;
                                return (
                                  <div className="mt-1.5 rounded-lg border border-[#EEDBB3] bg-[#FDF7E7] px-2.5 py-1.5 text-xs font-medium text-[#8A6112]">
                                    Keterangan: No. KK ini sama dengan data guru{' '}
                                    <strong>
                                      {sameKk.map((o) => formatTeacherDisplayName(o)).join(', ')}
                                    </strong>
                                    .
                                  </div>
                                );
                              })()}
                            </div>
                            <div className="sm:col-span-5">
                              <label className="mb-1.5 block font-semibold text-[#1B2421]">
                                Nama Istri
                              </label>
                              <input
                                value={form.SPOUSE_NAME || ''}
                                onChange={(e) =>
                                  setForm({ ...form, SPOUSE_NAME: e.target.value })
                                }
                                placeholder="Nama lengkap istri"
                                className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="mb-1.5 block font-semibold text-[#1B2421]">
                                Jumlah Anak
                              </label>
                              <input
                                maxLength={10}
                                value={form.CHILDREN_COUNT || ''}
                                onChange={(e) =>
                                  setForm({ ...form, CHILDREN_COUNT: e.target.value })
                                }
                                placeholder="0"
                                className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 font-mono text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                              />
                            </div>
                            <div className="sm:col-span-12">
                              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                                <label className="block font-semibold text-[#1B2421]">
                                  Nama Anak
                                </label>
                                {(() => {
                                  const linked = getLinkedStudentsForTeacher(
                                    form.KK_NUMBER,
                                    form.NIK
                                  );
                                  if (linked.length === 0) return null;
                                  const joined = linked
                                    .map((s) => cleanHumanTextValue(s.NAME))
                                    .filter(Boolean)
                                    .join(', ');
                                  if (!joined || joined === (form.CHILDREN_NAMES || '').trim()) {
                                    return null;
                                  }
                                  return (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setForm((prev) => ({
                                          ...prev,
                                          CHILDREN_NAMES: joined,
                                          CHILDREN_COUNT: String(linked.length),
                                        }))
                                      }
                                      className="cursor-pointer text-xs font-semibold text-[#0A5C43] underline hover:text-[#074532]"
                                    >
                                      Tarik Nama Siswa Satu KK ({linked.length})
                                    </button>
                                  );
                                })()}
                              </div>
                              <textarea
                                rows={2}
                                value={form.CHILDREN_NAMES || ''}
                                onChange={(e) =>
                                  setForm({ ...form, CHILDREN_NAMES: e.target.value })
                                }
                                placeholder="Tuliskan nama anak (pisahkan dengan koma atau baris baru)"
                                className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                              />
                              {(() => {
                                const linked = getLinkedStudentsForTeacher(
                                  form.KK_NUMBER,
                                  form.NIK
                                );
                                if (linked.length === 0) return null;
                                return (
                                  <div className="mt-1.5 text-xs text-[#0A5C43]">
                                    Siswa terdaftar satu No. KK:{' '}
                                    <strong>{linked.map((s) => s.NAME).join(', ')}</strong>
                                  </div>
                                );
                              })()}
                            </div>
                          </div>
                        </div>

                        {/* Kontak */}
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                          <div>
                            <label className="mb-1.5 block font-semibold text-[#1B2421]">
                              Nomor HP / WhatsApp
                            </label>
                            <input
                              value={form.PHONE}
                              onChange={(e) => setForm({ ...form, PHONE: e.target.value })}
                              placeholder="0812xxxxxxxx"
                              className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 font-mono text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="mb-1.5 block font-semibold text-[#1B2421]">
                              Email
                            </label>
                            <input
                              type="email"
                              value={form.EMAIL}
                              onChange={(e) => setForm({ ...form, EMAIL: e.target.value })}
                              placeholder="nama@pesantren.sch.id"
                              className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="mb-1.5 block font-semibold text-[#1B2421]">
                              Medsos
                            </label>
                            <input
                              value={form.SOCIAL_MEDIA}
                              onChange={(e) => setForm({ ...form, SOCIAL_MEDIA: e.target.value })}
                              placeholder="IG / FB / lainnya"
                              className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-5">
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                          <div>
                            <label className="mb-1.5 block font-semibold text-[#1B2421]">
                              Status Kepegawaian
                            </label>
                            <select
                              value={form.EMPLOYMENT_STATUS}
                              onChange={(e) =>
                                setForm({
                                  ...form,
                                  EMPLOYMENT_STATUS: e.target.value as TeacherEmploymentStatus,
                                })
                              }
                              className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            >
                              {EMPLOYMENT_OPTIONS.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="mb-1.5 block font-semibold text-[#1B2421]">
                              Pangkat / Golongan
                            </label>
                            <input
                              value={form.RANK_GRADE}
                              onChange={(e) => setForm({ ...form, RANK_GRADE: e.target.value })}
                              placeholder="Contoh: Penata Muda / IIIa"
                              className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </div>

                          <div>
                            <label className="mb-1.5 block font-semibold text-[#1B2421]">
                              Jabatan Struktural
                            </label>
                            <input
                              list="teacher-position-suggestions"
                              value={form.STRUCTURAL_POSITION}
                              onChange={(e) =>
                                setForm({ ...form, STRUCTURAL_POSITION: e.target.value })
                              }
                              placeholder="Wali Kelas / Guru Mapel / dll."
                              className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                            <datalist id="teacher-position-suggestions">
                              {POSITION_SUGGESTIONS.map((s) => (
                                <option key={s} value={s} />
                              ))}
                            </datalist>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                          <div>
                            <label className="mb-1.5 block font-semibold text-[#1B2421]">
                              Status (M = Muadalah, T = Tahfidz)
                            </label>
                            <select
                              value={form.PROGRAM_STATUS}
                              onChange={(e) =>
                                setForm({
                                  ...form,
                                  PROGRAM_STATUS: e.target.value as TeacherProgramStatus,
                                })
                              }
                              className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            >
                              <option value="M">M (Muadalah)</option>
                              <option value="T">T (Tahfidz)</option>
                              <option value="MT">MT (Muadalah &amp; Tahfidz)</option>
                              <option value="">Umum / Lainnya</option>
                            </select>
                          </div>

                          <div>
                            <label className="mb-1.5 block font-semibold text-[#1B2421]">
                              Domisili
                            </label>
                            <select
                              value={form.DOMICILE}
                              onChange={(e) =>
                                setForm({
                                  ...form,
                                  DOMICILE: e.target.value as TeacherDomicile,
                                })
                              }
                              className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            >
                              <option value="MUKIM">Mukim (Dalam Pondok)</option>
                              <option value="NONMUKIM">Nonmukim (Luar Pondok)</option>
                            </select>
                          </div>

                          <div>
                            <label className="mb-1.5 block font-semibold text-[#1B2421]">
                              Status Guru
                            </label>
                            <select
                              value={form.STATUS}
                              onChange={(e) =>
                                setForm({ ...form, STATUS: e.target.value as TeacherStatus })
                              }
                              className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            >
                              <option value="AKTIF">Aktif</option>
                              <option value="NONAKTIF">Nonaktif</option>
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <div>
                            <label className="mb-1.5 block font-semibold text-[#1B2421]">
                              Pendidikan Terakhir
                            </label>
                            <input
                              list="teacher-edu-options"
                              value={form.LAST_EDUCATION}
                              onChange={(e) =>
                                setForm({ ...form, LAST_EDUCATION: e.target.value })
                              }
                              placeholder="Contoh: D4 / S1 atau S2"
                              className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                            <datalist id="teacher-edu-options">
                              {EDUCATION_OPTIONS.map((opt) => (
                                <option key={opt} value={opt} />
                              ))}
                            </datalist>
                          </div>

                          <div>
                            <label className="mb-1.5 block font-semibold text-[#1B2421]">
                              Tahun Mulai Mengajar
                            </label>
                            <input
                              value={form.START_YEAR}
                              onChange={(e) => setForm({ ...form, START_YEAR: e.target.value })}
                              placeholder="Contoh: 2018"
                              className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 font-mono text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <div>
                            <label className="mb-1.5 block font-semibold text-[#1B2421]">
                              PT / Sekolah Asal
                            </label>
                            <input
                              value={form.INSTITUTION}
                              onChange={(e) => setForm({ ...form, INSTITUTION: e.target.value })}
                              placeholder="Nama Perguruan Tinggi / Sekolah"
                              className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </div>

                          <div>
                            <label className="mb-1.5 block font-semibold text-[#1B2421]">
                              Program Studi
                            </label>
                            <input
                              value={form.STUDY_PROGRAM}
                              onChange={(e) => setForm({ ...form, STUDY_PROGRAM: e.target.value })}
                              placeholder="Contoh: Pendidikan Agama Islam"
                              className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="mb-1.5 block font-semibold text-[#1B2421]">
                            Pendidikan Lainnya (Pesantren, Diniyah, Kursus)
                          </label>
                          <textarea
                            rows={2}
                            value={form.OTHER_EDUCATION}
                            onChange={(e) =>
                              setForm({ ...form, OTHER_EDUCATION: e.target.value })
                            }
                            placeholder="Contoh: Pondok Pesantren Al-Hidayah (2005–2011), Ma'had Aly"
                            className="w-full rounded-xl border border-[#DED7C8] bg-white px-3.5 py-2.5 text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                          />
                        </div>
                      </div>
                    )}
                  </TabContentReveal>
                </div>

                {/* Modal Footer */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#DED7C8] bg-[#FCFAF6] px-6 py-4">
                  <div className="text-sm text-[#53625C]">
                    {formTab === 'identitas' ? (
                      <button
                        type="button"
                        onClick={() => setFormTab('kepegawaian')}
                        className="font-semibold text-[#0A5C43] hover:underline"
                      >
                        Lanjut ke Data Kepegawaian →
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setFormTab('identitas')}
                        className="font-semibold text-[#0A5C43] hover:underline"
                      >
                        ← Kembali ke Identitas Guru
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setModalOpen(false)}
                      className="rounded-lg border border-[#DED7C8] bg-white px-4 py-2.5 text-base font-medium text-[#1B2421] hover:bg-[#FCFAF6]"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#0A5C43] px-5 py-2.5 text-base font-semibold text-white hover:bg-[#074532] disabled:opacity-60"
                    >
                      {saving ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4" />
                      )}
                      <span>{saving ? 'Menyimpan...' : 'Simpan Data Guru'}</span>
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Detail Profile Modal */}
      {detailTarget &&
        createPortal(
          <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
            <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#DED7C8] bg-[#FCFAF6] shadow-2xl">
              <div className="flex items-center justify-between border-b border-[#042419] bg-[#063828] px-6 py-4 text-white">
                <h3 className="text-xl font-bold">Detail Profil Guru</h3>
                <button
                  type="button"
                  onClick={() => setDetailTarget(null)}
                  className="rounded-lg p-1.5 text-emerald-100 hover:bg-white/15 hover:text-white"
                  aria-label="Tutup detail guru"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="flex-1 space-y-5 overflow-y-auto p-6">
                {/* Summary Banner */}
                <div className="flex flex-col items-start gap-4 rounded-xl border border-[#DED7C8] bg-white p-5 sm:flex-row sm:items-center">
                  <div className="flex h-28 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#DED7C8] bg-[#FCFAF6]">
                    {detailTarget.PHOTO ? (
                      <img
                        src={detailTarget.PHOTO}
                        alt={detailTarget.NAME}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <User className="h-10 w-10 text-[#53625C]" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h4 className="text-xl font-bold text-[#1B2421]">
                      {formatTeacherDisplayName(detailTarget)}
                    </h4>
                    <p className="mt-1 text-base text-[#53625C]">
                      {detailTarget.STRUCTURAL_POSITION || 'Tenaga Pendidik'} ·{' '}
                      {detailTarget.EMPLOYMENT_STATUS}
                      {detailTarget.RANK_GRADE ? ` (${detailTarget.RANK_GRADE})` : ''}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <span
                        className={`rounded-lg px-2.5 py-1 text-sm font-semibold ${
                          detailTarget.STATUS === 'AKTIF'
                            ? 'bg-[#E8F3EE] text-[#0A5C43]'
                            : 'border border-red-200 bg-red-100 text-red-700'
                        }`}
                      >
                        {detailTarget.STATUS === 'AKTIF' ? 'Status: Aktif' : 'Status: Nonaktif'}
                      </span>
                      {detailTarget.PROGRAM_STATUS && (
                        <span className="rounded-lg border border-[#EEDBB3] bg-[#FDF7E7] px-2.5 py-1 text-sm font-semibold text-[#8A6112]">
                          Program: {formatProgramLabel(detailTarget.PROGRAM_STATUS)}
                        </span>
                      )}
                      <span className="rounded-lg bg-[#E8F3EE] px-2.5 py-1 text-sm font-semibold text-[#0A5C43]">
                        Domisili: {formatDomicileLabel(detailTarget.DOMICILE)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Section A: Identitas */}
                <div className="rounded-xl border border-[#DED7C8] bg-white p-5">
                  <h5 className="mb-3 flex items-center gap-2 border-b border-[#ECE6DA] pb-2 text-lg font-bold text-[#0A5C43]">
                    <User className="h-5 w-5" />
                    <span>Identitas Guru, Keluarga &amp; Kontak</span>
                  </h5>
                  <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
                    <div>
                      <dt className="text-sm font-semibold text-[#53625C]">NIP. / NIY</dt>
                      <dd className="font-mono text-base text-[#1B2421]">{detailTarget.NIP || '-'}</dd>
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-[#53625C]">NIK</dt>
                      <dd className="font-mono text-base text-[#1B2421]">{detailTarget.NIK || '-'}</dd>
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-[#53625C]">NUPTK</dt>
                      <dd className="font-mono text-base text-[#1B2421]">
                        {detailTarget.NUPTK || '-'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-[#53625C]">No. KK</dt>
                      <dd className="font-mono text-base text-[#1B2421]">
                        {detailTarget.KK_NUMBER || '-'}
                        {(() => {
                          const sameKk = getSameKkOtherTeachers(
                            detailTarget.KK_NUMBER,
                            detailTarget.TEACHER_ID
                          );
                          if (sameKk.length === 0) return null;
                          return (
                            <div className="mt-1 rounded-lg border border-[#EEDBB3] bg-[#FDF7E7] px-2.5 py-1 font-sans text-xs font-medium text-[#8A6112]">
                              Keterangan: No. KK sama dengan{' '}
                              {sameKk.map((o) => formatTeacherDisplayName(o)).join(', ')}
                            </div>
                          );
                        })()}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-[#53625C]">Jenis Kelamin</dt>
                      <dd className="text-base text-[#1B2421]">
                        {detailTarget.GENDER === 'P' ? 'Perempuan' : 'Laki-laki'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-[#53625C]">Tempat, Tanggal Lahir</dt>
                      <dd className="text-base text-[#1B2421]">
                        {[detailTarget.BIRTH_PLACE, formatDateDDMMYYYY(detailTarget.BIRTH_DATE)]
                          .filter(Boolean)
                          .join(', ') || '-'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-[#53625C]">Nomor HP / WhatsApp</dt>
                      <dd className="font-mono text-base text-[#1B2421]">
                        {detailTarget.PHONE || '-'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-[#53625C]">Email</dt>
                      <dd className="text-base text-[#1B2421]">{detailTarget.EMAIL || '-'}</dd>
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-[#53625C]">Medsos</dt>
                      <dd className="text-base text-[#1B2421]">
                        {detailTarget.SOCIAL_MEDIA || '-'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-[#53625C]">Kecamatan / Kabupaten</dt>
                      <dd className="text-base text-[#1B2421]">
                        {extractTeacherKecKab(detailTarget) || '-'}
                      </dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="text-sm font-semibold text-[#53625C]">Alamat Lengkap</dt>
                      <dd className="text-base text-[#1B2421]">{detailTarget.ADDRESS || '-'}</dd>
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-[#53625C]">Nama Istri</dt>
                      <dd className="text-base text-[#1B2421]">
                        {detailTarget.SPOUSE_NAME || '-'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-[#53625C]">Jumlah Anak</dt>
                      <dd className="font-mono text-base text-[#1B2421]">
                        {detailTarget.CHILDREN_COUNT || '-'}
                      </dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="text-sm font-semibold text-[#53625C]">Nama Anak</dt>
                      <dd className="whitespace-pre-line text-base text-[#1B2421]">
                        {(() => {
                          const linked = getLinkedStudentsForTeacher(
                            detailTarget.KK_NUMBER,
                            detailTarget.NIK
                          );
                          const fallbackLinked = linked.map((s) => s.NAME).join(', ');
                          return (
                            <>
                              <div>{detailTarget.CHILDREN_NAMES || fallbackLinked || '-'}</div>
                              {linked.length > 0 && (
                                <div className="mt-1 rounded-lg border border-[#0A5C43]/25 bg-[#E8F3EE] px-2.5 py-1 text-xs font-medium text-[#0A5C43]">
                                  Siswa satu No. KK: {fallbackLinked}
                                </div>
                              )}
                            </>
                          );
                        })()}
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* Section B: Kepegawaian & Pendidikan */}
                <div className="rounded-xl border border-[#DED7C8] bg-white p-5">
                  <h5 className="mb-3 flex items-center gap-2 border-b border-[#ECE6DA] pb-2 text-lg font-bold text-[#0A5C43]">
                    <GraduationCap className="h-5 w-5" />
                    <span>Data Kepegawaian &amp; Pendidikan</span>
                  </h5>
                  <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
                    <div>
                      <dt className="text-sm font-semibold text-[#53625C]">Status Kepegawaian</dt>
                      <dd className="text-base text-[#1B2421]">
                        {detailTarget.EMPLOYMENT_STATUS || '-'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-[#53625C]">Pangkat / Golongan</dt>
                      <dd className="text-base text-[#1B2421]">{detailTarget.RANK_GRADE || '-'}</dd>
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-[#53625C]">Jabatan Struktural</dt>
                      <dd className="text-base text-[#1B2421]">
                        {detailTarget.STRUCTURAL_POSITION || '-'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-[#53625C]">Tahun Mulai Mengajar</dt>
                      <dd className="font-mono text-base text-[#1B2421]">
                        {detailTarget.START_YEAR || '-'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-[#53625C]">Pendidikan Terakhir</dt>
                      <dd className="text-base text-[#1B2421]">
                        {detailTarget.LAST_EDUCATION || '-'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-sm font-semibold text-[#53625C]">PT / Sekolah Asal</dt>
                      <dd className="text-base text-[#1B2421]">
                        {detailTarget.INSTITUTION || '-'}
                      </dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="text-sm font-semibold text-[#53625C]">Program Studi</dt>
                      <dd className="text-base text-[#1B2421]">
                        {detailTarget.STUDY_PROGRAM || '-'}
                      </dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="text-sm font-semibold text-[#53625C]">
                        Pendidikan Lainnya (Pesantren, dll.)
                      </dt>
                      <dd className="text-base text-[#1B2421]">
                        {detailTarget.OTHER_EDUCATION || '-'}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2.5 border-t border-[#DED7C8] bg-white px-6 py-4">
                <button
                  type="button"
                  onClick={() => setDetailTarget(null)}
                  className="rounded-lg border border-[#DED7C8] bg-white px-4 py-2.5 text-base font-medium text-[#1B2421] hover:bg-[#FCFAF6]"
                >
                  Tutup
                </button>
                {!isPublik && (
                  <button
                    type="button"
                    onClick={() => triggerPrintSingle(detailTarget)}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#DED7C8] bg-white px-4 py-2.5 text-base font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
                  >
                    <Printer className="h-4 w-4 text-[#0A5C43]" />
                    <span>Cetak Profil</span>
                  </button>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = detailTarget;
                      setDetailTarget(null);
                      openEdit(target);
                    }}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0A5C43] px-5 py-2.5 text-base font-semibold text-white hover:bg-[#074532]"
                  >
                    <Pencil className="h-4 w-4" />
                    <span>Edit Guru</span>
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        danger
        title="Hapus Data Guru"
        message={`Apakah Anda yakin ingin menghapus data guru "${deleteTarget ? formatTeacherDisplayName(deleteTarget) : ''}"?`}
        confirmLabel="Hapus Guru"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Print-Only Container */}
      {printMode === 'single' && printTeacher && (
        <div className="print-only hidden">
          <div
            data-paper-sheet="true"
            className="mx-auto flex w-full max-w-[210mm] flex-col justify-between bg-white px-8 py-6 font-sans text-[13px] leading-[1.45] text-black print:min-h-[275mm] print:max-w-none print:px-4 print:py-3"
          >
            <div>
              {/* Letterhead */}
              <div className="mb-5 flex items-center justify-between gap-4 border-b-2 border-black pb-3.5">
                {hasLogo && (
                  <img
                    src={db.SETTINGS.LOGO_FILE_ID}
                    alt="Logo Lembaga"
                    className="h-[20mm] w-[20mm] object-contain"
                  />
                )}
                <div className="flex-1 text-center">
                  <div className="font-arabic text-xl font-bold" dir="rtl">
                    {db.SETTINGS.SCHOOL_NAME}
                  </div>
                  {db.SETTINGS.INSTITUTION_NAME?.trim() && (
                    <div className="whitespace-pre-line text-xs font-bold uppercase leading-snug">
                      {db.SETTINGS.INSTITUTION_NAME.trim()}
                    </div>
                  )}
                  <div className="mt-0.5 text-base font-bold uppercase tracking-wide">
                    BIODATA GURU &amp; TENAGA PENDIDIK
                  </div>
                  <div className="text-xs text-slate-700">
                    {db.SETTINGS.SCHOOL_ADDRESS} · {db.SETTINGS.CITY}
                  </div>
                </div>
                <div className="h-[24mm] w-[20mm] shrink-0 overflow-hidden border border-black bg-slate-50 flex items-center justify-center">
                  {printTeacher.PHOTO ? (
                    <img
                      src={printTeacher.PHOTO}
                      alt={printTeacher.NAME}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="text-[10px] text-slate-500">Foto 3x4</span>
                  )}
                </div>
              </div>

              {/* Section A */}
              <h4 className="mb-2 border-b border-black/40 pb-1 text-xs font-bold uppercase">
                A. Identitas Guru
              </h4>
              <table className="mb-5 w-full border-collapse text-[12.5px]">
                <tbody>
                  {[
                    ['Nama Lengkap', formatTeacherDisplayName(printTeacher)],
                    ['NIP. / NIY', printTeacher.NIP || '-'],
                    ['NIK', printTeacher.NIK || '-'],
                    ['NUPTK', printTeacher.NUPTK || '-'],
                    ['No. KK', printTeacher.KK_NUMBER || '-'],
                    ['Jenis Kelamin', printTeacher.GENDER === 'P' ? 'Perempuan' : 'Laki-laki'],
                    [
                      'Tempat, Tanggal Lahir',
                      [printTeacher.BIRTH_PLACE, formatDateDDMMYYYY(printTeacher.BIRTH_DATE)]
                        .filter(Boolean)
                        .join(', ') || '-',
                    ],
                    ['Kecamatan / Kabupaten', extractTeacherKecKab(printTeacher) || '-'],
                    ['Alamat Lengkap', printTeacher.ADDRESS || '-'],
                    ['Nama Istri', printTeacher.SPOUSE_NAME || '-'],
                    ['Jumlah Anak', printTeacher.CHILDREN_COUNT || '-'],
                    ['Nama Anak', printTeacher.CHILDREN_NAMES || '-'],
                    ['Nomor HP / WhatsApp', printTeacher.PHONE || '-'],
                    ['Email', printTeacher.EMAIL || '-'],
                    ['Medsos', printTeacher.SOCIAL_MEDIA || '-'],
                  ].map(([label, value]) => (
                    <tr key={label} className="border-b border-slate-200">
                      <td className="w-52 py-1.5 font-semibold">{label}</td>
                      <td className="w-4 py-1.5 text-center">:</td>
                      <td className="py-1.5">{value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Section B */}
              <h4 className="mb-2 border-b border-black/40 pb-1 text-xs font-bold uppercase">
                B. Data Kepegawaian &amp; Pendidikan
              </h4>
              <table className="w-full border-collapse text-[12.5px]">
                <tbody>
                  {[
                    ['Status Kepegawaian', printTeacher.EMPLOYMENT_STATUS || '-'],
                    ['Pangkat / Golongan', printTeacher.RANK_GRADE || '-'],
                    ['Jabatan Struktural', printTeacher.STRUCTURAL_POSITION || '-'],
                    ['Status Program', formatProgramLabel(printTeacher.PROGRAM_STATUS)],
                    ['Domisili', formatDomicileLabel(printTeacher.DOMICILE)],
                    ['Pendidikan Terakhir', printTeacher.LAST_EDUCATION || '-'],
                    ['PT / Sekolah Asal', printTeacher.INSTITUTION || '-'],
                    ['Program Studi', printTeacher.STUDY_PROGRAM || '-'],
                    ['Pendidikan Lainnya', printTeacher.OTHER_EDUCATION || '-'],
                    ['Tahun Mulai Mengajar', printTeacher.START_YEAR || '-'],
                    ['Status Guru', printTeacher.STATUS === 'AKTIF' ? 'Aktif' : 'Nonaktif'],
                  ].map(([label, value]) => (
                    <tr key={label} className="border-b border-slate-200">
                      <td className="w-52 py-1.5 font-semibold">{label}</td>
                      <td className="w-4 py-1.5 text-center">:</td>
                      <td className="py-1.5">{value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Signature */}
            <div className="mt-8 flex justify-end text-[12.5px]">
              <div className="w-64 text-center">
                <div>
                  {db.SETTINGS.CITY || 'Pondok Pesantren'}, {formatDateDDMMYYYY(new Date().toISOString().slice(0, 10))}
                </div>
                <div className="font-semibold">Kepala Madrasah / Muadalah</div>
                <div className="h-16" />
                <div className="font-bold underline">{db.SETTINGS.PRINCIPAL_NAME || '....................'}</div>
                {db.SETTINGS.PRINCIPAL_NIP && (
                  <div className="text-xs">NIP/NIY. {db.SETTINGS.PRINCIPAL_NIP}</div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {printMode === 'list' && (
        <div className="print-only hidden">
          <div
            data-paper-sheet="true"
            className="mx-auto w-full bg-white px-4 py-4 font-sans text-[11.5px] leading-snug text-black"
          >
            <div className="mb-4 flex items-center gap-4 border-b-2 border-black pb-3">
              {hasLogo && (
                <img
                  src={db.SETTINGS.LOGO_FILE_ID}
                  alt="Logo"
                  className="h-[16mm] w-[16mm] object-contain"
                />
              )}
              <div className="flex-1 text-center">
                <div className="font-arabic text-lg font-bold" dir="rtl">
                  {db.SETTINGS.SCHOOL_NAME}
                </div>
                {db.SETTINGS.INSTITUTION_NAME?.trim() && (
                  <div className="whitespace-pre-line text-xs font-bold uppercase leading-snug">
                    {db.SETTINGS.INSTITUTION_NAME.trim()}
                  </div>
                )}
                <div className="text-sm font-bold uppercase">
                  DAFTAR DATA GURU &amp; TENAGA PENDIDIK
                </div>
                <div className="text-[11px] text-slate-700">
                  {db.SETTINGS.SCHOOL_ADDRESS} · Total: {sortedTeachers.length} Guru
                </div>
              </div>
            </div>

            <table className="w-full border-collapse border border-black text-[11px]">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-black px-1.5 py-1.5 text-center">No</th>
                  <th className="border border-black px-1.5 py-1.5 text-left">NIP./NIY</th>
                  <th className="border border-black px-1.5 py-1.5 text-left">NIK</th>
                  <th className="border border-black px-1.5 py-1.5 text-left">NUPTK</th>
                  <th className="border border-black px-1.5 py-1.5 text-left">Nama Guru</th>
                  <th className="border border-black px-1.5 py-1.5 text-center">JK</th>
                  <th className="border border-black px-1.5 py-1.5 text-left">Jabatan</th>
                  <th className="border border-black px-1.5 py-1.5 text-left">Alamat (Kec, Kab)</th>
                  <th className="border border-black px-1.5 py-1.5 text-center">M/T</th>
                  <th className="border border-black px-1.5 py-1.5 text-center">Domisili</th>
                  <th className="border border-black px-1.5 py-1.5 text-center">Status</th>
                </tr>
              </thead>
              <tbody>
                {sortedTeachers.map((t, idx) => {
                  const isInactive = t.STATUS !== 'AKTIF';
                  return (
                    <tr
                      key={t.TEACHER_ID}
                      className={isInactive ? 'bg-red-50 text-red-700' : undefined}
                    >
                      <td className="border border-black px-1.5 py-1 text-center">{idx + 1}</td>
                      <td className="border border-black px-1.5 py-1 font-mono">{t.NIP || '-'}</td>
                      <td className="border border-black px-1.5 py-1 font-mono">{t.NIK || '-'}</td>
                      <td className="border border-black px-1.5 py-1 font-mono">{t.NUPTK || '-'}</td>
                      <td className="border border-black px-1.5 py-1 font-semibold">
                        {formatTeacherDisplayName(t)}
                      </td>
                      <td className="border border-black px-1.5 py-1 text-center">{t.GENDER}</td>
                      <td className="border border-black px-1.5 py-1">{t.STRUCTURAL_POSITION || '-'}</td>
                      <td className="border border-black px-1.5 py-1">
                        {extractTeacherKecKab(t) || '-'}
                      </td>
                      <td className="border border-black px-1.5 py-1 text-center">
                        {t.PROGRAM_STATUS || '-'}
                      </td>
                      <td className="border border-black px-1.5 py-1 text-center">
                        {formatDomicileLabel(t.DOMICILE)}
                      </td>
                      <td className="border border-black px-1.5 py-1 text-center font-semibold">
                        {t.STATUS === 'AKTIF' ? 'Aktif' : 'Nonaktif'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
};
