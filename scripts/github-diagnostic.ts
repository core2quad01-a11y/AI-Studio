import {fileURLToPath} from 'url';
import path from 'path';
import {getMobileBuildEnvConfig} from './mobile-build-service.ts';

const GITHUB_API_BASE = 'https://api.github.com';

export type DiagnosticStepStatus = 'ok' | 'warning' | 'error';

export interface GithubDiagnosticCheck {
  id: 'env' | 'token' | 'scopes' | 'repo' | 'actions_workflow';
  label: string;
  status: DiagnosticStepStatus;
  summary: string;
  hint?: string;
  httpStatus?: number | null;
}

export interface GithubBuildDiagnosticReport {
  overallStatus: DiagnosticStepStatus;
  summary: string;
  checkedAt: string;
  latencyMs: number;
  owner: string;
  repo: string;
  workflowId: string;
  defaultRef: string;
  authenticatedUser: string | null;
  tokenType: 'classic' | 'fine-grained' | 'oauth' | 'unknown' | 'missing';
  tokenExpiration: string | null;
  detectedScopes: string[];
  missingScopes: string[];
  repoPushAllowed: boolean;
  actionsEnabled: boolean | null;
  workflowFound: boolean;
  canSyncRepo: boolean;
  canDispatchWorkflow: boolean;
  checks: GithubDiagnosticCheck[];
}

function cleanEnvValue(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function detectTokenType(token: string): GithubBuildDiagnosticReport['tokenType'] {
  if (!token) return 'missing';
  if (token.startsWith('github_pat_')) return 'fine-grained';
  if (token.startsWith('ghp_')) return 'classic';
  if (token.startsWith('gho_') || token.startsWith('ghu_')) return 'oauth';
  return 'unknown';
}

function buildHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'APR-Digital-Pro-Telecom-Diagnostic',
  };
}

function parseGithubMessage(rawBody: string): string {
  try {
    const parsed = JSON.parse(rawBody) as {message?: string};
    if (parsed.message) return parsed.message;
  } catch {
    // Plain text
  }
  return rawBody.trim().slice(0, 140);
}

