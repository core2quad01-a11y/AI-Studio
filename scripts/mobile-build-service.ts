import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

export type MobileBuildPlatform = 'android' | 'ios' | 'both';

export interface MobileBuildArtifact {
  id: number;
  name: string;
  sizeInBytes: number;
  expired: boolean;
  createdAt: string;
}

export interface MobileBuildRun {
  id: number;
  runNumber: number;
  name: string;
  status: string;
  conclusion: string | null;
  headBranch: string;
  createdAt: string;
  updatedAt: string;
  htmlUrl: string;
  artifacts: MobileBuildArtifact[];
}

export interface MobileBuildEnvConfig {
  configured: boolean;
  owner: string;
  repo: string;
  workflowId: string;
  defaultRef: string;
  missingVars: string[];
  workflowFileExists: boolean;
  localAndroidProjectExists: boolean;
}

const GITHUB_API_BASE = 'https://api.github.com';
const SAFE_SEGMENT = /^[A-Za-z0-9_.-]{1,100}$/;
const SAFE_REF = /^[A-Za-z0-9._/-]{1,80}$/;
const SAFE_APP_ID = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/i;
const SAFE_NUMERIC_ID = /^\d{1,20}$/;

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

function extractOwnerRepoFromUrl(candidate: string): {owner?: string; repo?: string} {
  if (!candidate.includes('github.com/')) return {};
  try {
    const normalized = candidate.startsWith('http') ? candidate : `https://${candidate}`;
    const u = new URL(normalized);
    if (u.hostname.toLowerCase() !== 'github.com' && u.hostname.toLowerCase() !== 'www.github.com') {
      return {};
    }
    const segments = u.pathname
      .replace(/^\/+|\/+$/g, '')
      .split('/')
      .filter(Boolean);
    if (segments.length >= 2) {
      return {
        owner: segments[0],
        repo: segments[1].replace(/\.git$/i, ''),
      };
    }
  } catch {
    // Ignore malformed URL
  }
  return {};
}

function getGithubToken(): string {
  return cleanEnvValue(process.env.GITHUB_TOKEN);
}

export function getMobileBuildEnvConfig(): MobileBuildEnvConfig {
  const token = getGithubToken();
  let owner = cleanEnvValue(process.env.GITHUB_REPO_OWNER);
  let repo = cleanEnvValue(process.env.GITHUB_REPO_NAME);

  // Gracefully support users who pasted a full GitHub repo URL or "owner/repo"
  const fromOwnerUrl = extractOwnerRepoFromUrl(owner);
  const fromRepoUrl = extractOwnerRepoFromUrl(repo);
  if (fromOwnerUrl.owner) owner = fromOwnerUrl.owner;
  if (!repo && fromOwnerUrl.repo) repo = fromOwnerUrl.repo;
  if (fromRepoUrl.repo) repo = fromRepoUrl.repo;
  if (!owner && fromRepoUrl.owner) owner = fromRepoUrl.owner;

  if (owner.includes('/') && !repo) {
    const parts = owner.split('/').filter(Boolean);
    if (parts.length === 2) {
      owner = parts[0];
      repo = parts[1];
    }
  }
  if (repo.includes('/')) {
    const parts = repo.split('/').filter(Boolean);
    if (parts.length === 2) {
      if (!owner) owner = parts[0];
      repo = parts[1];
    }
  }

  owner = owner.replace(/^@/, '').replace(/^\/+|\/+$/g, '');
  repo = repo.replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');

  const rawWorkflow = cleanEnvValue(process.env.GITHUB_WORKFLOW_ID) || 'mobile-build.yml';
  const normalizedWorkflow = rawWorkflow.includes('/') ? path.basename(rawWorkflow) : rawWorkflow;
  const workflowId = SAFE_SEGMENT.test(normalizedWorkflow) ? normalizedWorkflow : 'mobile-build.yml';

  const rawRef = cleanEnvValue(process.env.GITHUB_DEFAULT_REF) || 'main';
  const defaultRef =
    SAFE_REF.test(rawRef) && !rawRef.includes('..') && !rawRef.startsWith('/') ? rawRef : 'main';

  const missingVars: string[] = [];
  if (!token) missingVars.push('GITHUB_TOKEN');
  if (!owner || !SAFE_SEGMENT.test(owner)) missingVars.push('GITHUB_REPO_OWNER');
  if (!repo || !SAFE_SEGMENT.test(repo)) missingVars.push('GITHUB_REPO_NAME');

  const workflowFileExists = fs.existsSync(
    path.resolve(ROOT_DIR, '.github', 'workflows', 'mobile-build.yml'),
  );
  const localAndroidProjectExists = fs.existsSync(path.resolve(ROOT_DIR, 'android', 'gradlew'));

  return {
    configured: missingVars.length === 0,
    owner: SAFE_SEGMENT.test(owner) ? owner : '',
    repo: SAFE_SEGMENT.test(repo) ? repo : '',
    workflowId,
    defaultRef,
    missingVars,
    workflowFileExists,
    localAndroidProjectExists,
  };
}

