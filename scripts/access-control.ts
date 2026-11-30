import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../data');
const ACCESS_FILE = path.resolve(DATA_DIR, 'access-control.json');

// Session signing secret: reads from process.env with secure in-memory random fallback
const SESSION_SIGNING_KEY = (process.env.SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');
const ADMIN_TOKEN_TTL_MS = 8 * 60 * 60 * 1000;

export interface StoredEnrollmentKey {
  id: string;
  code: string;
  label: string;
  maxUses: number;
  usedCount: number;
  active: boolean;
  createdAt: string;
  expiresAt?: string;
}

export interface StoredDevice {
  id: string;
  deviceFingerprint: string;
  deviceName: string;
  technicianName: string;
  tokenHash: string;
  keyCodeUsed: string;
  status: 'active' | 'revoked';
  activatedAt: string;
  lastSeenAt: string;
  aprsCount: number;
}

export interface AccessControlStore {
  adminPasswordHash?: string;
  requireDeviceActivation: boolean;
  maxSeats: number;
  organizationName: string;
  cloudServerUrl: string;
  enrollmentKeys: StoredEnrollmentKey[];
  devices: StoredDevice[];
  updatedAt: string;
}

function ensureAccessFile(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true});
  }
  if (!fs.existsSync(ACCESS_FILE)) {
    const initial: AccessControlStore = {
      requireDeviceActivation: false,
      maxSeats: 5,
      organizationName: 'INFOLIC Telecom',
      cloudServerUrl: (process.env.APP_URL || '').trim(),
      enrollmentKeys: [],
      devices: [],
      updatedAt: new Date().toISOString(),
    };
    writeAccessStore(initial);
  }
}

export function readAccessStore(): AccessControlStore {
  ensureAccessFile();
  try {
    const raw = fs.readFileSync(ACCESS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AccessControlStore>;
    return {
      adminPasswordHash: typeof parsed.adminPasswordHash === 'string' ? parsed.adminPasswordHash : undefined,
      requireDeviceActivation: Boolean(parsed.requireDeviceActivation),
      maxSeats:
        typeof parsed.maxSeats === 'number' && Number.isInteger(parsed.maxSeats) && parsed.maxSeats >= 1
          ? parsed.maxSeats
          : 5,
      organizationName:
        typeof parsed.organizationName === 'string' && parsed.organizationName.trim()
          ? parsed.organizationName.trim()
          : 'INFOLIC Telecom',
      cloudServerUrl: typeof parsed.cloudServerUrl === 'string' ? parsed.cloudServerUrl.trim() : '',
      enrollmentKeys: Array.isArray(parsed.enrollmentKeys) ? parsed.enrollmentKeys : [],
      devices: Array.isArray(parsed.devices) ? parsed.devices : [],
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return {
      requireDeviceActivation: false,
      maxSeats: 5,
      organizationName: 'INFOLIC Telecom',
      cloudServerUrl: (process.env.APP_URL || '').trim(),
      enrollmentKeys: [],
      devices: [],
      updatedAt: new Date().toISOString(),
    };
  }
}

export function writeAccessStore(store: AccessControlStore): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true});
  }
  store.updatedAt = new Date().toISOString();
  const tmpFile = path.resolve(DATA_DIR, `access-control.${process.pid}.tmp`);
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpFile, ACCESS_FILE);
}

function getEnvAdminPassword(): string {
  return (process.env.ADMIN_MASTER_PASSWORD || '').trim();
}

export function getAdminAuthStatus(): {configuredViaEnv: boolean; needsSetup: boolean} {
  const envPass = getEnvAdminPassword();
  if (envPass) {
    return {configuredViaEnv: true, needsSetup: false};
  }
  const store = readAccessStore();
  return {
    configuredViaEnv: false,
    needsSetup: !store.adminPasswordHash,
  };
}

function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(keyHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const aHash = crypto.createHash('sha256').update(a).digest();
  const bHash = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(aHash, bHash);
}

export function setupInitialAdminPassword(password: string): {ok: boolean; error?: string} {
  if (getEnvAdminPassword()) {
    return {ok: false, error: 'A senha mestre já está configurada nas variáveis de ambiente do servidor.'};
  }
  const trimmed = password.trim();
  if (trimmed.length < 6 || trimmed.length > 128) {
    return {ok: false, error: 'Defina uma senha mestre entre 6 e 128 caracteres.'};
  }
  const store = readAccessStore();
  if (store.adminPasswordHash) {
    return {ok: false, error: 'A senha mestre já foi definida anteriormente.'};
  }
  store.adminPasswordHash = hashPasswordScrypt(trimmed);
  writeAccessStore(store);
  return {ok: true};
}

