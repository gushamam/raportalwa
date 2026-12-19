import crypto from 'node:crypto';
import QRCode from 'qrcode';

export const ADMIN_ACCOUNT_EMAIL = 'spmalihsanwattaqwa@gmail.com';
export const ADMIN_FIREBASE_AUTH_EMAIL = 'admin.alwa@erapor.local';
export const ADMIN_TOTP_ISSUER = 'eRapor Al-Ihsan';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;
const PENDING_TTL_MS = 15 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 5;

let claimedSecret: string | null = null;
let pendingSetup: { secret: string; expiresAt: number } | null = null;
let lastAcceptedTimeStep: number | null = null;

const failedAttemptsByIp = new Map<string, { count: number; resetAt: number }>();

export function normalizeBase32Secret(raw: unknown): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z2-7]/g, '')
    .trim();
}

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < buffer.length; i++) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

export function base32Decode(base32Input: string): Buffer {
  const clean = normalizeBase32Secret(base32Input);
  if (!clean) return Buffer.alloc(0);

  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

export function generateTotpCodeForStep(secretBase32: string, step: number): string {
  const key = base32Decode(secretBase32);
  if (key.length < 10) {
    throw new Error('Secret Google Authenticator tidak valid.');
  }

  const counter = Buffer.alloc(8);
  const high = Math.floor(step / 0x100000000);
  const low = step >>> 0;
  counter.writeUInt32BE(high, 0);
  counter.writeUInt32BE(low, 4);

  const hmac = crypto.createHmac('sha1', key).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const otp = binary % 10 ** TOTP_DIGITS;
  return String(otp).padStart(TOTP_DIGITS, '0');
}

export function verifyTotpCode(
  secretBase32: string,
  codeInput: string,
  allowStepReplay = false
): { valid: boolean; replayed?: boolean; matchedStep?: number } {
  const cleanCode = String(codeInput || '').replace(/\s+/g, '').trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    return { valid: false };
  }

  const currentStep = Math.floor(Date.now() / 1000 / TOTP_PERIOD_SECONDS);
  const codeBuf = Buffer.from(cleanCode, 'utf8');

  for (const offset of [0, -1, 1]) {
    const step = currentStep + offset;
    const expected = generateTotpCodeForStep(secretBase32, step);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (
      expectedBuf.length === codeBuf.length &&
      crypto.timingSafeEqual(expectedBuf, codeBuf)
    ) {
      if (!allowStepReplay && lastAcceptedTimeStep !== null && step <= lastAcceptedTimeStep) {
        return { valid: false, replayed: true };
      }
      return { valid: true, matchedStep: step };
    }
  }

  return { valid: false };
}

export function getActiveAdminTotpSecret(): {
  secret: string | null;
  source: 'env' | 'claimed' | 'none';
} {
  const envSecret = normalizeBase32Secret(process.env.ADMIN_TOTP_SECRET);
  if (envSecret.length >= 16) {
    return { secret: envSecret, source: 'env' };
  }
  if (claimedSecret && claimedSecret.length >= 16) {
    return { secret: claimedSecret, source: 'claimed' };
  }
  return { secret: null, source: 'none' };
}

export function buildAdminOtpAuthUri(secretBase32: string): string {
  const label = `${encodeURIComponent(ADMIN_TOTP_ISSUER)}:${encodeURIComponent(ADMIN_ACCOUNT_EMAIL)}`;
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer: ADMIN_TOTP_ISSUER,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export async function generateQrDataUrl(otpauthUri: string): Promise<string> {
  return QRCode.toDataURL(otpauthUri, {
    width: 240,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#064e3b',
      light: '#ffffff',
    },
  });
}

export function deriveFirebaseAdminCredential(secretBase32: string, projectId: string): string {
  const normalized = normalizeBase32Secret(secretBase32);
  return crypto
    .createHmac('sha256', normalized)
    .update(`erapor-admin-firebase-auth-v1:${projectId || 'default'}`)
    .digest('base64url');
}

