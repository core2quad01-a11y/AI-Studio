import {useCallback, useEffect, useState} from 'react';
import {ClipboardCheck, CloudOff, FileCheck2, History, PlusCircle, RefreshCw, ShieldCheck} from 'lucide-react';
import {AdminLicenseDashboard} from './components/AdminLicenseDashboard';
import {AprWizard} from './components/AprWizard';
import {DeviceActivationGate} from './components/DeviceActivationGate';
import {HistoryView} from './components/HistoryView';
import {PWAInstallButton} from './components/PWAInstallButton';
import {ReportView} from './components/ReportView';
import {SmtpDiagnosticIndicator} from './components/SmtpDiagnosticIndicator';
import {TemplateView} from './components/TemplateView';
import {useOnlineStatus} from './hooks/useOnlineStatus';
import type {AccessPublicStatus, AprPayload, AprRecord, AprTemplate, ServerHealth} from './types/apr';
import {
  listOfflineAprs,
  loadCachedTemplate,
  loadDeviceLicense,
  removeOfflineApr,
  saveCachedTemplate,
  saveOfflineApr,
} from './utils/offlineDb';
import {
  apiUrl,
  buildApiHeaders,
  isActivationBuildRequired,
  setRuntimeAdminToken,
  setRuntimeDeviceToken,
} from './utils/api';
import {downloadAprPdfCopy} from './utils/pdfDownload';

type ActiveView = 'wizard' | 'history' | 'template' | 'report' | 'master';