function buildGithubHeaders(): Record<string, string> {
  return {
    Authorization: `Bearer ${getGithubToken()}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'APR-Digital-Pro-Telecom-Builder',
  };
}

export function validateDispatchInput(raw: Record<string, unknown>, fallbackRef: string):
  | {
      ok: true;
      platform: MobileBuildPlatform;
      serverUrl: string;
      requireActivation: boolean;
      appName: string;
      appId: string;
      ref: string;
    }
  | {ok: false; error: string} {
  const platformRaw = String(raw.platform || 'android').trim().toLowerCase();
  if (platformRaw !== 'android' && platformRaw !== 'ios' && platformRaw !== 'both') {
    return {ok: false, error: 'Plataforma inválida. Escolha android, ios ou both.'};
  }

  const serverUrlRaw = String(raw.serverUrl || '').trim().replace(/\/+$/, '');
  if (!serverUrlRaw) {
    return {ok: false, error: 'Informe a URL HTTPS do servidor em nuvem.'};
  }
  let normalizedServerUrl = '';
  try {
    const parsed = new URL(serverUrlRaw);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (!isHttps && !isLocalHttp) {
      return {ok: false, error: 'A URL do servidor deve usar https:// (ou http://localhost para teste).'};
    }
    normalizedServerUrl = parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return {ok: false, error: 'URL do servidor em nuvem inválida.'};
  }

  const requireActivation = raw.requireActivation !== false && raw.requireActivation !== 'false';
  const appName = String(raw.appName || 'APR Digital Pro')
    .replace(/[\r\n\t"\\]/g, ' ')
    .trim()
    .slice(0, 60);
  if (!appName) {
    return {ok: false, error: 'Informe o nome do aplicativo.'};
  }

  const appId = String(raw.appId || 'br.com.infolic.aprdigital').trim();
  if (!SAFE_APP_ID.test(appId) || appId.length > 80) {
    return {ok: false, error: 'App ID inválido. Use formato reverso como br.com.empresa.aprdigital.'};
  }

  const ref = String(raw.ref || fallbackRef || 'main').trim();
  if (!SAFE_REF.test(ref) || ref.includes('..') || ref.startsWith('/')) {
    return {ok: false, error: 'Branch/ref Git inválida.'};
  }

  return {
    ok: true,
    platform: platformRaw,
    serverUrl: normalizedServerUrl,
    requireActivation,
    appName,
    appId,
    ref,
  };
}

export async function fetchRunArtifacts(
  cfg: MobileBuildEnvConfig,
  runId: string,
): Promise<MobileBuildArtifact[]> {
  if (!cfg.configured || !SAFE_NUMERIC_ID.test(runId)) {
    return [];
  }
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(
    cfg.repo,
  )}/actions/runs/${encodeURIComponent(runId)}/artifacts?per_page=10`;
  const resp = await fetch(url, {headers: buildGithubHeaders()});
  if (!resp.ok) return [];
  const data = (await resp.json()) as {
    artifacts?: Array<{
      id?: number;
      name?: string;
      size_in_bytes?: number;
      expired?: boolean;
      created_at?: string;
    }>;
  };
  return (data.artifacts || [])
    .filter((a) => typeof a.id === 'number' && typeof a.name === 'string')
    .map((a) => ({
      id: a.id as number,
      name: a.name as string,
      sizeInBytes: Number(a.size_in_bytes || 0),
      expired: Boolean(a.expired),
      createdAt: String(a.created_at || ''),
    }));
}

export async function fetchRecentWorkflowRuns(
  cfg: MobileBuildEnvConfig,
): Promise<{runs: MobileBuildRun[]; apiError?: string}> {
  if (!cfg.configured) {
    return {runs: []};
  }
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(
    cfg.repo,
  )}/actions/workflows/${encodeURIComponent(cfg.workflowId)}/runs?per_page=8`;

  const resp = await fetch(url, {headers: buildGithubHeaders()});
  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    const hint =
      resp.status === 404
        ? `Workflow "${cfg.workflowId}" não encontrado em ${cfg.owner}/${cfg.repo}. Faça push do arquivo .github/workflows/mobile-build.yml para o repositório.`
        : resp.status === 401 || resp.status === 403
          ? 'GITHUB_TOKEN sem permissão de Actions (necessário escopo Actions: Read & Write).'
          : `GitHub API retornou HTTP ${resp.status}${text ? `: ${text.slice(0, 140)}` : ''}`;
    return {runs: [], apiError: hint};
  }

  const data = (await resp.json()) as {
    workflow_runs?: Array<{
      id: number;
      run_number: number;
      name?: string;
      status?: string;
      conclusion?: string | null;
      head_branch?: string;
      created_at?: string;
      updated_at?: string;
      html_url?: string;
    }>;
  };

  const rawRuns = Array.isArray(data.workflow_runs) ? data.workflow_runs.slice(0, 8) : [];
  const runsWithArtifacts = await Promise.all(
    rawRuns.map(async (run) => {
      const artifacts =
        run.status === 'completed' && run.conclusion === 'success'
          ? await fetchRunArtifacts(cfg, String(run.id))
          : [];
      return {
        id: run.id,
        runNumber: run.run_number,
        name: run.name || 'Build Mobile',
        status: run.status || 'queued',
        conclusion: run.conclusion ?? null,
        headBranch: run.head_branch || cfg.defaultRef,
        createdAt: run.created_at || '',
        updatedAt: run.updated_at || '',
        htmlUrl:
          typeof run.html_url === 'string' && run.html_url.startsWith('https://github.com/')
            ? run.html_url
            : '',
        artifacts,
      };
    }),
  );

  return {runs: runsWithArtifacts};
}

export async function dispatchMobileBuildWorkflow(
  cfg: MobileBuildEnvConfig,
  input: {
    platform: MobileBuildPlatform;
    serverUrl: string;
    requireActivation: boolean;
    appName: string;
    appId: string;
    ref: string;
  },
): Promise<{ok: true} | {ok: false; statusCode: number; error: string}> {
  if (!cfg.configured) {
    return {
      ok: false,
      statusCode: 503,
      error: `Configure ${cfg.missingVars.join(', ')} em Settings -> Secrets para disparar builds em nuvem.`,
    };
  }

  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(
    cfg.repo,
  )}/actions/workflows/${encodeURIComponent(cfg.workflowId)}/dispatches`;

  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      ...buildGithubHeaders(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ref: input.ref,
      inputs: {
        platform: input.platform,
        server_url: input.serverUrl,
        require_activation: input.requireActivation ? 'true' : 'false',
        app_name: input.appName,
        app_id: input.appId,
      },
    }),
  });

  if (resp.status === 204 || resp.ok) {
    return {ok: true};
  }

  const errBody = await resp.text().catch(() => '');
  let githubMsg = '';
  try {
    const parsedErr = JSON.parse(errBody) as {message?: string};
    if (parsedErr.message) githubMsg = parsedErr.message;
  } catch {
    githubMsg = errBody.slice(0, 140);
  }
  return {
    ok: false,
    statusCode: resp.status,
    error:
      resp.status === 404
        ? `Workflow "${cfg.workflowId}" não encontrado na branch "${input.ref}" de ${cfg.owner}/${cfg.repo}. Clique primeiro no botão "1. Enviar Código ao GitHub" acima para subir o projeto e o workflow.`
        : resp.status === 401 || resp.status === 403
          ? `O GitHub recusou o seu GITHUB_TOKEN (HTTP ${resp.status}${githubMsg ? `: ${githubMsg}` : ''}). No GitHub, gere um Token (classic) marcando "repo" e "workflow", salve esse novo token em Settings → Secrets (GITHUB_TOKEN) e tente novamente.`
          : `GitHub Actions retornou HTTP ${resp.status}${githubMsg ? `: ${githubMsg}` : ''}.`,
  };
}

