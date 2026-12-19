import type {
  AssessmentCategory,
  GradeCategory,
  Score,
  ScoreRoundingMode,
  ScoreScaleMode,
  SchoolSettings,
  Subject,
  SubjectGroupConversionRule,
} from '../types.ts';

export const DEFAULT_SUBJECT_GROUPS = [
  'Dirosah Islamiyah',
  'Dirosah Lughowiyah',
  'Umum',
] as const;

export type ConversionConfig = Pick<
  SchoolSettings,
  | 'SCORE_ROUNDING'
  | 'CONVERSION_ORIG_MIN'
  | 'CONVERSION_ORIG_MAX'
  | 'CONVERSION_TARGET_MIN'
  | 'CONVERSION_TARGET_MAX'
>;

export function applyScoreRounding(value: number, mode: ScoreRoundingMode = 'DECIMAL'): number {
  if (!Number.isFinite(value)) return 0;
  if (mode === 'ROUND') {
    return Math.round(value);
  }
  return Math.round(value * 100) / 100;
}

export function getScoreScaleConfig(scale?: ScoreScaleMode): {
  mode: ScoreScaleMode;
  min: number;
  max: number;
  lowThreshold: number;
  label: string;
  sampleScore: string;
} {
  if (scale === 'SATUAN') {
    return {
      mode: 'SATUAN',
      min: 1,
      max: 10,
      lowThreshold: 5,
      label: 'Satuan (1–10)',
      sampleScore: '8',
    };
  }
  return {
    mode: 'PULUHAN',
    min: 10,
    max: 100,
    lowThreshold: 50,
    label: 'Puluhan (10–100)',
    sampleScore: '80',
  };
}

export function clampScoreByScale(val: unknown, scale?: ScoreScaleMode): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  const { max } = getScoreScaleConfig(scale);
  return Math.max(0, Math.min(max, n));
}

export function convertGradeCategoriesForScale(
  categories: GradeCategory[],
  targetScale: ScoreScaleMode
): GradeCategory[] {
  if (!Array.isArray(categories) || categories.length === 0) {
    return targetScale === 'SATUAN'
      ? [
          { min: 9, max: 10, labelArab: 'ممتاز', labelIndo: 'Istimewa' },
          { min: 8, max: 8.99, labelArab: 'جيد جداً', labelIndo: 'Sangat Baik' },
          { min: 7, max: 7.99, labelArab: 'جيد', labelIndo: 'Baik' },
          { min: 6, max: 6.99, labelArab: 'مقبول', labelIndo: 'Cukup' },
          { min: 0, max: 5.99, labelArab: 'راسب', labelIndo: 'Kurang / Mengulang' },
        ]
      : [
          { min: 90, max: 100, labelArab: 'ممتاز', labelIndo: 'Istimewa' },
          { min: 80, max: 89, labelArab: 'جيد جداً', labelIndo: 'Sangat Baik' },
          { min: 70, max: 79, labelArab: 'جيد', labelIndo: 'Baik' },
          { min: 60, max: 69, labelArab: 'مقبول', labelIndo: 'Cukup' },
          { min: 0, max: 59, labelArab: 'راسب', labelIndo: 'Kurang / Mengulang' },
        ];
  }

  const maxUpper = Math.max(...categories.map((c) => Number(c.max) || 0));
  if (targetScale === 'SATUAN' && maxUpper > 10) {
    return categories.map((c) => {
      const min = Math.round((Number(c.min) / 10) * 100) / 100;
      const rawMax = Number(c.max);
      const max =
        rawMax >= 100
          ? 10
          : rawMax % 10 === 9
            ? Math.round(((rawMax + 1) / 10 - 0.01) * 100) / 100
            : Math.round((rawMax / 10) * 100) / 100;
      return { ...c, min, max };
    });
  }
  if (targetScale === 'PULUHAN' && maxUpper <= 10) {
    return categories.map((c) => {
      const min = Math.round(Number(c.min) * 10);
      const rawMax = Number(c.max);
      const max =
        rawMax >= 10
          ? 100
          : Math.abs(((rawMax * 100) % 100) - 99) < 0.01
            ? Math.round(rawMax * 10 - 0.9)
            : Math.round(rawMax * 10);
      return { ...c, min, max };
    });
  }
  return categories;
}

