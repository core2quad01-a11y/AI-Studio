import React, {useCallback, useEffect, useState} from 'react';
import {
  CheckCircle2,
  Clock,
  DatabaseBackup,
  Download,
  HardDrive,
  RefreshCw,
  Save,
  Trash2,
} from 'lucide-react';
import type {AdminBackupOverview, BackupIntervalHours} from '../types/apr';
import {apiUrl, buildApiHeaders} from '../utils/api';

interface ScheduledBackupPanelProps {
  adminToken: string;
  refreshNonce?: number;
  onAuthExpired?: () => void;
}

const INTERVAL_OPTIONS: Array<{value: BackupIntervalHours; label: string}> = [
  {value: 6, label: '6h'},
  {value: 12, label: '12h'},
  {value: 24, label: 'Diário'},
  {value: 72, label: '3 dias'},
  {value: 168, label: 'Semanal'},
];

const RETENTION_OPTIONS = [3, 7, 14, 30];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function extractFilenameFromHeader(disposition: string | null, fallback: string): string {
  if (!disposition) return fallback;
  const match = /filename="?([^";\n]+)"?/i.exec(disposition);
  return match && match[1] ? match[1].trim() : fallback;
}

export const ScheduledBackupPanel: React.FC<ScheduledBackupPanelProps> = ({
  adminToken,
  refreshNonce = 0,
  onAuthExpired,
}) => {
  const [overview, setOverview] = useState<AdminBackupOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{type: 'success' | 'error'; text: string} | null>(null);

  const [enabledInput, setEnabledInput] = useState(true);
  const [intervalInput, setIntervalInput] = useState<BackupIntervalHours>(24);
  const [retentionInput, setRetentionInput] = useState(7);
  const [includePhotosInput, setIncludePhotosInput] = useState(true);

  const [savingConfig, setSavingConfig] = useState(false);
  const [downloadingNow, setDownloadingNow] = useState(false);
  const [runningSnapshot, setRunningSnapshot] = useState(false);
  const [busySnapshotId, setBusySnapshotId] = useState<string | null>(null);

  const fetchOverview = useCallback(async () => {
    if (!adminToken) return;
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch(apiUrl('/api/admin/backup/overview'), {
        headers: buildApiHeaders({}, true),
        cache: 'no-store',
      });
      if (resp.status === 401) {
        onAuthExpired?.();
        return;
      }
      if (!resp.ok) {
        const body = (await resp.json().catch(() => ({}))) as {erro?: string};
        throw new Error(body.erro || 'Não foi possível carregar os dados de backup.');
      }
      const data = (await resp.json()) as AdminBackupOverview;
      setOverview(data);
      setEnabledInput(data.config.enabled);
      setIntervalInput(data.config.intervalHours);
      setRetentionInput(data.config.retentionCount);
      setIncludePhotosInput(data.config.includePhotos);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao consultar o sistema de backup.');
    } finally {
      setLoading(false);
    }
  }, [adminToken, onAuthExpired]);

  useEffect(() => {
    void fetchOverview();
  }, [fetchOverview, refreshNonce]);

  const triggerAuthenticatedJsonDownload = async (endpoint: string, fallbackFileName: string) => {
    const resp = await fetch(apiUrl(endpoint), {
      headers: buildApiHeaders({}, true),
      cache: 'no-store',
    });
    if (resp.status === 401) {
      onAuthExpired?.();
      return false;
    }
    if (!resp.ok) {
      const body = (await resp.json().catch(() => ({}))) as {erro?: string};
      throw new Error(body.erro || 'Falha ao baixar o arquivo de backup.');
    }
    const blob = await resp.blob();
    const fileName = extractFilenameFromHeader(resp.headers.get('Content-Disposition'), fallbackFileName);
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    return true;
  };

  const handleDownloadImmediateBackup = async () => {
    setDownloadingNow(true);
    setFeedback(null);
    try {
      const query = includePhotosInput ? 'includePhotos=true' : 'includePhotos=false';
      const ok = await triggerAuthenticatedJsonDownload(
        `/api/admin/backup/export?${query}`,
        `backup-apr-digital-${new Date().toISOString().slice(0, 10)}.json`,
      );
      if (ok) {
        setFeedback({
          type: 'success',
          text: 'Backup JSON completo baixado (APRs, licenças sanitizadas, modelo e logs de auditoria).',
        });
        void fetchOverview();
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao gerar download do backup JSON.',
      });
    } finally {
      setDownloadingNow(false);
    }
  };

  const handleRunServerSnapshot = async () => {
    setRunningSnapshot(true);
    setFeedback(null);
    try {
      const resp = await fetch(apiUrl('/api/admin/backup/run'), {
        method: 'POST',
        headers: buildApiHeaders({'Content-Type': 'application/json'}, true),
        body: JSON.stringify({includePhotos: includePhotosInput}),
      });
      if (resp.status === 401) {
        onAuthExpired?.();
        return;
      }
      const data = (await resp.json()) as {ok?: boolean; overview?: AdminBackupOverview; erro?: string};
      if (!resp.ok || !data.ok) {
        setFeedback({type: 'error', text: data.erro || 'Não foi possível gerar o snapshot no servidor.'});
        return;
      }
      if (data.overview) {
        setOverview(data.overview);
      } else {
        void fetchOverview();
      }
      setFeedback({
        type: 'success',
        text: 'Snapshot salvo no servidor com verificação SHA-256.',
      });
    } catch {
      setFeedback({type: 'error', text: 'Sem conexão com o servidor para salvar snapshot.'});
    } finally {
      setRunningSnapshot(false);
    }
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    setFeedback(null);
    try {
      const resp = await fetch(apiUrl('/api/admin/backup/config'), {
        method: 'PUT',
        headers: buildApiHeaders({'Content-Type': 'application/json'}, true),
        body: JSON.stringify({
          enabled: enabledInput,
          intervalHours: intervalInput,
          retentionCount: retentionInput,
          includePhotos: includePhotosInput,
        }),
      });
      if (resp.status === 401) {
        onAuthExpired?.();
        return;
      }
      const data = (await resp.json()) as {ok?: boolean; overview?: AdminBackupOverview; erro?: string};
      if (!resp.ok || !data.ok) {
        setFeedback({type: 'error', text: data.erro || 'Erro ao salvar programação de backup.'});
        return;
      }
      if (data.overview) {
        setOverview(data.overview);
      }
      setFeedback({
        type: 'success',
        text: enabledInput
          ? `Backup programado salvo — próximo snapshot automático em ${formatDateTime(
              data.overview?.config.nextRunAt ?? null,
            )}.`
          : 'Programação salva com backup automático desativado.',
      });
    } catch {
      setFeedback({type: 'error', text: 'Sem conexão com o servidor.'});
    } finally {
      setSavingConfig(false);
    }
  };

  const handleDownloadSnapshot = async (id: string, fileName: string) => {
    setBusySnapshotId(id);
    setFeedback(null);
    try {
      await triggerAuthenticatedJsonDownload(
        `/api/admin/backup/snapshots/${encodeURIComponent(id)}/download`,
        fileName,
      );
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao baixar snapshot.',
      });
    } finally {
      setBusySnapshotId(null);
    }
  };

  const handleDeleteSnapshot = async (id: string) => {
    setBusySnapshotId(id);
    setFeedback(null);
    try {
      const resp = await fetch(apiUrl(`/api/admin/backup/snapshots/${encodeURIComponent(id)}`), {
        method: 'DELETE',
        headers: buildApiHeaders({}, true),
      });
      if (resp.status === 401) {
        onAuthExpired?.();
        return;
      }
      const data = (await resp.json()) as {ok?: boolean; overview?: AdminBackupOverview; erro?: string};
      if (!resp.ok || !data.ok) {
        setFeedback({type: 'error', text: data.erro || 'Não foi possível excluir o snapshot.'});
        return;
      }
      if (data.overview) {
        setOverview(data.overview);
      } else {
        void fetchOverview();
      }
      setFeedback({type: 'success', text: `Snapshot ${id} excluído do servidor.`});
    } catch {
      setFeedback({type: 'error', text: 'Sem conexão com o servidor.'});
    } finally {
      setBusySnapshotId(null);
    }
  };

  const counts = overview?.counts;
  const snapshots = overview?.snapshots ?? [];

  return (
    <section
      aria-label="Backup programado e exportação JSON"
      className="rounded-2xl border border-slate-200 bg-white overflow-hidden"
    >
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 p-5 lg:flex-row lg:items-center">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <DatabaseBackup className="h-4 w-4 text-slate-700 shrink-0" />
            <h3 className="text-base font-bold text-slate-900">
              4. Backup Programado & Exportação JSON
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Exporte todos os dados do servidor (APRs, licenças, aparelhos e logs) em JSON com integridade SHA-256 ou programe cópias automáticas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={runningSnapshot}
            onClick={() => void handleRunServerSnapshot()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <HardDrive className="h-3.5 w-3.5" />
            <span>{runningSnapshot ? 'Salvando...' : 'Gerar Snapshot Agora'}</span>
          </button>
          <button
            type="button"
            disabled={downloadingNow}
            onClick={() => void handleDownloadImmediateBackup()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{downloadingNow ? 'Exportando JSON...' : 'Baixar Backup JSON'}</span>
          </button>
        </div>
      </div>

      {/* KPI Strip — Hairline Divided, Zero Nested Cards */}
      <div className="grid grid-cols-2 divide-x divide-y divide-slate-200 border-b border-slate-200 lg:grid-cols-4 lg:divide-y-0">
        <div className="px-5 py-3.5">
          <p className="text-[11px] font-medium text-slate-500">APRs no servidor</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
            {loading && !counts ? '—' : counts?.aprs ?? 0}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Registros completos</p>
        </div>

        <div className="px-5 py-3.5">
          <p className="text-[11px] font-medium text-slate-500">Licenças e aparelhos</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
            {loading && !counts ? '—' : `${counts?.enrollmentKeys ?? 0} / ${counts?.devices ?? 0}`}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Chaves / celulares (sem segredos)</p>
        </div>

        <div className="px-5 py-3.5">
          <p className="text-[11px] font-medium text-slate-500">Logs de auditoria</p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
            {loading && !counts ? '—' : counts?.logs ?? 0}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Eventos de operação e acesso</p>
        </div>

        <div className="px-5 py-3.5">
          <p className="text-[11px] font-medium text-slate-500">Próximo backup programado</p>
          <p className="mt-1 font-mono text-sm font-bold tabular-nums text-slate-900">
            {loading && !overview
              ? '—'
              : overview?.config.enabled
                ? formatDateTime(overview.config.nextRunAt)
                : 'Desativado'}
          </p>
          <p className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
            Último: {formatDateTime(overview?.config.lastRunAt ?? null)}
          </p>
        </div>
      </div>

      {/* Feedback / Error Bar */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 border-b px-5 py-3 text-xs font-semibold ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          <span className="flex items-center gap-2">
            {feedback.type === 'success' && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
            <span>{feedback.text}</span>
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="underline cursor-pointer">
            Fechar
          </button>
        </div>
      )}

      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rose-200 bg-rose-50 px-5 py-3 text-xs text-rose-900">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void fetchOverview()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-semibold text-rose-800 hover:bg-rose-50 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Tentar novamente</span>
          </button>
        </div>
      )}

      {/* Schedule Configuration Form */}
      <form
        onSubmit={handleSaveSchedule}
        className="border-b border-slate-200 bg-slate-50/60 px-5 py-4 space-y-4"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-5">
            <label className="inline-flex items-center gap-2.5 text-xs font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={enabledInput}
                onChange={(e) => setEnabledInput(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-slate-900 cursor-pointer"
              />
              <span>Ativar rotina programada no servidor</span>
            </label>

            <label className="inline-flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includePhotosInput}
                onChange={(e) => setIncludePhotosInput(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 accent-slate-900 cursor-pointer"
              />
              <span>Incluir fotos das APRs no JSON</span>
            </label>
          </div>

          <button
            type="submit"
            disabled={savingConfig}
            className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-900 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            <span>{savingConfig ? 'Salvando...' : 'Salvar Programação'}</span>
          </button>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
              <Clock className="h-3.5 w-3.5 text-slate-500" />
              <span>Frequência:</span>
            </span>
            <div
              role="group"
              aria-label="Frequência de backup automático"
              className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1"
            >
              {INTERVAL_OPTIONS.map((opt) => {
                const active = intervalInput === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setIntervalInput(opt.value)}
                    className={`min-h-[30px] rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="backup-retention" className="text-xs font-semibold text-slate-600 whitespace-nowrap">
              Retenção no servidor:
            </label>
            <select
              id="backup-retention"
              value={retentionInput}
              onChange={(e) => setRetentionInput(Number(e.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs font-semibold text-slate-900 focus:border-slate-500 focus:outline-none"
            >
              {RETENTION_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  Últimos {n} arquivos
                </option>
              ))}
            </select>
          </div>
        </div>
      </form>

      {/* Saved Snapshots Table */}
      <div className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold text-slate-800">
            Histórico de Snapshots Armazenados no Servidor
          </h4>
          <span className="font-mono text-[11px] tabular-nums text-slate-500">
            {snapshots.length} de {overview?.config.retentionCount ?? retentionInput} retidos
          </span>
        </div>

        {loading && !overview ? (
          <div className="space-y-2">
            <div className="h-11 animate-pulse rounded-lg bg-slate-100" />
            <div className="h-11 animate-pulse rounded-lg bg-slate-100" />
          </div>
        ) : snapshots.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 px-5 py-7 text-center">
            <p className="text-xs font-semibold text-slate-700">
              Nenhum snapshot armazenado no servidor ainda.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Clique em "Gerar Snapshot Agora" para criar a primeira cópia de redundância no servidor ou use "Baixar Backup JSON" para salvar diretamente neste computador.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 pr-4 font-semibold">Data e origem</th>
                  <th className="py-2.5 pr-4 font-semibold">Conteúdo</th>
                  <th className="py-2.5 pr-4 font-semibold">Integridade (SHA-256)</th>
                  <th className="py-2.5 pr-4 text-right font-semibold">Tamanho</th>
                  <th className="py-2.5 text-right font-semibold">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {snapshots.map((snap) => {
                  const isBusy = busySnapshotId === snap.id;
                  return (
                    <tr key={snap.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 pr-4 align-middle">
                        <p className="font-mono font-semibold tabular-nums text-slate-900">
                          {formatDateTime(snap.createdAt)}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {snap.trigger === 'scheduled' ? 'Automático' : 'Manual'}
                          {' · '}
                          {snap.includePhotos ? 'Com fotos' : 'Sem fotos'}
                        </p>
                      </td>
                      <td className="py-3 pr-4 align-middle font-mono text-[11px] tabular-nums text-slate-700">
                        {snap.counts.aprs} APRs · {snap.counts.devices} aparelhos · {snap.counts.logs} logs
                      </td>
                      <td className="py-3 pr-4 align-middle font-mono text-[11px] text-slate-500">
                        {snap.checksumSha256.slice(0, 14)}…
                      </td>
                      <td className="py-3 pr-4 text-right align-middle font-mono font-semibold tabular-nums text-slate-800">
                        {formatBytes(snap.sizeBytes)}
                      </td>
                      <td className="py-3 text-right align-middle">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDownloadSnapshot(snap.id, snap.fileName)}
                            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Baixar JSON</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDeleteSnapshot(snap.id)}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Excluir</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
