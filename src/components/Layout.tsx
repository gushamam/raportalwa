import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Globe,
  GraduationCap,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  RefreshCw,
  School,
  Search,
  Settings,
  UserCheck,
  Users,
  UserCog,
  X,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import type { AcademicYear, AppPage, PublicUser, SchoolSettings, UserRole } from '../types';
import { formatLinkHost, isSafeHttpUrl } from '../utils/links';
import { TabContentReveal } from './TabContentReveal';
import { ThemeSwitcher } from './ThemeSwitcher';

interface NavItem {
  id: AppPage;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
  group: 'Utama' | 'Penilaian & Rapor' | 'Sistem';
}

export const NAV_ITEMS: NavItem[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    icon: LayoutDashboard,
    roles: ['ADMIN', 'WALI_KELAS', 'GURU', 'KEPALA_SEKOLAH', 'PUBLIK'],
    group: 'Utama',
  },
  {
    id: 'students',
    label: 'Data Siswa',
    icon: Users,
    roles: ['ADMIN', 'WALI_KELAS', 'GURU', 'KEPALA_SEKOLAH', 'PUBLIK'],
    group: 'Utama',
  },
  {
    id: 'teachers',
    label: 'Data Guru',
    icon: UserCheck,
    roles: ['ADMIN', 'WALI_KELAS', 'GURU', 'KEPALA_SEKOLAH', 'PUBLIK'],
    group: 'Utama',
  },
  {
    id: 'classes',
    label: 'Data Kelas',
    icon: School,
    roles: ['ADMIN', 'WALI_KELAS', 'GURU', 'KEPALA_SEKOLAH'],
    group: 'Utama',
  },
  {
    id: 'subjects',
    label: 'Mata Pelajaran',
    icon: BookOpen,
    roles: ['ADMIN', 'WALI_KELAS', 'GURU', 'KEPALA_SEKOLAH'],
    group: 'Utama',
  },
  {
    id: 'academic-years',
    label: 'Tahun Ajaran & Kenaikan',
    icon: CalendarRange,
    roles: ['ADMIN', 'WALI_KELAS'],
    group: 'Utama',
  },
  {
    id: 'grading',
    label: 'Penilaian',
    icon: ClipboardCheck,
    roles: ['ADMIN', 'WALI_KELAS', 'GURU'],
    group: 'Penilaian & Rapor',
  },
  {
    id: 'extracurricular',
    label: 'Ekstra & Catatan Guru',
    icon: Award,
    roles: ['ADMIN', 'WALI_KELAS', 'GURU'],
    group: 'Penilaian & Rapor',
  },
  {
    id: 'report-sem1',
    label: 'Rapor Semester 1',
    icon: FileText,
    roles: ['ADMIN', 'WALI_KELAS', 'KEPALA_SEKOLAH'],
    group: 'Penilaian & Rapor',
  },
  {
    id: 'report-sem2',
    label: 'Rapor Semester 2',
    icon: GraduationCap,
    roles: ['ADMIN', 'WALI_KELAS', 'KEPALA_SEKOLAH'],
    group: 'Penilaian & Rapor',
  },
  {
    id: 'recap',
    label: 'Rekapitulasi',
    icon: FileSpreadsheet,
    roles: ['ADMIN', 'WALI_KELAS', 'GURU', 'KEPALA_SEKOLAH'],
    group: 'Penilaian & Rapor',
  },
  {
    id: 'settings',
    label: 'Pengaturan',
    icon: Settings,
    roles: ['ADMIN'],
    group: 'Sistem',
  },
  {
    id: 'users',
    label: 'Pengguna & Audit Log',
    icon: UserCog,
    roles: ['ADMIN'],
    group: 'Sistem',
  },
];