export function makeAssessmentCategoryId(name: string, existingIds: Set<string>): string {
  const baseRaw = String(name || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  const base = baseRaw || 'KATEGORI';
  if (!existingIds.has(base)) return base;
  let n = 2;
  while (existingIds.has(`${base}_${n}`)) n++;
  return `${base}_${n}`.slice(0, 32);
}

export function normalizeAssessmentCategories(
  settings?: Partial<SchoolSettings> | null
): AssessmentCategory[] {
  const fallbackPts = Number.isFinite(Number(settings?.PTS_WEIGHT))
    ? Math.max(0, Math.min(100, Number(settings!.PTS_WEIGHT)))
    : 30;
  const fallbackPas = Number.isFinite(Number(settings?.PAS_WEIGHT))
    ? Math.max(0, Math.min(100, Number(settings!.PAS_WEIGHT)))
    : 70;

  const rawList = settings?.ASSESSMENT_CATEGORIES;
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return [
      { id: 'PTS', name: 'PTS', weight: fallbackPts, locked: false },
      { id: 'PAS', name: 'PAS', weight: fallbackPas, locked: true },
    ];
  }

  const seen = new Set<string>();
  const normalized: AssessmentCategory[] = [];
  for (const item of rawList.slice(0, 15)) {
    if (!item || typeof item !== 'object') continue;
    const rawId = String(item.id || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '_')
      .slice(0, 32);
    const rawName = String(item.name || '').trim().slice(0, 50);
    const isPas = rawId === 'PAS' || rawName.toUpperCase() === 'PAS';
    const id = isPas ? 'PAS' : rawId || makeAssessmentCategoryId(rawName || 'KATEGORI', seen);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const weightNum = Number(item.weight);
    const weight = Number.isFinite(weightNum) ? Math.max(0, Math.min(100, weightNum)) : 0;
    normalized.push({
      id,
      name: isPas ? 'PAS' : rawName || id,
      weight,
      locked: isPas,
    });
  }

  if (!seen.has('PAS')) {
    normalized.push({
      id: 'PAS',
      name: 'PAS',
      weight: fallbackPas,
      locked: true,
    });
  }

  return normalized;
}

export function getCategoryScore(
  score: Partial<Score> | null | undefined,
  categoryId: string
): number | null {
  if (!score) return null;
  if (
    score.COMPONENT_SCORES &&
    typeof score.COMPONENT_SCORES === 'object' &&
    Object.prototype.hasOwnProperty.call(score.COMPONENT_SCORES, categoryId)
  ) {
    const val = score.COMPONENT_SCORES[categoryId];
    if (val === null || val === undefined) return null;
    const num = Number(val);
    return Number.isFinite(num) ? Math.max(0, Math.min(100, num)) : null;
  }
  if (categoryId === 'PTS') {
    return score.PTS !== null && score.PTS !== undefined && Number.isFinite(Number(score.PTS))
      ? Number(score.PTS)
      : null;
  }
  if (categoryId === 'PAS') {
    return score.PAS !== null && score.PAS !== undefined && Number.isFinite(Number(score.PAS))
      ? Number(score.PAS)
      : null;
  }
  return null;
}

