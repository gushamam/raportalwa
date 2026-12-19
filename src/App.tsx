import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { LogOut } from 'lucide-react';
import { AdminTwoFactorGate } from './components/AdminTwoFactorGate';
import { Layout, NAV_ITEMS } from './components/Layout';
import { LoginPage } from './components/LoginPage';
import { MosqueBackdrop } from './components/MosqueBackdrop';
import { SetupWizard } from './components/SetupWizard';
import { ToastContainer, type ToastItem } from './components/ToastContainer';
import {
  ADMIN_AUTH_EMAIL,
  auth,
  FIREBASE_DATABASE_ID,
  FIREBASE_PROJECT_ID,
  signOutGoogle,
} from './firebase';
import { AcademicYearsPage } from './pages/AcademicYearsPage';
import { ClassesPage } from './pages/ClassesPage';
import { DashboardPage } from './pages/DashboardPage';
import { ExtracurricularNotesPage } from './pages/ExtracurricularNotesPage';
import { GradingPage } from './pages/GradingPage';
import { RecapPage } from './pages/RecapPage';
import { ReportCardPage } from './pages/ReportCardPage';
import { SettingsPage } from './pages/SettingsPage';
import { StudentsPage } from './pages/StudentsPage';
import { SubjectsPage } from './pages/SubjectsPage';
import { TeachersPage } from './pages/TeachersPage';
import { UsersAuditPage } from './pages/UsersAuditPage';
import {
  checkAppInitializedFromFirestore,
  consumeStaleQuotaFallbackNotice,
  fetchBootstrapFromFirestore,
  resetBootstrapCache,
  resolveCurrentUserAccess,
} from './services/firestoreApi';
import type { AppPage, ERaporDatabase, PublicUser } from './types';
import {
  apiFetch,
  extractReadableErrorMessage,
  getSheetsSyncBackup,
  isFirestoreQuotaExceededError,
  saveSheetsSyncBackup,
} from './utils/api';

