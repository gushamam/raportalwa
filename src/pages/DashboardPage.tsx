import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Briefcase,
  ChevronDown,
  ChevronUp,
  GraduationCap,
  Home,
  MapPin,
  School,
  TrendingUp,
  UserCheck,
  Users,
} from 'lucide-react';
import { DynamicTabs } from '../components/DynamicTabs';
import { IndonesiaProvinceMap } from '../components/IndonesiaProvinceMap';
import { MosqueBackdrop } from '../components/MosqueBackdrop';
import { SortableTh } from '../components/SortableTh';
import { SpotlightCard } from '../components/SpotlightCard';
import { useTheme } from '../context/ThemeContext';
import type {
  AppPage,
  ERaporDatabase,
  PublicUser,
} from '../types';
import {
  IslandGroupKey,
  resolveProvinceGeo,
  resolveRegencyGeo,
} from '../utils/indonesiaGeo';
import { compareAcademicYears } from '../utils/date';
import {
  SortState,
  getClassGradeRank,
  getSchoolLevelRank,
  sortClasses,
  sortRows,
  toggleSort,
} from '../utils/sort';
import {
  getEnrollmentInactiveTransition,
  resolveStudentEntryYear,
  resolveStudentsForYear,
} from '../utils/students';

type GeoSortKey = 'region' | 'male' | 'female' | 'total';

const formatPercent = (count: number, total: number): string => {
  if (total <= 0) return '0,0%';
  return `${((count / total) * 100).toFixed(1).replace('.', ',')}%`;
};

const MaleGenderIcon: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.3"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    <circle cx="9.5" cy="14.5" r="5" />
    <path d="M13.2 10.8 19 5" />
    <path d="M14.5 5H19v4.5" />
  </svg>
);

const FemaleGenderIcon: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.3"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    <circle cx="12" cy="9" r="5" />
    <path d="M12 14v7" />
    <path d="M9 18h6" />
  </svg>
);

const ClassroomMotifSilhouette: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    viewBox="0 0 180 68"
    fill="currentColor"
    aria-hidden="true"
    className={`pointer-events-none select-none ${className}`}
  >
    <rect x="18" y="8" width="94" height="32" rx="4" opacity="0.55" />
    <rect x="24" y="13" width="82" height="22" rx="2" opacity="0.25" />
    <path d="M12 46h42v5H12zm6 5h6v15h-6zm24 0h6v15h-6z" />
    <path d="M64 46h42v5H64zm6 5h6v15h-6zm24 0h6v15h-6z" />
    <path d="M128 38c0-12 10-20 20-26 10 6 20 14 20 26v28h-40V38z" opacity="0.45" />
  </svg>
);

