import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {getAdminAccessOverview} from './access-control.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../data');
const BACKUPS_DIR = path.resolve(DATA_DIR, 'backups');
const BACKUP_CONFIG_FILE = path.resolve(DATA_DIR, 'backup-config.json');
const ACTIVITY_LOGS_FILE = path.resolve(DATA_DIR, 'activity-logs.json');

export type BackupIntervalHours = 6 | 12 | 24 | 72 | 168;
export type BackupTrigger = 'manual_download' | 'manual_snapshot' | 'scheduled';
export type ActivityLogCategory = 'apr' | 'license' | 'admin' | 'backup' | 'email';
export type ActivityLogLevel = 'info' | 'warning' | 'error';

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  category: ActivityLogCategory;
  action: string;
  level: ActivityLogLevel;
  actor: string;
  summary: string;
  metadata?: Record<string, string | number | boolean | null>;
}

export interface BackupSnapshotCounts {
  aprs: number;
  enrollmentKeys: number;
  devices: number;
  logs: number;
}

export interface BackupSnapshotMeta {
  id: string;
  fileName: string;
  createdAt: string;
  trigger: 'manual_snapshot' | 'scheduled';
  sizeBytes: number;
  checksumSha256: string;
  includePhotos: boolean;
  counts: BackupSnapshotCounts;
}

export interface BackupScheduleConfig {
  enabled: boolean;
  intervalHours: BackupIntervalHours;
  retentionCount: number;
  includePhotos: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  updatedAt: string;
}

interface BackupStateFile {
  config: BackupScheduleConfig;
  snapshots: BackupSnapshotMeta[];
}

export interface BackupDataSources {
  aprs: Array<Record<string, unknown>>;
  template: Record<string, unknown> | null;
  smtpSummary?: Record<string, unknown> | null;
}

const VALID_INTERVALS: ReadonlyArray<BackupIntervalHours> = [6, 12, 24, 72, 168];
const MAX_ACTIVITY_LOGS = 500;
const SNAPSHOT_ID_PATTERN = /^BKP-\d{8}-\d{6}-[A-F0-9]{6}$/;

function ensureBackupDirectories(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true});
  }
  if (!fs.existsSync(BACKUPS_DIR)) {
    fs.mkdirSync(BACKUPS_DIR, {recursive: true});
  }
}

