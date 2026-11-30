import type {AprRecord, AprTemplate, TechnicianProfile} from '../types/apr';

const DB_NAME = 'apr-digital-pro-telecom';
const DB_VERSION = 2;
const STORE_OUTBOX = 'outbox';
const STORE_LICENSE = 'device_license';
const PROFILE_KEY = 'apr_telecom_tech_profile_v1';
const TEMPLATE_CACHE_KEY = 'apr_telecom_active_template_v1';

export interface StoredDeviceLicense {
  id: 'current';
  deviceFingerprint: string;
  deviceToken?: string;
  deviceName?: string;
  technicianName?: string;
  activatedAt?: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
        db.createObjectStore(STORE_OUTBOX, {keyPath: 'clientUuid'});
      }
      if (!db.objectStoreNames.contains(STORE_LICENSE)) {
        db.createObjectStore(STORE_LICENSE, {keyPath: 'id'});
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Erro ao abrir IndexedDB'));
  });
}

export async function loadDeviceLicense(): Promise<StoredDeviceLicense> {
  const fallbackFp =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `DEV-${crypto.randomUUID()}`
      : `DEV-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  if (typeof indexedDB === 'undefined') {
    return {id: 'current', deviceFingerprint: fallbackFp};
  }
  try {
    const db = await openDb();
    const existing = await new Promise<StoredDeviceLicense | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_LICENSE, 'readonly');
      const req = tx.objectStore(STORE_LICENSE).get('current');
      req.onsuccess = () => resolve(req.result as StoredDeviceLicense | undefined);
      req.onerror = () => reject(req.error);
    });
    if (existing && existing.deviceFingerprint) {
      db.close();
      return existing;
    }
    const created: StoredDeviceLicense = {id: 'current', deviceFingerprint: fallbackFp};
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_LICENSE, 'readwrite');
      tx.objectStore(STORE_LICENSE).put(created);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return created;
  } catch {
    return {id: 'current', deviceFingerprint: fallbackFp};
  }
}

export async function saveDeviceLicense(license: StoredDeviceLicense): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_LICENSE, 'readwrite');
    tx.objectStore(STORE_LICENSE).put({...license, id: 'current'});
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function clearDeviceLicenseToken(): Promise<void> {
  const current = await loadDeviceLicense();
  await saveDeviceLicense({
    id: 'current',
    deviceFingerprint: current.deviceFingerprint,
  });
}

export async function saveOfflineApr(record: AprRecord): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_OUTBOX, 'readwrite');
    tx.objectStore(STORE_OUTBOX).put({...record, offlinePending: true});
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function listOfflineAprs(): Promise<AprRecord[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await openDb();
  const items = await new Promise<AprRecord[]>((resolve, reject) => {
    const tx = db.transaction(STORE_OUTBOX, 'readonly');
    const req = tx.objectStore(STORE_OUTBOX).getAll();
    req.onsuccess = () => resolve((req.result as AprRecord[]) || []);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export async function removeOfflineApr(clientUuid: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_OUTBOX, 'readwrite');
    tx.objectStore(STORE_OUTBOX).delete(clientUuid);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export function loadTechnicianProfile(): TechnicianProfile {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return {nome: '', cpf: '', cidade: '', funcao: 'Técnico Telecom'};
    const parsed = JSON.parse(raw) as Partial<TechnicianProfile>;
    return {
      nome: typeof parsed.nome === 'string' ? parsed.nome : '',
      cpf: typeof parsed.cpf === 'string' ? parsed.cpf : '',
      cidade: typeof parsed.cidade === 'string' ? parsed.cidade : '',
      funcao: typeof parsed.funcao === 'string' && parsed.funcao ? parsed.funcao : 'Técnico Telecom',
    };
  } catch {
    return {nome: '', cpf: '', cidade: '', funcao: 'Técnico Telecom'};
  }
}

export function saveTechnicianProfile(profile: TechnicianProfile): void {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Ignora falha de quota em modo privado
  }
}

export function loadCachedTemplate(): AprTemplate | null {
  try {
    const raw = localStorage.getItem(TEMPLATE_CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AprTemplate;
  } catch {
    return null;
  }
}

export function saveCachedTemplate(template: AprTemplate | null): void {
  try {
    if (!template) {
      localStorage.removeItem(TEMPLATE_CACHE_KEY);
    } else {
      localStorage.setItem(TEMPLATE_CACHE_KEY, JSON.stringify(template));
    }
  } catch {
    // Ignora falha de quota
  }
}
