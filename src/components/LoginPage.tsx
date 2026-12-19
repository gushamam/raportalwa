import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpenCheck,
  Check,
  Cloud,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  LogIn,
  LogOut,
  QrCode,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  FIREBASE_PROJECT_ID,
  signInPublicAccess,
  signInWithAdminAuthenticator,
  signInWithGoogle,
  signInWithStaffPassword,
  signOutGoogle,
} from '../firebase';
import { apiFetch } from '../utils/api';

import { useTheme } from '../context/ThemeContext';
import { DynamicTabs } from './DynamicTabs';
import { MosqueBackdrop } from './MosqueBackdrop';
import { SpotlightCard } from './SpotlightCard';
import { MotionSpeedButton } from './MotionSpeedButton';
import { ScanlineSpeedButton } from './ScanlineSpeedButton';
import { TabContentReveal } from './TabContentReveal';
import { ThemeSwitcher } from './ThemeSwitcher';

export interface LoginSyncInfo {
  ok?: boolean;
  synced?: boolean;
  action?: 'push' | 'pull' | 'verified' | 'skipped';
  updated?: boolean;
  sheetName?: string;
  error?: string;
}

interface LoginPageProps {
  schoolName: string;
  activeYear: string;
  unauthorizedEmail?: string;
  unauthorizedReason?: string;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

interface AdminTotpStatusResponse {
  configured: boolean;
  source: 'env' | 'claimed' | 'none';
  accountEmail: string;
  issuer: string;
}

interface AdminTotpInitResponse {
  accountEmail: string;
  issuer: string;
  secretBase32: string;
  otpauthUri: string;
  qrDataUrl: string;
}

interface AdminTotpVerifyResponse {
  ok: boolean;
  adminEmail: string;
  authEmail: string;
  authCredential: string;
  secretToPersist?: string;
}

export const LoginPage: React.FC<LoginPageProps> = ({
  schoolName,
  activeYear,
  unauthorizedEmail,
  unauthorizedReason,
  onToast,
}) => {
  const { theme } = useTheme();
  const [loginMode, setLoginMode] = useState<'admin' | 'google' | 'password'>('admin');
  const [totpStatus, setTotpStatus] = useState<AdminTotpStatusResponse | null>(null);
  const [totpStatusLoading, setTotpStatusLoading] = useState(true);
  const [totpCode, setTotpCode] = useState('');
  const [totpError, setTotpError] = useState<string | null>(null);
  const [setupData, setSetupData] = useState<AdminTotpInitResponse | null>(null);
  const [setupLoading, setSetupLoading] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordConfigNotice, setPasswordConfigNotice] = useState(false);
  const [googleAuthError, setGoogleAuthError] = useState<{ code: string; message: string } | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [loading, setLoading] = useState(false);