interface HeaderSearchConfig {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

interface LayoutProps {
  user: PublicUser;
  settings: SchoolSettings;
  academicYears: AcademicYear[];
  workingYear: string;
  onChangeWorkingYear: (yr: string) => void;
  activePage: AppPage;
  onNavigate: (page: AppPage) => void;
  onRefreshFromServer?: () => void;
  refreshing?: boolean;
  onLogout: () => void;
  headerSearch?: HeaderSearchConfig;
  children: React.ReactNode;
}

const SIDEBAR_COLLAPSED_KEY = 'erapor_sidebar_collapsed';

export const Layout: React.FC<LayoutProps> = ({
  user,
  settings,
  academicYears,
  workingYear,
  onChangeWorkingYear,
  activePage,
  onNavigate,
  onRefreshFromServer,
  refreshing = false,
  onLogout,
  headerSearch,
  children,
}) => {
  const { theme } = useTheme();
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [linksMenuOpen, setLinksMenuOpen] = useState(false);
  const [headerHidden, setHeaderHidden] = useState(false);
  const linksMenuRef = useRef<HTMLDivElement | null>(null);
  const lastScrollYRef = useRef(0);

  useEffect(() => {
    setHeaderHidden(false);
  }, [activePage]);

  useEffect(() => {
    const handleScroll = () => {
      const currentY = Math.max(window.scrollY || document.documentElement.scrollTop || 0, 0);
      const lastY = lastScrollYRef.current;

      if (currentY <= 32) {
        setHeaderHidden(false);
      } else if (currentY > 56 && currentY > lastY + 4) {
        setHeaderHidden(true);
        setLinksMenuOpen(false);
      } else if (currentY < lastY - 6) {
        setHeaderHidden(false);
      }

      lastScrollYRef.current = currentY;
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(collapsed));
    } catch {
      // ignore
    }
  }, [collapsed]);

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
      (Array.isArray(settings.SUPPORT_LINKS) ? settings.SUPPORT_LINKS : []).filter(
        (item) => String(item?.label || '').trim() && isSafeHttpUrl(String(item?.url || ''))
      ),
    [settings.SUPPORT_LINKS]
  );

  const allowedItems = NAV_ITEMS.filter((item) => item.roles.includes(user.ROLE));
  const groups: Array<'Utama' | 'Penilaian & Rapor' | 'Sistem'> = [
    'Utama',
    'Penilaian & Rapor',
    'Sistem',
  ];

  const currentTitle =
    activePage === 'dashboard'
      ? 'Informasi TMI ALWA'
      : NAV_ITEMS.find((i) => i.id === activePage)?.label || 'Dashboard';

  const roleLabel: Record<UserRole, string> = {
    ADMIN: 'Administrator',
    WALI_KELAS: 'Wali Kelas',
    GURU: 'Guru Mapel',
    KEPALA_SEKOLAH: 'Kepala Sekolah',
    PUBLIK: 'Publik (Hanya Lihat)',
  };

  // Theme-specific sidebar & header tokens
  const isClassic = theme === 'classic';
  const isLumina = theme === 'emerald-lumina';

  const sidebarShellClass =
    theme === 'midnight-astral'
      ? 'border-r border-amber-400/30 bg-gradient-to-b from-[#1f1306]/95 via-[#180f04]/92 to-[#100902]/96 shadow-[4px_0_32px_rgba(245,158,11,0.12)] backdrop-blur-2xl'
      : theme === 'emerald-cyber'
      ? 'border-r border-emerald-400/30 bg-gradient-to-b from-[#04241b]/90 via-[#031c15]/88 to-[#02120e]/94 shadow-[4px_0_30px_rgba(16,185,129,0.16)] backdrop-blur-2xl'
      : isLumina
      ? 'border-[1.5px] border-white/95 bg-gradient-to-b from-white/95 via-[#f6fcfa]/92 to-[#edf8f5]/90 shadow-[16px_24px_48px_rgba(4,47,40,0.24),inset_6px_6px_14px_rgba(255,255,255,0.98),inset_-5px_-5px_14px_rgba(13,148,136,0.10)] backdrop-blur-[30px] lg:my-3 lg:ml-3 lg:h-[calc(100vh-1.5rem)] lg:rounded-[28px]'
      : 'border-r border-white/10 bg-[#063828]';

  const navDividerBorder =
    theme === 'midnight-astral'
      ? 'border-amber-400/25'
      : theme === 'emerald-cyber'
      ? 'border-emerald-400/25'
      : isLumina
      ? 'border-[#0F766E]/15'
      : 'border-white/10';

  const navButtonActive =
    theme === 'midnight-astral'
      ? 'border-amber-300/80 bg-gradient-to-r from-amber-400/95 to-yellow-400/90 font-bold text-[#1c1003] shadow-[0_6px_22px_rgba(245,158,11,0.34)]'
      : theme === 'emerald-cyber'
      ? 'border-emerald-300/80 bg-gradient-to-r from-emerald-400/95 to-teal-300/90 font-bold text-[#022c22] shadow-[0_6px_22px_rgba(52,211,153,0.30)]'
      : isLumina
      ? 'rounded-[18px] border-teal-300/50 bg-gradient-to-br from-[#0D9488] via-[#0F766E] to-[#064E3B] font-bold text-white shadow-[0_10px_22px_rgba(6,78,59,0.28),inset_2px_3px_6px_rgba(255,255,255,0.38),inset_-3px_-4px_8px_rgba(4,47,36,0.32)]'
      : 'border-transparent bg-[#C28B1E] font-bold text-[#12211A] shadow-[0_2px_8px_rgba(0,0,0,0.30)]';

  const navButtonIdle =
    theme === 'midnight-astral'
      ? 'border-amber-400/20 bg-white/[0.04] text-amber-50/90 hover:translate-x-1 hover:bg-amber-400/10 hover:text-white hover:shadow-[0_4px_16px_rgba(245,158,11,0.18)]'
      : theme === 'emerald-cyber'
      ? 'border-emerald-400/20 bg-white/[0.04] text-emerald-50/90 hover:translate-x-1 hover:bg-emerald-400/10 hover:text-white hover:shadow-[0_4px_16px_rgba(52,211,153,0.18)]'
      : isLumina
      ? 'rounded-[18px] border-[#0F766E]/12 bg-white/86 text-[#062923] font-semibold shadow-[4px_6px_14px_rgba(6,78,59,0.06),inset_3px_3px_6px_rgba(255,255,255,0.96),inset_-2px_-2px_6px_rgba(13,148,136,0.07)] hover:translate-x-1 hover:border-[#0F766E]/35 hover:bg-white hover:text-[#042f24] hover:shadow-[6px_10px_20px_rgba(6,78,59,0.12),inset_3px_3px_7px_rgba(255,255,255,0.98),inset_-2px_-2px_6px_rgba(13,148,136,0.09)] active:scale-[0.98]'
      : 'border-transparent bg-transparent text-white/70 hover:bg-white/10 hover:text-white';

  const headerShellClass =
    theme === 'midnight-astral'
      ? 'border-b border-amber-400/35 shadow-[0_4px_24px_rgba(17,11,4,0.50)]'
      : theme === 'emerald-cyber'
      ? 'border-b border-emerald-400/35 shadow-[0_4px_24px_rgba(2,18,14,0.42)]'
      : isLumina
      ? 'border-[1.5px] border-white/95 shadow-[0_14px_34px_rgba(4,47,40,0.20)] lg:mx-4 lg:mt-3 lg:rounded-[24px]'
      : 'border-b border-[#DED7C8] bg-[#FCFAF6]';

  const itemIndexMap = useMemo(() => {
    const map = new Map<AppPage, string>();
    allowedItems.forEach((item, idx) => {
      map.set(item.id, `[${String(idx + 1).padStart(2, '0')}]`);
    });
    return map;
  }, [allowedItems]);

  const renderClassicRail = () => (
    <div className="flex h-full flex-col items-center py-3 gap-3">
      {/* Rail Brand Emblem */}
      <button
        type="button"
        onClick={() => onNavigate('dashboard')}
        title={`Informasi TMI ALWA · ${settings.SCHOOL_LEVEL}`}
        className="flex h-[38px] w-[38px] shrink-0 cursor-pointer items-center justify-center rounded-lg bg-[#C28B1E] text-sm font-bold tracking-tight text-white shadow-[0_4px_10px_rgba(0,0,0,0.25)] transition-transform duration-150 hover:scale-105"
      >
        TMI
      </button>

      {/* Rail Nav Icons */}
      <nav
        aria-label="Navigasi Utama"
        className="flex w-full flex-1 flex-col items-center gap-1.5 overflow-y-auto px-2 py-1"
      >
        {groups.map((group, gIdx) => {
          const items = allowedItems.filter((i) => i.group === group);
          if (items.length === 0) return null;
          return (
            <React.Fragment key={group}>
              {gIdx > 0 && <div className="my-1 h-px w-6 shrink-0 bg-white/15" />}
              {items.map((item) => {
                const Icon = item.icon;
                const active = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onNavigate(item.id)}
                    title={item.label}
                    aria-label={item.label}
                    className={`flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-all duration-150 ${
                      active
                        ? 'bg-[#C28B1E] text-[#12211A] shadow-[0_2px_8px_rgba(0,0,0,0.30)]'
                        : 'text-white/65 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Icon className="h-[18px] w-[18px]" />
                  </button>
                );
              })}
            </React.Fragment>
          );
        })}
      </nav>

      {/* Bottom Logout Button */}
      <div className="pt-1">
        <button
          type="button"
          onClick={onLogout}
          title="Keluar"
          aria-label="Keluar"
          className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/12 bg-white/[0.06] text-white/75 transition-colors hover:border-red-400/60 hover:bg-red-500/25 hover:text-white"
        >
          <LogOut className="h-[18px] w-[18px]" />
        </button>
      </div>
    </div>
  );

  const renderNavContent = (isMobile = false) => (
    <div className="relative flex h-full flex-col overflow-hidden">
      {/* Subtle atmospheric sheen for non-classic themes */}
      {!isClassic && (
        <>
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute -top-20 -left-16 h-56 w-56 rounded-full blur-3xl ${
              theme === 'midnight-astral'
                ? 'bg-amber-400/15'
                : theme === 'emerald-cyber'
                ? 'bg-emerald-400/20'
                : 'bg-[#0F766E]/10'
            }`}
          />
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute bottom-10 -right-16 h-48 w-48 rounded-full blur-3xl ${
              theme === 'midnight-astral'
                ? 'bg-amber-600/20'
                : theme === 'emerald-cyber'
                ? 'bg-teal-300/15'
                : 'bg-[#D4AF37]/15'
            }`}
          />
        </>
      )}

      {/* Brand header */}
      <div
        className={`relative flex items-center justify-between border-b ${navDividerBorder} ${
          isLumina ? 'bg-white/65 backdrop-blur-md' : isClassic ? 'bg-[#04281D]/60' : 'bg-white/[0.04] backdrop-blur-md'
        } px-4 py-3.5`}
      >
        {(!collapsed || isMobile) && (
          <div className="flex min-w-0 items-center gap-2.5">
            {isClassic && (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#C28B1E] text-xs font-bold text-white shadow-xs">
                TMI
              </div>
            )}
            <div className="min-w-0">
              <p
                className={`truncate text-sm font-extrabold tracking-tight ${
                  isLumina ? 'text-[#042F2E]' : 'text-white'
                }`}
              >
                Menu Navigasi
              </p>
              <p
                className={`font-mono text-[11px] font-semibold uppercase tracking-wider ${
                  theme === 'midnight-astral'
                    ? 'text-amber-300'
                    : theme === 'emerald-cyber'
                    ? 'text-emerald-300'
                    : isLumina
                    ? 'text-[#0F766E]'
                    : 'text-[#FDE68A]'
                }`}
              >
                {settings.SCHOOL_LEVEL} · ALWA
              </p>
            </div>
          </div>
        )}
        {!isMobile ? (
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-all duration-200 ease-out hover:scale-105 active:scale-95 ${
              theme === 'midnight-astral'
                ? 'border-amber-400/45 bg-white/[0.08] text-white hover:border-amber-300 hover:bg-white/[0.18]'
                : theme === 'emerald-cyber'
                ? 'border-emerald-400/45 bg-white/[0.08] text-white hover:border-emerald-300 hover:bg-white/[0.18]'
                : isLumina
                ? 'border-[#0F766E]/20 bg-white/80 text-[#064E3B] hover:border-[#0F766E]/45 hover:bg-white'
                : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
            }`}
            title={collapsed ? 'Perlebar sidebar' : 'Ciutkan sidebar'}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-all duration-200 ${
              isLumina
                ? 'border-[#0F766E]/20 bg-white/80 text-[#064E3B]'
                : 'border-white/25 bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Nav Groups */}
      <nav className="relative flex-1 space-y-4 overflow-y-auto px-3 py-3.5">
        {groups.map((group) => {
          const items = allowedItems.filter((i) => i.group === group);
          if (items.length === 0) return null;
          return (
            <div key={group}>
              {(!collapsed || isMobile) && (
                <p
                  className={`mb-1.5 px-2.5 text-[11px] font-bold tracking-[0.12em] uppercase ${
                    theme === 'midnight-astral'
                      ? 'text-amber-200/75'
                      : theme === 'emerald-cyber'
                      ? 'text-emerald-200/70'
                      : isLumina
                      ? 'text-[#064E3B]'
                      : 'text-[#C28B1E]/90'
                  }`}
                >
                  {group}
                </p>
              )}
              <div className="space-y-1">
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = activePage === item.id;
                  const indexCode = itemIndexMap.get(item.id) || '';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onNavigate(item.id);
                        setMobileOpen(false);
                      }}
                      title={collapsed && !isMobile ? item.label : undefined}
                      className={`group flex w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-sm font-semibold transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                        active ? navButtonActive : navButtonIdle
                      } ${collapsed && !isMobile ? 'justify-center px-0' : ''}`}
                    >
                      <Icon
                        className={`h-[17px] w-[17px] shrink-0 transition-transform duration-200 ease-out ${
                          active
                            ? theme === 'midnight-astral'
                              ? 'scale-105 text-[#1c1003]'
                              : theme === 'emerald-cyber'
                              ? 'scale-105 text-[#022c22]'
                              : isLumina
                              ? 'scale-105 text-white'
                              : 'text-[#12211A]'
                            : theme === 'midnight-astral'
                            ? 'text-amber-200/85 group-hover:scale-110 group-hover:text-amber-300'
                            : theme === 'emerald-cyber'
                            ? 'text-emerald-200/85 group-hover:scale-110 group-hover:text-emerald-300'
                            : isLumina
                            ? 'text-[#0F766E]/80 group-hover:scale-110 group-hover:text-[#064E3B]'
                            : 'text-white/75 group-hover:text-white'
                        }`}
                      />
                      {(!collapsed || isMobile) && (
                        <span className="flex min-w-0 flex-1 items-center gap-2">
                          <span
                            className={`font-mono text-[11px] tabular-nums ${
                              active
                                ? isLumina
                                  ? 'text-white/80'
                                  : isClassic
                                  ? 'text-[#12211A]/75'
                                  : 'opacity-70'
                                : 'opacity-65'
                            }`}
                          >
                            {indexCode}
                          </span>
                          <span className="truncate leading-snug">{item.label}</span>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Footer Logout */}
      <div
        className={`relative border-t ${navDividerBorder} ${
          isLumina ? 'bg-white/65 backdrop-blur-md' : isClassic ? 'bg-[#04281D]/60' : 'bg-white/[0.03] backdrop-blur-md'
        } p-3`}
      >
        <button
          type="button"
          onClick={onLogout}
          title={collapsed && !isMobile ? 'Keluar' : undefined}
          className={`group flex w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-sm font-semibold transition-all duration-200 ease-out ${
            theme === 'midnight-astral'
              ? 'border-amber-400/25 bg-white/[0.06] text-amber-50/90 hover:border-red-300/80 hover:bg-red-500/25 hover:text-white'
              : theme === 'emerald-cyber'
              ? 'border-emerald-400/25 bg-white/[0.06] text-emerald-50/90 hover:border-red-300/80 hover:bg-red-500/25 hover:text-white'
              : isLumina
              ? 'rounded-[16px] border-red-300/70 bg-white/90 text-[#062923] hover:border-red-400 hover:bg-red-50 hover:text-red-700'
              : 'border-white/15 bg-white/[0.08] text-white/95 hover:border-red-300/60 hover:bg-red-500/25 hover:text-white'
          } ${collapsed && !isMobile ? 'justify-center px-0' : ''}`}
        >
          <LogOut className="h-[17px] w-[17px] shrink-0 transition-transform duration-200 group-hover:scale-105" />
          {(!collapsed || isMobile) && <span>Keluar</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div
      className={`relative flex min-h-screen ${
        isLumina ? 'bg-[#0D9488]' : 'bg-[#F4F1EA]'
      } text-[#1B2421] print:block print:min-h-0 print:bg-white`}
    >
      {/* Global Ambient Glow / Hijau Toska + 8% Islamic Pattern Backdrop for alternate themes */}
      {theme !== 'classic' && activePage !== 'dashboard' && (
        <div
          aria-hidden="true"
          className="no-print pointer-events-none fixed inset-0 z-0"
          style={{
            background:
              theme === 'midnight-astral'
                ? 'radial-gradient(ellipse 75% 45% at 85% 5%, rgba(245, 158, 11, 0.16), transparent 58%), radial-gradient(ellipse 60% 45% at 15% 92%, rgba(217, 119, 6, 0.14), transparent 55%)'
                : theme === 'emerald-cyber'
                ? 'radial-gradient(ellipse 75% 45% at 85% 5%, rgba(52, 211, 153, 0.14), transparent 58%), radial-gradient(ellipse 60% 45% at 15% 92%, rgba(45, 212, 191, 0.10), transparent 55%)'
                : 'radial-gradient(ellipse 72% 52% at 85% 8%, rgba(94, 234, 212, 0.34), transparent 62%), radial-gradient(ellipse 62% 50% at 14% 90%, rgba(212, 175, 55, 0.20), transparent 58%), linear-gradient(135deg, #0D9488 0%, #14B8A6 46%, #0F766E 100%)',
          }}
        />
      )}

      {isLumina && activePage !== 'dashboard' && (
        <svg
          aria-hidden="true"
          className="no-print pointer-events-none fixed inset-0 z-0 h-full w-full opacity-[0.08]"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern id="lumina-global-lattice" width="84" height="84" patternUnits="userSpaceOnUse">
              <path
                d="M42 0 L52 32 L84 42 L52 52 L42 84 L32 52 L0 42 L32 32 Z"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="1.15"
              />
              <circle cx="42" cy="42" r="14" fill="none" stroke="#FDE68A" strokeWidth="0.95" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#lumina-global-lattice)" />
        </svg>
      )}

      {/* Desktop Sidebar (Collapsible/Expandable in all themes) */}
      <aside
        className={`no-print sticky top-0 z-30 hidden h-screen shrink-0 transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] lg:block ${sidebarShellClass} ${
          collapsed
            ? isClassic
              ? 'w-16'
              : isLumina
              ? 'w-[78px]'
              : 'w-[74px]'
            : isLumina
            ? 'w-[310px]'
            : isClassic
            ? 'w-[268px]'
            : 'w-[280px]'
        }`}
      >
        {/* Small edge toggle button to minimize / maximize sidebar */}
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          title={collapsed ? 'Perluas sidebar' : 'Perkecil sidebar'}
          aria-label={collapsed ? 'Perluas sidebar' : 'Perkecil sidebar'}
          className={`absolute -right-3 top-[68px] z-40 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border shadow-md transition-all duration-150 hover:scale-110 ${
            theme === 'midnight-astral'
              ? 'border-amber-400/70 bg-[#1f1306] text-amber-200 hover:bg-amber-500 hover:text-[#1c1003]'
              : theme === 'emerald-cyber'
              ? 'border-emerald-400/70 bg-[#04241b] text-emerald-200 hover:bg-emerald-400 hover:text-[#022c22]'
              : isLumina
              ? 'border-[#0F766E]/35 bg-white text-[#0F766E] hover:bg-[#0F766E] hover:text-white'
              : 'border-[#C28B1E]/80 bg-[#063828] text-[#FDE68A] hover:bg-[#C28B1E] hover:text-[#12211A]'
          }`}
        >
          {collapsed ? (
            <ChevronRight className="h-3.5 w-3.5" />
          ) : (
            <ChevronLeft className="h-3.5 w-3.5" />
          )}
        </button>

        {isClassic && collapsed ? renderClassicRail() : renderNavContent(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs transition-opacity duration-200"
            onClick={() => setMobileOpen(false)}
          />
          <aside
            className={`relative z-10 h-full w-72 max-w-[88vw] transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${sidebarShellClass}`}
          >
            {renderNavContent(true)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="relative z-10 flex min-w-0 flex-1 flex-col print:block">
        {/* Sticky Top Navigation Header */}
        <header
          className={`no-print sticky top-0 z-30 transition-all duration-300 ${
            headerHidden && !mobileOpen && !linksMenuOpen
              ? '-translate-y-[calc(100%+1.5rem)] opacity-0 pointer-events-none'
              : 'translate-y-0 opacity-100'
          } ${headerShellClass}`}
        >
          {!isClassic && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-[inherit]"
            >
              <div
                className="absolute inset-0 bg-cover bg-no-repeat"
                style={{
                  backgroundImage:
                    "url('/assets/aistudio/Latar_Masjid_Islami_Bernuansa_Emas_dan_Hijau_4cad5e0e.png')",
                  backgroundPosition: 'center 42%',
                  filter:
                    theme === 'midnight-astral' || theme === 'emerald-cyber'
                      ? 'contrast(1.18) saturate(1.24) brightness(0.92)'
                      : 'contrast(1.16) saturate(1.24) brightness(0.98)',
                }}
              />
              <div
                className="absolute inset-0"
                style={{
                  background:
                    theme === 'midnight-astral'
                      ? 'linear-gradient(90deg, rgba(22,13,4,0.80) 0%, rgba(22,13,4,0.50) 26%, rgba(22,13,4,0.18) 52%, rgba(22,13,4,0.32) 74%, rgba(22,13,4,0.78) 100%)'
                      : theme === 'emerald-cyber'
                      ? 'linear-gradient(90deg, rgba(3,25,20,0.80) 0%, rgba(3,25,20,0.48) 26%, rgba(3,25,20,0.16) 52%, rgba(3,25,20,0.30) 74%, rgba(3,25,20,0.78) 100%)'
                      : 'linear-gradient(90deg, rgba(255,255,255,0.76) 0%, rgba(247,252,250,0.46) 26%, rgba(247,252,250,0.08) 52%, rgba(247,252,250,0.24) 74%, rgba(255,255,255,0.74) 100%)',
                }}
              />
            </div>
          )}

          <div className="relative z-10 flex min-h-[60px] flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 md:gap-3 md:px-6 xl:flex-nowrap">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-[#DED7C8] bg-white text-[#1B2421] lg:hidden"
                aria-label="Buka menu"
              >
                <Menu className="h-5 w-5" />
              </button>

              <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                <h1 className="truncate text-[25px] font-bold leading-tight tracking-tight text-[#1B2421]">
                  {currentTitle}
                </h1>
                {!headerSearch && settings.SCHOOL_NAME && (
                  <span
                    className="font-arabic hidden truncate text-lg font-bold text-[#0A5C43] sm:inline"
                    dir="rtl"
                  >
                    {settings.SCHOOL_NAME}
                  </span>
                )}
                {!headerSearch && (
                  <span className="hidden rounded border border-[#DED7C8] bg-[#F4F1EA] px-2.5 py-0.5 font-mono text-xs font-semibold text-[#53625C] sm:inline-flex">
                    TA {workingYear} · Sem {settings.ACTIVE_SEMESTER} ({settings.ACTIVE_SEMESTER === 1 ? 'Ganjil' : 'Genap'})
                  </span>
                )}
              </div>
            </div>

            {headerSearch && (
              <div className="relative order-last w-full md:order-none md:w-auto md:max-w-xs md:flex-1 lg:max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#53625C]" />
                <input
                  type="search"
                  value={headerSearch.value}
                  onChange={(e) => headerSearch.onChange(e.target.value)}
                  placeholder={headerSearch.placeholder || 'Cari...'}
                  aria-label={headerSearch.placeholder || 'Cari data'}
                  className="h-10 w-full rounded-lg border border-[#DED7C8] bg-white py-2 pl-9 pr-9 text-[15px] text-[#1B2421] placeholder:text-[#53625C]/75 focus:border-[#0A5C43] focus:outline-none"
                />
                {headerSearch.value && (
                  <button
                    type="button"
                    onClick={() => headerSearch.onChange('')}
                    aria-label="Hapus pencarian"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#53625C] hover:bg-[#ECE6DA] hover:text-[#1B2421]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}

            <div className="flex shrink-0 items-center gap-2">
              {/* Working Academic Year Switcher */}
              <div className="flex items-center gap-1.5">
                <span className="hidden text-sm font-semibold text-[#53625C] md:inline">
                  Tahun Kerja:
                </span>
                <select
                  value={workingYear}
                  onChange={(e) => onChangeWorkingYear(e.target.value)}
                  aria-label="Pilih Tahun Ajaran Kerja"
                  className="h-10 cursor-pointer rounded-md border border-[#DED7C8] bg-white px-3 font-mono text-sm font-semibold text-[#1B2421] transition-colors focus:border-[#0A5C43] focus:outline-none"
                >
                  {academicYears.map((yr) => (
                    <option key={yr.YEAR_ID} value={yr.YEAR_NAME}>
                      {yr.YEAR_NAME} {yr.IS_ACTIVE ? '(Aktif)' : '(Arsip)'}
                    </option>
                  ))}
                </select>
              </div>

              {onRefreshFromServer && (
                <button
                  type="button"
                  onClick={onRefreshFromServer}
                  disabled={refreshing}
                  title="Ambil data terbaru langsung dari server Firestore"
                  className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[#DED7C8] bg-white px-3 text-sm font-semibold text-[#1B2421] transition-colors hover:bg-[#ECE6DA]/60 disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/20 dark:hover:bg-white/10"
                >
                  <RefreshCw className={`h-4 w-4 shrink-0 ${refreshing ? 'animate-spin' : ''}`} />
                  <span className="hidden xl:inline">{refreshing ? 'Memuat...' : 'Segarkan'}</span>
                </button>
              )}

              {/* Support Links Dropdown */}
              <div ref={linksMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setLinksMenuOpen((prev) => !prev)}
                  aria-expanded={linksMenuOpen}
                  aria-haspopup="menu"
                  title="Link Pendukung"
                  className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border border-[#0A5C43]/30 bg-[#E8F3EE] px-3 text-sm font-bold text-[#0A5C43] transition-colors hover:bg-[#d8ebe2] dark:border-emerald-400/40 dark:bg-white/10 dark:hover:bg-white/15"
                >
                  <Link2 className="h-4 w-4 shrink-0" />
                  <span>Link</span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 transition-transform duration-200 ${
                      linksMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {linksMenuOpen && (
                  <div
                    role="menu"
                    className="search-dropdown-popover absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-[#DED7C8] shadow-xl"
                  >
                    <div className="border-b border-[#DED7C8] px-4 py-2.5">
                      <p className="text-xs font-bold text-[#1B2421]">Link Pendukung</p>
                      <p className="text-[11px] text-[#53625C]">
                        Website &amp; aplikasi pendukung sekolah
                      </p>
                    </div>

                    {supportLinks.length === 0 ? (
                      <div className="px-4 py-5 text-center">
                        <Globe className="mx-auto h-6 w-6 text-slate-400" />
                        <p className="mt-1.5 text-xs font-semibold text-slate-700">
                          Belum ada link pendukung
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#53625C]">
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
                            className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#0A5C43] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#074532]"
                          >
                            <span>Kelola di Pengaturan</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="max-h-80 divide-y divide-[#ECE6DA] overflow-y-auto py-1">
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
                              <p className="truncate text-xs font-bold text-[#1B2421]">
                                {item.label}
                              </p>
                              <p className="truncate font-mono text-[11px] text-[#0A5C43]">
                                {formatLinkHost(item.url)}
                              </p>
                              {item.description && (
                                <p className="mt-0.5 line-clamp-2 text-[11px] text-[#53625C]">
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

              {/* Profile & Role */}
              <div className="flex shrink-0 items-center border-l border-[#DED7C8] pl-3 text-right">
                <div className="hidden sm:block">
                  <p className="max-w-[180px] truncate text-sm font-bold leading-tight text-[#1B2421]">
                    {user.NAME}
                  </p>
                  <p className="text-xs font-semibold leading-tight text-[#0A5C43]">
                    {roleLabel[user.ROLE]}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </header>

        {workingYear !== settings.ACTIVE_YEAR && (
          <div className="no-print flex items-center gap-2 border-b border-amber-300 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-900 md:px-6">
            <Eye className="h-4 w-4 shrink-0 text-amber-700" />
            <span>
              Mode Arsip (Hanya Lihat) — Tahun Ajaran <span className="font-mono">{workingYear}</span> tidak aktif. Semua perubahan data dikunci; aktifkan kembali tahun ajaran jika ingin mengubah data.
            </span>
          </div>
        )}

        {/* Page Content with Cyber-Clip & Data-Stream Reveal (Cyber/Astral) or smooth fade */}
        <main className="flex-1 p-4 md:p-6 print:p-0">
          <TabContentReveal activeKey={activePage} isPageRoot>
            {children}
          </TabContentReveal>
        </main>
      </div>

      {/* Floating Simplified Theme Switcher (Bottom-Right Corner) */}
      <div className="no-print fixed right-4 bottom-4 z-40">
        <ThemeSwitcher variant="floating" />
      </div>
    </div>
  );
};