export function calculateFinalScoreFromCategories(
  valuesByCategory: Record<string, number | null | undefined>,
  categories: AssessmentCategory[],
  roundingMode: ScoreRoundingMode = 'DECIMAL'
): number | null {
  if (!categories || categories.length === 0) return null;
  let hasAny = false;
  let weightedSum = 0;
  let totalWeight = 0;

  for (const cat of categories) {
    const w = Number(cat.weight) || 0;
    totalWeight += w;
    const raw = valuesByCategory[cat.id];
    if (raw !== null && raw !== undefined && Number.isFinite(Number(raw))) {
      hasAny = true;
      weightedSum += Number(raw) * w;
    }
  }

  if (!hasAny) return null;
  const denom = totalWeight > 0 ? totalWeight : 100;
  return applyScoreRounding(weightedSum / denom, roundingMode);
}

export function normalizeSubjectGroups(
  settings?: Partial<SchoolSettings> | null,
  subjects?: Array<Pick<Subject, 'GROUP_NAME'>> | null
): string[] {
  const rawList = settings?.SUBJECT_GROUPS;
  if (Array.isArray(rawList)) {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const item of rawList) {
      const cleaned = String(item || '').trim().slice(0, 100);
      if (!cleaned) continue;
      const lower = cleaned.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      out.push(cleaned);
      if (out.length >= 30) break;
    }
    return out;
  }

  const out: string[] = [...DEFAULT_SUBJECT_GROUPS];
  const seen = new Set(out.map((g) => g.toLowerCase()));
  if (Array.isArray(subjects)) {
    for (const sub of subjects) {
      const cleaned = String(sub?.GROUP_NAME || '').trim().slice(0, 100);
      if (!cleaned) continue;
      const lower = cleaned.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      out.push(cleaned);
      if (out.length >= 30) break;
    }
  }
  return out;
}

export function normalizeConversionByGroup(
  raw: unknown,
  fallbackSettings?: Partial<SchoolSettings> | null
): Record<string, SubjectGroupConversionRule> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const fallbackOrigMin = Number.isFinite(Number(fallbackSettings?.CONVERSION_ORIG_MIN))
    ? Number(fallbackSettings!.CONVERSION_ORIG_MIN)
    : 0;
  const fallbackOrigMax = Number.isFinite(Number(fallbackSettings?.CONVERSION_ORIG_MAX))
    ? Number(fallbackSettings!.CONVERSION_ORIG_MAX)
    : 100;
  const fallbackTargetMin = Number.isFinite(Number(fallbackSettings?.CONVERSION_TARGET_MIN))
    ? Number(fallbackSettings!.CONVERSION_TARGET_MIN)
    : 75;
  const fallbackTargetMax = Number.isFinite(Number(fallbackSettings?.CONVERSION_TARGET_MAX))
    ? Number(fallbackSettings!.CONVERSION_TARGET_MAX)
    : 95;

  const out: Record<string, SubjectGroupConversionRule> = {};
  const entries = Object.entries(raw as Record<string, unknown>);
  for (const [key, val] of entries) {
    if (Object.keys(out).length >= 30) break;
    const cleanKey = String(key || '').trim().slice(0, 100);
    if (!cleanKey || !val || typeof val !== 'object' || Array.isArray(val)) continue;
    const rec = val as Record<string, unknown>;
    const origMin = Number(rec.origMin);
    const origMax = Number(rec.origMax);
    const targetMin = Number(rec.targetMin);
    const targetMax = Number(rec.targetMax);
    out[cleanKey] = {
      origMin: Number.isFinite(origMin) ? origMin : fallbackOrigMin,
      origMax: Number.isFinite(origMax) ? origMax : fallbackOrigMax,
      targetMin: Number.isFinite(targetMin) ? targetMin : fallbackTargetMin,
      targetMax: Number.isFinite(targetMax) ? targetMax : fallbackTargetMax,
    };
  }
  return out;
}

