import React, { useEffect, useState } from 'react';
import { Check, Copy, LogOut, QrCode, RefreshCw, ShieldCheck } from 'lucide-react';
import { BOOTSTRAP_ADMIN_EMAIL } from '../firebase';
import { apiFetch } from '../utils/api';
import { MosqueBackdrop } from './MosqueBackdrop';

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

interface AdminTwoFactorGateProps {
  signedInEmail: string;
  onVerified: () => void;
  onLogout: () => Promise<void> | void;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const AdminTwoFactorGate: React.FC<AdminTwoFactorGateProps> = ({
  signedInEmail,
  onVerified,
  onLogout,
  onToast,
}) => {
  const [status, setStatus] = useState<AdminTotpStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [setupData, setSetupData] = useState<AdminTotpInitResponse | null>(null);
  const [setupLoading, setSetupLoading] = useState(false);
  const [qrData, setQrData] = useState<{
    qrDataUrl: string;
    accountEmail: string;
    issuer: string;
    secretBase32: string;
  } | null>(null);
  const [qrLoading, setQrLoading] = useState(false);
  const [showQrPanel, setShowQrPanel] = useState(false);
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  const loadStatus = async () => {
    setLoadingStatus(true);
    try {
      const res = await apiFetch<AdminTotpStatusResponse>('/api/admin-auth/status');
      setStatus(res);
      if (res.configured) {
        setSetupData(null);
      }
    } catch {
      setStatus({
        configured: true,
        source: 'env',
        accountEmail: BOOTSTRAP_ADMIN_EMAIL,
        issuer: 'eRapor Al-Ihsan',
      });
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  const handleInitSetup = async () => {
    setSetupLoading(true);
    setError(null);
    try {
      const res = await apiFetch<AdminTotpInitResponse>('/api/admin-auth/init-setup', {
        method: 'POST',
      });
      setSetupData(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat QR Google Authenticator';
      setError(msg);
      onToast('error', msg);
      await loadStatus();
    } finally {
      setSetupLoading(false);
    }
  };

  const handleToggleQrPanel = async () => {
    if (showQrPanel) {
      setShowQrPanel(false);
      return;
    }
    if (qrData) {
      setShowQrPanel(true);
      return;
    }
    setQrLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        configured: boolean;
        accountEmail: string;
        issuer: string;
        qrDataUrl?: string;
        secretBase32?: string;
      }>('/api/admin-auth/qr');
      if (!res.configured || !res.qrDataUrl) {
        onToast('info', 'QR Code belum aktif di server. Gunakan tombol Buat QR Code.');
        await loadStatus();
        return;
      }
      setQrData({
        qrDataUrl: res.qrDataUrl,
        accountEmail: res.accountEmail,
        issuer: res.issuer,
        secretBase32: res.secretBase32 || '',
      });
      setShowQrPanel(true);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal memuat QR Code Google Authenticator';
      setError(msg);
      onToast('error', msg);
    } finally {
      setQrLoading(false);
    }
  };

  const handleCopySecret = async (secret: string) => {
    try {
      await navigator.clipboard.writeText(secret);
      setCopiedSecret(true);
      onToast('success', 'Kode secret disalin.');
      window.setTimeout(() => setCopiedSecret(false), 2000);
    } catch {
      onToast('info', `Salin manual secret: ${secret}`);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = code.replace(/\D/g, '').trim();
    if (cleanCode.length !== 6) {
      setError('Masukkan 6 digit kode Google Authenticator.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const isSetupConfirm = Boolean(status && !status.configured);
      if (isSetupConfirm) {
        await apiFetch('/api/admin-auth/confirm-setup', {
          method: 'POST',
          body: JSON.stringify({ code: cleanCode }),
        });
        onToast('success', 'Google Authenticator Admin berhasil diaktifkan.');
      } else {
        await apiFetch('/api/admin-auth/verify-totp', {
          method: 'POST',
          body: JSON.stringify({ code: cleanCode, mode: '2fa' }),
        });
        onToast('success', 'Verifikasi Google Authenticator berhasil.');
      }
      onVerified();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Kode Google Authenticator tidak valid';
      setError(msg);
      onToast('error', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#F4F1EA] p-4">
      <MosqueBackdrop />
      <div className="relative z-10 w-full max-w-md overflow-hidden rounded-xl border border-[#DED7C8] bg-white shadow-sm">
        <div
          className="border-b border-[#042419] bg-[#063828] px-6 py-5 text-center text-white"
        >
          <div className="mx-auto mb-2.5 flex h-12 w-12 items-center justify-center rounded-xl border border-[#C28B1E]/60 bg-[#C28B1E] text-white shadow-sm">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h2 className="text-base font-bold">Verifikasi Google Authenticator Admin</h2>
          <p className="mt-1 font-mono text-[11px] text-emerald-100/80">{signedInEmail}</p>
        </div>

        <div className="space-y-4 p-6">
          <div className="rounded-xl border border-[#DED7C8] bg-[#FCFAF6] p-3.5 text-xs leading-relaxed text-[#1B2421]">
            Role <strong>ADMIN</strong> mewajibkan kode 6 digit dari aplikasi{' '}
            <strong>Google Authenticator</strong> akun{' '}
            <span className="font-mono font-semibold text-[#0A5C43]">
              {status?.accountEmail || BOOTSTRAP_ADMIN_EMAIL}
            </span>
            .
          </div>

          {loadingStatus ? (
            <div className="flex items-center justify-center gap-2 py-6 text-xs text-[#53625C]">
              <RefreshCw className="h-4 w-4 animate-spin text-[#0A5C43]" />
              <span>Memeriksa konfigurasi Google Authenticator...</span>
            </div>
          ) : status && !status.configured && !setupData ? (
            <div className="space-y-3">
              <p className="text-xs leading-relaxed text-[#53625C]">
                Google Authenticator belum diaktifkan pada server. Klik tombol di bawah untuk membuat QR Code aktivasi.
              </p>
              <button
                type="button"
                disabled={setupLoading}
                onClick={() => void handleInitSetup()}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0A5C43] py-2.5 text-xs font-semibold text-white hover:bg-[#074532] disabled:opacity-60"
              >
                <QrCode className="h-4 w-4" />
                <span>{setupLoading ? 'Membuat QR Code...' : 'Buat QR Code Google Authenticator'}</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {status?.configured && (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={qrLoading}
                    onClick={() => void handleToggleQrPanel()}
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#EEDBB3] bg-[#FDF7E7] py-2 text-xs font-semibold text-[#0A5C43] hover:bg-[#FDF7E7]/80 disabled:opacity-60"
                  >
                    <QrCode className="h-4 w-4" />
                    <span>
                      {qrLoading
                        ? 'Memuat QR Code...'
                        : showQrPanel
                        ? 'Sembunyikan QR Code Pendaftaran'
                        : 'Belum scan di HP? Tampilkan QR Code Pendaftaran'}
                    </span>
                  </button>

                  {showQrPanel && qrData && (
                    <div className="space-y-2.5 rounded-xl border border-[#EEDBB3] bg-[#FDF7E7] p-3 text-xs">
                      <p className="text-center text-[11px] font-medium text-[#1B2421]">
                        Buka aplikasi <strong>Google Authenticator</strong> → tekan <strong>+</strong> → pilih <strong>Pindai kode QR</strong>.
                      </p>
                      <div className="flex flex-col items-center rounded-lg border border-[#DED7C8] bg-white p-3">
                        <img
                          src={qrData.qrDataUrl}
                          alt="QR Code Google Authenticator Admin"
                          className="h-44 w-44"
                        />
                        <p className="mt-1.5 font-mono text-[11px] font-semibold text-[#0A5C43]">
                          {qrData.issuer} ({qrData.accountEmail})
                        </p>
                      </div>
                      {qrData.secretBase32 && (
                        <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-2.5 py-1.5">
                          <span className="truncate font-mono text-[11px] font-bold text-slate-900">
                            {qrData.secretBase32}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopySecret(qrData.secretBase32)}
                            className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700"
                          >
                            {copiedSecret ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                            <span>{copiedSecret ? 'Tersalin' : 'Salin'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {setupData && (
                <div className="space-y-2.5 rounded-xl border border-[#EEDBB3] bg-[#FDF7E7] p-3 text-xs">
                  <div className="flex flex-col items-center rounded-lg border border-[#DED7C8] bg-white p-3">
                    <img
                      src={setupData.qrDataUrl}
                      alt="QR Code Google Authenticator Admin"
                      className="h-40 w-40"
                    />
                    <p className="mt-1.5 font-mono text-[11px] font-semibold text-[#0A5C43]">
                      {setupData.accountEmail}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-[#EEDBB3] bg-white px-2.5 py-1.5">
                    <span className="truncate font-mono text-[11px] font-bold text-[#1B2421]">
                      {setupData.secretBase32}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopySecret(setupData.secretBase32)}
                      className="inline-flex shrink-0 items-center gap-1 rounded border border-[#DED7C8] bg-[#FCFAF6] px-2 py-0.5 text-[11px] font-semibold text-[#1B2421]"
                    >
                      {copiedSecret ? <Check className="h-3 w-3 text-[#0A5C43]" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedSecret ? 'Tersalin' : 'Salin'}</span>
                    </button>
                  </div>
                </div>
              )}

              {error && (
                <div className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900">
                  {error}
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
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full rounded-lg border border-[#DED7C8] bg-white py-3 text-center font-mono text-2xl font-bold tracking-[0.4em] text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || code.length !== 6}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0A5C43] py-3 text-sm font-semibold text-white hover:bg-[#074532] disabled:opacity-60"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{submitting ? 'Memverifikasi...' : 'Verifikasi & Lanjutkan'}</span>
              </button>
            </form>
          )}

          <button
            type="button"
            onClick={() => void onLogout()}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#DED7C8] bg-white py-2.5 text-xs font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Keluar / Ganti Metode Login</span>
          </button>
        </div>
      </div>
    </div>
  );
};