export async function runGithubBuildDiagnostics(): Promise<GithubBuildDiagnosticReport> {
  const startedAt = Date.now();
  const cfg = getMobileBuildEnvConfig();
  const token = cleanEnvValue(process.env.GITHUB_TOKEN);
  const tokenType = detectTokenType(token);
  const checks: GithubDiagnosticCheck[] = [];

  let authenticatedUser: string | null = null;
  let tokenExpiration: string | null = null;
  let detectedScopes: string[] = [];
  let missingScopes: string[] = [];
  let repoPushAllowed = false;
  let actionsEnabled: boolean | null = null;
  let workflowFound = false;

  // 1. Validate server env secrets presence & format
  if (!cfg.configured) {
    checks.push({
      id: 'env',
      label: 'Variáveis de ambiente (Secrets)',
      status: 'error',
      summary: `Variáveis ausentes ou inválidas: ${cfg.missingVars.join(', ')}.`,
      hint: 'Abra Settings → Secrets no AI Studio e cadastre GITHUB_TOKEN, GITHUB_REPO_OWNER e GITHUB_REPO_NAME.',
    });
    return {
      overallStatus: 'error',
      summary: `Faltam Secrets obrigatórios (${cfg.missingVars.join(', ')}) para conectar ao GitHub.`,
      checkedAt: new Date().toISOString(),
      latencyMs: Date.now() - startedAt,
      owner: cfg.owner,
      repo: cfg.repo,
      workflowId: cfg.workflowId,
      defaultRef: cfg.defaultRef,
      authenticatedUser,
      tokenType,
      tokenExpiration,
      detectedScopes,
      missingScopes,
      repoPushAllowed,
      actionsEnabled,
      workflowFound,
      canSyncRepo: false,
      canDispatchWorkflow: false,
      checks,
    };
  }

  checks.push({
    id: 'env',
    label: 'Variáveis de ambiente (Secrets)',
    status: 'ok',
    summary: `Configuradas para ${cfg.owner}/${cfg.repo} (branch ${cfg.defaultRef} · workflow ${cfg.workflowId}).`,
  });

  const headers = buildHeaders(token);

  // 2. Connectivity & Token validity + Expiration + Scopes via GET /user
  let tokenValid = false;
  try {
    const userResp = await fetch(`${GITHUB_API_BASE}/user`, {headers});
    const expirationHeader = userResp.headers.get('github-authentication-token-expiration');
    if (expirationHeader) {
      tokenExpiration = expirationHeader.trim();
    }
    const scopesHeader = userResp.headers.get('x-oauth-scopes');
    if (scopesHeader !== null) {
      detectedScopes = scopesHeader
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }

    if (userResp.status === 401) {
      const msg = parseGithubMessage(await userResp.text().catch(() => ''));
      checks.push({
        id: 'token',
        label: 'Conectividade e validade do Token',
        status: 'error',
        httpStatus: 401,
        summary: `Token GitHub inválido, revogado ou expirado (HTTP 401${msg ? `: ${msg}` : ''}).`,
        hint: 'Gere um novo Token (classic) no GitHub marcando "repo" e "workflow" e atualize GITHUB_TOKEN em Settings → Secrets.',
      });
      return {
        overallStatus: 'error',
        summary: 'O GITHUB_TOKEN está expirado ou inválido (HTTP 401). Gere um novo token e atualize nos Secrets.',
        checkedAt: new Date().toISOString(),
        latencyMs: Date.now() - startedAt,
        owner: cfg.owner,
        repo: cfg.repo,
        workflowId: cfg.workflowId,
        defaultRef: cfg.defaultRef,
        authenticatedUser,
        tokenType,
        tokenExpiration,
        detectedScopes,
        missingScopes: ['repo', 'workflow'],
        repoPushAllowed,
        actionsEnabled,
        workflowFound,
        canSyncRepo: false,
        canDispatchWorkflow: false,
        checks,
      };
    }

    if (userResp.status === 403) {
      // Fine-grained PATs without account-level "User" permission can receive 403 on /user even when valid for a specific repo!
      if (tokenType === 'fine-grained') {
        tokenValid = true;
        checks.push({
          id: 'token',
          label: 'Conectividade e validade do Token',
          status: 'ok',
          httpStatus: 403,
          summary: 'API do GitHub acessível (Token Fine-grained detectado; permissões serão validadas diretamente no repositório).',
        });
      } else {
        const msg = parseGithubMessage(await userResp.text().catch(() => ''));
        checks.push({
          id: 'token',
          label: 'Conectividade e validade do Token',
          status: 'error',
          httpStatus: 403,
          summary: `API do GitHub recusou o token (HTTP 403${msg ? `: ${msg}` : ''}).`,
          hint: 'Verifique se o limite de requisições não foi excedido ou se o token possui permissões ativas.',
        });
      }
    } else if (userResp.ok) {
      tokenValid = true;
      const userData = (await userResp.json().catch(() => ({}))) as {login?: string};
      authenticatedUser = userData.login || null;
      const expNote = tokenExpiration ? ` · Expira em ${tokenExpiration}` : '';
      checks.push({
        id: 'token',
        label: 'Conectividade e validade do Token',
        status: 'ok',
        httpStatus: 200,
        summary: `Conectado à API do GitHub como @${authenticatedUser || 'autenticado'} (${
          tokenType === 'classic'
            ? 'Token Classic'
            : tokenType === 'fine-grained'
              ? 'Token Fine-grained'
              : 'Token válido'
        }${expNote}).`,
      });
    } else {
      const msg = parseGithubMessage(await userResp.text().catch(() => ''));
      checks.push({
        id: 'token',
        label: 'Conectividade e validade do Token',
        status: 'error',
        httpStatus: userResp.status,
        summary: `Resposta inesperada da API do GitHub (HTTP ${userResp.status}${msg ? `: ${msg}` : ''}).`,
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Falha de rede';
    checks.push({
      id: 'token',
      label: 'Conectividade e validade do Token',
      status: 'error',
      httpStatus: null,
      summary: `Não foi possível alcançar https://api.github.com: ${msg}.`,
      hint: 'Verifique a conexão de saída do servidor para api.github.com.',
    });
    return {
      overallStatus: 'error',
      summary: `Sem conectividade com a API do GitHub (${msg}).`,
      checkedAt: new Date().toISOString(),
      latencyMs: Date.now() - startedAt,
      owner: cfg.owner,
      repo: cfg.repo,
      workflowId: cfg.workflowId,
      defaultRef: cfg.defaultRef,
      authenticatedUser,
      tokenType,
      tokenExpiration,
      detectedScopes,
      missingScopes,
      repoPushAllowed,
      actionsEnabled,
      workflowFound,
      canSyncRepo: false,
      canDispatchWorkflow: false,
      checks,
    };
  }

  // 3. Validate OAuth Scopes (for Classic tokens)
  let classicScopesOk = true;
  if (tokenType === 'classic' || detectedScopes.length > 0) {
    const hasRepo = detectedScopes.includes('repo');
    const hasWorkflow = detectedScopes.includes('workflow');
    if (!hasRepo) missingScopes.push('repo');
    if (!hasWorkflow) missingScopes.push('workflow');

    if (missingScopes.length > 0) {
      classicScopesOk = false;
      checks.push({
        id: 'scopes',
        label: 'Escopos de permissão (Scopes)',
        status: 'error',
        summary: `Token sem escopos obrigatórios: faltam [${missingScopes.join(', ')}]. Detectados: ${
          detectedScopes.length > 0 ? detectedScopes.join(', ') : 'nenhum'
        }.`,
        hint: 'No GitHub → Settings → Developer settings → Personal access tokens → Tokens (classic), gere um novo token marcando "repo" e "workflow" e atualize GITHUB_TOKEN em Settings → Secrets.',
      });
    } else {
      checks.push({
        id: 'scopes',
        label: 'Escopos de permissão (Scopes)',
        status: 'ok',
        summary: `Escopos necessários presentes: ${detectedScopes.join(', ')} (repo + workflow confirmados).`,
      });
    }
  } else if (tokenType === 'fine-grained') {
    checks.push({
      id: 'scopes',
      label: 'Escopos de permissão (Fine-grained)',
      status: 'warning',
      summary:
        'Token Fine-grained não expõe lista textual de scopes no cabeçalho; as permissões serão testadas diretamente no repositório e em Actions abaixo.',
      hint: 'Se o teste de Actions ou envio falhar com 403, garanta Actions (Read and write), Contents (Read and write) e Workflows (Read and write) — ou use um Token Classic com "repo" e "workflow".',
    });
  } else {
    checks.push({
      id: 'scopes',
      label: 'Escopos de permissão (Scopes)',
      status: 'warning',
      summary: 'Nenhum cabeçalho X-OAuth-Scopes retornado; validando acesso diretamente no repositório.',
    });
  }

  // 4. Validate Repository existence, Owner/Name match, and Push permission
  const repoBase = `${GITHUB_API_BASE}/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`;
  let repoAccessible = false;
  try {
    const repoResp = await fetch(repoBase, {headers});
    if (repoResp.status === 404) {
      checks.push({
        id: 'repo',
        label: 'Repositório (Owner / Nome)',
        status: 'error',
        httpStatus: 404,
        summary: `Repositório "${cfg.owner}/${cfg.repo}" não encontrado ou sem acesso para este token (HTTP 404).`,
        hint: 'Confira se GITHUB_REPO_OWNER e GITHUB_REPO_NAME estão escritos exatamente como na URL do GitHub e se o token tem acesso a esse repositório.',
      });
    } else if (repoResp.status === 401 || repoResp.status === 403) {
      const msg = parseGithubMessage(await repoResp.text().catch(() => ''));
      checks.push({
        id: 'repo',
        label: 'Repositório (Owner / Nome)',
        status: 'error',
        httpStatus: repoResp.status,
        summary: `Acesso negado ao repositório "${cfg.owner}/${cfg.repo}" (HTTP ${repoResp.status}${msg ? `: ${msg}` : ''}).`,
        hint: 'O token atual não tem acesso a este repositório. Selecione o repositório no token ou gere um Token Classic com "repo" e "workflow".',
      });
    } else if (repoResp.ok) {
      repoAccessible = true;
      const repoData = (await repoResp.json()) as {
        full_name?: string;
        private?: boolean;
        default_branch?: string;
        permissions?: {admin?: boolean; push?: boolean; pull?: boolean};
      };
      repoPushAllowed = Boolean(repoData.permissions?.push || repoData.permissions?.admin);
      if (!repoPushAllowed) {
        checks.push({
          id: 'repo',
          label: 'Repositório (Owner / Nome)',
          status: 'error',
          httpStatus: 200,
          summary: `Repositório "${repoData.full_name || `${cfg.owner}/${cfg.repo}`}" encontrado, mas o token tem apenas leitura (sem permissão de push/escrita).`,
          hint: 'Conceda permissão de escrita ("repo" no Token Classic ou Contents/Actions: Read and write no Fine-grained).',
        });
      } else {
        // Also check whether the repository is currently empty (0 commits)
        const targetBranch = repoData.default_branch || cfg.defaultRef || 'main';
        let isEmptyRepo = false;
        try {
          const refProbe = await fetch(
            `${repoBase}/git/ref/heads/${encodeURIComponent(targetBranch)}`,
            {headers},
          );
          if (refProbe.status === 409) {
            isEmptyRepo = true;
          }
        } catch {
          // Ignore probe network hiccup
        }

        checks.push({
          id: 'repo',
          label: 'Repositório (Owner / Nome)',
          status: isEmptyRepo ? 'warning' : 'ok',
          httpStatus: 200,
          summary: isEmptyRepo
            ? `Repositório "${repoData.full_name || `${cfg.owner}/${cfg.repo}`}" encontrado, mas ainda está VAZIO (nenhum arquivo enviado ainda).`
            : `Repositório "${repoData.full_name || `${cfg.owner}/${cfg.repo}`}" acessível (${
                repoData.private ? 'privado' : 'público'
              } · branch padrão: ${targetBranch}).`,
          hint: isEmptyRepo
            ? 'Clique em "1. Enviar Código ao GitHub Agora". Se der erro 403 com Token Fine-grained, gere um Token Classic com "repo" e "workflow" pelo link abaixo e cole em GITHUB_TOKEN.'
            : undefined,
        });
      }
    } else {
      const msg = parseGithubMessage(await repoResp.text().catch(() => ''));
      checks.push({
        id: 'repo',
        label: 'Repositório (Owner / Nome)',
        status: 'error',
        httpStatus: repoResp.status,
        summary: `Erro ao consultar repositório (HTTP ${repoResp.status}${msg ? `: ${msg}` : ''}).`,
      });
    }
  } catch (err) {
    checks.push({
      id: 'repo',
      label: 'Repositório (Owner / Nome)',
      status: 'error',
      httpStatus: null,
      summary: `Erro de rede ao consultar repositório: ${err instanceof Error ? err.message : 'desconhecido'}.`,
    });
  }

  // 5. Validate GitHub Actions permissions & workflow presence
  let actionsWriteProbeDenied = false;
  if (repoAccessible) {
    try {
      // Check if Actions is enabled on the repository
      const actionsPermResp = await fetch(`${repoBase}/actions/permissions`, {headers});
      if (actionsPermResp.ok) {
        const permJson = (await actionsPermResp.json().catch(() => ({}))) as {enabled?: boolean};
        actionsEnabled = permJson.enabled !== false;
      } else if (actionsPermResp.status === 403) {
        // Note: GET /actions/permissions requires admin or Administration: read on fine-grained tokens,
        // so 403 here alone doesn't prove Actions is disabled — check workflows endpoint directly next.
        actionsEnabled = null;
      }

      // Check workflows list & specifically target workflow
      const wfUrl = `${repoBase}/actions/workflows/${encodeURIComponent(cfg.workflowId)}`;
      const wfResp = await fetch(wfUrl, {headers});

      if (wfResp.status === 401 || wfResp.status === 403) {
        actionsWriteProbeDenied = true;
        const msg = parseGithubMessage(await wfResp.text().catch(() => ''));
        checks.push({
          id: 'actions_workflow',
          label: `GitHub Actions e Workflow (${cfg.workflowId})`,
          status: 'error',
          httpStatus: wfResp.status,
          summary: `Token sem permissão para acessar GitHub Actions (HTTP ${wfResp.status}${msg ? `: ${msg}` : ''}).`,
          hint: 'Habilite Actions: Read and write (Fine-grained) ou gere um Token Classic com "repo" e "workflow".',
        });
      } else if (wfResp.status === 404) {
        workflowFound = false;
        checks.push({
          id: 'actions_workflow',
          label: `GitHub Actions e Workflow (${cfg.workflowId})`,
          status: 'warning',
          httpStatus: 404,
          summary:
            actionsEnabled === false
              ? 'GitHub Actions está desativado nas configurações deste repositório.'
              : `O arquivo .github/workflows/${cfg.workflowId} ainda não foi enviado para ${cfg.owner}/${cfg.repo}.`,
          hint:
            actionsEnabled === false
              ? 'Abra o repositório no GitHub → Settings → Actions → General e ative "Allow all actions".'
              : 'Clique no botão "1. Enviar Código ao GitHub" para enviar automaticamente o projeto e o arquivo mobile-build.yml.',
        });
      } else if (wfResp.ok) {
        const wfData = (await wfResp.json().catch(() => ({}))) as {state?: string; path?: string; name?: string};
        workflowFound = true;
        const isActive = wfData.state === 'active';
        if (!isActive) {
          checks.push({
            id: 'actions_workflow',
            label: `GitHub Actions e Workflow (${cfg.workflowId})`,
            status: 'warning',
            httpStatus: 200,
            summary: `Workflow encontrado (${wfData.path || cfg.workflowId}), porém está com estado "${wfData.state || 'inativo'}".`,
            hint: 'Abra a aba Actions no GitHub e habilite o workflow para permitir disparos.',
          });
        } else {
          checks.push({
            id: 'actions_workflow',
            label: `GitHub Actions e Workflow (${cfg.workflowId})`,
            status: 'ok',
            httpStatus: 200,
            summary: `Workflow "${wfData.name || cfg.workflowId}" ativo e pronto para disparo em ${cfg.owner}/${cfg.repo}.`,
          });
        }
      } else {
        const msg = parseGithubMessage(await wfResp.text().catch(() => ''));
        checks.push({
          id: 'actions_workflow',
          label: `GitHub Actions e Workflow (${cfg.workflowId})`,
          status: 'error',
          httpStatus: wfResp.status,
          summary: `Erro ao consultar workflow no GitHub Actions (HTTP ${wfResp.status}${msg ? `: ${msg}` : ''}).`,
        });
      }
    } catch (err) {
      checks.push({
        id: 'actions_workflow',
        label: `GitHub Actions e Workflow (${cfg.workflowId})`,
        status: 'error',
        httpStatus: null,
        summary: `Falha de rede ao consultar Actions: ${err instanceof Error ? err.message : 'desconhecido'}.`,
      });
    }
  } else {
    checks.push({
      id: 'actions_workflow',
      label: `GitHub Actions e Workflow (${cfg.workflowId})`,
      status: 'warning',
      summary: 'Verificação ignorada porque o repositório ainda não pôde ser acessado.',
    });
  }

  const canSyncRepo = tokenValid && classicScopesOk && repoAccessible && repoPushAllowed;
  const canDispatchWorkflow =
    canSyncRepo && !actionsWriteProbeDenied && workflowFound && actionsEnabled !== false;

  // If Fine-grained PAT passed all live endpoint checks (repo push + Actions + workflow),
  // upgrade the informational scopes warning to ok so valid Fine-grained tokens show "Configuração OK".
  if (tokenType === 'fine-grained' && canDispatchWorkflow) {
    const scopeCheck = checks.find((c) => c.id === 'scopes');
    if (scopeCheck) {
      scopeCheck.status = 'ok';
      scopeCheck.summary =
        'Token Fine-grained validado com sucesso nos endpoints de Repositório, Push e GitHub Actions.';
      delete scopeCheck.hint;
    }
  }

  const hasError = checks.some((c) => c.status === 'error');
  const hasWarning = checks.some((c) => c.status === 'warning');
  const overallStatus: DiagnosticStepStatus = hasError ? 'error' : hasWarning ? 'warning' : 'ok';

  let summary =
    'Configuração OK — Conectividade com GitHub, credenciais, escopos e workflow validados para disparar Actions.';
  if (hasError) {
    const firstErr = checks.find((c) => c.status === 'error');
    summary = firstErr?.summary || 'Foram encontrados erros na configuração ou nas permissões do GitHub.';
  } else if (!workflowFound) {
    summary =
      'Token e repositório validados! Falta apenas enviar o código e o arquivo mobile-build.yml para o GitHub.';
  } else if (hasWarning) {
    const firstWarn = checks.find((c) => c.status === 'warning');
    summary = firstWarn?.summary || 'Conectado com avisos — confira os detalhes abaixo.';
  }

  return {
    overallStatus,
    summary,
    checkedAt: new Date().toISOString(),
    latencyMs: Date.now() - startedAt,
    owner: cfg.owner,
    repo: cfg.repo,
    workflowId: cfg.workflowId,
    defaultRef: cfg.defaultRef,
    authenticatedUser,
    tokenType,
    tokenExpiration,
    detectedScopes,
    missingScopes,
    repoPushAllowed,
    actionsEnabled,
    workflowFound,
    canSyncRepo,
    canDispatchWorkflow,
    checks,
  };
}

// Allow running directly from terminal: `npx tsx scripts/github-diagnostic.ts`
const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  void import('dotenv')
    .then((m) => m.default.config())
    .then(() => runGithubBuildDiagnostics())
    .then((report) => {
      console.log('\n=== Diagnóstico GitHub Actions (APR Digital Pro) ===');
      console.log(`Status Geral : ${report.overallStatus.toUpperCase()} (${report.latencyMs}ms)`);
      console.log(`Resumo       : ${report.summary}`);
      console.log(`Repositório  : ${report.owner || '-'}/${report.repo || '-'}`);
      console.log(`Usuário      : ${report.authenticatedUser || '(não informado)'}`);
      console.log(`Tipo Token   : ${report.tokenType}`);
      console.log(`Scopes       : ${report.detectedScopes.join(', ') || '(não expostos / nenhum)'}`);
      if (report.missingScopes.length > 0) {
        console.log(`Faltando     : ${report.missingScopes.join(', ')}`);
      }
      console.log('\nEtapas:');
      for (const c of report.checks) {
        console.log(`  [${c.status.toUpperCase()}] ${c.label}: ${c.summary}`);
        if (c.hint) console.log(`         -> ${c.hint}`);
      }
      console.log('');
      if (report.overallStatus === 'error') {
        process.exitCode = 1;
      }
    })
    .catch((err) => {
      console.error('[DIAGNOSTICO GITHUB ERRO]', err);
      process.exitCode = 1;
    });
}