  const currentHostname = typeof window !== 'undefined' ? window.location.hostname : '';
  const firebaseAuthSettingsUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`;

  const loadTotpStatus = async () => {
    setTotpStatusLoading(true);
    try {
      const status = await apiFetch<AdminTotpStatusResponse>('/api/admin-auth/status');
      setTotpStatus(status);
      if (status.configured) {
        setSetupData(null);
      } else {
        try {
          const data = await apiFetch<AdminTotpInitResponse>('/api/admin-auth/init-setup', {
            method: 'POST',
          });
          setSetupData(data);
        } catch {
          // fallback: user can click the manual generate QR button
        }
      }
    } catch {
      setTotpStatus({
        configured: true,
        source: 'env',
        accountEmail: BOOTSTRAP_ADMIN_EMAIL,
        issuer: 'eRapor Al-Ihsan',
      });
    } finally {
      setTotpStatusLoading(false);
    }
  };

  useEffect(() => {
    void loadTotpStatus();
  }, []);

  const extractGoogleAuthError = (err: unknown, fallbackMessage: string) => {
    const rawCode = String((err as { code?: unknown })?.code || '').trim();
    const message = err instanceof Error ? err.message : fallbackMessage;
    const matchedCode = rawCode || message.match(/(auth\/[a-z0-9-]+)/i)?.[1] || '';
    return { code: matchedCode.toLowerCase(), message };
  };

  const formatGoogleErrorToast = (code: string, message: string) => {
    if (code === 'auth/unauthorized-domain' || message.includes('unauthorized-domain')) {
      return `Domain "${currentHostname || 'saat ini'}" belum ditambahkan ke Authorized domains di Firebase Console.`;
    }
    if (code === 'auth/popup-blocked' || message.includes('popup-blocked')) {
      return 'Popup login Google diblokir oleh browser. Izinkan pop-up untuk situs ini lalu coba lagi.';
    }
    if (code === 'auth/operation-not-allowed' || message.includes('operation-not-allowed')) {
      return 'Login Google belum diaktifkan di Firebase Console (Authentication → Sign-in method).';
    }
    return message;
  };

  const handleCopyDomain = async () => {
    if (!currentHostname) return;
    try {
      await navigator.clipboard.writeText(currentHostname);
      setCopiedDomain(true);
      onToast('success', `Domain ${currentHostname} disalin.`);
      window.setTimeout(() => setCopiedDomain(false), 2000);
    } catch {
      onToast('info', `Salin manual domain: ${currentHostname}`);
    }
  };

  const handleCopySecret = async (secret: string) => {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret);
      setCopiedSecret(true);
      onToast('success', 'Kode secret Google Authenticator disalin.');
      window.setTimeout(() => setCopiedSecret(false), 2000);
    } catch {
      onToast('info', `Salin manual secret: ${secret}`);
    }
  };

  const handleInitTotpSetup = async () => {
    setSetupLoading(true);
    setTotpError(null);
    try {
      const data = await apiFetch<AdminTotpInitResponse>('/api/admin-auth/init-setup', {
        method: 'POST',
      });
      setSetupData(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat QR Code Google Authenticator';
      setTotpError(msg);
      onToast('error', msg);
      await loadTotpStatus();
    } finally {
      setSetupLoading(false);
    }
  };

  const handleAdminTotpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = totpCode.replace(/\D/g, '').trim();
    if (cleanCode.length !== 6) {
      setTotpError('Masukkan 6 digit kode dari aplikasi Google Authenticator.');
      onToast('error', 'Masukkan 6 digit kode Google Authenticator.');
      return;
    }

    setLoading(true);
    setTotpError(null);
    setPasswordConfigNotice(false);
    setGoogleAuthError(null);

    try {
      const isSetupConfirm = Boolean(totpStatus && !totpStatus.configured);
      const endpoint = isSetupConfirm
        ? '/api/admin-auth/confirm-setup'
        : '/api/admin-auth/verify-totp';
      const verified = await apiFetch<AdminTotpVerifyResponse>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ code: cleanCode, mode: 'login' }),
      });
      await signInWithAdminAuthenticator(verified.authEmail, verified.authCredential);
      onToast(
        'success',
        isSetupConfirm
          ? `Google Authenticator (${verified.adminEmail}) berhasil diaktifkan!`
          : `Berhasil masuk sebagai Admin (${verified.adminEmail}).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memverifikasi kode Google Authenticator';
      setTotpError(msg);
      onToast('error', msg);
      if (msg.includes('sudah diaktifkan')) {
        await loadTotpStatus();
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setPasswordConfigNotice(false);
    setGoogleAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const parsed = extractGoogleAuthError(err, 'Gagal masuk dengan Google');
      if (parsed.code !== 'auth/popup-closed-by-user' && !parsed.message.includes('popup-closed-by-user')) {
        setGoogleAuthError(parsed);
        onToast('error', formatGoogleErrorToast(parsed.code, parsed.message));
      }
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      onToast('error', 'Masukkan password Guru atau Wali Kelas.');
      return;
    }
    setLoading(true);
    setPasswordConfigNotice(false);
    setGoogleAuthError(null);
    try {
      await signInWithStaffPassword(password);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk dengan password';
      if (msg.includes('operation-not-allowed')) {
        setPasswordConfigNotice(true);
        onToast(
          'error',
          'Login Email/Password belum diaktifkan oleh Admin di Firebase Console.'
        );
      } else {
        onToast('error', msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handlePublicSignIn = async () => {
    setLoading(true);
    setPasswordConfigNotice(false);
    setGoogleAuthError(null);
    try {
      await signInPublicAccess();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk ke mode Publik';
      if (msg.includes('operation-not-allowed')) {
        setPasswordConfigNotice(true);
        onToast(
          'error',
          'Akses Publik memerlukan metode Anonymous atau Email/Password diaktifkan di Firebase Console.'
        );
      } else {
        onToast('error', msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSwitchAccount = async () => {
    setLoading(true);
    setGoogleAuthError(null);
    try {
      await signOutGoogle();
      await signInWithGoogle();
    } catch (err) {
      const parsed = extractGoogleAuthError(err, 'Gagal mengganti akun Google');
      if (parsed.code !== 'auth/popup-closed-by-user' && !parsed.message.includes('popup-closed-by-user')) {
        setGoogleAuthError(parsed);
        onToast('error', formatGoogleErrorToast(parsed.code, parsed.message));
      }
    } finally {
      setLoading(false);
    }
  };

  const renderGoogleAuthErrorBanner = () => {
    if (!googleAuthError) return null;
    const { code, message } = googleAuthError;
    const isUnauthorizedDomain =
      code === 'auth/unauthorized-domain' || message.includes('unauthorized-domain');
    const isPopupBlocked =
      code === 'auth/popup-blocked' ||
      code === 'auth/cancelled-popup-request' ||
      message.includes('popup-blocked');
    const isOperationNotAllowed =
      code === 'auth/operation-not-allowed' || message.includes('operation-not-allowed');
    const isNetworkError =
      code === 'auth/network-request-failed' || message.includes('network-request-failed');

    return (
      <div className="rounded-xl border border-rose-300 bg-rose-50/95 p-3.5 text-xs leading-relaxed text-rose-950">
        <div className="flex items-start gap-2.5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
          <div className="min-w-0 flex-1 space-y-2">
            {isUnauthorizedDomain ? (
              <>
                <p className="font-bold">Domain Publikasi Belum Diizinkan di Firebase</p>
                <p>
                  Firebase memblokir login Google pada domain baru sampai domain ini didaftarkan di{' '}
                  <strong>Authentication → Settings → Authorized domains</strong> (project{' '}
                  <span className="font-mono font-semibold">{FIREBASE_PROJECT_ID}</span>).
                </p>
                {currentHostname && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5">
                    <span className="truncate font-mono text-[11px] font-semibold text-slate-900">
                      {currentHostname}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyDomain()}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      {copiedDomain ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-600" />
                          <span>Tersalin</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Salin Domain</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
                <a
                  href={firebaseAuthSettingsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-semibold text-rose-800 underline underline-offset-2 hover:text-rose-950"
                >
                  <span>Buka Pengaturan Authorized Domains di Firebase Console</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </>
            ) : isPopupBlocked ? (
              <>
                <p className="font-bold">Popup Login Google Diblokir Browser</p>
                <p>
                  Aktifkan izin <strong>Pop-up &amp; pengalihan (Pop-ups and redirects)</strong> untuk situs ini di pengaturan browser Anda, lalu klik tombol masuk lagi.
                </p>
              </>
            ) : isOperationNotAllowed ? (
              <>
                <p className="font-bold">Provider Google Sign-In Belum Aktif</p>
                <p>
                  Aktifkan metode login <strong>Google</strong> di Firebase Console (project{' '}
                  <span className="font-mono font-semibold">{FIREBASE_PROJECT_ID}</span> → Authentication → Sign-in method).
                </p>
              </>
            ) : isNetworkError ? (
              <>
                <p className="font-bold">Koneksi ke Layanan Login Google Terganggu</p>
                <p>
                  Periksa koneksi internet atau nonaktifkan sementara pemblokir iklan/pelacak yang menahan domain{' '}
                  <span className="font-mono">firebaseapp.com</span> dan <span className="font-mono">googleapis.com</span>.
                </p>
              </>
            ) : (
              <>
                <p className="font-bold">Login Google Gagal</p>
                <p className="break-words">{message}</p>
              </>
            )}
          </div>
        </div>
      </div>
    );
  };

  const isClassic = theme === 'classic';

  const headerGradient =
    theme === 'midnight-astral'
      ? 'linear-gradient(145deg, #451a03 0%, #78350f 55%, #271203 100%)'
      : theme === 'emerald-cyber'
      ? 'linear-gradient(145deg, #064e3b 0%, #043226 55%, #021a14 100%)'
      : theme === 'emerald-lumina'
      ? 'linear-gradient(145deg, #064E3B 0%, #0F766E 65%, #115E59 100%)'
      : '#063828';

  const backdropScrim =
    theme === 'midnight-astral'
      ? 'linear-gradient(135deg, rgba(17,11,4,0.68) 0%, rgba(28,16,3,0.52) 50%, rgba(17,11,4,0.72) 100%)'
      : theme === 'emerald-cyber'
      ? 'linear-gradient(135deg, rgba(3,18,14,0.68) 0%, rgba(4,44,34,0.50) 50%, rgba(2,18,14,0.72) 100%)'
      : 'linear-gradient(135deg, rgba(13,148,136,0.22) 0%, rgba(255,255,255,0.10) 50%, rgba(6,78,59,0.26) 100%)';

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#F4F1EA] p-4">
      {isClassic ? (
        <MosqueBackdrop />
      ) : (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-0 bg-cover bg-center bg-no-repeat"
            style={{
              backgroundImage:
                "url('/assets/aistudio/Latar_Masjid_Islami_Bernuansa_Emas_dan_Hijau_4cad5e0e.png')",
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-0"
            style={{ background: backdropScrim }}
          />
        </>
      )}

      {/* Top-right Theme Switcher & Speed Controls */}
      <div className="fixed top-4 right-4 z-30 flex items-center gap-1.5">
        <ScanlineSpeedButton />
        <MotionSpeedButton />
        <ThemeSwitcher variant="compact" />
      </div>

      <SpotlightCard
        spotlightSize={520}
        className="relative z-10 w-full max-w-lg border-[#DED7C8] bg-white shadow-sm"
      >
        <div
          className={`border-b px-7 py-6 text-center text-white ${
            isClassic ? 'border-[#042419]' : 'border-[#d4af37]/40'
          }`}
          style={{ background: headerGradient }}
        >
          <div
            className={`mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl border ${
              isClassic
                ? 'border-[#C28B1E]/60 bg-[#C28B1E] text-white shadow-sm'
                : 'border-[#d4af37]/60 bg-white/10 text-[#eab308]'
            }`}
          >
            <BookOpenCheck className="h-6 w-6" />
          </div>
          {schoolName && (
            <p
              className={`font-arabic text-2xl font-bold leading-relaxed ${
                isClassic ? 'text-white' : 'text-[#eab308]'
              }`}
              dir="rtl"
            >
              {schoolName}
            </p>
          )}
          <h1 className="mt-1 text-lg font-bold tracking-tight">Informasi TMI ALWA</h1>
          <p className="mt-1 text-xs text-emerald-100/80">
            Tahun Ajaran Aktif: <span className="font-mono font-semibold text-white">{activeYear || '2026/2027'}</span>
          </p>
        </div>

        <div className="space-y-5 p-7">
          {unauthorizedReason ? (
            <>
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs leading-relaxed text-amber-950">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <div>
                    <p className="font-bold">Akses Akun Belum Diizinkan</p>
                    <p className="mt-1">{unauthorizedReason}</p>
                    {unauthorizedEmail && (
                      <p className="mt-1 font-mono text-[11px] text-amber-800">
                        Akun aktif: {unauthorizedEmail}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {renderGoogleAuthErrorBanner()}

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleSwitchAccount}
                  className="flex w-full items-center justify-center gap-2.5 rounded-lg bg-[#0A5C43] py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#074532] disabled:opacity-60"
                >
                  <LogIn className="h-4 w-4" />
                  <span>{loading ? 'Memproses...' : 'Ganti Akun Google'}</span>
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void signOutGoogle()}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#DED7C8] bg-white py-2.5 text-xs font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Keluar dari Akun Ini</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex justify-center">
                <DynamicTabs
                  layoutId="login-mode-tabs"
                  value={loginMode}
                  onChange={(m) => {
                    setLoginMode(m);
                    setPasswordConfigNotice(false);
                    setGoogleAuthError(null);
                    setTotpError(null);
                    if (m === 'admin') {
                      void loadTotpStatus();
                    }
                  }}
                  className="grid w-full grid-cols-3"
                  tabs={[
                    { id: 'admin', label: 'Admin • 2FA', icon: <ShieldCheck className="h-3.5 w-3.5" /> },
                    { id: 'google', label: 'Email Google', icon: <Cloud className="h-3.5 w-3.5" /> },
                    { id: 'password', label: 'Password Staf', icon: <KeyRound className="h-3.5 w-3.5" /> },
                  ]}
                />
              </div>

              <TabContentReveal activeKey={loginMode}>
                {loginMode === 'admin' ? (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-[#DED7C8] bg-[#FCFAF6] p-4 text-xs leading-relaxed text-[#1B2421]">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-bold text-[#0A5C43]">Login Admin — Google Authenticator</p>
                        <span className="rounded-md border border-[#0A5C43]/20 bg-[#E8F3EE] px-2 py-0.5 font-mono text-[10px] font-bold text-[#0A5C43]">
                          2FA TOTP
                        </span>
                      </div>
                      <p className="mt-1">
                        Role <strong>Admin</strong> menggunakan kode 6 digit{' '}
                        <strong>Google Authenticator</strong> untuk akun{' '}
                        <span className="font-mono font-semibold text-[#0A5C43]">
                          {totpStatus?.accountEmail || BOOTSTRAP_ADMIN_EMAIL}
                        </span>
                        .
                      </p>
                    </div>

                    {totpStatusLoading ? (
                      <div className="flex items-center justify-center gap-2 rounded-xl border border-[#DED7C8] bg-[#FCFAF6] py-6 text-xs text-[#53625C]">
                        <RefreshCw className="h-4 w-4 animate-spin text-[#0A5C43]" />
                        <span>Memeriksa status Google Authenticator...</span>
                      </div>
                    ) : totpStatus && !totpStatus.configured ? (
                      <div className="space-y-3.5 rounded-xl border border-[#EEDBB3] bg-[#FDF7E7] p-4 text-xs leading-relaxed text-[#1B2421]">
                        <p className="font-bold text-[#0A5C43]">
                          Aktivasi Pertama Google Authenticator
                        </p>
                        <p>
                          Secret Google Authenticator belum terpasang. Pindai QR Code di bawah menggunakan aplikasi{' '}
                          <strong>Google Authenticator</strong> agar akun{' '}
                          <span className="font-mono font-semibold">{totpStatus.accountEmail}</span> aktif.
                        </p>

                        {!setupData ? (
                          <button
                            type="button"
                            disabled={setupLoading}
                            onClick={() => void handleInitTotpSetup()}
                            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0A5C43] py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-[#074532] disabled:opacity-60"
                          >
                            <QrCode className="h-4 w-4" />
                            <span>
                              {setupLoading
                                ? 'Membuat QR Code...'
                                : 'Buat QR Code Google Authenticator'}
                            </span>
                          </button>
                        ) : (
                          <form onSubmit={handleAdminTotpSubmit} className="space-y-3.5">
                            <div className="flex flex-col items-center rounded-xl border border-[#DED7C8] bg-white p-3.5">
                              <img
                                src={setupData.qrDataUrl}
                                alt="QR Code Google Authenticator Admin"
                                className="h-44 w-44 rounded-lg border border-[#ECE6DA]"
                              />
                              <p className="mt-2 text-center font-mono text-[11px] font-semibold text-[#0A5C43]">
                                {setupData.issuer} ({setupData.accountEmail})
                              </p>
                            </div>

                            <div className="space-y-1.5">
                              <p className="text-[11px] font-semibold text-slate-700">
                                Kode Setup Manual (atau simpan sebagai Secret <code className="font-mono">ADMIN_TOTP_SECRET</code>):
                              </p>
                              <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-2.5 py-1.5">
                                <span className="truncate font-mono text-[11px] font-bold tracking-wider text-slate-900">
                                  {setupData.secretBase32}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void handleCopySecret(setupData.secretBase32)}
                                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                                >
                                  {copiedSecret ? (
                                    <>
                                      <Check className="h-3 w-3 text-emerald-600" />
                                      <span>Tersalin</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3 w-3" />
                                      <span>Salin</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>

                            {totpError && (
                              <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                                {totpError}
                              </div>
                            )}

                            <div>
                              <label className="mb-1.5 block text-xs font-semibold text-slate-800">
                                Masukkan Kode 6 Digit dari Google Authenticator
                              </label>
                              <input
                                type="text"
                                inputMode="numeric"
                                autoComplete="one-time-code"
                                maxLength={6}
                                value={totpCode}
                                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                                placeholder="000000"
                                className="w-full rounded-lg border border-[#DED7C8] bg-white py-2.5 text-center font-mono text-xl font-bold tracking-[0.4em] text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                              />
                            </div>

                            <button
                              type="submit"
                              disabled={loading || totpCode.length !== 6}
                              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0A5C43] py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#074532] disabled:opacity-60"
                            >
                              <ShieldCheck className="h-4 w-4" />
                              <span>{loading ? 'Mengaktifkan & Masuk...' : 'Aktifkan & Masuk sebagai Admin'}</span>
                            </button>
                          </form>
                        )}
                      </div>
                    ) : (
                      <form onSubmit={handleAdminTotpSubmit} className="space-y-4">
                        {totpError && (
                          <div className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-xs leading-relaxed text-rose-900">
                            {totpError}
                          </div>
                        )}

                        <div>
                          <label className="mb-1.5 block text-xs font-semibold text-[#1B2421]">
                            Kode 6 Digit Google Authenticator
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            maxLength={6}
                            value={totpCode}
                            onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            placeholder="000000"
                            className="w-full rounded-lg border border-[#DED7C8] bg-white py-3 text-center font-mono text-2xl font-bold tracking-[0.4em] text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                          />
                          <p className="mt-1.5 text-center text-[11px] text-[#53625C]">
                            Buka Google Authenticator di HP → lihat kode untuk{' '}
                            <span className="font-mono font-semibold text-[#1B2421]">
                              {totpStatus?.accountEmail || BOOTSTRAP_ADMIN_EMAIL}
                            </span>
                          </p>
                        </div>

                        <button
                          type="submit"
                          disabled={loading || totpCode.length !== 6}
                          className="flex w-full items-center justify-center gap-2.5 rounded-lg bg-[#0A5C43] py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#074532] disabled:opacity-60"
                        >
                          <ShieldCheck className="h-4 w-4" />
                          <span>{loading ? 'Memverifikasi Kode...' : 'Verifikasi & Masuk Admin'}</span>
                        </button>

                        <div className="space-y-2 rounded-xl border border-[#EEDBB3] bg-[#FDF7E7] p-3 text-xs leading-relaxed text-[#1B2421]">
                          <p className="font-bold text-[#0A5C43]">Belum scan QR Code ke HP?</p>
                          <p className="text-[11px] text-[#53625C]">
                            Demi keamanan, QR Code tidak ditampilkan di halaman login publik saat kunci sudah aktif. Login dulu dengan Email Google{' '}
                            <span className="font-mono font-semibold text-[#1B2421]">{totpStatus?.accountEmail || BOOTSTRAP_ADMIN_EMAIL}</span>{' '}
                            untuk memunculkan QR Code pendaftaran (atau lihat di menu <strong>Pengguna &amp; Audit → Authenticator Admin</strong> setelah masuk).
                          </p>
                          <button
                            type="button"
                            disabled={loading}
                            onClick={() => void handleGoogleSignIn()}
                            className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#0A5C43]/40 bg-white py-2 text-[11px] font-bold text-[#0A5C43] hover:bg-[#E8F3EE] disabled:opacity-60"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                            <span>Masuk via Email Google untuk Tampilkan QR Code</span>
                          </button>
                          {renderGoogleAuthErrorBanner()}
                        </div>
                      </form>
                    )}
                  </div>
                ) : loginMode === 'google' ? (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-[#DED7C8] bg-[#FCFAF6] p-4 text-xs leading-relaxed text-[#1B2421]">
                      <p className="font-bold text-[#0A5C43]">Login Email Google Aktif</p>
                      <p className="mt-1 text-[#53625C]">
                        <strong>Kepala Sekolah</strong> dan staf terdaftar masuk menggunakan akun Google aktif. Jika masuk dengan email Admin, sistem tetap meminta kode{' '}
                        <strong>Google Authenticator</strong> (dan QR Code pendaftaran dapat dibuka di layar verifikasi).
                      </p>
                    </div>

                    {renderGoogleAuthErrorBanner()}

                    <button
                      type="button"
                      disabled={loading}
                      onClick={handleGoogleSignIn}
                      className="flex w-full items-center justify-center gap-2.5 rounded-lg bg-[#0A5C43] py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#074532] disabled:opacity-60"
                    >
                      <LogIn className="h-4 w-4" />
                      <span>{loading ? 'Menghubungkan ke Google...' : 'Masuk dengan Google'}</span>
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handlePasswordSignIn} className="space-y-4">
                    <div className="rounded-xl border border-[#DED7C8] bg-[#FCFAF6] p-4 text-xs leading-relaxed text-[#1B2421]">
                      <p className="font-bold text-[#0A5C43]">Login Password Guru &amp; Wali Kelas</p>
                      <p className="mt-1 text-[#53625C]">
                        Masukkan password untuk role <strong>Guru</strong> atau <strong>Wali Kelas</strong>.
                      </p>
                    </div>

                    {passwordConfigNotice && (
                      <div className="rounded-xl border border-[#EEDBB3] bg-[#FDF7E7] p-3.5 text-xs leading-relaxed text-[#1B2421]">
                        <p className="font-bold">Provider Email/Password Belum Aktif</p>
                        <p className="mt-1">
                          Aktifkan metode <strong>Email/Password</strong> di Firebase Console (project{' '}
                          <span className="font-mono font-semibold">{FIREBASE_PROJECT_ID}</span> → Authentication → Sign-in method → Email/Password → Enable).
                        </p>
                      </div>
                    )}

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-[#1B2421]">
                        Password Akses (Guru / Wali Kelas)
                      </label>
                      <div className="relative">
                        <input
                          type={showPassword ? 'text' : 'password'}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Masukkan password..."
                          autoComplete="current-password"
                          className="w-full rounded-lg border border-[#DED7C8] bg-white py-2.5 pl-3.5 pr-10 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="no-hud absolute right-2.5 top-2.5 rounded p-0.5 text-[#53625C] hover:text-[#1B2421]"
                          title={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                        >
                          {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="flex w-full items-center justify-center gap-2.5 rounded-lg bg-[#0A5C43] py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#074532] disabled:opacity-60"
                    >
                      <KeyRound className="h-4 w-4" />
                      <span>{loading ? 'Memeriksa Password...' : 'Masuk dengan Password'}</span>
                    </button>
                  </form>
                )}
              </TabContentReveal>

              <div className="relative pt-1">
                <div className="flex items-center gap-3 pb-3">
                  <div className="h-px flex-1 bg-[#DED7C8]" />
                  <span className="text-[11px] font-medium text-[#53625C]">
                    atau akses tanpa email &amp; password
                  </span>
                  <div className="h-px flex-1 bg-[#DED7C8]" />
                </div>

                <button
                  type="button"
                  disabled={loading}
                  onClick={handlePublicSignIn}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#DED7C8] bg-[#FCFAF6] py-2.5 text-xs font-bold text-[#0A5C43] transition-colors hover:border-[#0A5C43]/40 hover:bg-[#E8F3EE] disabled:opacity-60"
                >
                  <Globe className="h-4 w-4 shrink-0" />
                  <span>{loading ? 'Membuka Akses Publik...' : 'Masuk sebagai Publik'}</span>
                </button>
                <p className="mt-1.5 text-center text-[11px] text-[#53625C]">
                  Hanya dapat melihat Dashboard, Siswa, dan Guru.
                </p>
              </div>
            </>
          )}

          <p className="text-center text-xs text-[#53625C]">
            Mendukung Multi-Role: Admin, Wali Kelas, Guru, Kepala Sekolah, Publik
          </p>
        </div>
      </SpotlightCard>
    </div>
  );
};
