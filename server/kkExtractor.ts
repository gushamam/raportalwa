import { createHash } from 'node:crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { KkExtractedData, KkFamilyMember } from '../src/types.ts';

const KK_CACHE_TTL_MS = 30 * 60 * 1000;
const kkResultCache = new Map<string, { data: KkExtractedData; expiresAt: number }>();
const kkInFlightMap = new Map<string, Promise<KkExtractedData>>();

const ALLOWED_KK_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const UPPERCASE_TOKENS = new Set([
  'DKI',
  'DI',
  'DIY',
  'NTB',
  'NTT',
  'WNI',
  'WNA',
  'SD',
  'SMP',
  'SMA',
  'SMK',
  'SLTP',
  'SLTA',
  'MI',
  'MA',
  'S1',
  'S2',
  'S3',
  'D1',
  'D2',
  'D3',
  'D4',
  'PNS',
  'TNI',
  'POLRI',
  'ASN',
  'BUMN',
  'BUMD',
  'IRT',
  'KK',
  'NIK',
  'RT',
  'RW',
  'II',
  'III',
  'IV',
  'VI',
  'VII',
  'VIII',
  'IX',
  'XI',
  'XII',
]);

const MONTH_MAP: Record<string, string> = {
  januari: '01',
  jan: '01',
  februari: '02',
  feb: '02',
  pebruari: '02',
  maret: '03',
  mar: '03',
  april: '04',
  apr: '04',
  mei: '05',
  may: '05',
  juni: '06',
  jun: '06',
  juli: '07',
  jul: '07',
  agustus: '08',
  agu: '08',
  ags: '08',
  aug: '08',
  september: '09',
  sep: '09',
  sept: '09',
  oktober: '10',
  okt: '10',
  oct: '10',
  november: '11',
  nov: '11',
  nopember: '11',
  nop: '11',
  desember: '12',
  des: '12',
  dec: '12',
};

function cleanEmptyOrDash(raw: unknown): string {
  const str = typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : '';
  if (!str) return '';
  if (/^[-–—_.\s/]+$/.test(str)) return '';
  if (
    /^(null|undefined|n\/a|na|none|kosong|tidak ada|tidak terlihat|tidak terbaca|tidak jelas|buram|terpotong)$/i.test(
      str
    )
  ) {
    return '';
  }
  return str.replace(/\s+/g, ' ').trim();
}

