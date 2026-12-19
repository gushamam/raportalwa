import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Calculator,
  CloudDownload,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Link2,
  Lock,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { DynamicTabs } from '../components/DynamicTabs';
import { ExcelIcon } from '../components/ExcelIcon';
import { SortableTh } from '../components/SortableTh';
import { TabContentReveal } from '../components/TabContentReveal';
import type {
  AssessmentCategory,
  ERaporDatabase,
  RankBasis,
  SchoolLevel,
  SchoolSettings,
  ScoreRoundingMode,
  ScoreScaleMode,
  SubjectGroupConversionRule,
  SupportLink,
} from '../types';
import { apiFetch, clearSheetsSyncBackup } from '../utils/api';
import {
  CODE_GS_TEMPLATE,
  INDEX_HTML_TEMPLATE,
  SYNC_WEBHOOK_GS,
} from '../utils/appsScriptTemplates';
import { formatDateTimeDDMMYYYY } from '../utils/date';
import { exportFullDatabaseWorkbook, parseFullDatabaseWorkbook } from '../utils/excel';
import { normalizeSupportLinkUrl } from '../utils/links';
import {
  convertGradeCategoriesForScale,
  convertScore,
  getConversionConfigForSubjectGroup,
  getScoreScaleConfig,
  makeAssessmentCategoryId,
  normalizeAssessmentCategories,
  normalizeConversionByGroup,
  normalizeSubjectGroups,
} from '../utils/score';
import { SortDirection, SortState, sortRows, toggleSort } from '../utils/sort';

function buildSimulationRange(
  origMin: number,
  origMax: number,
  scale?: ScoreScaleMode
): number[] {
  const rawMin = Number(origMin);
  const rawMax = Number(origMax);
  if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax)) return [];
  const min = Math.min(rawMin, rawMax);
  const max = Math.max(rawMin, rawMax);
  const step = scale === 'SATUAN' ? 0.5 : 5;
  const eps = 1e-9;
  const maxItems = 201;
  const round2 = (v: number) => Math.round(v * 100) / 100;

  const values: number[] = [round2(min)];
  if (max - min <= eps) return values;

  const nextIdx = Math.floor((min + eps) / step) + 1;
  for (let i = nextIdx; values.length < maxItems; i++) {
    const current = round2(i * step);
    if (current > max + eps) break;
    if (current - values[values.length - 1] > eps) {
      values.push(current);
    }
  }

  if (max - values[values.length - 1] > eps && values.length < maxItems) {
    values.push(round2(max));
  }

  return values;
}

type GradeCatSortKey = 'min' | 'max' | 'labelArab';

interface SettingsPageProps {
  db: Omit<ERaporDatabase, 'initialized'>;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Gagal membaca file'));
    reader.readAsDataURL(file);
  });
}

