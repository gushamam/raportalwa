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
  const [hoveredAnalyticsYear, setHoveredAnalyticsYear] = useState<string | null>(null);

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

  const yearlyCombinedStats = useMemo(() => {
    const incomingMap = new Map(incomingPerYearStats.rows.map((r) => [r.year, r]));
    const rows = yearlyTotalStats.rows.map((r) => {
      const inc = incomingMap.get(r.year) || { total: 0, male: 0, female: 0 };
      return {
        year: r.year,
        total: r.total,
        totalMale: r.male,
        totalFemale: r.female,
        active: r.active,
        incoming: inc.total,
        incomingMale: inc.male,
        incomingFemale: inc.female,
      };
    });
    const rawMax = Math.max(0, ...rows.map((r) => Math.max(r.total, r.incoming)));
    const axisMax =
      rawMax === 0
        ? 4
        : rawMax <= 10
        ? rawMax % 2 === 0
          ? rawMax
          : rawMax + 1
        : Math.ceil(rawMax / 10) * 10;
    return {
      rows,
      rawMax,
      axisMax,
      totalIntakeAllYears: incomingPerYearStats.totalIntakeAllYears,
    };
  }, [yearlyTotalStats.rows, incomingPerYearStats]);

  const isLumina = theme === 'emerald-lumina';
  const isAstral = theme === 'midnight-astral';
  const isDark = theme === 'emerald-cyber' || isAstral;

  const headerStripClass = isAstral
    ? 'bg-gradient-to-r from-[#2e1a05] via-[#452709] to-[#63380d] border-b border-amber-400/25'
    : theme === 'emerald-cyber'
    ? 'bg-gradient-to-r from-[#042c22] via-[#064e3b] to-[#0a5a44] border-b border-emerald-400/25'
    : isLumina
    ? 'bg-gradient-to-r from-[#064e3b] via-[#0b644e] to-[#0f766e]'
    : 'bg-[#063828] border-b border-[#042419]';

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

  const combinedChartPalette = isAstral
    ? {
        totalTop: '#fbbf24',
        totalBottom: '#92400e',
        totalActiveTop: '#fde047',
        totalActiveBottom: '#d97706',
        incomingTop: '#38bdf8',
        incomingBottom: '#0369a1',
        incomingActiveTop: '#7dd3fc',
        incomingActiveBottom: '#0284c7',
        trendStroke: '#34d399',
        incomingTrendStroke: '#fb7185',
        trendNodeFill: '#0f172a',
        axisStroke: '#fde68a',
      }
    : theme === 'emerald-cyber'
    ? {
        totalTop: '#34d399',
        totalBottom: '#065f46',
        totalActiveTop: '#6ee7b7',
        totalActiveBottom: '#059669',
        incomingTop: '#38bdf8',
        incomingBottom: '#0369a1',
        incomingActiveTop: '#7dd3fc',
        incomingActiveBottom: '#0284c7',
        trendStroke: '#fbbf24',
        incomingTrendStroke: '#fb7185',
        trendNodeFill: '#042c22',
        axisStroke: '#a7f3d0',
      }
    : isLumina
    ? {
        totalTop: '#14b8a6',
        totalBottom: '#064e3b',
        totalActiveTop: '#2dd4bf',
        totalActiveBottom: '#0f766e',
        incomingTop: '#38bdf8',
        incomingBottom: '#0284c7',
        incomingActiveTop: '#7dd3fc',
        incomingActiveBottom: '#0369a1',
        trendStroke: '#d97706',
        incomingTrendStroke: '#e11d48',
        trendNodeFill: '#ffffff',
        axisStroke: '#0f766e',
      }
    : {
        totalTop: '#16805F',
        totalBottom: '#063828',
        totalActiveTop: '#249A75',
        totalActiveBottom: '#0A5C43',
        incomingTop: '#38bdf8',
        incomingBottom: '#0369a1',
        incomingActiveTop: '#7dd3fc',
        incomingActiveBottom: '#0284c7',
        trendStroke: '#C28B1E',
        incomingTrendStroke: '#C53030',
        trendNodeFill: '#ffffff',
        axisStroke: '#0A5C43',
      };

  const avgStudentsPerClass =
    yearClasses.length > 0 ? Math.round(activeStudents.length / yearClasses.length) : 0;

  return (
    <div className="relative min-h-[calc(100vh-5rem)]">
      <MosqueBackdrop />

      <div className="relative z-10 space-y-3">
        {/* Row 1: Compact Proportional Full-Width KPI Cards */}
        <div className="grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-[1fr_1.15fr_1.15fr_0.78fr]">
          {/* Card 1: Total Siswa Aktif (Deep Pine Green) */}
          <SpotlightCard className="relative border-[#DED7C8] bg-white p-0 dark:border-emerald-400/35 dark:from-emerald-500/20 dark:via-transparent dark:to-emerald-500/10">
            <div className="relative flex h-full flex-col justify-between px-3.5 py-2">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-[#0A5C43]"
              />
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0A5C43] text-white shadow-sm transition-transform duration-300 group-hover:scale-105">
                    <Users className="h-3.5 w-3.5" />
                  </span>
                  <span className="truncate text-xs font-semibold text-[#0A5C43] dark:text-emerald-200/85">
                    Total Siswa Aktif
                  </span>
                </div>
                <p className="shrink-0 font-mono text-3xl font-extrabold leading-none text-[#1B2421] tabular-nums">
                  {activeStudents.length}
                </p>
              </div>

              <div className="mt-1.5 border-t border-[#ECE6DA] pt-1.5 dark:border-emerald-400/20">
                <div className="grid grid-cols-2 divide-x divide-[#ECE6DA] dark:divide-emerald-400/20">
                  <div className="flex items-center gap-1.5 pr-1.5" title="Laki-laki">
                    <span
                      aria-label="Laki-laki"
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-sky-500/15 text-sky-600 dark:bg-sky-400/20 dark:text-sky-300"
                    >
                      <MaleGenderIcon className="h-3 w-3" />
                    </span>
                    <div className="min-w-0 font-mono text-[11px] tabular-nums">
                      <span className="font-bold text-[#1B2421]">{maleCount}</span>{' '}
                      <span className="text-[10px] font-normal text-[#53625C]">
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
                      <span className="font-bold text-[#1B2421]">{femaleCount}</span>{' '}
                      <span className="text-[10px] font-normal text-[#53625C]">
                        ({formatPercent(femaleCount, activeStudents.length)})
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-[#ECE6DA] dark:bg-white/10">
                  <div
                    className="h-full rounded-full bg-[#0A5C43] transition-all duration-500"
                    style={{
                      width: `${activeStudents.length > 0 ? Math.round((maleCount / activeStudents.length) * 100) : 0}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          </SpotlightCard>

          {/* Card 2: Total Guru Aktif (Sky Blue) */}
          <SpotlightCard className="relative border-[#DED7C8] bg-white p-0 dark:border-sky-400/35 dark:from-sky-500/20 dark:via-transparent dark:to-cyan-500/10">
            <div className="relative flex h-full flex-col justify-between px-3.5 py-2">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-sky-600"
              />
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-600 text-white shadow-sm transition-transform duration-300 group-hover:scale-105">
                    <UserCheck className="h-3.5 w-3.5" />
                  </span>
                  <span className="truncate text-xs font-semibold text-sky-800 dark:text-sky-200/85">
                    Total Guru Aktif
                  </span>
                </div>
                <p className="shrink-0 font-mono text-3xl font-extrabold leading-none text-[#1B2421] tabular-nums">
                  {teacherSummary.activeCount}
                </p>
              </div>

              <div className="mt-1.5 border-t border-[#ECE6DA] pt-1.5 dark:border-sky-400/20">
                <div className="grid grid-cols-2 divide-x divide-[#ECE6DA] dark:divide-sky-400/20">
                  <div className="flex items-center gap-1.5 pr-1.5" title="Laki-laki">
                    <span
                      aria-label="Laki-laki"
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-sky-500/15 text-sky-600 dark:bg-sky-400/20 dark:text-sky-300"
                    >
                      <MaleGenderIcon className="h-3 w-3" />
                    </span>
                    <div className="min-w-0 font-mono text-[11px] tabular-nums">
                      <span className="font-bold text-[#1B2421]">{teacherSummary.male}</span>{' '}
                      <span className="text-[10px] font-normal text-[#53625C]">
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
                      <span className="font-bold text-[#1B2421]">{teacherSummary.female}</span>{' '}
                      <span className="text-[10px] font-normal text-[#53625C]">
                        ({formatPercent(teacherSummary.female, teacherSummary.activeCount)})
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[#ECE6DA] dark:bg-white/10">
                  <div
                    className="h-full rounded-full bg-sky-600 transition-all duration-500"
                    style={{
                      width: `${teacherSummary.activeCount > 0 ? Math.round((teacherSummary.male / teacherSummary.activeCount) * 100) : 0}%`,
                    }}
                  />
                </div>

                <div className="mt-1 grid grid-cols-2 divide-x divide-[#ECE6DA] border-t border-[#ECE6DA] pt-1 text-[11px] dark:divide-sky-400/20 dark:border-sky-400/20">
                  <div className="flex items-center gap-1 pr-2">
                    <Home className="h-3 w-3 shrink-0 text-sky-600 dark:text-sky-300" />
                    <span className="text-[#53625C]">Mukim</span>
                    <strong className="ml-auto font-mono text-[#1B2421] tabular-nums">
                      {teacherSummary.mukim}
                    </strong>
                  </div>
                  <div className="flex items-center gap-1 pl-2">
                    <span className="text-[#53625C]">Nonmukim</span>
                    <strong className="ml-auto font-mono text-[#1B2421] tabular-nums">
                      {teacherSummary.nonmukim}
                    </strong>
                  </div>
                </div>
              </div>
            </div>
          </SpotlightCard>

          {/* Card 3: Rincian Guru (Gold Accent) */}
          <SpotlightCard className="relative border-[#DED7C8] bg-white p-0 dark:border-amber-400/35 dark:from-amber-500/20 dark:via-transparent dark:to-yellow-500/10">
            <div className="relative flex h-full flex-col justify-between px-3.5 py-2">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-[#C28B1E]"
              />
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#C28B1E] text-white shadow-sm transition-transform duration-300 group-hover:scale-105">
                  <Briefcase className="h-3.5 w-3.5" />
                </span>
                <span className="truncate text-xs font-bold text-[#1B2421]">
                  Rincian Guru
                </span>
              </div>

              <div className="mt-1.5 divide-y divide-[#ECE6DA] border-t border-[#ECE6DA] pt-0.5 text-[11px] dark:divide-amber-400/15 dark:border-amber-400/20">
                <div className="grid grid-cols-[92px_minmax(0,1fr)] items-baseline gap-2 py-1">
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-semibold text-[#53625C]">
                    <Briefcase className="h-3 w-3 shrink-0 text-[#C28B1E] dark:text-amber-300" />
                    <span>Status</span>
                  </span>
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono tabular-nums">
                    <span>
                      <span className="text-[#53625C]">M</span>{' '}
                      <strong className="text-[#1B2421]">{teacherSummary.progM}</strong>
                    </span>
                    <span>
                      <span className="text-[#53625C]">T</span>{' '}
                      <strong className="text-[#1B2421]">{teacherSummary.progT}</strong>
                    </span>
                    <span>
                      <span className="text-[#53625C]">MT</span>{' '}
                      <strong className="text-[#1B2421]">{teacherSummary.progMT}</strong>
                    </span>
                    {teacherSummary.progOther > 0 && (
                      <span>
                        <span className="text-[#53625C]">Lain</span>{' '}
                        <strong className="text-[#1B2421]">{teacherSummary.progOther}</strong>
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-[92px_minmax(0,1fr)] items-baseline gap-2 pt-1">
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-semibold text-[#53625C]">
                    <GraduationCap className="h-3 w-3 shrink-0 text-[#C28B1E] dark:text-amber-300" />
                    <span>Pendidikan</span>
                  </span>
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono tabular-nums">
                    {teacherSummary.educationBuckets.length > 0 ? (
                      teacherSummary.educationBuckets.map((b) => (
                        <span key={b.label} className="whitespace-nowrap">
                          <span className="text-[#53625C]">{b.label}</span>{' '}
                          <strong className="text-[#1B2421]">{b.count}</strong>
                        </span>
                      ))
                    ) : (
                      <span className="text-[#53625C]">-</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </SpotlightCard>

          {/* Card 4: Jumlah Kelas (Deep Pine / Slate) */}
          <SpotlightCard className="relative border-[#DED7C8] bg-white p-0 dark:border-violet-400/35 dark:from-violet-500/20 dark:via-transparent dark:to-indigo-500/10">
            <ClassroomMotifSilhouette className="absolute right-2 bottom-1 h-8 w-20 text-slate-600 opacity-[0.06] dark:text-indigo-300 dark:opacity-[0.12]" />
            <div className="relative z-10 flex h-full flex-col justify-between px-3.5 py-2">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-[#063828]"
              />
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#063828] text-white shadow-sm transition-transform duration-300 group-hover:scale-105">
                    <School className="h-3.5 w-3.5" />
                  </span>
                  <span className="truncate text-xs font-semibold text-[#1B2421] dark:text-indigo-200/85">
                    Jumlah Kelas
                  </span>
                </div>
                <p className="shrink-0 font-mono text-3xl font-extrabold leading-none text-[#1B2421] tabular-nums">
                  {yearClasses.length}
                </p>
              </div>

              <div className="mt-1.5 border-t border-[#ECE6DA] pt-1.5 dark:border-violet-400/20">
                <p className="text-[11px] leading-tight text-[#53625C]">TA {workingYear}</p>
                <p className="mt-0.5 font-mono text-[11px] font-semibold leading-tight text-[#0A5C43] tabular-nums dark:text-indigo-300">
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
              className="h-1.5 w-full bg-[#063828]"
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
              <div className="mt-3 border-t border-[#DED7C8] pt-3 dark:border-white/10">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowProvinceStats((prev) => !prev)}
                    aria-expanded={showProvinceStats}
                    className="no-hud inline-flex min-w-0 cursor-pointer items-center gap-2 text-left transition-opacity hover:opacity-85"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#E8F3EE] text-[#0A5C43] dark:bg-emerald-400/15 dark:text-emerald-300">
                      <MapPin className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-bold text-[#1B2421] sm:text-sm">
                        {selectedProvince
                          ? `Statistik Kab/Kota — ${selectedProvince}`
                          : 'Statistik Siswa per Provinsi'}
                      </span>
                      <span className="block font-mono text-[11px] text-[#53625C] tabular-nums">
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
                        className="no-hud inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#DED7C8] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0A5C43] transition-colors hover:bg-[#E8F3EE] dark:border-white/15 dark:bg-white/10 dark:text-emerald-300 dark:hover:bg-white/15"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        <span className="whitespace-nowrap">Semua Provinsi</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowProvinceStats((prev) => !prev)}
                      aria-expanded={showProvinceStats}
                      className="no-hud inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#DED7C8] bg-white px-3 py-1.5 text-xs font-semibold text-[#1B2421] shadow-2xs transition-colors hover:border-[#0A5C43]/40 hover:text-[#0A5C43] dark:border-white/15 dark:bg-white/10 dark:text-slate-200 dark:hover:bg-white/15"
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
                  <div className="mt-3 max-h-[340px] overflow-auto rounded-xl border border-[#DED7C8] bg-white dark:border-white/15 dark:bg-slate-900/60">
                    <table className="w-full text-left text-sm">
                      <thead className="sticky top-0 z-20 bg-[#063828] text-white">
                        <tr className="border-b border-[#042419] bg-[#063828] text-xs font-semibold text-white">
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
                      <tbody className="divide-y divide-[#ECE6DA] dark:divide-white/10">
                        {!selectedProvince ? (
                          filteredTableProvinceStats.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="py-8 text-center text-xs text-[#53625C]">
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
                                className="cursor-pointer transition-colors hover:bg-[#E8F3EE]/60 dark:hover:bg-white/5"
                              >
                                <td className="px-3 py-2.5 font-semibold text-[#0A5C43] underline-offset-2 hover:underline dark:text-emerald-300">
                                  {row.province}
                                </td>
                                <td className="px-2.5 py-2.5 text-right font-mono text-[#1B2421] tabular-nums">
                                  {row.male}
                                </td>
                                <td className="px-2.5 py-2.5 text-right font-mono text-[#1B2421] tabular-nums">
                                  {row.female}
                                </td>
                                <td className="px-3 py-2.5 text-right font-mono font-bold text-[#1B2421] tabular-nums">
                                  {row.total}
                                </td>
                              </tr>
                            ))
                          )
                        ) : regencyStats.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="py-8 text-center text-xs text-[#53625C]">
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
                                    : 'hover:bg-[#E8F3EE]/60 dark:hover:bg-white/5'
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

          {/* Gabungan Grafik Batang: Total Siswa (dengan Garis Tren) & Siswa Masuk per Tahun Ajaran */}
          <SpotlightCard spotlightSize={420} className="flex flex-col justify-between p-0 lg:col-span-5">
            <div className={`flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-white ${headerStripClass}`}>
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white">
                  <TrendingUp className="h-4 w-4" />
                </span>
                <h3 className="truncate text-sm font-bold text-white">
                  Total Siswa &amp; Siswa Masuk per Tahun Ajaran
                </h3>
              </div>
              <span className="shrink-0 font-mono text-xs font-semibold text-emerald-100/95 tabular-nums">
                {yearlyCombinedStats.rows.length} tahun ajaran
              </span>
            </div>

            <div className="flex flex-1 flex-col justify-between p-4">
              <div>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-slate-700">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 rounded-[2px]"
                        style={{ backgroundColor: combinedChartPalette.totalTop }}
                      />
                      <span>Total Siswa</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="inline-block h-[2.5px] w-4 rounded-full"
                        style={{ backgroundColor: combinedChartPalette.trendStroke }}
                      />
                      <span>Tren Total</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 rounded-[2px]"
                        style={{ backgroundColor: combinedChartPalette.incomingTop }}
                      />
                      <span>Siswa Masuk</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="inline-block h-[2.5px] w-4 rounded-full"
                        style={{ backgroundColor: combinedChartPalette.incomingTrendStroke }}
                      />
                      <span>Tren Masuk</span>
                    </span>
                  </div>

                  <div className="min-w-0">
                    {hoveredAnalyticsYear ? (
                      (() => {
                        const idx = yearlyCombinedStats.rows.findIndex(
                          (r) => r.year === hoveredAnalyticsYear
                        );
                        const info = idx >= 0 ? yearlyCombinedStats.rows[idx] : null;
                        if (!info) return null;
                        const prev = idx > 0 ? yearlyCombinedStats.rows[idx - 1] : null;
                        const deltaTotal = prev ? info.total - prev.total : null;
                        const deltaIncoming = prev ? info.incoming - prev.incoming : null;
                        return (
                          <div className="font-mono text-[11px] font-semibold text-[#1B2421] tabular-nums">
                            {info.year}: Total {info.total} (L:{info.totalMale}, P:{info.totalFemale})
                            {deltaTotal !== null && (
                              <span className="ml-1 text-[#0A5C43] dark:text-emerald-300">
                                {deltaTotal >= 0 ? `↗+${deltaTotal}` : `↘${deltaTotal}`}
                              </span>
                            )}{' '}
                            · Masuk +{info.incoming} (L:{info.incomingMale}, P:{info.incomingFemale})
                            {deltaIncoming !== null && (
                              <span className="ml-1 text-[#C53030] dark:text-rose-400">
                                {deltaIncoming >= 0 ? `↗+${deltaIncoming}` : `↘${deltaIncoming}`}
                              </span>
                            )}
                          </div>
                        );
                      })()
                    ) : (
                      <p className="text-[11px] text-[#53625C]">
                        Total masuk tercatat:{' '}
                        <span className="font-mono font-semibold tabular-nums">
                          {yearlyCombinedStats.totalIntakeAllYears}
                        </span>{' '}
                        siswa
                      </p>
                    )}
                  </div>
                </div>

                <div role="region" aria-label="Grafik Gabungan Total Siswa dengan Garis Tren dan Siswa Masuk">
                  {yearlyCombinedStats.rows.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#DED7C8] p-6 text-center text-xs text-[#53625C]">
                      Belum ada data tahun ajaran terdaftar.
                    </div>
                  ) : (
                    (() => {
                      const rows = yearlyCombinedStats.rows;
                      const padL = 48;
                      const padR = 26;
                      const padT = 44;
                      const padB = 50;
                      const svgW = Math.max(540, padL + padR + rows.length * 106);
                      const svgH = 268;
                      const plotW = svgW - padL - padR;
                      const plotH = svgH - padT - padB;
                      const baseY = padT + plotH;
                      const axisMax = yearlyCombinedStats.axisMax;
                      const midTick = Math.round(axisMax / 2);

                      const slotW = plotW / Math.max(1, rows.length);
                      const groupGap = Math.min(8, Math.max(4, slotW * 0.06));
                      const barW = Math.min(26, Math.max(13, (slotW * 0.64 - groupGap) / 2));

                      const points = rows.map((row, idx) => {
                        const cx = padL + slotW * (idx + 0.5);
                        const totalBarX = cx - groupGap / 2 - barW;
                        const totalCx = totalBarX + barW / 2;
                        const incomingBarX = cx + groupGap / 2;
                        const incomingCx = incomingBarX + barW / 2;

                        const totalH =
                          row.total > 0 ? Math.max(6, (row.total / axisMax) * plotH) : 0;
                        const totalY = baseY - totalH;

                        const incomingH =
                          row.incoming > 0 ? Math.max(6, (row.incoming / axisMax) * plotH) : 0;
                        const incomingY = baseY - incomingH;

                        return {
                          ...row,
                          cx,
                          totalBarX,
                          totalCx,
                          totalH,
                          totalY,
                          incomingBarX,
                          incomingCx,
                          incomingH,
                          incomingY,
                        };
                      });

                      const trendPath =
                        points.length >= 2
                          ? points
                              .map(
                                (p, i) =>
                                  `${i === 0 ? 'M' : 'L'} ${p.totalCx.toFixed(1)} ${p.totalY.toFixed(1)}`
                              )
                              .join(' ')
                          : '';

                      const incomingTrendPath =
                        points.length >= 2
                          ? points
                              .map(
                                (p, i) =>
                                  `${i === 0 ? 'M' : 'L'} ${p.incomingCx.toFixed(1)} ${p.incomingY.toFixed(1)}`
                              )
                              .join(' ')
                          : '';

                      return (
                        <div className="w-full overflow-x-auto">
                          <svg
                            viewBox={`0 0 ${svgW} ${svgH}`}
                            className="h-auto w-full min-w-[320px] select-none"
                            role="img"
                            aria-label="Grafik batang gabungan total siswa dan siswa masuk beserta garis tren per tahun ajaran"
                          >
                            <defs>
                              <linearGradient id="combinedTotalGrad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor={combinedChartPalette.totalTop} />
                                <stop offset="100%" stopColor={combinedChartPalette.totalBottom} />
                              </linearGradient>
                              <linearGradient id="combinedTotalActiveGrad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor={combinedChartPalette.totalActiveTop} />
                                <stop offset="100%" stopColor={combinedChartPalette.totalActiveBottom} />
                              </linearGradient>
                              <linearGradient id="combinedIncomingGrad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor={combinedChartPalette.incomingTop} />
                                <stop offset="100%" stopColor={combinedChartPalette.incomingBottom} />
                              </linearGradient>
                              <linearGradient id="combinedIncomingActiveGrad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor={combinedChartPalette.incomingActiveTop} />
                                <stop offset="100%" stopColor={combinedChartPalette.incomingActiveBottom} />
                              </linearGradient>
                              <marker
                                id="combinedTrendArrow"
                                viewBox="0 0 10 10"
                                refX="7"
                                refY="5"
                                markerWidth="5.5"
                                markerHeight="5.5"
                                orient="auto-start-reverse"
                              >
                                <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill={combinedChartPalette.trendStroke} />
                              </marker>
                              <marker
                                id="combinedIncomingTrendArrow"
                                viewBox="0 0 10 10"
                                refX="7"
                                refY="5"
                                markerWidth="5.5"
                                markerHeight="5.5"
                                orient="auto-start-reverse"
                              >
                                <path
                                  d="M 1 1.5 L 8.5 5 L 1 8.5 z"
                                  fill={combinedChartPalette.incomingTrendStroke}
                                />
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
                                  x={padL - 9}
                                  y={tick.y + 4.5}
                                  textAnchor="end"
                                  fill="currentColor"
                                  fontSize="12.5"
                                  className="font-mono font-semibold text-slate-500"
                                >
                                  {tick.val}
                                </text>
                              </g>
                            ))}

                            {/* Axes */}
                            <line
                              x1={padL}
                              y1={baseY}
                              x2={padL}
                              y2={padT - 8}
                              stroke={combinedChartPalette.axisStroke}
                              strokeWidth="1.5"
                            />
                            <line
                              x1={padL}
                              y1={baseY}
                              x2={svgW - padR + 6}
                              y2={baseY}
                              stroke={combinedChartPalette.axisStroke}
                              strokeWidth="1.5"
                            />

                            {/* Grouped Bars per Year */}
                            {points.map((pt) => {
                              const isWorking = pt.year === workingYear;
                              const isHovered = hoveredAnalyticsYear === pt.year;
                              const dimmed = hoveredAnalyticsYear !== null && !isHovered;

                              return (
                                <g
                                  key={pt.year}
                                  className="cursor-pointer"
                                  onMouseEnter={() => setHoveredAnalyticsYear(pt.year)}
                                  onMouseLeave={() => setHoveredAnalyticsYear(null)}
                                  style={{ opacity: dimmed ? 0.48 : 1, transition: 'opacity 180ms ease' }}
                                >
                                  {/* Hover Hit Area */}
                                  <rect
                                    x={pt.cx - slotW / 2}
                                    y={padT - 12}
                                    width={slotW}
                                    height={plotH + 44}
                                    fill="transparent"
                                  />

                                  {/* Bar 1: Total Siswa */}
                                  {pt.total > 0 ? (
                                    <rect
                                      x={pt.totalBarX}
                                      y={pt.totalY}
                                      width={barW}
                                      height={pt.totalH}
                                      rx="4"
                                      fill={
                                        isHovered || isWorking
                                          ? 'url(#combinedTotalActiveGrad)'
                                          : 'url(#combinedTotalGrad)'
                                      }
                                    />
                                  ) : (
                                    <rect
                                      x={pt.totalBarX}
                                      y={baseY - 3}
                                      width={barW}
                                      height={3}
                                      rx="1.5"
                                      fill="currentColor"
                                      className="text-slate-400"
                                    />
                                  )}

                                  {/* Bar 2: Siswa Masuk */}
                                  {pt.incoming > 0 ? (
                                    <rect
                                      x={pt.incomingBarX}
                                      y={pt.incomingY}
                                      width={barW}
                                      height={pt.incomingH}
                                      rx="4"
                                      fill={
                                        isHovered || isWorking
                                          ? 'url(#combinedIncomingActiveGrad)'
                                          : 'url(#combinedIncomingGrad)'
                                      }
                                    />
                                  ) : (
                                    <rect
                                      x={pt.incomingBarX}
                                      y={baseY - 3}
                                      width={barW}
                                      height={3}
                                      rx="1.5"
                                      fill="currentColor"
                                      className="text-sky-400/50"
                                    />
                                  )}

                                  {/* Labels */}
                                  <text
                                    x={pt.totalCx}
                                    y={Math.max(15, pt.totalY - 10)}
                                    textAnchor="middle"
                                    fill="currentColor"
                                    fontSize="12.5"
                                    className={`font-mono font-bold ${
                                      isHovered || isWorking
                                        ? 'text-[#0A5C43] dark:text-emerald-300'
                                        : 'text-[#1B2421]'
                                    }`}
                                  >
                                    {pt.total}
                                  </text>

                                  <text
                                    x={pt.incomingCx}
                                    y={Math.max(15, pt.incomingY - 10)}
                                    textAnchor="middle"
                                    fill="currentColor"
                                    fontSize="11.5"
                                    className={`font-mono font-bold ${
                                      isHovered || isWorking
                                        ? 'text-sky-700 dark:text-sky-300'
                                        : 'text-sky-700/90 dark:text-sky-300/90'
                                    }`}
                                  >
                                    {pt.incoming}
                                  </text>

                                  {/* Academic Year Label */}
                                  <text
                                    x={pt.cx}
                                    y={baseY + 19}
                                    textAnchor="middle"
                                    fill="currentColor"
                                    fontSize="12.5"
                                    className={`font-mono ${
                                      isWorking
                                        ? 'font-bold text-[#0A5C43] dark:text-emerald-300'
                                        : 'font-medium text-[#53625C]'
                                    }`}
                                  >
                                    {pt.year}
                                  </text>

                                  {isWorking && (
                                    <text
                                      x={pt.cx}
                                      y={baseY + 36}
                                      textAnchor="middle"
                                      fill="currentColor"
                                      fontSize="11.5"
                                      className="font-semibold text-slate-500"
                                    >
                                      Dipilih
                                    </text>
                                  )}
                                </g>
                              );
                            })}

                            {/* Trend Line for Total Siswa */}
                            {trendPath && (
                              <path
                                d={trendPath}
                                fill="none"
                                stroke={combinedChartPalette.trendStroke}
                                strokeWidth="2.75"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                markerEnd="url(#combinedTrendArrow)"
                                className="pointer-events-none"
                              />
                            )}

                            {/* Trend Nodes for Total Siswa */}
                            {points.map((pt, idx) => {
                              if (points.length >= 2 && idx === points.length - 1) return null;
                              const isHighlighted =
                                hoveredAnalyticsYear === pt.year || pt.year === workingYear;
                              const dimmed =
                                hoveredAnalyticsYear !== null &&
                                hoveredAnalyticsYear !== pt.year;
                              return (
                                <circle
                                  key={`node-total-${pt.year}`}
                                  cx={pt.totalCx}
                                  cy={pt.totalY}
                                  r={isHighlighted ? 5 : 3.8}
                                  fill={combinedChartPalette.trendNodeFill}
                                  stroke={combinedChartPalette.trendStroke}
                                  strokeWidth="2.4"
                                  className="pointer-events-none"
                                  style={{ opacity: dimmed ? 0.45 : 1, transition: 'opacity 180ms ease' }}
                                />
                              );
                            })}

                            {/* Trend Line for Siswa Masuk */}
                            {incomingTrendPath && (
                              <path
                                d={incomingTrendPath}
                                fill="none"
                                stroke={combinedChartPalette.incomingTrendStroke}
                                strokeWidth="2.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                markerEnd="url(#combinedIncomingTrendArrow)"
                                className="pointer-events-none"
                              />
                            )}

                            {/* Trend Nodes for Siswa Masuk */}
                            {points.map((pt, idx) => {
                              if (points.length >= 2 && idx === points.length - 1) return null;
                              const isHighlighted =
                                hoveredAnalyticsYear === pt.year || pt.year === workingYear;
                              const dimmed =
                                hoveredAnalyticsYear !== null &&
                                hoveredAnalyticsYear !== pt.year;
                              return (
                                <circle
                                  key={`node-incoming-${pt.year}`}
                                  cx={pt.incomingCx}
                                  cy={pt.incomingY}
                                  r={isHighlighted ? 4.6 : 3.5}
                                  fill={combinedChartPalette.trendNodeFill}
                                  stroke={combinedChartPalette.incomingTrendStroke}
                                  strokeWidth="2.2"
                                  className="pointer-events-none"
                                  style={{ opacity: dimmed ? 0.45 : 1, transition: 'opacity 180ms ease' }}
                                />
                              );
                            })}
                          </svg>
                        </div>
                      );
                    })()
                  )}
                </div>
              </div>

              {yearlyCombinedStats.rows.length > 0 && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#ECE6DA] pt-3 font-mono text-[11px] text-[#53625C] tabular-nums">
                  <span>
                    Puncak populasi:{' '}
                    {(() => {
                      const peak = [...yearlyCombinedStats.rows].sort(
                        (a, b) => b.total - a.total
                      )[0];
                      return peak ? `${peak.year} (${peak.total} siswa)` : '-';
                    })()}
                  </span>
                  <span>
                    Masuk TA {workingYear}:{' '}
                    {yearlyCombinedStats.rows.find((r) => r.year === workingYear)?.incoming ?? 0}{' '}
                    siswa baru
                  </span>
                </div>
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
                  <p className="text-xs text-[#53625C]">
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
                              : '#0A5C43',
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
                  <div className="rounded-xl border border-dashed border-[#DED7C8] p-6 text-center text-xs text-[#53625C]">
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
                                      isGroupHovered ? 'text-[#0A5C43] dark:text-white' : 'text-[#1B2421]'
                                    }`}
                                  >
                                    {item.label}
                                  </p>
                                  <p className="font-mono text-xs text-[#53625C]">
                                    {item.level} · {item.total}
                                  </p>
                                  <div className="mt-1.5 w-full space-y-0.5 border-t border-[#ECE6DA] pt-1 dark:border-white/10">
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