function atomicWriteJson(targetFile: string, payload: unknown): void {
  ensureBackupDirectories();
  const tmpFile = `${targetFile}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(payload, null, 2), 'utf8');
  fs.renameSync(tmpFile, targetFile);
}

function computeNextRunAt(fromDate: Date, intervalHours: BackupIntervalHours): string {
  return new Date(fromDate.getTime() + intervalHours * 60 * 60 * 1000).toISOString();
}

function createDefaultState(): BackupStateFile {
  const now = new Date();
  return {
    config: {
      enabled: true,
      intervalHours: 24,
      retentionCount: 7,
      includePhotos: true,
      lastRunAt: null,
      nextRunAt: computeNextRunAt(now, 24),
      updatedAt: now.toISOString(),
    },
    snapshots: [],
  };
}

function resolveSafeSnapshotPath(fileName: string): string | null {
  const safeBase = path.basename(fileName);
  if (!safeBase || safeBase !== fileName || !safeBase.endsWith('.json')) {
    return null;
  }
  const resolved = path.resolve(BACKUPS_DIR, safeBase);
  if (!resolved.startsWith(BACKUPS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

export function readActivityLogs(): ActivityLogEntry[] {
  ensureBackupDirectories();
  if (!fs.existsSync(ACTIVITY_LOGS_FILE)) {
    return [];
  }
  try {
    const raw = fs.readFileSync(ACTIVITY_LOGS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ActivityLogEntry[]) : [];
  } catch {
    return [];
  }
}

export function appendActivityLog(input: {
  category: ActivityLogCategory;
  action: string;
  level?: ActivityLogLevel;
  actor?: string;
  summary: string;
  metadata?: Record<string, string | number | boolean | null>;
}): ActivityLogEntry {
  const entry: ActivityLogEntry = {
    id: `LOG-${crypto.randomBytes(5).toString('hex').toUpperCase()}`,
    timestamp: new Date().toISOString(),
    category: input.category,
    action: input.action.trim().slice(0, 80),
    level: input.level || 'info',
    actor: (input.actor || 'system').trim().slice(0, 80),
    summary: input.summary.trim().slice(0, 280),
    metadata: input.metadata,
  };
  const logs = readActivityLogs();
  logs.unshift(entry);
  const trimmed = logs.slice(0, MAX_ACTIVITY_LOGS);
  try {
    atomicWriteJson(ACTIVITY_LOGS_FILE, trimmed);
  } catch (err) {
    console.warn('[BACKUP/LOGS] Não foi possível gravar log de atividade:', err);
  }
  return entry;
}

function readBackupState(): BackupStateFile {
  ensureBackupDirectories();
  if (!fs.existsSync(BACKUP_CONFIG_FILE)) {
    const initial = createDefaultState();
    atomicWriteJson(BACKUP_CONFIG_FILE, initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(BACKUP_CONFIG_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<BackupStateFile>;
    const defaults = createDefaultState();
    const rawCfg = parsed.config || defaults.config;
    const intervalHours = VALID_INTERVALS.includes(rawCfg.intervalHours as BackupIntervalHours)
      ? (rawCfg.intervalHours as BackupIntervalHours)
      : 24;
    const retentionCount =
      typeof rawCfg.retentionCount === 'number' &&
      Number.isInteger(rawCfg.retentionCount) &&
      rawCfg.retentionCount >= 1 &&
      rawCfg.retentionCount <= 30
        ? rawCfg.retentionCount
        : 7;

    const snapshots = Array.isArray(parsed.snapshots)
      ? parsed.snapshots.filter((snap) => {
          if (!snap || typeof snap.id !== 'string' || typeof snap.fileName !== 'string') {
            return false;
          }
          const safePath = resolveSafeSnapshotPath(snap.fileName);
          return Boolean(safePath && fs.existsSync(safePath));
        })
      : [];

    return {
      config: {
        enabled: Boolean(rawCfg.enabled),
        intervalHours,
        retentionCount,
        includePhotos: rawCfg.includePhotos !== false,
        lastRunAt: typeof rawCfg.lastRunAt === 'string' ? rawCfg.lastRunAt : null,
        nextRunAt:
          rawCfg.enabled
            ? typeof rawCfg.nextRunAt === 'string'
              ? rawCfg.nextRunAt
              : computeNextRunAt(new Date(), intervalHours)
            : null,
        updatedAt: typeof rawCfg.updatedAt === 'string' ? rawCfg.updatedAt : new Date().toISOString(),
      },
      snapshots,
    };
  } catch {
    const fallback = createDefaultState();
    atomicWriteJson(BACKUP_CONFIG_FILE, fallback);
    return fallback;
  }
}

function writeBackupState(state: BackupStateFile): void {
  atomicWriteJson(BACKUP_CONFIG_FILE, state);
}

export function isValidIntervalHours(value: unknown): value is BackupIntervalHours {
  return typeof value === 'number' && VALID_INTERVALS.includes(value as BackupIntervalHours);
}

export function buildBackupPayload(
  sources: BackupDataSources,
  options: {includePhotos: boolean; trigger: BackupTrigger},
) {
  const exportedAt = new Date().toISOString();
  // Sanitized license overview: never includes adminPasswordHash or device tokenHash
  const licenses = getAdminAccessOverview();
  const logs = readActivityLogs();

  const sanitizedAprs = sources.aprs.map((apr) => {
    if (options.includePhotos) {
      return apr;
    }
    const rawFotos = Array.isArray(apr.fotos) ? apr.fotos : [];
    return {
      ...apr,
      fotos: rawFotos.map((foto) => {
        if (foto && typeof foto === 'object') {
          const f = foto as Record<string, unknown>;
          return {
            ...f,
            dataUrl: '',
            omittedInBackup: true,
          };
        }
        return foto;
      }),
    };
  });

  const dataSection = {
    aprs: sanitizedAprs,
    licenses,
    template: sources.template,
    logs,
    diagnostics: sources.smtpSummary ? {smtp: sources.smtpSummary} : undefined,
  };

  const dataHash = crypto
    .createHash('sha256')
    .update(JSON.stringify(dataSection))
    .digest('hex');

  const counts: BackupSnapshotCounts = {
    aprs: sanitizedAprs.length,
    enrollmentKeys: licenses.enrollmentKeys.length,
    devices: licenses.devices.length,
    logs: logs.length,
  };

  const payload = {
    schemaVersion: '1.0.0',
    application: 'APR Digital Pro Telecom',
    exportedAt,
    trigger: options.trigger,
    includePhotos: options.includePhotos,
    checksumSha256: dataHash,
    counts,
    data: dataSection,
  };

  return {payload, checksumSha256: dataHash, counts, exportedAt};
}

function formatStampForId(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}-${pad(
    date.getUTCHours(),
  )}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`;
}

