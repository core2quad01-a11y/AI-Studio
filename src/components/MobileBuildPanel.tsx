import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Package,
  Play,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import type {
  AdminMobileBuildStatus,
  GithubBuildDiagnosticReport,
  MobileBuildPlatform,
} from '../types/apr';
import {
  apiUrl,
  buildApiHeaders,
  isAiStudioPrivatePreviewUrl,
  setRuntimeAdminToken,
} from '../utils/api';

interface MobileBuildPanelProps {
  adminToken: string;
  defaultServerUrl: string;
  defaultOrgName: string;
  refreshNonce?: number;
  onAuthExpired?: () => void;
  externalDiagnosticReport?: GithubBuildDiagnosticReport | null;
  externalRunningDiagnostic?: boolean;
  externalDiagnosticError?: string | null;
  onRunExternalDiagnostic?: () => Promise<void> | void;
}

interface TriggerDiagnostic {
  outcome: 'success' | 'warning' | 'error';
  routeCalled: string;
  targetType: 'github_workflow' | 'local_build_kit' | 'validation' | 'status_check';
  httpStatus: number | null;
  timestamp: string;
  title: string;
  detail: string;
  missingVars?: string[];
}

const PLATFORM_OPTIONS: Array<{id: MobileBuildPlatform; label: string}> = [
  {id: 'android', label: 'Android (.apk)'},
  {id: 'ios', label: 'iOS (Xcode)'},
  {id: 'both', label: 'Android + iOS'},
];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function formatDateTime(iso: string): string {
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

function formatRunState(status: string, conclusion: string | null): {label: string; toneClass: string} {
  if (status === 'completed') {
    if (conclusion === 'success') return {label: 'Concluído', toneClass: 'text-emerald-700'};
    if (conclusion === 'cancelled') return {label: 'Cancelado', toneClass: 'text-slate-600'};
    return {label: 'Falhou', toneClass: 'text-rose-700'};
  }
  if (status === 'in_progress') return {label: 'Compilando', toneClass: 'text-amber-700'};
  return {label: 'Na fila', toneClass: 'text-slate-600'};
}

function formatTokenTypeLabel(tokenType: GithubBuildDiagnosticReport['tokenType']): string {
  switch (tokenType) {
    case 'classic':
      return 'Classic PAT (ghp_)';
    case 'fine-grained':
      return 'Fine-grained PAT (github_pat_)';
    case 'oauth':
      return 'OAuth Token';
    case 'missing':
      return 'Ausente';
    default:
      return 'Formato desconhecido';
  }
}

export const MobileBuildPanel: React.FC<MobileBuildPanelProps> = ({
  adminToken,
  defaultServerUrl,
  defaultOrgName,
  refreshNonce = 0,
  onAuthExpired,
  externalDiagnosticReport,
  externalRunningDiagnostic,
  externalDiagnosticError,
  onRunExternalDiagnostic,
}) => {
  const [status, setStatus] = useState<AdminMobileBuildStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{type: 'success' | 'error'; text: string} | null>(null);
  const [triggerDiagnostic, setTriggerDiagnostic] = useState<TriggerDiagnostic | null>(null);

  const [platform, setPlatform] = useState<MobileBuildPlatform>('android');
  const [serverUrl, setServerUrl] = useState(defaultServerUrl);
  const [appName, setAppName] = useState('APR Digital Pro');
  const [appId, setAppId] = useState('br.com.infolic.aprdigital');
  const [gitRef, setGitRef] = useState('main');
  const [requireActivation, setRequireActivation] = useState(
    () => !isAiStudioPrivatePreviewUrl(defaultServerUrl),
  );

  const [dispatching, setDispatching] = useState(false);
  const [syncingRepo, setSyncingRepo] = useState(false);
  const [downloadingKit, setDownloadingKit] = useState(false);
  const [busyArtifactId, setBusyArtifactId] = useState<number | null>(null);
  const [copiedPwaLink, setCopiedPwaLink] = useState(false);

  const [localDiagnosticReport, setLocalDiagnosticReport] = useState<GithubBuildDiagnosticReport | null>(null);
  const [localRunningDiagnostic, setLocalRunningDiagnostic] = useState(false);
  const [localDiagnosticError, setLocalDiagnosticError] = useState<string | null>(null);
  const [diagnosticDismissed, setDiagnosticDismissed] = useState(false);
  const hasAutoDiagnosedRef = useRef(false);

  const usesExternalDiagnostic = Boolean(onRunExternalDiagnostic);
  const diagnosticReport = diagnosticDismissed
    ? null
    : usesExternalDiagnostic
      ? (externalDiagnosticReport ?? null)
      : localDiagnosticReport;
  const runningDiagnostic = usesExternalDiagnostic
    ? Boolean(externalRunningDiagnostic)
    : localRunningDiagnostic;
  const diagnosticError = usesExternalDiagnostic
    ? (externalDiagnosticError ?? null)
    : localDiagnosticError;

  // Sync admin token immediately so child requests never race parent effects
  useEffect(() => {
    if (adminToken) {
      setRuntimeAdminToken(adminToken);
    }
  }, [adminToken]);

  useEffect(() => {
    if (defaultServerUrl && !serverUrl) {
      setServerUrl(defaultServerUrl);
    }
  }, [defaultServerUrl, serverUrl]);

  const buildAuthedHeaders = useCallback(
    (extra?: Record<string, string>) => {
      if (adminToken) {
        setRuntimeAdminToken(adminToken);
      }
      const headers = buildApiHeaders(extra, true);
      if (adminToken && !headers.Authorization) {
        headers.Authorization = `Bearer ${adminToken}`;
      }
      return headers;
    },
    [adminToken],
  );

  const fetchStatus = useCallback(async () => {
    if (!adminToken) return;
    setLoading(true);
    setError(null);
    const endpoint = apiUrl('/api/admin/mobile-build/status');
    console.info('[MobileBuild] Consultando status da automação mobile:', {
      endpoint,
      hasAdminToken: Boolean(adminToken),
    });
    try {
      const resp = await fetch(endpoint, {
        headers: buildAuthedHeaders(),
        cache: 'no-store',
      });
      if (resp.status === 401) {
        console.warn('[MobileBuild] Sessão administrativa expirada (HTTP 401) ao consultar status.');
        onAuthExpired?.();
        return;
      }
      if (!resp.ok) {
        const body = (await resp.json().catch(() => ({}))) as {erro?: string};
        const message = body.erro || `HTTP ${resp.status} ao consultar status de build mobile.`;
        console.error('[MobileBuild] Erro ao consultar status:', {status: resp.status, message});
        throw new Error(message);
      }
      const data = (await resp.json()) as AdminMobileBuildStatus;
      console.info('[MobileBuild] Status recebido:', {
        configured: data.configured,
        owner: data.owner || '(não configurado)',
        repo: data.repo || '(não configurado)',
        workflowId: data.workflowId,
        missingVars: data.missingVars,
        runsCount: data.runs?.length ?? 0,
        apiError: data.apiError || null,
      });
      setStatus(data);
      if (data.defaultRef) {
        setGitRef((prev) => (prev ? prev : data.defaultRef));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao consultar serviço de build mobile.';
      console.error('[MobileBuild] Exceção ao consultar status:', err);
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [adminToken, buildAuthedHeaders, onAuthExpired]);

  const handleRunGithubDiagnostic = useCallback(async () => {
    setDiagnosticDismissed(false);
    if (onRunExternalDiagnostic) {
      await onRunExternalDiagnostic();
      return;
    }
    if (!adminToken) return;
    const endpoint = apiUrl('/api/admin/mobile-build/diagnostics');
    setLocalRunningDiagnostic(true);
    setLocalDiagnosticError(null);

    console.groupCollapsed('[GitHub Diagnostic] Executando verificação de conectividade, token e escopos');
    console.info('[GitHub Diagnostic] Chamando endpoint administrativo:', {method: 'GET', endpoint});

    try {
      const resp = await fetch(endpoint, {
        headers: buildAuthedHeaders(),
        cache: 'no-store',
      });

      if (resp.status === 401) {
        console.warn('[GitHub Diagnostic] Sessão administrativa expirada (HTTP 401).');
        console.groupEnd();
        onAuthExpired?.();
        return;
      }

      const data = (await resp.json().catch(() => ({}))) as Partial<GithubBuildDiagnosticReport> & {
        erro?: string;
      };

      if (!resp.ok || !data.checks) {
        const msg = data.erro || `Falha ao executar diagnóstico do GitHub (HTTP ${resp.status}).`;
        console.error('[GitHub Diagnostic] Erro retornado pela API:', {httpStatus: resp.status, msg});
        console.groupEnd();
        setLocalDiagnosticError(msg);
        return;
      }

      const report = data as GithubBuildDiagnosticReport;
      console.info('[GitHub Diagnostic] Resultado consolidado:', {
        overallStatus: report.overallStatus,
        summary: report.summary,
        latencyMs: report.latencyMs,
        authenticatedUser: report.authenticatedUser,
        tokenType: report.tokenType,
        tokenExpiration: report.tokenExpiration,
        detectedScopes: report.detectedScopes,
        missingScopes: report.missingScopes,
        repoPushAllowed: report.repoPushAllowed,
        actionsEnabled: report.actionsEnabled,
        workflowFound: report.workflowFound,
        canSyncRepo: report.canSyncRepo,
        canDispatchWorkflow: report.canDispatchWorkflow,
      });
      console.table(
        report.checks.map((c) => ({
          Etapa: c.label,
          Status: c.status.toUpperCase(),
          HTTP: c.httpStatus ?? '—',
          Resumo: c.summary,
        })),
      );
      console.groupEnd();
      setLocalDiagnosticReport(report);
    } catch (err) {
      const msg =
        err instanceof Error
          ? `Falha de rede ao executar diagnóstico do GitHub: ${err.message}`
          : 'Erro inesperado ao consultar diagnóstico do GitHub.';
      console.error('[GitHub Diagnostic] Exceção de rede:', err);
      console.groupEnd();
      setLocalDiagnosticError(msg);
    } finally {
      setLocalRunningDiagnostic(false);
    }
  }, [adminToken, buildAuthedHeaders, onAuthExpired, onRunExternalDiagnostic]);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus, refreshNonce]);

  // Auto-run GitHub diagnostic once only when rendered standalone (parent runs it automatically)
  useEffect(() => {
    if (usesExternalDiagnostic) return;
    if (hasAutoDiagnosedRef.current) return;
    if (!status || loading) return;
    if (status.apiError || status.configured) {
      hasAutoDiagnosedRef.current = true;
      void handleRunGithubDiagnostic();
    }
  }, [usesExternalDiagnostic, status, loading, handleRunGithubDiagnostic]);

  // Poll automatically while a GitHub Actions build is queued or running
  useEffect(() => {
    const hasActiveRun = (status?.runs || []).some(
      (r) => r.status === 'queued' || r.status === 'in_progress' || r.status === 'requested',
    );
    if (!hasActiveRun) return;
    const timer = window.setInterval(() => {
      void fetchStatus();
    }, 10000);
    return () => window.clearInterval(timer);
  }, [status?.runs, fetchStatus]);

  const executeDownloadBuildKit = useCallback(
    async (
      silentFeedback = false,
    ): Promise<{ok: boolean; httpStatus: number | null; endpoint: string; error?: string; sizeBytes?: number}> => {
      setDownloadingKit(true);
      if (!silentFeedback) {
        setFeedback(null);
      }
      const effectiveUrl = serverUrl.trim() || defaultServerUrl || window.location.origin;
      const qs = new URLSearchParams({
        serverUrl: effectiveUrl,
        requireActivation: requireActivation ? 'true' : 'false',
        appName: appName.trim() || 'APR Digital Pro',
        appId: appId.trim() || 'br.com.infolic.aprdigital',
      });
      const endpoint = apiUrl(`/api/admin/mobile-build/kit?${qs.toString()}`);
      console.info('[MobileBuild] Disparando chamada para API de Kit de Build:', {
        method: 'GET',
        endpoint,
        platform,
        serverUrl: effectiveUrl,
        appId: appId.trim() || 'br.com.infolic.aprdigital',
        requireActivation,
      });
      try {
        const resp = await fetch(endpoint, {
          headers: buildAuthedHeaders(),
          cache: 'no-store',
        });
        console.info('[MobileBuild] Resposta da API de Kit de Build:', {
          httpStatus: resp.status,
          ok: resp.ok,
          contentType: resp.headers.get('content-type'),
        });
        if (resp.status === 401) {
          onAuthExpired?.();
          return {ok: false, httpStatus: 401, endpoint, error: 'Sessão de administrador expirada (HTTP 401).'};
        }
        if (!resp.ok) {
          const body = (await resp.json().catch(() => ({}))) as {erro?: string};
          const errMsg = body.erro || `Falha ao exportar kit de build (HTTP ${resp.status}).`;
          console.error('[MobileBuild] Falha na API de Kit de Build:', {httpStatus: resp.status, errMsg});
          if (!silentFeedback) {
            setFeedback({type: 'error', text: errMsg});
          }
          return {ok: false, httpStatus: resp.status, endpoint, error: errMsg};
        }
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'apr-mobile-build-kit.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
        console.info('[MobileBuild] Download do Kit de Build concluído:', {
          fileName: 'apr-mobile-build-kit.json',
          sizeBytes: blob.size,
        });
        if (!silentFeedback) {
          setFeedback({
            type: 'success',
            text: 'Kit de Build Mobile baixado com capacitor.config.ts, workflow GitHub Actions e comandos Android/iOS.',
          });
        }
        return {ok: true, httpStatus: resp.status, endpoint, sizeBytes: blob.size};
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Erro de rede ao gerar kit de build.';
        console.error('[MobileBuild] Exceção ao chamar API de Kit de Build:', err);
        if (!silentFeedback) {
          setFeedback({type: 'error', text: errMsg});
        }
        return {ok: false, httpStatus: null, endpoint, error: errMsg};
      } finally {
        setDownloadingKit(false);
      }
    },
    [appId, appName, buildAuthedHeaders, defaultServerUrl, onAuthExpired, platform, requireActivation, serverUrl],
  );

  const handleDispatchBuild = async (e: React.FormEvent) => {
    e.preventDefault();
    const clickedAt = new Date().toISOString();
    const effectiveUrl = (serverUrl.trim() || defaultServerUrl || window.location.origin).replace(/\/+$/, '');
    const effectiveAppName = appName.trim() || 'APR Digital Pro';
    const effectiveAppId = appId.trim() || 'br.com.infolic.aprdigital';
    const effectiveRef = gitRef.trim() || status?.defaultRef || 'main';

    console.groupCollapsed(`[MobileBuild] Clique em "Gerar APK/iOS" (${platform.toUpperCase()})`);
    console.info('[MobileBuild] Evento de clique recebido com sucesso no formulário.', {
      clickedAt,
      platform,
      serverUrl: effectiveUrl,
      appName: effectiveAppName,
      appId: effectiveAppId,
      ref: effectiveRef,
      requireActivation,
      cachedCloudReady: Boolean(status?.configured),
      hasAdminToken: Boolean(adminToken),
    });

    setFeedback(null);
    setTriggerDiagnostic(null);

    // Explicit client-side validation (form uses noValidate so clicks are never silently swallowed)
    try {
      const parsed = new URL(effectiveUrl);
      const validProtocol =
        parsed.protocol === 'https:' ||
        (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'));
      if (!validProtocol) {
        const msg = 'URL do servidor inválida: utilize https:// (ou http://localhost para teste local).';
        console.warn('[MobileBuild] Validação local bloqueou disparo:', {effectiveUrl, msg});
        console.groupEnd();
        setFeedback({type: 'error', text: msg});
        setTriggerDiagnostic({
          outcome: 'error',
          routeCalled: 'Validação local (antes da API)',
          targetType: 'validation',
          httpStatus: null,
          timestamp: clickedAt,
          title: 'URL do servidor em formato inválido',
          detail: `${msg} Valor informado: "${effectiveUrl}".`,
        });
        return;
      }
    } catch {
      const msg = `URL do servidor inválida ("${effectiveUrl}"). Informe uma URL completa começando com https://`;
      console.warn('[MobileBuild] Falha ao interpretar URL:', {effectiveUrl});
      console.groupEnd();
      setFeedback({type: 'error', text: msg});
      setTriggerDiagnostic({
        outcome: 'error',
        routeCalled: 'Validação local (antes da API)',
        targetType: 'validation',
        httpStatus: null,
        timestamp: clickedAt,
        title: 'URL do servidor em formato inválido',
        detail: msg,
      });
      return;
    }

    if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/i.test(effectiveAppId)) {
      const msg = `App ID inválido ("${effectiveAppId}"). Use formato reverso, por exemplo: br.com.infolic.aprdigital.`;
      console.warn('[MobileBuild] App ID inválido:', {effectiveAppId});
      console.groupEnd();
      setFeedback({type: 'error', text: msg});
      setTriggerDiagnostic({
        outcome: 'error',
        routeCalled: 'Validação local (antes da API)',
        targetType: 'validation',
        httpStatus: null,
        timestamp: clickedAt,
        title: 'Identificador de pacote (App ID) inválido',
        detail: msg,
      });
      return;
    }

    setDispatching(true);
    try {
      // Step 1: Always verify live server configuration before deciding between GitHub Workflow vs Local Kit
      const statusEndpoint = apiUrl('/api/admin/mobile-build/status');
      console.info('[MobileBuild] Etapa 1/2: Verificando configuração em tempo real:', {
        method: 'GET',
        endpoint: statusEndpoint,
      });
      const checkResp = await fetch(statusEndpoint, {
        headers: buildAuthedHeaders(),
        cache: 'no-store',
      });
      console.info('[MobileBuild] Resposta da etapa 1 (status):', {httpStatus: checkResp.status, ok: checkResp.ok});

      if (checkResp.status === 401) {
        console.warn('[MobileBuild] HTTP 401 — Sessão expirada.');
        console.groupEnd();
        onAuthExpired?.();
        return;
      }

      if (!checkResp.ok) {
        const errBody = (await checkResp.json().catch(() => ({}))) as {erro?: string};
        const errMsg = errBody.erro || `Servidor retornou HTTP ${checkResp.status} ao verificar /api/admin/mobile-build/status.`;
        console.error('[MobileBuild] Falha na verificação de status:', {httpStatus: checkResp.status, errMsg});
        console.groupEnd();
        setFeedback({type: 'error', text: errMsg});
        setTriggerDiagnostic({
          outcome: 'error',
          routeCalled: `GET ${statusEndpoint}`,
          targetType: 'status_check',
          httpStatus: checkResp.status,
          timestamp: new Date().toISOString(),
          title: 'Falha ao consultar API de automação mobile',
          detail: errMsg,
        });
        return;
      }

      const fresh = (await checkResp.json()) as AdminMobileBuildStatus;
      setStatus(fresh);

      if (!fresh.configured) {
        const missingList = fresh.missingVars.length
          ? fresh.missingVars
          : ['GITHUB_TOKEN', 'GITHUB_REPO_OWNER', 'GITHUB_REPO_NAME'];
        console.warn(
          '[MobileBuild] GitHub Actions NÃO está configurado no servidor — redirecionando para geração do Kit de Build local:',
          {missingVars: missingList, workflowFileExists: fresh.workflowFileExists},
        );
        const kitResult = await executeDownloadBuildKit(true);
        if (!kitResult.ok) {
          console.error('[MobileBuild] Falha também ao gerar o Kit de Build:', kitResult);
          console.groupEnd();
          setFeedback({type: 'error', text: kitResult.error || 'Erro ao baixar kit de build.'});
          setTriggerDiagnostic({
            outcome: 'error',
            routeCalled: `GET ${kitResult.endpoint}`,
            targetType: 'local_build_kit',
            httpStatus: kitResult.httpStatus,
            timestamp: new Date().toISOString(),
            title: 'Erro ao gerar pacote de build',
            detail: kitResult.error || 'Falha desconhecida ao chamar a API de kit de build.',
            missingVars: missingList,
          });
          return;
        }

        const missingText = missingList.join(', ');
        console.info('[MobileBuild] Kit de Build gerado com sucesso (modo local). Workflow GitHub não foi disparado porque faltam Secrets:', {
          missingVars: missingList,
          sizeBytes: kitResult.sizeBytes,
        });
        console.groupEnd();
        setFeedback({
          type: 'success',
          text: `Pacote de build (${platform.toUpperCase()}) gerado e baixado! Para disparar o workflow do GitHub automaticamente, configure ${missingText} em Settings → Secrets.`,
        });
        setTriggerDiagnostic({
          outcome: 'warning',
          routeCalled: `GET /api/admin/mobile-build/kit (HTTP ${kitResult.httpStatus ?? 200})`,
          targetType: 'local_build_kit',
          httpStatus: kitResult.httpStatus,
          timestamp: new Date().toISOString(),
          title: 'Clique processado via API de Kit Local — Workflow do GitHub ainda não conectado',
          detail: `O clique disparou corretamente a API do servidor e baixou apr-mobile-build-kit.json (${formatBytes(
            kitResult.sizeBytes || 0,
          )}). O workflow do GitHub Actions não foi chamado porque faltam as variáveis: ${missingText}.`,
          missingVars: missingList,
        });
        return;
      }

      // Step 2: Dispatch real GitHub Actions workflow via server API
      const dispatchEndpoint = apiUrl('/api/admin/mobile-build/dispatch');
      const payload = {
        platform,
        serverUrl: effectiveUrl,
        requireActivation,
        appName: effectiveAppName,
        appId: effectiveAppId,
        ref: effectiveRef,
      };
      console.info('[MobileBuild] Etapa 2/2: Disparando workflow do GitHub Actions via API:', {
        method: 'POST',
        endpoint: dispatchEndpoint,
        targetRepo: `${fresh.owner}/${fresh.repo}`,
        workflowId: fresh.workflowId,
        payload,
      });

      const resp = await fetch(dispatchEndpoint, {
        method: 'POST',
        headers: buildAuthedHeaders({'Content-Type': 'application/json'}),
        body: JSON.stringify(payload),
      });

      if (resp.status === 401) {
        console.warn('[MobileBuild] HTTP 401 ao disparar workflow — sessão expirada.');
        console.groupEnd();
        onAuthExpired?.();
        return;
      }

      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        erro?: string;
        message?: string;
        workflowId?: string;
        repo?: string;
      };
      console.info('[MobileBuild] Resposta da API de disparo do GitHub Actions:', {
        httpStatus: resp.status,
        ok: resp.ok,
        body: data,
      });

      if (!resp.ok || !data.ok) {
        const errMsg = data.erro || `Falha ao disparar workflow no GitHub Actions (HTTP ${resp.status}).`;
        console.error('[MobileBuild] Erro no disparo do workflow do GitHub:', {
          httpStatus: resp.status,
          errMsg,
          repo: `${fresh.owner}/${fresh.repo}`,
          workflowId: fresh.workflowId,
        });
        console.groupEnd();
        setFeedback({type: 'error', text: errMsg});
        setTriggerDiagnostic({
          outcome: 'error',
          routeCalled: `POST /api/admin/mobile-build/dispatch → ${fresh.owner}/${fresh.repo} (${fresh.workflowId})`,
          targetType: 'github_workflow',
          httpStatus: resp.status,
          timestamp: new Date().toISOString(),
          title: 'Erro retornado ao acionar o workflow do GitHub Actions',
          detail: errMsg,
        });
        return;
      }

      const okMsg =
        data.message ||
        `Compilação (${platform.toUpperCase()}) disparada no GitHub Actions (${fresh.owner}/${fresh.repo}).`;
      console.info('[MobileBuild] Workflow do GitHub Actions disparado com sucesso!', {
        httpStatus: resp.status,
        repo: `${fresh.owner}/${fresh.repo}`,
        workflowId: fresh.workflowId,
      });
      console.groupEnd();
      setFeedback({type: 'success', text: okMsg});
      setTriggerDiagnostic({
        outcome: 'success',
        routeCalled: `POST /api/admin/mobile-build/dispatch → ${fresh.owner}/${fresh.repo} (${fresh.workflowId})`,
        targetType: 'github_workflow',
        httpStatus: resp.status,
        timestamp: new Date().toISOString(),
        title: 'Workflow do GitHub Actions disparado com sucesso',
        detail: `${okMsg} A lista de execuções abaixo será atualizada automaticamente.`,
      });
      window.setTimeout(() => void fetchStatus(), 2500);
    } catch (err) {
      const errMsg =
        err instanceof Error
          ? `Erro de rede/execução ao disparar build: ${err.message}`
          : 'Sem conexão com o servidor para disparar o build.';
      console.error('[MobileBuild] Exceção não tratada no fluxo de gatilho:', err);
      console.groupEnd();
      setFeedback({type: 'error', text: errMsg});
      setTriggerDiagnostic({
        outcome: 'error',
        routeCalled: 'POST /api/admin/mobile-build/dispatch',
        targetType: 'github_workflow',
        httpStatus: null,
        timestamp: new Date().toISOString(),
        title: 'Falha de comunicação com o servidor',
        detail: errMsg,
      });
    } finally {
      setDispatching(false);
    }
  };

  const handleDownloadArtifact = async (artifactId: number, artifactName: string) => {
    setBusyArtifactId(artifactId);
    setFeedback(null);
    const endpoint = apiUrl(
      `/api/admin/mobile-build/artifacts/${encodeURIComponent(String(artifactId))}/download`,
    );
    console.info('[MobileBuild] Baixando artefato compilado via proxy:', {artifactId, artifactName, endpoint});
    try {
      const resp = await fetch(endpoint, {
        headers: buildAuthedHeaders(),
        cache: 'no-store',
      });
      if (resp.status === 401) {
        onAuthExpired?.();
        return;
      }
      if (!resp.ok) {
        const body = (await resp.json().catch(() => ({}))) as {erro?: string};
        throw new Error(body.erro || `Falha ao baixar o artefato compilado (HTTP ${resp.status}).`);
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${artifactName}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err) {
      console.error('[MobileBuild] Erro ao baixar artefato:', err);
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao baixar artefato do build.',
      });
    } finally {
      setBusyArtifactId(null);
    }
  };

  const handleSyncProjectToGithub = async () => {
    const clickedAt = new Date().toISOString();
    const targetRef = gitRef.trim() || status?.defaultRef || 'main';
    const endpoint = apiUrl('/api/admin/mobile-build/sync-repo');

    console.groupCollapsed('[MobileBuild] Clique em "Enviar Projeto para o GitHub"');
    console.info('[MobileBuild] Disparando sincronização de arquivos para o GitHub:', {
      method: 'POST',
      endpoint,
      ref: targetRef,
      repo: status?.owner && status?.repo ? `${status.owner}/${status.repo}` : '(verificar no servidor)',
    });

    setSyncingRepo(true);
    setFeedback(null);
    setTriggerDiagnostic(null);

    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: buildAuthedHeaders({'Content-Type': 'application/json'}),
        body: JSON.stringify({ref: targetRef}),
      });

      if (resp.status === 401) {
        console.warn('[MobileBuild] HTTP 401 ao enviar projeto — sessão expirada.');
        console.groupEnd();
        onAuthExpired?.();
        return;
      }

      const rawText = await resp.text().catch(() => '');
      const contentType = resp.headers.get('content-type') || 'desconhecido';
      let data: {
        ok?: boolean;
        erro?: string;
        message?: string;
        branch?: string;
        filesCount?: number;
        commitSha?: string;
        upstreamStatus?: number;
      } = {};
      if (rawText) {
        try {
          data = JSON.parse(rawText) as typeof data;
        } catch {
          data = {};
        }
      }
      console.info('[MobileBuild] Resposta de /sync-repo:', {
        httpStatus: resp.status,
        ok: resp.ok,
        contentType,
        body: Object.keys(data).length > 0 ? data : rawText.slice(0, 300),
      });

      if (!resp.ok || !data.ok) {
        const nonJsonHint =
          Object.keys(data).length === 0 && rawText
            ? ` Resposta não-JSON (${contentType}): ${rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140)}`
            : '';
        const errMsg =
          data.erro ||
          `Não foi possível enviar os arquivos para o GitHub (HTTP ${resp.status}).${nonJsonHint}`;
        console.error('[MobileBuild] Erro ao enviar projeto para o GitHub:', {
          httpStatus: resp.status,
          upstreamStatus: data.upstreamStatus,
          errMsg,
        });
        console.groupEnd();
        setFeedback({type: 'error', text: errMsg});
        setTriggerDiagnostic({
          outcome: 'error',
          routeCalled: `POST /api/admin/mobile-build/sync-repo`,
          targetType: 'github_workflow',
          httpStatus: data.upstreamStatus ?? resp.status,
          timestamp: clickedAt,
          title: 'Erro ao enviar arquivos para o GitHub',
          detail: errMsg,
        });
        return;
      }

      if (data.branch) {
        setGitRef(data.branch);
      }
      const okMsg =
        data.message ||
        `${data.filesCount ?? 0} arquivos enviados para o GitHub com sucesso. Agora clique em "Gerar APK na Nuvem".`;
      console.info('[MobileBuild] Projeto enviado ao GitHub com sucesso:', {
        branch: data.branch,
        filesCount: data.filesCount,
        commitSha: data.commitSha,
      });
      console.groupEnd();
      setFeedback({type: 'success', text: okMsg});
      setTriggerDiagnostic({
        outcome: 'success',
        routeCalled: `POST /api/admin/mobile-build/sync-repo (${data.filesCount ?? 0} arquivos · commit ${
          data.commitSha ? data.commitSha.slice(0, 7) : 'ok'
        })`,
        targetType: 'github_workflow',
        httpStatus: resp.status,
        timestamp: new Date().toISOString(),
        title: 'Projeto e workflow enviados para o GitHub com sucesso!',
        detail: okMsg,
      });
      window.setTimeout(() => {
        void fetchStatus();
        void handleRunGithubDiagnostic();
      }, 1500);
    } catch (err) {
      const errMsg =
        err instanceof Error
          ? `Erro de rede ao enviar projeto: ${err.message}`
          : 'Sem conexão com o servidor ao enviar projeto para o GitHub.';
      console.error('[MobileBuild] Exceção ao sincronizar repositório:', err);
      console.groupEnd();
      setFeedback({type: 'error', text: errMsg});
      setTriggerDiagnostic({
        outcome: 'error',
        routeCalled: 'POST /api/admin/mobile-build/sync-repo',
        targetType: 'github_workflow',
        httpStatus: null,
        timestamp: new Date().toISOString(),
        title: 'Falha de comunicação ao enviar projeto',
        detail: errMsg,
      });
    } finally {
      setSyncingRepo(false);
    }
  };

  const handleCopyPwaLink = async () => {
    const targetUrl = (serverUrl.trim() || defaultServerUrl || window.location.origin).replace(/\/+$/, '');
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopiedPwaLink(true);
      window.setTimeout(() => setCopiedPwaLink(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const isCloudReady = Boolean(status?.configured);
  const runs = status?.runs ?? [];

  return (
    <section
      id="mobile-build-section"
      aria-label="Gerador de Apps Mobile Android APK e iOS"
      className="rounded-2xl border border-slate-200 bg-white overflow-hidden"
    >
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 p-5 lg:flex-row lg:items-center">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-slate-700 shrink-0" />
            <h3 className="text-base font-bold text-slate-900">
              5. Gerador de Apps Mobile (Android APK & iOS)
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Dispare a compilação de instaladores Android (.apk) e iOS (Xcode) pela nuvem via GitHub Actions ou baixe o kit pronto para compilar no PC/Mac.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isCloudReady && (
            <button
              type="button"
              disabled={syncingRepo || dispatching}
              onClick={() => void handleSyncProjectToGithub()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-900 bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <UploadCloud className="h-3.5 w-3.5" />
              <span>{syncingRepo ? 'Enviando ao GitHub...' : '1. Enviar Código ao GitHub'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleRunGithubDiagnostic()}
            disabled={runningDiagnostic}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ShieldCheck className={`h-3.5 w-3.5 text-slate-700 ${runningDiagnostic ? 'animate-pulse' : ''}`} />
            <span>{runningDiagnostic ? 'Diagnosticando...' : 'Diagnosticar GitHub'}</span>
          </button>
          <button
            type="button"
            disabled={downloadingKit}
            onClick={() => void executeDownloadBuildKit(false)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Package className="h-3.5 w-3.5" />
            <span>{downloadingKit ? 'Exportando...' : 'Baixar Kit de Build'}</span>
          </button>
          <button
            type="button"
            onClick={() => void fetchStatus()}
            disabled={loading}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Atualizar Status</span>
          </button>
        </div>
      </div>

      {/* Integration Status Strip */}
      <div className="grid grid-cols-1 divide-y divide-slate-200 border-b border-slate-200 md:grid-cols-3 md:divide-x md:divide-y-0">
        <div className="px-5 py-3.5">
          <p className="text-[11px] font-medium text-slate-500">Compilação em nuvem (GitHub Actions)</p>
          <p
            className={`mt-1 text-sm font-bold ${
              isCloudReady
                ? 'text-emerald-700'
                : error && !status
                  ? 'text-rose-700'
                  : 'text-amber-700'
            }`}
          >
            {loading && !status
              ? 'Verificando...'
              : error && !status
                ? 'Erro ao consultar status'
                : isCloudReady
                  ? 'Conectado e pronto'
                  : 'Aguardando configuração de Secrets'}
          </p>
          <p className="mt-0.5 font-mono text-[11px] text-slate-500 truncate">
            {isCloudReady && status
              ? `${status.owner}/${status.repo} · ${status.workflowId}`
              : error && !status
                ? error
                : status?.missingVars?.length
                  ? `Faltam: ${status.missingVars.join(', ')}`
                  : 'Clique em "Atualizar Status" para revalidar os Secrets'}
          </p>
        </div>

        <div className="px-5 py-3.5">
          <p className="text-[11px] font-medium text-slate-500">Organização / Servidor Alvo</p>
          <p className="mt-1 text-sm font-bold text-slate-900 truncate">{defaultOrgName}</p>
          <p className="mt-0.5 font-mono text-[11px] text-slate-500 truncate">
            {serverUrl || defaultServerUrl}
          </p>
        </div>

        <div className="px-5 py-3.5">
          <p className="text-[11px] font-medium text-slate-500">iOS sem App Store (PWA Safari)</p>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-800">
              Instalação imediata no iPhone
            </span>
            <button
              type="button"
              onClick={() => void handleCopyPwaLink()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copiedPwaLink ? (
                <Check className="h-3 w-3 text-emerald-600" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              <span>{copiedPwaLink ? 'Copiado' : 'Copiar Link'}</span>
            </button>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Safari → Compartilhar → Adicionar à Tela de Início
          </p>
        </div>
      </div>

      {/* Trigger Result & Error Diagnostic Alert (Visible on Click / Error) */}
      {triggerDiagnostic && (
        <div
          role={triggerDiagnostic.outcome === 'error' ? 'alert' : 'status'}
          className={`border-b px-5 py-3.5 text-xs ${
            triggerDiagnostic.outcome === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
              : triggerDiagnostic.outcome === 'warning'
                ? 'border-amber-200 bg-amber-50 text-amber-950'
                : 'border-rose-200 bg-rose-50 text-rose-950'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="flex items-center gap-1.5 font-bold">
                {triggerDiagnostic.outcome === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                ) : (
                  <AlertTriangle
                    className={`h-4 w-4 shrink-0 ${
                      triggerDiagnostic.outcome === 'error' ? 'text-rose-700' : 'text-amber-700'
                    }`}
                  />
                )}
                <span>{triggerDiagnostic.title}</span>
              </p>
              <p className="leading-relaxed">{triggerDiagnostic.detail}</p>
              <p className="font-mono text-[11px] opacity-80">
                Rota: {triggerDiagnostic.routeCalled}
                {triggerDiagnostic.httpStatus !== null ? ` · HTTP ${triggerDiagnostic.httpStatus}` : ''}
                {' · '}
                {formatDateTime(triggerDiagnostic.timestamp)} (ver detalhes completos no Console F12)
              </p>
            </div>
            <button
              type="button"
              onClick={() => setTriggerDiagnostic(null)}
              className="text-[11px] font-semibold underline shrink-0 cursor-pointer"
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      {/* General Feedback / API Error Banners */}
      {feedback && !triggerDiagnostic && (
        <div
          className={`flex items-center justify-between gap-3 border-b px-5 py-3 text-xs font-semibold ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          <span className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="underline cursor-pointer">
            Fechar
          </button>
        </div>
      )}

      {(error || status?.apiError) && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 border-b border-rose-200 bg-rose-50 px-5 py-3 text-xs text-rose-900"
        >
          <span className="flex items-center gap-2 font-medium">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-700" />
            <span>{error || status?.apiError}</span>
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {isCloudReady && (
              <button
                type="button"
                disabled={syncingRepo}
                onClick={() => void handleSyncProjectToGithub()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UploadCloud className="h-3.5 w-3.5" />
                <span>{syncingRepo ? 'Enviando...' : '1. Enviar Código ao GitHub Agora'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleRunGithubDiagnostic()}
              disabled={runningDiagnostic}
              className="rounded-lg border border-rose-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {runningDiagnostic ? 'Diagnosticando...' : 'Diagnosticar Token/Scopes'}
            </button>
            <button
              type="button"
              onClick={() => void fetchStatus()}
              className="rounded-lg border border-rose-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-rose-800 hover:bg-rose-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Tentar novamente
            </button>
          </div>
        </div>
      )}

      {/* GitHub API Connectivity, Token & Scopes Diagnostic Report */}
      {(runningDiagnostic || diagnosticError || diagnosticReport) && (
        <div
          aria-label="Diagnóstico da API do GitHub"
          className="border-b border-slate-200 bg-slate-50/50"
        >
          {diagnosticError && !runningDiagnostic && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs text-rose-900 bg-rose-50"
            >
              <span className="flex items-center gap-2 font-medium">
                <XCircle className="h-4 w-4 shrink-0 text-rose-700" />
                <span>{diagnosticError}</span>
              </span>
              <button
                type="button"
                onClick={() => void handleRunGithubDiagnostic()}
                className="rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Reexecutar diagnóstico
              </button>
            </div>
          )}

          {runningDiagnostic && !diagnosticReport && (
            <div className="flex items-center gap-2.5 px-5 py-3.5 text-xs text-slate-600">
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-slate-700 shrink-0" />
              <span>Testando conectividade com api.github.com, validade do token, escopos (Scopes) e permissões de Actions...</span>
            </div>
          )}

          {diagnosticReport && (
            <div>
              {/* Diagnostic Header Summary */}
              <div
                className={`flex flex-col justify-between gap-3 border-b px-5 py-3.5 lg:flex-row lg:items-center ${
                  diagnosticReport.overallStatus === 'ok'
                    ? 'border-emerald-200 bg-emerald-50/70'
                    : diagnosticReport.overallStatus === 'warning'
                      ? 'border-amber-200 bg-amber-50/70'
                      : 'border-rose-200 bg-rose-50/80'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {diagnosticReport.overallStatus === 'ok' ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                    ) : diagnosticReport.overallStatus === 'warning' ? (
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
                    ) : (
                      <XCircle className="h-4 w-4 shrink-0 text-rose-700" />
                    )}
                    <span
                      className={`text-xs font-bold uppercase tracking-wide ${
                        diagnosticReport.overallStatus === 'ok'
                          ? 'text-emerald-800'
                          : diagnosticReport.overallStatus === 'warning'
                            ? 'text-amber-800'
                            : 'text-rose-800'
                      }`}
                    >
                      Diagnóstico GitHub ·{' '}
                      {diagnosticReport.overallStatus === 'ok'
                        ? 'Configuração OK'
                        : diagnosticReport.overallStatus === 'warning'
                          ? 'Atenção na Configuração'
                          : 'Erro de Credenciais ou Permissões'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs font-semibold text-slate-900 leading-relaxed">
                    {diagnosticReport.summary}
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-slate-600 tabular-nums">
                    Usuário: {diagnosticReport.authenticatedUser ? `@${diagnosticReport.authenticatedUser}` : 'não autenticado'}
                    {' · '}Token: {formatTokenTypeLabel(diagnosticReport.tokenType)}
                    {' · '}Escopos:{' '}
                    {diagnosticReport.detectedScopes.length > 0
                      ? diagnosticReport.detectedScopes.join(', ')
                      : diagnosticReport.tokenType === 'fine-grained'
                        ? 'validados por endpoint (Fine-grained)'
                        : 'nenhum detectado'}
                    {diagnosticReport.missingScopes.length > 0 && (
                      <span className="font-bold text-rose-700">
                        {' · '}Faltando: {diagnosticReport.missingScopes.join(', ')}
                      </span>
                    )}
                    {diagnosticReport.tokenExpiration && (
                      <span>{' · '}Expira: {diagnosticReport.tokenExpiration}</span>
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                    {diagnosticReport.latencyMs} ms · {formatDateTime(diagnosticReport.checkedAt)}
                  </span>
                  {diagnosticReport.canSyncRepo && !diagnosticReport.workflowFound && (
                    <button
                      type="button"
                      disabled={syncingRepo || dispatching}
                      onClick={() => void handleSyncProjectToGithub()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <UploadCloud className="h-3.5 w-3.5" />
                      <span>{syncingRepo ? 'Enviando...' : '1. Enviar Código ao GitHub Agora'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={runningDiagnostic}
                    onClick={() => void handleRunGithubDiagnostic()}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {runningDiagnostic ? 'Testando...' : 'Reexecutar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiagnosticDismissed(true)}
                    className="text-[11px] font-semibold text-slate-600 underline hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Ocultar
                  </button>
                </div>
              </div>

              {/* Individual Diagnostic Checks */}
              <div className="divide-y divide-slate-200 bg-white">
                {diagnosticReport.checks.map((check) => (
                  <div
                    key={check.id}
                    className="flex flex-col gap-1.5 px-5 py-3 text-xs sm:flex-row sm:items-start sm:justify-between sm:gap-4"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {check.status === 'ok' ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                        ) : check.status === 'warning' ? (
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-700" />
                        )}
                        <span className="font-semibold text-slate-900">{check.label}</span>
                        <span
                          className={`font-mono text-[11px] font-bold uppercase ${
                            check.status === 'ok'
                              ? 'text-emerald-700'
                              : check.status === 'warning'
                                ? 'text-amber-700'
                                : 'text-rose-700'
                          }`}
                        >
                          {check.status === 'ok' ? 'OK' : check.status === 'warning' ? 'Atenção' : 'Erro'}
                        </span>
                        {typeof check.httpStatus === 'number' && (
                          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                            HTTP {check.httpStatus}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-slate-700 leading-relaxed">{check.summary}</p>
                      {check.hint && (
                        <p className="mt-1.5 border-l-2 border-slate-300 pl-2.5 text-[11px] text-slate-600 leading-relaxed">
                          <span className="font-semibold text-slate-800">Como corrigir: </span>
                          {check.hint}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Dispatch Form — noValidate ensures click events always reach handleDispatchBuild */}
      <form
        noValidate
        onSubmit={handleDispatchBuild}
        className="border-b border-slate-200 bg-slate-50/60 p-5 space-y-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-600">Plataforma:</span>
            <div
              role="group"
              aria-label="Selecionar plataforma mobile"
              className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1"
            >
              {PLATFORM_OPTIONS.map((opt) => {
                const active = platform === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPlatform(opt.id)}
                    className={`min-h-[32px] rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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

          <button
            type="submit"
            disabled={dispatching || downloadingKit}
            title={
              isCloudReady
                ? 'Iniciar compilação no GitHub Actions'
                : 'Gera e baixa o pacote de build pronto (configure GITHUB_TOKEN/OWNER/REPO para compilar direto na nuvem)'
            }
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5" />
            <span>
              {dispatching || downloadingKit
                ? 'Gerando...'
                : isCloudReady
                  ? platform === 'android'
                    ? 'Gerar APK na Nuvem'
                    : platform === 'ios'
                      ? 'Gerar Build iOS na Nuvem'
                      : 'Gerar Android + iOS'
                  : platform === 'android'
                    ? 'Gerar Pacote APK'
                    : platform === 'ios'
                      ? 'Gerar Pacote iOS'
                      : 'Gerar Pacote Android + iOS'}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="mb-app-name" className="block text-[11px] font-semibold text-slate-600">
              Nome do App
            </label>
            <input
              id="mb-app-name"
              type="text"
              value={appName}
              onChange={(e) => setAppName(e.target.value)}
              maxLength={60}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-slate-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="mb-app-id" className="block text-[11px] font-semibold text-slate-600">
              App ID (Pacote)
            </label>
            <input
              id="mb-app-id"
              type="text"
              value={appId}
              onChange={(e) => setAppId(e.target.value)}
              maxLength={80}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-slate-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="mb-server-url" className="block text-[11px] font-semibold text-slate-600">
              URL HTTPS do Servidor
            </label>
            <input
              id="mb-server-url"
              type="text"
              inputMode="url"
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              placeholder="https://seu-servidor.run.app"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-slate-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="mb-git-ref" className="block text-[11px] font-semibold text-slate-600">
              Branch Git
            </label>
            <input
              id="mb-git-ref"
              type="text"
              value={gitRef}
              onChange={(e) => setGitRef(e.target.value)}
              maxLength={80}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-slate-500 focus:outline-none"
            />
          </div>
        </div>

        {isAiStudioPrivatePreviewUrl(serverUrl) && (
          <div
            role="alert"
            className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 space-y-1"
          >
            <p className="flex items-center gap-1.5 font-bold text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
              <span>Atenção: link privado de pré-visualização do AI Studio (causa &quot;erro de servidor&quot; no APK)</span>
            </p>
            <p className="leading-relaxed">
              Endereços <code className="font-mono">ais-dev-*.run.app</code> e{' '}
              <code className="font-mono">ais-pre-*.run.app</code> exigem login Google no navegador e bloqueiam conexões vindas de um APK instalado no celular.
            </p>
            <p className="leading-relaxed">
              <strong>Para usar o APK agora no celular sem erro:</strong> deixe a opção{' '}
              <em>&quot;Exigir chave de ativação&quot;</em> <strong>desmarcada</strong> (modo offline completo no celular).{' '}
              <strong>Para sincronizar com nuvem e e-mail pelo APK:</strong> publique o servidor em uma URL pública (botão <strong>Deploy</strong> do AI Studio ou Render/Railway) e cole a URL pública no campo <em>URL HTTPS do Servidor</em> acima.
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={requireActivation}
              onChange={(e) => setRequireActivation(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-slate-900 cursor-pointer"
            />
            <span>Exigir chave de ativação do Painel Mestre no aplicativo compilado</span>
          </label>

          {!isCloudReady && (
            <p className="text-[11px] text-slate-600">
              Para liberar o build automático na nuvem, defina{' '}
              <code className="rounded bg-slate-200/80 px-1 py-0.5 font-mono text-slate-800">GITHUB_TOKEN</code>,{' '}
              <code className="rounded bg-slate-200/80 px-1 py-0.5 font-mono text-slate-800">GITHUB_REPO_OWNER</code> e{' '}
              <code className="rounded bg-slate-200/80 px-1 py-0.5 font-mono text-slate-800">GITHUB_REPO_NAME</code> em{' '}
              <strong>Settings → Secrets</strong>.
            </p>
          )}
        </div>
      </form>

      {/* Runs & Artifacts Table */}
      <div className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-bold text-slate-800">
            Histórico de Compilações e Downloads (.apk / iOS)
          </h4>
          <span className="font-mono text-[11px] tabular-nums text-slate-500">
            {runs.length} execução(ões) recente(s)
          </span>
        </div>

        {loading && !status ? (
          <div className="space-y-2">
            <div className="h-11 animate-pulse rounded-lg bg-slate-100" />
            <div className="h-11 animate-pulse rounded-lg bg-slate-100" />
          </div>
        ) : !isCloudReady ? (
          <div className="rounded-xl border border-dashed border-slate-200 p-5 space-y-2 text-xs text-slate-600">
            <p className="font-semibold text-slate-800">
              Como ativar a geração de APK e iOS com 1 clique pelo Painel Mestre:
            </p>
            <ol className="list-decimal pl-5 space-y-1">
              <li>
                Envie este projeto para um repositório no GitHub (o workflow pronto já está em{' '}
                <code className="font-mono text-slate-800">.github/workflows/mobile-build.yml</code>).
              </li>
              <li>
                No GitHub, gere um <strong>Fine-grained Personal Access Token</strong> com permissão{' '}
                <em>Actions: Read and Write</em> para esse repositório.
              </li>
              <li>
                Em <strong>Settings → Secrets</strong> do servidor, adicione{' '}
                <code className="font-mono text-slate-800">GITHUB_TOKEN</code>,{' '}
                <code className="font-mono text-slate-800">GITHUB_REPO_OWNER</code> e{' '}
                <code className="font-mono text-slate-800">GITHUB_REPO_NAME</code>.
              </li>
              <li>
                Clique em <strong>Gerar APK na Nuvem</strong> acima — o arquivo compilado aparecerá aqui para download direto.
              </li>
            </ol>
          </div>
        ) : runs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 px-5 py-7 text-center text-xs text-slate-500">
            Nenhuma compilação registrada ainda para este workflow. Escolha Android, iOS ou ambos acima e clique em disparar build.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 pr-4 font-semibold">Build</th>
                  <th className="py-2.5 pr-4 font-semibold">Status</th>
                  <th className="py-2.5 pr-4 font-semibold">Branch / Data</th>
                  <th className="py-2.5 text-right font-semibold">Arquivos para Download</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {runs.map((run) => {
                  const state = formatRunState(run.status, run.conclusion);
                  return (
                    <tr key={run.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 pr-4 align-middle">
                        <p className="font-mono font-bold tabular-nums text-slate-900">
                          #{run.runNumber}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">{run.name}</p>
                      </td>
                      <td className="py-3 pr-4 align-middle">
                        <span className={`font-bold ${state.toneClass}`}>{state.label}</span>
                      </td>
                      <td className="py-3 pr-4 align-middle font-mono text-[11px] tabular-nums text-slate-600">
                        {run.headBranch} · {formatDateTime(run.createdAt)}
                      </td>
                      <td className="py-3 text-right align-middle">
                        <div className="inline-flex flex-wrap items-center justify-end gap-2">
                          {run.artifacts.length > 0 ? (
                            run.artifacts.map((art) => (
                              <button
                                key={art.id}
                                type="button"
                                disabled={art.expired || busyArtifactId === art.id}
                                onClick={() => void handleDownloadArtifact(art.id, art.name)}
                                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-45 whitespace-nowrap cursor-pointer"
                              >
                                <Download className="h-3.5 w-3.5" />
                                <span>
                                  {busyArtifactId === art.id
                                    ? 'Baixando...'
                                    : `${art.name} (${formatBytes(art.sizeInBytes)})`}
                                </span>
                              </button>
                            ))
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              {run.status === 'completed' ? 'Sem artefatos' : 'Aguardando conclusão...'}
                            </span>
                          )}
                          {run.htmlUrl && (
                            <a
                              href={run.htmlUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 whitespace-nowrap"
                            >
                              <span>Logs</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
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
