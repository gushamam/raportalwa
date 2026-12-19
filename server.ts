import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { parseNik } from '@lokal-id/core';
import { getWilayah, listWilayah, wilayahName } from '@lokal-id/core/wilayah';
import { extractKartuKeluargaFromBase64 } from './server/kkExtractor.ts';
import {
  ADMIN_ACCOUNT_EMAIL,
  ADMIN_FIREBASE_AUTH_EMAIL,
  ADMIN_TOTP_ISSUER,
  buildAdminOtpAuthUri,
  confirmAdminTotpSetup,
  generateQrDataUrl,
  getActiveAdminTotpSecret,
  initAdminTotpSetup,
  verifyActiveAdminTotp,
} from './server/adminTotp.ts';

const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));

let firebaseWebApiKey = '';
let firebaseProjectId = '';
try {
  const cfgPath = [
    path.resolve(SERVER_DIR, 'firebase-applet-config.json'),
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
  ].find((p) => fs.existsSync(p));
  if (cfgPath) {
    const cfgRaw = fs.readFileSync(cfgPath, 'utf-8');
    const cfgJson = JSON.parse(cfgRaw) as { apiKey?: string; projectId?: string };
    firebaseWebApiKey = String(cfgJson.apiKey || '').trim();
    firebaseProjectId = String(cfgJson.projectId || '').trim();
  }
} catch {
  firebaseWebApiKey = '';
  firebaseProjectId = '';
}

const PORT = Number(process.env.PORT) || 3000;

function parseNikOffline(nikInput: string) {
  const clean = String(nikInput || '').replace(/\D/g, '');
  if (clean.length !== 16) {
    return { valid: false, error: 'NIK harus terdiri dari 16 digit angka' };
  }
  try {
    const info = parseNik(clean, { lookupWilayah: wilayahName });
    const districtWilayah = info.districtCode ? getWilayah(info.districtCode) : undefined;
    const villages = info.districtCode ? listWilayah(info.districtCode) : [];
    const validGender = info.valid && (info.gender === 'L' || info.gender === 'P') ? info.gender : undefined;
    return {
      valid: Boolean(info.valid),
      nik: info.nik || clean,
      gender: validGender,
      birthDate: info.birthDate || '',
      provinceCode: info.provinceCode || '',
      regencyCode: info.regencyCode || '',
      districtCode: info.districtCode || '',
      province: info.province || '',
      regency: info.regency || '',
      district: info.district || districtWilayah?.name || '',
      villages: villages.map((v) => ({
        code: v.code,
        name: v.name,
        type: v.type,
        postalCode: v.postalCode,
      })),
      errors: info.errors,
    };
  } catch (err) {
    return {
      valid: false,
      nik: clean,
      gender: undefined,
      birthDate: '',
      provinceCode: '',
      regencyCode: '',
      districtCode: '',
      province: '',
      regency: '',
      district: '',
      villages: [],
      error: err instanceof Error ? err.message : 'NIK tidak dikenali',
    };
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 15000
): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function verifyFirebaseBearerToken(authHeader: string | undefined): Promise<{
  ok: boolean;
  reason?: string;
  uid?: string;
  email?: string;
  emailVerified?: boolean;
}> {
  const match = String(authHeader || '').match(/^Bearer\s+(.+)$/i);
  const idToken = match?.[1]?.trim();
  if (!idToken) {
    return { ok: false, reason: 'Sesi login tidak ditemukan. Silakan login kembali.' };
  }
  if (!firebaseWebApiKey) {
    return { ok: false, reason: 'Konfigurasi Firebase belum tersedia pada server.' };
  }
  try {
    const resp = await fetchWithTimeout(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseWebApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      },
      8000
    );
    if (!resp.ok) {
      return { ok: false, reason: 'Sesi login tidak valid atau kedaluwarsa. Silakan login ulang.' };
    }
    const payload = (await resp.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        disabled?: boolean;
      }>;
    };
    const user = payload.users?.[0];
    if (!user?.localId || user.disabled) {
      return { ok: false, reason: 'Akun tidak aktif atau tidak berhak mengakses layanan ini.' };
    }
    return {
      ok: true,
      uid: String(user.localId),
      email: String(user.email || '').trim().toLowerCase(),
      emailVerified: Boolean(user.emailVerified),
    };
  } catch {
    return { ok: false, reason: 'Gagal memverifikasi sesi pengguna.' };
  }
}

function getClientIpKey(req: express.Request): string {
  return String(req.ip || req.socket.remoteAddress || 'unknown');
}

