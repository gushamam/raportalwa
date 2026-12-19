import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Lock, Plus, Trash2, X } from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { ExcelIcon } from '../components/ExcelIcon';
import { SortableTh } from '../components/SortableTh';
import type { ERaporDatabase, PublicUser, SchoolLevel, Subject } from '../types';
import { apiFetch } from '../utils/api';
import { exportSubjectsToExcel } from '../utils/excel';
import { normalizeSubjectGroups } from '../utils/score';
import { SortState, sortRows, toggleSort } from '../utils/sort';
import { formatSubjectName } from '../utils/text';

type SubjectSortKey = 'order' | 'code' | 'name' | 'nameArab' | 'level' | 'group' | 'active';

interface SubjectsPageProps {
  db: Omit<ERaporDatabase, 'initialized'>;
  user: PublicUser;
  workingYear: string;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

const ALL_LEVELS: SchoolLevel[] = ['WUSTHA', 'ULYA', "'ALY"];

export const SubjectsPage: React.FC<SubjectsPageProps> = ({
  db,
  user,
  workingYear,
  onRefresh,
  onToast,
}) => {
  const isArchiveYear = workingYear !== db.SETTINGS.ACTIVE_YEAR;
  const canEdit = user.ROLE === 'ADMIN' && !isArchiveYear;
  const [levelFilter, setLevelFilter] = useState<'ALL' | SchoolLevel>('ALL');
  const [sort, setSort] = useState<SortState<SubjectSortKey>>({
    key: 'order',
    direction: 'asc',
  });
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Subject | null>(null);
  const [saving, setSaving] = useState(false);
  const [groupDropdownOpen, setGroupDropdownOpen] = useState(false);
  const [newGroupInput, setNewGroupInput] = useState('');
  const [savingGroups, setSavingGroups] = useState(false);
  const groupComboRef = useRef<HTMLDivElement | null>(null);

  const [form, setForm] = useState<{
    SUBJECT_ID?: string;
    levels: SchoolLevel[];
    CODE: string;
    SUBJECT_NAME: string;
    SUBJECT_NAME_ARAB: string;
    GROUP_NAME: string;
    DISPLAY_ORDER: number;
    ACTIVE: boolean;
  }>({
    levels: [db.SETTINGS.SCHOOL_LEVEL],
    CODE: '',
    SUBJECT_NAME: '',
    SUBJECT_NAME_ARAB: '',
    GROUP_NAME: 'Dirosah Islamiyah',
    DISPLAY_ORDER: 1,
    ACTIVE: true,
  });

  useEffect(() => {
    if (!groupDropdownOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (groupComboRef.current && !groupComboRef.current.contains(e.target as Node)) {
        setGroupDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [groupDropdownOpen]);

  const groupOptions = useMemo(
    () => normalizeSubjectGroups(db.SETTINGS, db.SUBJECTS),
    [db.SETTINGS, db.SUBJECTS]
  );

  const persistGroupOptions = async (nextGroups: string[]) => {
    await apiFetch('/api/settings', {
      method: 'PUT',
      body: JSON.stringify({ SUBJECT_GROUPS: nextGroups }),
    });
    await onRefresh();
  };

  const handleAddGroupOption = async (rawName: string) => {
    const cleaned = String(rawName || '').trim().slice(0, 100);
    if (!cleaned) {
      onToast('error', 'Nama kelompok tidak boleh kosong.');
      return;
    }
    const existing = groupOptions.find((g) => g.toLowerCase() === cleaned.toLowerCase());
    if (existing) {
      setForm((prev) => ({ ...prev, GROUP_NAME: existing }));
      setNewGroupInput('');
      setGroupDropdownOpen(false);
      onToast('info', `Kelompok "${existing}" sudah tersedia dan dipilih.`);
      return;
    }
    if (groupOptions.length >= 30) {
      onToast('error', 'Maksimal 30 pilihan kelompok mata pelajaran.');
      return;
    }
    setSavingGroups(true);
    try {
      const nextGroups = [...groupOptions, cleaned];
      await persistGroupOptions(nextGroups);
      setForm((prev) => ({ ...prev, GROUP_NAME: cleaned }));
      setNewGroupInput('');
      onToast('success', `Kelompok "${cleaned}" ditambahkan.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menambah kelompok');
    } finally {
      setSavingGroups(false);
    }
  };

  const handleRemoveGroupOption = async (targetGroup: string) => {
    const nextGroups = groupOptions.filter(
      (g) => g.toLowerCase() !== targetGroup.toLowerCase()
    );
    setSavingGroups(true);
    try {
      await persistGroupOptions(nextGroups);
      setForm((prev) =>
        prev.GROUP_NAME.trim().toLowerCase() === targetGroup.toLowerCase()
          ? { ...prev, GROUP_NAME: nextGroups[0] || '' }
          : prev
      );
      onToast('success', `Kelompok "${targetGroup}" dihapus dari daftar.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menghapus kelompok');
    } finally {
      setSavingGroups(false);
    }
  };

  const sortedSubjects = useMemo(() => {
    const filtered = db.SUBJECTS.filter((s) => {
      if (levelFilter === 'ALL') return true;
      return s.LEVEL.split(',').map((x) => x.trim()).includes(levelFilter);
    });
    return sortRows(filtered, sort, {
      order: (s) => s.DISPLAY_ORDER,
      code: (s) => s.CODE,
      name: (s) => s.SUBJECT_NAME,
      nameArab: (s) => s.SUBJECT_NAME_ARAB,
      level: (s) => s.LEVEL,
      group: (s) => s.GROUP_NAME,
      active: (s) => (s.ACTIVE ? 1 : 0),
    });
  }, [db.SUBJECTS, levelFilter, sort]);

  const openAdd = () => {
    if (isArchiveYear) {
      onToast('error', `Tahun ajaran ${workingYear} berstatus arsip (hanya lihat).`);
      return;
    }
    const maxOrder = db.SUBJECTS.reduce((max, s) => Math.max(max, s.DISPLAY_ORDER || 0), 0);
    setForm({
      levels: [db.SETTINGS.SCHOOL_LEVEL],
      CODE: '',
      SUBJECT_NAME: '',
      SUBJECT_NAME_ARAB: '',
      GROUP_NAME: groupOptions[0] || '',
      DISPLAY_ORDER: maxOrder + 1,
      ACTIVE: true,
    });
    setNewGroupInput('');
    setGroupDropdownOpen(false);
    setModalOpen(true);
  };

  const openEdit = (sub: Subject) => {
    if (isArchiveYear) {
      onToast('error', `Tahun ajaran ${workingYear} berstatus arsip (hanya lihat).`);
      return;
    }
    const parsedLevels = sub.LEVEL.split(',')
      .map((x) => x.trim() as SchoolLevel)
      .filter((x) => ALL_LEVELS.includes(x));
    setForm({
      SUBJECT_ID: sub.SUBJECT_ID,
      levels: parsedLevels.length > 0 ? parsedLevels : [db.SETTINGS.SCHOOL_LEVEL],
      CODE: sub.CODE,
      SUBJECT_NAME: formatSubjectName(sub.SUBJECT_NAME),
      SUBJECT_NAME_ARAB: sub.SUBJECT_NAME_ARAB,
      GROUP_NAME: sub.GROUP_NAME,
      DISPLAY_ORDER: sub.DISPLAY_ORDER,
      ACTIVE: sub.ACTIVE,
    });
    setGroupDropdownOpen(false);
    setModalOpen(true);
  };

  const toggleLevel = (lvl: SchoolLevel) => {
    setForm((prev) => {
      const exists = prev.levels.includes(lvl);
      const next = exists ? prev.levels.filter((x) => x !== lvl) : [...prev.levels, lvl];
      return { ...prev, levels: next.length > 0 ? next : prev.levels };
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isArchiveYear) {
      onToast('error', `Tahun ajaran ${workingYear} berstatus arsip (hanya lihat).`);
      return;
    }
    setSaving(true);
    try {
      const trimmedGroup = form.GROUP_NAME.trim().slice(0, 100);
      const res = await apiFetch<{ subject: Subject; shiftedCount?: number }>('/api/subjects', {
        method: 'POST',
        body: JSON.stringify({
          workingYear,
          SUBJECT_ID: form.SUBJECT_ID,
          LEVEL: form.levels.join(', '),
          CODE: form.CODE,
          SUBJECT_NAME: formatSubjectName(form.SUBJECT_NAME),
          SUBJECT_NAME_ARAB: form.SUBJECT_NAME_ARAB,
          GROUP_NAME: trimmedGroup,
          DISPLAY_ORDER: Math.max(1, Number(form.DISPLAY_ORDER) || 1),
          ACTIVE: form.ACTIVE,
        }),
      });
      if (
        trimmedGroup &&
        groupOptions.length < 30 &&
        !groupOptions.some((g) => g.toLowerCase() === trimmedGroup.toLowerCase())
      ) {
        await apiFetch('/api/settings', {
          method: 'PUT',
          body: JSON.stringify({ SUBJECT_GROUPS: [...groupOptions, trimmedGroup] }),
        });
      }
      await onRefresh();
      setModalOpen(false);
      if (res.shiftedCount && res.shiftedCount > 0) {
        onToast(
          'success',
          `Mata pelajaran disimpan. ${res.shiftedCount} nomor urut di bawahnya otomatis bergeser turun.`
        );
      } else {
        onToast('success', 'Mata pelajaran berhasil disimpan.');
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menyimpan mata pelajaran');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    if (isArchiveYear) {
      onToast('error', `Tahun ajaran ${workingYear} berstatus arsip (hanya lihat).`);
      setDeleteTarget(null);
      return;
    }
    try {
      await apiFetch(
        `/api/subjects/${deleteTarget.SUBJECT_ID}?workingYear=${encodeURIComponent(workingYear)}`,
        { method: 'DELETE' }
      );
      await onRefresh();
      onToast('success', `Mata pelajaran ${deleteTarget.SUBJECT_NAME} dihapus.`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menghapus mata pelajaran');
    } finally {
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DED7C8] bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.02)]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-[#53625C]">Filter Jenjang:</span>
          {(['ALL', ...ALL_LEVELS] as const).map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => setLevelFilter(lvl)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                levelFilter === lvl
                  ? 'bg-[#0A5C43] text-white'
                  : 'border border-[#DED7C8] bg-[#FCFAF6] text-[#1B2421] hover:bg-white'
              }`}
            >
              {lvl === 'ALL' ? 'Semua Jenjang' : lvl}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (sortedSubjects.length === 0) {
                onToast('info', 'Tidak ada data mata pelajaran untuk diekspor.');
                return;
              }
              const suffix =
                levelFilter === 'ALL' ? 'Semua' : levelFilter.replace(/[^a-zA-Z0-9]+/g, '');
              exportSubjectsToExcel(sortedSubjects, `Data_Mapel_${suffix}.xlsx`);
              onToast('success', `Berhasil mengekspor ${sortedSubjects.length} mata pelajaran.`);
            }}
            title="Ekspor Mata Pelajaran ke Excel"
            aria-label="Ekspor Mata Pelajaran ke Excel"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DED7C8] bg-white px-3.5 py-2 text-xs font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
          >
            <ExcelIcon className="h-4 w-4" />
            <span>Ekspor</span>
          </button>

          {canEdit ? (
            <button
              type="button"
              onClick={openAdd}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0A5C43] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#074532]"
            >
              <Plus className="h-4 w-4" />
              <span>Tambah Mapel</span>
            </button>
          ) : isArchiveYear && user.ROLE === 'ADMIN' ? (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#EEDBB3] bg-[#FDF7E7] px-3 py-2 text-xs font-semibold text-[#8A6112]">
              <Lock className="h-3.5 w-3.5" />
              <span>Terkunci (Arsip {workingYear})</span>
            </span>
          ) : null}
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#DED7C8] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.02)]">
        <div className="max-h-[70vh] overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 z-20 bg-[#063828] text-white">
              <tr className="border-b border-[#042419] bg-[#063828] text-xs font-semibold text-white">
                <SortableTh
                  label="Urut"
                  sortKey="order"
                  sort={sort}
                  onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                  align="center"
                  className="px-4 py-3 text-center"
                />
                <SortableTh
                  label="Kode"
                  sortKey="code"
                  sort={sort}
                  onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                  className="px-4 py-3"
                />
                <SortableTh
                  label="Nama Indonesia"
                  sortKey="name"
                  sort={sort}
                  onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                  className="px-4 py-3"
                />
                <SortableTh
                  label="Nama Arab"
                  sortKey="nameArab"
                  sort={sort}
                  onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                  align="right"
                  className="px-4 py-3 text-right"
                />
                <SortableTh
                  label="Jenjang"
                  sortKey="level"
                  sort={sort}
                  onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                  className="px-4 py-3"
                />
                <SortableTh
                  label="Kelompok"
                  sortKey="group"
                  sort={sort}
                  onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                  className="px-4 py-3"
                />
                <SortableTh
                  label="Status"
                  sortKey="active"
                  sort={sort}
                  onSort={(k, d) => setSort((p) => toggleSort(p, k, d))}
                  defaultDir="desc"
                  className="px-4 py-3"
                />
                {canEdit && <th className="px-4 py-3 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECE6DA]">
              {sortedSubjects.map((sub) => (
                <tr key={sub.SUBJECT_ID} className="hover:bg-[#FCFAF6]">
                  <td className="px-4 py-3 text-center font-mono text-xs font-bold text-[#1B2421]">
                    {sub.DISPLAY_ORDER}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-[#1B2421]">
                    {sub.CODE || '-'}
                  </td>
                  <td className="px-4 py-3 font-semibold text-[#1B2421]">{formatSubjectName(sub.SUBJECT_NAME)}</td>
                  <td className="font-arabic px-4 py-3 text-right text-lg font-bold text-[#1B2421]" dir="rtl">
                    {sub.SUBJECT_NAME_ARAB}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-[#0A5C43]">{sub.LEVEL}</td>
                  <td className="px-4 py-3 text-xs text-[#53625C]">{sub.GROUP_NAME || '-'}</td>
                  <td className="px-4 py-3 text-xs font-semibold">
                    <span className={sub.ACTIVE ? 'text-[#0A5C43]' : 'text-[#53625C]'}>
                      {sub.ACTIVE ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </td>
                  {canEdit && (
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(sub)}
                          className="rounded-lg border border-[#DED7C8] bg-white px-2.5 py-1 text-xs font-semibold text-[#0A5C43] hover:bg-[#E8F3EE]"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(sub)}
                          className="rounded-lg border border-red-200 bg-white p-1.5 text-[#C53030] hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-xl border border-[#DED7C8] bg-white p-4 sm:p-5 shadow-xl">
            <div className="mb-3 flex items-center justify-between border-b border-[#ECE6DA] pb-2.5">
              <h3 className="text-sm font-bold text-[#1B2421]">
                {form.SUBJECT_ID ? 'Edit Mata Pelajaran' : 'Tambah Mata Pelajaran'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-[#53625C] hover:bg-[#ECE6DA]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#1B2421]">
                  Jenjang (Multi) *
                </span>
                <div className="flex flex-wrap gap-2">
                  {ALL_LEVELS.map((lvl) => (
                    <label
                      key={lvl}
                      className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#DED7C8] bg-[#FCFAF6] px-2.5 py-1 text-xs font-semibold text-[#1B2421] hover:bg-white"
                    >
                      <input
                        type="checkbox"
                        checked={form.levels.includes(lvl)}
                        onChange={() => toggleLevel(lvl)}
                        className="h-3.5 w-3.5 accent-[#0A5C43]"
                      />
                      <span>{lvl}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-12">
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-xs font-semibold text-[#1B2421]">Kode</label>
                  <input
                    value={form.CODE}
                    onChange={(e) => setForm({ ...form, CODE: e.target.value })}
                    placeholder="NAHWU"
                    className="w-full rounded-lg border border-[#DED7C8] bg-white px-2.5 py-1.5 font-mono text-xs uppercase text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                    Urutan
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={form.DISPLAY_ORDER}
                    onChange={(e) => setForm({ ...form, DISPLAY_ORDER: Number(e.target.value) })}
                    className="w-full rounded-lg border border-[#DED7C8] bg-white px-2.5 py-1.5 font-mono text-xs text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                  />
                </div>
                <div ref={groupComboRef} className="relative col-span-2 sm:col-span-6">
                  <label className="mb-1 block text-xs font-semibold text-[#1B2421]">Kelompok</label>
                  <div className="relative">
                    <input
                      type="text"
                      value={form.GROUP_NAME}
                      onFocus={() => setGroupDropdownOpen(true)}
                      onChange={(e) => {
                        setForm({ ...form, GROUP_NAME: e.target.value });
                        setGroupDropdownOpen(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setGroupDropdownOpen(false);
                        }
                      }}
                      placeholder="Pilih atau ketik..."
                      className="w-full rounded-lg border border-[#DED7C8] bg-white py-1.5 pl-2.5 pr-8 text-xs font-medium text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                    />
                    <button
                      type="button"
                      aria-label="Tampilkan pilihan kelompok"
                      onClick={() => setGroupDropdownOpen((prev) => !prev)}
                      className="no-hud absolute inset-y-0 right-0 flex items-center px-2 text-[#53625C] hover:text-[#1B2421]"
                    >
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${groupDropdownOpen ? 'rotate-180' : ''}`}
                      />
                    </button>
                  </div>

                  {groupDropdownOpen && (
                    <div className="absolute left-0 right-0 z-30 mt-1 overflow-hidden rounded-xl border border-[#DED7C8] bg-white shadow-lg">
                      <div className="max-h-40 overflow-auto py-1">
                        {groupOptions.length === 0 ? (
                          <p className="px-3 py-2 text-[11px] text-[#53625C]">
                            Belum ada kelompok tersimpan. Tambahkan di bawah.
                          </p>
                        ) : (
                          groupOptions.map((option) => {
                            const isSelected =
                              form.GROUP_NAME.trim().toLowerCase() === option.toLowerCase();
                            return (
                              <div
                                key={option}
                                className={`flex items-center justify-between gap-1 px-2.5 py-1 transition-colors ${
                                  isSelected
                                    ? 'bg-[#E8F3EE] text-[#0A5C43]'
                                    : 'text-[#1B2421] hover:bg-[#FCFAF6]'
                                }`}
                              >
                                <button
                                  type="button"
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    setForm({ ...form, GROUP_NAME: option });
                                    setGroupDropdownOpen(false);
                                  }}
                                  className={`no-hud flex flex-1 items-center gap-1.5 py-0.5 text-left text-xs ${
                                    isSelected ? 'font-semibold' : ''
                                  }`}
                                >
                                  <span className="truncate">{option}</span>
                                  {isSelected && (
                                    <Check className="h-3.5 w-3.5 shrink-0 text-[#0A5C43]" />
                                  )}
                                </button>
                                {canEdit && (
                                  <button
                                    type="button"
                                    disabled={savingGroups}
                                    title={`Hapus kelompok ${option}`}
                                    aria-label={`Hapus kelompok ${option}`}
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      void handleRemoveGroupOption(option);
                                    }}
                                    className="no-hud rounded p-1 text-[#C53030] transition-colors hover:bg-red-50 disabled:opacity-50"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            );
                          })
                        )}

                        {canEdit &&
                          form.GROUP_NAME.trim() !== '' &&
                          !groupOptions.some(
                            (g) => g.toLowerCase() === form.GROUP_NAME.trim().toLowerCase()
                          ) && (
                            <button
                              type="button"
                              disabled={savingGroups}
                              onMouseDown={(e) => {
                                e.preventDefault();
                                void handleAddGroupOption(form.GROUP_NAME);
                              }}
                              className="no-hud flex w-full items-center gap-1.5 border-t border-[#ECE6DA] bg-[#E8F3EE] px-3 py-1.5 text-left text-xs font-semibold text-[#0A5C43] hover:bg-[#E8F3EE]/80 disabled:opacity-50"
                            >
                              <Plus className="h-3.5 w-3.5 shrink-0" />
                              <span className="truncate">
                                Tambah &ldquo;{form.GROUP_NAME.trim()}&rdquo;
                              </span>
                            </button>
                          )}
                      </div>

                      {canEdit && (
                        <div className="flex items-center gap-1.5 border-t border-[#ECE6DA] bg-[#FCFAF6] p-1.5">
                          <input
                            type="text"
                            value={newGroupInput}
                            onChange={(e) => setNewGroupInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleAddGroupOption(newGroupInput);
                              } else if (e.key === 'Escape') {
                                setGroupDropdownOpen(false);
                              }
                            }}
                            placeholder="Tambah kelompok baru..."
                            className="min-w-0 flex-1 rounded-md border border-[#DED7C8] bg-white px-2 py-1 text-[11px] text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={savingGroups || !newGroupInput.trim()}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              void handleAddGroupOption(newGroupInput);
                            }}
                            className="no-hud inline-flex shrink-0 items-center gap-1 rounded-md bg-[#0A5C43] px-2 py-1 text-[11px] font-semibold text-white hover:bg-[#074532] disabled:opacity-50"
                          >
                            <Plus className="h-3 w-3" />
                            <span>Tambah</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
              {(() => {
                const colliding = db.SUBJECTS.find(
                  (s) => s.DISPLAY_ORDER === Number(form.DISPLAY_ORDER) && s.SUBJECT_ID !== form.SUBJECT_ID
                );
                if (!colliding) return null;
                return (
                  <p className="text-[11px] font-medium text-[#C28B1E]">
                    No. {form.DISPLAY_ORDER} dipakai &ldquo;{formatSubjectName(colliding.SUBJECT_NAME)}&rdquo;; urutan di bawahnya otomatis bergeser turun.
                  </p>
                );
              })()}

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                    Nama Pelajaran (Indonesia) *
                  </label>
                  <input
                    required
                    value={form.SUBJECT_NAME}
                    onChange={(e) => setForm({ ...form, SUBJECT_NAME: e.target.value })}
                    onBlur={() =>
                      setForm((prev) => ({
                        ...prev,
                        SUBJECT_NAME: formatSubjectName(prev.SUBJECT_NAME),
                      }))
                    }
                    placeholder="Contoh: Nahwu"
                    className="w-full rounded-lg border border-[#DED7C8] bg-white px-2.5 py-1.5 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#1B2421]">
                    Nama Pelajaran (Arab) *
                  </label>
                  <input
                    required
                    dir="rtl"
                    value={form.SUBJECT_NAME_ARAB}
                    onChange={(e) => setForm({ ...form, SUBJECT_NAME_ARAB: e.target.value })}
                    placeholder="النحو"
                    className="font-arabic w-full rounded-lg border border-[#DED7C8] bg-white px-2.5 py-1 text-base text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ECE6DA] pt-3">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#1B2421]">
                  <input
                    type="checkbox"
                    checked={form.ACTIVE}
                    onChange={(e) => setForm({ ...form, ACTIVE: e.target.checked })}
                    className="h-4 w-4 accent-[#0A5C43]"
                  />
                  <span>Mapel Aktif</span>
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="rounded-lg border border-[#DED7C8] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="rounded-lg bg-[#0A5C43] px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#074532] disabled:opacity-60"
                  >
                    {saving ? 'Menyimpan...' : 'Simpan'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        danger
        title="Hapus Mata Pelajaran"
        message={`Hapus mata pelajaran "${deleteTarget?.SUBJECT_NAME}"? Nilai siswa terkait mapel ini juga akan dihapus.`}
        confirmLabel="Hapus"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