export function getConversionConfigForSubjectGroup(
  settings: Partial<SchoolSettings> | null | undefined,
  groupName?: string | null,
  roundingOverride?: ScoreRoundingMode
): ConversionConfig {
  const rounding: ScoreRoundingMode =
    roundingOverride || (settings?.SCORE_ROUNDING === 'ROUND' ? 'ROUND' : 'DECIMAL');
  const fallback: ConversionConfig = {
    SCORE_ROUNDING: rounding,
    CONVERSION_ORIG_MIN: Number.isFinite(Number(settings?.CONVERSION_ORIG_MIN))
      ? Number(settings!.CONVERSION_ORIG_MIN)
      : 0,
    CONVERSION_ORIG_MAX: Number.isFinite(Number(settings?.CONVERSION_ORIG_MAX))
      ? Number(settings!.CONVERSION_ORIG_MAX)
      : 100,
    CONVERSION_TARGET_MIN: Number.isFinite(Number(settings?.CONVERSION_TARGET_MIN))
      ? Number(settings!.CONVERSION_TARGET_MIN)
      : 75,
    CONVERSION_TARGET_MAX: Number.isFinite(Number(settings?.CONVERSION_TARGET_MAX))
      ? Number(settings!.CONVERSION_TARGET_MAX)
      : 95,
  };

  const targetKey = String(groupName || '').trim();
  const byGroup = settings?.CONVERSION_BY_GROUP;
  if (!targetKey || !byGroup || typeof byGroup !== 'object') {
    return fallback;
  }

  let matched: SubjectGroupConversionRule | undefined = byGroup[targetKey];
  if (!matched) {
    const lowerTarget = targetKey.toLowerCase();
    for (const [k, rule] of Object.entries(byGroup)) {
      if (k.trim().toLowerCase() === lowerTarget) {
        matched = rule;
        break;
      }
    }
  }

  if (!matched) return fallback;
  const origMin = Number(matched.origMin);
  const origMax = Number(matched.origMax);
  const targetMin = Number(matched.targetMin);
  const targetMax = Number(matched.targetMax);
  return {
    SCORE_ROUNDING: rounding,
    CONVERSION_ORIG_MIN: Number.isFinite(origMin) ? origMin : fallback.CONVERSION_ORIG_MIN,
    CONVERSION_ORIG_MAX: Number.isFinite(origMax) ? origMax : fallback.CONVERSION_ORIG_MAX,
    CONVERSION_TARGET_MIN: Number.isFinite(targetMin) ? targetMin : fallback.CONVERSION_TARGET_MIN,
    CONVERSION_TARGET_MAX: Number.isFinite(targetMax) ? targetMax : fallback.CONVERSION_TARGET_MAX,
  };
}

export function convertScore(rawScore: number, config: ConversionConfig): number {
  if (!Number.isFinite(rawScore)) return 0;
  const origMin = Number(config.CONVERSION_ORIG_MIN ?? 0);
  const origMax = Number(config.CONVERSION_ORIG_MAX ?? 100);
  const targetMin = Number(config.CONVERSION_TARGET_MIN ?? 75);
  const targetMax = Number(config.CONVERSION_TARGET_MAX ?? 95);
  const mode: ScoreRoundingMode = config.SCORE_ROUNDING === 'ROUND' ? 'ROUND' : 'DECIMAL';

  if (!Number.isFinite(origMin) || !Number.isFinite(origMax) || origMax <= origMin) {
    return applyScoreRounding(rawScore, mode);
  }

  const ratioRaw = (rawScore - origMin) / (origMax - origMin);
  const ratio = Math.max(0, Math.min(1, ratioRaw));
  const converted = targetMin + ratio * (targetMax - targetMin);
  return applyScoreRounding(converted, mode);
}

export function formatScoreNumber(
  value: number | null | undefined,
  mode: ScoreRoundingMode = 'DECIMAL',
  fixedDecimalsForDecimalMode = false
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '-';
  if (mode === 'ROUND') {
    return String(Math.round(value));
  }
  const rounded = Math.round(value * 100) / 100;
  return fixedDecimalsForDecimalMode ? rounded.toFixed(2) : String(rounded);
}