export function verifyAdminPassword(password: string): boolean {
  const candidate = password.trim();
  if (!candidate) return false;
  const envPass = getEnvAdminPassword();
  if (envPass) {
    return timingSafeStringEqual(candidate, envPass);
  }
  const store = readAccessStore();
  if (!store.adminPasswordHash) return false;
  return verifyPasswordScrypt(candidate, store.adminPasswordHash);
}

export function issueAdminBearerToken(): {token: string; expiresAt: string} {
  const exp = Date.now() + ADMIN_TOKEN_TTL_MS;
  const payload = Buffer.from(
    JSON.stringify({
      role: 'master_admin',
      exp,
      nonce: crypto.randomBytes(12).toString('hex'),
    }),
    'utf8',
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SIGNING_KEY).update(payload).digest('base64url');
  return {
    token: `${payload}.${sig}`,
    expiresAt: new Date(exp).toISOString(),
  };
}

export function verifyAdminBearerToken(authHeader: string | undefined): boolean {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice('Bearer '.length).trim();
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;

  const expectedSig = crypto.createHmac('sha256', SESSION_SIGNING_KEY).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return false;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      role?: string;
      exp?: number;
    };
    return parsed.role === 'master_admin' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateEnrollmentKeyCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  const chars: string[] = [];
  for (let i = 0; i < 8; i++) {
    chars.push(alphabet[bytes[i] % alphabet.length]);
  }
  return `APR-${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}`;
}

export function countActiveSeats(store: AccessControlStore): number {
  return store.devices.filter((d) => d.status === 'active').length;
}

export function sanitizeDeviceForClient(device: StoredDevice) {
  return {
    id: device.id,
    deviceFingerprint: device.deviceFingerprint,
    deviceName: device.deviceName,
    technicianName: device.technicianName,
    keyCodeUsed: device.keyCodeUsed,
    status: device.status,
    activatedAt: device.activatedAt,
    lastSeenAt: device.lastSeenAt,
    aprsCount: device.aprsCount,
  };
}

export function getPublicAccessStatus(deviceToken: string | undefined) {
  const store = readAccessStore();
  const activeSeats = countActiveSeats(store);
  const availableSeats = Math.max(0, store.maxSeats - activeSeats);

  let deviceAuthorized = !store.requireDeviceActivation;
  let deviceStatus: 'none' | 'active' | 'revoked' | 'invalid' = 'none';
  let deviceName: string | undefined;
  let technicianName: string | undefined;

  const trimmedToken = (deviceToken || '').trim();
  if (trimmedToken) {
    const incomingHash = sha256Hex(trimmedToken);
    const match = store.devices.find((d) => timingSafeStringEqual(d.tokenHash, incomingHash));
    if (match) {
      deviceStatus = match.status;
      deviceName = match.deviceName;
      technicianName = match.technicianName;
      deviceAuthorized = match.status === 'active';
    } else {
      deviceStatus = 'invalid';
      deviceAuthorized = !store.requireDeviceActivation;
    }
  }

  return {
    requireDeviceActivation: store.requireDeviceActivation,
    maxSeats: store.maxSeats,
    activeSeats,
    availableSeats,
    organizationName: store.organizationName,
    deviceAuthorized,
    deviceStatus,
    deviceName,
    technicianName,
  };
}

export function verifyDeviceTokenForRequest(
  deviceToken: string | undefined,
  authHeader: string | undefined,
): {allowed: boolean; deviceId?: string; reason?: string} {
  const store = readAccessStore();
  if (verifyAdminBearerToken(authHeader)) {
    return {allowed: true};
  }

  const trimmedToken = (deviceToken || '').trim();
  if (trimmedToken) {
    const incomingHash = sha256Hex(trimmedToken);
    const idx = store.devices.findIndex((d) => timingSafeStringEqual(d.tokenHash, incomingHash));
    if (idx !== -1) {
      const dev = store.devices[idx];
      if (dev.status === 'revoked') {
        return {
          allowed: false,
          reason: 'O acesso deste aparelho foi bloqueado pelo administrador no Painel Mestre.',
        };
      }
      store.devices[idx] = {
        ...dev,
        lastSeenAt: new Date().toISOString(),
      };
      writeAccessStore(store);
      return {allowed: true, deviceId: dev.id};
    }
  }

  if (!store.requireDeviceActivation) {
    return {allowed: true};
  }

  return {
    allowed: false,
    reason: 'Este aparelho precisa de uma chave de ativação válida liberada pelo administrador.',
  };
}