export default function App() {
  const [checking, setChecking] = useState(true);
  const [initialized, setInitialized] = useState(false);
  const [statusMeta, setStatusMeta] = useState<{ schoolName: string; activeYear: string }>({
    schoolName: '',
    activeYear: '',
  });
  const [authUser, setAuthUser] = useState<PublicUser | null>(null);
  const [unauthorizedState, setUnauthorizedState] = useState<{ email: string; reason: string } | null>(null);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [db, setDb] = useState<Omit<ERaporDatabase, 'initialized'> | null>(null);
  const [activePage, setActivePage] = useState<AppPage>('dashboard');
  const [workingYear, setWorkingYear] = useState<string>('');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');
  const [verifiedGoogleAdminUid, setVerifiedGoogleAdminUid] = useState<string | null>(null);
  const restoringBackupRef = useRef(false);
  const bootstrapInFlightRef = useRef<Promise<Omit<ERaporDatabase, 'initialized'>> | null>(null);

  const pushToast = useCallback((type: ToastItem['type'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const safeMessage = extractReadableErrorMessage(message, 'Terjadi kesalahan.');
    setToasts((prev) => [...prev, { id, type, message: safeMessage }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const formatErrorText = (err: unknown): string => {
    return extractReadableErrorMessage(err, 'Terjadi kesalahan saat memuat data.');
  };

  const loadBootstrapData = useCallback(async (forceRefresh = false): Promise<Omit<ERaporDatabase, 'initialized'>> => {
    if (!forceRefresh && bootstrapInFlightRef.current) {
      return bootstrapInFlightRef.current;
    }

    const run = (async () => {
      setBootstrapError(null);
      const data = await fetchBootstrapFromFirestore(forceRefresh);
      const { user: u, ...rest } = data;

      if (rest.SETTINGS.APPS_SCRIPT_WEBHOOK_URL) {
        saveSheetsSyncBackup({
          schoolName: rest.SETTINGS.SCHOOL_NAME,
          webhookUrl: rest.SETTINGS.APPS_SCRIPT_WEBHOOK_URL,
          syncKey: rest.SETTINGS.APPS_SCRIPT_SYNC_KEY || '',
          autoSync: Boolean(rest.SETTINGS.GOOGLE_AUTO_SYNC),
        });
      } else if (u.ROLE === 'ADMIN' && !restoringBackupRef.current) {
        const backup = getSheetsSyncBackup();
        if (
          backup &&
          backup.webhookUrl &&
          backup.schoolName &&
          backup.schoolName === rest.SETTINGS.SCHOOL_NAME
        ) {
          restoringBackupRef.current = true;
          try {
            await apiFetch('/api/settings', {
              method: 'PUT',
              body: JSON.stringify({
                APPS_SCRIPT_WEBHOOK_URL: backup.webhookUrl,
                APPS_SCRIPT_SYNC_KEY: backup.syncKey,
                GOOGLE_AUTO_SYNC: backup.autoSync,
              }),
            });
            const refreshed = await fetchBootstrapFromFirestore();
            const { user: refreshedUser, ...refreshedRest } = refreshed;
            setUser(refreshedUser);
            setDb(refreshedRest);
            setStatusMeta({
              schoolName: refreshedRest.SETTINGS.SCHOOL_NAME,
              activeYear: refreshedRest.SETTINGS.ACTIVE_YEAR,
            });
            setWorkingYear((prev) =>
              prev && refreshedRest.ACADEMIC_YEARS.some((y) => y.YEAR_NAME === prev)
                ? prev
                : refreshedRest.SETTINGS.ACTIVE_YEAR
            );
            return refreshedRest;
          } catch {
            // ignore fallback restore error
          } finally {
            restoringBackupRef.current = false;
          }
        }
      }

      setUser(u);
      setDb(rest);
      setStatusMeta({
        schoolName: rest.SETTINGS.SCHOOL_NAME,
        activeYear: rest.SETTINGS.ACTIVE_YEAR,
      });
      setWorkingYear((prev) =>
        prev && rest.ACADEMIC_YEARS.some((y) => y.YEAR_NAME === prev)
          ? prev
          : rest.SETTINGS.ACTIVE_YEAR
      );
      if (consumeStaleQuotaFallbackNotice()) {
        pushToast('info', 'Kuota harian Firestore tercapai; menampilkan data dari cache lokal browser.');
      }
      return rest;
    })();

    bootstrapInFlightRef.current = run;
    try {
      return await run;
    } catch (err) {
      setBootstrapError(formatErrorText(err));
      throw err;
    } finally {
      bootstrapInFlightRef.current = null;
    }
  }, [pushToast]);

  const loadBootstrap = useCallback(async () => {
    await loadBootstrapData(false);
  }, [loadBootstrapData]);

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;
      if (!fbUser) {
        resetBootstrapCache();
        setVerifiedGoogleAdminUid(null);
        setAuthUser(null);
        setUnauthorizedState(null);
        setUser(null);
        setDb(null);
        setInitialized(false);
        setChecking(false);
        return;
      }

      setChecking(true);
      setBootstrapError(null);
      try {
        const access = await resolveCurrentUserAccess();
        if (!active) return;
        if (!access.authorized || !access.user) {
          setAuthUser(null);
          setUser(null);
          setDb(null);
          setUnauthorizedState({
            email: access.email,
            reason: access.reason || 'Email Google Anda belum terdaftar.',
          });
          setChecking(false);
          return;
        }

        setUnauthorizedState(null);
        setAuthUser(access.user);

        const status = await checkAppInitializedFromFirestore();
        if (!active) return;
        setInitialized(status.initialized);
        setStatusMeta({ schoolName: status.schoolName, activeYear: status.activeYear });

        if (status.initialized) {
          await loadBootstrapData();
        }
      } catch (err) {
        if (!active) return;
        const msg = formatErrorText(err);
        setBootstrapError(msg);
        if (!isFirestoreQuotaExceededError(err)) {
          pushToast('error', msg);
        }
      } finally {
        if (active) setChecking(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [loadBootstrapData, pushToast]);

  const authUserId = authUser?.USER_ID || '';

  useEffect(() => {
    if (!bootstrapError || !authUserId || !initialized) return;
    if (isFirestoreQuotaExceededError(bootstrapError)) return;
    const handleOnline = () => {
      void loadBootstrapData(true).catch(() => {});
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [authUserId, bootstrapError, initialized, loadBootstrapData]);

  const handleLogout = async () => {
    try {
      await signOutGoogle();
    } finally {
      resetBootstrapCache();
      setVerifiedGoogleAdminUid(null);
      setAuthUser(null);
      setUnauthorizedState(null);
      setUser(null);
      setDb(null);
      setStudentSearch('');
      setActivePage('dashboard');
    }
  };

  const handleNavigate = (page: AppPage) => {
    if (!user) return;
    const item = NAV_ITEMS.find((i) => i.id === page);
    if (item && !item.roles.includes(user.ROLE)) {
      pushToast('error', 'Role Anda tidak memiliki akses ke menu tersebut.');
      return;
    }
    setActivePage(page);
  };

  const handleManualRefresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await resolveCurrentUserAccess(true);
      await checkAppInitializedFromFirestore(true);
      await loadBootstrapData(true);
      if (consumeStaleQuotaFallbackNotice()) {
        pushToast('info', 'Kuota harian Firestore tercapai; menampilkan data cache lokal terbaru.');
      } else {
        pushToast('success', 'Data berhasil disegarkan dari server Firestore.');
      }
    } catch (err) {
      const msg = formatErrorText(err);
      if (isFirestoreQuotaExceededError(err)) {
        pushToast('error', 'Kuota baca harian Firestore habis; tetap menggunakan data cache lokal.');
      } else {
        pushToast('error', msg);
      }
    } finally {
      setRefreshing(false);
    }
  }, [loadBootstrapData, pushToast, refreshing]);

  if (checking) {
    return (
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#F4F1EA] p-4">
        <MosqueBackdrop />
        <div className="relative z-10 rounded-xl border border-[#DED7C8] bg-white px-8 py-6 text-center shadow-sm">
          <p className="font-arabic text-2xl font-bold text-[#0A5C43]" dir="rtl">
            نظام كشف الدرجات الإلكتروني
          </p>
          <p className="mt-1 text-sm font-medium text-[#53625C]">Menghubungkan ke Cloud Firebase...</p>
        </div>
      </div>
    );
  }

  const handleRetryBootstrap = async () => {
    if (!authUser) {
      window.location.reload();
      return;
    }
    setChecking(true);
    setBootstrapError(null);
    try {
      const status = await checkAppInitializedFromFirestore(true);
      setInitialized(status.initialized);
      setStatusMeta({ schoolName: status.schoolName, activeYear: status.activeYear });
      if (status.initialized) {
        await loadBootstrapData(true);
      }
    } catch (err) {
      setBootstrapError(formatErrorText(err));
    } finally {
      setChecking(false);
    }
  };

  if (bootstrapError && (!authUser || !initialized || !user || !db)) {
    const isQuota = isFirestoreQuotaExceededError(bootstrapError);
    return (
      <>
        <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#F4F1EA] p-4">
          <MosqueBackdrop />
          <div className="relative z-10 w-full max-w-md rounded-xl border border-[#DED7C8] bg-white px-8 py-6 text-center shadow-sm">
            <p className="font-arabic text-xl font-bold text-[#0A5C43]" dir="rtl">
              نظام كشف الدرجات الإلكتروني
            </p>
            <p className="mt-2 text-sm font-bold text-rose-700">
              {isQuota ? 'Kuota Harian Gratis Firestore Tercapai' : 'Gagal memuat data dari Firebase'}
            </p>
            <p className="mt-1.5 break-words rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {bootstrapError}
            </p>
            {isQuota && (
              <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-left text-xs leading-relaxed text-amber-900">
                <p>
                  Kuota baca/tulis harian gratis Firestore (50.000 read units/hari pada paket Spark / Enterprise edition) telah habis dan akan direset otomatis keesokan harinya pada tengah malam waktu Pasifik (midnight Pacific).
                </p>
                <p className="mt-2 flex flex-wrap gap-3">
                  <a
                    href="https://firebase.google.com/pricing#cloud-firestore"
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold underline"
                  >
                    Lihat Detail Kuota Spark
                  </a>
                  <a
                    href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${FIREBASE_DATABASE_ID}/data?openUpgradeDialog=true`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold underline"
                  >
                    Upgrade Database di Firebase Console
                  </a>
                </p>
              </div>
            )}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => void handleRetryBootstrap()}
                className="rounded-lg bg-[#0A5C43] px-4 py-2 text-xs font-semibold text-white hover:bg-[#074532]"
              >
                Muat Ulang Data
              </button>
              {authUser && (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DED7C8] bg-white px-4 py-2 text-xs font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Keluar</span>
                </button>
              )}
            </div>
          </div>
        </div>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  if (!authUser) {
    return (
      <>
        <LoginPage
          schoolName={statusMeta.schoolName}
          activeYear={statusMeta.activeYear}
          unauthorizedEmail={unauthorizedState?.email}
          unauthorizedReason={unauthorizedState?.reason}
          onToast={pushToast}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const fbEmailLower = String(auth.currentUser?.email || '').trim().toLowerCase();
  const requiresGoogleAdmin2fa =
    authUser.ROLE === 'ADMIN' &&
    Boolean(auth.currentUser) &&
    fbEmailLower !== ADMIN_AUTH_EMAIL &&
    verifiedGoogleAdminUid !== auth.currentUser?.uid;

  if (requiresGoogleAdmin2fa) {
    return (
      <>
        <AdminTwoFactorGate
          signedInEmail={authUser.EMAIL}
          onVerified={() => setVerifiedGoogleAdminUid(auth.currentUser?.uid || null)}
          onLogout={handleLogout}
          onToast={pushToast}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  if (!initialized) {
    if (authUser.ROLE !== 'ADMIN') {
      return (
        <>
          <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#F4F1EA] p-4">
            <MosqueBackdrop />
            <div className="relative z-10 w-full max-w-md rounded-xl border border-[#DED7C8] bg-white p-6 text-center shadow-sm">
              <p className="font-arabic text-2xl font-bold text-[#0A5C43]" dir="rtl">
                نظام كشف الدرجات الإلكتروني
              </p>
              <h2 className="mt-2 text-base font-bold text-[#1B2421]">Sistem Menunggu Setup Awal Admin</h2>
              <p className="mt-2 text-xs leading-relaxed text-[#53625C]">
                Database lembaga belum diinisialisasi. Silakan hubungi Administrator utama untuk menyelesaikan Setup Awal.
              </p>
              <button
                type="button"
                onClick={handleLogout}
                className="mt-5 inline-flex items-center gap-2 rounded-lg border border-[#DED7C8] bg-white px-4 py-2 text-xs font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Keluar ({authUser.ROLE === 'PUBLIK' ? 'Akses Publik' : authUser.EMAIL})</span>
              </button>
            </div>
          </div>
          <ToastContainer toasts={toasts} onDismiss={dismissToast} />
        </>
      );
    }

    return (
      <>
        <SetupWizard
          currentUser={authUser}
          onComplete={async () => {
            await loadBootstrapData();
            setInitialized(true);
          }}
          onToast={pushToast}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  if (!user || !db) {
    return (
      <>
        <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#F4F1EA] p-4">
          <MosqueBackdrop />
          <div className="relative z-10 w-full max-w-md rounded-xl border border-[#DED7C8] bg-white px-8 py-6 text-center shadow-sm">
            <p className="font-arabic text-xl font-bold text-[#0A5C43]" dir="rtl">
              نظام كشف الدرجات الإلكتروني
            </p>
            {bootstrapError ? (
              <>
                <p className="mt-2 text-sm font-bold text-rose-700">
                  {isFirestoreQuotaExceededError(bootstrapError)
                    ? 'Kuota Harian Gratis Firestore Tercapai'
                    : 'Gagal memuat data dari Firebase'}
                </p>
                <p className="mt-1.5 break-words rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {bootstrapError}
                </p>
                {isFirestoreQuotaExceededError(bootstrapError) && (
                  <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-left text-xs leading-relaxed text-amber-900">
                    <p>
                      Kuota baca/tulis harian gratis Firestore (50.000 read units/hari pada paket Spark / Enterprise edition) telah habis dan akan direset otomatis keesokan harinya pada tengah malam waktu Pasifik (midnight Pacific).
                    </p>
                    <p className="mt-2 flex flex-wrap gap-3">
                      <a
                        href="https://firebase.google.com/pricing#cloud-firestore"
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold underline"
                      >
                        Lihat Detail Kuota Spark
                      </a>
                      <a
                        href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${FIREBASE_DATABASE_ID}/data?openUpgradeDialog=true`}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold underline"
                      >
                        Upgrade Database di Firebase Console
                      </a>
                    </p>
                  </div>
                )}
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => void loadBootstrapData(true).catch(() => {})}
                    className="rounded-lg bg-[#0A5C43] px-4 py-2 text-xs font-semibold text-white hover:bg-[#074532]"
                  >
                    Muat Ulang Data
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#DED7C8] bg-white px-4 py-2 text-xs font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Keluar</span>
                  </button>
                </div>
              </>
            ) : (
              <p className="mt-2 text-sm font-medium text-slate-600">Menyiapkan data sekolah dari Firebase...</p>
            )}
          </div>
        </div>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const effectiveYear = workingYear || db.SETTINGS.ACTIVE_YEAR;

  return (
    <>
      <Layout
        user={user}
        settings={db.SETTINGS}
        academicYears={db.ACADEMIC_YEARS}
        workingYear={effectiveYear}
        onChangeWorkingYear={setWorkingYear}
        activePage={
          user.ROLE === 'PUBLIK' && !['dashboard', 'students', 'teachers'].includes(activePage)
            ? 'dashboard'
            : activePage
        }
        onNavigate={handleNavigate}
        onRefreshFromServer={() => void handleManualRefresh()}
        refreshing={refreshing}
        onLogout={handleLogout}
        headerSearch={
          activePage === 'students'
            ? {
                value: studentSearch,
                onChange: setStudentSearch,
                placeholder: 'Cari nama / NIS / NISN / NIK...',
              }
            : undefined
        }
      >
        {(activePage === 'dashboard' ||
          (user.ROLE === 'PUBLIK' && !['students', 'teachers'].includes(activePage))) && (
          <DashboardPage
            db={db}
            user={user}
            workingYear={effectiveYear}
            onNavigate={handleNavigate}
          />
        )}
        {activePage === 'students' && (
          <StudentsPage
            db={db}
            user={user}
            workingYear={effectiveYear}
            searchValue={studentSearch}
            onSearchChange={setStudentSearch}
            onRefresh={loadBootstrap}
            onToast={pushToast}
          />
        )}
        {activePage === 'teachers' && (
          <TeachersPage
            db={db}
            user={user}
            onRefresh={loadBootstrap}
            onToast={pushToast}
          />
        )}
        {activePage === 'classes' && user.ROLE !== 'PUBLIK' && (
          <ClassesPage
            db={db}
            user={user}
            workingYear={effectiveYear}
            onRefresh={loadBootstrap}
            onToast={pushToast}
          />
        )}
        {activePage === 'subjects' && user.ROLE !== 'PUBLIK' && (
          <SubjectsPage
            db={db}
            user={user}
            workingYear={effectiveYear}
            onRefresh={loadBootstrap}
            onToast={pushToast}
          />
        )}
        {activePage === 'academic-years' && (user.ROLE === 'ADMIN' || user.ROLE === 'WALI_KELAS') && (
          <AcademicYearsPage
            db={db}
            user={user}
            workingYear={effectiveYear}
            onWorkingYearChange={setWorkingYear}
            onRefresh={loadBootstrap}
            onToast={pushToast}
          />
        )}
        {activePage === 'grading' && ['ADMIN', 'WALI_KELAS', 'GURU'].includes(user.ROLE) && (
          <GradingPage
            db={db}
            user={user}
            workingYear={effectiveYear}
            onRefresh={loadBootstrap}
            onToast={pushToast}
          />
        )}
        {activePage === 'extracurricular' && ['ADMIN', 'WALI_KELAS', 'GURU'].includes(user.ROLE) && (
          <ExtracurricularNotesPage
            db={db}
            user={user}
            workingYear={effectiveYear}
            onRefresh={loadBootstrap}
            onToast={pushToast}
          />
        )}
        {activePage === 'report-sem1' && ['ADMIN', 'WALI_KELAS', 'KEPALA_SEKOLAH'].includes(user.ROLE) && (
          <ReportCardPage
            db={db}
            user={user}
            workingYear={effectiveYear}
            semester={1}
            onRefresh={loadBootstrap}
            onToast={pushToast}
          />
        )}
        {activePage === 'report-sem2' && ['ADMIN', 'WALI_KELAS', 'KEPALA_SEKOLAH'].includes(user.ROLE) && (
          <ReportCardPage
            db={db}
            user={user}
            workingYear={effectiveYear}
            semester={2}
            onRefresh={loadBootstrap}
            onToast={pushToast}
          />
        )}
        {activePage === 'recap' && user.ROLE !== 'PUBLIK' && (
          <RecapPage db={db} workingYear={effectiveYear} />
        )}
        {activePage === 'settings' && user.ROLE === 'ADMIN' && (
          <SettingsPage db={db} onRefresh={loadBootstrap} onToast={pushToast} />
        )}
        {activePage === 'users' && user.ROLE === 'ADMIN' && (
          <UsersAuditPage
            db={db}
            currentUser={user}
            onRefresh={loadBootstrap}
            onToast={pushToast}
          />
        )}
      </Layout>
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}
