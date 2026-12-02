import React, {useCallback, useEffect, useState} from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  KeyRound,
  Lock,
  LogOut,
  Minus,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Terminal,
  Trash2,
  Unlock,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import type {
  AdminAccessOverview,
  AdminAuthStatus,
  GithubBuildDiagnosticReport,
} from '../types/apr';
import {
  apiUrl,
  buildApiHeaders,
  getApiBaseUrl,
  isAiStudioPrivatePreviewUrl,
  setRuntimeAdminToken,
} from '../utils/api';
import {DashboardStats} from './DashboardStats';
import {MobileBuildPanel} from './MobileBuildPanel';
import {ScheduledBackupPanel} from './ScheduledBackupPanel';

function formatGithubTokenType(tokenType: GithubBuildDiagnosticReport['tokenType']): string {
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

interface AdminLicenseDashboardProps {
  isOnline: boolean;
  adminToken: string | null;
  onAdminTokenChange: (token: string | null) => void;
  onAccessPolicyChanged: () => void;
}

export const AdminLicenseDashboard: React.FC<AdminLicenseDashboardProps> = ({
  isOnline,
  adminToken,
  onAdminTokenChange,
  onAccessPolicyChanged,
}) => {
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [submittingAuth, setSubmittingAuth] = useState(false);

  const [overview, setOverview] = useState<AdminAccessOverview | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [feedback, setFeedback] = useState<{type: 'success' | 'error'; text: string} | null>(null);

  const [maxSeatsInput, setMaxSeatsInput] = useState(5);
  const [requireActivationInput, setRequireActivationInput] = useState(false);
  const [orgNameInput, setOrgNameInput] = useState('INFOLIC Telecom');
  const [cloudUrlInput, setCloudUrlInput] = useState('');

  const [newKeyLabel, setNewKeyLabel] = useState('Equipe de Campo');
  const [newKeyMaxUses, setNewKeyMaxUses] = useState(0);
  const [newKeyExpiresDays, setNewKeyExpiresDays] = useState(0);
  const [creatingKey, setCreatingKey] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [statsRefreshNonce, setStatsRefreshNonce] = useState(0);

  const [githubDiagnostic, setGithubDiagnostic] = useState<GithubBuildDiagnosticReport | null>(null);
  const [runningGithubDiagnostic, setRunningGithubDiagnostic] = useState(false);
  const [githubDiagnosticError, setGithubDiagnosticError] = useState<string | null>(null);
  const [showGithubDiagnosticSteps, setShowGithubDiagnosticSteps] = useState(true);
  const [syncingGithubRepo, setSyncingGithubRepo] = useState(false);
  const [githubSyncResult, setGithubSyncResult] = useState<{
    ok: boolean;
    message: string;
    upstreamStatus?: number;
  } | null>(null);

  const fetchAuthStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const resp = await fetch(apiUrl('/api/admin/status'), {cache: 'no-store'});
      if (resp.ok) {
        const data = (await resp.json()) as AdminAuthStatus;
        setAuthStatus(data);
      }
    } catch {
      // Offline
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  const fetchOverview = useCallback(
    async (tokenOverride?: string | null) => {
      const activeToken = tokenOverride ?? adminToken;
      if (!activeToken) return;
      setLoadingOverview(true);
      try {
        setRuntimeAdminToken(activeToken);
        const resp = await fetch(apiUrl('/api/admin/access/overview'), {
          headers: buildApiHeaders({}, true),
          cache: 'no-store',
        });
        if (resp.status === 401) {
          setRuntimeAdminToken(null);
          onAdminTokenChange(null);
          setOverview(null);
          setAuthError('Sessão expirada. Entre novamente com sua senha mestre.');
          return;
        }
        if (resp.ok) {
          const data = (await resp.json()) as AdminAccessOverview;
          setOverview(data);
          setMaxSeatsInput(data.maxSeats);
          setRequireActivationInput(data.requireDeviceActivation);
          setOrgNameInput(data.organizationName);
          setCloudUrlInput(data.cloudServerUrl || window.location.origin);
        }
      } catch {
        setFeedback({type: 'error', text: 'Não foi possível carregar o Painel Mestre.'});
      } finally {
        setLoadingOverview(false);
      }
    },
    [adminToken, onAdminTokenChange],
  );

  const runGithubDiagnostic = useCallback(
    async (tokenOverride?: string | null) => {
      const activeToken = tokenOverride ?? adminToken;
      if (!activeToken) return;
      const endpoint = apiUrl('/api/admin/mobile-build/diagnostics');
      setRunningGithubDiagnostic(true);
      setGithubDiagnosticError(null);

      console.groupCollapsed('[AdminLicenseDashboard] Diagnóstico da API do GitHub (Token, Owner/Repo e Scopes)');
      console.info('[AdminLicenseDashboard] Executando diagnóstico via:', {method: 'GET', endpoint});

      try {
        setRuntimeAdminToken(activeToken);
        const headers = buildApiHeaders({}, true);
        if (!headers.Authorization) {
          headers.Authorization = `Bearer ${activeToken}`;
        }
        const resp = await fetch(endpoint, {
          headers,
          cache: 'no-store',
        });

        if (resp.status === 401) {
          console.warn('[AdminLicenseDashboard] HTTP 401 ao executar diagnóstico GitHub — sessão expirada.');
          console.groupEnd();
          setRuntimeAdminToken(null);
          onAdminTokenChange(null);
          setOverview(null);
          setGithubDiagnostic(null);
          setAuthError('Sessão expirada. Entre novamente com sua senha mestre.');
          return;
        }

        const data = (await resp.json().catch(() => ({}))) as Partial<GithubBuildDiagnosticReport> & {
          erro?: string;
        };

        if (!resp.ok || !data.checks) {
          const errMsg = data.erro || `Falha ao validar integração com o GitHub (HTTP ${resp.status}).`;
          console.error('[AdminLicenseDashboard] Erro no diagnóstico GitHub:', {httpStatus: resp.status, errMsg});
          console.groupEnd();
          setGithubDiagnosticError(errMsg);
          return;
        }

        const report = data as GithubBuildDiagnosticReport;
        console.info('[AdminLicenseDashboard] Resultado do diagnóstico GitHub:', {
          status: report.overallStatus === 'ok' ? 'Configuração OK' : report.overallStatus.toUpperCase(),
          summary: report.summary,
          repo: report.owner && report.repo ? `${report.owner}/${report.repo}` : '(não configurado)',
          authenticatedUser: report.authenticatedUser,
          tokenType: report.tokenType,
          detectedScopes: report.detectedScopes,
          missingScopes: report.missingScopes,
          canDispatchWorkflow: report.canDispatchWorkflow,
          latencyMs: report.latencyMs,
        });
        console.table(
          report.checks.map((c) => ({
            Etapa: c.label,
            Status: c.status.toUpperCase(),
            HTTP: c.httpStatus ?? '—',
            Detalhes: c.summary,
          })),
        );
        console.groupEnd();

        setGithubDiagnostic(report);
        setShowGithubDiagnosticSteps(report.overallStatus !== 'ok');
      } catch (err) {
        const errMsg =
          err instanceof Error
            ? `Erro de conectividade ao testar API do GitHub: ${err.message}`
            : 'Falha de rede ao executar diagnóstico do GitHub.';
        console.error('[AdminLicenseDashboard] Exceção ao executar diagnóstico GitHub:', err);
        console.groupEnd();
        setGithubDiagnosticError(errMsg);
      } finally {
        setRunningGithubDiagnostic(false);
      }
    },
    [adminToken, onAdminTokenChange],
  );

  const handleSyncGithubFromDiagnostic = useCallback(async () => {
    if (!adminToken) return;
    setSyncingGithubRepo(true);
    setGithubSyncResult(null);
    const endpoint = apiUrl('/api/admin/mobile-build/sync-repo');
    const targetRef = githubDiagnostic?.defaultRef || 'main';
    console.info('[AdminLicenseDashboard] Iniciando envio de código + mobile-build.yml para GitHub:', {
      endpoint,
      ref: targetRef,
    });

    try {
      setRuntimeAdminToken(adminToken);
      const headers = buildApiHeaders({'Content-Type': 'application/json'}, true);
      if (!headers.Authorization) {
        headers.Authorization = `Bearer ${adminToken}`;
      }
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ref: targetRef}),
      });

      if (resp.status === 401) {
        setRuntimeAdminToken(null);
        onAdminTokenChange(null);
        setAuthError('Sessão expirada. Entre novamente com sua senha mestre.');
        return;
      }

      const rawText = await resp.text().catch(() => '');
      const contentType = resp.headers.get('content-type') || 'desconhecido';
      let data: {
        ok?: boolean;
        erro?: string;
        message?: string;
        upstreamStatus?: number;
        filesCount?: number;
      } = {};
      if (rawText) {
        try {
          data = JSON.parse(rawText) as typeof data;
        } catch {
          data = {};
        }
      }

      if (!resp.ok || !data.ok) {
        const nonJsonHint =
          Object.keys(data).length === 0 && rawText
            ? ` Resposta não-JSON (${contentType}): ${rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140)}`
            : '';
        const errMsg =
          data.erro ||
          `Falha ao enviar arquivos para o GitHub (HTTP ${resp.status}).${nonJsonHint}`;
        console.error('[AdminLicenseDashboard] Erro ao enviar código ao GitHub:', {
          httpStatus: resp.status,
          upstreamStatus: data.upstreamStatus,
          contentType,
          errMsg,
        });
        setGithubSyncResult({
          ok: false,
          message: errMsg,
          upstreamStatus: data.upstreamStatus ?? resp.status,
        });
        return;
      }

      const okMsg =
        data.message ||
        `${data.filesCount ?? 0} arquivos enviados com sucesso para o GitHub!`;
      console.info('[AdminLicenseDashboard] Envio ao GitHub concluído:', data);
      setGithubSyncResult({ok: true, message: okMsg});
      setStatsRefreshNonce((n) => n + 1);
      window.setTimeout(() => {
        void runGithubDiagnostic();
      }, 1500);
    } catch (err) {
      const errMsg =
        err instanceof Error
          ? `Falha de rede ao enviar código ao GitHub: ${err.message}`
          : 'Erro de comunicação com o servidor ao enviar código ao GitHub.';
      console.error('[AdminLicenseDashboard] Exceção ao enviar código ao GitHub:', err);
      setGithubSyncResult({ok: false, message: errMsg});
    } finally {
      setSyncingGithubRepo(false);
    }
  }, [adminToken, githubDiagnostic?.defaultRef, onAdminTokenChange, runGithubDiagnostic]);

  useEffect(() => {
    void fetchAuthStatus();
  }, [fetchAuthStatus]);

  useEffect(() => {
    if (adminToken) {
      setRuntimeAdminToken(adminToken);
      void fetchOverview(adminToken);
      void runGithubDiagnostic(adminToken);
    }
  }, [adminToken, fetchOverview, runGithubDiagnostic]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const trimmed = passwordInput.trim();
    if (trimmed.length < 6) {
      setAuthError('A senha mestre deve ter ao menos 6 caracteres.');
      return;
    }
    if (authStatus?.needsSetup && trimmed !== confirmPasswordInput.trim()) {
      setAuthError('As duas senhas digitadas não coincidem.');
      return;
    }

    setSubmittingAuth(true);
    try {
      const endpoint = authStatus?.needsSetup ? '/api/admin/setup' : '/api/admin/login';
      const resp = await fetch(apiUrl(endpoint), {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({password: trimmed}),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        token?: string;
        erro?: string;
      };
      if (!resp.ok || !data.ok || !data.token) {
        setAuthError(data.erro || 'Não foi possível autenticar.');
        return;
      }
      setPasswordInput('');
      setConfirmPasswordInput('');
      setRuntimeAdminToken(data.token);
      onAdminTokenChange(data.token);
      await fetchAuthStatus();
      await fetchOverview(data.token);
    } catch {
      if (isAiStudioPrivatePreviewUrl(getApiBaseUrl())) {
        setAuthError(
          'Erro de conexão: este APK está apontando para o link privado do AI Studio (ais-dev/ais-pre), que exige login Google e bloqueia o celular. Publique o app (Deploy) e use a URL pública do servidor.',
        );
      } else {
        setAuthError('Erro de conexão com o servidor.');
      }
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleLogout = () => {
    setRuntimeAdminToken(null);
    onAdminTokenChange(null);
    setOverview(null);
    setFeedback(null);
  };

  const applySettings = async (override?: {maxSeats?: number; requireDeviceActivation?: boolean}) => {
    if (!adminToken) return;
    setSavingSettings(true);
    setFeedback(null);
    const nextSeats = Math.max(1, Math.min(500, override?.maxSeats ?? maxSeatsInput));
    const nextRequire = override?.requireDeviceActivation ?? requireActivationInput;
    try {
      const resp = await fetch(apiUrl('/api/admin/access/settings'), {
        method: 'PUT',
        headers: buildApiHeaders({'Content-Type': 'application/json'}, true),
        body: JSON.stringify({
          maxSeats: nextSeats,
          requireDeviceActivation: nextRequire,
          organizationName: orgNameInput,
          cloudServerUrl: cloudUrlInput,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        overview?: AdminAccessOverview;
        erro?: string;
      };
      if (!resp.ok || !data.ok || !data.overview) {
        throw new Error(data.erro || 'Falha ao salvar configurações.');
      }
      setOverview(data.overview);
      setMaxSeatsInput(data.overview.maxSeats);
      setRequireActivationInput(data.overview.requireDeviceActivation);
      setOrgNameInput(data.overview.organizationName);
      setCloudUrlInput(data.overview.cloudServerUrl);
      onAccessPolicyChanged();
      setFeedback({
        type: 'success',
        text: `Configurações atualizadas! Limite atual: ${data.overview.maxSeats} acesso(s).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao atualizar configurações.',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setCreatingKey(true);
    setFeedback(null);
    try {
      const resp = await fetch(apiUrl('/api/admin/access/keys'), {
        method: 'POST',
        headers: buildApiHeaders({'Content-Type': 'application/json'}, true),
        body: JSON.stringify({
          label: newKeyLabel,
          maxUses: newKeyMaxUses,
          expiresDays: newKeyExpiresDays,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        key?: {code: string};
        overview?: AdminAccessOverview;
        erro?: string;
      };
      if (!resp.ok || !data.ok || !data.overview) {
        throw new Error(data.erro || 'Erro ao gerar chave.');
      }
      setOverview(data.overview);
      setFeedback({
        type: 'success',
        text: `Nova chave de liberação gerada: ${data.key?.code || ''}`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Falha ao gerar chave.',
      });
    } finally {
      setCreatingKey(false);
    }
  };

  const handleToggleKey = async (id: string) => {
    if (!adminToken) return;
    setBusyItemId(id);
    setFeedback(null);
    try {
      const resp = await fetch(apiUrl(`/api/admin/access/keys/${encodeURIComponent(id)}/revoke`), {
        method: 'POST',
        headers: buildApiHeaders({}, true),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        overview?: AdminAccessOverview;
        erro?: string;
      };
      if (!resp.ok || !data.ok || !data.overview) {
        throw new Error(data.erro || 'Não foi possível alterar a chave.');
      }
      setOverview(data.overview);
    } catch (err) {
      setFeedback({type: 'error', text: err instanceof Error ? err.message : 'Erro ao atualizar chave.'});
    } finally {
      setBusyItemId(null);
    }
  };

  const handleToggleDevice = async (id: string) => {
    if (!adminToken) return;
    setBusyItemId(id);
    setFeedback(null);
    try {
      const resp = await fetch(apiUrl(`/api/admin/access/devices/${encodeURIComponent(id)}/toggle`), {
        method: 'POST',
        headers: buildApiHeaders({}, true),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        overview?: AdminAccessOverview;
        erro?: string;
      };
      if (!resp.ok || !data.ok || !data.overview) {
        throw new Error(data.erro || 'Não foi possível alterar o aparelho.');
      }
      setOverview(data.overview);
      onAccessPolicyChanged();
    } catch (err) {
      setFeedback({type: 'error', text: err instanceof Error ? err.message : 'Erro ao atualizar aparelho.'});
    } finally {
      setBusyItemId(null);
    }
  };

  const handleDeleteDevice = async (id: string) => {
    if (!adminToken) return;
    setBusyItemId(id);
    setFeedback(null);
    try {
      const resp = await fetch(apiUrl(`/api/admin/access/devices/${encodeURIComponent(id)}`), {
        method: 'DELETE',
        headers: buildApiHeaders({}, true),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        overview?: AdminAccessOverview;
        erro?: string;
      };
      if (!resp.ok || !data.ok || !data.overview) {
        throw new Error(data.erro || 'Não foi possível remover o aparelho.');
      }
      setOverview(data.overview);
      onAccessPolicyChanged();
      setFeedback({type: 'success', text: 'Aparelho removido e vaga liberada imediatamente.'});
    } catch (err) {
      setFeedback({type: 'error', text: err instanceof Error ? err.message : 'Erro ao remover aparelho.'});
    } finally {
      setBusyItemId(null);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  if (!isOnline) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-950">
        <p className="font-bold">Painel Mestre disponível apenas com conexão ao servidor.</p>
        <p className="mt-1 text-xs">
          Conecte-se à internet para alterar o limite de acessos, gerar novas chaves ou bloquear aparelhos.
        </p>
      </div>
    );
  }

  if (!adminToken) {
    const isFirstSetup = Boolean(authStatus?.needsSetup);
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-amber-400">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {isFirstSetup ? 'Configurar Senha do Painel Mestre' : 'Acesso ao Painel Mestre (PC)'}
            </h2>
            <p className="text-xs text-slate-500">
              {isFirstSetup
                ? 'Primeiro acesso: defina uma senha mestre para controlar vagas, chaves de APK e celulares autorizados.'
                : 'Digite a senha mestre para gerenciar a quantidade de acessos e chaves de liberação.'}
            </p>
          </div>
        </div>

        {loadingStatus ? (
          <div className="mt-6 h-24 animate-pulse rounded-xl bg-slate-100" />
        ) : (
          <form onSubmit={handleAuthSubmit} className="mt-6 space-y-4">
            {authError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
                {authError}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                {isFirstSetup ? 'Nova Senha Mestre (mín. 6 caracteres)' : 'Senha Mestre'}
              </label>
              <input
                type="password"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                required
                minLength={6}
                autoComplete={isFirstSetup ? 'new-password' : 'current-password'}
                placeholder="Digite sua senha mestre"
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
              />
            </div>

            {isFirstSetup && (
              <div>
                <label className="block text-xs font-semibold text-slate-700">Confirmar Senha Mestre</label>
                <input
                  type="password"
                  value={confirmPasswordInput}
                  onChange={(e) => setConfirmPasswordInput(e.target.value)}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  placeholder="Repita a senha mestre"
                  className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submittingAuth}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <Lock className="h-4 w-4 text-amber-400" />
              <span>
                {submittingAuth
                  ? 'Validando...'
                  : isFirstSetup
                    ? 'Definir Senha e Abrir Painel Mestre'
                    : 'Entrar no Painel Mestre'}
              </span>
            </button>

            <p className="text-[11px] text-slate-500">
              Dica: em produção, você também pode fixar a senha pela variável{' '}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-slate-700">ADMIN_MASTER_PASSWORD</code>{' '}
              em Settings → Secrets.
            </p>
          </form>
        )}
      </div>
    );
  }

  const effectiveCloudUrl = (cloudUrlInput || window.location.origin).replace(/\/+$/, '');
  const apkBuildCommand = `npm run apk:build -- --server ${effectiveCloudUrl}`;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Painel Mestre — Controle de Acessos & APK</h2>
          <p className="mt-0.5 text-sm text-slate-500">
            Controle o limite máximo de celulares autorizados, libere novas vagas quando quiser e gere o APK offline no PC.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void runGithubDiagnostic()}
            disabled={runningGithubDiagnostic}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ShieldCheck className={`h-3.5 w-3.5 text-slate-700 ${runningGithubDiagnostic ? 'animate-pulse' : ''}`} />
            <span>{runningGithubDiagnostic ? 'Diagnosticando GitHub...' : 'Diagnosticar GitHub'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              void fetchOverview();
              void runGithubDiagnostic();
              setStatsRefreshNonce((n) => n + 1);
            }}
            disabled={loadingOverview}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingOverview ? 'animate-spin' : ''}`} />
            <span>Atualizar</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Bloquear Painel</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-semibold ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="underline cursor-pointer">
            Fechar
          </button>
        </div>
      )}

      {/* GitHub API Connectivity, Credentials & Scopes Diagnostic (AdminLicenseDashboard) */}
      <section
        aria-label="Diagnóstico de Conectividade e Permissões do GitHub"
        className="rounded-2xl border border-slate-200 bg-white overflow-hidden"
      >
        <div
          className={`flex flex-col justify-between gap-3 px-5 py-4 lg:flex-row lg:items-center ${
            githubDiagnosticError
              ? 'bg-rose-50/80 border-b border-rose-200'
              : !githubDiagnostic
                ? 'bg-slate-50/60'
                : githubDiagnostic.overallStatus === 'ok'
                  ? 'bg-emerald-50/70'
                  : githubDiagnostic.overallStatus === 'warning'
                    ? 'bg-amber-50/70 border-b border-amber-200'
                    : 'bg-rose-50/80 border-b border-rose-200'
          } ${githubDiagnostic && showGithubDiagnosticSteps && githubDiagnostic.overallStatus === 'ok' ? 'border-b border-emerald-200' : ''}`}
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {runningGithubDiagnostic && !githubDiagnostic ? (
                <RefreshCw className="h-4 w-4 animate-spin text-slate-700 shrink-0" />
              ) : githubDiagnosticError || githubDiagnostic?.overallStatus === 'error' ? (
                <XCircle className="h-4 w-4 text-rose-700 shrink-0" />
              ) : githubDiagnostic?.overallStatus === 'warning' ? (
                <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
              ) : githubDiagnostic?.overallStatus === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
              ) : (
                <ShieldCheck className="h-4 w-4 text-slate-600 shrink-0" />
              )}

              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                Diagnóstico GitHub Actions
              </h3>
              <span className="text-slate-300">·</span>
              <span
                className={`text-xs font-bold ${
                  runningGithubDiagnostic && !githubDiagnostic
                    ? 'text-slate-700'
                    : githubDiagnosticError || githubDiagnostic?.overallStatus === 'error'
                      ? 'text-rose-700'
                      : githubDiagnostic?.overallStatus === 'warning'
                        ? 'text-amber-800'
                        : githubDiagnostic?.overallStatus === 'ok'
                          ? 'text-emerald-700'
                          : 'text-slate-600'
                }`}
              >
                {runningGithubDiagnostic && !githubDiagnostic
                  ? 'Verificando conectividade e scopes...'
                  : githubDiagnosticError
                    ? 'Erro de Conectividade'
                    : githubDiagnostic?.overallStatus === 'ok'
                      ? 'Configuração OK'
                      : githubDiagnostic?.overallStatus === 'warning'
                        ? 'Atenção na Configuração'
                        : githubDiagnostic?.overallStatus === 'error'
                          ? 'Erro de Credenciais ou Permissões'
                          : 'Aguardando verificação'}
              </span>
            </div>

            <p className="mt-1 text-xs font-semibold text-slate-900 leading-relaxed">
              {githubDiagnosticError
                ? githubDiagnosticError
                : githubDiagnostic
                  ? githubDiagnostic.summary
                  : 'Validando GITHUB_TOKEN, GITHUB_REPO_OWNER, GITHUB_REPO_NAME e escopos (repo, workflow) na API do GitHub.'}
            </p>

            {githubDiagnostic && (
              <p className="mt-1 font-mono text-[11px] text-slate-600 tabular-nums">
                Repo: {githubDiagnostic.owner && githubDiagnostic.repo ? `${githubDiagnostic.owner}/${githubDiagnostic.repo}` : 'não configurado'}
                {' · '}Usuário: {githubDiagnostic.authenticatedUser ? `@${githubDiagnostic.authenticatedUser}` : 'não autenticado'}
                {' · '}Token: {formatGithubTokenType(githubDiagnostic.tokenType)}
                {' · '}Scopes:{' '}
                {githubDiagnostic.detectedScopes.length > 0
                  ? githubDiagnostic.detectedScopes.join(', ')
                  : githubDiagnostic.tokenType === 'fine-grained'
                    ? 'validados por endpoint'
                    : 'nenhum'}
                {githubDiagnostic.missingScopes.length > 0 && (
                  <span className="font-bold text-rose-700">
                    {' · '}Faltando: {githubDiagnostic.missingScopes.join(', ')}
                  </span>
                )}
                {githubDiagnostic.tokenExpiration && (
                  <span>{' · '}Expira: {githubDiagnostic.tokenExpiration}</span>
                )}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {githubDiagnostic && (
              <span className="font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                {githubDiagnostic.latencyMs} ms
              </span>
            )}
            {githubDiagnostic && !githubDiagnostic.workflowFound && githubDiagnostic.owner && githubDiagnostic.repo && (
              <button
                type="button"
                onClick={() => void handleSyncGithubFromDiagnostic()}
                disabled={syncingGithubRepo}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UploadCloud className="h-3.5 w-3.5" />
                <span>{syncingGithubRepo ? 'Enviando ao GitHub...' : '1. Enviar Código ao GitHub Agora'}</span>
              </button>
            )}
            {((githubDiagnostic && githubDiagnostic.overallStatus !== 'ok') || (githubSyncResult && !githubSyncResult.ok)) && (
              <a
                href="https://github.com/settings/tokens/new?scopes=repo,workflow&description=APR-Digital-Pro-Mobile-Build"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-[11px] font-bold text-amber-950 hover:bg-amber-100 whitespace-nowrap shrink-0"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Gerar Token Pronto (repo + workflow)</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => void runGithubDiagnostic()}
              disabled={runningGithubDiagnostic}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`h-3 w-3 ${runningGithubDiagnostic ? 'animate-spin' : ''}`} />
              <span>{runningGithubDiagnostic ? 'Testando...' : 'Testar Novamente'}</span>
            </button>
            {githubDiagnostic && (
              <button
                type="button"
                onClick={() => setShowGithubDiagnosticSteps((v) => !v)}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>{showGithubDiagnosticSteps ? 'Ocultar etapas' : `Ver etapas (${githubDiagnostic.checks.length})`}</span>
                {showGithubDiagnosticSteps ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                document.getElementById('mobile-build-section')?.scrollIntoView({behavior: 'smooth', block: 'start'})
              }
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Seção APK/iOS ↓</span>
            </button>
          </div>
        </div>

        {githubSyncResult && (
          <div
            role={githubSyncResult.ok ? 'status' : 'alert'}
            className={`flex flex-col justify-between gap-2 border-b px-5 py-3 text-xs sm:flex-row sm:items-center ${
              githubSyncResult.ok
                ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                : 'border-rose-200 bg-rose-50 text-rose-950'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              {githubSyncResult.ok ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700 mt-0.5" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0 text-rose-700 mt-0.5" />
              )}
              <div className="min-w-0">
                <p className="font-bold">
                  {githubSyncResult.ok
                    ? 'Código e mobile-build.yml enviados ao GitHub!'
                    : `Falha ao enviar para o GitHub${githubSyncResult.upstreamStatus ? ` (HTTP ${githubSyncResult.upstreamStatus})` : ''}`}
                </p>
                <p className="mt-0.5 leading-relaxed">{githubSyncResult.message}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setGithubSyncResult(null)}
              className="text-[11px] font-semibold underline shrink-0 self-start sm:self-center cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}

        {githubDiagnostic && showGithubDiagnosticSteps && (
          <div className="divide-y divide-slate-200 bg-white">
            {githubDiagnostic.checks.map((check) => (
              <div key={check.id} className="px-5 py-3 text-xs">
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
            ))}
          </div>
        )}
      </section>

      {/* APR Creation Trends & Team Activity */}
      <DashboardStats
        adminToken={adminToken}
        refreshNonce={statsRefreshNonce}
        onAuthExpired={handleLogout}
      />

      {/* Seat Quota & Policy */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-2 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">1. Limite de Acessos (Vagas Simultâneas)</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Aumente ou reduza o número de celulares permitidos em tempo real — sem precisar gerar um novo APK.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-right">
              <p className="text-[11px] font-medium text-slate-500">Vagas em uso</p>
              <p className="font-mono text-xl font-bold tabular-nums text-slate-900">
                {overview?.activeSeats ?? 0} / {overview?.maxSeats ?? maxSeatsInput}
              </p>
            </div>
          </div>

          {/* Quota Progress Bar */}
          <div>
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
              <span>Ocupação da cota de licenças</span>
              <span className="font-mono">
                {overview?.availableSeats ?? 0} livre(s)
              </span>
            </div>
            <progress
              value={overview?.activeSeats ?? 0}
              max={Math.max(1, overview?.maxSeats ?? maxSeatsInput)}
              aria-label="Ocupação da cota de licenças"
              className={`mt-1.5 h-2.5 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-slate-100 [&::-webkit-progress-value]:rounded-full ${
                (overview?.activeSeats ?? 0) >= (overview?.maxSeats ?? maxSeatsInput)
                  ? '[&::-webkit-progress-value]:bg-rose-500 [&::-moz-progress-bar]:bg-rose-500'
                  : '[&::-webkit-progress-value]:bg-emerald-500 [&::-moz-progress-bar]:bg-emerald-500'
              }`}
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center rounded-xl border border-slate-300 bg-white p-1">
              <button
                type="button"
                onClick={() => setMaxSeatsInput((v) => Math.max(1, v - 1))}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label="Diminuir 1 vaga"
              >
                <Minus className="h-4 w-4" />
              </button>
              <input
                type="number"
                min={1}
                max={500}
                value={maxSeatsInput}
                onChange={(e) => setMaxSeatsInput(Math.max(1, Math.min(500, Number(e.target.value) || 1)))}
                className="w-20 text-center font-mono text-base font-bold text-slate-900 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setMaxSeatsInput((v) => Math.min(500, v + 1))}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label="Aumentar 1 vaga"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            <button
              type="button"
              disabled={savingSettings}
              onClick={() => void applySettings({maxSeats: (overview?.maxSeats ?? maxSeatsInput) + 1})}
              className="min-h-[42px] rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
            >
              + Liberar 1 Acesso
            </button>
            <button
              type="button"
              disabled={savingSettings}
              onClick={() => void applySettings({maxSeats: (overview?.maxSeats ?? maxSeatsInput) + 5})}
              className="min-h-[42px] rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
            >
              + Liberar 5 Acessos
            </button>
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={requireActivationInput}
                onChange={(e) => setRequireActivationInput(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded accent-amber-500"
              />
              <div>
                <p className="text-xs font-bold text-slate-900">
                  Exigir chave de liberação ativa nos celulares (bloquear aparelhos não autorizados)
                </p>
                <p className="mt-0.5 text-[11px] text-slate-600">
                  Quando marcado, nenhum celular consegue emitir APR ou sincronizar sem uma chave gerada abaixo e vaga disponível.
                </p>
              </div>
            </label>

            <button
              type="button"
              disabled={savingSettings}
              onClick={() => void applySettings()}
              className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle2 className="h-4 w-4 text-amber-400" />
              <span>{savingSettings ? 'Salvando...' : 'Salvar Regras'}</span>
            </button>
          </div>
        </div>

        {/* PC APK Builder Card */}
        <div className="rounded-2xl border border-slate-200 bg-slate-900 p-5 text-white space-y-4">
          <div className="flex items-center gap-2.5">
            <Terminal className="h-5 w-5 text-amber-400" />
            <h3 className="text-sm font-bold">Modelo Mestre no PC (Gerar APK)</h3>
          </div>
          <p className="text-xs text-slate-300">
            Configure a URL HTTPS do seu servidor em nuvem e rode o comando abaixo na pasta do modelo mestre no seu PC para compilar o APK offline já travado por licença:
          </p>
          <div>
            <label className="block text-[11px] font-semibold text-slate-300">URL do Servidor em Nuvem</label>
            <input
              type="url"
              value={cloudUrlInput}
              onChange={(e) => setCloudUrlInput(e.target.value)}
              placeholder="https://seu-servidor.run.app"
              className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-700 bg-slate-800 px-3 font-mono text-xs text-white focus:border-amber-400 focus:outline-none"
            />
          </div>
          <div className="rounded-xl border border-slate-700 bg-slate-950 p-3">
            <code className="block break-all font-mono text-[11px] text-amber-300">{apkBuildCommand}</code>
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopy('apk-cmd', apkBuildCommand)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                {copiedId === 'apk-cmd' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedId === 'apk-cmd' ? 'Comando copiado!' : 'Copiar comando do PC'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  console.info('[AdminLicenseDashboard] Navegando para a seção 5 (Gerador APK / iOS).');
                  document.getElementById('mobile-build-section')?.scrollIntoView({behavior: 'smooth', block: 'start'});
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 bg-slate-800 px-3 py-1.5 text-[11px] font-semibold text-slate-100 hover:bg-slate-700 cursor-pointer"
              >
                <span>Abrir Gerador APK / iOS ↓</span>
              </button>
            </div>
          </div>
          <p className="text-[11px] text-slate-400">
            Consulte <span className="font-mono text-slate-200">MOBILE_BUILD_GUIDE.md</span> na pasta do projeto para o passo a passo completo do Android Studio.
          </p>
        </div>
      </section>

      {/* Enrollment Keys */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5">
        <div>
          <h3 className="text-base font-bold text-slate-900">2. Chaves de Liberação para Celulares</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Gere uma chave (ex.: <span className="font-mono">APR-7K4M-9X2P</span>) e envie ao técnico para ativar o APK no celular dele.
          </p>
        </div>

        <form onSubmit={handleCreateKey} className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-4">
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold text-slate-700">Identificação / Equipe</label>
            <input
              type="text"
              value={newKeyLabel}
              onChange={(e) => setNewKeyLabel(e.target.value)}
              placeholder="Ex.: Equipe Fibra Zona Sul"
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-amber-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-700">Usos da chave (0 = até o limite)</label>
            <input
              type="number"
              min={0}
              max={500}
              value={newKeyMaxUses}
              onChange={(e) => setNewKeyMaxUses(Math.max(0, Number(e.target.value) || 0))}
              className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-amber-500 focus:outline-none"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={creatingKey}
              className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
            >
              <KeyRound className="h-4 w-4" />
              <span>{creatingKey ? 'Gerando...' : 'Gerar Nova Chave'}</span>
            </button>
          </div>
          <div className="sm:col-span-4 flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
            <label className="inline-flex items-center gap-2">
              <span>Validade opcional (dias, 0 = sem vencimento):</span>
              <input
                type="number"
                min={0}
                max={3650}
                value={newKeyExpiresDays}
                onChange={(e) => setNewKeyExpiresDays(Math.max(0, Number(e.target.value) || 0))}
                className="w-20 rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-slate-900"
              />
            </label>
          </div>
        </form>

        {!overview || overview.enrollmentKeys.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
            Nenhuma chave de liberação criada ainda. Clique em <strong>Gerar Nova Chave</strong> acima para liberar o primeiro celular.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200">
            {overview.enrollmentKeys.map((key) => (
              <div
                key={key.id}
                className="flex flex-col justify-between gap-3 p-3.5 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold text-slate-900">{key.code}</span>
                    <span
                      className={`text-[11px] font-bold ${
                        key.active ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {key.active ? '· Ativa' : '· Revogada'}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      · Usos: {key.usedCount}/{key.maxUses === 0 ? 'Limite global' : key.maxUses}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">
                    {key.label}
                    {key.expiresAt
                      ? ` · Expira em ${new Date(key.expiresAt).toLocaleDateString('pt-BR')}`
                      : ' · Sem expiração'}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleCopy(key.id, key.code)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    {copiedId === key.id ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedId === key.id ? 'Copiada' : 'Copiar'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyItemId === key.id}
                    onClick={() => void handleToggleKey(key.id)}
                    className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      key.active
                        ? 'border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    }`}
                  >
                    {key.active ? <Ban className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                    <span>{key.active ? 'Revogar' : 'Reativar'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Registered Devices */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-slate-900">3. Celulares / Acessos Registrados</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Bloqueie um celular perdido/desligado ou remova-o para liberar a vaga imediatamente para outro técnico.
            </p>
          </div>
          <span className="font-mono text-xs font-bold text-slate-600">
            Disponíveis: {overview?.availableSeats ?? 0} vaga(s)
          </span>
        </div>

        {!overview || overview.devices.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500">
            Nenhum celular ativado ainda. Quando um técnico informar uma chave no APK, o aparelho aparecerá aqui.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200">
            {overview.devices.map((dev) => {
              const isActive = dev.status === 'active';
              return (
                <div
                  key={dev.id}
                  className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <Smartphone className="h-4 w-4 text-slate-500 shrink-0" />
                      <span className="font-bold text-slate-900">{dev.technicianName}</span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-700">{dev.deviceName}</span>
                      <span
                        className={`font-bold ${isActive ? 'text-emerald-700' : 'text-rose-700'}`}
                      >
                        · {isActive ? 'Ativo' : 'Bloqueado'}
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-slate-500">
                      ID: {dev.id} · Chave: {dev.keyCodeUsed} · APRs emitidas: {dev.aprsCount} · Último acesso:{' '}
                      {new Date(dev.lastSeenAt).toLocaleString('pt-BR')}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyItemId === dev.id}
                      onClick={() => void handleToggleDevice(dev.id)}
                      className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                        isActive
                          ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                          : 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                      }`}
                    >
                      {isActive ? <Ban className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                      <span>{isActive ? 'Bloquear' : 'Reativar'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyItemId === dev.id}
                      onClick={() => void handleDeleteDevice(dev.id)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remover</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Scheduled Backup & Full JSON Export */}
      <ScheduledBackupPanel
        adminToken={adminToken}
        refreshNonce={statsRefreshNonce}
        onAuthExpired={handleLogout}
      />

      {/* Mobile App Builder (Android APK & iOS) */}
      <MobileBuildPanel
        adminToken={adminToken}
        defaultServerUrl={effectiveCloudUrl}
        defaultOrgName={overview?.organizationName || orgNameInput}
        refreshNonce={statsRefreshNonce}
        onAuthExpired={handleLogout}
        externalDiagnosticReport={githubDiagnostic}
        externalRunningDiagnostic={runningGithubDiagnostic}
        externalDiagnosticError={githubDiagnosticError}
        onRunExternalDiagnostic={runGithubDiagnostic}
      />
    </div>
  );
};
