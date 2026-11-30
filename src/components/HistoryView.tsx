import React, {useMemo, useState} from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  CloudOff,
  Download,
  Eye,
  Mail,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import type {AprRecord} from '../types/apr';
import {apiUrl, buildApiHeaders} from '../utils/api';
import {downloadAprPdfCopy} from '../utils/pdfDownload';

interface HistoryViewProps {
  serverAprs: AprRecord[];
  offlineAprs: AprRecord[];
  loading: boolean;
  isOnline: boolean;
  syncing: boolean;
  onSyncOffline: () => void;
  onSelectApr: (record: AprRecord) => void;
  onRecordUpdated: (record: AprRecord) => void;
  onCreateNew: () => void;
  onRefresh: () => void;
}

type FilterMode = 'all' | 'autorizada' | 'paralisacao' | 'offline';

export const HistoryView: React.FC<HistoryViewProps> = ({
  serverAprs,
  offlineAprs,
  loading,
  isOnline,
  syncing,
  onSyncOffline,
  onSelectApr,
  onRecordUpdated,
  onCreateNew,
  onRefresh,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [rowMessage, setRowMessage] = useState<{id: string; ok: boolean; text: string} | null>(null);

  const combined = useMemo(() => {
    const serverUuids = new Set(serverAprs.map((a) => a.clientUuid));
    const uniqueOffline = offlineAprs.filter((o) => !serverUuids.has(o.clientUuid));
    return [...uniqueOffline, ...serverAprs];
  }, [offlineAprs, serverAprs]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return combined.filter((item) => {
      if (filter === 'offline' && !item.offlinePending) return false;
      if (filter === 'autorizada' && (item.status !== 'autorizada' || item.offlinePending)) return false;
      if (filter === 'paralisacao' && item.status !== 'paralisacao') return false;
      if (!q) return true;
      const localText = (item.local || item.endereco || '').toLowerCase();
      const atividadeText = (item.atividade || item.descricao || '').toLowerCase();
      return (
        item.id.toLowerCase().includes(q) ||
        item.osContrato.toLowerCase().includes(q) ||
        item.executorNome.toLowerCase().includes(q) ||
        item.cidade.toLowerCase().includes(q) ||
        item.servico.toLowerCase().includes(q) ||
        localText.includes(q) ||
        atividadeText.includes(q)
      );
    });
  }, [combined, filter, query]);

  const handleOpenDetail = async (item: AprRecord) => {
    if (item.offlinePending) {
      onSelectApr(item);
      return;
    }
    setOpeningId(item.id);
    try {
      const resp = await fetch(apiUrl(`/api/aprs/${encodeURIComponent(item.id)}`));
      if (resp.ok) {
        const data = (await resp.json()) as {record?: AprRecord};
        if (data.record) {
          onSelectApr(data.record);
          return;
        }
      }
      onSelectApr(item);
    } catch {
      onSelectApr(item);
    } finally {
      setOpeningId(null);
    }
  };

  const handleResendEmail = async (item: AprRecord) => {
    setResendingId(item.id);
    setRowMessage(null);
    try {
      const resp = await fetch(apiUrl(`/api/aprs/${encodeURIComponent(item.id)}/reenviar`), {
        method: 'POST',
        headers: buildApiHeaders({}, true),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        record?: AprRecord;
        erro?: string;
      };
      if (data.record) {
        onRecordUpdated(data.record);
      }
      if (resp.ok && data.ok) {
        setRowMessage({
          id: item.id,
          ok: true,
          text: `APR ${item.id} enviada por e-mail com sucesso para ${data.record?.emailDestinatario || 'o destinatário'}.`,
        });
      } else {
        setRowMessage({
          id: item.id,
          ok: false,
          text: data.erro || 'Não foi possível enviar o e-mail desta APR.',
        });
      }
    } catch {
      setRowMessage({
        id: item.id,
        ok: false,
        text: 'Falha de rede ao tentar reenviar o e-mail.',
      });
    } finally {
      setResendingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Histórico & Auditoria de APRs</h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Consulte APRs emitidas, baixe PDFs oficiais ou sincronize registros pendentes de campo.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {offlineAprs.length > 0 && (
            <button
              type="button"
              onClick={onSyncOffline}
              disabled={!isOnline || syncing}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
              <span>{syncing ? 'Sincronizando...' : `Sincronizar Fila (${offlineAprs.length})`}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={!isOnline || loading}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por O.S., técnico, cidade ou ID..."
            className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-4 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1">
          {(
            [
              {id: 'all', label: 'Todas'},
              {id: 'autorizada', label: 'Autorizadas'},
              {id: 'paralisacao', label: 'Paralisações'},
              {id: 'offline', label: `Pendentes (${offlineAprs.length})`},
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`min-h-[36px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {rowMessage && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-semibold ${
            rowMessage.ok
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          <span>{rowMessage.text}</span>
          <button
            type="button"
            onClick={() => setRowMessage(null)}
            className="text-[11px] font-bold underline cursor-pointer"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Content */}
      {loading && combined.length === 0 ? (
        <div className="space-y-3">
          {[1, 2, 3].map((row) => (
            <div key={row} className="h-20 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
          <p className="text-base font-semibold text-slate-900">Nenhuma APR encontrada</p>
          <p className="mt-1 text-sm text-slate-500">
            {combined.length === 0
              ? 'Emita a primeira Análise Preliminar de Risco para iniciar o histórico de campo.'
              : 'Ajuste os filtros ou o termo de busca para localizar o registro.'}
          </p>
          <button
            type="button"
            onClick={onCreateNew}
            className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Nova APR Telecom</span>
          </button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="divide-y divide-slate-200">
            {filtered.map((item) => {
              const isStopped = item.status === 'paralisacao';
              const isPending = Boolean(item.offlinePending);
              return (
                <div
                  key={item.clientUuid || item.id}
                  className="flex flex-col justify-between gap-4 p-4 transition-colors hover:bg-slate-50 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                      <span className="font-mono tabular-nums font-bold text-slate-900">{item.id}</span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          isPending
                            ? 'text-amber-700'
                            : isStopped
                              ? 'text-rose-700'
                              : 'text-emerald-700'
                        }`}
                      >
                        {isPending ? (
                          <CloudOff className="h-3.5 w-3.5" />
                        ) : isStopped ? (
                          <AlertOctagon className="h-3.5 w-3.5" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {isPending
                            ? 'Pendente Offline'
                            : isStopped
                              ? 'Paralisação'
                              : 'Autorizada'}
                        </span>
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        ·
                      </span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {item.dataAbertura || item.aberturaEm || ''}
                      </span>
                      {!isPending && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="inline-flex items-center gap-1 text-slate-600">
                            <Mail className="h-3 w-3" />
                            <span>
                              {item.emailStatus === 'sent'
                                ? 'E-mail enviado'
                                : item.emailStatus === 'smtp_not_configured'
                                  ? 'SMTP pendente'
                                  : 'Falha no e-mail'}
                            </span>
                          </span>
                        </>
                      )}
                    </div>

                    <p className="truncate text-sm font-semibold text-slate-900">
                      {item.atividade || item.servico} — {item.osContrato}
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      {item.executorNome} · {item.cidade} · {item.local || item.endereco || ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {!isPending && item.emailStatus !== 'sent' && (
                      <button
                        type="button"
                        onClick={() => void handleResendEmail(item)}
                        disabled={!isOnline || resendingId === item.id}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        <Mail className={`h-3.5 w-3.5 ${resendingId === item.id ? 'animate-pulse' : ''}`} />
                        <span>{resendingId === item.id ? 'Enviando...' : 'Reenviar E-mail'}</span>
                      </button>
                    )}
                    {!isPending && (
                      <button
                        type="button"
                        onClick={() => void downloadAprPdfCopy(item)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Baixar PDF</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleOpenDetail(item)}
                      disabled={openingId === item.id}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap cursor-pointer"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>{openingId === item.id ? 'Abrindo...' : 'Visualizar'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