interface DashboardPageProps {
  db: Omit<ERaporDatabase, 'initialized'>;
  user: PublicUser;
  workingYear: string;
  onNavigate?: (page: AppPage) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  db,
  workingYear,
}) => {
  const { theme } = useTheme();
  const [selectedProvince, setSelectedProvince] = useState<string | null>(null);
  const [selectedRegency, setSelectedRegency] = useState<string | null>(null);
  const [selectedIslandGroup, setSelectedIslandGroup] = useState<IslandGroupKey>('ALL');
  const [geoSort, setGeoSort] = useState<SortState<GeoSortKey>>({
    key: 'total',
    direction: 'desc',
  });
  const [showProvinceStats, setShowProvinceStats] = useState(false);

  const yearClasses = useMemo(
    () => sortClasses(db.CLASSES.filter((c) => c.ACADEMIC_YEAR === workingYear && c.ACTIVE)),
    [db.CLASSES, workingYear]
  );

  const workingSemester = workingYear === db.SETTINGS.ACTIVE_YEAR ? db.SETTINGS.ACTIVE_SEMESTER : 2;

  const activeStudents = useMemo(
    () =>
      resolveStudentsForYear(
        db.STUDENTS,
        db.ENROLLMENTS,
        workingYear,
        db.SETTINGS.ACTIVE_YEAR,
        workingSemester,
        db.CLASSES
      ).filter((s) => s.inWorkingYear && s.STATUS === 'AKTIF'),
    [db.STUDENTS, db.ENROLLMENTS, db.CLASSES, workingYear, db.SETTINGS.ACTIVE_YEAR, workingSemester]
  );

  const teacherSummary = useMemo(() => {
    const all = db.TEACHERS || [];
    const active = all.filter((t) => t.STATUS === 'AKTIF');
    const male = active.filter((t) => t.GENDER === 'L').length;
    const female = active.filter((t) => t.GENDER === 'P').length;
    const progM = active.filter((t) => t.PROGRAM_STATUS === 'M').length;
    const progT = active.filter((t) => t.PROGRAM_STATUS === 'T').length;
    const progMT = active.filter((t) => t.PROGRAM_STATUS === 'MT').length;
    const progOther = Math.max(0, active.length - progM - progT - progMT);
    const mukim = active.filter((t) => t.DOMICILE === 'MUKIM').length;
    const nonmukim = active.filter((t) => t.DOMICILE === 'NONMUKIM').length;

    let eduS3 = 0;
    let eduS2 = 0;
    let eduS1 = 0;
    let eduDiploma = 0;
    let eduSmaPesantren = 0;
    let eduUnfilled = 0;

    active.forEach((t) => {
      const raw = String(t.LAST_EDUCATION || '').trim();
      if (!raw) {
        eduUnfilled++;
        return;
      }
      if (/s3|doktor|ph\.?d/i.test(raw)) {
        eduS3++;
      } else if (/s2|magister|master/i.test(raw)) {
        eduS2++;
      } else if (/s1|d4|sarjana|ma'?had\s*aly|marhalah/i.test(raw)) {
        eduS1++;
      } else if (/d1|d2|d3|diploma/i.test(raw)) {
        eduDiploma++;
      } else {
        eduSmaPesantren++;
      }
    });

    const educationBuckets = [
      { label: 'S3', count: eduS3 },
      { label: 'S2', count: eduS2 },
      { label: 'D4/S1', count: eduS1 },
      { label: 'D1-D3', count: eduDiploma },
      { label: 'SMA/Pes', count: eduSmaPesantren },
      { label: 'Lain', count: eduUnfilled },
    ].filter((item) => item.count > 0);

    return {
      totalAll: all.length,
      activeCount: active.length,
      male,
      female,
      progM,
      progT,
      progMT,
      progOther,
      mukim,
      nonmukim,
      educationBuckets,
    };
  }, [db.TEACHERS]);

  const selectedProvinceGeo = useMemo(
    () => resolveProvinceGeo(selectedProvince),
    [selectedProvince]
  );

  const provinceStats = useMemo(() => {
    const map = new Map<
      string,
      { province: string; male: number; female: number; total: number }
    >();
    activeStudents.forEach((s) => {
      const prov = (s.PROVINCE || 'Belum Diisi').trim();
      const cur = map.get(prov) || {
        province: prov,
        male: 0,
        female: 0,
        total: 0,
      };
      if (s.GENDER === 'P') cur.female++;
      else cur.male++;
      cur.total++;
      map.set(prov, cur);
    });
    return sortRows(Array.from(map.values()), geoSort, {
      region: (r) => r.province,
      male: (r) => r.male,
      female: (r) => r.female,
      total: (r) => r.total,
    });
  }, [activeStudents, geoSort]);

  const filteredTableProvinceStats = useMemo(() => {
    if (selectedIslandGroup === 'ALL') return provinceStats;
    return provinceStats.filter((row) => {
      const geo = resolveProvinceGeo(row.province);
      return geo ? geo.islandGroup === selectedIslandGroup : false;
    });
  }, [provinceStats, selectedIslandGroup]);

  const regencyStats = useMemo(() => {
    if (!selectedProvince) return [];
    const targetProvCode = selectedProvinceGeo?.code || null;
    const map = new Map<
      string,
      { regency: string; male: number; female: number; total: number }
    >();
    activeStudents
      .filter((s) => {
        const stuProv = (s.PROVINCE || 'Belum Diisi').trim();
        if (targetProvCode) {
          return resolveProvinceGeo(stuProv)?.code === targetProvCode;
        }
        return stuProv === selectedProvince;
      })
      .forEach((s) => {
        const reg = (s.REGENCY || 'Belum Diisi').trim();
        const cur = map.get(reg) || {
          regency: reg,
          male: 0,
          female: 0,
          total: 0,
        };
        if (s.GENDER === 'P') cur.female++;
        else cur.male++;
        cur.total++;
        map.set(reg, cur);
      });
    return sortRows(Array.from(map.values()), geoSort, {
      region: (r) => r.regency,
      male: (r) => r.male,
      female: (r) => r.female,
      total: (r) => r.total,
    });
  }, [activeStudents, selectedProvince, selectedProvinceGeo, geoSort]);

  const maleCount = useMemo(
    () => activeStudents.filter((s) => s.GENDER === 'L').length,
    [activeStudents]
  );
  const femaleCount = useMemo(
    () => activeStudents.filter((s) => s.GENDER === 'P').length,
    [activeStudents]
  );

  const gradeDistribution = useMemo(() => {
    const classLookup = new Map(yearClasses.map((c) => [c.CLASS_ID, c]));
    const classStatsLookup = new Map<
      string,
      { classId: string; name: string; male: number; female: number; total: number }
    >();
    const buckets = new Map<
      string,
      {
        key: string;
        grade: string;
        label: string;
        level: string;
        classCount: number;
        male: number;
        female: number;
        total: number;
        classes: Array<{
          classId: string;
          name: string;
          male: number;
          female: number;
          total: number;
        }>;
      }
    >();

    yearClasses.forEach((c) => {
      const gradeRaw = String(c.GRADE || '').trim() || '-';
      const levelRaw = String(c.LEVEL || '').trim() || '-';
      const key = `${levelRaw.toUpperCase()}||${gradeRaw.toUpperCase()}`;
      const classEntry = {
        classId: c.CLASS_ID,
        name: String(c.CLASS_NAME || '').trim() || '-',
        male: 0,
        female: 0,
        total: 0,
      };
      classStatsLookup.set(c.CLASS_ID, classEntry);

      const existing = buckets.get(key);
      if (existing) {
        existing.classCount += 1;
        existing.classes.push(classEntry);
      } else {
        const label = /^tingkat\s+/i.test(gradeRaw) ? gradeRaw : `Tingkat ${gradeRaw}`;
        buckets.set(key, {
          key,
          grade: gradeRaw,
          label,
          level: levelRaw,
          classCount: 1,
          male: 0,
          female: 0,
          total: 0,
          classes: [classEntry],
        });
      }
    });

    activeStudents.forEach((s) => {
      const cls = classLookup.get(s.CLASS_ID);
      if (!cls) return;
      const gradeRaw = String(cls.GRADE || '').trim() || '-';
      const levelRaw = String(cls.LEVEL || '').trim() || '-';
      const key = `${levelRaw.toUpperCase()}||${gradeRaw.toUpperCase()}`;
      const entry = buckets.get(key);
      const classEntry = classStatsLookup.get(s.CLASS_ID);
      if (entry) {
        if (s.GENDER === 'P') entry.female++;
        else entry.male++;
        entry.total++;
      }
      if (classEntry) {
        if (s.GENDER === 'P') classEntry.female++;
        else classEntry.male++;
        classEntry.total++;
      }
    });

    const list = Array.from(buckets.values()).sort((a, b) => {
      const levelDiff = getSchoolLevelRank(a.level) - getSchoolLevelRank(b.level);
      if (levelDiff !== 0) return levelDiff;
      const gradeDiff = getClassGradeRank(a.grade) - getClassGradeRank(b.grade);
      if (gradeDiff !== 0) return gradeDiff;
      return a.grade.localeCompare(b.grade, 'id', { numeric: true, sensitivity: 'base' });
    });

    const maxTotal = Math.max(1, ...list.map((g) => g.total));
    const maxClassTotal = Math.max(
      1,
      ...list.flatMap((g) => g.classes.map((c) => c.total))
    );
    const rawStep = Math.max(1, Math.ceil(maxClassTotal / 4));
    const yStep = rawStep <= 5 ? 5 : Math.ceil(rawStep / 5) * 5;
    const axisMax = yStep * 4;
    return { list, maxTotal, maxClassTotal, yStep, axisMax };
  }, [yearClasses, activeStudents]);

  const [hoveredGradeKey, setHoveredGradeKey] = useState<string | null>(null);
  const [hoveredClassId, setHoveredClassId] = useState<string | null>(null);
  const [studentAnalyticsTab, setStudentAnalyticsTab] = useState<'total' | 'masuk'>('total');
  const [hoveredYearBar, setHoveredYearBar] = useState<string | null>(null);
  const [hoveredIntakeYear, setHoveredIntakeYear] = useState<string | null>(null);

  const allAcademicYears = useMemo(() => {
    const yearSet = new Set<string>();
    db.ACADEMIC_YEARS.forEach((y) => {
      if (y.YEAR_NAME) yearSet.add(y.YEAR_NAME.trim());
    });
    if (db.SETTINGS.ACTIVE_YEAR) yearSet.add(db.SETTINGS.ACTIVE_YEAR.trim());
    db.CLASSES.forEach((c) => {
      if (c.ACADEMIC_YEAR) yearSet.add(c.ACADEMIC_YEAR.trim());
    });
    db.ENROLLMENTS.forEach((e) => {
      if (e.ACADEMIC_YEAR) yearSet.add(e.ACADEMIC_YEAR.trim());
    });
    db.STUDENTS.forEach((s) => {
      if (s.ENTRY_YEAR) yearSet.add(s.ENTRY_YEAR.trim());
    });
    return Array.from(yearSet)
      .filter(Boolean)
      .sort((a, b) => compareAcademicYears(a, b));
  }, [db.ACADEMIC_YEARS, db.SETTINGS.ACTIVE_YEAR, db.CLASSES, db.ENROLLMENTS, db.STUDENTS]);

  const firstInactiveYearByStudent = useMemo(() => {
    const byStudent = new Map<string, typeof db.ENROLLMENTS>();
    db.ENROLLMENTS.forEach((e) => {
      const list = byStudent.get(e.STUDENT_ID) || [];
      list.push(e);
      byStudent.set(e.STUDENT_ID, list);
    });
    const firstYearMap = new Map<string, string>();
    byStudent.forEach((list, studentId) => {
      const sorted = [...list].sort((a, b) =>
        compareAcademicYears(a.ACADEMIC_YEAR, b.ACADEMIC_YEAR)
      );
      for (const e of sorted) {
        if (getEnrollmentInactiveTransition(e)) {
          firstYearMap.set(studentId, e.ACADEMIC_YEAR);
          break;
        }
      }
    });
    return firstYearMap;
  }, [db.ENROLLMENTS]);

  const yearlyTotalStats = useMemo(() => {
    const rows = allAcademicYears.map((yearName) => {
      const sem: 1 | 2 =
        yearName === db.SETTINGS.ACTIVE_YEAR ? db.SETTINGS.ACTIVE_SEMESTER : 2;
      const resolved = resolveStudentsForYear(
        db.STUDENTS,
        db.ENROLLMENTS,
        yearName,
        db.SETTINGS.ACTIVE_YEAR,
        sem,
        db.CLASSES
      );
      let total = 0;
      let male = 0;
      let female = 0;
      let active = 0;

      resolved.forEach((s) => {
        if (!s.inWorkingYear) return;
        const leftYear = firstInactiveYearByStudent.get(s.STUDENT_ID);
        if (leftYear && compareAcademicYears(yearName, leftYear) > 0) {
          return;
        }
        total++;
        if (s.GENDER === 'P') female++;
        else male++;
        if (s.STATUS === 'AKTIF') active++;
      });

      return { year: yearName, total, male, female, active };
    });
    const rawMax = Math.max(0, ...rows.map((r) => r.total));
    const axisMax = rawMax === 0 ? 4 : rawMax % 2 === 0 ? rawMax : rawMax + 1;
    return { rows, maxTotal: Math.max(1, rawMax), axisMax };
  }, [
    allAcademicYears,
    db.STUDENTS,
    db.ENROLLMENTS,
    db.SETTINGS.ACTIVE_YEAR,
    db.SETTINGS.ACTIVE_SEMESTER,
    db.CLASSES,
    firstInactiveYearByStudent,
  ]);

  const incomingPerYearStats = useMemo(() => {
    const counts = new Map<string, { total: number; male: number; female: number }>();
    allAcademicYears.forEach((y) => counts.set(y, { total: 0, male: 0, female: 0 }));

    db.STUDENTS.forEach((s) => {
      const entryYear = resolveStudentEntryYear(
        s,
        db.ENROLLMENTS,
        db.SETTINGS.ACTIVE_YEAR
      );
      if (!entryYear) return;
      const bucket = counts.get(entryYear) || { total: 0, male: 0, female: 0 };
      bucket.total++;
      if (s.GENDER === 'P') bucket.female++;
      else bucket.male++;
      counts.set(entryYear, bucket);
    });

    const rows = allAcademicYears.map((y) => {
      const bucket = counts.get(y) || { total: 0, male: 0, female: 0 };
      return { year: y, ...bucket };
    });

    const rawMax = Math.max(0, ...rows.map((r) => r.total));
    const axisMax = rawMax === 0 ? 4 : rawMax % 2 === 0 ? rawMax : rawMax + 1;
    const totalIntakeAllYears = rows.reduce((acc, r) => acc + r.total, 0);
    return { rows, axisMax, rawMax, totalIntakeAllYears };
  }, [allAcademicYears, db.STUDENTS, db.ENROLLMENTS, db.SETTINGS.ACTIVE_YEAR]);

  const isLumina = theme === 'emerald-lumina';
  const isAstral = theme === 'midnight-astral';
  const isDark = theme === 'emerald-cyber' || isAstral;

  const headerStripClass = isAstral
    ? 'bg-gradient-to-r from-[#2e1a05] via-[#452709] to-[#63380d] border-b border-amber-400/25'
    : theme === 'emerald-cyber'
    ? 'bg-gradient-to-r from-[#042c22] via-[#064e3b] to-[#0a5a44] border-b border-emerald-400/25'
    : isLumina
    ? 'bg-gradient-to-r from-[#064e3b] via-[#0b644e] to-[#0f766e]'
    : 'bg-gradient-to-r from-[#064e3b] via-[#065f46] to-[#0f766e]';

  const groupedBarColors = useMemo(
    () => [
      { fill: '#e15f5c', darkFill: '#f87171', labelLight: '#b91c1c', labelDark: '#fca5a5' },
      { fill: '#dfb06d', darkFill: '#fbbf24', labelLight: '#b45309', labelDark: '#fde68a' },
      { fill: '#8eb678', darkFill: '#4ade80', labelLight: '#15803d', labelDark: '#86efac' },
      { fill: '#5b9bd5', darkFill: '#60a5fa', labelLight: '#1d4ed8', labelDark: '#93c5fd' },
      { fill: '#9b7ede', darkFill: '#a78bfa', labelLight: '#6d28d9', labelDark: '#c4b5fd' },
      { fill: '#38b2ac', darkFill: '#2dd4bf', labelLight: '#0f766e', labelDark: '#5eead4' },
    ],
    []
  );

  const arrowPalette = isAstral
    ? {
        baseTop: '#fbbf24',
        baseBottom: '#92400e',
        activeTop: '#fde047',
        activeBottom: '#d97706',
        stroke: '#fef3c7',
      }
    : theme === 'emerald-cyber'
    ? {
        baseTop: '#34d399',
        baseBottom: '#064e3b',
        activeTop: '#6ee7b7',
        activeBottom: '#059669',
        stroke: '#a7f3d0',
      }
    : isLumina
    ? {
        baseTop: '#14b8a6',
        baseBottom: '#064e3b',
        activeTop: '#2dd4bf',
        activeBottom: '#0F766E',
        stroke: '#0F766E',
      }
    : {
        baseTop: '#c89b2b',
        baseBottom: '#064e3b',
        activeTop: '#eab308',
        activeBottom: '#047857',
        stroke: '#064e3b',
      };

  const intakeSpineColor = isAstral
    ? '#fde68a'
    : theme === 'emerald-cyber'
    ? '#cbd5e1'
    : '#334155';

  const avgStudentsPerClass =
    yearClasses.length > 0 ? Math.round(activeStudents.length / yearClasses.length) : 0;

  return (
    <div className="relative min-h-[calc(100vh-5rem)]">
      <MosqueBackdrop />

      <div className="relative z-10 space-y-3">
        {/* Row 1: Compact Proportional Full-Width KPI Cards */}
        <div className="grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-[1fr_1.15fr_1.15fr_0.78fr]">
          {/* Card 1: Total Siswa Aktif (Emerald) */}
          <SpotlightCard className="relative border-emerald-300/80 bg-gradient-to-br from-emerald-50/95 via-white/90 to-emerald-100/75 p-0 dark:border-emerald-400/35 dark:from-emerald-500/20 dark:via-transparent dark:to-emerald-500/10">
            <div className="relative flex h-full flex-col justify-between px-3.5 py-2">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-emerald-600 via-teal-500 to-emerald-400"
              />
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-600 to-emerald-900 text-white shadow-sm shadow-emerald-900/20 transition-transform duration-300 group-hover:scale-105">
                    <Users className="h-3.5 w-3.5" />
                  </span>
                  <span className="truncate text-xs font-semibold text-emerald-900/85 dark:text-emerald-200/85">
                    Total Siswa Aktif
                  </span>
                </div>
                <p className="shrink-0 font-mono text-3xl font-extrabold leading-none text-slate-900 tabular-nums">
                  {activeStudents.length}
                </p>
              </div>

              <div className="mt-1.5 border-t border-emerald-200/80 pt-1.5 dark:border-emerald-400/20">
                <div className="grid grid-cols-2 divide-x divide-emerald-200/80 dark:divide-emerald-400/20">
                  <div className="flex items-center gap-1.5 pr-1.5" title="Laki-laki">
                    <span
                      aria-label="Laki-laki"
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-sky-500/15 text-sky-600 dark:bg-sky-400/20 dark:text-sky-300"
                    >
                      <MaleGenderIcon className="h-3 w-3" />
                    </span>
                    <div className="min-w-0 font-mono text-[11px] tabular-nums">
                      <span className="font-bold text-slate-900">{maleCount}</span>{' '}
                      <span className="text-[10px] font-normal text-slate-500">
                        ({formatPercent(maleCount, activeStudents.length)})
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 pl-2" title="Perempuan">
                    <span
                      aria-label="Perempuan"
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-rose-500/15 text-rose-600 dark:bg-rose-400/20 dark:text-rose-300"
                    >
                      <FemaleGenderIcon className="h-3 w-3" />
                    </span>
                    <div className="min-w-0 font-mono text-[11px] tabular-nums">
                      <span className="font-bold text-slate-900">{femaleCount}</span>{' '}
                      <span className="text-[10px] font-normal text-slate-500">
                        ({formatPercent(femaleCount, activeStudents.length)})
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-emerald-200/60 dark:bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-teal-400 transition-all duration-500"
                    style={{
                      width: `${activeStudents.length > 0 ? Math.round((maleCount / activeStudents.length) * 100) : 0}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          </SpotlightCard>

          {/* Card 2: Total Guru Aktif (Sky Blue) */}
          <SpotlightCard className="relative border-sky-300/80 bg-gradient-to-br from-sky-50/95 via-white/90 to-cyan-100/75 p-0 dark:border-sky-400/35 dark:from-sky-500/20 dark:via-transparent dark:to-cyan-500/10">
            <div className="relative flex h-full flex-col justify-between px-3.5 py-2">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-sky-600 via-cyan-500 to-sky-400"
              />
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-600 to-blue-800 text-white shadow-sm shadow-sky-900/20 transition-transform duration-300 group-hover:scale-105">
                    <UserCheck className="h-3.5 w-3.5" />
                  </span>
                  <span className="truncate text-xs font-semibold text-sky-900/85 dark:text-sky-200/85">
                    Total Guru Aktif
                  </span>
                </div>
                <p className="shrink-0 font-mono text-3xl font-extrabold leading-none text-slate-900 tabular-nums">
                  {teacherSummary.activeCount}
                </p>
              </div>

              <div className="mt-1.5 border-t border-sky-200/80 pt-1.5 dark:border-sky-400/20">
                <div className="grid grid-cols-2 divide-x divide-sky-200/80 dark:divide-sky-400/20">
                  <div className="flex items-center gap-1.5 pr-1.5" title="Laki-laki">
                    <span
                      aria-label="Laki-laki"
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-sky-500/15 text-sky-600 dark:bg-sky-400/20 dark:text-sky-300"
                    >
                      <MaleGenderIcon className="h-3 w-3" />
                    </span>
                    <div className="min-w-0 font-mono text-[11px] tabular-nums">
                      <span className="font-bold text-slate-900">{teacherSummary.male}</span>{' '}
                      <span className="text-[10px] font-normal text-slate-500">
                        ({formatPercent(teacherSummary.male, teacherSummary.activeCount)})
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 pl-2" title="Perempuan">
                    <span
                      aria-label="Perempuan"
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-rose-500/15 text-rose-600 dark:bg-rose-400/20 dark:text-rose-300"
                    >
                      <FemaleGenderIcon className="h-3 w-3" />
                    </span>
                    <div className="min-w-0 font-mono text-[11px] tabular-nums">
                      <span className="font-bold text-slate-900">{teacherSummary.female}</span>{' '}
                      <span className="text-[10px] font-normal text-slate-500">
                        ({formatPercent(teacherSummary.female, teacherSummary.activeCount)})
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-sky-200/60 dark:bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-600 to-cyan-400 transition-all duration-500"
                    style={{
                      width: `${teacherSummary.activeCount > 0 ? Math.round((teacherSummary.male / teacherSummary.activeCount) * 100) : 0}%`,
                    }}
                  />
                </div>

                <div className="mt-1 grid grid-cols-2 divide-x divide-sky-200/80 border-t border-sky-200/70 pt-1 text-[11px] dark:divide-sky-400/20 dark:border-sky-400/20">
                  <div className="flex items-center gap-1 pr-2">
                    <Home className="h-3 w-3 shrink-0 text-sky-600 dark:text-sky-300" />
                    <span className="text-slate-500">Mukim</span>
                    <strong className="ml-auto font-mono text-slate-900 tabular-nums">
                      {teacherSummary.mukim}
                    </strong>
                  </div>
                  <div className="flex items-center gap-1 pl-2">
                    <span className="text-slate-500">Nonmukim</span>
                    <strong className="ml-auto font-mono text-slate-900 tabular-nums">
                      {teacherSummary.nonmukim}
                    </strong>
                  </div>
                </div>
              </div>
            </div>
          </SpotlightCard>

          {/* Card 3: Rincian Guru (Amber / Gold) */}
          <SpotlightCard className="relative border-amber-300/80 bg-gradient-to-br from-amber-50/95 via-white/90 to-yellow-100/75 p-0 dark:border-amber-400/35 dark:from-amber-500/20 dark:via-transparent dark:to-yellow-500/10">
            <div className="relative flex h-full flex-col justify-between px-3.5 py-2">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-amber-500 via-yellow-500 to-amber-400"
              />
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-amber-600 to-amber-800 text-white shadow-sm shadow-amber-900/20 transition-transform duration-300 group-hover:scale-105">
                  <Briefcase className="h-3.5 w-3.5" />
                </span>
                <span className="truncate text-xs font-bold text-slate-900">
                  Rincian Guru
                </span>
              </div>

              <div className="mt-1.5 divide-y divide-amber-200/70 border-t border-amber-200/80 pt-0.5 text-[11px] dark:divide-amber-400/15 dark:border-amber-400/20">
                <div className="grid grid-cols-[92px_minmax(0,1fr)] items-baseline gap-2 py-1">
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-semibold text-slate-600">
                    <Briefcase className="h-3 w-3 shrink-0 text-amber-700 dark:text-amber-300" />
                    <span>Status</span>
                  </span>
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono tabular-nums">
                    <span>
                      <span className="text-slate-500">M</span>{' '}
                      <strong className="text-slate-900">{teacherSummary.progM}</strong>
                    </span>
                    <span>
                      <span className="text-slate-500">T</span>{' '}
                      <strong className="text-slate-900">{teacherSummary.progT}</strong>
                    </span>
                    <span>
                      <span className="text-slate-500">MT</span>{' '}
                      <strong className="text-slate-900">{teacherSummary.progMT}</strong>
                    </span>
                    {teacherSummary.progOther > 0 && (
                      <span>
                        <span className="text-slate-500">Lain</span>{' '}
                        <strong className="text-slate-900">{teacherSummary.progOther}</strong>
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-[92px_minmax(0,1fr)] items-baseline gap-2 pt-1">
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-semibold text-slate-600">
                    <GraduationCap className="h-3 w-3 shrink-0 text-amber-700 dark:text-amber-300" />
                    <span>Pendidikan</span>
                  </span>
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono tabular-nums">
                    {teacherSummary.educationBuckets.length > 0 ? (
                      teacherSummary.educationBuckets.map((b) => (
                        <span key={b.label} className="whitespace-nowrap">
                          <span className="text-slate-500">{b.label}</span>{' '}
                          <strong className="text-slate-900">{b.count}</strong>
                        </span>
                      ))
                    ) : (
                      <span className="text-slate-500">-</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </SpotlightCard>

          {/* Card 4: Jumlah Kelas (Violet / Indigo) */}
          <SpotlightCard className="relative border-violet-300/80 bg-gradient-to-br from-violet-50/95 via-white/90 to-indigo-100/75 p-0 dark:border-violet-400/35 dark:from-violet-500/20 dark:via-transparent dark:to-indigo-500/10">
            <ClassroomMotifSilhouette className="absolute right-2 bottom-1 h-8 w-20 text-indigo-700 opacity-[0.08] dark:text-indigo-300 dark:opacity-[0.12]" />
            <div className="relative z-10 flex h-full flex-col justify-between px-3.5 py-2">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-violet-600 via-indigo-500 to-purple-500"
              />
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-600 to-indigo-800 text-white shadow-sm shadow-indigo-900/20 transition-transform duration-300 group-hover:scale-105">
                    <School className="h-3.5 w-3.5" />
                  </span>
                  <span className="truncate text-xs font-semibold text-indigo-900/85 dark:text-indigo-200/85">
                    Jumlah Kelas
                  </span>
                </div>
                <p className="shrink-0 font-mono text-3xl font-extrabold leading-none text-slate-900 tabular-nums">
                  {yearClasses.length}
                </p>
              </div>

              <div className="mt-1.5 border-t border-violet-200/80 pt-1.5 dark:border-violet-400/20">
                <p className="text-[11px] leading-tight text-slate-600">TA {workingYear}</p>
                <p className="mt-0.5 font-mono text-[11px] font-semibold leading-tight text-indigo-700 tabular-nums dark:text-indigo-300">
                  Rata-rata {avgStudentsPerClass} siswa/kelas
                </p>
              </div>
            </div>
          </SpotlightCard>
        </div>

        {/* Row 2: Indonesia Province Map + Collapsible Province Table (Left) & Total Siswa Analytics (Right) */}
        <div className="grid grid-cols-1 items-stretch gap-3.5 lg:grid-cols-12">
          {/* Peta Sebaran + Statistik Siswa per Provinsi terintegrasi (Kiri) */}
          <SpotlightCard spotlightSize={480} className="flex flex-col p-0 lg:col-span-7">
            <div
              aria-hidden="true"
              className="h-1.5 w-full bg-gradient-to-r from-[#064e3b] via-[#0f766e] to-[#d4af37]"
            />
            <div className="flex flex-1 flex-col p-4">
              <IndonesiaProvinceMap
                provinceStats={provinceStats}
                regencyStats={regencyStats}
                selectedProvince={selectedProvince}
                onSelectProvince={(prov) => {
                  setSelectedProvince(prov);
                  setSelectedRegency(null);
                }}
                selectedRegency={selectedRegency}
                onSelectRegency={setSelectedRegency}
                selectedIslandGroup={selectedIslandGroup}
                onSelectIslandGroup={setSelectedIslandGroup}
              />

              {/* Merged Collapsible Province Statistics Bar & Table */}
              <div className="mt-3 border-t border-[#e6dcc6]/80 pt-3 dark:border-white/10">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowProvinceStats((prev) => !prev)}
                    aria-expanded={showProvinceStats}
                    className="no-hud inline-flex min-w-0 cursor-pointer items-center gap-2 text-left transition-opacity hover:opacity-85"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#064e3b]/10 text-[#064e3b] dark:bg-emerald-400/15 dark:text-emerald-300">
                      <MapPin className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-bold text-slate-900 sm:text-sm">
                        {selectedProvince
                          ? `Statistik Kab/Kota — ${selectedProvince}`
                          : 'Statistik Siswa per Provinsi'}
                      </span>
                      <span className="block font-mono text-[11px] text-slate-500 tabular-nums">
                        {selectedProvince
                          ? `${regencyStats.length} kab/kota`
                          : `${filteredTableProvinceStats.length} provinsi`}
                        {!showProvinceStats && ' · Klik untuk lihat tabel'}
                      </span>
                    </span>
                  </button>

                  <div className="flex shrink-0 items-center gap-2">
                    {selectedProvince && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedProvince(null);
                          setSelectedRegency(null);
                        }}
                        className="no-hud inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#d9ceb4] bg-white/80 px-2.5 py-1.5 text-xs font-semibold text-[#064e3b] transition-colors hover:bg-amber-50 dark:border-white/15 dark:bg-white/10 dark:text-emerald-300 dark:hover:bg-white/15"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        <span className="whitespace-nowrap">Semua Provinsi</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowProvinceStats((prev) => !prev)}
                      aria-expanded={showProvinceStats}
                      className="no-hud inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#d9ceb4] bg-white/90 px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition-colors hover:border-[#064e3b]/40 hover:text-[#064e3b] dark:border-white/15 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15"
                    >
                      <span className="whitespace-nowrap">
                        {showProvinceStats ? 'Sembunyikan Statistik' : 'Lihat Statistik'}
                      </span>
                      {showProvinceStats ? (
                        <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                      )}
                    </button>
                  </div>
                </div>

                {showProvinceStats && (
                  <div className="mt-3 max-h-[340px] overflow-auto rounded-xl border border-[#e6dcc6] bg-white/85 dark:border-white/15 dark:bg-slate-900/60">
                    <table className="w-full text-left text-sm">
                      <thead className="sticky top-0 z-20 bg-[#064e3b] text-white">
                        <tr className="border-b border-[#042f24] bg-[#064e3b] text-xs font-semibold text-white">
                          <SortableTh
                            label={selectedProvince ? 'Kabupaten / Kota' : 'Provinsi'}
                            sortKey="region"
                            sort={geoSort}
                            onSort={(k, d) => setGeoSort((p) => toggleSort(p, k, d))}
                            className="px-3 py-2.5"
                          />
                          <SortableTh
                            label="L"
                            sortKey="male"
                            sort={geoSort}
                            onSort={(k, d) => setGeoSort((p) => toggleSort(p, k, d))}
                            defaultDir="desc"
                            align="right"
                            className="px-2.5 py-2.5 text-right"
                          />
                          <SortableTh
                            label="P"
                            sortKey="female"
                            sort={geoSort}
                            onSort={(k, d) => setGeoSort((p) => toggleSort(p, k, d))}
                            defaultDir="desc"
                            align="right"
                            className="px-2.5 py-2.5 text-right"
                          />
                          <SortableTh
                            label="Total"
                            sortKey="total"
                            sort={geoSort}
                            onSort={(k, d) => setGeoSort((p) => toggleSort(p, k, d))}
                            defaultDir="desc"
                            align="right"
                            className="px-3 py-2.5 text-right"
                          />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#e6dcc6]/70 dark:divide-white/10">
                        {!selectedProvince ? (
                          filteredTableProvinceStats.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="py-8 text-center text-xs text-slate-500">
                                {selectedIslandGroup === 'ALL'
                                  ? 'Belum ada data siswa aktif pada tahun ajaran ini.'
                                  : 'Tidak ada siswa aktif di gugus pulau yang dipilih.'}
                              </td>
                            </tr>
                          ) : (
                            filteredTableProvinceStats.map((row) => (
                              <tr
                                key={row.province}
                                onClick={() => {
                                  setSelectedProvince(row.province);
                                  setSelectedRegency(null);
                                }}
                                className="cursor-pointer transition-colors hover:bg-[#064e3b]/5 dark:hover:bg-white/5"
                              >
                                <td className="px-3 py-2.5 font-semibold text-[#064e3b] underline-offset-2 hover:underline dark:text-emerald-300">
                                  {row.province}
                                </td>
                                <td className="px-2.5 py-2.5 text-right font-mono text-slate-900 tabular-nums">
                                  {row.male}
                                </td>
                                <td className="px-2.5 py-2.5 text-right font-mono text-slate-900 tabular-nums">
                                  {row.female}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                                  {row.total}
                                </td>
                              </tr>
                            ))
                          )
                        ) : regencyStats.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="py-8 text-center text-xs text-slate-500">
                              Belum ada siswa aktif terdata di {selectedProvince}.
                            </td>
                          </tr>
                        ) : (
                          regencyStats.map((row) => {
                            const isRegSelected =
                              selectedRegency &&
                              (row.regency === selectedRegency ||
                                resolveRegencyGeo(row.regency, selectedProvinceGeo?.code)?.code ===
                                  resolveRegencyGeo(selectedRegency, selectedProvinceGeo?.code)?.code);
                            return (
                              <tr
                                key={row.regency}
                                onClick={() =>
                                  setSelectedRegency(isRegSelected ? null : row.regency)
                                }
                                className={`cursor-pointer transition-colors ${
                                  isRegSelected
                                    ? 'bg-red-500/10 font-semibold'
                                    : 'hover:bg-[#064e3b]/5 dark:hover:bg-white/5'
                                }`}
                              >
                                <td className="px-3 py-2.5 font-medium text-slate-900">
                                  {row.regency}
                                </td>
                                <td className="px-2.5 py-2.5 text-right font-mono text-slate-900 tabular-nums">
                                  {row.male}
                                </td>
                                <td className="px-2.5 py-2.5 text-right font-mono text-slate-900 tabular-nums">
                                  {row.female}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900 tabular-nums">
                                  {row.total}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </SpotlightCard>

          {/* Tabbed Student Analytics: Total Siswa per Tahun Ajaran, Siswa Masuk per Tahun Ajaran (Kanan, naik ke Row 2) */}
          <SpotlightCard spotlightSize={420} className="flex flex-col justify-between p-0 lg:col-span-5">
            <div className={`flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-white ${headerStripClass}`}>
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white">
                  <TrendingUp className="h-4 w-4" />
                </span>
                <h3 className="truncate text-sm font-bold text-white">
                  {studentAnalyticsTab === 'total'
                    ? 'Total Siswa per Tahun Ajaran'
                    : 'Siswa Masuk per Tahun Ajaran'}
                </h3>
              </div>
              <span className="shrink-0 font-mono text-xs font-semibold text-emerald-100/95 tabular-nums">
                {studentAnalyticsTab === 'total'
                  ? `${yearlyTotalStats.rows.length} tahun ajaran`
                  : `Total ${incomingPerYearStats.totalIntakeAllYears} siswa`}
              </span>
            </div>

            <div className="flex flex-1 flex-col justify-between p-4">
              <div>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <DynamicTabs
                    tabs={[
                      { id: 'total', label: 'Total Siswa' },
                      { id: 'masuk', label: 'Siswa Masuk' },
                    ]}
                    value={studentAnalyticsTab}
                    onChange={setStudentAnalyticsTab}
                    layoutId="dashboard-student-analytics-tabs"
                    size="sm"
                    className="w-full sm:w-auto"
                  />

                  <div className="min-w-0">
                    {studentAnalyticsTab === 'total' ? (
                      hoveredYearBar ? (
                        (() => {
                          const idx = yearlyTotalStats.rows.findIndex((r) => r.year === hoveredYearBar);
                          const info = idx >= 0 ? yearlyTotalStats.rows[idx] : null;
                          if (!info) return null;
                          const prev = idx > 0 ? yearlyTotalStats.rows[idx - 1] : null;
                          const delta = prev ? info.total - prev.total : null;
                          return (
                            <div className="font-mono text-[11px] font-semibold text-slate-800 tabular-nums">
                              {info.year}: {info.total} siswa (L: {info.male}, P: {info.female})
                              {delta !== null && (
                                <span className="ml-1.5 text-[#064e3b]">
                                  {delta >= 0 ? `↗ +${delta}` : `↘ ${delta}`}
                                </span>
                              )}
                            </div>
                          );
                        })()
                      ) : (
                        <p className="text-xs text-slate-600">
                          Jumlah seluruh siswa terdaftar di tiap tahun ajaran
                        </p>
                      )
                    ) : hoveredIntakeYear ? (
                      (() => {
                        const info = incomingPerYearStats.rows.find((r) => r.year === hoveredIntakeYear);
                        if (!info) return null;
                        return (
                          <div className="font-mono text-[11px] font-semibold text-slate-800 tabular-nums">
                            {info.year}: +{info.total} masuk (L: {info.male}, P: {info.female})
                          </div>
                        );
                      })()
                    ) : (
                      <p className="text-xs text-slate-600">
                        Siswa baru · Total{' '}
                        <span className="font-mono font-semibold tabular-nums">
                          {incomingPerYearStats.totalIntakeAllYears}
                        </span>{' '}
                        siswa tercatat
                      </p>
                    )}
                  </div>
                </div>

                {studentAnalyticsTab === 'total' && (
                  <div role="tabpanel" aria-label="Total Siswa per Tahun Ajaran">
                    {yearlyTotalStats.rows.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-[#d9ceb4] p-6 text-center text-xs text-slate-600">
                        Belum ada data tahun ajaran terdaftar.
                      </div>
                    ) : (
                      (() => {
                        const rows = yearlyTotalStats.rows;
                        const padL = 52;
                        const padR = 32;
                        const padT = 34;
                        const padB = 52;
                        const svgW = Math.max(580, padL + padR + rows.length * 108);
                        const svgH = 256;
                        const plotW = svgW - padL - padR;
                        const plotH = svgH - padT - padB;
                        const baseY = padT + plotH;
                        const axisMax = yearlyTotalStats.axisMax;
                        const midTick = Math.round(axisMax / 2);

                        const slotW = plotW / Math.max(1, rows.length);
                        const arrowBarW = Math.min(44, Math.max(24, slotW * 0.46));

                        return (
                          <div className="w-full overflow-x-auto">
                            <svg
                              viewBox={`0 0 ${svgW} ${svgH}`}
                              className="h-auto w-full min-w-[320px] select-none"
                              role="img"
                              aria-label="Grafik batang vertikal dengan anak panah total siswa per tahun ajaran"
                            >
                              <defs>
                                <linearGradient id="yearlyArrowGrad" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="0%" stopColor={arrowPalette.baseTop} />
                                  <stop offset="100%" stopColor={arrowPalette.baseBottom} />
                                </linearGradient>
                                <linearGradient id="yearlyArrowActiveGrad" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="0%" stopColor={arrowPalette.activeTop} />
                                  <stop offset="100%" stopColor={arrowPalette.activeBottom} />
                                </linearGradient>
                                <marker
                                  id="axisArrowUp"
                                  viewBox="0 0 10 10"
                                  refX="5"
                                  refY="3"
                                  markerWidth="6"
                                  markerHeight="6"
                                  orient="0"
                                >
                                  <path d="M 1 9 L 5 1 L 9 9 z" fill={arrowPalette.stroke} />
                                </marker>
                                <marker
                                  id="axisArrowRight"
                                  viewBox="0 0 10 10"
                                  refX="7"
                                  refY="5"
                                  markerWidth="6"
                                  markerHeight="6"
                                  orient="0"
                                >
                                  <path d="M 1 1 L 9 5 L 1 9 z" fill={arrowPalette.stroke} />
                                </marker>
                              </defs>

                              {[
                                { val: axisMax, y: padT, dashed: true },
                                { val: midTick, y: padT + plotH / 2, dashed: true },
                                { val: 0, y: baseY, dashed: false },
                              ].map((tick) => (
                                <g key={tick.val}>
                                  {tick.dashed && (
                                    <line
                                      x1={padL}
                                      y1={tick.y}
                                      x2={svgW - padR}
                                      y2={tick.y}
                                      stroke="currentColor"
                                      strokeWidth="1"
                                      strokeDasharray="4 4"
                                      className="text-slate-300/75 dark:text-white/15"
                                    />
                                  )}
                                  <text
                                    x={padL - 10}
                                    y={tick.y + 4.5}
                                    textAnchor="end"
                                    fill="currentColor"
                                    fontSize="13"
                                    className="font-mono font-semibold text-slate-500"
                                  >
                                    {tick.val}
                                  </text>
                                </g>
                              ))}

                              <line
                                x1={padL}
                                y1={baseY}
                                x2={padL}
                                y2={padT - 12}
                                stroke={arrowPalette.stroke}
                                strokeWidth="1.5"
                                markerEnd="url(#axisArrowUp)"
                              />

                              <line
                                x1={padL}
                                y1={baseY}
                                x2={svgW - padR + 10}
                                y2={baseY}
                                stroke={arrowPalette.stroke}
                                strokeWidth="1.5"
                                markerEnd="url(#axisArrowRight)"
                              />

                              {rows.map((row, idx) => {
                                const cx = padL + slotW * (idx + 0.5);
                                const isWorking = row.year === workingYear;
                                const isHovered = hoveredYearBar === row.year;
                                const dimmed = hoveredYearBar !== null && !isHovered;

                                const rawBarH = (row.total / axisMax) * plotH;
                                const barH = row.total > 0 ? Math.max(16, rawBarH) : 0;
                                const tipY = baseY - barH;
                                const headH = Math.min(18, Math.max(9, barH * 0.28));
                                const neckY = tipY + headH;
                                const headHalf = arrowBarW * 0.58;
                                const shaftHalf = arrowBarW * 0.3;

                                const arrowPath =
                                  row.total > 0
                                    ? [
                                        `M ${(cx - shaftHalf).toFixed(1)} ${baseY.toFixed(1)}`,
                                        `L ${(cx - shaftHalf).toFixed(1)} ${neckY.toFixed(1)}`,
                                        `L ${(cx - headHalf).toFixed(1)} ${neckY.toFixed(1)}`,
                                        `L ${cx.toFixed(1)} ${tipY.toFixed(1)}`,
                                        `L ${(cx + headHalf).toFixed(1)} ${neckY.toFixed(1)}`,
                                        `L ${(cx + shaftHalf).toFixed(1)} ${neckY.toFixed(1)}`,
                                        `L ${(cx + shaftHalf).toFixed(1)} ${baseY.toFixed(1)}`,
                                        'Z',
                                      ].join(' ')
                                    : '';

                                return (
                                  <g
                                    key={row.year}
                                    className="cursor-pointer"
                                    onMouseEnter={() => setHoveredYearBar(row.year)}
                                    onMouseLeave={() => setHoveredYearBar(null)}
                                    style={{ opacity: dimmed ? 0.55 : 1, transition: 'opacity 180ms ease' }}
                                  >
                                    <rect
                                      x={padL + slotW * idx}
                                      y={padT - 14}
                                      width={slotW}
                                      height={plotH + 46}
                                      fill="transparent"
                                    />

                                    {row.total > 0 ? (
                                      <path
                                        d={arrowPath}
                                        fill={
                                          isHovered || isWorking
                                            ? 'url(#yearlyArrowActiveGrad)'
                                            : 'url(#yearlyArrowGrad)'
                                        }
                                        stroke={isHovered ? arrowPalette.stroke : 'none'}
                                        strokeWidth={isHovered ? '1.2' : '0'}
                                      />
                                    ) : (
                                      <rect
                                        x={cx - shaftHalf}
                                        y={baseY - 3}
                                        width={shaftHalf * 2}
                                        height={3}
                                        rx="1.5"
                                        fill="currentColor"
                                        className="text-slate-400"
                                      />
                                    )}

                                    <text
                                      x={cx}
                                      y={Math.max(16, tipY - 8)}
                                      textAnchor="middle"
                                      fill="currentColor"
                                      fontSize="14"
                                      className={`font-mono font-bold ${
                                        isHovered || isWorking ? 'text-[#064e3b]' : 'text-slate-800'
                                      }`}
                                    >
                                      {row.total}
                                    </text>

                                    <text
                                      x={cx}
                                      y={baseY + 20}
                                      textAnchor="middle"
                                      fill="currentColor"
                                      fontSize="13"
                                      className={`font-mono ${
                                        isWorking
                                          ? 'font-bold text-[#064e3b]'
                                          : 'font-medium text-slate-600'
                                      }`}
                                    >
                                      {row.year}
                                    </text>

                                    {isWorking && (
                                      <text
                                        x={cx}
                                        y={baseY + 38}
                                        textAnchor="middle"
                                        fill="currentColor"
                                        fontSize="12.5"
                                        className="font-semibold text-slate-500"
                                      >
                                        Dipilih
                                      </text>
                                    )}
                                  </g>
                                );
                              })}
                            </svg>
                          </div>
                        );
                      })()
                    )}
                  </div>
                )}

                {studentAnalyticsTab === 'masuk' && (
                  <div role="tabpanel" aria-label="Siswa Masuk per Tahun Ajaran">
                    {incomingPerYearStats.rows.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-[#d9ceb4] p-6 text-center text-xs text-slate-600">
                        Belum ada data siswa masuk per tahun ajaran.
                      </div>
                    ) : (
                      (() => {
                        const rows = incomingPerYearStats.rows;
                        const padL = 52;
                        const padR = 40;
                        const padT = 46;
                        const padB = 42;
                        const svgW = Math.max(540, padL + padR + rows.length * 96);
                        const svgH = 264;
                        const plotW = svgW - padL - padR;
                        const plotH = svgH - padT - padB;
                        const baseY = padT + plotH;
                        const axisMax = incomingPerYearStats.axisMax;
                        const midTick = Math.round(axisMax / 2);

                        const slotW = plotW / Math.max(1, rows.length);
                        const barW = Math.min(48, Math.max(26, slotW * 0.62));
                        const halfW = barW / 2;
                        const lineGap = 11;
                        const usableH = plotH - 22;

                        const intakeColors = isDark
                          ? ['#f87171', '#facc15', '#38bdf8', '#fb7185', '#94a3b8', '#4ade80', '#a78bfa', '#fb923c']
                          : ['#ef4444', '#facc15', '#0ea5e9', '#e11d48', '#334155', '#22c55e', '#8b5cf6', '#f97316'];
                        const trackFill = isDark ? 'rgba(148, 163, 184, 0.14)' : '#dce3f8';

                        const points = rows.map((r, i) => {
                          const cx = padL + slotW * (i + 0.5);
                          const xL = cx - halfW;
                          const xR = cx + halfW;
                          const valY =
                            r.total > 0
                              ? Math.min(baseY - 8, baseY - (r.total / axisMax) * usableH)
                              : baseY;
                          const lineY = Math.max(padT + 8, valY - lineGap);
                          return {
                            ...r,
                            cx,
                            xL,
                            xR,
                            valY,
                            lineY,
                            color: intakeColors[i % intakeColors.length],
                          };
                        });

                        const trendYAt = (x: number): number => {
                          if (points.length === 1) {
                            return points[0].lineY - (x - points[0].cx) * 0.18;
                          }
                          if (x <= points[0].cx) {
                            const p0 = points[0];
                            const p1 = points[1];
                            const slope = (p1.lineY - p0.lineY) / Math.max(1, p1.cx - p0.cx);
                            return p0.lineY + slope * (x - p0.cx);
                          }
                          const last = points.length - 1;
                          if (x >= points[last].cx) {
                            const p0 = points[last - 1];
                            const p1 = points[last];
                            const slope = (p1.lineY - p0.lineY) / Math.max(1, p1.cx - p0.cx);
                            return p1.lineY + slope * (x - p1.cx);
                          }
                          for (let k = 0; k < last; k++) {
                            if (x >= points[k].cx && x <= points[k + 1].cx) {
                              const t =
                                (x - points[k].cx) /
                                Math.max(1, points[k + 1].cx - points[k].cx);
                              return points[k].lineY + t * (points[k + 1].lineY - points[k].lineY);
                            }
                          }
                          return points[last].lineY;
                        };

                        const startX = Math.max(padL + 6, points[0].xL - 10);
                        const startY = Math.min(baseY - 4, Math.max(padT + 4, trendYAt(startX)));
                        const endX = Math.min(svgW - 14, points[points.length - 1].xR + 14);
                        const endY = Math.min(
                          baseY - 4,
                          Math.max(padT + 4, trendYAt(endX))
                        );

                        const trendLinePath = [
                          `M ${startX.toFixed(1)} ${startY.toFixed(1)}`,
                          ...points.map((p) => `L ${p.cx.toFixed(1)} ${p.lineY.toFixed(1)}`),
                          `L ${endX.toFixed(1)} ${endY.toFixed(1)}`,
                        ].join(' ');

                        const prevPt = points[points.length - 1];
                        const adx = endX - prevPt.cx;
                        const ady = endY - prevPt.lineY;
                        const alen = Math.hypot(adx, ady) || 1;
                        const ux = adx / alen;
                        const uy = ady / alen;
                        const px = -uy;
                        const py = ux;
                        const wing1X = endX - 13 * ux + 9 * px;
                        const wing1Y = endY - 13 * uy + 9 * py;
                        const wing2X = endX - 13 * ux - 9 * px;
                        const wing2Y = endY - 13 * uy - 9 * py;
                        const arrowHeadPath = `M ${wing1X.toFixed(1)} ${wing1Y.toFixed(1)} L ${endX.toFixed(1)} ${endY.toFixed(1)} L ${wing2X.toFixed(1)} ${wing2Y.toFixed(1)}`;

                        const spineTicks = Array.from({ length: 9 }, (_, tIdx) => padT + (tIdx / 8) * plotH);

                        return (
                          <div className="w-full overflow-x-auto">
                            <svg
                              viewBox={`0 0 ${svgW} ${svgH}`}
                              className="h-auto w-full min-w-[320px] select-none"
                              role="img"
                              aria-label="Grafik kolom berwarna dengan panah tren jumlah siswa masuk tiap tahun ajaran"
                            >
                              <line
                                x1={padL}
                                y1={padT}
                                x2={padL}
                                y2={baseY}
                                stroke={intakeSpineColor}
                                strokeWidth="2.5"
                                strokeLinecap="square"
                              />
                              {spineTicks.map((ty, tIdx) => (
                                <line
                                  key={tIdx}
                                  x1={padL - 5}
                                  y1={ty}
                                  x2={padL + 6}
                                  y2={ty}
                                  stroke={intakeSpineColor}
                                  strokeWidth="2"
                                />
                              ))}

                              {[
                                { val: axisMax, y: padT + 14 },
                                { val: midTick, y: padT + plotH / 2 },
                                { val: 0, y: baseY },
                              ].map((tick) => (
                                <text
                                  key={tick.val}
                                  x={padL - 11}
                                  y={tick.y + 4.5}
                                  textAnchor="end"
                                  fill="currentColor"
                                  fontSize="13"
                                  className="font-mono font-semibold text-slate-500"
                                >
                                  {tick.val}
                                </text>
                              ))}

                              <line
                                x1={padL}
                                y1={baseY}
                                x2={svgW - padR + 8}
                                y2={baseY}
                                stroke={intakeSpineColor}
                                strokeWidth="1.5"
                                opacity="0.3"
                              />

                              {points.map((pt) => {
                                const isHovered = hoveredIntakeYear === pt.year;
                                const isWorking = pt.year === workingYear;
                                const dimmed = hoveredIntakeYear !== null && !isHovered;

                                const yL = Math.min(baseY - 2, Math.max(padT + 14, trendYAt(pt.xL) + lineGap));
                                const yC = Math.min(baseY - 2, Math.max(padT + 14, pt.valY));
                                const yR = Math.min(baseY - 2, Math.max(padT + 14, trendYAt(pt.xR) + lineGap));

                                const barPolygon = `${pt.xL.toFixed(1)},${baseY.toFixed(1)} ${pt.xL.toFixed(1)},${yL.toFixed(1)} ${pt.cx.toFixed(1)},${yC.toFixed(1)} ${pt.xR.toFixed(1)},${yR.toFixed(1)} ${pt.xR.toFixed(1)},${baseY.toFixed(1)}`;

                                return (
                                  <g
                                    key={pt.year}
                                    className="cursor-pointer"
                                    onMouseEnter={() => setHoveredIntakeYear(pt.year)}
                                    onMouseLeave={() => setHoveredIntakeYear(null)}
                                    style={{ opacity: dimmed ? 0.52 : 1, transition: 'opacity 180ms ease' }}
                                  >
                                    <rect
                                      x={pt.xL}
                                      y={padT}
                                      width={barW}
                                      height={plotH}
                                      fill={trackFill}
                                    />

                                    {pt.total > 0 ? (
                                      <polygon points={barPolygon} fill={pt.color} />
                                    ) : (
                                      <rect
                                        x={pt.xL}
                                        y={baseY - 3}
                                        width={barW}
                                        height={3}
                                        fill={pt.color}
                                        opacity="0.45"
                                      />
                                    )}

                                    <text
                                      x={pt.cx}
                                      y={Math.max(16, pt.lineY - 10)}
                                      textAnchor="middle"
                                      fill="currentColor"
                                      fontSize="14"
                                      className={`font-mono font-bold ${
                                        isHovered ? 'text-[#064e3b]' : 'text-slate-800'
                                      }`}
                                    >
                                      {pt.total}
                                    </text>

                                    <text
                                      x={pt.cx}
                                      y={baseY + 21}
                                      textAnchor="middle"
                                      fill="currentColor"
                                      fontSize="13"
                                      className={`font-mono ${
                                        isWorking
                                          ? 'font-bold text-[#064e3b]'
                                          : 'font-medium text-slate-600'
                                      }`}
                                    >
                                      {pt.year}
                                    </text>
                                  </g>
                                );
                              })}

                              <path
                                d={trendLinePath}
                                fill="none"
                                stroke={intakeSpineColor}
                                strokeWidth="4.5"
                                strokeLinecap="butt"
                                strokeLinejoin="miter"
                                className="pointer-events-none"
                              />
                              <path
                                d={arrowHeadPath}
                                fill="none"
                                stroke={intakeSpineColor}
                                strokeWidth="4.5"
                                strokeLinecap="square"
                                strokeLinejoin="miter"
                                className="pointer-events-none"
                              />
                            </svg>
                          </div>
                        );
                      })()
                    )}
                  </div>
                )}
              </div>

              {studentAnalyticsTab === 'total' && yearlyTotalStats.rows.length > 0 && (
                <p className="mt-4 border-t border-[#e6dcc6]/70 pt-3 font-mono text-[11px] text-slate-600 tabular-nums">
                  Puncak populasi:{' '}
                  {(() => {
                    const peak = [...yearlyTotalStats.rows].sort((a, b) => b.total - a.total)[0];
                    return peak ? `${peak.year} (${peak.total} siswa)` : '-';
                  })()}
                </p>
              )}

              {studentAnalyticsTab === 'masuk' && incomingPerYearStats.rows.length > 0 && (
                <p className="mt-4 border-t border-[#e6dcc6]/70 pt-3 font-mono text-[11px] text-slate-600 tabular-nums">
                  Masuk tahun {workingYear}:{' '}
                  {incomingPerYearStats.rows.find((r) => r.year === workingYear)?.total ?? 0}{' '}
                  siswa baru
                </p>
              )}
            </div>
          </SpotlightCard>
        </div>

        {/* Row 3: Distribusi Siswa Aktif per Tingkat (Full Width) */}
        <SpotlightCard spotlightSize={560} className="flex w-full flex-col justify-between p-0">
            <div className={`flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-white ${headerStripClass}`}>
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white">
                  <BarChart3 className="h-4 w-4" />
                </span>
                <h3 className="truncate text-sm font-bold text-white">
                  Distribusi Siswa Aktif per Tingkat
                </h3>
              </div>
              <span className="shrink-0 font-mono text-xs font-semibold text-emerald-100/95 tabular-nums">
                {activeStudents.length} siswa aktif
              </span>
            </div>

            <div className="flex flex-1 flex-col justify-between p-4">
              <div>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-slate-600">
                    Tahun Ajaran <span className="font-mono font-semibold">{workingYear}</span> ·{' '}
                    <span className="font-mono tabular-nums">{gradeDistribution.list.length}</span> tingkat ·{' '}
                    <span className="font-mono tabular-nums">{yearClasses.length}</span> kelas
                    {hoveredGradeKey && (() => {
                      const info = gradeDistribution.list.find((g) => g.key === hoveredGradeKey);
                      const clsInfo =
                        hoveredClassId && info
                          ? info.classes.find((c) => c.classId === hoveredClassId)
                          : null;
                      if (!info) return null;
                      return (
                        <span
                          className="ml-2 font-mono font-semibold"
                          style={{
                            color: isAstral
                              ? '#fbbf24'
                              : isDark
                              ? '#6ee7b7'
                              : '#064e3b',
                          }}
                        >
                          {clsInfo
                            ? `· ${info.label} · ${clsInfo.name}: ${clsInfo.total} siswa (L: ${clsInfo.male}, P: ${clsInfo.female})`
                            : `· ${info.label} (${info.level}): ${info.total} siswa (L: ${info.male}, P: ${info.female})`}
                        </span>
                      );
                    })()}
                  </p>
                </div>

                {gradeDistribution.list.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#d9ceb4] p-6 text-center text-xs text-slate-600">
                    Belum ada tingkat atau kelas aktif pada tahun ajaran {workingYear}.
                  </div>
                ) : (
                  <div className="relative pt-2">
                    <div className="flex gap-2">
                      <div className="mt-[13px] flex h-[178px] shrink-0 flex-col justify-between text-right font-mono text-xs font-medium text-slate-500 tabular-nums">
                        <span>{gradeDistribution.axisMax}</span>
                        <span>{gradeDistribution.yStep * 3}</span>
                        <span>{gradeDistribution.yStep * 2}</span>
                        <span>{gradeDistribution.yStep}</span>
                        <span>0</span>
                      </div>

                      <div className="relative min-w-0 flex-1 pb-1">
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-0 top-[22px] flex h-[160px] flex-col justify-between"
                        >
                          <div className="w-full border-t border-slate-300/70 dark:border-white/15" />
                          <div className="w-full border-t border-slate-300/70 dark:border-white/15" />
                          <div className="w-full border-t border-slate-300/70 dark:border-white/15" />
                          <div className="w-full border-t border-slate-300/70 dark:border-white/15" />
                          <div className="w-full border-t border-slate-400/80 dark:border-white/25" />
                        </div>

                        <div className="relative z-10 flex w-full items-start justify-between gap-2 px-1 sm:gap-3">
                          {gradeDistribution.list.map((item) => {
                            const isGroupHovered = hoveredGradeKey === item.key;

                            return (
                              <div
                                key={item.key}
                                onMouseEnter={() => setHoveredGradeKey(item.key)}
                                onMouseLeave={() => {
                                  setHoveredGradeKey(null);
                                  setHoveredClassId(null);
                                }}
                                className="flex min-w-0 flex-1 flex-col items-center"
                              >
                                <div className="flex h-[182px] w-full items-end justify-center gap-[1.5px] pt-[22px]">
                                  {item.classes.map((cls, cIdx) => {
                                    const color = groupedBarColors[cIdx % groupedBarColors.length];
                                    const barFill = isDark ? color.darkFill : color.fill;
                                    const barHeightPx =
                                      cls.total > 0
                                        ? Math.max(8, Math.round((cls.total / gradeDistribution.axisMax) * 160))
                                        : 2;
                                    const isBarHovered = hoveredClassId === cls.classId;
                                    const dimmed =
                                      hoveredClassId !== null && hoveredClassId !== cls.classId;

                                    return (
                                      <div
                                        key={cls.classId}
                                        onMouseEnter={() => {
                                          setHoveredGradeKey(item.key);
                                          setHoveredClassId(cls.classId);
                                        }}
                                        onMouseLeave={() => setHoveredClassId(null)}
                                        title={`${item.label} (${item.level}) · ${cls.name}: ${cls.total} siswa (L: ${cls.male}, P: ${cls.female})`}
                                        className="relative flex min-w-[7px] max-w-[22px] flex-1 cursor-pointer flex-col items-center justify-end"
                                        style={{ opacity: dimmed ? 0.45 : 1, transition: 'opacity 150ms ease' }}
                                      >
                                        {isBarHovered && (
                                          <span
                                            className="pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 whitespace-nowrap font-mono text-xs font-bold tabular-nums leading-none"
                                            style={{
                                              color: isDark ? color.labelDark : color.labelLight,
                                            }}
                                          >
                                            {cls.total}
                                          </span>
                                        )}
                                        <div
                                          className="w-full rounded-t-[2px] transition-all duration-300"
                                          style={{
                                            height: `${barHeightPx}px`,
                                            backgroundColor:
                                              cls.total > 0
                                                ? barFill
                                                : 'rgba(148, 163, 184, 0.35)',
                                            filter: isBarHovered ? 'brightness(1.1)' : undefined,
                                          }}
                                        />
                                      </div>
                                    );
                                  })}
                                </div>

                                <div className="mt-2 flex w-full flex-col items-center text-center">
                                  <p
                                    className={`text-xs font-bold leading-tight transition-colors ${
                                      isGroupHovered ? 'text-[#064e3b] dark:text-white' : 'text-slate-800'
                                    }`}
                                  >
                                    {item.label}
                                  </p>
                                  <p className="font-mono text-xs text-slate-500">
                                    {item.level} · {item.total}
                                  </p>
                                  <div className="mt-1.5 w-full space-y-0.5 border-t border-[#e6dcc6]/60 pt-1 dark:border-white/10">
                                    {item.classes.map((cls, cIdx) => {
                                      const color = groupedBarColors[cIdx % groupedBarColors.length];
                                      const barFill = isDark ? color.darkFill : color.fill;
                                      const isRowHovered = hoveredClassId === cls.classId;
                                      return (
                                        <div
                                          key={cls.classId}
                                          onMouseEnter={() => {
                                            setHoveredGradeKey(item.key);
                                            setHoveredClassId(cls.classId);
                                          }}
                                          onMouseLeave={() => setHoveredClassId(null)}
                                          className={`flex cursor-pointer items-center justify-between gap-1 rounded px-0.5 py-0.5 text-xs leading-tight transition-colors ${
                                            isRowHovered
                                              ? 'bg-slate-900/[0.05] dark:bg-white/[0.08]'
                                              : ''
                                          }`}
                                        >
                                          <span className="flex min-w-0 items-center gap-1 text-left text-slate-700">
                                            <span
                                              aria-hidden="true"
                                              className="h-2 w-2 shrink-0 rounded-[2px]"
                                              style={{ backgroundColor: barFill }}
                                            />
                                            <span className="min-w-0 break-words">{cls.name}</span>
                                          </span>
                                          <span className="shrink-0 font-mono font-bold text-slate-900 tabular-nums">
                                            {cls.total}
                                          </span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </SpotlightCard>
      </div>
    </div>
  );
};
