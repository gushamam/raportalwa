import React, { useMemo, useState } from 'react';
import { Copy, Pencil, Plus, Trash2, X } from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { ExcelIcon } from '../components/ExcelIcon';
import { SortableTh } from '../components/SortableTh';
import type { ERaporDatabase, PublicUser, SchoolClass, SchoolLevel } from '../types';
import { apiFetch } from '../utils/api';
import { exportStudentsToExcel } from '../utils/excel';
import {
  SortState,
  getClassSortKey,
  sortClasses,
  sortRows,
  toggleSort,
} from '../utils/sort';
import { resolveStudentsForYear } from '../utils/students';
import { formatTeacherDisplayName } from './TeachersPage';

type ClassSortKey = 'className' | 'homeroom' | 'studentCount' | 'active';

interface ClassesPageProps {
  db: Omit<ERaporDatabase, 'initialized'>;
  user: PublicUser;
  workingYear: string;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

export const ClassesPage: React.FC<ClassesPageProps> = ({
  db,
  user,
  workingYear,
  onRefresh,
  onToast,
}) => {
  const isArchiveYear = workingYear !== db.SETTINGS.ACTIVE_YEAR;
  const isPublik = user.ROLE === 'PUBLIK';
  const canEdit = (user.ROLE === 'ADMIN' || user.ROLE === 'WALI_KELAS') && !isArchiveYear;

  const classesInYear = useMemo(
    () => sortClasses(db.CLASSES.filter((c) => c.ACADEMIC_YEAR === workingYear)),
    [db.CLASSES, workingYear]
  );

  const [sort, setSort] = useState<SortState<ClassSortKey> | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [cloneModalOpen, setCloneModalOpen] = useState(false);
  const [sourceYear, setSourceYear] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<SchoolClass | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState<{
    CLASS_ID?: string;
    LEVEL: SchoolLevel;
    GRADE: string;
    CLASS_NAME: string;
    HOMEROOM_TEACHER: string;
    ACTIVE: boolean;
  }>({
    LEVEL: db.SETTINGS.SCHOOL_LEVEL,
    GRADE: '1',
    CLASS_NAME: '',
    HOMEROOM_TEACHER: '',
    ACTIVE: true,
  });

  const otherYears = useMemo(
    () => db.ACADEMIC_YEARS.filter((y) => y.YEAR_NAME !== workingYear),
    [db.ACADEMIC_YEARS, workingYear]
  );

  const teacherOptions = useMemo(() => {
    const allTeachers = [...(db.TEACHERS || [])];
    allTeachers.sort((a, b) => {
      if (a.STATUS !== b.STATUS) return a.STATUS === 'AKTIF' ? -1 : 1;
      return (a.NAME || '').localeCompare(b.NAME || '', 'id');
    });
    return allTeachers.map((t) => ({
      id: t.TEACHER_ID,
      displayName: formatTeacherDisplayName(t),
      nip: t.NIP,
      position: t.STRUCTURAL_POSITION,
      active: t.STATUS === 'AKTIF',
    }));
  }, [db.TEACHERS]);

  const [manualHomeroomMode, setManualHomeroomMode] = useState(false);

  const openAdd = () => {
    setForm({
      LEVEL: db.SETTINGS.SCHOOL_LEVEL,
      GRADE: '1',
      CLASS_NAME: '',
      HOMEROOM_TEACHER: '',
      ACTIVE: true,
    });
    setManualHomeroomMode(false);
    setModalOpen(true);
  };

  const openEdit = (cls: SchoolClass) => {
    setForm({
      CLASS_ID: cls.CLASS_ID,
      LEVEL: cls.LEVEL,
      GRADE: cls.GRADE,
      CLASS_NAME: cls.CLASS_NAME,
      HOMEROOM_TEACHER: cls.HOMEROOM_TEACHER,
      ACTIVE: cls.ACTIVE,
    });
    setManualHomeroomMode(false);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/classes', {
        method: 'POST',
        body: JSON.stringify({ ...form, ACADEMIC_YEAR: workingYear }),
      });
      await onRefresh();
      setModalOpen(false);
      onToast('success', 'Data kelas berhasil disimpan.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menyimpan kelas');
    } finally {
      setSaving(false);
    }
  };

  const handleClone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceYear) {
      onToast('error', 'Pilih tahun ajaran sumber.');
      return;
    }
    try {
      const res = await apiFetch<{ cloned: number }>('/api/classes/clone', {
        method: 'POST',
        body: JSON.stringify({ sourceYear, targetYear: workingYear }),
      });
      await onRefresh();
      setCloneModalOpen(false);
      onToast('success', `Berhasil menyalin ${res.cloned} kelas ke tahun ajaran ${workingYear}.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menyalin kelas');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/classes/${deleteTarget.CLASS_ID}`, { method: 'DELETE' });
      await onRefresh();
      onToast('success', `Kelas ${deleteTarget.CLASS_NAME} dihapus.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menghapus kelas');
    } finally {
      setDeleteTarget(null);
    }
  };

  const workingSemester = workingYear === db.SETTINGS.ACTIVE_YEAR ? db.SETTINGS.ACTIVE_SEMESTER : 2;

  const resolvedStudents = useMemo(
    () =>
      resolveStudentsForYear(
        db.STUDENTS,
        db.ENROLLMENTS,
        workingYear,
        db.SETTINGS.ACTIVE_YEAR,
        workingSemester,
        db.CLASSES
      ).filter((s) => s.inWorkingYear),
    [db.STUDENTS, db.ENROLLMENTS, db.CLASSES, workingYear, db.SETTINGS.ACTIVE_YEAR, workingSemester]
  );

  const countStudentsInClass = (classId: string) =>
    resolvedStudents.filter((s) => s.CLASS_ID === classId && s.STATUS === 'AKTIF').length;

  const sortedClasses = useMemo(
    () =>
      sortRows(classesInYear, sort, {
        className: (c) => getClassSortKey(c),
        homeroom: (c) => c.HOMEROOM_TEACHER,
        studentCount: (c) =>
          resolvedStudents.filter((s) => s.CLASS_ID === c.CLASS_ID && s.STATUS === 'AKTIF').length,
        active: (c) => (c.ACTIVE ? 1 : 0),
      }),
    [classesInYear, sort, resolvedStudents]
  );

  const handleExportClassStudents = (cls: SchoolClass) => {
    const studentsInClass = resolvedStudents
      .filter((s) => s.CLASS_ID === cls.CLASS_ID)
      .sort((a, b) => a.NAME.localeCompare(b.NAME));

    if (studentsInClass.length === 0) {
      onToast('info', `Belum ada siswa terdaftar di kelas ${cls.CLASS_NAME}.`);
      return;
    }

    const safeClass = cls.CLASS_NAME.replace(/[^a-zA-Z0-9_-]+/g, '_');
    const safeYear = workingYear.replace(/[^a-zA-Z0-9_-]+/g, '-');
    exportStudentsToExcel(
      studentsInClass,
      classesInYear,
      `Data_Siswa_${safeClass}_${safeYear}.xlsx`
    );
    onToast(
      'success',
      `Berhasil mengekspor ${studentsInClass.length} siswa kelas ${cls.CLASS_NAME}.`
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DED7C8] bg-white p-3.5 shadow-[0_1px_3px_rgba(0,0,0,0.02)]">
        <div>
          <h2 className="text-sm font-bold text-[#1B2421]">
            Daftar Kelas Tahun Ajaran <span className="font-mono">{workingYear}</span>
          </h2>
          <p className="text-xs text-[#53625C]">
            Total {classesInYear.length} rombongan belajar terdaftar.
          </p>
        </div>

        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            {otherYears.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setSourceYear(otherYears[0].YEAR_NAME);
                  setCloneModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DED7C8] bg-white px-3.5 py-2 text-xs font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
              >
                <Copy className="h-4 w-4 text-[#0A5C43]" />
                <span>Salin Kelas dari Tahun Sebelumnya</span>
              </button>
            )}
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0A5C43] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#074532]"
            >
              <Plus className="h-4 w-4" />
              <span>Tambah Kelas</span>
            </button>
          </div>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-[#DED7C8] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.02)]">
        <div className="max-h-[72vh] overflow-auto">
          <table data-compact="true" className="w-full text-left text-sm">
            <thead className="sticky top-0 z-20 bg-[#063828] text-white">
              <tr className="border-b border-[#042419] bg-[#063828] text-xs font-semibold text-white">
                <th className="w-11 px-2.5 text-center">No</th>
                <SortableTh
                  label="Kelas"
                  sortKey="className"
                  sort={sort}
                  onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                  className="px-3"
                />
                <SortableTh
                  label="Wali Kelas"
                  sortKey="homeroom"
                  sort={sort}
                  onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                  className="px-3"
                />
                <SortableTh
                  label="Siswa"
                  sortKey="studentCount"
                  sort={sort}
                  onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                  defaultDir="desc"
                  align="center"
                  className="w-24 px-3 text-center"
                />
                <SortableTh
                  label="Status"
                  sortKey="active"
                  sort={sort}
                  onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                  defaultDir="desc"
                  className="w-24 px-3"
                />
                {!isPublik && <th className="w-28 px-3 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECE6DA]">
              {sortedClasses.length === 0 ? (
                <tr>
                  <td colSpan={isPublik ? 5 : 6} className="py-8 text-center text-sm text-[#53625C]">
                    Belum ada kelas pada tahun ajaran {workingYear}.
                  </td>
                </tr>
              ) : (
                sortedClasses.map((c, idx) => (
                  <tr key={c.CLASS_ID} className="hover:bg-[#FCFAF6]">
                    <td className="px-2.5 text-center font-mono text-xs text-[#53625C] tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="px-3">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="font-semibold text-[#1B2421]">{c.CLASS_NAME}</span>
                        <span className="font-mono text-xs font-medium text-[#53625C]">
                          {c.LEVEL} · Tk. {c.GRADE}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 text-[#1B2421]">{c.HOMEROOM_TEACHER || '-'}</td>
                    <td className="px-3 text-center font-mono font-bold text-[#1B2421] tabular-nums">
                      {countStudentsInClass(c.CLASS_ID)}
                    </td>
                    <td className="px-3 text-xs font-semibold">
                      <span className={c.ACTIVE ? 'text-[#0A5C43]' : 'text-[#53625C]'}>
                        {c.ACTIVE ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    {!isPublik && (
                      <td className="px-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleExportClassStudents(c)}
                            title={`Ekspor data siswa kelas ${c.CLASS_NAME}`}
                            aria-label={`Ekspor data siswa kelas ${c.CLASS_NAME}`}
                            className="rounded-lg border border-[#DED7C8] bg-white p-1.5 text-[#1B2421] hover:bg-[#FCFAF6]"
                          >
                            <ExcelIcon className="h-3.5 w-3.5" />
                          </button>
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEdit(c)}
                                title={`Edit kelas ${c.CLASS_NAME}`}
                                aria-label={`Edit kelas ${c.CLASS_NAME}`}
                                className="rounded-lg border border-[#DED7C8] bg-white p-1.5 text-[#0A5C43] hover:bg-[#E8F3EE]"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(c)}
                                title={`Hapus kelas ${c.CLASS_NAME}`}
                                aria-label={`Hapus kelas ${c.CLASS_NAME}`}
                                className="rounded-lg border border-red-200 bg-white p-1.5 text-[#C53030] hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Add/Edit */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-xl border border-[#DED7C8] bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-[#ECE6DA] pb-3">
              <h3 className="text-base font-bold text-[#1B2421]">
                {form.CLASS_ID ? 'Edit Kelas' : 'Tambah Kelas Baru'}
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
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#1B2421]">Jenjang</label>
                  <select
                    value={form.LEVEL}
                    onChange={(e) => setForm({ ...form, LEVEL: e.target.value as SchoolLevel })}
                    className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                  >
                    <option value="WUSTHA">WUSTHA</option>
                    <option value="ULYA">ULYA</option>
                    <option value="'ALY">&apos;ALY</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#1B2421]">Tingkat</label>
                  <input
                    required
                    value={form.GRADE}
                    onChange={(e) => setForm({ ...form, GRADE: e.target.value })}
                    placeholder="1 / 2 / 3 / VII"
                    className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#1B2421]">Nama Kelas *</label>
                <input
                  required
                  value={form.CLASS_NAME}
                  onChange={(e) => setForm({ ...form, CLASS_NAME: e.target.value })}
                  placeholder="Contoh: 1 Wustha A"
                  className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="block text-xs font-semibold text-[#1B2421]">
                    Nama Wali Kelas (dari Data Guru)
                  </label>
                  {teacherOptions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setManualHomeroomMode((m) => !m)}
                      className="text-xs font-semibold text-[#0A5C43] hover:underline"
                    >
                      {manualHomeroomMode ? 'Pilih dari Data Guru' : 'Input manual'}
                    </button>
                  )}
                </div>
                {teacherOptions.length > 0 && !manualHomeroomMode ? (
                  <select
                    value={form.HOMEROOM_TEACHER}
                    onChange={(e) => setForm({ ...form, HOMEROOM_TEACHER: e.target.value })}
                    className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                  >
                    <option value="">-- Pilih Wali Kelas --</option>
                    {form.HOMEROOM_TEACHER &&
                      !teacherOptions.some((t) => t.displayName === form.HOMEROOM_TEACHER) && (
                        <option value={form.HOMEROOM_TEACHER}>
                          {form.HOMEROOM_TEACHER} (Data lama)
                        </option>
                      )}
                    {teacherOptions.map((t) => (
                      <option key={t.id} value={t.displayName}>
                        {t.displayName}
                        {t.nip ? ` · ${t.nip}` : ''}
                        {!t.active ? ' (Nonaktif)' : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="space-y-1">
                    <input
                      value={form.HOMEROOM_TEACHER}
                      onChange={(e) => setForm({ ...form, HOMEROOM_TEACHER: e.target.value })}
                      placeholder={
                        teacherOptions.length === 0
                          ? 'Belum ada Data Guru (isi manual atau tambahkan di menu Data Guru)'
                          : 'Masukkan nama wali kelas'
                      }
                      className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                    />
                  </div>
                )}
              </div>
              <label className="flex items-center gap-2 text-sm text-[#1B2421]">
                <input
                  type="checkbox"
                  checked={form.ACTIVE}
                  onChange={(e) => setForm({ ...form, ACTIVE: e.target.checked })}
                  className="h-4 w-4 accent-[#0A5C43]"
                />
                <span>Kelas Aktif</span>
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

      {/* Clone Modal */}
      {cloneModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-xl border border-[#DED7C8] bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-[#1B2421]">
              Salin Kelas ke {workingYear}
            </h3>
            <p className="mt-1 text-xs text-[#53625C]">
              Semua kelas dari tahun ajaran sumber yang belum ada di {workingYear} akan disalin otomatis.
            </p>
            <form onSubmit={handleClone} className="mt-4 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                  Pilih Tahun Ajaran Sumber
                </label>
                <select
                  value={sourceYear}
                  onChange={(e) => setSourceYear(e.target.value)}
                  className="w-full rounded-lg border border-[#DED7C8] bg-white px-3 py-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                >
                  {otherYears.map((y) => (
                    <option key={y.YEAR_ID} value={y.YEAR_NAME}>
                      {y.YEAR_NAME}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCloneModalOpen(false)}
                  className="rounded-lg border border-[#DED7C8] bg-white px-4 py-2 text-sm font-medium text-[#1B2421] hover:bg-[#FCFAF6]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-[#0A5C43] px-4 py-2 text-sm font-semibold text-white hover:bg-[#074532]"
                >
                  Salin Sekarang
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        danger
        title="Hapus Kelas"
        message={`Hapus kelas "${deleteTarget?.CLASS_NAME}" (${deleteTarget?.ACADEMIC_YEAR})?`}
        confirmLabel="Hapus"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