function formatSegmentProperCase(seg: string, preserveAcronyms = true): string {
  if (!seg) return '';
  const match = seg.match(/^([^A-Za-z0-9]*)([A-Za-z0-9'.]+)([^A-Za-z0-9]*)$/);
  if (!match) return seg;
  const [, lead, core, trail] = match;
  const upper = core.toUpperCase();
  if (preserveAcronyms && UPPERCASE_TOKENS.has(upper)) {
    return `${lead}${upper}${trail}`;
  }
  if (upper === 'MTS') {
    return `${lead}MTs${trail}`;
  }
  if (upper === 'KAB' || upper === 'KAB.') {
    return `${lead}Kabupaten${trail}`;
  }
  const lower = core.toLowerCase();
  return `${lead}${lower.charAt(0).toUpperCase()}${lower.slice(1)}${trail}`;
}

function toProperCaseId(raw: unknown): string {
  const cleaned = cleanEmptyOrDash(raw);
  if (!cleaned) return '';
  return cleaned
    .split(' ')
    .map((word) => {
      if (word.includes('/')) {
        return word
          .split('/')
          .map((part) => formatSegmentProperCase(part))
          .join('/');
      }
      if (word.includes('-')) {
        return word
          .split('-')
          .map((part) => formatSegmentProperCase(part))
          .join('-');
      }
      return formatSegmentProperCase(word);
    })
    .join(' ')
    .trim();
}

function normalizeKkOrNik(raw: unknown): string {
  const cleaned = cleanEmptyOrDash(raw);
  if (!cleaned) return '';
  if (/[*?xX]/.test(cleaned)) return '';
  const digits = cleaned.replace(/\D/g, '');
  return digits.length === 16 ? digits : '';
}

function normalizeRtRw(raw: unknown): string {
  const cleaned = cleanEmptyOrDash(raw);
  if (!cleaned) return '';
  const compact = cleaned.replace(/\s*\/\s*/g, '/').replace(/\s+/g, '');
  if (/^[-–—/]+$/.test(compact)) return '';
  return compact;
}

function normalizeBirthDateDDMMYYYY(raw: unknown): string {
  const cleaned = cleanEmptyOrDash(raw);
  if (!cleaned) return '';

  const formatIfValid = (d: number, m: number, yyyy: string): string => {
    const y = Number(yyyy);
    if (y >= 1900 && y <= 2100 && d >= 1 && d <= 31 && m >= 1 && m <= 12) {
      return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${yyyy}`;
    }
    return '';
  };

  const isoMatch = cleaned.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoMatch) {
    const [, yyyy, mm, dd] = isoMatch;
    return formatIfValid(Number(dd), Number(mm), yyyy);
  }

  const dmyMatch = cleaned.match(/^(\d{1,2})[-/.\s](\d{1,2})[-/.\s](\d{4})$/);
  if (dmyMatch) {
    const [, dd, mm, yyyy] = dmyMatch;
    return formatIfValid(Number(dd), Number(mm), yyyy);
  }

  const textMatch = cleaned.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (textMatch) {
    const [, dd, monStr, yyyy] = textMatch;
    const mon = MONTH_MAP[monStr.toLowerCase()];
    if (mon) {
      return formatIfValid(Number(dd), Number(mon), yyyy);
    }
  }

  return '';
}

function normalizeGenderLabel(raw: unknown): string {
  const cleaned = cleanEmptyOrDash(raw);
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase();
  if (lower === 'l' || lower.includes('laki')) return 'Laki-Laki';
  if (lower === 'p' || lower.includes('perempuan') || lower.includes('wanita')) return 'Perempuan';
  return toProperCaseId(cleaned);
}

function normalizeExtractedKk(raw: Partial<KkExtractedData> | null | undefined): KkExtractedData {
  const data = raw && typeof raw === 'object' ? raw : {};
  const rawMembers = Array.isArray(data.anggota_keluarga) ? data.anggota_keluarga : [];
  const members: KkFamilyMember[] = rawMembers
    .slice(0, 30)
    .map((m, idx) => {
      const rec = (m && typeof m === 'object' ? m : {}) as Partial<KkFamilyMember>;
      const parsedNo = Number(rec.no);
      return {
        no: Number.isFinite(parsedNo) && parsedNo > 0 ? Math.floor(parsedNo) : idx + 1,
        nama_lengkap: toProperCaseId(rec.nama_lengkap),
        nik: normalizeKkOrNik(rec.nik),
        jenis_kelamin: normalizeGenderLabel(rec.jenis_kelamin),
        tempat_lahir: toProperCaseId(rec.tempat_lahir),
        tanggal_lahir: normalizeBirthDateDDMMYYYY(rec.tanggal_lahir),
        agama: toProperCaseId(rec.agama),
        pendidikan: toProperCaseId(rec.pendidikan),
        jenis_pekerjaan: toProperCaseId(rec.jenis_pekerjaan),
        status_perkawinan: toProperCaseId(rec.status_perkawinan),
        status_hubungan_keluarga: toProperCaseId(rec.status_hubungan_keluarga),
        kewarganegaraan: (() => {
          const k = cleanEmptyOrDash(rec.kewarganegaraan);
          if (!k) return '';
          if (/^wni$/i.test(k)) return 'WNI';
          if (/^wna$/i.test(k)) return 'WNA';
          return toProperCaseId(k);
        })(),
        nama_ayah: toProperCaseId(rec.nama_ayah),
        nama_ibu: toProperCaseId(rec.nama_ibu),
      };
    })
    .filter(
      (m) =>
        Boolean(m.nama_lengkap) ||
        Boolean(m.nik) ||
        Boolean(m.status_hubungan_keluarga) ||
        Boolean(m.nama_ayah) ||
        Boolean(m.nama_ibu)
    )
    .sort((a, b) => a.no - b.no);

  const kodePosRaw = cleanEmptyOrDash(data.kode_pos).replace(/\D/g, '');

  return {
    no_kk: normalizeKkOrNik(data.no_kk),
    nama_kepala_keluarga: toProperCaseId(data.nama_kepala_keluarga),
    alamat: toProperCaseId(data.alamat),
    rt_rw: normalizeRtRw(data.rt_rw),
    desa_kelurahan: toProperCaseId(data.desa_kelurahan),
    kecamatan: toProperCaseId(data.kecamatan),
    kabupaten_kota: toProperCaseId(data.kabupaten_kota),
    provinsi: toProperCaseId(data.provinsi),
    kode_pos: kodePosRaw.length >= 4 && kodePosRaw.length <= 6 ? kodePosRaw : '',
    anggota_keluarga: members,
  };
}

const KK_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    no_kk: {
      type: Type.STRING,
      description: 'Nomor Kartu Keluarga 16 digit di bagian atas dokumen. Isi "" jika buram/terpotong/kosong.',
    },
    nama_kepala_keluarga: {
      type: Type.STRING,
      description: 'Nama Kepala Keluarga dalam Proper Case rapi. Isi "" jika tidak terlihat.',
    },
    alamat: {
      type: Type.STRING,
      description: 'Alamat jalan/dusun/dukuh/perumahan dalam Proper Case rapi. Isi "" jika kosong/tanda "-".',
    },
    rt_rw: {
      type: Type.STRING,
      description: 'RT/RW, misalnya 001/002. Isi "" jika kosong/tanda "-".',
    },
    desa_kelurahan: {
      type: Type.STRING,
      description: 'Nama Desa/Kelurahan dalam Proper Case rapi. Isi "" jika tidak terlihat.',
    },
    kecamatan: {
      type: Type.STRING,
      description: 'Nama Kecamatan dalam Proper Case rapi. Isi "" jika tidak terlihat.',
    },
    kabupaten_kota: {
      type: Type.STRING,
      description: 'Nama Kabupaten/Kota dalam Proper Case rapi (contoh: Kabupaten Banyumas atau Kota Semarang). Isi "" jika tidak terlihat.',
    },
    provinsi: {
      type: Type.STRING,
      description: 'Nama Provinsi dalam Proper Case rapi (contoh: Jawa Tengah). Isi "" jika tidak terlihat.',
    },
    kode_pos: {
      type: Type.STRING,
      description: 'Kode Pos 5 digit. Isi "" jika kosong/tanda "-"/tidak terlihat.',
    },
    anggota_keluarga: {
      type: Type.ARRAY,
      description: 'Daftar seluruh baris anggota keluarga hasil penggabungan tabel atas dan tabel bawah berdasarkan nomor urut (no) yang sama.',
      items: {
        type: Type.OBJECT,
        properties: {
          no: { type: Type.INTEGER, description: 'Nomor urut baris (1, 2, 3, dst).' },
          nama_lengkap: { type: Type.STRING, description: 'Nama lengkap anggota keluarga (Proper Case). Isi "" jika buram/kosong.' },
          nik: { type: Type.STRING, description: 'NIK 16 digit dari tabel atas. Isi "" jika buram/kosong.' },
          jenis_kelamin: { type: Type.STRING, description: 'Laki-Laki atau Perempuan. Isi "" jika tidak terbaca.' },
          tempat_lahir: { type: Type.STRING, description: 'Tempat lahir (Proper Case). Isi "" jika buram/kosong.' },
          tanggal_lahir: { type: Type.STRING, description: 'Tanggal lahir wajib format DD/MM/YYYY (contoh: 17/08/1980). Isi "" jika buram/kosong.' },
          agama: { type: Type.STRING, description: 'Agama (Proper Case, contoh: Islam). Isi "" jika kosong.' },
          pendidikan: { type: Type.STRING, description: 'Pendidikan terakhir dari tabel atas (Proper Case). Isi "" jika kosong/tanda "-".' },
          jenis_pekerjaan: { type: Type.STRING, description: 'Jenis pekerjaan dari tabel atas (Proper Case). Isi "" jika kosong/tanda "-".' },
          status_perkawinan: { type: Type.STRING, description: 'Status perkawinan dari tabel bawah berdasarkan nomor urut sama. Isi "" jika kosong/tanda "-".' },
          status_hubungan_keluarga: { type: Type.STRING, description: 'Status hubungan dalam keluarga dari tabel bawah (Kepala Keluarga, Istri, Anak, dll). Isi "" jika kosong.' },
          kewarganegaraan: { type: Type.STRING, description: 'Kewarganegaraan dari tabel bawah (misalnya WNI). Isi "" jika kosong.' },
          nama_ayah: { type: Type.STRING, description: 'Nama Ayah dari kolom Nama Orang Tua di tabel bawah (Proper Case). Isi "" jika kosong/tanda "-".' },
          nama_ibu: { type: Type.STRING, description: 'Nama Ibu dari kolom Nama Orang Tua di tabel bawah (Proper Case). Isi "" jika kosong/tanda "-".' },
        },
        required: [
          'no',
          'nama_lengkap',
          'nik',
          'jenis_kelamin',
          'tempat_lahir',
          'tanggal_lahir',
          'agama',
          'pendidikan',
          'jenis_pekerjaan',
          'status_perkawinan',
          'status_hubungan_keluarga',
          'kewarganegaraan',
          'nama_ayah',
          'nama_ibu',
        ],
      },
    },
  },
  required: [
    'no_kk',
    'nama_kepala_keluarga',
    'alamat',
    'rt_rw',
    'desa_kelurahan',
    'kecamatan',
    'kabupaten_kota',
    'provinsi',
    'kode_pos',
    'anggota_keluarga',
  ],
};

const KK_SYSTEM_INSTRUCTION = `Anda adalah sistem ekstraksi dokumen Kartu Keluarga (KK) Indonesia yang sangat teliti.
Tugas Anda adalah membaca gambar atau PDF Kartu Keluarga Indonesia dan mengekstraknya ke dalam JSON sesuai skema.

ATURAN WAJIB:
1. Baca Nomor KK (16 digit) di bagian atas dokumen (setelah tulisan "KARTU KELUARGA" / "No.").
2. Ekstrak seluruh kolom alamat (Alamat, RT/RW, Desa/Kelurahan, Kecamatan, Kabupaten/Kota, Provinsi, Kode Pos) menggunakan Proper Case yang rapi (contoh: "Jl. Merdeka No. 10", "Jawa Tengah", "Kabupaten Banyumas").
3. Kartu Keluarga memiliki DUA tabel: tabel atas (No, Nama Lengkap, NIK, Jenis Kelamin, Tempat Lahir, Tanggal Lahir, Agama, Pendidikan, Jenis Pekerjaan) dan tabel bawah (No, Status Perkawinan, Status Hubungan Dalam Keluarga, Kewarganegaraan, Dokumen Imigrasi, Nama Orang Tua: Ayah & Ibu). Gabungkan setiap baris berdasarkan NOMOR URUT (No) yang sama sehingga setiap objek di anggota_keluarga berisi data lengkap dari kedua tabel! Jangan sampai tertukar baris atau ada baris yang terlewat.
4. Pastikan NIK setiap anggota keluarga (termasuk Ayah, Ibu, dan Anak) dibaca seakurat mungkin (16 digit angka tanpa spasi).
5. Ubah seluruh format tanggal lahir menjadi DD/MM/YYYY (misalnya "05-04-2013" atau "2013-04-05" -> "05/04/2013").
6. Jika ada kolom yang buram, terpotong, tidak terbaca, kosong, atau hanya berisi tanda "-" / "--", WAJIB isi dengan string kosong "". JANGAN PERNAH mengarang, menebak, atau melengkapi data yang tidak terlihat jelas di dokumen.`;

interface ParsedGeminiError {
  code?: number;
  status?: string;
  message: string;
  retryDelayMs?: number;
}

function parseGeminiApiError(err: unknown): ParsedGeminiError {
  const errRecord = err && typeof err === 'object' ? (err as Record<string, unknown>) : null;
  const directStatus =
    errRecord && typeof errRecord.status === 'number' ? errRecord.status : undefined;
  const rawMessage =
    err instanceof Error
      ? err.message
      : errRecord && typeof errRecord.message === 'string'
        ? errRecord.message
        : String(err || '');

  const extractJsonObj = (text: string): Record<string, unknown> | null => {
    const trimmed = text.trim();
    if (trimmed.startsWith('{')) {
      try {
        return JSON.parse(trimmed) as Record<string, unknown>;
      } catch {
        // try substring
      }
    }
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1)) as Record<string, unknown>;
      } catch {
        // ignore
      }
    }
    return null;
  };

  const json = extractJsonObj(rawMessage);
  const inner =
    json && typeof json.error === 'object' && json.error !== null
      ? (json.error as Record<string, unknown>)
      : json;

  const code =
    inner && typeof inner.code === 'number' ? inner.code : directStatus;
  const status = inner && typeof inner.status === 'string' ? inner.status : undefined;
  const upstreamMessage =
    inner && typeof inner.message === 'string' && inner.message.trim()
      ? inner.message.trim()
      : rawMessage.trim() || 'Gagal membaca dokumen Kartu Keluarga.';

  let retryDelayMs: number | undefined;
  const details = inner && Array.isArray(inner.details) ? inner.details : [];
  for (const d of details) {
    if (d && typeof d === 'object' && 'retryDelay' in d) {
      const rawDelay = String((d as { retryDelay?: unknown }).retryDelay || '');
      const match = rawDelay.match(/^(\d+(?:\.\d+)?)s$/i);
      if (match) {
        retryDelayMs = Math.ceil(Number(match[1]) * 1000);
        break;
      }
    }
  }
  if (!retryDelayMs) {
    const msgDelayMatch = upstreamMessage.match(/retry(?:\s+in)?\s+(\d+(?:\.\d+)?)s/i);
    if (msgDelayMatch) {
      retryDelayMs = Math.ceil(Number(msgDelayMatch[1]) * 1000);
    }
  }

  return { code, status, message: upstreamMessage, retryDelayMs };
}

function formatFriendlyKkError(parsed: ParsedGeminiError): { message: string; statusCode: number } {
  const { code, status, message } = parsed;
  const upperStatus = (status || '').toUpperCase();

  if (
    code === 403 ||
    upperStatus === 'PERMISSION_DENIED' ||
    /api[_\s-]?key[_\s-]?(invalid|not valid|expired|missing)|permission_denied/i.test(message)
  ) {
    return {
      statusCode: 403,
      message:
        'Akses layanan pembacaan KK ditolak atau GEMINI_API_KEY tidak valid. Silakan periksa API key pada panel Settings > Secrets.',
    };
  }

  if (code === 429 || upperStatus === 'RESOURCE_EXHAUSTED' || /quota|rate limit|resource_exhausted/i.test(message)) {
    return {
      statusCode: 429,
      message:
        'Batas kuota atau permintaan layanan pembacaan KK sedang penuh (429). Silakan tunggu sebentar lalu coba unggah ulang, atau periksa kuota API key pada Settings > Secrets.',
    };
  }

  if (code === 404 || upperStatus === 'NOT_FOUND') {
    return {
      statusCode: 404,
      message: 'Model pembacaan dokumen KK tidak ditemukan atau belum tersedia saat ini.',
    };
  }

  if (code === 400 || upperStatus === 'INVALID_ARGUMENT') {
    return {
      statusCode: 400,
      message:
        'File Kartu Keluarga tidak dapat dibaca oleh sistem. Pastikan file berupa foto/scan (JPG, PNG, WEBP) atau PDF yang tidak rusak dan tidak terlalu besar.',
    };
  }

  if (
    code === 500 ||
    code === 503 ||
    code === 504 ||
    upperStatus === 'UNAVAILABLE' ||
    upperStatus === 'DEADLINE_EXCEEDED' ||
    upperStatus === 'INTERNAL'
  ) {
    return {
      statusCode: 503,
      message:
        'Layanan pembacaan Kartu Keluarga sedang sibuk atau mengalami gangguan sementara. Silakan coba beberapa saat lagi.',
    };
  }

  return {
    statusCode: code && code >= 400 && code < 600 ? code : 502,
    message: message.startsWith('{')
      ? 'Gagal memproses dokumen Kartu Keluarga. Silakan coba unggah ulang.'
      : message,
  };
}

export async function extractKartuKeluargaFromBase64(params: {
  base64Data: string;
  mimeType: string;
}): Promise<KkExtractedData> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    const err = new Error('GEMINI_API_KEY belum dikonfigurasi pada server (Settings > Secrets).');
    (err as Error & { statusCode?: number }).statusCode = 500;
    throw err;
  }

  const normalizedMime = params.mimeType.trim().toLowerCase() === 'image/jpg'
    ? 'image/jpeg'
    : params.mimeType.trim().toLowerCase();

  if (!ALLOWED_KK_MIMES.has(normalizedMime)) {
    const err = new Error('Format file harus berupa gambar (JPG, PNG, WEBP) atau PDF.');
    (err as Error & { statusCode?: number }).statusCode = 400;
    throw err;
  }

  const cleanBase64 = params.base64Data.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
  if (!cleanBase64 || !/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
    const err = new Error('Data file tidak valid untuk diproses.');
    (err as Error & { statusCode?: number }).statusCode = 400;
    throw err;
  }

  // Max ~12 MB decoded payload
  if (cleanBase64.length > 16_500_000) {
    const err = new Error('Ukuran file terlalu besar. Maksimal ukuran file adalah 12 MB.');
    (err as Error & { statusCode?: number }).statusCode = 400;
    throw err;
  }

  const cacheKey = createHash('sha256')
    .update(`${normalizedMime}:${cleanBase64}`)
    .digest('hex');

  const cached = kkResultCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }
  if (cached) {
    kkResultCache.delete(cacheKey);
  }

  const existingInFlight = kkInFlightMap.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const runExtraction = async (): Promise<KkExtractedData> => {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const filePart = {
      inlineData: {
        mimeType: normalizedMime,
        data: cleanBase64,
      },
    };
    const textPart = {
      text: 'Ekstrak seluruh informasi Kartu Keluarga ini ke dalam JSON terstruktur sesuai aturan. Gabungkan tabel atas dan tabel bawah berdasarkan nomor urut yang sama, format semua tanggal lahir menjadi DD/MM/YYYY, rapikan dengan Proper Case, dan isi "" untuk kolom yang buram, terpotong, kosong, atau bertanda "-".',
    };

    const attempts: Array<{ model: string; thinkingLevel: ThinkingLevel }> = [
      { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW },
      { model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.LOW },
      { model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL },
    ];

    let lastError: unknown;
    for (let i = 0; i < attempts.length; i++) {
      const { model, thinkingLevel } = attempts[i];
      try {
        const response = await ai.models.generateContent({
          model,
          contents: { parts: [filePart, textPart] },
          config: {
            systemInstruction: KK_SYSTEM_INSTRUCTION,
            responseMimeType: 'application/json',
            responseSchema: KK_RESPONSE_SCHEMA,
            thinkingConfig: { thinkingLevel },
          },
        });

        const rawText = (response.text ?? '')
          .trim()
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();
        if (!rawText) {
          throw new Error('Model tidak mengembalikan hasil ekstraksi dari dokumen.');
        }

        const parsed = JSON.parse(rawText) as Partial<KkExtractedData>;
        const normalized = normalizeExtractedKk(parsed);

        if (kkResultCache.size >= 25) {
          const oldestKey = kkResultCache.keys().next().value;
          if (oldestKey) kkResultCache.delete(oldestKey);
        }
        kkResultCache.set(cacheKey, {
          data: normalized,
          expiresAt: Date.now() + KK_CACHE_TTL_MS,
        });

        return normalized;
      } catch (err) {
        lastError = err;
        const parsedErr = parseGeminiApiError(err);
        console.warn(
          `[kkExtractor] Attempt ${i + 1} (${model}) failed: code=${parsedErr.code ?? 'n/a'} status=${parsedErr.status ?? 'n/a'} msg=${parsedErr.message}`
        );
        const isTransient =
          parsedErr.code === 429 ||
          parsedErr.code === 500 ||
          parsedErr.code === 503 ||
          parsedErr.code === 504 ||
          /429|500|502|503|504|unavailable|resource_exhausted|deadline_exceeded|internal|timeout|temporarily|fetch failed|econnreset/i.test(
            `${parsedErr.status || ''} ${parsedErr.message}`
          );
        if (i < attempts.length - 1 && isTransient) {
          const waitMs = Math.min(
            Math.max(parsedErr.retryDelayMs ?? 1200 * (i + 1), 800),
            6500
          );
          await new Promise((r) => setTimeout(r, waitMs));
          continue;
        }
        break;
      }
    }

    const parsedErr = parseGeminiApiError(lastError);
    const friendly = formatFriendlyKkError(parsedErr);
    const finalErr = new Error(friendly.message);
    (finalErr as Error & { statusCode?: number }).statusCode = friendly.statusCode;
    throw finalErr;
  };

  const promise = runExtraction().finally(() => {
    kkInFlightMap.delete(cacheKey);
  });
  kkInFlightMap.set(cacheKey, promise);
  return promise;
}