async function imageFileToBase64(file: File, maxBytes = 220000): Promise<string> {
  const raw = await fileToBase64(file);
  if (raw.length <= maxBytes) return raw;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 640;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round((img.width || 300) * scale));
      const h = Math.max(1, Math.round((img.height || 150) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(raw);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const isPng = file.type === 'image/png' || raw.startsWith('data:image/png');
      let out = isPng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.85);
      if (out.length > maxBytes) {
        const canvasSmall = document.createElement('canvas');
        canvasSmall.width = Math.max(1, Math.round(w * 0.65));
        canvasSmall.height = Math.max(1, Math.round(h * 0.65));
        const ctxSmall = canvasSmall.getContext('2d');
        if (ctxSmall) {
          ctxSmall.fillStyle = '#ffffff';
          ctxSmall.fillRect(0, 0, canvasSmall.width, canvasSmall.height);
          ctxSmall.drawImage(img, 0, 0, canvasSmall.width, canvasSmall.height);
          out = canvasSmall.toDataURL('image/jpeg', 0.82);
        }
      }
      resolve(out);
    };
    img.onerror = () => resolve(raw);
    img.src = raw;
  });
}

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  db,
  onRefresh,
  onToast,
}) => {
  const [tab, setTab] = useState<'school' | 'grading' | 'links' | 'sync' | 'cleanup'>('school');
  const [form, setForm] = useState<SchoolSettings>(() => ({
    ...db.SETTINGS,
    ASSESSMENT_CATEGORIES: normalizeAssessmentCategories(db.SETTINGS),
    CONVERSION_BY_GROUP: normalizeConversionByGroup(db.SETTINGS.CONVERSION_BY_GROUP, db.SETTINGS),
    SUPPORT_LINKS: Array.isArray(db.SETTINGS.SUPPORT_LINKS) ? db.SETTINGS.SUPPORT_LINKS : [],
  }));
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [activeScriptView, setActiveScriptView] = useState<'SyncWebhook.gs' | 'Code.gs' | 'Index.html'>('SyncWebhook.gs');
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [showSimulationModal, setShowSimulationModal] = useState(false);
  const [simulationGroup, setSimulationGroup] = useState<string>(
    () => normalizeSubjectGroups(db.SETTINGS, db.SUBJECTS)[0] || ''
  );
  const [gradeCatSort, setGradeCatSort] = useState<SortState<GradeCatSortKey> | null>(null);
  const workbookInputRef = useRef<HTMLInputElement | null>(null);

  // Tab 4: Hapus Data per Tahun Ajaran
  const availableCleanupYears = useMemo(() => {
    const yearSet = new Set<string>();
    db.ACADEMIC_YEARS.forEach((y) => {
      if (y.YEAR_NAME) yearSet.add(y.YEAR_NAME);
    });
    db.CLASSES.forEach((c) => {
      if (c.ACADEMIC_YEAR) yearSet.add(c.ACADEMIC_YEAR);
    });
    db.ENROLLMENTS.forEach((e) => {
      if (e.ACADEMIC_YEAR) yearSet.add(e.ACADEMIC_YEAR);
    });
    db.SCORES.forEach((s) => {
      if (s.ACADEMIC_YEAR) yearSet.add(s.ACADEMIC_YEAR);
    });
    db.RECAP.forEach((r) => {
      if (r.ACADEMIC_YEAR) yearSet.add(r.ACADEMIC_YEAR);
    });
    db.TEACHER_NOTES.forEach((n) => {
      if (n.ACADEMIC_YEAR) yearSet.add(n.ACADEMIC_YEAR);
    });
    db.EXTRACURRICULAR.forEach((ex) => {
      if (ex.ACADEMIC_YEAR) yearSet.add(ex.ACADEMIC_YEAR);
    });
    db.REPORT_FILES.forEach((rf) => {
      if (rf.ACADEMIC_YEAR) yearSet.add(rf.ACADEMIC_YEAR);
    });
    return Array.from(yearSet).sort();
  }, [
    db.ACADEMIC_YEARS,
    db.CLASSES,
    db.ENROLLMENTS,
    db.SCORES,
    db.RECAP,
    db.TEACHER_NOTES,
    db.EXTRACURRICULAR,
    db.REPORT_FILES,
  ]);
  const [deleteTargetYear, setDeleteTargetYear] = useState<string>(
    () => db.SETTINGS.ACTIVE_YEAR || db.ACADEMIC_YEARS[0]?.YEAR_NAME || ''
  );
  const [deleteYearRecordToo, setDeleteYearRecordToo] = useState(false);
  const [confirmDeleteYearOpen, setConfirmDeleteYearOpen] = useState(false);
  const [confirmDeletePhrase, setConfirmDeletePhrase] = useState('');
  const [deletingYearData, setDeletingYearData] = useState(false);

  useEffect(() => {
    if (availableCleanupYears.length > 0 && !availableCleanupYears.includes(deleteTargetYear)) {
      setDeleteTargetYear(
        availableCleanupYears.includes(db.SETTINGS.ACTIVE_YEAR)
          ? db.SETTINGS.ACTIVE_YEAR
          : availableCleanupYears[0]
      );
    }
  }, [availableCleanupYears, deleteTargetYear, db.SETTINGS.ACTIVE_YEAR]);

  useEffect(() => {
    if (deleteTargetYear === db.SETTINGS.ACTIVE_YEAR) {
      setDeleteYearRecordToo(false);
    }
  }, [deleteTargetYear, db.SETTINGS.ACTIVE_YEAR]);

  const cleanupSummary = useMemo(() => {
    const targetYear = deleteTargetYear;
    if (!targetYear) {
      return {
        classes: 0,
        enrollments: 0,
        exclusiveStudents: 0,
        multiYearStudents: 0,
        scores: 0,
        recaps: 0,
        notes: 0,
        extracurriculars: 0,
        reports: 0,
        hasYearRecord: false,
        totalRecords: 0,
      };
    }

    const classes = db.CLASSES.filter((c) => c.ACADEMIC_YEAR === targetYear);
    const deletedClassIds = new Set(classes.map((c) => c.CLASS_ID));
    const enrollments = db.ENROLLMENTS.filter((e) => e.ACADEMIC_YEAR === targetYear);
    const scores = db.SCORES.filter((s) => s.ACADEMIC_YEAR === targetYear);
    const recaps = db.RECAP.filter((r) => r.ACADEMIC_YEAR === targetYear);
    const notes = db.TEACHER_NOTES.filter((n) => n.ACADEMIC_YEAR === targetYear);
    const extracurriculars = db.EXTRACURRICULAR.filter((e) => e.ACADEMIC_YEAR === targetYear);
    const reports = db.REPORT_FILES.filter((r) => r.ACADEMIC_YEAR === targetYear);

    const anyEnrollmentStudentIds = new Set(db.ENROLLMENTS.map((e) => e.STUDENT_ID));
    const otherYearStudentIds = new Set<string>();
    db.ENROLLMENTS.forEach((e) => {
      if (e.ACADEMIC_YEAR !== targetYear) otherYearStudentIds.add(e.STUDENT_ID);
    });
    db.SCORES.forEach((s) => {
      if (s.ACADEMIC_YEAR !== targetYear) otherYearStudentIds.add(s.STUDENT_ID);
    });
    db.RECAP.forEach((r) => {
      if (r.ACADEMIC_YEAR !== targetYear) otherYearStudentIds.add(r.STUDENT_ID);
    });
    db.TEACHER_NOTES.forEach((n) => {
      if (n.ACADEMIC_YEAR !== targetYear) otherYearStudentIds.add(n.STUDENT_ID);
    });
    db.EXTRACURRICULAR.forEach((ex) => {
      if (ex.ACADEMIC_YEAR !== targetYear) otherYearStudentIds.add(ex.STUDENT_ID);
    });
    db.REPORT_FILES.forEach((rf) => {
      if (rf.ACADEMIC_YEAR !== targetYear) otherYearStudentIds.add(rf.STUDENT_ID);
    });

    const targetYearStudentIds = new Set<string>();
    enrollments.forEach((e) => targetYearStudentIds.add(e.STUDENT_ID));
    scores.forEach((s) => targetYearStudentIds.add(s.STUDENT_ID));
    recaps.forEach((r) => targetYearStudentIds.add(r.STUDENT_ID));
    notes.forEach((n) => targetYearStudentIds.add(n.STUDENT_ID));
    extracurriculars.forEach((ex) => targetYearStudentIds.add(ex.STUDENT_ID));
    reports.forEach((rf) => targetYearStudentIds.add(rf.STUDENT_ID));
    db.STUDENTS.forEach((s) => {
      if (
        deletedClassIds.has(s.CLASS_ID) ||
        s.ENTRY_YEAR === targetYear ||
        (targetYear === db.SETTINGS.ACTIVE_YEAR && !s.ENTRY_YEAR && !anyEnrollmentStudentIds.has(s.STUDENT_ID))
      ) {
        targetYearStudentIds.add(s.STUDENT_ID);
      }
    });

    let exclusiveStudents = 0;
    let multiYearStudents = 0;
    targetYearStudentIds.forEach((sid) => {
      if (otherYearStudentIds.has(sid)) multiYearStudents++;
      else exclusiveStudents++;
    });

    const hasYearRecord = db.ACADEMIC_YEARS.some((y) => y.YEAR_NAME === targetYear);
    const totalRecords =
      classes.length +
      enrollments.length +
      exclusiveStudents +
      scores.length +
      recaps.length +
      notes.length +
      extracurriculars.length +
      reports.length;

    return {
      classes: classes.length,
      enrollments: enrollments.length,
      exclusiveStudents,
      multiYearStudents,
      scores: scores.length,
      recaps: recaps.length,
      notes: notes.length,
      extracurriculars: extracurriculars.length,
      reports: reports.length,
      hasYearRecord,
      totalRecords,
    };
  }, [
    deleteTargetYear,
    db.CLASSES,
    db.ENROLLMENTS,
    db.SCORES,
    db.RECAP,
    db.TEACHER_NOTES,
    db.EXTRACURRICULAR,
    db.REPORT_FILES,
    db.STUDENTS,
    db.ACADEMIC_YEARS,
    db.SETTINGS.ACTIVE_YEAR,
  ]);

  useEffect(() => {
    setForm({
      ...db.SETTINGS,
      SCORE_SCALE: db.SETTINGS.SCORE_SCALE || 'PULUHAN',
      ASSESSMENT_CATEGORIES: normalizeAssessmentCategories(db.SETTINGS),
      CONVERSION_BY_GROUP: normalizeConversionByGroup(db.SETTINGS.CONVERSION_BY_GROUP, db.SETTINGS),
    });
  }, [db.SETTINGS]);

  useEffect(() => {
    if (!showSimulationModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowSimulationModal(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showSimulationModal]);

  const subjectGroupsForConversion = useMemo(
    () => normalizeSubjectGroups(form, db.SUBJECTS),
    [form.SUBJECT_GROUPS, db.SUBJECTS]
  );

  useEffect(() => {
    if (
      simulationGroup !== '' &&
      !subjectGroupsForConversion.some(
        (g) => g.toLowerCase() === simulationGroup.toLowerCase()
      )
    ) {
      setSimulationGroup(subjectGroupsForConversion[0] || '');
    }
  }, [simulationGroup, subjectGroupsForConversion]);

  const resolveGroupRule = (groupName: string): SubjectGroupConversionRule => {
    const byGroup = form.CONVERSION_BY_GROUP;
    const direct =
      byGroup && typeof byGroup === 'object'
        ? byGroup[groupName] ||
          Object.entries(byGroup).find(
            ([k]) => k.trim().toLowerCase() === groupName.trim().toLowerCase()
          )?.[1]
        : undefined;
    if (direct) {
      return {
        origMin: Number(direct.origMin ?? form.CONVERSION_ORIG_MIN ?? 0),
        origMax: Number(direct.origMax ?? form.CONVERSION_ORIG_MAX ?? 100),
        targetMin: Number(direct.targetMin ?? form.CONVERSION_TARGET_MIN ?? 75),
        targetMax: Number(direct.targetMax ?? form.CONVERSION_TARGET_MAX ?? 95),
      };
    }
    return {
      origMin: Number(form.CONVERSION_ORIG_MIN ?? 0),
      origMax: Number(form.CONVERSION_ORIG_MAX ?? 100),
      targetMin: Number(form.CONVERSION_TARGET_MIN ?? 75),
      targetMax: Number(form.CONVERSION_TARGET_MAX ?? 95),
    };
  };

  const hasCustomGroupRule = (groupName: string): boolean => {
    const byGroup = form.CONVERSION_BY_GROUP;
    if (!byGroup || typeof byGroup !== 'object') return false;
    return Object.keys(byGroup).some(
      (k) => k.trim().toLowerCase() === groupName.trim().toLowerCase()
    );
  };

  const handleUpdateGroupRule = (
    groupName: string,
    patch: Partial<SubjectGroupConversionRule>
  ) => {
    setForm((prev) => {
      const currentByGroup = { ...(prev.CONVERSION_BY_GROUP || {}) };
      const existingKey =
        Object.keys(currentByGroup).find(
          (k) => k.trim().toLowerCase() === groupName.trim().toLowerCase()
        ) || groupName;
      const base = currentByGroup[existingKey] || {
        origMin: Number(prev.CONVERSION_ORIG_MIN ?? 0),
        origMax: Number(prev.CONVERSION_ORIG_MAX ?? 100),
        targetMin: Number(prev.CONVERSION_TARGET_MIN ?? 75),
        targetMax: Number(prev.CONVERSION_TARGET_MAX ?? 95),
      };
      currentByGroup[existingKey] = {
        ...base,
        ...patch,
      };
      return {
        ...prev,
        CONVERSION_BY_GROUP: currentByGroup,
      };
    });
  };

  const handleResetGroupRule = (groupName: string) => {
    setForm((prev) => {
      const currentByGroup = { ...(prev.CONVERSION_BY_GROUP || {}) };
      for (const key of Object.keys(currentByGroup)) {
        if (key.trim().toLowerCase() === groupName.trim().toLowerCase()) {
          delete currentByGroup[key];
        }
      }
      return {
        ...prev,
        CONVERSION_BY_GROUP: currentByGroup,
      };
    });
  };

  const handleSortGradeCategories = (key: GradeCatSortKey, defaultDir: SortDirection = 'asc') => {
    const nextSort = toggleSort(gradeCatSort, key, defaultDir);
    setGradeCatSort(nextSort);
    setForm((prev) => ({
      ...prev,
      GRADE_CATEGORIES: sortRows(prev.GRADE_CATEGORIES, nextSort, {
        min: (c) => c.min,
        max: (c) => c.max,
        labelArab: (c) => c.labelArab,
      }),
    }));
  };

  const assessmentCategories: AssessmentCategory[] =
    form.ASSESSMENT_CATEGORIES && form.ASSESSMENT_CATEGORIES.length > 0
      ? form.ASSESSMENT_CATEGORIES
      : normalizeAssessmentCategories(form);

  const totalAssessmentWeight = assessmentCategories.reduce(
    (sum, cat) => sum + (Number.isFinite(Number(cat.weight)) ? Number(cat.weight) : 0),
    0
  );

  const handleAddAssessmentCategory = (presetName?: string) => {
    const existingIds = new Set(assessmentCategories.map((c) => c.id));
    const existingNames = new Set(assessmentCategories.map((c) => c.name.trim().toLowerCase()));
    let nextName = presetName?.trim() || '';
    if (!nextName) {
      let idx = 1;
      while (existingNames.has(`kategori ${idx}`)) idx++;
      nextName = `Kategori ${idx}`;
    } else if (existingNames.has(nextName.toLowerCase())) {
      onToast('info', `Kategori "${nextName}" sudah ada di daftar.`);
      return;
    }

    const newCat: AssessmentCategory = {
      id: makeAssessmentCategoryId(nextName, existingIds),
      name: nextName,
      weight: 0,
      locked: false,
    };

    const pasIdx = assessmentCategories.findIndex((c) => c.id === 'PAS');
    const nextList = [...assessmentCategories];
    if (pasIdx >= 0) {
      nextList.splice(pasIdx, 0, newCat);
    } else {
      nextList.push(newCat);
    }
    setForm((prev) => ({
      ...prev,
      ASSESSMENT_CATEGORIES: nextList,
    }));
  };

  const handleUpdateAssessmentCategory = (
    idx: number,
    patch: Partial<Pick<AssessmentCategory, 'name' | 'weight'>>
  ) => {
    const nextList = assessmentCategories.map((cat, i) => {
      if (i !== idx) return cat;
      const isPas = cat.id === 'PAS' || cat.locked;
      return {
        ...cat,
        name: isPas ? 'PAS' : patch.name !== undefined ? patch.name : cat.name,
        weight: patch.weight !== undefined ? patch.weight : cat.weight,
        locked: isPas,
      };
    });
    const ptsWeight = nextList.find((c) => c.id === 'PTS')?.weight ?? 0;
    const pasWeight = nextList.find((c) => c.id === 'PAS')?.weight ?? form.PAS_WEIGHT;
    setForm((prev) => ({
      ...prev,
      ASSESSMENT_CATEGORIES: nextList,
      PTS_WEIGHT: ptsWeight,
      PAS_WEIGHT: pasWeight,
    }));
  };

  const handleDeleteAssessmentCategory = (idx: number) => {
    const target = assessmentCategories[idx];
    if (!target || target.id === 'PAS' || target.locked) {
      onToast('error', 'Kategori PAS bersifat wajib dan tidak dapat dihapus.');
      return;
    }
    const nextList = assessmentCategories.filter((_, i) => i !== idx);
    const ptsWeight = nextList.find((c) => c.id === 'PTS')?.weight ?? 0;
    const pasWeight = nextList.find((c) => c.id === 'PAS')?.weight ?? form.PAS_WEIGHT;
    setForm((prev) => ({
      ...prev,
      ASSESSMENT_CATEGORIES: nextList,
      PTS_WEIGHT: ptsWeight,
      PAS_WEIGHT: pasWeight,
    }));
  };

  const handleSaveSettings = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const seenNames = new Set<string>();
    for (const cat of assessmentCategories) {
      const trimmed = String(cat.name || '').trim();
      if (!trimmed) {
        onToast('error', 'Nama kategori penilaian tidak boleh kosong.');
        return;
      }
      const lower = trimmed.toLowerCase();
      if (seenNames.has(lower)) {
        onToast('error', `Nama kategori "${trimmed}" duplikat. Gunakan nama yang berbeda.`);
        return;
      }
      seenNames.add(lower);
      const w = Number(cat.weight);
      if (!Number.isFinite(w) || w < 0 || w > 100) {
        onToast('error', `Bobot kategori "${trimmed}" harus antara 0% sampai 100%.`);
        return;
      }
    }
    if (!assessmentCategories.some((c) => c.id === 'PAS')) {
      onToast('error', 'Kategori PAS wajib ada dan tidak dapat dihapus.');
      return;
    }
    if (Math.abs(totalAssessmentWeight - 100) > 0.01) {
      onToast(
        'error',
        `Total bobot seluruh kategori penilaian harus tepat 100% (saat ini ${Math.round(totalAssessmentWeight * 100) / 100}%).`
      );
      return;
    }
    if (Number(form.CONVERSION_ORIG_MAX) <= Number(form.CONVERSION_ORIG_MIN)) {
      onToast('error', 'Rumus Default: Nilai Asli Max harus lebih besar dari Nilai Asli Min.');
      return;
    }
    const normalizedGroupRules = normalizeConversionByGroup(form.CONVERSION_BY_GROUP, form);
    for (const [grpName, rule] of Object.entries(normalizedGroupRules)) {
      if (Number(rule.origMax) <= Number(rule.origMin)) {
        onToast(
          'error',
          `Rumus Kelompok "${grpName}": Nilai Asli Max harus lebih besar dari Nilai Asli Min.`
        );
        return;
      }
    }
    const supportLinks = Array.isArray(form.SUPPORT_LINKS) ? form.SUPPORT_LINKS : [];
    const validatedSupportLinks: SupportLink[] = [];
    const seenLinkIds = new Set<string>();
    for (let i = 0; i < supportLinks.length; i++) {
      const item = supportLinks[i];
      const label = String(item?.label || '').trim();
      const rawUrl = String(item?.url || '').trim();
      const description = String(item?.description || '').trim();
      if (!label && !rawUrl && !description) continue;
      if (!label) {
        onToast('error', `Nama website/aplikasi pada Link Pendukung baris ke-${i + 1} wajib diisi.`);
        return;
      }
      const safeUrl = normalizeSupportLinkUrl(rawUrl);
      if (!safeUrl) {
        onToast(
          'error',
          `URL pada link "${label}" tidak valid. Masukkan alamat website http:// atau https:// yang benar.`
        );
        return;
      }
      const baseId = String(item?.id || `LNK_${i + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32) || `LNK_${i + 1}`;
      const id = seenLinkIds.has(baseId) ? `${baseId.slice(0, 26)}_${i + 1}` : baseId;
      seenLinkIds.add(id);
      validatedSupportLinks.push({ id, label, url: safeUrl, description });
    }

    setSaving(true);
    try {
      const cleanPredicates = (list: typeof form.SYAKHSIYAH_CATEGORIES) => {
        const seen = new Set<string>();
        return list
          .map((item) => ({ ...item, labelArab: item.labelArab.trim() }))
          .filter((item) => {
            if (!item.labelArab || seen.has(item.labelArab)) return false;
            seen.add(item.labelArab);
            return true;
          });
      };

      const payloadToSave: SchoolSettings = {
        ...form,
        REPORT_DATE: db.SETTINGS.REPORT_DATE || form.REPORT_DATE,
        REPORT_SIGNATURE_OPTION:
          db.SETTINGS.REPORT_SIGNATURE_OPTION || form.REPORT_SIGNATURE_OPTION || 'WALI_KELAS',
        CONVERSION_BY_GROUP: normalizedGroupRules,
        SYAKHSIYAH_CATEGORIES: cleanPredicates(form.SYAKHSIYAH_CATEGORIES),
        EXTRA_CATEGORIES: cleanPredicates(form.EXTRA_CATEGORIES),
        SUPPORT_LINKS: validatedSupportLinks,
        ASSESSMENT_CATEGORIES: assessmentCategories.map((c) => ({
          ...c,
          name: c.id === 'PAS' ? 'PAS' : c.name.trim(),
          weight: Number(c.weight) || 0,
          locked: c.id === 'PAS',
        })),
        PTS_WEIGHT: assessmentCategories.find((c) => c.id === 'PTS')?.weight ?? 0,
        PAS_WEIGHT: assessmentCategories.find((c) => c.id === 'PAS')?.weight ?? 100,
      };
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(payloadToSave),
      });
      setForm((prev) => ({ ...prev, SUPPORT_LINKS: validatedSupportLinks }));
      await onRefresh();
      onToast('success', 'Pengaturan berhasil disimpan.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menyimpan pengaturan');
    } finally {
      setSaving(false);
    }
  };

  const supportLinksList = Array.isArray(form.SUPPORT_LINKS) ? form.SUPPORT_LINKS : [];

  const handleAddSupportLink = () => {
    if (supportLinksList.length >= 50) {
      onToast('error', 'Maksimal 50 link pendukung dapat ditambahkan.');
      return;
    }
    const newId = `LNK_${Date.now().toString(36).toUpperCase()}_${supportLinksList.length + 1}`;
    setForm((prev) => ({
      ...prev,
      SUPPORT_LINKS: [
        ...(Array.isArray(prev.SUPPORT_LINKS) ? prev.SUPPORT_LINKS : []),
        { id: newId, label: '', url: '', description: '' },
      ],
    }));
  };

  const handleUpdateSupportLink = (idx: number, patch: Partial<SupportLink>) => {
    setForm((prev) => {
      const current = Array.isArray(prev.SUPPORT_LINKS) ? [...prev.SUPPORT_LINKS] : [];
      if (!current[idx]) return prev;
      current[idx] = { ...current[idx], ...patch };
      return { ...prev, SUPPORT_LINKS: current };
    });
  };

  const handleMoveSupportLink = (idx: number, direction: -1 | 1) => {
    setForm((prev) => {
      const current = Array.isArray(prev.SUPPORT_LINKS) ? [...prev.SUPPORT_LINKS] : [];
      const target = idx + direction;
      if (target < 0 || target >= current.length) return prev;
      const [moved] = current.splice(idx, 1);
      current.splice(target, 0, moved);
      return { ...prev, SUPPORT_LINKS: current };
    });
  };

  const handleDeleteSupportLink = (idx: number) => {
    setForm((prev) => ({
      ...prev,
      SUPPORT_LINKS: (Array.isArray(prev.SUPPORT_LINKS) ? prev.SUPPORT_LINKS : []).filter(
        (_, i) => i !== idx
      ),
    }));
  };

  const handlePush = async () => {
    setSyncing(true);
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      const res = await apiFetch<{ sheetName?: string }>('/api/sync/push', { method: 'POST' });
      await onRefresh();
      onToast('success', `Berhasil Push ke Google Sheets (${res.sheetName || 'Spreadsheet'}).`);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal Push ke Sheets');
    } finally {
      setSyncing(false);
    }
  };

  const handlePull = async () => {
    setSyncing(true);
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      await apiFetch('/api/sync/pull', { method: 'POST' });
      await onRefresh();
      onToast('success', 'Data berhasil ditarik dari Google Sheets.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal Pull dari Sheets');
    } finally {
      setSyncing(false);
    }
  };

  const handleDisconnect = async () => {
    try {
      await apiFetch('/api/sync/disconnect', { method: 'POST' });
      clearSheetsSyncBackup();
      await onRefresh();
      onToast('info', 'Tautan Google Sheets diputuskan.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal memutus tautan');
    } finally {
      setConfirmDisconnect(false);
    }
  };

  const handleImportWorkbook = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const tables = await parseFullDatabaseWorkbook(file);
      await apiFetch('/api/workbook/import', {
        method: 'POST',
        body: JSON.stringify({ tables }),
      });
      await onRefresh();
      onToast('success', 'Workbook Database 13-Sheet berhasil diimpor.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal mengimpor Workbook');
    }
  };

  const handleDeleteYearData = async () => {
    if (!deleteTargetYear) return;
    setDeletingYearData(true);
    try {
      const res = await apiFetch<{
        ok: true;
        academicYear: string;
        deletedCounts: {
          classes: number;
          enrollments: number;
          students: number;
          scores: number;
          recaps: number;
          notes: number;
          extracurriculars: number;
          reports: number;
          academicYearRecord: boolean;
        };
      }>('/api/academic-years/delete-data', {
        method: 'POST',
        body: JSON.stringify({
          academicYear: deleteTargetYear,
          deleteYearRecord: deleteYearRecordToo,
        }),
      });
      setConfirmDeleteYearOpen(false);
      setConfirmDeletePhrase('');
      setDeleteYearRecordToo(false);
      await onRefresh();
      const c = res.deletedCounts;
      onToast(
        'success',
        `Seluruh data tahun ajaran ${res.academicYear} berhasil dihapus (${c.classes} kelas, ${c.enrollments} penempatan siswa, ${c.students} siswa eksklusif, ${c.scores} nilai, ${c.recaps} rekap, ${c.notes} catatan, ${c.extracurriculars} ekstra, ${c.reports} rapor).`
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal menghapus data tahun ajaran');
    } finally {
      setDeletingYearData(false);
    }
  };

  const scriptContent =
    activeScriptView === 'SyncWebhook.gs'
      ? SYNC_WEBHOOK_GS
      : activeScriptView === 'Code.gs'
      ? CODE_GS_TEMPLATE
      : INDEX_HTML_TEMPLATE;

  const requiredDeletePhrase = `HAPUS ${deleteTargetYear}`.toUpperCase();
  const isDeletePhraseValid =
    confirmDeletePhrase.trim().toUpperCase() === requiredDeletePhrase;
  const canDeleteMasterYear =
    cleanupSummary.hasYearRecord &&
    deleteTargetYear !== db.SETTINGS.ACTIVE_YEAR &&
    db.ACADEMIC_YEARS.length > 1;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <DynamicTabs
          layoutId="settings-main-tabs"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'school', label: '1. Pengaturan Sekolah' },
            { id: 'grading', label: '2. Pengaturan Nilai' },
            { id: 'links', label: '3. Link Pendukung' },
            { id: 'sync', label: '4. Google Drive & Script' },
            { id: 'cleanup', label: '5. Hapus Data per Tahun Ajaran', danger: true },
          ]}
        />

        {tab !== 'cleanup' && (
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSaveSettings()}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-[#0A5C43] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#074532] disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
          </button>
        )}
      </div>

      {/* TAB 1: Pengaturan Sekolah */}
      <TabContentReveal activeKey={tab}>
      {tab === 'school' && (
        <form
          onSubmit={handleSaveSettings}
          className="grid grid-cols-1 gap-4 rounded-lg border border-[#DED7C8] bg-white p-5 shadow-[0_1px_2px_rgba(27,36,33,0.03)] md:grid-cols-2"
        >
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-[#53625C]">
              Nama Sekolah / Pesantren (Bahasa Arab)
            </label>
            <input
              dir="rtl"
              value={form.SCHOOL_NAME}
              onChange={(e) => setForm({ ...form, SCHOOL_NAME: e.target.value })}
              className="font-arabic w-full rounded-md border border-[#DED7C8] bg-white px-3.5 py-2 text-xl text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="settings-institution-name"
              className="mb-1 block text-xs font-semibold text-[#53625C]"
            >
              Nama Lembaga (2 Baris)
            </label>
            <textarea
              id="settings-institution-name"
              rows={2}
              value={form.INSTITUTION_NAME || ''}
              onChange={(e) => setForm({ ...form, INSTITUTION_NAME: e.target.value })}
              placeholder={"Baris 1: Pondok Pesantren ...\nBaris 2: Satuan Pendidikan Muadalah ..."}
              className="w-full resize-y rounded-md border border-[#DED7C8] bg-white px-3.5 py-2 text-sm font-semibold text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-[#53625C]">
              Terdiri dari 2 baris (tekan Enter untuk baris kedua), ditampilkan di bawah nama pesantren pada kop dokumen.
            </p>
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-[#53625C]">Jenjang Utama</label>
            <select
              value={form.SCHOOL_LEVEL}
              onChange={(e) => setForm({ ...form, SCHOOL_LEVEL: e.target.value as SchoolLevel })}
              className="h-9 w-full rounded-md border border-[#DED7C8] bg-white px-3 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
            >
              <option value="WUSTHA">WUSTHA</option>
              <option value="ULYA">ULYA</option>
              <option value="'ALY">&apos;ALY</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#53625C]">
              No. Statistik (SPM / NSPP / NSM)
            </label>
            <input
              value={form.STATISTIC_NUMBER || ''}
              onChange={(e) => setForm({ ...form, STATISTIC_NUMBER: e.target.value })}
              placeholder="Contoh: 232333050016"
              className="h-9 w-full rounded-md border border-[#DED7C8] bg-white px-3 font-mono text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#53625C]">NPSN</label>
            <input
              value={form.NPSN}
              onChange={(e) => setForm({ ...form, NPSN: e.target.value })}
              placeholder="Contoh: 69952855"
              className="h-9 w-full rounded-md border border-[#DED7C8] bg-white px-3 font-mono text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-[#53625C]">Alamat Sekolah</label>
            <input
              value={form.SCHOOL_ADDRESS}
              onChange={(e) => setForm({ ...form, SCHOOL_ADDRESS: e.target.value })}
              className="h-9 w-full rounded-md border border-[#DED7C8] bg-white px-3 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-[#53625C]">Kota (Untuk Rapor)</label>
            <input
              value={form.CITY}
              onChange={(e) => setForm({ ...form, CITY: e.target.value })}
              className="h-9 w-full rounded-md border border-[#DED7C8] bg-white px-3 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#53625C]">
              Nama Pengasuh Pondok (شيخ المعهد)
            </label>
            <input
              value={form.SHEIKH_NAME}
              onChange={(e) => setForm({ ...form, SHEIKH_NAME: e.target.value })}
              className="h-9 w-full rounded-md border border-[#DED7C8] bg-white px-3 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#53625C]">
              Upload Tanda Tangan Pengasuh Pondok (PNG/JPG)
            </label>
            <div className="flex items-center gap-3">
              {form.SHEIKH_SIGNATURE && (
                <div className="flex items-center gap-2 rounded-md border border-[#DED7C8] bg-[#FCFAF6] p-1.5">
                  <img
                    src={form.SHEIKH_SIGNATURE}
                    alt="TTD Pengasuh"
                    className="h-10 max-w-[100px] object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, SHEIKH_SIGNATURE: '' })}
                    className="text-[#C53030] hover:text-red-800"
                    title="Hapus TTD"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              )}
              <input
                type="file"
                accept="image/png,image/jpeg"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  const b64 = await imageFileToBase64(f);
                  setForm((p) => ({ ...p, SHEIKH_SIGNATURE: b64 }));
                }}
                className="text-xs text-[#53625C] file:mr-2 file:rounded-md file:border-0 file:bg-[#0A5C43] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#53625C]">
              Nama Kepala Sekolah (مدير المعادلة)
            </label>
            <input
              value={form.PRINCIPAL_NAME}
              onChange={(e) => setForm({ ...form, PRINCIPAL_NAME: e.target.value })}
              className="h-9 w-full rounded-md border border-[#DED7C8] bg-white px-3 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#53625C]">
              Upload Tanda Tangan Kepala Muadalah (PNG/JPG)
            </label>
            <div className="flex items-center gap-3">
              {form.PRINCIPAL_SIGNATURE && (
                <div className="flex items-center gap-2 rounded-md border border-[#DED7C8] bg-[#FCFAF6] p-1.5">
                  <img
                    src={form.PRINCIPAL_SIGNATURE}
                    alt="TTD Kepala Muadalah"
                    className="h-10 max-w-[100px] object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, PRINCIPAL_SIGNATURE: '' })}
                    className="text-[#C53030] hover:text-red-800"
                    title="Hapus TTD"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              )}
              <input
                type="file"
                accept="image/png,image/jpeg"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  const b64 = await imageFileToBase64(f);
                  setForm((p) => ({ ...p, PRINCIPAL_SIGNATURE: b64 }));
                }}
                className="text-xs text-[#53625C] file:mr-2 file:rounded-md file:border-0 file:bg-[#0A5C43] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#53625C]">
              NIP Kepala Sekolah
            </label>
            <input
              value={form.PRINCIPAL_NIP}
              onChange={(e) => setForm({ ...form, PRINCIPAL_NIP: e.target.value })}
              className="h-9 w-full rounded-md border border-[#DED7C8] bg-white px-3 font-mono text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-[#53625C]">
              Logo Sekolah (Opsional)
            </label>
            <div className="flex items-center gap-3">
              {form.LOGO_FILE_ID && (
                <div className="flex items-center gap-2 rounded-md border border-[#DED7C8] bg-[#FCFAF6] p-1.5">
                  <img
                    src={form.LOGO_FILE_ID}
                    alt="Logo"
                    className="h-10 w-10 object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, LOGO_FILE_ID: '' })}
                    className="text-[#C53030] hover:text-red-800"
                    title="Hapus Logo"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              )}
              <input
                type="file"
                accept="image/*"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  const b64 = await imageFileToBase64(f);
                  setForm((p) => ({ ...p, LOGO_FILE_ID: b64 }));
                }}
                className="text-xs text-[#53625C] file:mr-2 file:rounded-md file:border-0 file:bg-[#0A5C43] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
              />
            </div>
          </div>
        </form>
      )}

      {/* TAB 2: Pengaturan Nilai (Variation 2 Compact 2-Column Editorial Layout) */}
      {tab === 'grading' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12 xl:items-start">
          {/* KOLOM KIRI: Kategori & Bobot + Rumus Konversi per Kelompok */}
          <div className="space-y-4 xl:col-span-6">
            {/* Card 1: Kategori Penilaian & Bobot Nilai Mapel */}
            <div className="rounded-lg border border-[#DED7C8] bg-white p-4 shadow-[0_1px_2px_rgba(27,36,33,0.03)]">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#1B2421]">
                    Kategori Penilaian &amp; Bobot Nilai Mapel
                  </h3>
                  <p className="mt-0.5 text-xs text-[#53625C]">
                    Atur kategori penilaian (<strong>PTS</strong>, <strong>Sumatif</strong>,{' '}
                    <strong>Harian</strong>). Kategori <strong>PAS</strong> terkunci wajib.
                  </p>
                </div>
                <span
                  className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                    Math.abs(totalAssessmentWeight - 100) <= 0.01
                      ? 'border-[#0A5C43]/30 bg-[#E8F3EE] text-[#0A5C43]'
                      : 'border-red-300 bg-red-50 text-[#C53030]'
                  }`}
                >
                  Total: {Math.round(totalAssessmentWeight * 100) / 100}%
                  {Math.abs(totalAssessmentWeight - 100) > 0.01 && ' (Harus 100%)'}
                </span>
              </div>

              <div className="max-h-72 overflow-auto rounded-md border border-[#DED7C8]">
                <table data-compact="true" className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-20 bg-[#063828] text-white">
                    <tr className="border-b border-white/10 text-[11px] font-semibold uppercase tracking-wider text-white">
                      <th className="w-10 px-2.5 py-2 text-center">No</th>
                      <th className="px-2.5 py-2">Nama Kategori</th>
                      <th className="w-28 px-2.5 py-2">Bobot (%)</th>
                      <th className="w-24 px-2.5 py-2 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECE6DA]">
                    {assessmentCategories.map((cat, idx) => {
                      const isPas = cat.id === 'PAS' || cat.locked;
                      return (
                        <tr key={cat.id} className={isPas ? 'bg-[#FCFAF6]' : 'hover:bg-[#FCFAF6]'}>
                          <td className="px-2.5 py-1.5 text-center font-mono text-xs text-[#53625C]">
                            {idx + 1}
                          </td>
                          <td className="px-2.5 py-1.5">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={cat.name}
                                disabled={isPas}
                                placeholder="PTS, Sumatif, Harian..."
                                onChange={(e) =>
                                  handleUpdateAssessmentCategory(idx, { name: e.target.value })
                                }
                                className="h-7 w-full rounded border border-[#DED7C8] bg-white px-2 text-xs font-semibold text-[#1B2421] focus:border-[#0A5C43] focus:outline-none disabled:bg-[#F4F1EA] disabled:text-[#53625C]"
                              />
                              {isPas && (
                                <span className="inline-flex shrink-0 items-center gap-1 rounded border border-[#EEDBB3] bg-[#FDF7E7] px-1.5 py-0.5 text-[10px] font-bold text-[#C28B1E]">
                                  <Lock className="h-2.5 w-2.5" />
                                  Wajib
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-2.5 py-1.5">
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step="any"
                                value={cat.weight}
                                onChange={(e) =>
                                  handleUpdateAssessmentCategory(idx, {
                                    weight: Number(e.target.value),
                                  })
                                }
                                className="h-7 w-16 rounded border border-[#DED7C8] bg-white px-1.5 text-center font-mono text-xs font-semibold text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                              />
                              <span className="font-mono text-xs font-semibold text-[#53625C]">
                                %
                              </span>
                            </div>
                          </td>
                          <td className="px-2.5 py-1.5 text-right">
                            {isPas ? (
                              <span
                                title="Kategori PAS tidak dapat dihapus"
                                className="inline-flex cursor-not-allowed items-center gap-1 rounded border border-[#DED7C8] bg-[#F4F1EA] px-2 py-0.5 text-[10.5px] font-medium text-[#53625C]"
                              >
                                <Lock className="h-2.5 w-2.5" />
                                <span>Terkunci</span>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleDeleteAssessmentCategory(idx)}
                                title={`Hapus kategori ${cat.name}`}
                                className="inline-flex items-center gap-1 rounded border border-red-200 bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[#C53030] hover:bg-red-50"
                              >
                                <Trash2 className="h-2.5 w-2.5" />
                                <span>Hapus</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#ECE6DA] pt-2.5">
                <button
                  type="button"
                  onClick={() => handleAddAssessmentCategory()}
                  className="inline-flex h-7 items-center gap-1 rounded-md bg-[#0A5C43] px-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#074532]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Tambah Kategori</span>
                </button>
                {(['PTS', 'Sumatif', 'Harian'] as const).map((preset) => {
                  const alreadyExists = assessmentCategories.some(
                    (c) => c.name.trim().toLowerCase() === preset.toLowerCase()
                  );
                  if (alreadyExists) return null;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => handleAddAssessmentCategory(preset)}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-[#DED7C8] bg-[#FCFAF6] px-2.5 text-xs font-semibold text-[#0A5C43] transition-colors hover:bg-[#E8F3EE]"
                    >
                      <Plus className="h-3 w-3" />
                      <span>{preset}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Card 2: Rumus Konversi per Kelompok Mapel */}
            <div className="rounded-lg border border-[#DED7C8] bg-white p-4 shadow-[0_1px_2px_rgba(27,36,33,0.03)]">
              <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#1B2421]">
                    Rumus Konversi per Kelompok Mapel
                  </h3>
                      </div>
                <span
                  title="Konversi = TargetMin + ((Asli - AsliMin) / (AsliMax - AsliMin)) * (TargetMax - TargetMin)"
                  className="rounded border border-[#DED7C8] bg-[#F4F1EA] px-2 py-0.5 font-mono text-xs font-semibold text-[#0A5C43]"
                >
                  Linier Min–Max
                </span>
              </div>

              <div className="max-h-80 overflow-auto rounded-md border border-[#DED7C8]">
                <table data-compact="true" className="w-full text-left text-xs">
                  <thead className="sticky top-0 z-20 bg-[#063828] text-white">
                    <tr className="border-b border-white/10 text-xs font-semibold uppercase tracking-wider text-white">
                      <th className="px-2.5 py-2">Kelompok Mapel</th>
                      <th className="w-20 min-w-[4.5rem] px-1.5 py-2 text-center">Asli Min</th>
                      <th className="w-20 min-w-[4.5rem] px-1.5 py-2 text-center">Asli Max</th>
                      <th className="w-20 min-w-[4.5rem] px-1.5 py-2 text-center">Tgt Min</th>
                      <th className="w-20 min-w-[4.5rem] px-1.5 py-2 text-center">Tgt Max</th>
                      <th className="w-40 px-2 py-2 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECE6DA]">
                    {/* Baris Default Global */}
                    <tr className="bg-[#FCFAF6] hover:bg-[#FCFAF6]">
                      <td className="px-2.5 py-1.5">
                        <div className="font-bold text-[#1B2421]">Default / Lainnya</div>
                        <div className="text-[10.5px] text-[#53625C]">Acuan standar</div>
                      </td>
                      <td className="px-1 py-1.5">
                        <input
                          type="number"
                          step="any"
                          value={form.CONVERSION_ORIG_MIN ?? 0}
                          onChange={(e) =>
                            setForm({ ...form, CONVERSION_ORIG_MIN: Number(e.target.value) })
                          }
                          aria-label="Default Asli Min"
                          className="h-7 w-full rounded border border-[#DED7C8] bg-white px-1 text-center font-mono text-xs font-semibold text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                        />
                      </td>
                      <td className="px-1 py-1.5">
                        <input
                          type="number"
                          step="any"
                          value={form.CONVERSION_ORIG_MAX ?? 100}
                          onChange={(e) =>
                            setForm({ ...form, CONVERSION_ORIG_MAX: Number(e.target.value) })
                          }
                          aria-label="Default Asli Max"
                          className="h-7 w-full rounded border border-[#DED7C8] bg-white px-1 text-center font-mono text-xs font-semibold text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                        />
                      </td>
                      <td className="px-1 py-1.5">
                        <input
                          type="number"
                          step="any"
                          value={form.CONVERSION_TARGET_MIN ?? 75}
                          onChange={(e) =>
                            setForm({ ...form, CONVERSION_TARGET_MIN: Number(e.target.value) })
                          }
                          aria-label="Default Target Min"
                          className="h-7 w-full rounded border border-[#DED7C8] bg-white px-1 text-center font-mono text-xs font-semibold text-[#0A5C43] focus:border-[#0A5C43] focus:outline-none"
                        />
                      </td>
                      <td className="px-1 py-1.5">
                        <input
                          type="number"
                          step="any"
                          value={form.CONVERSION_TARGET_MAX ?? 95}
                          onChange={(e) =>
                            setForm({ ...form, CONVERSION_TARGET_MAX: Number(e.target.value) })
                          }
                          aria-label="Default Target Max"
                          className="h-7 w-full rounded border border-[#DED7C8] bg-white px-1 text-center font-mono text-xs font-semibold text-[#0A5C43] focus:border-[#0A5C43] focus:outline-none"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setSimulationGroup('');
                            setShowSimulationModal(true);
                          }}
                          title="Tampilkan simulasi konversi Default / Lainnya"
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-[#0A5C43]/30 bg-[#E8F3EE] px-2.5 py-1 text-xs font-semibold text-[#0A5C43] transition-colors hover:bg-[#d8ebe2]"
                        >
                          <Calculator className="h-3.5 w-3.5 shrink-0" />
                          <span>Simulasi</span>
                        </button>
                      </td>
                    </tr>

                    {/* Baris per Kelompok Mapel */}
                    {subjectGroupsForConversion.map((grp) => {
                      const rule = resolveGroupRule(grp);
                      const isCustom = hasCustomGroupRule(grp);
                      return (
                        <tr key={grp} className="hover:bg-[#FCFAF6]">
                          <td className="px-2.5 py-1.5">
                            <div className="font-semibold text-[#1B2421]">{grp}</div>
                            <div className="text-[10.5px]">
                              {isCustom ? (
                                <span className="font-semibold text-[#0A5C43]">
                                  Kustom kelompok
                                </span>
                              ) : (
                                <span className="text-[#53625C]">Mengikuti Default</span>
                              )}
                            </div>
                          </td>
                          <td className="px-1 py-1.5">
                            <input
                              type="number"
                              step="any"
                              value={rule.origMin}
                              onChange={(e) =>
                                handleUpdateGroupRule(grp, { origMin: Number(e.target.value) })
                              }
                              aria-label={`${grp} Asli Min`}
                              className="h-7 w-full rounded border border-[#DED7C8] bg-white px-1 text-center font-mono text-xs font-semibold text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </td>
                          <td className="px-1 py-1.5">
                            <input
                              type="number"
                              step="any"
                              value={rule.origMax}
                              onChange={(e) =>
                                handleUpdateGroupRule(grp, { origMax: Number(e.target.value) })
                              }
                              aria-label={`${grp} Asli Max`}
                              className="h-7 w-full rounded border border-[#DED7C8] bg-white px-1 text-center font-mono text-xs font-semibold text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </td>
                          <td className="px-1 py-1.5">
                            <input
                              type="number"
                              step="any"
                              value={rule.targetMin}
                              onChange={(e) =>
                                handleUpdateGroupRule(grp, { targetMin: Number(e.target.value) })
                              }
                              aria-label={`${grp} Target Min`}
                              className="h-7 w-full rounded border border-[#DED7C8] bg-white px-1 text-center font-mono text-xs font-semibold text-[#0A5C43] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </td>
                          <td className="px-1 py-1.5">
                            <input
                              type="number"
                              step="any"
                              value={rule.targetMax}
                              onChange={(e) =>
                                handleUpdateGroupRule(grp, { targetMax: Number(e.target.value) })
                              }
                              aria-label={`${grp} Target Max`}
                              className="h-7 w-full rounded border border-[#DED7C8] bg-white px-1 text-center font-mono text-xs font-semibold text-[#0A5C43] focus:border-[#0A5C43] focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {isCustom && (
                                <button
                                  type="button"
                                  title={`Kembalikan ${grp} ke rumus Default`}
                                  onClick={() => handleResetGroupRule(grp)}
                                  className="whitespace-nowrap rounded border border-[#DED7C8] bg-white px-2 py-1 text-xs font-semibold text-[#53625C] hover:bg-[#ECE6DA]/50"
                                >
                                  Reset
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setSimulationGroup(grp);
                                  setShowSimulationModal(true);
                                }}
                                title={`Tampilkan simulasi konversi ${grp}`}
                                className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-[#0A5C43]/30 bg-[#E8F3EE] px-2.5 py-1 text-xs font-semibold text-[#0A5C43] transition-colors hover:bg-[#d8ebe2]"
                              >
                                <Calculator className="h-3.5 w-3.5 shrink-0" />
                                <span>Simulasi</span>
                              </button>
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

          {/* KOLOM KANAN: Peringkat & Format + Simulasi 10 Angka + Predikat Arab/Syakhsiyah/Ekstra */}
          <div className="space-y-4 xl:col-span-6">
            {/* Card 3: Peringkat & Format Nilai (Baris Inline Side-by-Side) */}
            <div className="rounded-lg border border-[#DED7C8] bg-white p-4 shadow-[0_1px_2px_rgba(27,36,33,0.03)]">
              <div className="mb-2.5">
                <h3 className="text-sm font-bold text-[#1B2421]">
                  Peringkat &amp; Format Nilai
                </h3>
                <p className="mt-0.5 text-xs text-[#53625C]">
                  Skala nilai input, dasar pemeringkatan kelas, dan format angka rapor.
                </p>
              </div>
              <div className="divide-y divide-[#ECE6DA]">
                <div className="grid grid-cols-1 items-center gap-2 py-2 sm:grid-cols-[175px_1fr]">
                  <label className="text-xs font-semibold text-[#53625C]">
                    Jenis Angka Nilai Mapel
                  </label>
                  <select
                    value={form.SCORE_SCALE || 'PULUHAN'}
                    onChange={(e) => {
                      const nextScale = e.target.value as ScoreScaleMode;
                      const cfg = getScoreScaleConfig(nextScale);
                      setForm((prev) => {
                        const nextOrigMax =
                          nextScale === 'SATUAN' && Number(prev.CONVERSION_ORIG_MAX) === 100
                            ? 10
                            : nextScale === 'PULUHAN' && Number(prev.CONVERSION_ORIG_MAX) === 10
                              ? 100
                              : prev.CONVERSION_ORIG_MAX;
                        const prevByGroup = prev.CONVERSION_BY_GROUP || {};
                        const nextByGroup: Record<string, SubjectGroupConversionRule> = {};
                        for (const [k, r] of Object.entries(prevByGroup)) {
                          const updatedMax =
                            nextScale === 'SATUAN' && Number(r.origMax) === 100
                              ? 10
                              : nextScale === 'PULUHAN' && Number(r.origMax) === 10
                                ? 100
                                : r.origMax;
                          nextByGroup[k] = { ...r, origMax: updatedMax };
                        }
                        return {
                          ...prev,
                          SCORE_SCALE: nextScale,
                          CONVERSION_ORIG_MAX: nextOrigMax,
                          CONVERSION_BY_GROUP: nextByGroup,
                          GRADE_CATEGORIES: convertGradeCategoriesForScale(
                            prev.GRADE_CATEGORIES,
                            nextScale
                          ),
                        };
                      });
                      onToast(
                        'info',
                        `Jenis angka diubah ke ${cfg.label}. Rentang predikat & skala konversi ikut disesuaikan (klik Simpan Pengaturan untuk menyimpan).`
                      );
                    }}
                    className="h-8 w-full rounded-md border border-[#DED7C8] bg-white px-2.5 text-xs font-semibold text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                  >
                    <option value="PULUHAN">Puluhan (10–100)</option>
                    <option value="SATUAN">Satuan (1–10)</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 items-center gap-2 py-2 sm:grid-cols-[175px_1fr]">
                  <label className="text-xs font-semibold text-[#53625C]">
                    Basis Peringkat Kelas
                  </label>
                  <select
                    value={form.RANK_BASIS}
                    onChange={(e) =>
                      setForm({ ...form, RANK_BASIS: e.target.value as RankBasis })
                    }
                    className="h-8 w-full rounded-md border border-[#DED7C8] bg-white px-2.5 text-xs font-semibold text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                  >
                    <option value="TOTAL">Total Nilai</option>
                    <option value="AVERAGE">Rata-rata Nilai</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 items-center gap-2 pt-2 sm:grid-cols-[175px_1fr]">
                  <label className="text-xs font-semibold text-[#53625C]">
                    Format Pembulatan
                  </label>
                  <select
                    value={form.SCORE_ROUNDING || 'DECIMAL'}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        SCORE_ROUNDING: e.target.value as ScoreRoundingMode,
                      })
                    }
                    className="h-8 w-full rounded-md border border-[#DED7C8] bg-white px-2.5 text-xs font-semibold text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                  >
                    <option value="DECIMAL">
                      Desimal / Koma ({(form.SCORE_SCALE || 'PULUHAN') === 'SATUAN' ? '8.5' : '85.5'})
                    </option>
                    <option value="ROUND">
                      Bilangan Bulat ({(form.SCORE_SCALE || 'PULUHAN') === 'SATUAN' ? '9' : '86'})
                    </option>
                  </select>
                </div>
              </div>
            </div>

            {/* Card 5: Predikat Arab & Ekstrakurikuler (Split 1.45fr / 1fr) */}
            <div className="rounded-lg border border-[#DED7C8] bg-white p-4 shadow-[0_1px_2px_rgba(27,36,33,0.03)]">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-[1.45fr_1fr]">
                {/* Kiri: Rentang Nilai & Predikat Arab */}
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#1B2421]">
                      Predikat Arab
                    </h3>
                    <button
                      type="button"
                      onClick={() =>
                        setForm({
                          ...form,
                          GRADE_CATEGORIES: [
                            ...form.GRADE_CATEGORIES,
                            { min: 0, max: 0, labelArab: 'جديد', labelIndo: '' },
                          ],
                        })
                      }
                      className="inline-flex h-7 items-center gap-1 rounded bg-[#0A5C43] px-2 text-[11px] font-semibold text-white transition-colors hover:bg-[#074532]"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Tambah</span>
                    </button>
                  </div>
                  <div className="max-h-64 overflow-auto rounded-md border border-[#DED7C8]">
                    <table data-compact="true" className="w-full text-left text-xs">
                      <thead className="sticky top-0 z-20 bg-[#063828] text-white">
                        <tr className="border-b border-white/10 text-[11px] font-semibold uppercase tracking-wider text-white">
                          <SortableTh
                            label="Min"
                            sortKey="min"
                            sort={gradeCatSort}
                            onSort={handleSortGradeCategories}
                            defaultDir="desc"
                            className="w-16 px-2 py-1.5"
                          />
                          <SortableTh
                            label="Max"
                            sortKey="max"
                            sort={gradeCatSort}
                            onSort={handleSortGradeCategories}
                            defaultDir="desc"
                            className="w-16 px-2 py-1.5"
                          />
                          <SortableTh
                            label="Predikat"
                            sortKey="labelArab"
                            sort={gradeCatSort}
                            onSort={handleSortGradeCategories}
                            className="px-2 py-1.5"
                          />
                          <th className="w-8 px-1.5 py-1.5"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#ECE6DA]">
                        {form.GRADE_CATEGORIES.map((cat, idx) => (
                          <tr key={idx} className="hover:bg-[#FCFAF6]">
                            <td className="px-1.5 py-1">
                              <input
                                type="number"
                                step="any"
                                value={cat.min}
                                onChange={(e) => {
                                  const next = [...form.GRADE_CATEGORIES];
                                  next[idx] = { ...cat, min: Number(e.target.value) };
                                  setForm({ ...form, GRADE_CATEGORIES: next });
                                }}
                                className="h-7 w-full rounded border border-[#DED7C8] bg-white px-1 text-center font-mono text-xs font-semibold text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                              />
                            </td>
                            <td className="px-1.5 py-1">
                              <input
                                type="number"
                                step="any"
                                value={cat.max}
                                onChange={(e) => {
                                  const next = [...form.GRADE_CATEGORIES];
                                  next[idx] = { ...cat, max: Number(e.target.value) };
                                  setForm({ ...form, GRADE_CATEGORIES: next });
                                }}
                                className="h-7 w-full rounded border border-[#DED7C8] bg-white px-1 text-center font-mono text-xs font-semibold text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                              />
                            </td>
                            <td className="px-1.5 py-1">
                              <input
                                dir="rtl"
                                value={cat.labelArab}
                                onChange={(e) => {
                                  const next = [...form.GRADE_CATEGORIES];
                                  next[idx] = { ...cat, labelArab: e.target.value };
                                  setForm({ ...form, GRADE_CATEGORIES: next });
                                }}
                                className="font-arabic h-7 w-full rounded border border-[#DED7C8] bg-white px-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                              />
                            </td>
                            <td className="px-1.5 py-1 text-center">
                              <button
                                type="button"
                                onClick={() =>
                                  setForm({
                                    ...form,
                                    GRADE_CATEGORIES: form.GRADE_CATEGORIES.filter((_, i) => i !== idx),
                                  })
                                }
                                title="Hapus baris"
                                className="text-[#C53030] hover:text-red-800"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Kanan: Syakhsiyah & Ekstrakurikuler stacked tag panels */}
                <div className="space-y-3">
                  {/* Syakhsiyah */}
                  <div className="rounded-md border border-[#DED7C8] bg-[#FCFAF6] p-2.5">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#0A5C43]">
                        Syakhsiyah
                      </h4>
                      <button
                        type="button"
                        onClick={() =>
                          setForm({
                            ...form,
                            SYAKHSIYAH_CATEGORIES: [
                              ...form.SYAKHSIYAH_CATEGORIES,
                              { labelArab: '', labelIndo: '' },
                            ],
                          })
                        }
                        className="inline-flex h-6 items-center gap-0.5 rounded bg-[#0A5C43] px-2 text-[10.5px] font-semibold text-white hover:bg-[#074532]"
                      >
                        <Plus className="h-2.5 w-2.5" />
                        <span>Tambah</span>
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {form.SYAKHSIYAH_CATEGORIES.map((opt, idx) => (
                        <div key={idx} className="flex items-center gap-1">
                          <input
                            dir="rtl"
                            value={opt.labelArab}
                            onChange={(e) => {
                              const next = [...form.SYAKHSIYAH_CATEGORIES];
                              next[idx] = { ...opt, labelArab: e.target.value };
                              setForm({ ...form, SYAKHSIYAH_CATEGORIES: next });
                            }}
                            placeholder="Predikat..."
                            className="font-arabic h-7 w-full rounded border border-[#DED7C8] bg-white px-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                          />
                          {form.SYAKHSIYAH_CATEGORIES.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setForm({
                                  ...form,
                                  SYAKHSIYAH_CATEGORIES: form.SYAKHSIYAH_CATEGORIES.filter(
                                    (_, i) => i !== idx
                                  ),
                                })
                              }
                              title="Hapus pilihan"
                              className="shrink-0 rounded p-1 text-[#C53030] hover:bg-red-50"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Ekstrakurikuler */}
                  <div className="rounded-md border border-[#DED7C8] bg-[#FCFAF6] p-2.5">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#0A5C43]">
                        Ekstrakurikuler
                      </h4>
                      <button
                        type="button"
                        onClick={() =>
                          setForm({
                            ...form,
                            EXTRA_CATEGORIES: [
                              ...form.EXTRA_CATEGORIES,
                              { labelArab: '', labelIndo: '' },
                            ],
                          })
                        }
                        className="inline-flex h-6 items-center gap-0.5 rounded bg-[#0A5C43] px-2 text-[10.5px] font-semibold text-white hover:bg-[#074532]"
                      >
                        <Plus className="h-2.5 w-2.5" />
                        <span>Tambah</span>
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {form.EXTRA_CATEGORIES.map((opt, idx) => (
                        <div key={idx} className="flex items-center gap-1">
                          <input
                            dir="rtl"
                            value={opt.labelArab}
                            onChange={(e) => {
                              const next = [...form.EXTRA_CATEGORIES];
                              next[idx] = { ...opt, labelArab: e.target.value };
                              setForm({ ...form, EXTRA_CATEGORIES: next });
                            }}
                            placeholder="Predikat..."
                            className="font-arabic h-7 w-full rounded border border-[#DED7C8] bg-white px-2 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                          />
                          {form.EXTRA_CATEGORIES.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setForm({
                                  ...form,
                                  EXTRA_CATEGORIES: form.EXTRA_CATEGORIES.filter((_, i) => i !== idx),
                                })
                              }
                              title="Hapus pilihan"
                              className="shrink-0 rounded p-1 text-[#C53030] hover:bg-red-50"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Link Pendukung */}
      {tab === 'links' && (
        <div className="space-y-4 rounded-lg border border-[#DED7C8] bg-white p-5 shadow-[0_1px_2px_rgba(27,36,33,0.03)]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#0A5C43]/25 bg-[#E8F3EE] text-[#0A5C43]">
                <Link2 className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#1B2421]">
                  Link Pendukung (Website &amp; Aplikasi Terkait)
                </h3>
                <p className="mt-0.5 text-xs text-[#53625C]">
                  Tambahkan alamat website resmi pesantren, portal pendaftaran, media belajar, atau aplikasi pendukung lainnya. Daftar ini tampil langsung pada tombol dropdown <strong>&ldquo;Link&rdquo;</strong> di Dashboard.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleAddSupportLink}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-[#0A5C43] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#074532]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Tambah Link</span>
            </button>
          </div>

          {supportLinksList.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#DED7C8] bg-[#FCFAF6] px-6 py-10 text-center">
              <Globe className="mx-auto h-8 w-8 text-[#53625C]/60" />
              <p className="mt-2 text-sm font-semibold text-[#1B2421]">
                Belum ada link pendukung yang ditambahkan
              </p>
              <p className="mt-1 text-xs text-[#53625C]">
                Klik tombol <strong>Tambah Link</strong> untuk menambahkan website atau aplikasi pendukung sekolah.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {supportLinksList.map((link, idx) => {
                const rawUrl = String(link.url || '').trim();
                const previewSafeUrl = normalizeSupportLinkUrl(rawUrl);
                const hasUrlError = Boolean(rawUrl) && !previewSafeUrl;
                return (
                  <div
                    key={link.id || idx}
                    className="rounded-lg border border-[#DED7C8] bg-white p-4 shadow-[0_1px_2px_rgba(27,36,33,0.02)]"
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#ECE6DA] pb-2">
                      <span className="font-mono text-xs font-bold text-[#0A5C43]">
                        Link #{idx + 1}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {previewSafeUrl && (
                          <a
                            href={previewSafeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-[#DED7C8] bg-[#FCFAF6] px-2.5 py-1 text-[11px] font-semibold text-[#0A5C43] hover:bg-[#E8F3EE]"
                          >
                            <ExternalLink className="h-3 w-3" />
                            <span>Uji Buka</span>
                          </a>
                        )}
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveSupportLink(idx, -1)}
                          title="Pindah ke atas"
                          className="rounded border border-[#DED7C8] bg-white p-1 text-[#53625C] hover:bg-[#FCFAF6] disabled:opacity-40"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === supportLinksList.length - 1}
                          onClick={() => handleMoveSupportLink(idx, 1)}
                          title="Pindah ke bawah"
                          className="rounded border border-[#DED7C8] bg-white p-1 text-[#53625C] hover:bg-[#FCFAF6] disabled:opacity-40"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSupportLink(idx)}
                          title="Hapus link"
                          className="rounded border border-red-200 bg-white p-1 text-[#C53030] hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                      <div className="md:col-span-4">
                        <label className="mb-1 block text-xs font-semibold text-[#53625C]">
                          Nama Website / Aplikasi *
                        </label>
                        <input
                          value={link.label}
                          maxLength={80}
                          onChange={(e) =>
                            handleUpdateSupportLink(idx, { label: e.target.value })
                          }
                          placeholder="Contoh: Portal Resmi Pesantren"
                          className="h-9 w-full rounded-md border border-[#DED7C8] bg-white px-3 text-sm text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                        />
                      </div>
                      <div className="md:col-span-5">
                        <label className="mb-1 block text-xs font-semibold text-[#53625C]">
                          Alamat URL (http / https) *
                        </label>
                        <input
                          value={link.url}
                          maxLength={500}
                          onChange={(e) =>
                            handleUpdateSupportLink(idx, { url: e.target.value })
                          }
                          placeholder="https://contoh.sch.id"
                          className={`h-9 w-full rounded-md border bg-white px-3 font-mono text-xs text-[#1B2421] focus:outline-none ${
                            hasUrlError ? 'border-red-400 focus:border-[#C53030]' : 'border-[#DED7C8] focus:border-[#0A5C43]'
                          }`}
                        />
                        {hasUrlError && (
                          <p className="mt-1 text-[11px] font-medium text-[#C53030]">
                            URL tidak valid. Gunakan domain lengkap seperti https://domain.id
                          </p>
                        )}
                      </div>
                      <div className="md:col-span-3">
                        <label className="mb-1 block text-xs font-semibold text-[#53625C]">
                          Keterangan (Opsional)
                        </label>
                        <input
                          value={link.description || ''}
                          maxLength={160}
                          onChange={(e) =>
                            handleUpdateSupportLink(idx, { description: e.target.value })
                          }
                          placeholder="PPDB / Perpustakaan"
                          className="h-9 w-full rounded-md border border-[#DED7C8] bg-white px-3 text-xs text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ECE6DA] pt-4">
            <span className="text-xs text-[#53625C]">
              Total tersusun: <strong className="font-mono text-[#1B2421]">{supportLinksList.length}</strong> / 50 link pendukung
            </span>
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSaveSettings()}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-[#0A5C43] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#074532] disabled:opacity-60"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saving ? 'Menyimpan...' : 'Simpan Link Pendukung'}</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 4: Google Drive & Script (Gratis Tanpa Billing) */}
      {tab === 'sync' && (
        <div className="space-y-4">
          {/* Webhook Sync Panel */}
          <div className="rounded-lg border border-[#DED7C8] bg-white p-5 shadow-[0_1px_2px_rgba(27,36,33,0.03)]">
            <h3 className="text-sm font-bold text-[#1B2421]">
              Sinkronisasi Gratis ke Google Sheets via Apps Script Webhook
            </h3>
            <p className="mt-1 text-xs text-[#53625C]">
              100% gratis tanpa Google Cloud Billing. Pasang <code className="font-mono">SyncWebhook.gs</code> di Google Sheets Anda, lalu tempel URL Web App di bawah ini.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#53625C]">
                  URL Web App Google Apps Script
                </label>
                <input
                  value={form.APPS_SCRIPT_WEBHOOK_URL}
                  onChange={(e) =>
                    setForm({ ...form, APPS_SCRIPT_WEBHOOK_URL: e.target.value })
                  }
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="h-9 w-full rounded-md border border-[#DED7C8] bg-white px-3 font-mono text-xs text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#53625C]">
                  Sync Key Pengaman (Opsional)
                </label>
                <input
                  value={form.APPS_SCRIPT_SYNC_KEY}
                  onChange={(e) => setForm({ ...form, APPS_SCRIPT_SYNC_KEY: e.target.value })}
                  placeholder="Kosongkan jika SYNC_SECRET kosong"
                  className="h-9 w-full rounded-md border border-[#DED7C8] bg-white px-3 font-mono text-xs text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#1B2421]">
                <input
                  type="checkbox"
                  checked={form.GOOGLE_AUTO_SYNC}
                  onChange={(e) => setForm({ ...form, GOOGLE_AUTO_SYNC: e.target.checked })}
                  className="h-4 w-4 accent-[#0A5C43]"
                />
                <span>Aktifkan Auto-Sync Otomatis Setiap Ada Perubahan Data</span>
              </label>

              <div className="text-xs text-[#53625C]">
                Terakhir sinkron:{' '}
                <span className="font-mono font-semibold text-[#1B2421]">
                  {form.GOOGLE_LAST_SYNC ? formatDateTimeDDMMYYYY(form.GOOGLE_LAST_SYNC) : 'Belum pernah'}
                </span>
                {form.GOOGLE_SHEET_NAME && ` · Sheet: ${form.GOOGLE_SHEET_NAME}`}
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={syncing || !form.APPS_SCRIPT_WEBHOOK_URL}
                onClick={handlePush}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#0A5C43] px-3.5 text-xs font-semibold text-white hover:bg-[#074532] disabled:opacity-50"
              >
                <CloudUpload className="h-3.5 w-3.5" />
                <span>Push ke Sheets</span>
              </button>
              <button
                type="button"
                disabled={syncing || !form.APPS_SCRIPT_WEBHOOK_URL}
                onClick={handlePull}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#0A5C43] bg-white px-3.5 text-xs font-semibold text-[#0A5C43] hover:bg-[#E8F3EE] disabled:opacity-50"
              >
                <CloudDownload className="h-3.5 w-3.5" />
                <span>Pull dari Sheets</span>
              </button>
              {form.APPS_SCRIPT_WEBHOOK_URL && (
                <button
                  type="button"
                  onClick={() => setConfirmDisconnect(true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-red-200 bg-white px-3 text-xs font-semibold text-[#C53030] hover:bg-red-50"
                >
                  <Unlink className="h-3.5 w-3.5" />
                  <span>Putus Tautan</span>
                </button>
              )}
            </div>
          </div>

          {/* 13-Sheet Workbook Export / Import */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#DED7C8] bg-white p-5 shadow-[0_1px_2px_rgba(27,36,33,0.03)]">
            <div>
              <h3 className="text-sm font-bold text-[#1B2421]">
                Backup &amp; Restore Workbook Database 13-Sheet (.xlsx)
              </h3>
              <p className="mt-1 flex flex-wrap items-center gap-1 text-xs text-[#53625C]">
                <span>Ekspor seluruh 13 tabel database ke satu file</span>
                <ExcelIcon className="inline-block h-4 w-4" />
                <span>atau pulihkan database dari file backup 13-sheet.</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() =>
                  exportFullDatabaseWorkbook({ initialized: true, ...db } as ERaporDatabase)
                }
                title="Export Workbook 13-Sheet ke Excel"
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#0A5C43] px-3.5 text-xs font-semibold text-white hover:bg-[#074532]"
              >
                <ExcelIcon className="h-3.5 w-3.5" />
                <span>Export Workbook 13-Sheet</span>
              </button>
              <button
                type="button"
                onClick={() => workbookInputRef.current?.click()}
                title="Import Workbook 13-Sheet dari Excel"
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#DED7C8] bg-white px-3.5 text-xs font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
              >
                <ExcelIcon className="h-3.5 w-3.5" />
                <span>Import Workbook 13-Sheet</span>
              </button>
              <input
                ref={workbookInputRef}
                type="file"
                accept=".xlsx,.xls"
                onChange={handleImportWorkbook}
                className="hidden"
              />
            </div>
          </div>

          {/* Ready-to-Use Code.gs / Index.html / SyncWebhook.gs Viewer */}
          <div className="rounded-lg border border-[#DED7C8] bg-white p-5 shadow-[0_1px_2px_rgba(27,36,33,0.03)]">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {(['SyncWebhook.gs', 'Code.gs', 'Index.html'] as const).map((fname) => (
                  <button
                    key={fname}
                    type="button"
                    onClick={() => setActiveScriptView(fname)}
                    className={`rounded-md px-3 py-1.5 font-mono text-xs font-semibold ${
                      activeScriptView === fname
                        ? 'bg-[#0A5C43] text-white'
                        : 'border border-[#DED7C8] bg-white text-[#53625C] hover:bg-[#FCFAF6]'
                    }`}
                  >
                    {fname}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(scriptContent);
                    onToast('success', `Kode ${activeScriptView} disalin ke clipboard.`);
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#DED7C8] bg-white px-3 text-xs font-semibold text-[#1B2421] hover:bg-[#FCFAF6]"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Salin Kode</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadTextFile(activeScriptView, scriptContent)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#0A5C43] px-3 text-xs font-semibold text-white hover:bg-[#074532]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Unduh {activeScriptView}</span>
                </button>
              </div>
            </div>
            <pre className="max-h-72 overflow-auto rounded-md border border-[#DED7C8] bg-[#063828] p-4 font-mono text-xs text-emerald-100">
              {scriptContent}
            </pre>
          </div>
        </div>
      )}

      {/* TAB 5: Hapus Seluruh Data per Tahun Ajaran */}
      {tab === 'cleanup' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-red-200 bg-red-50/70 p-4">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-100 text-[#C53030]">
                <ShieldAlert className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-red-900">
                  Hapus Seluruh Data per Tahun Ajaran
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-red-800">
                  Fitur ini menghapus permanen seluruh data operasional pada tahun ajaran terpilih
                  (kelas, penempatan siswa, nilai mapel, rekap &amp; peringkat, absensi/syakhsiyah/tahfidz,
                  ekstrakurikuler, status rapor, serta biodata siswa yang hanya terdaftar di tahun ajaran tersebut).
                  Data pada tahun ajaran lain, master mata pelajaran, akun pengguna, dan pengaturan sekolah tetap aman.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-4 rounded-lg border border-[#DED7C8] bg-white p-5 shadow-[0_1px_2px_rgba(27,36,33,0.03)]">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:items-end">
              <div>
                <label className="mb-1.5 block text-xs font-bold text-[#1B2421]">
                  Pilih Tahun Ajaran yang Akan Dihapus Datanya
                </label>
                <select
                  value={deleteTargetYear}
                  onChange={(e) => setDeleteTargetYear(e.target.value)}
                  className="h-9 w-full rounded-md border border-[#DED7C8] bg-white px-3 font-mono text-sm font-semibold text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                >
                  {availableCleanupYears.length === 0 ? (
                    <option value="">Tidak ada tahun ajaran</option>
                  ) : (
                    availableCleanupYears.map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                        {yr === db.SETTINGS.ACTIVE_YEAR ? ' (Tahun Ajaran Aktif)' : ' (Arsip)'}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="rounded-md border border-[#DED7C8] bg-[#FCFAF6] px-4 py-2 text-xs text-[#53625C]">
                <div>
                  Status Tahun Ajaran:{' '}
                  <span
                    className={`font-bold ${
                      deleteTargetYear === db.SETTINGS.ACTIVE_YEAR
                        ? 'text-[#0A5C43]'
                        : 'text-[#C28B1E]'
                    }`}
                  >
                    {deleteTargetYear === db.SETTINGS.ACTIVE_YEAR
                      ? 'Tahun Ajaran Aktif'
                      : 'Tahun Ajaran Arsip (Nonaktif)'}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-[#53625C]">
                  Total dokumen terdampak:{' '}
                  <span className="font-mono font-bold text-[#1B2421]">
                    {cleanupSummary.totalRecords}
                  </span>{' '}
                  data
                </div>
              </div>
            </div>

            {/* Rincian Data yang Akan Dihapus */}
            <div>
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-[#53625C]">
                Rincian Data Tahun Ajaran {deleteTargetYear || '-'}
              </h4>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  { label: 'Data Kelas', count: cleanupSummary.classes },
                  { label: 'Penempatan Siswa (Enrollment)', count: cleanupSummary.enrollments },
                  { label: 'Siswa Eksklusif Tahun Ini', count: cleanupSummary.exclusiveStudents },
                  { label: 'Nilai Mapel', count: cleanupSummary.scores },
                  { label: 'Rekap & Peringkat', count: cleanupSummary.recaps },
                  { label: 'Absensi, Syakhsiyah & Tahfidz', count: cleanupSummary.notes },
                  { label: 'Ekstrakurikuler', count: cleanupSummary.extracurriculars },
                  { label: 'Berkas Status Rapor', count: cleanupSummary.reports },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="rounded-md border border-[#DED7C8] bg-[#FCFAF6] px-3 py-2"
                  >
                    <div className="text-[11px] font-medium text-[#53625C]">{item.label}</div>
                    <div className="mt-0.5 font-mono text-lg font-bold text-[#1B2421] tabular-nums">
                      {item.count}
                    </div>
                  </div>
                ))}
              </div>
              {cleanupSummary.multiYearStudents > 0 && (
                <p className="mt-2.5 text-xs text-[#53625C]">
                  Catatan: Terdapat{' '}
                  <span className="font-mono font-bold text-[#0A5C43]">
                    {cleanupSummary.multiYearStudents}
                  </span>{' '}
                  siswa yang juga memiliki riwayat di tahun ajaran lain — biodata induk siswa tersebut
                  tetap dipertahankan dan hanya penempatan/nilainya di tahun{' '}
                  <span className="font-mono font-semibold">{deleteTargetYear}</span> yang dihapus.
                </p>
              )}
            </div>

            {/* Opsi Hapus Master Tahun Ajaran (hanya untuk tahun arsip) */}
            <div className="rounded-md border border-[#DED7C8] bg-[#FCFAF6] p-3">
              <label
                className={`flex items-start gap-2.5 text-xs ${
                  canDeleteMasterYear
                    ? 'cursor-pointer text-[#1B2421]'
                    : 'cursor-not-allowed text-slate-400'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={!canDeleteMasterYear}
                  checked={deleteYearRecordToo}
                  onChange={(e) => setDeleteYearRecordToo(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[#C53030]"
                />
                <span>
                  <strong className="font-semibold">
                    Hapus juga entri Tahun Ajaran &ldquo;{deleteTargetYear}&rdquo; dari daftar master
                  </strong>
                  <span className="mt-0.5 block text-[11px]">
                    {deleteTargetYear === db.SETTINGS.ACTIVE_YEAR
                      ? 'Tidak tersedia untuk Tahun Ajaran Aktif agar sistem tetap memiliki tahun ajaran aktif.'
                      : db.ACADEMIC_YEARS.length <= 1
                        ? 'Tidak tersedia karena minimal harus tersisa 1 tahun ajaran di sistem.'
                        : 'Jika tidak dicentang, nama tahun ajaran tetap ada di daftar sehingga dapat langsung diisi/diimpor ulang.'}
                  </span>
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ECE6DA] pt-4">
              <span className="text-xs text-[#53625C]">
                Penghapusan memerlukan konfirmasi ketik kode verifikasi sebelum dieksekusi.
              </span>
              <button
                type="button"
                disabled={
                  !deleteTargetYear ||
                  (cleanupSummary.totalRecords === 0 && !deleteYearRecordToo)
                }
                onClick={() => {
                  setConfirmDeletePhrase('');
                  setConfirmDeleteYearOpen(true);
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#C53030] px-4 text-xs font-bold text-white shadow-xs transition-colors hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Hapus Seluruh Data Tahun {deleteTargetYear}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      </TabContentReveal>

      <ConfirmModal
        open={confirmDisconnect}
        danger
        title="Putus Tautan Google Sheets"
        message="Apakah Anda yakin ingin memutus URL Web App Google Sheets dari pengaturan?"
        confirmLabel="Putus Tautan"
        onConfirm={handleDisconnect}
        onCancel={() => setConfirmDisconnect(false)}
      />

      {/* Modal Konfirmasi Penghapusan Data per Tahun Ajaran */}
      {confirmDeleteYearOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-xl border border-red-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-100 text-[#C53030]">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#1B2421]">
                    Konfirmasi Hapus Data Tahun Ajaran {deleteTargetYear}
                  </h3>
                  <p className="text-xs font-medium text-[#C53030]">
                    Tindakan permanen — data yang dihapus tidak dapat dikembalikan.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={deletingYearData}
                onClick={() => setConfirmDeleteYearOpen(false)}
                className="rounded-lg p-1 text-[#53625C] hover:bg-[#ECE6DA] hover:text-[#1B2421] disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 rounded-lg border border-red-200 bg-[#FCFAF6] p-3.5 text-xs text-[#53625C]">
              <div className="font-bold text-[#1B2421]">Data yang akan dihapus permanen:</div>
              <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[11px]">
                <li>Kelas: {cleanupSummary.classes}</li>
                <li>Penempatan Siswa: {cleanupSummary.enrollments}</li>
                <li>Siswa Eksklusif: {cleanupSummary.exclusiveStudents}</li>
                <li>Nilai Mapel: {cleanupSummary.scores}</li>
                <li>Rekap &amp; Peringkat: {cleanupSummary.recaps}</li>
                <li>Catatan/Tahfidz: {cleanupSummary.notes}</li>
                <li>Ekstrakurikuler: {cleanupSummary.extracurriculars}</li>
                <li>Status Rapor: {cleanupSummary.reports}</li>
              </ul>
              {deleteYearRecordToo && canDeleteMasterYear && (
                <div className="mt-2 border-t border-red-100 pt-2 font-semibold text-[#C53030]">
                  + Master Tahun Ajaran {deleteTargetYear} juga akan dihapus.
                </div>
              )}
            </div>

            <div className="mt-4">
              <label className="mb-1.5 block text-xs font-semibold text-[#1B2421]">
                Ketik{' '}
                <code className="rounded bg-red-100 px-1.5 py-0.5 font-mono font-bold text-red-800">
                  {requiredDeletePhrase}
                </code>{' '}
                untuk melanjutkan:
              </label>
              <input
                type="text"
                autoFocus
                disabled={deletingYearData}
                value={confirmDeletePhrase}
                onChange={(e) => setConfirmDeletePhrase(e.target.value)}
                placeholder={requiredDeletePhrase}
                className="h-9 w-full rounded-md border border-[#DED7C8] bg-white px-3.5 font-mono text-sm font-semibold text-[#1B2421] focus:border-[#C53030] focus:outline-none"
              />
            </div>

            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={deletingYearData}
                onClick={() => setConfirmDeleteYearOpen(false)}
                className="h-8 rounded-md border border-[#DED7C8] bg-white px-4 text-xs font-semibold text-[#53625C] hover:bg-[#FCFAF6] disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!isDeletePhraseValid || deletingYearData}
                onClick={handleDeleteYearData}
                className="inline-flex h-8 items-center gap-2 rounded-md bg-[#C53030] px-4 text-xs font-semibold text-white transition-colors hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{deletingYearData ? 'Menghapus Data...' : 'Ya, Hapus Permanen'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Simulasi Konversi Nilai */}
      {showSimulationModal && (() => {
        const activeSimConfig = getConversionConfigForSubjectGroup(
          form,
          simulationGroup || undefined
        );
        const scaleMode: ScoreScaleMode = form.SCORE_SCALE === 'SATUAN' ? 'SATUAN' : 'PULUHAN';
        const stepLabel = scaleMode === 'SATUAN' ? '0.5 (Satuan)' : '5 (Puluhan)';
        const origMin = Number(activeSimConfig.CONVERSION_ORIG_MIN ?? 0);
        const origMax = Number(activeSimConfig.CONVERSION_ORIG_MAX ?? 100);
        const invalidRange = !Number.isFinite(origMin) || !Number.isFinite(origMax) || origMax <= origMin;
        const simValues = invalidRange ? [] : buildSimulationRange(origMin, origMax, scaleMode);

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#1B2421]/50 p-4 backdrop-blur-[1px]"
            onClick={() => setShowSimulationModal(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="sim-modal-title"
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#DED7C8] bg-white shadow-2xl"
            >
              {/* Modal Header */}
              <div className="flex items-start justify-between gap-3 border-b border-[#ECE6DA] bg-[#FCFAF6] px-5 py-4">
                <div className="flex min-w-0 items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#0A5C43]/25 bg-[#E8F3EE] text-[#0A5C43]">
                    <Calculator className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 id="sim-modal-title" className="font-bold text-[#1B2421]">
                      Simulasi Konversi Nilai
                    </h3>
                    <p className="mt-0.5 font-mono text-xs text-[#53625C]">
                      Asli ({origMin}–{origMax}) → Target ({activeSimConfig.CONVERSION_TARGET_MIN}–{activeSimConfig.CONVERSION_TARGET_MAX}) · Kelipatan {stepLabel}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSimulationModal(false)}
                  aria-label="Tutup simulasi"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#DED7C8] bg-white text-[#53625C] hover:bg-[#ECE6DA]/60 hover:text-[#1B2421]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Group Selector */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECE6DA] px-5 py-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <label htmlFor="sim-modal-group-select" className="font-semibold text-[#53625C]">
                    Kelompok Mapel:
                  </label>
                  <select
                    id="sim-modal-group-select"
                    value={simulationGroup}
                    onChange={(e) => setSimulationGroup(e.target.value)}
                    className="min-w-[220px] rounded-md border border-[#DED7C8] bg-white px-3 py-1.5 font-semibold text-[#1B2421] focus:border-[#0A5C43] focus:outline-none"
                  >
                    <option value="">Default / Lainnya</option>
                    {subjectGroupsForConversion.map((grp) => (
                      <option key={grp} value={grp}>
                        {grp}
                      </option>
                    ))}
                  </select>
                </div>
                <span className="font-mono text-xs font-semibold text-[#0A5C43]">
                  {simValues.length} nilai
                </span>
              </div>

              {/* Scrollable Results (Borderless, Separo Kiri / Separo Kanan) */}
              <div className="flex-1 overflow-y-auto px-6 py-4">
                {invalidRange ? (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-center text-amber-900">
                    Rentang nilai asli belum valid. Pastikan nilai <strong>Asli Max</strong> lebih besar dari <strong>Asli Min</strong> pada tabel Rumus Konversi.
                  </div>
                ) : (() => {
                  const half = Math.ceil(simValues.length / 2);
                  const columns = [simValues.slice(0, half), simValues.slice(half)].filter(
                    (col) => col.length > 0
                  );
                  return (
                    <div className="grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-0 md:divide-x md:divide-[#ECE6DA]">
                      {columns.map((colValues, colIdx) => (
                        <div
                          key={colIdx}
                          className={colIdx === 0 ? 'md:pr-6' : 'md:pl-6'}
                        >
                          <div className="mb-1.5 grid grid-cols-[1fr_auto_1fr] items-center px-2 pb-1.5 text-xs font-bold uppercase tracking-wider text-[#53625C] border-b border-[#ECE6DA]">
                            <span>Asli</span>
                            <span className="px-2"></span>
                            <span className="text-right">Konversi</span>
                          </div>
                          <div>
                            {colValues.map((rawVal) => {
                              const convertedResult = convertScore(rawVal, activeSimConfig);
                              return (
                                <div
                                  key={rawVal}
                                  className="grid grid-cols-[1fr_auto_1fr] items-center rounded px-2 py-1.5 transition-colors hover:bg-[#FCFAF6]"
                                >
                                  <span className="font-mono text-base font-semibold text-[#1B2421] tabular-nums">
                                    {rawVal}
                                  </span>
                                  <span className="px-3 text-xs text-[#53625C]/70">→</span>
                                  <span className="text-right font-mono text-base font-bold text-[#0A5C43] tabular-nums">
                                    {convertedResult}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>

              {/* Modal Footer */}
              <div className="flex items-center justify-between gap-3 border-t border-[#ECE6DA] bg-[#FCFAF6] px-5 py-3">
                <span className="text-xs text-[#53625C]">
                  Pembulatan: <strong>{(form.SCORE_ROUNDING || 'DECIMAL') === 'ROUND' ? 'Bilangan Bulat' : 'Desimal / Koma'}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setShowSimulationModal(false)}
                  className="rounded-md bg-[#0A5C43] px-4 py-2 font-semibold text-white transition-colors hover:bg-[#074532]"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