function getErrorStatusCode(err: unknown, fallback = 400): number {
  const explicitCode =
    err && typeof err === 'object' && 'statusCode' in err
      ? Number((err as { statusCode?: unknown }).statusCode)
      : NaN;
  return Number.isFinite(explicitCode) && explicitCode >= 400 && explicitCode < 600
    ? explicitCode
    : fallback;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true });
  });

  // 0. Admin Google Authenticator (TOTP 2FA) Endpoints
  app.get('/api/admin-auth/status', (_req, res) => {
    const active = getActiveAdminTotpSecret();
    res.json({
      configured: Boolean(active.secret),
      source: active.source,
      accountEmail: ADMIN_ACCOUNT_EMAIL,
      issuer: ADMIN_TOTP_ISSUER,
    });
  });

  app.post('/api/admin-auth/init-setup', async (_req, res) => {
    try {
      const setup = await initAdminTotpSetup();
      res.json(setup);
    } catch (err) {
      const status = getErrorStatusCode(err, 409);
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Gagal menyiapkan QR Google Authenticator.',
      });
    }
  });

  app.post('/api/admin-auth/confirm-setup', (req, res) => {
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    try {
      const result = confirmAdminTotpSetup(code, getClientIpKey(req), firebaseProjectId);
      res.json({ ok: true, ...result });
    } catch (err) {
      const status = getErrorStatusCode(err, 400);
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Gagal memverifikasi kode setup Google Authenticator.',
      });
    }
  });

  app.post('/api/admin-auth/verify-totp', async (req, res) => {
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const mode = req.body?.mode === '2fa' ? '2fa' : 'login';

    if (mode === '2fa') {
      const authCheck = await verifyFirebaseBearerToken(req.headers.authorization);
      if (!authCheck.ok) {
        res.status(401).json({ error: authCheck.reason || 'Akses ditolak.' });
        return;
      }
    }

    try {
      const result = verifyActiveAdminTotp(code, getClientIpKey(req), firebaseProjectId);
      if (mode === '2fa') {
        res.json({
          ok: true,
          verified: true,
          adminEmail: result.adminEmail,
        });
        return;
      }
      res.json({ ok: true, ...result });
    } catch (err) {
      const status = getErrorStatusCode(err, 401);
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Kode Google Authenticator tidak valid.',
      });
    }
  });

  app.get('/api/admin-auth/qr', async (req, res) => {
    const authCheck = await verifyFirebaseBearerToken(req.headers.authorization);
    if (!authCheck.ok) {
      res.status(401).json({ error: authCheck.reason || 'Akses ditolak.' });
      return;
    }

    const callerEmail = authCheck.email || '';
    const isAllowedAdminCaller =
      callerEmail === ADMIN_FIREBASE_AUTH_EMAIL ||
      (authCheck.emailVerified && callerEmail === ADMIN_ACCOUNT_EMAIL);
    if (!isAllowedAdminCaller) {
      res.status(403).json({
        error: `Hanya Admin (${ADMIN_ACCOUNT_EMAIL}) yang dapat mengakses konfigurasi Google Authenticator.`,
      });
      return;
    }

    const active = getActiveAdminTotpSecret();
    if (!active.secret) {
      res.json({
        configured: false,
        source: 'none',
        accountEmail: ADMIN_ACCOUNT_EMAIL,
        issuer: ADMIN_TOTP_ISSUER,
      });
      return;
    }

    const otpauthUri = buildAdminOtpAuthUri(active.secret);
    const qrDataUrl = await generateQrDataUrl(otpauthUri);
    res.json({
      configured: true,
      source: active.source,
      accountEmail: ADMIN_ACCOUNT_EMAIL,
      issuer: ADMIN_TOTP_ISSUER,
      qrDataUrl,
      otpauthUri,
      secretBase32: active.secret,
    });
  });

  // 1. Offline Wilayah Endpoints (@lokal-id/core)
  app.get('/api/wilayah/parse-nik', (req, res) => {
    const nik = String(req.query.nik || '');
    res.json(parseNikOffline(nik));
  });

  app.post('/api/wilayah/parse-niks', (req, res) => {
    const niks = Array.isArray(req.body?.niks) ? (req.body.niks as string[]) : [];
    const results = niks.map((n) => parseNikOffline(String(n || '')));
    res.json({ results });
  });

  app.get('/api/wilayah/children', (req, res) => {
    const parent = req.query.parent ? String(req.query.parent) : undefined;
    try {
      const list = listWilayah(parent);
      res.json({ items: list });
    } catch {
      res.json({ items: [] });
    }
  });

  // 2. Stateless Google Apps Script Webhook Proxy (avoids browser CORS restriction)
  app.post('/api/sheets-proxy/pull', async (req, res) => {
    const { webhookUrl, syncKey } = req.body as { webhookUrl?: string; syncKey?: string };
    const cleanUrl = String(webhookUrl || '').trim();
    if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) {
      res.status(400).json({ error: 'URL Web App Google Apps Script harus diawali http:// atau https://.' });
      return;
    }
    try {
      const response = await fetchWithTimeout(
        cleanUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'pull', syncKey: String(syncKey || '') }),
        },
        15000
      );
      const json = (await response.json()) as {
        ok?: boolean;
        data?: Record<string, unknown[]>;
        sheetName?: string;
        sheetUrl?: string;
        error?: string;
      };
      if (!json.ok || !json.data) {
        res.status(400).json({ error: json.error || 'Gagal menarik data dari Google Sheets.' });
        return;
      }
      res.json({
        ok: true,
        data: json.data,
        sheetName: json.sheetName || '',
        sheetUrl: json.sheetUrl || '',
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal menghubungi Google Apps Script Webhook.',
      });
    }
  });

  app.post('/api/sheets-proxy/push', async (req, res) => {
    const { webhookUrl, syncKey, data } = req.body as {
      webhookUrl?: string;
      syncKey?: string;
      data?: unknown;
    };
    const cleanUrl = String(webhookUrl || '').trim();
    if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) {
      res.status(400).json({ error: 'URL Web App Google Apps Script harus diawali http:// atau https://.' });
      return;
    }
    try {
      const response = await fetchWithTimeout(
        cleanUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'push',
            syncKey: String(syncKey || ''),
            data,
          }),
        },
        15000
      );
      const json = (await response.json()) as {
        ok?: boolean;
        sheetName?: string;
        sheetUrl?: string;
        error?: string;
      };
      if (!json.ok) {
        res.status(400).json({ error: json.error || 'Gagal sinkronisasi ke Google Sheets.' });
        return;
      }
      res.json({
        ok: true,
        sheetName: json.sheetName || '',
        sheetUrl: json.sheetUrl || '',
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Koneksi webhook Google Sheets gagal.',
      });
    }
  });

  // 2b. Kartu Keluarga (KK) Extraction Endpoint (Server-Side Gemini Multimodal)
  app.post('/api/kk/extract', async (req, res) => {
    const authCheck = await verifyFirebaseBearerToken(req.headers.authorization);
    if (!authCheck.ok) {
      res.status(401).json({ error: authCheck.reason || 'Akses ditolak.' });
      return;
    }

    const { fileData, mimeType } = (req.body || {}) as {
      fileData?: unknown;
      mimeType?: unknown;
    };
    if (typeof fileData !== 'string' || typeof mimeType !== 'string' || !fileData.trim() || !mimeType.trim()) {
      res.status(400).json({ error: 'File gambar atau PDF Kartu Keluarga wajib disertakan.' });
      return;
    }

    try {
      const extracted = await extractKartuKeluargaFromBase64({
        base64Data: fileData,
        mimeType,
      });
      res.json({ ok: true, data: extracted });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal membaca dokumen Kartu Keluarga.';
      const explicitCode =
        err && typeof err === 'object' && 'statusCode' in err
          ? Number((err as { statusCode?: unknown }).statusCode)
          : NaN;
      const status =
        Number.isFinite(explicitCode) && explicitCode >= 400 && explicitCode < 600
          ? explicitCode
          : /format file|tidak valid|ukuran file/i.test(message)
            ? 400
            : /GEMINI_API_KEY/i.test(message)
              ? 500
              : 502;
      res.status(status).json({ error: message });
    }
  });

  // 3. Vite / Static Frontend
  const distDir =
    [path.resolve(SERVER_DIR, 'dist'), path.resolve(process.cwd(), 'dist')].find((dir) =>
      fs.existsSync(path.join(dir, 'index.html'))
    ) || path.resolve(SERVER_DIR, 'dist');
  const hasDistBuild = fs.existsSync(path.join(distDir, 'index.html'));
  const isDevRuntime =
    process.env.NODE_ENV === 'development' ||
    process.env.npm_lifecycle_event === 'dev';

  if (isDevRuntime || (!hasDistBuild && process.env.NODE_ENV !== 'production')) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.html')) {
          res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
        }
      },
    }));
    app.get('*', (_req, res) => {
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`eRapor v2 server running on http://0.0.0.0:${PORT} (static=${!isDevRuntime && hasDistBuild})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
