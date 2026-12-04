import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CalendarRange,
  ChevronDown,
  ExternalLink,
  FileText,
  Globe,
  Link2,
  MapPin,
  School,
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
import { formatLinkHost, isSafeHttpUrl } from '../utils/links';
import { SortState, sortClasses, sortRows, toggleSort } from '../utils/sort';
import {
  getEnrollmentInactiveTransition,
  resolveStudentEntryYear,
  resolveStudentsForYear,
} from '../utils/students';

type GeoSortKey = 'region' | 'male' | 'female' | 'total';

interface DashboardPageProps {
  db: Omit<ERaporDatabase, 'initialized'>;
  user: PublicUser;
  workingYear: string;
  onNavigate: (page: AppPage) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  db,
  user,
  workingYear,
  onNavigate,
}) => {
  const { theme } = useTheme();
  const [selectedProvince, setSelectedProvince] = useState<string | null>(null);
  const [selectedRegency, setSelectedRegency] = useState<string | null>(null);
  const [selectedIslandGroup, setSelectedIslandGroup] = useState<IslandGroupKey>('ALL');
  const [geoSort, setGeoSort] = useState<SortState<GeoSortKey>>({
    key: 'total',
    direction: 'desc',
  });
  const [linksMenuOpen, setLinksMenuOpen] = useState(false);
  const linksMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!linksMenuOpen) return;
    const handleMouseDown = (event: MouseEvent) => {
      if (linksMenuRef.current && !linksMenuRef.current.contains(event.target as Node)) {
        setLinksMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setLinksMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [linksMenuOpen]);

  const supportLinks = useMemo(
    () =>
      (Array.isArray(db.SETTINGS.SUPPORT_LINKS) ? db.SETTINGS.SUPPORT_LINKS : []).filter(
        (item) => String(item?.label || '').trim() && isSafeHttpUrl(String(item?.url || ''))
      ),
    [db.SETTINGS.SUPPORT_LINKS]
  );

  const isPublik = user.ROLE === 'PUBLIK';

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

  const activeSubjectsCount = useMemo(
    () => db.SUBJECTS.filter((s) => s.ACTIVE).length,
    [db.SUBJECTS]
  );

  const reportProgress = useMemo(() => {
    const sem = db.SETTINGS.ACTIVE_SEMESTER;
    const readyCount = db.REPORT_FILES.filter(
      (r) => r.ACADEMIC_YEAR === workingYear && r.SEMESTER === sem && r.READY
    ).length;
    const total = activeStudents.length;
    const pct = total > 0 ? Math.round((readyCount / total) * 100) : 0;
    return { readyCount, total, pct };
  }, [db.REPORT_FILES, workingYear, db.SETTINGS.ACTIVE_SEMESTER, activeStudents.length]);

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

  const classDistribution = useMemo(() => {
    const counts = new Map<string, { classId: string; name: string; level: string; male: number; female: number; total: number }>();
    yearClasses.forEach((c) => {
      counts.set(c.CLASS_ID, {
        classId: c.CLASS_ID,
        name: c.CLASS_NAME,
        level: c.LEVEL,
        male: 0,
        female: 0,
        total: 0,
      });
    });
    activeStudents.forEach((s) => {
      const entry = counts.get(s.CLASS_ID);
      if (entry) {
        if (s.GENDER === 'P') entry.female++;
        else entry.male++;
        entry.total++;
      }
    });
    const list = Array.from(counts.values());
    const maxTotal = Math.max(1, ...list.map((c) => c.total));
    return { list, maxTotal };
  }, [yearClasses, activeStudents]);

  const [hoveredClassId, setHoveredClassId] = useState<string | null>(null);
  const [classChartStyle, setClassChartStyle] = useState<'pilar' | 'segmen' | 'prisma'>('pilar');
  const [hoveredGender, setHoveredGender] = useState<'L' | 'P' | null>(null);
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

    // Each unique student is counted once in their initial entry academic year,
    // so class promotions or class transfers in subsequent years are never counted.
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

  const compositionStats = useMemo(() => {
    const total = activeStudents.length;
    const malePct = total > 0 ? Math.round((maleCount / total) * 100) : 0;
    const femalePct = total > 0 ? 100 - malePct : 0;
    return {
      total,
      maleCount,
      femaleCount,
      malePct,
      femalePct,
    };
  }, [activeStudents.length, maleCount, femaleCount]);

  const isLumina = theme === 'emerald-lumina';
  const isDark = theme === 'emerald-cyber' || theme === 'midnight-astral';
  const svgCutoutFill =
    theme === 'midnight-astral' ? '#1b1106' : isDark ? '#06241c' : '#ffffff';

  const maleColor =
    theme === 'midnight-astral'
      ? '#fbbf24'
      : theme === 'emerald-cyber'
      ? '#34d399'
      : isLumina
      ? '#0F766E'
      : '#064e3b';

  const femaleColor =
    theme === 'midnight-astral'
      ? '#fb7185'
      : theme === 'emerald-cyber'
      ? '#fbbf24'
      : '#b45309';

  const kpiIconBoxClass =
    theme === 'midnight-astral'
      ? 'border-amber-400/30 bg-amber-400/10 text-amber-300'
      : theme === 'emerald-cyber'
      ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
      : isLumina
      ? 'rounded-2xl border-white/95 bg-gradient-to-br from-[#e7f8f4] to-[#cceee7] text-[#0F766E] shadow-[6px_8px_16px_rgba(15,118,110,0.12),inset_3px_3px_6px_rgba(255,255,255,0.96),inset_-3px_-3px_6px_rgba(15,118,110,0.14)]'
      : 'border-[#e6dcc6] bg-[#064e3b]/8 text-[#064e3b]';

  const ringStrokeColor =
    theme === 'midnight-astral'
      ? '#f59e0b'
      : theme === 'emerald-cyber'
      ? '#34d399'
      : isLumina
      ? '#0F766E'
      : '#c89b2b';

  const futuristicBarPalette =
    theme === 'midnight-astral'
      ? {
          top: '#fde047',
          mid: '#f59e0b',
          deep: '#b45309',
          side: '#78350f',
          glow: 'rgba(245, 158, 11, 0.55)',
          crown: '#fef3c7',
          segColors: ['#78350f', '#b45309', '#d97706', '#f59e0b', '#fde047'],
        }
      : theme === 'emerald-cyber'
      ? {
          top: '#6ee7b7',
          mid: '#10b981',
          deep: '#065f46',
          side: '#064e3b',
          glow: 'rgba(52, 211, 153, 0.55)',
          crown: '#d1fae5',
          segColors: ['#065f46', '#059669', '#10b981', '#34d399', '#a7f3d0'],
        }
      : isLumina
      ? {
          top: '#2dd4bf',
          mid: '#0F766E',
          deep: '#064e3b',
          side: '#115e59',
          glow: 'rgba(20, 184, 166, 0.45)',
          crown: '#ccfbf1',
          segColors: ['#064e3b', '#0f766e', '#0d9488', '#14b8a6', '#5eead4'],
        }
      : {
          top: '#eab308',
          mid: '#0d9488',
          deep: '#064e3b',
          side: '#042f24',
          glow: 'rgba(200, 155, 43, 0.48)',
          crown: '#fef08a',
          segColors: ['#064e3b', '#047857', '#0d9488', '#d97706', '#facc15'],
        };

  const arrowPalette =
    theme === 'midnight-astral'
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

  const lineAccentColor =
    theme === 'midnight-astral'
      ? '#fbbf24'
      : theme === 'emerald-cyber'
      ? '#2dd4bf'
      : isLumina
      ? '#0F766E'
      : '#064e3b';

  const ringRadius = 19;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - reportProgress.pct / 100);

  return (
    <div className="relative min-h-[calc(100vh-5rem)]">
      <MosqueBackdrop />

      <div className="relative z-10 space-y-6">
        {/* Top Action Bar with Support Links Dropdown */}
        <div className="relative z-30 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e6dcc6] bg-[#fdfaf3]/95 px-5 py-3.5 shadow-xs backdrop-blur-xl">
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900">
              Ringkasan Data Sekolah
            </p>
            <p className="text-xs text-slate-600">
              Tahun Ajaran <span className="font-mono font-semibold">{workingYear}</span> · Jenjang{' '}
              <span className="font-semibold">{db.SETTINGS.SCHOOL_LEVEL}</span>
              {isPublik ? ' · Mode Akses Publik (Hanya Lihat)' : ''}
            </p>
          </div>

          <div ref={linksMenuRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setLinksMenuOpen((prev) => !prev)}
              aria-expanded={linksMenuOpen}
              aria-haspopup="menu"
              className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-[#d4af37]/60 bg-white px-4 py-2 text-xs font-bold text-[#064e3b] shadow-xs transition-colors hover:bg-amber-50"
            >
              <Link2 className="h-4 w-4 shrink-0" />
              <span>Link</span>
              <ChevronDown
                className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${
                  linksMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {linksMenuOpen && (
              <div
                role="menu"
                className="search-dropdown-popover absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-[#e6dcc6] shadow-2xl"
              >
                <div className="border-b border-[#e6dcc6]/70 px-4 py-2.5">
                  <p className="text-xs font-bold text-slate-900">Link Pendukung</p>
                  <p className="text-[11px] text-slate-500">
                    Website &amp; aplikasi pendukung sekolah
                  </p>
                </div>

                {supportLinks.length === 0 ? (
                  <div className="px-4 py-5 text-center">
                    <Globe className="mx-auto h-6 w-6 text-slate-400" />
                    <p className="mt-1.5 text-xs font-semibold text-slate-700">
                      Belum ada link pendukung
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {user.ROLE === 'ADMIN'
                        ? 'Tambahkan website atau aplikasi di Pengaturan > Link Pendukung.'
                        : 'Admin belum menambahkan link pendukung.'}
                    </p>
                    {user.ROLE === 'ADMIN' && (
                      <button
                        type="button"
                        onClick={() => {
                          setLinksMenuOpen(false);
                          onNavigate('settings');
                        }}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#064e3b] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#042f24]"
                      >
                        <span>Kelola di Pengaturan</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="max-h-80 divide-y divide-[#e6dcc6]/50 overflow-y-auto py-1">
                    {supportLinks.map((item) => (
                      <a
                        key={item.id}
                        role="menuitem"
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => setLinksMenuOpen(false)}
                        className="search-dropdown-item flex items-start justify-between gap-3 px-4 py-2.5 transition-colors"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-slate-900">
                            {item.label}
                          </p>
                          <p className="truncate font-mono text-[11px] text-[#064e3b]">
                            {formatLinkHost(item.url)}
                          </p>
                          {item.description && (
                            <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-500">
                              {item.description}
                            </p>
                          )}
                        </div>
                        <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 4 KPI Stat Cards with Cursor Spotlight */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <SpotlightCard className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">Total Siswa Aktif</span>
              <span className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-transform duration-300 group-hover:scale-110 ${kpiIconBoxClass}`}>
                <Users className="h-4.5 w-4.5" />
              </span>
            </div>
            <p className="mt-3 font-mono text-3xl font-bold text-slate-900 tabular-nums">
              {activeStudents.length}
            </p>
            <p className="mt-1 text-xs text-slate-600">
              L: <span className="font-mono font-semibold">{maleCount}</span> · P:{' '}
              <span className="font-mono font-semibold">{femaleCount}</span>
            </p>
            <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/70 dark:bg-white/10">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${activeStudents.length > 0 ? Math.round((maleCount / activeStudents.length) * 100) : 0}%`,
                  background: isLumina
                    ? 'linear-gradient(90deg, #0F766E, #14B8A6)'
                    : theme === 'midnight-astral'
                    ? 'linear-gradient(90deg, #f59e0b, #fde047)'
                    : theme === 'emerald-cyber'
                    ? 'linear-gradient(90deg, #10b981, #5eead4)'
                    : '#064e3b',
                }}
              />
            </div>
          </SpotlightCard>

          <SpotlightCard className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">Jumlah Kelas</span>
              <span className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-transform duration-300 group-hover:scale-110 ${kpiIconBoxClass}`}>
                <School className="h-4.5 w-4.5" />
              </span>
            </div>
            <p className="mt-3 font-mono text-3xl font-bold text-slate-900 tabular-nums">
              {yearClasses.length}
            </p>
            <p className="mt-1 text-xs text-slate-600">Tahun Ajaran {workingYear}</p>
            <p className="mt-2.5 font-mono text-[11px] font-medium text-[#064e3b]">
              Rata-rata{' '}
              {yearClasses.length > 0 ? Math.round(activeStudents.length / yearClasses.length) : 0}{' '}
              siswa/kelas
            </p>
          </SpotlightCard>

          <SpotlightCard className="p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600">Mata Pelajaran</span>
              <span className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-transform duration-300 group-hover:scale-110 ${kpiIconBoxClass}`}>
                <BookOpen className="h-4.5 w-4.5" />
              </span>
            </div>
            <p className="mt-3 font-mono text-3xl font-bold text-slate-900 tabular-nums">
              {activeSubjectsCount}
            </p>
            <p className="mt-1 text-xs text-slate-600">Aktif Multi-Jenjang</p>
            <p className="mt-2.5 font-mono text-[11px] font-medium text-[#064e3b]">
              Jenjang Utama: {db.SETTINGS.SCHOOL_LEVEL}
            </p>
          </SpotlightCard>

          {isPublik ? (
            <SpotlightCard className="p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">Tahun Ajaran Aktif</span>
                <span className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-transform duration-300 group-hover:scale-110 ${kpiIconBoxClass}`}>
                  <CalendarRange className="h-4.5 w-4.5" />
                </span>
              </div>
              <p className="mt-3 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {db.SETTINGS.ACTIVE_YEAR}
              </p>
              <p className="mt-1 text-xs text-slate-600">
                Semester Aktif: <span className="font-mono font-semibold">{db.SETTINGS.ACTIVE_SEMESTER}</span>
              </p>
              <p className="mt-2.5 text-[11px] font-medium text-[#064e3b]">
                Akses Publik · Hanya Lihat Data
              </p>
            </SpotlightCard>
          ) : (
            <SpotlightCard className="p-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-semibold text-slate-600">
                    Progres Rapor Sem {db.SETTINGS.ACTIVE_SEMESTER}
                  </span>
                  <p className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums">
                    {reportProgress.pct}%
                  </p>
                </div>
                <div className="relative flex h-12 w-12 shrink-0 items-center justify-center">
                  <svg className="h-12 w-12 -rotate-90" viewBox="0 0 48 48">
                    <circle
                      cx="24"
                      cy="24"
                      r={ringRadius}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="4.5"
                      className="text-slate-200/80 dark:text-white/10"
                    />
                    <circle
                      cx="24"
                      cy="24"
                      r={ringRadius}
                      fill="none"
                      stroke={ringStrokeColor}
                      strokeWidth="4.5"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringDashOffset}
                      className="transition-all duration-700 ease-out"
                    />
                  </svg>
                  <FileText className="absolute h-4 w-4 text-[#064e3b]" />
                </div>
              </div>
              <p className="mt-2 text-xs text-slate-600">
                <span className="font-mono font-semibold">{reportProgress.readyCount}</span> dari{' '}
                <span className="font-mono font-semibold">{reportProgress.total}</span> rapor siap cetak
              </p>
            </SpotlightCard>
          )}
        </div>

        {/* Middle Grid: Indonesia Province Map (Left) & Province/Regency Stats Table (Right) */}
        <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
          {/* Grafik Peta Sebaran Siswa per Provinsi (Kiri) */}
          <SpotlightCard spotlightSize={480} className="p-5 lg:col-span-7">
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
          </SpotlightCard>

          {/* Statistik Siswa per Provinsi & Kabupaten (Kanan) */}
          <SpotlightCard spotlightSize={420} className="flex flex-col p-5 lg:col-span-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-[#064e3b]" />
                <h3 className="text-sm font-bold text-slate-900">
                  {selectedProvince
                    ? `Rincian Kab/Kota — ${selectedProvince}`
                    : 'Statistik Siswa per Provinsi'}
                </h3>
              </div>
              {selectedProvince ? (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedProvince(null);
                    setSelectedRegency(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#d9ceb4] bg-white px-3 py-1.5 text-xs font-semibold text-[#064e3b] transition-colors hover:bg-[#f6f2e8]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Semua Provinsi</span>
                </button>
              ) : (
                <span className="text-xs text-slate-600">
                  Klik baris untuk fokus peta &amp; rincian
                </span>
              )}
            </div>

            <div className="max-h-[480px] flex-1 overflow-auto rounded-xl border border-[#e6dcc6] bg-white/80">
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
                <tbody className="divide-y divide-[#e6dcc6]/70">
                  {!selectedProvince ? (
                    filteredTableProvinceStats.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 text-center text-xs text-slate-500">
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
                          className="cursor-pointer transition-colors hover:bg-[#064e3b]/5"
                        >
                          <td className="px-3 py-2.5 font-semibold text-[#064e3b] underline-offset-2 hover:underline">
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
                      <td colSpan={4} className="py-6 text-center text-xs text-slate-500">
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
                              : 'hover:bg-[#064e3b]/5'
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
          </SpotlightCard>
        </div>

        {/* Lower Grid: 3-Mode Futuristic Class Distribution & Large Icon Gender Composition */}
        <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
          <SpotlightCard spotlightSize={460} className="flex flex-col justify-between p-5 lg:col-span-7">
            <div>
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Distribusi Siswa Aktif per Kelas
                  </h3>
                  <p className="text-xs text-slate-600">
                    Tahun Ajaran <span className="font-mono">{workingYear}</span> ·{' '}
                    <span className="font-mono tabular-nums">{classDistribution.list.length}</span> kelas
                    {hoveredClassId && (() => {
                      const info = classDistribution.list.find((c) => c.classId === hoveredClassId);
                      return info ? (
                        <span className="ml-2 font-mono font-semibold text-[#064e3b]">
                          · {info.name}: {info.total} (L: {info.male}, P: {info.female})
                        </span>
                      ) : null;
                    })()}
                  </p>
                </div>

                {/* 3 Pilihan Grafik Batang Futuristik */}
                <div
                  role="group"
                  aria-label="Pilihan model grafik batang"
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-[#e6dcc6] bg-white/75 p-0.5 dark:border-white/15 dark:bg-white/[0.05]"
                >
                  {(
                    [
                      { id: 'pilar', label: 'Pilar Neon' },
                      { id: 'segmen', label: 'Segmen LED' },
                      { id: 'prisma', label: 'Prisma 3D' },
                    ] as const
                  ).map((opt) => {
                    const active = classChartStyle === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setClassChartStyle(opt.id)}
                        className={`no-hud whitespace-nowrap shrink-0 rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-all duration-150 ${
                          active
                            ? theme === 'midnight-astral'
                              ? 'bg-amber-400/25 text-white shadow-2xs'
                              : isDark
                              ? 'bg-emerald-400/25 text-white shadow-2xs'
                              : 'bg-[#064e3b] text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {classDistribution.list.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#d9ceb4] p-6 text-center text-xs text-slate-600">
                  Belum ada kelas aktif pada tahun ajaran {workingYear}.
                </div>
              ) : (
                <div className="relative pt-2">
                  <div className="flex gap-2.5">
                    {/* Y-axis scale ticks */}
                    <div className="flex h-[206px] shrink-0 flex-col justify-between pb-6 text-right font-mono text-[10px] font-semibold text-slate-500 tabular-nums">
                      <span>{classDistribution.maxTotal}</span>
                      <span>{Math.round(classDistribution.maxTotal / 2)}</span>
                      <span>0</span>
                    </div>

                    {/* Vertical Columns Plot Area */}
                    <div className="relative flex-1 overflow-x-auto pb-1">
                      {/* Horizontal dashed telemetry grid lines */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 top-2 bottom-[38px] flex flex-col justify-between"
                      >
                        <div className="w-full border-t border-dashed border-slate-300/60 dark:border-white/10" />
                        <div className="w-full border-t border-dashed border-slate-300/60 dark:border-white/10" />
                        <div className="w-full border-t border-slate-300/85 dark:border-white/20" />
                      </div>

                      <div className="relative z-10 flex min-w-full items-end justify-between gap-2 sm:gap-3">
                        {classDistribution.list.map((cls) => {
                          const pct = Math.round((cls.total / classDistribution.maxTotal) * 100);
                          const barHeightPct = cls.total > 0 ? Math.max(9, pct) : 2;
                          const isHovered = hoveredClassId === cls.classId;
                          const totalSegments = 12;
                          const litSegments =
                            cls.total > 0
                              ? Math.max(1, Math.round((cls.total / classDistribution.maxTotal) * totalSegments))
                              : 0;

                          return (
                            <div
                              key={cls.classId}
                              onMouseEnter={() => setHoveredClassId(cls.classId)}
                              onMouseLeave={() => setHoveredClassId(null)}
                              className="group/bar flex min-w-[48px] flex-1 cursor-pointer flex-col items-center"
                            >
                              {/* Plot track (180px) */}
                              <div className="flex h-[180px] w-full flex-col items-center justify-end">
                                <span
                                  className={`mb-1 font-mono text-[11px] font-bold tabular-nums transition-transform duration-200 ${
                                    isHovered
                                      ? 'scale-110 text-[#064e3b]'
                                      : 'text-slate-900'
                                  }`}
                                >
                                  {cls.total}
                                </span>

                                {classChartStyle === 'pilar' && (
                                  /* Mode 1: Pilar Neon (Holographic glass conduit + glowing laser crown) */
                                  <div className="relative flex h-[154px] w-full max-w-[44px] items-end justify-center overflow-hidden rounded-t-xl border border-slate-300/50 bg-slate-200/35 p-0.5 dark:border-white/15 dark:bg-white/[0.04]">
                                    <div
                                      className="relative w-full overflow-hidden rounded-t-lg transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover/bar:brightness-110"
                                      style={{
                                        height: `${barHeightPct}%`,
                                        background:
                                          cls.total > 0
                                            ? `linear-gradient(180deg, ${futuristicBarPalette.top} 0%, ${futuristicBarPalette.mid} 52%, ${futuristicBarPalette.deep} 100%)`
                                            : 'rgba(148, 163, 184, 0.28)',
                                        boxShadow:
                                          cls.total > 0
                                            ? `0 0 ${isHovered ? 20 : 10}px ${futuristicBarPalette.glow}`
                                            : 'none',
                                      }}
                                    >
                                      {/* Luminous laser cap */}
                                      {cls.total > 0 && (
                                        <div
                                          className="h-1.5 w-full"
                                          style={{
                                            backgroundColor: futuristicBarPalette.crown,
                                            boxShadow: `0 0 10px 2px ${futuristicBarPalette.glow}`,
                                          }}
                                        />
                                      )}
                                      {/* Specular vertical core sheen */}
                                      {cls.total > 0 && (
                                        <div className="pointer-events-none absolute inset-y-2 left-1.5 w-1 rounded-full bg-white/30" />
                                      )}
                                      {/* Subtle futuristic horizontal scanlines */}
                                      {cls.total > 0 && (
                                        <div
                                          className="pointer-events-none absolute inset-0 opacity-20"
                                          style={{
                                            backgroundImage:
                                              'repeating-linear-gradient(0deg, transparent, transparent 5px, rgba(255,255,255,0.45) 5px, rgba(255,255,255,0.45) 6px)',
                                          }}
                                        />
                                      )}
                                    </div>
                                  </div>
                                )}

                                {classChartStyle === 'segmen' && (
                                  /* Mode 2: Segmen LED (12-level telemetry equalizer bars) */
                                  <div className="flex h-[154px] w-full max-w-[44px] flex-col-reverse justify-between gap-[3px] rounded-t-lg bg-slate-900/[0.04] p-1 dark:bg-white/[0.03]">
                                    {Array.from({ length: totalSegments }).map((_, segIdx) => {
                                      const isLit = segIdx < litSegments;
                                      const isPeak = isLit && segIdx === litSegments - 1;
                                      const colorIdx = Math.min(
                                        futuristicBarPalette.segColors.length - 1,
                                        Math.floor(
                                          (segIdx / totalSegments) *
                                            futuristicBarPalette.segColors.length
                                        )
                                      );
                                      const segColor = futuristicBarPalette.segColors[colorIdx];
                                      return (
                                        <div
                                          key={segIdx}
                                          className="h-[9px] w-full rounded-[3px] transition-all duration-300"
                                          style={{
                                            backgroundColor: isLit
                                              ? isPeak
                                                ? futuristicBarPalette.crown
                                                : segColor
                                              : isDark
                                              ? 'rgba(255,255,255,0.08)'
                                              : 'rgba(15,23,42,0.08)',
                                            opacity: isLit ? (isHovered ? 1 : 0.92) : 0.45,
                                            boxShadow: isPeak
                                              ? `0 0 10px ${futuristicBarPalette.glow}`
                                              : isLit && isHovered
                                              ? `0 0 6px ${futuristicBarPalette.glow}`
                                              : 'none',
                                            transform:
                                              isHovered && isLit ? 'scaleX(1.05)' : 'scaleX(1)',
                                          }}
                                        />
                                      );
                                    })}
                                  </div>
                                )}

                                {classChartStyle === 'prisma' && (
                                  /* Mode 3: Prisma 3D (Isometric beveled futuristic SVG crystal prism) */
                                  (() => {
                                    const pW = 54;
                                    const pH = 154;
                                    const baseY = 144;
                                    const maxColH = 126;
                                    const colH =
                                      cls.total > 0
                                        ? Math.max(16, (cls.total / classDistribution.maxTotal) * maxColH)
                                        : 4;
                                    const topY = baseY - colH;
                                    const cx = pW / 2;
                                    const halfW = 16;
                                    const isoDy = 7;

                                    return (
                                      <svg
                                        viewBox={`0 0 ${pW} ${pH}`}
                                        className="h-[154px] w-full max-w-[54px] overflow-visible"
                                        aria-hidden="true"
                                      >
                                        {/* Base pedestal wireframe outline */}
                                        <polygon
                                          points={`${cx},${baseY - isoDy} ${cx + halfW},${baseY} ${cx},${baseY + isoDy} ${cx - halfW},${baseY}`}
                                          fill={isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.06)'}
                                          stroke={futuristicBarPalette.mid}
                                          strokeOpacity="0.35"
                                          strokeWidth="1"
                                        />

                                        {cls.total > 0 && (
                                          <g
                                            style={{
                                              filter: isHovered
                                                ? `drop-shadow(0 0 8px ${futuristicBarPalette.glow})`
                                                : undefined,
                                            }}
                                          >
                                            {/* Left front illuminated face */}
                                            <polygon
                                              points={`${cx - halfW},${topY} ${cx},${topY + isoDy} ${cx},${baseY + isoDy} ${cx - halfW},${baseY}`}
                                              fill={futuristicBarPalette.mid}
                                              opacity={isHovered ? 0.98 : 0.9}
                                            />
                                            {/* Right shaded 3D face */}
                                            <polygon
                                              points={`${cx},${topY + isoDy} ${cx + halfW},${topY} ${cx + halfW},${baseY} ${cx},${baseY + isoDy}`}
                                              fill={futuristicBarPalette.deep}
                                              opacity={isHovered ? 0.98 : 0.92}
                                            />
                                            {/* Top diamond glowing cap */}
                                            <polygon
                                              points={`${cx},${topY - isoDy} ${cx + halfW},${topY} ${cx},${topY + isoDy} ${cx - halfW},${topY}`}
                                              fill={futuristicBarPalette.crown}
                                              stroke={futuristicBarPalette.top}
                                              strokeWidth="1"
                                            />
                                            {/* Center glowing ridge line */}
                                            <line
                                              x1={cx}
                                              y1={topY + isoDy}
                                              x2={cx}
                                              y2={baseY + isoDy}
                                              stroke="#ffffff"
                                              strokeOpacity="0.5"
                                              strokeWidth="1"
                                            />
                                          </g>
                                        )}
                                      </svg>
                                    );
                                  })()
                                )}
                              </div>

                              {/* X-axis class name & level */}
                              <div className="mt-1.5 w-full text-center">
                                <p
                                  className="truncate text-[11px] font-bold text-slate-800"
                                  title={`${cls.name} (${cls.level})`}
                                >
                                  {cls.name}
                                </p>
                                <p className="truncate font-mono text-[10px] text-slate-500">
                                  {cls.level}
                                </p>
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
          </SpotlightCard>

          {/* Komposisi Siswa: Ikon Ukuran Besar & Jumlah di Bawah Ikon */}
          <SpotlightCard spotlightSize={420} className="flex flex-col justify-between p-5 lg:col-span-5">
            <div>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Komposisi Siswa
                  </h3>
                  <p className="text-xs text-slate-600">
                    Tahun Ajaran <span className="font-mono">{workingYear}</span> ·{' '}
                    <span className="font-mono tabular-nums">{compositionStats.total}</span> siswa aktif
                  </p>
                </div>
                <span className="font-mono text-[11px] font-semibold text-slate-600 tabular-nums">
                  {compositionStats.malePct}% L / {compositionStats.femalePct}% P
                </span>
              </div>

              {compositionStats.total === 0 ? (
                <div className="mt-6 rounded-xl border border-dashed border-[#d9ceb4] p-6 text-center text-xs text-slate-600">
                  Belum ada data siswa aktif pada tahun ajaran {workingYear}.
                </div>
              ) : (
                <div className="mt-5 grid grid-cols-2 items-center divide-x divide-[#e6dcc6]/75 dark:divide-white/10">
                  {/* Putra: Ikon Besar + Jumlah di Bawah Ikon */}
                  <button
                    type="button"
                    onMouseEnter={() => setHoveredGender('L')}
                    onMouseLeave={() => setHoveredGender(null)}
                    onFocus={() => setHoveredGender('L')}
                    onBlur={() => setHoveredGender(null)}
                    className="no-hud group/gender flex flex-col items-center justify-center px-3 py-2 text-center transition-all duration-200"
                    style={{ opacity: hoveredGender === 'P' ? 0.45 : 1 }}
                  >
                    <div
                      className="relative flex h-32 w-32 items-center justify-center transition-transform duration-300 group-hover/gender:scale-105"
                      style={{
                        color: maleColor,
                        filter:
                          hoveredGender === 'L'
                            ? `drop-shadow(0 8px 18px ${maleColor}55)`
                            : `drop-shadow(0 4px 10px ${maleColor}28)`,
                      }}
                    >
                      <svg viewBox="0 0 96 112" className="h-28 w-28" aria-hidden="true">
                        {/* Subtle ambient circle backdrop */}
                        <circle cx="48" cy="56" r="44" fill="currentColor" opacity="0.10" />
                        {/* Peci / Kopyah */}
                        <path
                          d="M31 24c0-6.5 7.5-10.5 17-10.5s17 4 17 10.5v7.5H31V24z"
                          fill="currentColor"
                        />
                        <path
                          d="M31 28.5h34v3H31z"
                          fill="currentColor"
                          opacity="0.55"
                        />
                        {/* Head */}
                        <circle cx="48" cy="43.5" r="13.5" fill="currentColor" />
                        {/* Shoulders / Koko Tunic */}
                        <path
                          d="M20 93c0-17 12.2-28.5 28-28.5S76 76 76 93v6H20v-6z"
                          fill="currentColor"
                        />
                        {/* Koko Collar Placket Detail */}
                        <path
                          d="M44 65l4 8 4-8v16h-8V65z"
                          fill={svgCutoutFill}
                          opacity="0.72"
                        />
                      </svg>
                    </div>

                    <p className="mt-1 text-xs font-semibold tracking-wide text-slate-600">
                      Putra (L)
                    </p>
                    <p className="mt-0.5 font-mono text-3xl font-bold text-slate-900 tabular-nums">
                      {compositionStats.maleCount}
                    </p>
                    <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums" style={{ color: maleColor }}>
                      {compositionStats.malePct}% siswa
                    </p>
                  </button>

                  {/* Putri: Ikon Besar + Jumlah di Bawah Ikon */}
                  <button
                    type="button"
                    onMouseEnter={() => setHoveredGender('P')}
                    onMouseLeave={() => setHoveredGender(null)}
                    onFocus={() => setHoveredGender('P')}
                    onBlur={() => setHoveredGender(null)}
                    className="no-hud group/gender flex flex-col items-center justify-center px-3 py-2 text-center transition-all duration-200"
                    style={{ opacity: hoveredGender === 'L' ? 0.45 : 1 }}
                  >
                    <div
                      className="relative flex h-32 w-32 items-center justify-center transition-transform duration-300 group-hover/gender:scale-105"
                      style={{
                        color: femaleColor,
                        filter:
                          hoveredGender === 'P'
                            ? `drop-shadow(0 8px 18px ${femaleColor}55)`
                            : `drop-shadow(0 4px 10px ${femaleColor}28)`,
                      }}
                    >
                      <svg viewBox="0 0 96 112" className="h-28 w-28" aria-hidden="true">
                        {/* Subtle ambient circle backdrop */}
                        <circle cx="48" cy="56" r="44" fill="currentColor" opacity="0.10" />
                        {/* Hijab / Khimar Outer Silhouette */}
                        <path
                          d="M48 13c-14.5 0-24.5 11-24.5 27.5 0 9.5 3.5 18 8.5 23.5h32c5-5.5 8.5-14 8.5-23.5C72.5 24 62.5 13 48 13z"
                          fill="currentColor"
                        />
                        {/* Face Opening */}
                        <circle
                          cx="48"
                          cy="40"
                          r="11"
                          fill={svgCutoutFill}
                          opacity="0.92"
                        />
                        {/* Flowing Khimar / Gamis Shoulders */}
                        <path
                          d="M19 93c0-17.5 12.5-29.5 29-29.5S77 75.5 77 93v6H19v-6z"
                          fill="currentColor"
                        />
                        {/* Subtle Layered Khimar Drape Line */}
                        <path
                          d="M32 63.5c5.5 7 10.8 10.5 16 10.5s10.5-3.5 16-10.5"
                          fill="none"
                          stroke={svgCutoutFill}
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          opacity="0.65"
                        />
                      </svg>
                    </div>

                    <p className="mt-1 text-xs font-semibold tracking-wide text-slate-600">
                      Putri (P)
                    </p>
                    <p className="mt-0.5 font-mono text-3xl font-bold text-slate-900 tabular-nums">
                      {compositionStats.femaleCount}
                    </p>
                    <p className="mt-0.5 font-mono text-xs font-semibold tabular-nums" style={{ color: femaleColor }}>
                      {compositionStats.femalePct}% siswa
                    </p>
                  </button>
                </div>
              )}
            </div>

            {compositionStats.total > 0 && (
              <div className="mt-4 border-t border-[#e6dcc6]/70 pt-3">
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-200/70 dark:bg-white/10">
                  <div
                    className="h-full transition-all duration-500"
                    style={{
                      width: `${compositionStats.malePct}%`,
                      backgroundColor: maleColor,
                      opacity: hoveredGender === 'P' ? 0.35 : 1,
                    }}
                  />
                  <div
                    className="h-full transition-all duration-500"
                    style={{
                      width: `${compositionStats.femalePct}%`,
                      backgroundColor: femaleColor,
                      opacity: hoveredGender === 'L' ? 0.35 : 1,
                    }}
                  />
                </div>
                <p className="mt-2 font-mono text-[11px] text-slate-600 tabular-nums">
                  Proporsi Putra {compositionStats.maleCount} ({compositionStats.malePct}%) · Putri{' '}
                  {compositionStats.femaleCount} ({compositionStats.femalePct}%)
                </p>
              </div>
            )}
          </SpotlightCard>
        </div>

        {/* Bottom Analytics Row: Total Siswa per Tahun Ajaran (Vertical Arrow Bars) & Siswa Masuk per Tahun Ajaran (Line Chart) */}
        <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
          {/* Vertical Bar Chart dengan Anak Panah: Jumlah Total Siswa di Tahun Ajaran */}
          <SpotlightCard spotlightSize={440} className="flex flex-col justify-between p-5 lg:col-span-6">
            <div>
              <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Total Siswa per Tahun Ajaran
                  </h3>
                  <p className="text-xs text-slate-600">
                    Jumlah seluruh siswa terdaftar di tiap tahun ajaran
                  </p>
                </div>
                {hoveredYearBar ? (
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
                  <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                    {yearlyTotalStats.rows.length} tahun ajaran
                  </span>
                )}
              </div>

              {yearlyTotalStats.rows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#d9ceb4] p-6 text-center text-xs text-slate-600">
                  Belum ada data tahun ajaran terdaftar.
                </div>
              ) : (
                (() => {
                  const rows = yearlyTotalStats.rows;
                  const padL = 42;
                  const padR = 28;
                  const padT = 28;
                  const padB = 40;
                  const svgW = Math.max(540, padL + padR + rows.length * 86);
                  const svgH = 224;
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

                        {/* Horizontal Y-Axis Gridlines & Ticks */}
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
                              x={padL - 8}
                              y={tick.y + 3.5}
                              textAnchor="end"
                              fill="currentColor"
                              className="font-mono text-[10px] font-semibold text-slate-500"
                            >
                              {tick.val}
                            </text>
                          </g>
                        ))}

                        {/* Y-Axis Line with Upward Arrowhead */}
                        <line
                          x1={padL}
                          y1={baseY}
                          x2={padL}
                          y2={padT - 12}
                          stroke={arrowPalette.stroke}
                          strokeWidth="1.5"
                          markerEnd="url(#axisArrowUp)"
                        />

                        {/* X-Axis Baseline with Rightward Arrowhead */}
                        <line
                          x1={padL}
                          y1={baseY}
                          x2={svgW - padR + 10}
                          y2={baseY}
                          stroke={arrowPalette.stroke}
                          strokeWidth="1.5"
                          markerEnd="url(#axisArrowRight)"
                        />

                        {/* Vertical Arrow-Tipped Bars */}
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
                              {/* Invisible hit zone */}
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

                              {/* Numeric total above arrow tip */}
                              <text
                                x={cx}
                                y={Math.max(13, tipY - 7)}
                                textAnchor="middle"
                                fill="currentColor"
                                className={`font-mono text-[11px] font-bold ${
                                  isHovered || isWorking ? 'text-[#064e3b]' : 'text-slate-800'
                                }`}
                              >
                                {row.total}
                              </text>

                              {/* X-Axis Academic Year Label */}
                              <text
                                x={cx}
                                y={baseY + 17}
                                textAnchor="middle"
                                fill="currentColor"
                                className={`font-mono text-[10px] ${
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
                                  y={baseY + 30}
                                  textAnchor="middle"
                                  fill="currentColor"
                                  className="text-[9px] font-semibold text-slate-500"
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

            {yearlyTotalStats.rows.length > 0 && (
              <p className="mt-4 border-t border-[#e6dcc6]/70 pt-3 font-mono text-[11px] text-slate-600 tabular-nums">
                Puncak populasi:{' '}
                {(() => {
                  const peak = [...yearlyTotalStats.rows].sort((a, b) => b.total - a.total)[0];
                  return peak ? `${peak.year} (${peak.total} siswa)` : '-';
                })()}
              </p>
            )}
          </SpotlightCard>

          {/* Line Chart: Jumlah Siswa Masuk di Tiap Tahun Ajaran */}
          <SpotlightCard spotlightSize={440} className="flex flex-col justify-between p-5 lg:col-span-6">
            <div>
              <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Siswa Masuk per Tahun Ajaran
                  </h3>
                  <p className="text-xs text-slate-600">
                    Siswa baru
                  </p>
                </div>
                {hoveredIntakeYear ? (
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
                  <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                    Total {incomingPerYearStats.totalIntakeAllYears} siswa tercatat
                  </span>
                )}
              </div>

              {incomingPerYearStats.rows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#d9ceb4] p-6 text-center text-xs text-slate-600">
                  Belum ada data siswa masuk per tahun ajaran.
                </div>
              ) : (
                (() => {
                  const rows = incomingPerYearStats.rows;
                  const svgW = 540;
                  const svgH = 210;
                  const padL = 42;
                  const padR = 34;
                  const padT = 24;
                  const padB = 34;
                  const plotW = svgW - padL - padR;
                  const plotH = svgH - padT - padB;
                  const axisMax = incomingPerYearStats.axisMax;
                  const midTick = Math.round(axisMax / 2);

                  const points = rows.map((r, i) => {
                    const x =
                      rows.length === 1
                        ? padL + plotW / 2
                        : padL + (i / (rows.length - 1)) * plotW;
                    const y = padT + plotH - (r.total / axisMax) * plotH;
                    return { ...r, x, y };
                  });

                  const linePath = points
                    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
                    .join(' ');

                  const areaPath =
                    points.length > 0
                      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
                      : '';

                  const hoveredPt = hoveredIntakeYear
                    ? points.find((p) => p.year === hoveredIntakeYear)
                    : null;

                  return (
                    <div className="w-full overflow-x-auto">
                      <svg
                        viewBox={`0 0 ${svgW} ${svgH}`}
                        className="h-auto w-full min-w-[320px] select-none"
                        role="img"
                        aria-label="Grafik garis jumlah siswa masuk tiap tahun ajaran"
                      >
                        <defs>
                          <linearGradient id="intakeAreaGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={lineAccentColor} stopOpacity="0.28" />
                            <stop offset="100%" stopColor={lineAccentColor} stopOpacity="0.02" />
                          </linearGradient>
                        </defs>

                        {/* Horizontal Y-Axis Gridlines & Ticks */}
                        {[
                          { val: axisMax, y: padT, dashed: true },
                          { val: midTick, y: padT + plotH / 2, dashed: true },
                          { val: 0, y: padT + plotH, dashed: false },
                        ].map((tick) => (
                          <g key={tick.val}>
                            <line
                              x1={padL}
                              y1={tick.y}
                              x2={svgW - padR}
                              y2={tick.y}
                              stroke="currentColor"
                              strokeWidth="1"
                              strokeDasharray={tick.dashed ? '4 4' : undefined}
                              className={
                                tick.dashed
                                  ? 'text-slate-300/75 dark:text-white/15'
                                  : 'text-slate-300 dark:text-white/25'
                              }
                            />
                            <text
                              x={padL - 8}
                              y={tick.y + 3.5}
                              textAnchor="end"
                              fill="currentColor"
                              className="font-mono text-[10px] font-semibold text-slate-500"
                            >
                              {tick.val}
                            </text>
                          </g>
                        ))}

                        {/* Area Fill */}
                        {points.length > 1 && (
                          <path d={areaPath} fill="url(#intakeAreaGrad)" />
                        )}

                        {/* Connecting Line */}
                        {points.length > 1 && (
                          <path
                            d={linePath}
                            fill="none"
                            stroke={lineAccentColor}
                            strokeWidth="2.75"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}

                        {/* Active Hover Vertical Guide */}
                        {hoveredPt && (
                          <line
                            x1={hoveredPt.x}
                            y1={padT}
                            x2={hoveredPt.x}
                            y2={padT + plotH}
                            stroke={lineAccentColor}
                            strokeWidth="1"
                            strokeDasharray="3 3"
                            opacity="0.6"
                          />
                        )}

                        {/* Nodes, Value Labels, X-Axis Labels, and Hover Zones */}
                        {points.map((pt, i) => {
                          const isHovered = hoveredIntakeYear === pt.year;
                          const isWorking = pt.year === workingYear;
                          const hitLeft =
                            i === 0 ? padL - 14 : (points[i - 1].x + pt.x) / 2;
                          const hitRight =
                            i === points.length - 1
                              ? svgW - padR + 14
                              : (pt.x + points[i + 1].x) / 2;
                          const hitWidth = Math.max(8, hitRight - hitLeft);

                          return (
                            <g
                              key={pt.year}
                              className="cursor-pointer"
                              onMouseEnter={() => setHoveredIntakeYear(pt.year)}
                              onMouseLeave={() => setHoveredIntakeYear(null)}
                            >
                              {/* Invisible hit column for easy hover */}
                              <rect
                                x={hitLeft}
                                y={padT - 12}
                                width={hitWidth}
                                height={plotH + 40}
                                fill="transparent"
                              />

                              {/* Outer Halo when hovered */}
                              {isHovered && (
                                <circle
                                  cx={pt.x}
                                  cy={pt.y}
                                  r="9"
                                  fill={lineAccentColor}
                                  opacity="0.22"
                                />
                              )}

                              {/* Data Point Circle */}
                              <circle
                                cx={pt.x}
                                cy={pt.y}
                                r={isHovered ? 5.5 : 4.2}
                                fill={svgCutoutFill}
                                stroke={lineAccentColor}
                                strokeWidth="2.5"
                              />

                              {/* Value Label Above Point */}
                              <text
                                x={pt.x}
                                y={Math.max(12, pt.y - 10)}
                                textAnchor="middle"
                                fill="currentColor"
                                className={`font-mono text-[11px] font-bold ${
                                  isHovered ? 'text-[#064e3b]' : 'text-slate-800'
                                }`}
                              >
                                {pt.total}
                              </text>

                              {/* X-Axis Academic Year Label */}
                              <text
                                x={pt.x}
                                y={padT + plotH + 18}
                                textAnchor="middle"
                                fill="currentColor"
                                className={`font-mono text-[10px] ${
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
                      </svg>
                    </div>
                  );
                })()
              )}
            </div>

            {incomingPerYearStats.rows.length > 0 && (
              <p className="mt-4 border-t border-[#e6dcc6]/70 pt-3 font-mono text-[11px] text-slate-600 tabular-nums">
                Masuk tahun {workingYear}:{' '}
                {incomingPerYearStats.rows.find((r) => r.year === workingYear)?.total ?? 0}{' '}
                siswa baru
              </p>
            )}
          </SpotlightCard>
        </div>
      </div>
    </div>
  );
};
