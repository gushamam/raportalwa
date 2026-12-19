import React, { useMemo, useState } from 'react';
import { Check, Copy, Plus, QrCode, Search, ShieldCheck, Trash2, X } from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { DynamicTabs } from '../components/DynamicTabs';
import { SortableTh } from '../components/SortableTh';
import { TabContentReveal } from '../components/TabContentReveal';
import { BOOTSTRAP_ADMIN_EMAIL, PUBLIC_ACCESS_EMAIL } from '../firebase';
import type { ERaporDatabase, PublicUser, UserRole } from '../types';
import { apiFetch } from '../utils/api';
import { formatDateTimeDDMMYYYY } from '../utils/date';
import { SortState, sortRows, toggleSort } from '../utils/sort';

type UserSortKey = 'name' | 'email' | 'role' | 'active';
type AuditSortKey = 'timestamp' | 'username' | 'role' | 'action' | 'detail';

interface UsersAuditPageProps {
  db: Omit<ERaporDatabase, 'initialized'>;
  currentUser: PublicUser;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const UsersAuditPage: React.FC<UsersAuditPageProps> = ({
  db,
  currentUser,
  onRefresh,
  onToast,
}) => {
  const [tab, setTab] = useState<'users' | 'audit'>('users');
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PublicUser | null>(null);
  const [logSearch, setLogSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrData, setQrData] = useState<{
    configured: boolean;
    source: 'env' | 'claimed' | 'none';
    accountEmail: string;
    issuer: string;
    qrDataUrl?: string;
    secretBase32?: string;
  } | null>(null);
  const [copiedQrSecret, setCopiedQrSecret] = useState(false);
  const [userSort, setUserSort] = useState<SortState<UserSortKey>>({
    key: 'name',
    direction: 'asc',
  });
  const [auditSort, setAuditSort] = useState<SortState<AuditSortKey>>({
    key: 'timestamp',
    direction: 'desc',
  });

  const [form, setForm] = useState<{
    USER_ID?: string;
    NAME: string;
    EMAIL: string;
    USERNAME: string;
    ROLE: UserRole;
    SCHOOL_LEVEL: string;
    ACTIVE: boolean;
  }>({
    NAME: '',
    EMAIL: '',
    USERNAME: '',
    ROLE: 'GURU',
    SCHOOL_LEVEL: db.SETTINGS.SCHOOL_LEVEL,
    ACTIVE: true,
  });

  const openAdd = () => {
    setForm({
      NAME: '',
      EMAIL: '',
      USERNAME: '',
      ROLE: 'GURU',
      SCHOOL_LEVEL: db.SETTINGS.SCHOOL_LEVEL,
      ACTIVE: true,
    });
    setModalOpen(true);
  };

  const openEdit = (u: PublicUser) => {
    const isInternalEmail =
      u.EMAIL === PUBLIC_ACCESS_EMAIL ||
      u.EMAIL.endsWith('@akses-password.local') ||
      u.EMAIL.endsWith('@akses-publik.local');
    setForm({
      USER_ID: u.USER_ID,
      NAME: u.NAME,
      EMAIL: isInternalEmail ? '' : u.EMAIL,
      USERNAME: u.USERNAME,
      ROLE: u.ROLE,
      SCHOOL_LEVEL: u.SCHOOL_LEVEL,
      ACTIVE: u.ACTIVE,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      await onRefresh();
      setModalOpen(false);
      onToast('success', 'Data akses pengguna berhasil disimpan.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menyimpan pengguna');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/users/${deleteTarget.USER_ID}`, { method: 'DELETE' });
      await onRefresh();
      onToast('success', `Akun ${deleteTarget.EMAIL} dihapus.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menghapus akun');
    } finally {
      setDeleteTarget(null);
    }
  };

  const handleOpenAdminQr = async () => {
    setQrModalOpen(true);
    setQrLoading(true);
    try {
      const res = await apiFetch<{
        configured: boolean;
        source: 'env' | 'claimed' | 'none';
        accountEmail: string;
        issuer: string;
        qrDataUrl?: string;
        secretBase32?: string;
      }>('/api/admin-auth/qr');
      setQrData(res);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal memuat konfigurasi Google Authenticator');
      setQrModalOpen(false);
    } finally {
      setQrLoading(false);
    }
  };

  const handleCopyQrSecret = async (secret: string) => {
    try {
      await navigator.clipboard.writeText(secret);
      setCopiedQrSecret(true);
      onToast('success', 'ADMIN_TOTP_SECRET berhasil disalin.');
      window.setTimeout(() => setCopiedQrSecret(false), 2000);
    } catch {
      onToast('info', `Salin manual secret: ${secret}`);
    }
  };

  const sortedUsers = useMemo(
    () =>
      sortRows(db.USERS, userSort, {
        name: (u) => u.NAME,
        email: (u) => u.EMAIL,
        role: (u) => u.ROLE,
        active: (u) => (u.ACTIVE ? 1 : 0),
      }),
    [db.USERS, userSort]
  );

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    const filtered = db.AUDIT_LOGS.filter((l) =>
      q ? `${l.USERNAME} ${l.ACTION} ${l.DETAIL} ${l.ROLE}`.toLowerCase().includes(q) : true
    );
    return sortRows(filtered, auditSort, {
      timestamp: (l) => (l.TIMESTAMP ? new Date(l.TIMESTAMP).getTime() || l.TIMESTAMP : ''),
      username: (l) => l.USERNAME,
      role: (l) => l.ROLE,
      action: (l) => l.ACTION,
      detail: (l) => l.DETAIL,
    });
  }, [db.AUDIT_LOGS, logSearch, auditSort]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <DynamicTabs
          layoutId="users-audit-tabs"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'users', label: `Pengguna Multi-Role (${db.USERS.length})` },
            { id: 'audit', label: `Audit Log (${db.AUDIT_LOGS.length})` },
          ]}
        />

        {tab === 'users' && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleOpenAdminQr()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DED7C8] bg-white px-3.5 py-2 text-xs font-semibold text-[#0A5C43] transition-colors hover:bg-[#E8F3EE]"
            >
              <QrCode className="h-4 w-4" />
              <span>Authenticator Admin (2FA)</span>
            </button>
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0A5C43] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#074532]"
            >
              <Plus className="h-4 w-4" />
              <span>Tambah Pengguna</span>
            </button>
          </div>
        )}
      </div>

      <TabContentReveal activeKey={tab}>
      {tab === 'users' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-[#DED7C8] bg-white px-4 py-3 text-xs leading-relaxed text-[#1B2421] shadow-[0_1px_3px_rgba(0,0,0,0.02)]">
            <div>
              • <strong>ADMIN</strong> masuk menggunakan kode 6 digit <strong>Google Authenticator</strong> dari akun{' '}
              <code className="rounded bg-[#ECE6DA] px-1.5 py-0.5 font-mono font-bold text-[#0A5C43]">
                {BOOTSTRAP_ADMIN_EMAIL}
              </code>
              .
            </div>
            <div className="mt-1">
              • <strong>KEPALA_SEKOLAH</strong> wajib login menggunakan <strong>Email Google aktif</strong> yang terdaftar di tabel ini.
            </div>
            <div className="mt-1">
              • <strong>GURU</strong> dan <strong>WALI_KELAS</strong> dapat login menggunakan tab <strong>Password Staf</strong> dengan password{' '}
              <code className="rounded bg-[#ECE6DA] px-1.5 py-0.5 font-mono font-bold text-[#0A5C43]">gurualwa</code> (Guru) atau{' '}
              <code className="rounded bg-[#ECE6DA] px-1.5 py-0.5 font-mono font-bold text-[#0A5C43]">walialwa</code> (Wali Kelas), atau menggunakan Email Google opsional.
            </div>
            <div className="mt-1">
              • <strong>PUBLIK</strong> tidak memerlukan input email atau password (cukup klik <strong>Masuk sebagai Publik</strong> di halaman login) dan hanya dapat melihat <strong>Dashboard</strong>, <strong>Data Siswa</strong>, dan <strong>Data Kelas</strong>.
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-[#DED7C8] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.02)]">
            <div className="max-h-[70vh] overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 z-20 bg-[#063828] text-white">
                  <tr className="border-b border-[#042419] bg-[#063828] text-xs font-semibold text-white">
                    <SortableTh
                      label="Nama"
                      sortKey="name"
                      sort={userSort}
                      onSort={(k, d) => setUserSort((p) => toggleSort(p, k, d))}
                      className="px-4 py-3"
                    />
                    <SortableTh
                      label="Email / Metode Masuk"
                      sortKey="email"
                      sort={userSort}
                      onSort={(k, d) => setUserSort((p) => toggleSort(p, k, d))}
                      className="px-4 py-3"
                    />
                    <SortableTh
                      label="Role"
                      sortKey="role"
                      sort={userSort}
                      onSort={(k, d) => setUserSort((p) => toggleSort(p, k, d))}
                      className="px-4 py-3"
                    />
                    <SortableTh
                      label="Status"
                      sortKey="active"
                      sort={userSort}
                      onSort={(k, d) => setUserSort((p) => toggleSort(p, k, d))}
                      defaultDir="desc"
                      className="px-4 py-3"
                    />
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE6DA]">
                  {sortedUsers.map((u) => {
                    const isPasswordOnly = u.EMAIL.endsWith('@akses-password.local');
                    const isPublikAccess =
                      u.ROLE === 'PUBLIK' ||
                      u.EMAIL === PUBLIC_ACCESS_EMAIL ||
                      u.EMAIL.endsWith('@akses-publik.local');
                    return (
                    <tr key={u.USER_ID} className="hover:bg-[#FCFAF6]">
                      <td className="px-4 py-3 font-semibold text-[#1B2421]">
                        <div>{u.NAME}</div>
                        <div className="font-mono text-xs font-normal text-[#53625C]">
                          {u.USERNAME || '-'}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs font-bold text-[#1B2421]">
                        {isPublikAccess ? (
                          <span className="font-sans text-xs font-semibold text-[#0A5C43]">
                            Akses Publik (Tanpa Email / Password)
                          </span>
                        ) : isPasswordOnly ? (
                          <span className="font-sans text-xs font-semibold text-[#C28B1E]">
                            Login Password ({u.ROLE === 'GURU' ? 'gurualwa' : 'walialwa'})
                          </span>
                        ) : (
                          u.EMAIL
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[#0A5C43]">
                        {u.ROLE}
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold">
                        <span className={u.ACTIVE ? 'text-[#0A5C43]' : 'text-[#C53030]'}>
                          {u.ACTIVE ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(u)}
                            className="rounded-lg border border-[#DED7C8] bg-white px-2.5 py-1 text-xs font-semibold text-[#0A5C43] hover:bg-[#E8F3EE]"
                          >
                            Edit Akses
                          </button>
                          {u.USER_ID !== currentUser.USER_ID && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(u)}
                              className="rounded-lg border border-red-200 bg-white p-1.5 text-[#C53030] hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="space-y-3 rounded-xl border border-[#DED7C8] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.02)]">
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#53625C]" />
            <input
              value={logSearch}
              onChange={(e) => setLogSearch(e.target.value)}
              placeholder="Cari aktivitas / username..."
              className="w-full rounded-lg border border-[#DED7C8] bg-white py-2 pl-9 pr-3 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
            />
          </div>

          <div className="max-h-[70vh] overflow-auto rounded-xl border border-[#DED7C8] bg-white">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-20 bg-[#063828] text-white">
                <tr className="border-b border-[#042419] bg-[#063828] font-semibold text-white">
                  <SortableTh
                    label="Waktu"
                    sortKey="timestamp"
                    sort={auditSort}
                    onSort={(k, d) => setAuditSort((p) => toggleSort(p, k, d))}
                    defaultDir="desc"
                    className="px-3 py-2.5"
                  />
                  <SortableTh
                    label="Pengguna"
                    sortKey="username"
                    sort={auditSort}
                    onSort={(k, d) => setAuditSort((p) => toggleSort(p, k, d))}
                    className="px-3 py-2.5"
                  />
                  <SortableTh
                    label="Role"
                    sortKey="role"
                    sort={auditSort}
                    onSort={(k, d) => setAuditSort((p) => toggleSort(p, k, d))}
                    className="px-3 py-2.5"
                  />
                  <SortableTh
                    label="Aksi"
                    sortKey="action"
                    sort={auditSort}
                    onSort={(k, d) => setAuditSort((p) => toggleSort(p, k, d))}
                    className="px-3 py-2.5"
                  />
                  <SortableTh
                    label="Detail Aktivitas"
                    sortKey="detail"
                    sort={auditSort}
                    onSort={(k, d) => setAuditSort((p) => toggleSort(p, k, d))}
                    className="px-3 py-2.5"
                  />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE6DA]">
                {filteredLogs.map((l) => (
                  <tr key={l.LOG_ID} className="hover:bg-[#FCFAF6]">
                    <td className="px-3 py-2 font-mono text-[#53625C] tabular-nums">
                      {formatDateTimeDDMMYYYY(l.TIMESTAMP)}
                    </td>
                    <td className="px-3 py-2 font-mono font-semibold text-[#1B2421]">
                      {l.USERNAME}
                    </td>
                    <td className="px-3 py-2 font-mono font-semibold text-[#0A5C43]">{l.ROLE}</td>
                    <td className="px-3 py-2 font-mono font-bold text-[#1B2421]">{l.ACTION}</td>
                    <td className="px-3 py-2 text-[#53625C]">{l.DETAIL}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      </TabContentReveal>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-xl border border-[#DED7C8] bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-[#ECE6DA] pb-3">
              <h3 className="text-base font-bold text-[#1B2421]">
                {form.USER_ID ? 'Edit Akses Pengguna' : 'Tambah Pengguna'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-[#53625C] hover:bg-[#ECE6DA]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#1B2421]">Role</label>
                <select
                  value={form.ROLE}
                  onChange={(e) => {
                    const nextRole = e.target.value as UserRole;
                    setForm((prev) => ({
                      ...prev,
                      ROLE: nextRole,
                      EMAIL: nextRole === 'PUBLIK' ? '' : prev.EMAIL,
                      NAME:
                        nextRole === 'PUBLIK' && !prev.NAME.trim()
                          ? 'Akses Publik'
                          : prev.NAME,
                    }));
                  }}
                  className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm font-semibold text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                >
                  <option value="ADMIN">ADMIN (Wajib Email Google Aktif)</option>
                  <option value="KEPALA_SEKOLAH">KEPALA_SEKOLAH (Wajib Email Google Aktif)</option>
                  <option value="WALI_KELAS">WALI_KELAS (Bisa Password: walialwa)</option>
                  <option value="GURU">GURU (Bisa Password: gurualwa)</option>
                  <option value="PUBLIK">PUBLIK (Tanpa Email &amp; Password — Hanya Lihat)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                  Nama Lengkap *
                </label>
                <input
                  required
                  value={form.NAME}
                  onChange={(e) => setForm({ ...form, NAME: e.target.value })}
                  placeholder={form.ROLE === 'PUBLIK' ? 'Akses Publik' : 'Nama pengguna'}
                  className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                />
              </div>
              {form.ROLE === 'PUBLIK' ? (
                <div className="rounded-xl border border-[#0A5C43]/20 bg-[#E8F3EE] px-3.5 py-2.5 text-xs leading-relaxed text-[#1B2421]">
                  <p className="font-bold text-[#0A5C43]">Tanpa Input Email atau Password</p>
                  <p className="mt-0.5 text-[#53625C]">
                    Role <strong>PUBLIK</strong> masuk langsung melalui tombol <strong>Masuk sebagai Publik</strong> dan hanya memiliki izin lihat untuk menu <strong>Dashboard</strong>, <strong>Data Siswa</strong>, dan <strong>Data Guru</strong>.
                  </p>
                </div>
              ) : (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                    {form.ROLE === 'ADMIN' || form.ROLE === 'KEPALA_SEKOLAH'
                      ? 'Email Google Aktif (Wajib untuk Login) *'
                      : 'Email Google (Opsional — dapat masuk via Password)'}
                  </label>
                  <input
                    required={form.ROLE === 'ADMIN' || form.ROLE === 'KEPALA_SEKOLAH'}
                    type="email"
                    value={form.EMAIL}
                    onChange={(e) => setForm({ ...form, EMAIL: e.target.value })}
                    placeholder={
                      form.ROLE === 'ADMIN' || form.ROLE === 'KEPALA_SEKOLAH'
                        ? 'nama@gmail.com'
                        : 'Opsional: nama@gmail.com'
                    }
                    className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 font-mono text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                  />
                  {(form.ROLE === 'GURU' || form.ROLE === 'WALI_KELAS') && (
                    <p className="mt-1 text-[11px] text-[#53625C]">
                      Jika dikosongkan, {form.ROLE === 'GURU' ? 'Guru' : 'Wali Kelas'} tetap dapat masuk di tab <strong>Password Staf</strong> dengan password{' '}
                      <code className="font-mono font-bold text-[#0A5C43]">
                        {form.ROLE === 'GURU' ? 'gurualwa' : 'walialwa'}
                      </code>.
                    </p>
                  )}
                </div>
              )}
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                  Kode / Nama Panggilan (Opsional)
                </label>
                <input
                  value={form.USERNAME}
                  onChange={(e) => setForm({ ...form, USERNAME: e.target.value })}
                  placeholder={form.ROLE === 'PUBLIK' ? 'publik' : 'ustadz_ahmad'}
                  className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 font-mono text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                />
              </div>
              <label className="flex items-center gap-2 text-sm text-[#1B2421]">
                <input
                  type="checkbox"
                  checked={form.ACTIVE}
                  onChange={(e) => setForm({ ...form, ACTIVE: e.target.checked })}
                  className="h-4 w-4 accent-[#0A5C43]"
                />
                <span>Akun Aktif</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-[#DED7C8] bg-white px-4 py-2 text-sm font-medium text-[#1B2421] hover:bg-[#FCFAF6]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-[#0A5C43] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#074532]"
                >
                  {saving ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        danger
        title="Hapus Pengguna"
        message={`Hapus akses akun "${deleteTarget?.ROLE === 'PUBLIK' ? deleteTarget?.NAME : deleteTarget?.EMAIL}" (${deleteTarget?.ROLE})?`}
        confirmLabel="Hapus"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {qrModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-xl border border-[#DED7C8] bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-[#ECE6DA] pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-[#0A5C43]" />
                <h3 className="text-base font-bold text-[#1B2421]">Google Authenticator Admin</h3>
              </div>
              <button
                type="button"
                onClick={() => setQrModalOpen(false)}
                className="rounded-lg p-1 text-[#53625C] hover:bg-[#ECE6DA]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {qrLoading ? (
              <p className="py-8 text-center text-xs text-[#53625C]">Memuat QR Code Google Authenticator...</p>
            ) : qrData?.configured && qrData.qrDataUrl ? (
              <div className="space-y-4 text-xs leading-relaxed text-[#53625C]">
                <div className="flex flex-col items-center rounded-xl border border-[#DED7C8] bg-[#FCFAF6] p-4">
                  <img
                    src={qrData.qrDataUrl}
                    alt="QR Google Authenticator Admin"
                    className="h-44 w-44"
                  />
                  <p className="mt-2 font-mono text-[11px] font-bold text-[#0A5C43]">
                    {qrData.issuer} ({qrData.accountEmail})
                  </p>
                </div>

                {qrData.secretBase32 && (
                  <div className="space-y-1.5">
                    <p className="font-semibold text-[#1B2421]">
                      Secret Environment (<code className="font-mono">ADMIN_TOTP_SECRET</code>):
                    </p>
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-[#DED7C8] bg-[#FCFAF6] px-2.5 py-1.5">
                      <span className="truncate font-mono text-[11px] font-bold text-[#1B2421]">
                        {qrData.secretBase32}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyQrSecret(qrData.secretBase32 || '')}
                        className="inline-flex shrink-0 items-center gap-1 rounded border border-[#DED7C8] bg-white px-2 py-1 text-[11px] font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
                      >
                        {copiedQrSecret ? (
                          <>
                            <Check className="h-3 w-3 text-[#0A5C43]" />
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
                )}

                <div className="rounded-xl border border-[#EEDBB3] bg-[#FDF7E7] p-3 text-[11px] text-[#1B2421]">
                  {qrData.source === 'env' ? (
                    <span>
                      Status: <strong>Aktif Permanen</strong> melalui environment secret{' '}
                      <code className="font-mono">ADMIN_TOTP_SECRET</code>.
                    </span>
                  ) : (
                    <span>
                      Status: <strong>Aktivasi Sesi</strong>. Simpan nilai{' '}
                      <code className="font-mono">ADMIN_TOTP_SECRET</code> di atas ke Settings → Secrets atau{' '}
                      <code className="font-mono">fly secrets set</code> agar tetap berlaku permanen setelah publish/restart.
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <p className="py-4 text-xs text-[#53625C]">
                Google Authenticator Admin belum diaktifkan. Silakan keluar dan selesaikan aktivasi QR Code di tab Admin • 2FA pada halaman login.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