export function checkTotpRateLimit(clientKey: string): {
  allowed: boolean;
  retryAfterSeconds?: number;
} {
  const now = Date.now();
  const entry = failedAttemptsByIp.get(clientKey);
  if (!entry) return { allowed: true };
  if (now >= entry.resetAt) {
    failedAttemptsByIp.delete(clientKey);
    return { allowed: true };
  }
  if (entry.count >= RATE_LIMIT_MAX_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  return { allowed: true };
}

export function recordFailedTotpAttempt(clientKey: string): void {
  const now = Date.now();
  const entry = failedAttemptsByIp.get(clientKey);
  if (!entry || now >= entry.resetAt) {
    failedAttemptsByIp.set(clientKey, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

export function clearTotpRateLimit(clientKey: string): void {
  failedAttemptsByIp.delete(clientKey);
}

export async function initAdminTotpSetup(): Promise<{
  accountEmail: string;
  issuer: string;
  secretBase32: string;
  otpauthUri: string;
  qrDataUrl: string;
}> {
  const active = getActiveAdminTotpSecret();
  if (active.secret) {
    const err = new Error('Google Authenticator Admin sudah diaktifkan.');
    (err as Error & { statusCode?: number }).statusCode = 409;
    throw err;
  }

  const now = Date.now();
  if (!pendingSetup || now >= pendingSetup.expiresAt) {
    const randomBytes = crypto.randomBytes(20);
    pendingSetup = {
      secret: base32Encode(randomBytes),
      expiresAt: now + PENDING_TTL_MS,
    };
  }

  const otpauthUri = buildAdminOtpAuthUri(pendingSetup.secret);
  const qrDataUrl = await generateQrDataUrl(otpauthUri);
  return {
    accountEmail: ADMIN_ACCOUNT_EMAIL,
    issuer: ADMIN_TOTP_ISSUER,
    secretBase32: pendingSetup.secret,
    otpauthUri,
    qrDataUrl,
  };
}

export function confirmAdminTotpSetup(
  codeInput: string,
  clientKey: string,
  projectId: string
): {
  adminEmail: string;
  authEmail: string;
  authCredential: string;
  secretToPersist: string;
} {
  const active = getActiveAdminTotpSecret();
  if (active.secret) {
    const err = new Error('Google Authenticator Admin sudah diaktifkan sebelumnya.');
    (err as Error & { statusCode?: number }).statusCode = 409;
    throw err;
  }

  const limitCheck = checkTotpRateLimit(clientKey);
  if (!limitCheck.allowed) {
    const err = new Error(
      `Terlalu banyak percobaan salah. Coba lagi dalam ${limitCheck.retryAfterSeconds} detik.`
    );
    (err as Error & { statusCode?: number }).statusCode = 429;
    throw err;
  }

  if (!pendingSetup || Date.now() >= pendingSetup.expiresAt) {
    pendingSetup = null;
    const err = new Error('Sesi pembuatan QR setup kedaluwarsa. Klik buat QR Code ulang.');
    (err as Error & { statusCode?: number }).statusCode = 400;
    throw err;
  }

  const result = verifyTotpCode(pendingSetup.secret, codeInput, true);
  if (!result.valid || result.matchedStep === undefined) {
    recordFailedTotpAttempt(clientKey);
    const err = new Error('Kode 6 digit Google Authenticator tidak cocok. Pastikan waktu HP Anda sinkron.');
    (err as Error & { statusCode?: number }).statusCode = 401;
    throw err;
  }

  clearTotpRateLimit(clientKey);
  claimedSecret = pendingSetup.secret;
  pendingSetup = null;
  lastAcceptedTimeStep = result.matchedStep;

  return {
    adminEmail: ADMIN_ACCOUNT_EMAIL,
    authEmail: ADMIN_FIREBASE_AUTH_EMAIL,
    authCredential: deriveFirebaseAdminCredential(claimedSecret, projectId),
    secretToPersist: claimedSecret,
  };
}

export function verifyActiveAdminTotp(
  codeInput: string,
  clientKey: string,
  projectId: string
): {
  adminEmail: string;
  authEmail: string;
  authCredential: string;
} {
  const active = getActiveAdminTotpSecret();
  if (!active.secret) {
    const err = new Error('Google Authenticator Admin belum diaktivasi.');
    (err as Error & { statusCode?: number }).statusCode = 412;
    throw err;
  }

  const limitCheck = checkTotpRateLimit(clientKey);
  if (!limitCheck.allowed) {
    const err = new Error(
      `Terlalu banyak percobaan kode salah. Tunggu ${limitCheck.retryAfterSeconds} detik sebelum mencoba lagi.`
    );
    (err as Error & { statusCode?: number }).statusCode = 429;
    throw err;
  }

  const result = verifyTotpCode(active.secret, codeInput, false);
  if (!result.valid || result.matchedStep === undefined) {
    if (result.replayed) {
      const err = new Error('Kode 6 digit ini baru saja digunakan. Tunggu kode berikutnya di Google Authenticator.');
      (err as Error & { statusCode?: number }).statusCode = 401;
      throw err;
    }
    recordFailedTotpAttempt(clientKey);
    const err = new Error('Kode Google Authenticator salah atau sudah kedaluwarsa.');
    (err as Error & { statusCode?: number }).statusCode = 401;
    throw err;
  }

  clearTotpRateLimit(clientKey);
  lastAcceptedTimeStep = result.matchedStep;

  return {
    adminEmail: ADMIN_ACCOUNT_EMAIL,
    authEmail: ADMIN_FIREBASE_AUTH_EMAIL,
    authCredential: deriveFirebaseAdminCredential(active.secret, projectId),
  };
}