export default function App() {
  const isOnline = useOnlineStatus();
  const [view, setView] = useState<ActiveView>('wizard');
  const [wizardKey, setWizardKey] = useState(1);

  const [health, setHealth] = useState<ServerHealth>({
    status: 'ok',
    smtpConfigured: false,
    emailDestinatario: null,
    totalAprs: 0,
  });
  const [template, setTemplate] = useState<AprTemplate | null>(() => loadCachedTemplate());
  const [hasTemplateFile, setHasTemplateFile] = useState(false);

  const [serverAprs, setServerAprs] = useState<AprRecord[]>([]);
  const [offlineAprs, setOfflineAprs] = useState<AprRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [checkingSmtp, setCheckingSmtp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [activeReport, setActiveReport] = useState<AprRecord | null>(null);
  const [autoDownloadedId, setAutoDownloadedId] = useState<string | null>(null);
  const [toast, setToast] = useState<{type: 'success' | 'warning' | 'error'; text: string} | null>(null);

  // Master Admin Bearer session lives strictly in React memory (never localStorage/sessionStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [deviceFingerprint, setDeviceFingerprint] = useState<string>('');
  const [hasLocalDeviceToken, setHasLocalDeviceToken] = useState<boolean>(false);
  const [accessStatus, setAccessStatus] = useState<AccessPublicStatus | null>(null);

  const handleAdminTokenChange = useCallback((token: string | null) => {
    setRuntimeAdminToken(token);
    setAdminToken(token);
  }, []);

  const fetchAccessStatus = useCallback(async () => {
    const license = await loadDeviceLicense();
    setDeviceFingerprint(license.deviceFingerprint);
    setRuntimeDeviceToken(license.deviceToken || null);
    setHasLocalDeviceToken(Boolean(license.deviceToken));

    if (!navigator.onLine) return;
    try {
      const resp = await fetch(apiUrl('/api/access/status'), {
        headers: buildApiHeaders(),
        cache: 'no-store',
      });
      if (resp.ok) {
        const data = (await resp.json()) as AccessPublicStatus;
        setAccessStatus(data);
      }
    } catch {
      // Offline fallback
    }
  }, []);

  const loadOfflineQueue = useCallback(async () => {
    try {
      const items = await listOfflineAprs();
      setOfflineAprs(items);
      return items;
    } catch {
      return [];
    }
  }, []);

  const checkSmtpHealth = useCallback(async (force = false) => {
    if (!navigator.onLine) return;
    setCheckingSmtp(true);
    try {
      const resp = await fetch(apiUrl(force ? '/api/health?checkSmtp=true' : '/api/health'), {
        cache: 'no-store',
      });
      if (resp.ok) {
        const h = (await resp.json()) as ServerHealth;
        setHealth(h);
      }
    } catch {
      // Silencioso quando offline
    } finally {
      setCheckingSmtp(false);
    }
  }, []);

  const fetchServerData = useCallback(async () => {
    if (!navigator.onLine) return;
    setLoadingHistory(true);
    setCheckingSmtp(true);
    try {
      const [healthRes, listRes, tplRes] = await Promise.all([
        fetch(apiUrl('/api/health'), {cache: 'no-store'}),
        fetch(apiUrl('/api/aprs')),
        fetch(apiUrl('/api/template')),
      ]);
      if (healthRes.ok) {
        const h = (await healthRes.json()) as ServerHealth;
        setHealth(h);
      }
      if (listRes.ok) {
        const data = (await listRes.json()) as {items?: AprRecord[]};
        setServerAprs(data.items || []);
      }
      if (tplRes.ok) {
        const tplData = (await tplRes.json()) as {
          template?: AprTemplate | null;
          hasUploadedFile?: boolean;
        };
        const nextTpl = tplData.template || null;
        setTemplate(nextTpl);
        setHasTemplateFile(Boolean(tplData.hasUploadedFile));
        saveCachedTemplate(nextTpl);
      }
    } catch {
      // Silencioso quando offline
    } finally {
      setLoadingHistory(false);
      setCheckingSmtp(false);
    }
  }, []);

  const syncOfflineQueue = useCallback(async () => {
    if (!navigator.onLine) return;
    const pending = await listOfflineAprs();
    if (pending.length === 0) return;

    setSyncing(true);
    let syncedCount = 0;
    try {
      for (const item of pending) {
        try {
          const response = await fetch(apiUrl('/api/aprs'), {
            method: 'POST',
            headers: buildApiHeaders({'Content-Type': 'application/json'}, true),
            body: JSON.stringify({
              clientUuid: item.clientUuid,
              servico: item.servico,
              osContrato: item.osContrato,
              local: item.local,
              cidade: item.cidade,
              atividade: item.atividade,
              dataAbertura: item.dataAbertura,
              passo1OQueFazer: item.passo1OQueFazer,
              passo2ComoFazer: item.passo2ComoFazer,
              passo3OQueNecessito: item.passo3OQueNecessito,
              passo4ComoIncidente: item.passo4ComoIncidente,
              passo5OQueFareiEvitar: item.passo5OQueFareiEvitar,
              perguntasPrevias: item.perguntasPrevias,
              riscosMarcados: item.riscosMarcados,
              risco32Texto: item.risco32Texto,
              risco33Texto: item.risco33Texto,
              episMarcados: item.episMarcados,
              episOutros: item.episOutros,
              controlesMarcados: item.controlesMarcados,
              controleExtraTexto: item.controleExtraTexto,
              outrasMedidasControle: item.outrasMedidasControle,
              participantes: item.participantes,
              executorNome: item.executorNome,
              executorCPF: item.executorCPF,
              status: item.status,
              motivoParalisacao: item.motivoParalisacao,
              fotos: item.fotos,
              gps: item.gps,
            }),
          });
          if (response.ok) {
            const result = (await response.json()) as {record?: AprRecord};
            await removeOfflineApr(item.clientUuid);
            syncedCount++;
            if (result.record && activeReport?.clientUuid === item.clientUuid) {
              setActiveReport(result.record);
            }
          }
        } catch {
          // Mantém na fila
        }
      }

      await loadOfflineQueue();
      await fetchServerData();

      if (syncedCount > 0) {
        setToast({
          type: 'success',
          text: `${syncedCount} APR(s) da fila offline sincronizada(s) e processada(s) no servidor.`,
        });
      }
    } finally {
      setSyncing(false);
    }
  }, [activeReport?.clientUuid, fetchServerData, loadOfflineQueue]);

  useEffect(() => {
    void fetchAccessStatus().then(() => {
      void loadOfflineQueue();
      void fetchServerData();
    });
  }, [fetchAccessStatus, fetchServerData, loadOfflineQueue]);

  useEffect(() => {
    if (isOnline) {
      void syncOfflineQueue();
    }
  }, [isOnline, syncOfflineQueue]);

  const handleEmitApr = async (payload: AprPayload) => {
    setSubmitting(true);
    setToast(null);

    const buildOfflineRecord = (): AprRecord => ({
      ...payload,
      id: `OFFLINE-${payload.clientUuid.slice(0, 6).toUpperCase()}`,
      createdAt: new Date().toISOString(),
      integrityHash: 'Será gerado na sincronização com o servidor',
      emailStatus: 'pending_offline',
      offlinePending: true,
    });

    if (!navigator.onLine) {
      const offlineRecord = buildOfflineRecord();
      await saveOfflineApr(offlineRecord);
      await loadOfflineQueue();
      setActiveReport(offlineRecord);
      setView('report');
      setSubmitting(false);
      setToast({
        type: 'warning',
        text: 'Sem internet no momento: APR salva na fila offline e pronta para sincronizar quando reconectar.',
      });
      return;
    }

    try {
      const response = await fetch(apiUrl('/api/aprs'), {
        method: 'POST',
        headers: buildApiHeaders({'Content-Type': 'application/json'}, true),
        body: JSON.stringify(payload),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        erro?: string;
        record?: AprRecord;
      };
      if (!response.ok || !data.ok || !data.record) {
        if (response.status >= 400 && response.status < 500) {
          throw new Error(data.erro || 'Verifique os dados informados na APR.');
        }
        throw new Error('NETWORK_OR_SERVER_ERROR');
      }

      setActiveReport(data.record);
      setView('report');
      const downloaded = await downloadAprPdfCopy(data.record);
      setAutoDownloadedId(downloaded ? data.record.id : null);
      await fetchServerData();

      if (data.record.emailStatus === 'sent') {
        setToast({
          type: 'success',
          text: downloaded
            ? `APR ${data.record.id} emitida, cópia PDF baixada e enviada por e-mail para ${data.record.emailDestinatario}.`
            : `APR ${data.record.id} emitida e enviada por e-mail para ${data.record.emailDestinatario}.`,
        });
      } else {
        setToast({
          type: 'warning',
          text: downloaded
            ? `APR ${data.record.id} registrada e cópia PDF baixada! Verifique o diagnóstico SMTP para concluir o envio por e-mail.`
            : `APR ${data.record.id} registrada no histórico. Verifique o diagnóstico SMTP abaixo para o envio por e-mail.`,
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (message && message !== 'NETWORK_OR_SERVER_ERROR' && !message.includes('Failed to fetch')) {
        setToast({type: 'error', text: message});
      } else {
        const offlineRecord = buildOfflineRecord();
        await saveOfflineApr(offlineRecord);
        await loadOfflineQueue();
        setActiveReport(offlineRecord);
        setView('report');
        setToast({
          type: 'warning',
          text: 'Conexão instável: APR salva com segurança na fila offline para envio automático.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartNewApr = () => {
    setActiveReport(null);
    setWizardKey((k) => k + 1);
    setView('wizard');
    window.scrollTo({top: 0, behavior: 'smooth'});
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar Contract: 3 zones */}
      <header className="no-print sticky top-0 z-30 border-b border-slate-800 bg-slate-900 text-white">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
          <button
            type="button"
            onClick={handleStartNewApr}
            className="text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            APR Digital Pro
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setView('wizard')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'wizard'
                  ? 'border-b-2 border-amber-400 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Nova APR
            </button>
            <button
              type="button"
              onClick={() => {
                setView('history');
                void fetchServerData();
                void loadOfflineQueue();
              }}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'history' || view === 'report'
                  ? 'border-b-2 border-amber-400 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Histórico ({serverAprs.length + offlineAprs.length})
            </button>
            <button
              type="button"
              onClick={() => setView('template')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'template'
                  ? 'border-b-2 border-amber-400 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Modelo Oficial
            </button>
            <button
              type="button"
              onClick={() => setView('master')}
              className={`inline-flex items-center gap-1.5 py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'master'
                  ? 'border-b-2 border-amber-400 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
              <span>Painel Mestre</span>
            </button>
            {offlineAprs.length > 0 && (
              <button
                type="button"
                onClick={syncOfflineQueue}
                disabled={!isOnline || syncing}
                className="py-1 text-amber-300 transition-colors hover:text-amber-200 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {syncing ? 'Sincronizando...' : `Sincronizar (${offlineAprs.length})`}
              </button>
            )}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <PWAInstallButton />
            {view !== 'wizard' && (
              <button
                type="button"
                onClick={handleStartNewApr}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <PlusCircle className="h-4 w-4" />
                <span>Nova APR</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* SMTP Configuration Diagnostic Indicator */}
      <SmtpDiagnosticIndicator
        diagnostic={health.smtpDiagnostic}
        checking={checkingSmtp}
        isOnline={isOnline}
        onRecheck={() => void checkSmtpHealth(true)}
      />

      {/* Real Connectivity / Pending Queue Banner */}
      {(!isOnline || offlineAprs.length > 0) && (
        <div className="no-print border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-950">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-medium">
              <CloudOff className="h-4 w-4 text-amber-700 shrink-0" />
              <span>
                {!isOnline
                  ? `Modo offline ativo · As APRs serão gravadas localmente (${offlineAprs.length} na fila).`
                  : `${offlineAprs.length} APR(s) aguardando sincronização com o servidor e envio de e-mail.`}
              </span>
            </div>
            {isOnline && offlineAprs.length > 0 && (
              <button
                type="button"
                onClick={syncOfflineQueue}
                disabled={syncing}
                className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 px-2.5 py-1 text-xs font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? 'Sincronizando...' : 'Sincronizar agora'}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-24 sm:px-6 md:pb-10">
        {toast && (
          <div
            className={`no-print mb-5 flex items-center justify-between gap-4 rounded-xl border p-4 text-sm font-medium ${
              toast.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : toast.type === 'warning'
                  ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-rose-200 bg-rose-50 text-rose-900'
            }`}
          >
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-xs font-bold hover:underline cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}

        {(() => {
          const buildRequiresActivation = isActivationBuildRequired();
          const serverRequiresActivation = Boolean(accessStatus?.requireDeviceActivation);
          const isDeviceBlocked =
            view !== 'master' &&
            !adminToken &&
            ((serverRequiresActivation && accessStatus && !accessStatus.deviceAuthorized) ||
              (buildRequiresActivation && !hasLocalDeviceToken));

          if (isDeviceBlocked) {
            return (
              <DeviceActivationGate
                deviceFingerprint={deviceFingerprint}
                accessStatus={accessStatus}
                isOnline={isOnline}
                onActivated={() => {
                  void fetchAccessStatus();
                  void fetchServerData();
                  setToast({
                    type: 'success',
                    text: 'Aparelho ativado com sucesso! Acesso liberado para emissão de APRs.',
                  });
                }}
                onOpenMasterPanel={() => setView('master')}
              />
            );
          }

          return (
            <>
              {view === 'wizard' && (
                <AprWizard
                  key={wizardKey}
                  isOnline={isOnline}
                  emailDestinatario={health.emailDestinatario}
                  smtpConfigured={health.smtpConfigured}
                  submitting={submitting}
                  onSubmit={handleEmitApr}
                />
              )}

              {view === 'history' && (
                <HistoryView
                  serverAprs={serverAprs}
                  offlineAprs={offlineAprs}
                  loading={loadingHistory}
                  isOnline={isOnline}
                  syncing={syncing}
                  onSyncOffline={syncOfflineQueue}
                  onSelectApr={(record) => {
                    setActiveReport(record);
                    setView('report');
                    window.scrollTo({top: 0, behavior: 'smooth'});
                  }}
                  onRecordUpdated={(updated) => {
                    setServerAprs((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
                  }}
                  onCreateNew={handleStartNewApr}
                  onRefresh={fetchServerData}
                />
              )}

              {view === 'template' && (
                <TemplateView
                  template={template}
                  hasUploadedFile={hasTemplateFile}
                  isOnline={isOnline}
                  onTemplateSaved={(tpl, hasFile) => {
                    setTemplate(tpl);
                    setHasTemplateFile(hasFile);
                    saveCachedTemplate(tpl);
                    setWizardKey((k) => k + 1);
                  }}
                />
              )}

              {view === 'master' && (
                <AdminLicenseDashboard
                  isOnline={isOnline}
                  adminToken={adminToken}
                  onAdminTokenChange={handleAdminTokenChange}
                  onAccessPolicyChanged={() => void fetchAccessStatus()}
                />
              )}

              {view === 'report' && activeReport && (
                <ReportView
                  record={activeReport}
                  isOnline={isOnline}
                  autoDownloaded={autoDownloadedId === activeReport.id}
                  smtpDiagnostic={health.smtpDiagnostic}
                  onRecheckSmtp={() => void checkSmtpHealth(true)}
                  onBack={() => setView('history')}
                  onNewApr={handleStartNewApr}
                  onRecordUpdated={(updated) => {
                    setActiveReport(updated);
                    setServerAprs((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
                  }}
                />
              )}
            </>
          );
        })()}
      </main>

      {/* Mobile Bottom Navigation (<= 15% viewport cap) */}
      <nav className="no-print fixed right-0 bottom-0 left-0 z-30 grid h-16 grid-cols-4 border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden">
        <button
          type="button"
          onClick={() => setView('wizard')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer ${
            view === 'wizard' ? 'text-amber-600' : 'text-slate-600'
          }`}
        >
          <ClipboardCheck className="h-5 w-5" />
          <span>Nova APR</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setView('history');
            void fetchServerData();
            void loadOfflineQueue();
          }}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer ${
            view === 'history' || view === 'report' ? 'text-amber-600' : 'text-slate-600'
          }`}
        >
          <History className="h-5 w-5" />
          <span>Histórico</span>
        </button>

        <button
          type="button"
          onClick={() => setView('template')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer ${
            view === 'template' ? 'text-amber-600' : 'text-slate-600'
          }`}
        >
          <FileCheck2 className="h-5 w-5" />
          <span>Modelo</span>
        </button>

        <button
          type="button"
          onClick={() => setView('master')}
          className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer ${
            view === 'master' ? 'text-amber-600' : 'text-slate-600'
          }`}
        >
          <ShieldCheck className="h-5 w-5" />
          <span>Mestre</span>
        </button>
      </nav>
    </div>
  );
}