export function formatBackupDownloadFileName(date: Date = new Date()): string {
  return `backup-apr-digital-${formatStampForId(date)}.json`;
}

export function createBackupSnapshot(
  sources: BackupDataSources,
  trigger: 'manual_snapshot' | 'scheduled',
  includePhotosOverride?: boolean,
): BackupSnapshotMeta {
  ensureBackupDirectories();
  const state = readBackupState();
  const includePhotos =
    typeof includePhotosOverride === 'boolean' ? includePhotosOverride : state.config.includePhotos;

  const now = new Date();
  const stamp = formatStampForId(now);
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  const id = `BKP-${stamp}-${suffix}`;
  const fileName = `backup-apr-${stamp}-${suffix}.json`;
  const targetPath = resolveSafeSnapshotPath(fileName);
  if (!targetPath) {
    throw new Error('Caminho de snapshot inválido.');
  }

  const {payload, checksumSha256, counts, exportedAt} = buildBackupPayload(sources, {
    includePhotos,
    trigger,
  });

  const serialized = JSON.stringify(payload, null, 2);
  const tmpPath = `${targetPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, serialized, 'utf8');
  fs.renameSync(tmpPath, targetPath);

  const sizeBytes = Buffer.byteLength(serialized, 'utf8');
  const meta: BackupSnapshotMeta = {
    id,
    fileName,
    createdAt: exportedAt,
    trigger,
    sizeBytes,
    checksumSha256,
    includePhotos,
    counts,
  };

  state.snapshots.unshift(meta);

  // Prune old snapshots beyond retention limit
  const retention = state.config.retentionCount;
  if (state.snapshots.length > retention) {
    const removed = state.snapshots.slice(retention);
    state.snapshots = state.snapshots.slice(0, retention);
    for (const oldSnap of removed) {
      const oldPath = resolveSafeSnapshotPath(oldSnap.fileName);
      if (oldPath && fs.existsSync(oldPath)) {
        try {
          fs.unlinkSync(oldPath);
        } catch {
          // Ignore file removal race
        }
      }
    }
  }

  state.config.lastRunAt = exportedAt;
  state.config.nextRunAt = state.config.enabled
    ? computeNextRunAt(now, state.config.intervalHours)
    : null;
  state.config.updatedAt = exportedAt;
  writeBackupState(state);

  appendActivityLog({
    category: 'backup',
    action: trigger === 'scheduled' ? 'backup.scheduled_run' : 'backup.manual_run',
    actor: trigger === 'scheduled' ? 'scheduler' : 'admin',
    summary:
      trigger === 'scheduled'
        ? `Backup programado gerado automaticamente (${counts.aprs} APRs, ${counts.devices} aparelhos, ${counts.logs} logs).`
        : `Snapshot de backup gerado manualmente pelo administrador (${counts.aprs} APRs, ${counts.devices} aparelhos).`,
    metadata: {
      snapshotId: id,
      sizeBytes,
      includePhotos,
    },
  });

  return meta;
}

export function updateBackupScheduleConfig(patch: {
  enabled?: boolean;
  intervalHours?: BackupIntervalHours;
  retentionCount?: number;
  includePhotos?: boolean;
}): BackupScheduleConfig {
  const state = readBackupState();
  const now = new Date();

  if (typeof patch.enabled === 'boolean') {
    state.config.enabled = patch.enabled;
  }
  if (patch.intervalHours !== undefined && isValidIntervalHours(patch.intervalHours)) {
    state.config.intervalHours = patch.intervalHours;
  }
  if (
    typeof patch.retentionCount === 'number' &&
    Number.isInteger(patch.retentionCount) &&
    patch.retentionCount >= 1 &&
    patch.retentionCount <= 30
  ) {
    state.config.retentionCount = patch.retentionCount;
  }
  if (typeof patch.includePhotos === 'boolean') {
    state.config.includePhotos = patch.includePhotos;
  }

  state.config.nextRunAt = state.config.enabled
    ? computeNextRunAt(now, state.config.intervalHours)
    : null;
  state.config.updatedAt = now.toISOString();

  // Enforce reduced retention immediately if needed
  if (state.snapshots.length > state.config.retentionCount) {
    const removed = state.snapshots.slice(state.config.retentionCount);
    state.snapshots = state.snapshots.slice(0, state.config.retentionCount);
    for (const oldSnap of removed) {
      const oldPath = resolveSafeSnapshotPath(oldSnap.fileName);
      if (oldPath && fs.existsSync(oldPath)) {
        try {
          fs.unlinkSync(oldPath);
        } catch {
          // Ignore cleanup errors
        }
      }
    }
  }

  writeBackupState(state);

  appendActivityLog({
    category: 'backup',
    action: 'backup.config_updated',
    actor: 'admin',
    summary: state.config.enabled
      ? `Backup automático configurado a cada ${state.config.intervalHours}h (retenção: ${state.config.retentionCount} arquivos).`
      : 'Backup automático programado desativado pelo administrador.',
    metadata: {
      enabled: state.config.enabled,
      intervalHours: state.config.intervalHours,
      retentionCount: state.config.retentionCount,
      includePhotos: state.config.includePhotos,
    },
  });

  return state.config;
}

export function getAdminBackupOverview(aprsCount: number) {
  const state = readBackupState();
  const licenses = getAdminAccessOverview();
  const logs = readActivityLogs();

  return {
    config: state.config,
    counts: {
      aprs: aprsCount,
      enrollmentKeys: licenses.enrollmentKeys.length,
      devices: licenses.devices.length,
      logs: logs.length,
    },
    snapshots: state.snapshots,
    recentLogs: logs.slice(0, 10),
  };
}

export function getSnapshotForDownload(
  snapshotId: string,
): {filePath: string; fileName: string; meta: BackupSnapshotMeta} | null {
  const trimmed = snapshotId.trim();
  if (!SNAPSHOT_ID_PATTERN.test(trimmed)) {
    return null;
  }
  const state = readBackupState();
  const meta = state.snapshots.find((s) => s.id === trimmed);
  if (!meta) return null;
  const resolved = resolveSafeSnapshotPath(meta.fileName);
  if (!resolved || !fs.existsSync(resolved)) {
    return null;
  }
  return {filePath: resolved, fileName: meta.fileName, meta};
}

export function deleteBackupSnapshot(snapshotId: string): boolean {
  const trimmed = snapshotId.trim();
  if (!SNAPSHOT_ID_PATTERN.test(trimmed)) {
    return false;
  }
  const state = readBackupState();
  const idx = state.snapshots.findIndex((s) => s.id === trimmed);
  if (idx === -1) return false;

  const [target] = state.snapshots.splice(idx, 1);
  const resolved = resolveSafeSnapshotPath(target.fileName);
  if (resolved && fs.existsSync(resolved)) {
    try {
      fs.unlinkSync(resolved);
    } catch {
      // Ignore already-deleted file
    }
  }
  writeBackupState(state);

  appendActivityLog({
    category: 'backup',
    action: 'backup.snapshot_deleted',
    actor: 'admin',
    summary: `Snapshot ${target.id} removido do armazenamento de backups.`,
    metadata: {snapshotId: target.id},
  });

  return true;
}

let schedulerHandle: ReturnType<typeof setInterval> | null = null;

export function startBackupScheduler(getSources: () => BackupDataSources): void {
  if (schedulerHandle) return;
  const checkAndRun = () => {
    try {
      const state = readBackupState();
      if (!state.config.enabled || !state.config.nextRunAt) {
        return;
      }
      const nextMs = new Date(state.config.nextRunAt).getTime();
      if (Number.isNaN(nextMs) || Date.now() < nextMs) {
        return;
      }
      const snapshot = createBackupSnapshot(getSources(), 'scheduled');
      console.log(
        `[BACKUP SCHEDULER] Snapshot programado gerado: ${snapshot.fileName} (${snapshot.counts.aprs} APRs, ${snapshot.counts.devices} aparelhos, ${snapshot.counts.logs} logs)`,
      );
    } catch (err) {
      console.warn('[BACKUP SCHEDULER] Falha ao executar backup programado:', err);
    }
  };

  // Run a check 5 seconds after boot (in case server was offline past nextRunAt), then every 60s
  setTimeout(checkAndRun, 5000).unref();
  schedulerHandle = setInterval(checkAndRun, 60 * 1000);
  schedulerHandle.unref();
}