function isAllowedArtifactRedirectUrl(location: string): boolean {
  try {
    const u = new URL(location);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return (
      host === 'github.com' ||
      host.endsWith('.github.com') ||
      host.endsWith('.githubusercontent.com') ||
      host.endsWith('.blob.core.windows.net')
    );
  } catch {
    return false;
  }
}

export async function fetchArtifactArchiveBuffer(
  cfg: MobileBuildEnvConfig,
  artifactId: string,
): Promise<
  | {ok: true; buffer: Buffer; fileName: string}
  | {ok: false; statusCode: number; error: string}
> {
  if (!cfg.configured) {
    return {ok: false, statusCode: 503, error: 'Integração GitHub Actions não configurada.'};
  }
  if (!SAFE_NUMERIC_ID.test(artifactId)) {
    return {ok: false, statusCode: 400, error: 'Identificador de artefato inválido.'};
  }

  const apiUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(
    cfg.repo,
  )}/actions/artifacts/${encodeURIComponent(artifactId)}/zip`;

  // Manual redirect so the GitHub Bearer token is never forwarded to external blob storage
  const firstResp = await fetch(apiUrl, {
    headers: buildGithubHeaders(),
    redirect: 'manual',
  });

  if (firstResp.status === 302 || firstResp.status === 301 || firstResp.status === 307) {
    const location = firstResp.headers.get('location') || '';
    if (!isAllowedArtifactRedirectUrl(location)) {
      return {ok: false, statusCode: 502, error: 'URL de download do artefato não autorizada.'};
    }
    const blobResp = await fetch(location);
    if (!blobResp.ok) {
      return {
        ok: false,
        statusCode: 502,
        error: `Falha ao baixar arquivo do artefato (HTTP ${blobResp.status}).`,
      };
    }
    const arrayBuf = await blobResp.arrayBuffer();
    return {
      ok: true,
      buffer: Buffer.from(arrayBuf),
      fileName: `apr-mobile-artifact-${artifactId}.zip`,
    };
  }

  if (!firstResp.ok) {
    return {
      ok: false,
      statusCode: firstResp.status === 404 || firstResp.status === 410 ? 404 : 502,
      error:
        firstResp.status === 410
          ? 'Este artefato expirou no GitHub Actions. Dispare um novo build.'
          : `Não foi possível baixar o artefato (HTTP ${firstResp.status}).`,
    };
  }

  const arrayBuf = await firstResp.arrayBuffer();
  return {
    ok: true,
    buffer: Buffer.from(arrayBuf),
    fileName: `apr-mobile-artifact-${artifactId}.zip`,
  };
}

export function generateMobileBuildKit(params: {
  serverUrl: string;
  requireActivation: boolean;
  appName: string;
  appId: string;
}) {
  const workflowPath = path.resolve(ROOT_DIR, '.github', 'workflows', 'mobile-build.yml');
  const workflowYaml = fs.existsSync(workflowPath) ? fs.readFileSync(workflowPath, 'utf8') : '';

  const capacitorConfigContent = [
    'const config = {',
    `  appId: ${JSON.stringify(params.appId)},`,
    `  appName: ${JSON.stringify(params.appName)},`,
    "  webDir: 'dist',",
    '  server: {',
    "    androidScheme: 'https',",
    '    cleartext: false,',
    '  },',
    '  android: {',
    '    allowMixedContent: false,',
    '  },',
    '};',
    '',
    'export default config;',
    '',
  ].join('\n');

  return {
    generatedAt: new Date().toISOString(),
    appName: params.appName,
    appId: params.appId,
    serverUrl: params.serverUrl,
    requireActivation: params.requireActivation,
    files: {
      'capacitor.config.ts': capacitorConfigContent,
      '.github/workflows/mobile-build.yml': workflowYaml,
    },
    commands: {
      androidLocal: [
        'npm install',
        'npm install @capacitor/core @capacitor/android && npm install -D @capacitor/cli',
        `npm run apk:build -- --server ${params.serverUrl}${params.requireActivation ? '' : ' --open-access'}`,
        'npx cap add android',
        'npx cap sync android',
        'npx cap open android',
      ],
      iosLocalMac: [
        'npm install',
        'npm install @capacitor/core @capacitor/ios && npm install -D @capacitor/cli',
        `VITE_API_BASE_URL=${params.serverUrl} VITE_REQUIRE_ACTIVATION=${params.requireActivation ? 'true' : 'false'} npm run build`,
        'npx cap add ios',
        'npx cap sync ios',
        'npx cap open ios',
      ],
      iosPwaNoStore: `Abra ${params.serverUrl} no Safari do iPhone -> Compartilhar -> Adicionar à Tela de Início.`,
    },
  };
}

const SYNC_ROOT_FILES = [
  '.env.example',
  '.gitignore',
  'MOBILE_BUILD_GUIDE.md',
  'capacitor.config.ts',
  'index.html',
  'metadata.json',
  'package.json',
  'package-lock.json',
  'server.ts',
  'tsconfig.json',
  'vite.config.ts',
];

const SYNC_ROOT_DIRS = ['.github', 'public', 'scripts', 'src'];
const BLOCKED_EXTENSIONS = ['.key', '.pem', '.p12', '.jks', '.keystore', '.tmp', '.log'];
const MAX_SYNC_FILES = 250;
const MAX_SYNC_FILE_BYTES = 5 * 1024 * 1024;

function isSafeRelativeRepoPath(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, '/');
  if (!normalized || normalized.startsWith('/') || normalized.includes('..')) return false;
  if (normalized === 'public/assets/aistudio' || normalized.startsWith('public/assets/aistudio/')) {
    return false;
  }
  const segments = normalized.split('/');
  // Block runtime persistence directory at repo root (`data/`), while allowing source modules under `src/data/`
  if (segments[0] === 'data') {
    return false;
  }
  for (const seg of segments) {
    if (!seg || seg === 'node_modules' || seg === 'dist' || seg === '.git' || seg === '.aistudio') {
      return false;
    }
    if (seg.startsWith('.env') && seg !== '.env.example') {
      return false;
    }
  }
  const lower = normalized.toLowerCase();
  if (BLOCKED_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    return false;
  }
  return true;
}

function collectAllowlistedProjectFiles(): Array<{repoPath: string; fullPath: string}> {
  const collected: Array<{repoPath: string; fullPath: string}> = [];

  for (const fileName of SYNC_ROOT_FILES) {
    const full = path.resolve(ROOT_DIR, fileName);
    if (!full.startsWith(ROOT_DIR + path.sep) || !fs.existsSync(full)) continue;
    const st = fs.lstatSync(full);
    if (st.isSymbolicLink() || !st.isFile() || st.size > MAX_SYNC_FILE_BYTES) continue;
    if (isSafeRelativeRepoPath(fileName)) {
      collected.push({repoPath: fileName, fullPath: full});
    }
  }

  const walkDir = (dirAbs: string, relPrefix: string) => {
    if (collected.length >= MAX_SYNC_FILES) return;
    if (!fs.existsSync(dirAbs)) return;
    const entries = fs.readdirSync(dirAbs, {withFileTypes: true});
    for (const entry of entries) {
      if (collected.length >= MAX_SYNC_FILES) return;
      const full = path.resolve(dirAbs, entry.name);
      if (!full.startsWith(ROOT_DIR + path.sep)) continue;
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) continue;
      const relPath = `${relPrefix}/${entry.name}`;
      if (!isSafeRelativeRepoPath(relPath)) continue;
      if (st.isDirectory()) {
        walkDir(full, relPath);
      } else if (st.isFile() && st.size <= MAX_SYNC_FILE_BYTES) {
        collected.push({repoPath: relPath, fullPath: full});
      }
    }
  };

  for (const dirName of SYNC_ROOT_DIRS) {
    const dirAbs = path.resolve(ROOT_DIR, dirName);
    if (dirAbs.startsWith(ROOT_DIR + path.sep) && fs.existsSync(dirAbs)) {
      walkDir(dirAbs, dirName);
    }
  }

  return collected;
}

const WORKFLOW_REPO_PATH = '.github/workflows/mobile-build.yml';

function computeGitBlobSha(content: Buffer): string {
  const header = Buffer.from(`blob ${content.length}\0`, 'utf8');
  return crypto.createHash('sha1').update(header).update(content).digest('hex');
}

function encodeRepoContentPath(repoPath: string): string {
  return repoPath
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

async function fetchExistingContentSha(
  repoBase: string,
  repoPath: string,
  branch: string,
): Promise<{sha: string | null; status: number}> {
  const encodedPath = encodeRepoContentPath(repoPath);
  const url = `${repoBase}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`;
  const resp = await fetch(url, {headers: buildGithubHeaders()});
  if (resp.status === 404 || resp.status === 409) {
    return {sha: null, status: resp.status};
  }
  if (!resp.ok) {
    return {sha: null, status: resp.status};
  }
  const data = (await resp.json().catch(() => ({}))) as {sha?: unknown};
  return {
    sha: typeof data.sha === 'string' && data.sha.trim() ? data.sha.trim() : null,
    status: resp.status,
  };
}

async function upsertGithubContentFile(params: {
  repoBase: string;
  repoPath: string;
  branch: string;
  contentBuffer: Buffer;
  commitMessage: string;
  jsonHeaders: Record<string, string>;
  knownSha?: string | null;
  forceFetchSha?: boolean;
}): Promise<
  | {ok: true; commitSha: string; fileSha: string; created: boolean}
  | {ok: false; statusCode: number; error: string}
> {
  const {repoBase, repoPath, branch, contentBuffer, commitMessage, jsonHeaders} = params;
  const encodedPath = encodeRepoContentPath(repoPath);
  const contentUrl = `${repoBase}/contents/${encodedPath}`;
  const contentBase64 = contentBuffer.toString('base64');

  let existingSha: string | null = params.knownSha ?? null;
  if (params.forceFetchSha || existingSha === undefined) {
    const lookedUp = await fetchExistingContentSha(repoBase, repoPath, branch);
    existingSha = lookedUp.sha;
  }

  const sendPut = async (shaToUse: string | null) => {
    const payload: Record<string, unknown> = {
      message: commitMessage,
      content: contentBase64,
      branch,
    };
    if (shaToUse) {
      payload.sha = shaToUse;
    }
    return fetch(contentUrl, {
      method: 'PUT',
      headers: jsonHeaders,
      body: JSON.stringify(payload),
    });
  };

  let putResp = await sendPut(existingSha);

  // Retry once on SHA mismatch / branch inconsistency (409 Conflict or 422 "sha wasn't supplied")
  if (putResp.status === 409 || putResp.status === 422) {
    const refreshed = await fetchExistingContentSha(repoBase, repoPath, branch);
    if (refreshed.sha !== existingSha) {
      existingSha = refreshed.sha;
      putResp = await sendPut(existingSha);
    }
  }

  if (!putResp.ok) {
    const errText = await putResp.text().catch(() => '');
    const isWorkflowFile = repoPath === WORKFLOW_REPO_PATH || repoPath.startsWith('.github/workflows/');
    const isPermissionError =
      putResp.status === 401 ||
      putResp.status === 403 ||
      (putResp.status === 404 && isWorkflowFile) ||
      errText.toLowerCase().includes('workflow');

    return {
      ok: false,
      statusCode: putResp.status >= 400 && putResp.status < 600 ? putResp.status : 502,
      error: isPermissionError
        ? isWorkflowFile
          ? 'O GitHub bloqueou a gravação de .github/workflows/mobile-build.yml via PUT porque o GITHUB_TOKEN precisa das permissões "repo" e "workflow" (Token Classic) ou "Contents + Workflows: Read and write" (Fine-grained). Atualize GITHUB_TOKEN em Settings -> Secrets.'
          : `GITHUB_TOKEN sem permissão para gravar "${repoPath}" (HTTP ${putResp.status}). Verifique os escopos "repo" e "workflow".`
        : `Erro ao gravar "${repoPath}" via PUT (HTTP ${putResp.status}): ${errText.slice(0, 160)}`,
    };
  }

  const putData = (await putResp.json().catch(() => ({}))) as {
    commit?: {sha?: string};
    content?: {sha?: string};
  };

  return {
    ok: true,
    commitSha: putData.commit?.sha || '',
    fileSha: putData.content?.sha || '',
    created: !existingSha,
  };
}

export async function syncProjectToGithubRepo(
  cfg: MobileBuildEnvConfig,
  requestedBranch?: string,
): Promise<
  | {ok: true; branch: string; commitSha: string; filesCount: number; workflowUpdated: boolean; repoUrl: string}
  | {ok: false; statusCode: number; error: string}
> {
  if (!cfg.configured) {
    return {
      ok: false,
      statusCode: 503,
      error: `Configure ${cfg.missingVars.join(', ')} em Settings -> Secrets antes de enviar o projeto para o GitHub.`,
    };
  }

  const ownerEnc = encodeURIComponent(cfg.owner);
  const repoEnc = encodeURIComponent(cfg.repo);
  const repoBase = `${GITHUB_API_BASE}/repos/${ownerEnc}/${repoEnc}`;
  const jsonHeaders = {
    ...buildGithubHeaders(),
    'Content-Type': 'application/json',
  };

  // 1. Verify repository existence via GitHub REST API (GET /repos/{owner}/{repo})
  const repoResp = await fetch(repoBase, {headers: buildGithubHeaders()});
  if (!repoResp.ok) {
    const errText = await repoResp.text().catch(() => '');
    const hint =
      repoResp.status === 404
        ? `Repositório ${cfg.owner}/${cfg.repo} não encontrado (ou o GITHUB_TOKEN não tem acesso a ele).`
        : repoResp.status === 401 || repoResp.status === 403
          ? 'GITHUB_TOKEN sem permissão. Crie um Token (classic) no GitHub marcando "repo" e "workflow" e atualize em Settings -> Secrets.'
          : `GitHub retornou HTTP ${repoResp.status}: ${errText.slice(0, 140)}`;
    return {ok: false, statusCode: repoResp.status >= 400 && repoResp.status < 600 ? repoResp.status : 502, error: hint};
  }

  const repoMeta = (await repoResp.json()) as {default_branch?: string; html_url?: string};
  const candidateBranch = (requestedBranch || '').trim() || repoMeta.default_branch || cfg.defaultRef || 'main';
  const branch =
    SAFE_REF.test(candidateBranch) && !candidateBranch.includes('..') && !candidateBranch.startsWith('/')
      ? candidateBranch
      : 'main';

  const workflowAbsPath = path.resolve(ROOT_DIR, '.github', 'workflows', 'mobile-build.yml');
  if (!workflowAbsPath.startsWith(ROOT_DIR + path.sep) || !fs.existsSync(workflowAbsPath)) {
    return {
      ok: false,
      statusCode: 500,
      error: 'Arquivo local .github/workflows/mobile-build.yml não encontrado no servidor.',
    };
  }

  // 2. Force create or overwrite `.github/workflows/mobile-build.yml` via PUT (Create or update file contents)
  //    Never uses PATCH on branch refs — works even if the repo is empty or the branch state is inconsistent.
  const workflowBuffer = fs.readFileSync(workflowAbsPath);
  console.info(
    `[GITHUB SYNC] Forçando gravação via PUT de ${WORKFLOW_REPO_PATH} em ${cfg.owner}/${cfg.repo}@${branch}...`,
  );
  const workflowPut = await upsertGithubContentFile({
    repoBase,
    repoPath: WORKFLOW_REPO_PATH,
    branch,
    contentBuffer: workflowBuffer,
    commitMessage: 'ci: criar/atualizar workflow mobile-build.yml via PUT',
    jsonHeaders,
    forceFetchSha: true,
  });

  if (!workflowPut.ok) {
    return workflowPut;
  }

  let lastCommitSha = workflowPut.commitSha;
  let updatedCount = 1;

  // 3. Inspect remote file tree (read-only) to sync only missing/changed allowlisted project files via PUT
  const remoteShaMap = new Map<string, string>();
  try {
    const treeResp = await fetch(
      `${repoBase}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
      {headers: buildGithubHeaders()},
    );
    if (treeResp.ok) {
      const treeData = (await treeResp.json().catch(() => ({}))) as {
        tree?: Array<{path?: string; type?: string; sha?: string}>;
      };
      for (const item of treeData.tree || []) {
        if (item.type === 'blob' && typeof item.path === 'string' && typeof item.sha === 'string') {
          remoteShaMap.set(item.path, item.sha);
        }
      }
    }
  } catch {
    // Non-fatal: if tree lookup fails, fall back to individual content PUT checks below
  }

  const allFiles = collectAllowlistedProjectFiles().filter((f) => f.repoPath !== WORKFLOW_REPO_PATH);
  const changedFiles: Array<{repoPath: string; fullPath: string; buffer: Buffer; remoteSha: string | null}> = [];
  for (const f of allFiles) {
    const buf = fs.readFileSync(f.fullPath);
    const localSha = computeGitBlobSha(buf);
    const remoteSha = remoteShaMap.get(f.repoPath) ?? null;
    if (remoteSha !== localSha) {
      changedFiles.push({repoPath: f.repoPath, fullPath: f.fullPath, buffer: buf, remoteSha});
    }
  }

  console.info(
    `[GITHUB SYNC] ${WORKFLOW_REPO_PATH} gravado via PUT (${workflowPut.created ? 'criado' : 'sobrescrito'}). Arquivos restantes alterados/ausentes: ${changedFiles.length}/${allFiles.length}.`,
  );

  // Sequential PUT calls avoid GitHub branch HEAD race conflicts (409)
  for (const file of changedFiles) {
    const putRes = await upsertGithubContentFile({
      repoBase,
      repoPath: file.repoPath,
      branch,
      contentBuffer: file.buffer,
      commitMessage: `chore: sincronizar ${file.repoPath}`,
      jsonHeaders,
      knownSha: file.remoteSha,
      forceFetchSha: remoteShaMap.size === 0,
    });
    if (!putRes.ok) {
      return putRes;
    }
    if (putRes.commitSha) {
      lastCommitSha = putRes.commitSha;
    }
    updatedCount += 1;
  }

  return {
    ok: true,
    branch,
    commitSha: lastCommitSha,
    filesCount: updatedCount,
    workflowUpdated: true,
    repoUrl:
      typeof repoMeta.html_url === 'string' && repoMeta.html_url.startsWith('https://github.com/')
        ? repoMeta.html_url
        : `https://github.com/${cfg.owner}/${cfg.repo}`,
  };
}