export function incrementDeviceAprCount(deviceId: string | undefined): void {
  if (!deviceId) return;
  const store = readAccessStore();
  const idx = store.devices.findIndex((d) => d.id === deviceId);
  if (idx === -1) return;
  store.devices[idx] = {
    ...store.devices[idx],
    aprsCount: (store.devices[idx].aprsCount || 0) + 1,
    lastSeenAt: new Date().toISOString(),
  };
  writeAccessStore(store);
}

export function activateDeviceWithKey(input: {
  keyCode: string;
  deviceFingerprint: string;
  deviceName: string;
  technicianName: string;
}):
  | {ok: true; deviceToken: string; device: ReturnType<typeof sanitizeDeviceForClient>}
  | {ok: false; statusCode: number; error: string} {
  const keyCode = input.keyCode.trim().toUpperCase();
  const deviceFingerprint = input.deviceFingerprint.trim().slice(0, 120);
  const deviceName = input.deviceName.trim().slice(0, 100);
  const technicianName = input.technicianName.trim().slice(0, 120);

  if (!keyCode || !deviceFingerprint || !deviceName || !technicianName) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Informe seu nome, identificação do aparelho e a chave de liberação.',
    };
  }

  const store = readAccessStore();
  const keyIndex = store.enrollmentKeys.findIndex((k) => k.code.toUpperCase() === keyCode);
  if (keyIndex === -1) {
    return {ok: false, statusCode: 403, error: 'Chave de ativação inválida ou não encontrada.'};
  }
  const key = store.enrollmentKeys[keyIndex];
  if (!key.active) {
    return {ok: false, statusCode: 403, error: 'Esta chave de ativação foi revogada pelo administrador.'};
  }
  if (key.expiresAt && new Date(key.expiresAt).getTime() < Date.now()) {
    return {ok: false, statusCode: 403, error: 'Esta chave de ativação está expirada.'};
  }

  const existingIdx = store.devices.findIndex((d) => d.deviceFingerprint === deviceFingerprint);
  const now = new Date().toISOString();

  if (existingIdx !== -1) {
    const existing = store.devices[existingIdx];
    if (existing.status === 'revoked') {
      return {
        ok: false,
        statusCode: 403,
        error: 'Este aparelho foi bloqueado pelo administrador. Solicite a reativação no Painel Mestre.',
      };
    }
    const freshToken = crypto.randomBytes(32).toString('hex');
    const updated: StoredDevice = {
      ...existing,
      deviceName,
      technicianName,
      tokenHash: sha256Hex(freshToken),
      lastSeenAt: now,
    };
    store.devices[existingIdx] = updated;
    writeAccessStore(store);
    return {ok: true, deviceToken: freshToken, device: sanitizeDeviceForClient(updated)};
  }

  const activeSeats = countActiveSeats(store);
  if (activeSeats >= store.maxSeats) {
    return {
      ok: false,
      statusCode: 403,
      error: `Limite máximo de ${store.maxSeats} acesso(s) atingido. Solicite ao administrador a liberação de mais vagas.`,
    };
  }

  if (key.maxUses > 0 && key.usedCount >= key.maxUses) {
    return {
      ok: false,
      statusCode: 403,
      error: 'Esta chave já atingiu o limite de ativações permitido. Solicite uma nova chave ao administrador.',
    };
  }

  const deviceToken = crypto.randomBytes(32).toString('hex');
  const newDevice: StoredDevice = {
    id: `DEV-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    deviceFingerprint,
    deviceName,
    technicianName,
    tokenHash: sha256Hex(deviceToken),
    keyCodeUsed: key.code,
    status: 'active',
    activatedAt: now,
    lastSeenAt: now,
    aprsCount: 0,
  };

  store.devices.unshift(newDevice);
  store.enrollmentKeys[keyIndex] = {
    ...key,
    usedCount: (key.usedCount || 0) + 1,
  };
  writeAccessStore(store);

  return {ok: true, deviceToken, device: sanitizeDeviceForClient(newDevice)};
}

export function getAdminAccessOverview() {
  const store = readAccessStore();
  const activeSeats = countActiveSeats(store);
  return {
    requireDeviceActivation: store.requireDeviceActivation,
    maxSeats: store.maxSeats,
    activeSeats,
    availableSeats: Math.max(0, store.maxSeats - activeSeats),
    organizationName: store.organizationName,
    cloudServerUrl: store.cloudServerUrl || (process.env.APP_URL || '').trim(),
    enrollmentKeys: store.enrollmentKeys,
    devices: store.devices.map(sanitizeDeviceForClient),
    updatedAt: store.updatedAt,
  };
}
