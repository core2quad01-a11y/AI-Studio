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

const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.yml',
  '.yaml',
  '.html',
  '.css',
  '.md',
  '.txt',
  '.svg',
  '.xml',
  '.example',
  '.gitignore',
]);

function isTextRepoFile(repoPath: string): boolean {
  const base = path.posix.basename(repoPath).toLowerCase();
  if (base === '.gitignore' || base === '.env.example' || base === 'license') return true;
  const ext = path.posix.extname(base);
  return TEXT_EXTENSIONS.has(ext);
}

function isSafeRelativeRepoPath(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, '/');
  if (!normalized || normalized.startsWith('/') || normalized.includes('..')) return false;
  if (normalized === 'public/assets/aistudio' || normalized.startsWith('public/assets/aistudio/')) {
    return false;
  }
  const segments = normalized.split('/');
  for (const seg of segments) {
    if (!seg || seg === 'node_modules' || seg === 'dist' || seg === 'data' || seg === '.git' || seg === '.aistudio') {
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

export async function syncProjectToGithubRepo(
  cfg: MobileBuildEnvConfig,
  requestedBranch?: string,
): Promise<
  | {ok: true; branch: string; commitSha: string; filesCount: number; repoUrl: string}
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

  // 1. Verify repository access and detect default branch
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

  // 2. Get current HEAD commit SHA (or initialize if repository is empty)
  let parentCommitSha: string | null = null;
  let baseTreeSha: string | null = null;

  const refUrl = `${repoBase}/git/ref/heads/${encodeURIComponent(branch)}`;
  let refResp = await fetch(refUrl, {headers: buildGithubHeaders()});

  if (refResp.status === 409 || refResp.status === 404) {
    // Initialize empty repo with README.md so Git Data API blobs/trees/commits can proceed
    const initResp = await fetch(`${repoBase}/contents/README.md`, {
      method: 'PUT',
      headers: jsonHeaders,
      body: JSON.stringify({
        message: 'chore: inicializar repositório APR Digital Pro Telecom',
        content: Buffer.from('# APR Digital Pro Telecom\n', 'utf8').toString('base64'),
        branch,
      }),
    });
    if (!initResp.ok && initResp.status !== 422) {
      const initErr = await initResp.text().catch(() => '');
      return {
        ok: false,
        statusCode: initResp.status >= 400 && initResp.status < 600 ? initResp.status : 502,
        error:
          initResp.status === 403 || initResp.status === 401
            ? 'Seu GITHUB_TOKEN não tem permissão para gravar arquivos neste repositório (HTTP 403). Gere um Token Classic marcando "repo" e "workflow" (ou libere Contents, Actions e Workflows: Read and write no Fine-grained) e atualize GITHUB_TOKEN em Settings -> Secrets.'
            : `Não foi possível inicializar a branch "${branch}" (HTTP ${initResp.status}): ${initErr.slice(0, 140)}`,
      };
    }

    if (initResp.ok) {
      const initData = (await initResp.json().catch(() => ({}))) as {
        commit?: {sha?: string; tree?: {sha?: string}};
      };
      if (initData.commit?.sha) {
        parentCommitSha = initData.commit.sha;
        baseTreeSha = initData.commit.tree?.sha || null;
      }
    }

    if (!parentCommitSha) {
      for (let attempt = 0; attempt < 3; attempt++) {
        await new Promise((r) => setTimeout(r, 600));
        refResp = await fetch(refUrl, {headers: buildGithubHeaders()});
        if (refResp.ok) break;
      }
    }
  }

  if (!parentCommitSha) {
    if (!refResp.ok) {
      const errText = await refResp.text().catch(() => '');
      return {
        ok: false,
        statusCode: refResp.status >= 400 && refResp.status < 600 ? refResp.status : 502,
        error: `Não foi possível ler a branch "${branch}" no GitHub (HTTP ${refResp.status}): ${errText.slice(0, 140)}`,
      };
    }

    const refData = (await refResp.json()) as {object?: {sha?: string}};
    parentCommitSha = refData.object?.sha || null;
    if (!parentCommitSha) {
      return {ok: false, statusCode: 502, error: 'Commit inicial da branch não encontrado no GitHub.'};
    }
  }

  if (!baseTreeSha) {
    const commitInfoResp = await fetch(`${repoBase}/git/commits/${encodeURIComponent(parentCommitSha)}`, {
      headers: buildGithubHeaders(),
    });
    if (commitInfoResp.ok) {
      const commitInfo = (await commitInfoResp.json()) as {tree?: {sha?: string}};
      baseTreeSha = commitInfo.tree?.sha || null;
    }
  }

  // 3. Collect strictly allowlisted source files (never .env, never data/, never secrets)
  const files = collectAllowlistedProjectFiles();
  if (files.length === 0) {
    return {ok: false, statusCode: 500, error: 'Nenhum arquivo de projeto encontrado para sincronizar.'};
  }

  // 4. Build Git tree entries:
  //    - UTF-8 text files go INLINE via `content` in POST /git/trees (zero extra HTTP calls!)
  //    - Binary files (PNG icons/images) upload via POST /git/blobs in small batches of 3
  const treeEntries: Array<
    | {path: string; mode: '100644'; type: 'blob'; content: string}
    | {path: string; mode: '100644'; type: 'blob'; sha: string}
  > = [];

  const binaryFiles: Array<{repoPath: string; fullPath: string}> = [];
  for (const f of files) {
    if (isTextRepoFile(f.repoPath)) {
      const textContent = fs.readFileSync(f.fullPath, 'utf8');
      treeEntries.push({
        path: f.repoPath,
        mode: '100644',
        type: 'blob',
        content: textContent,
      });
    } else {
      binaryFiles.push(f);
    }
  }

  console.info(
    `[GITHUB SYNC] Preparando envio para ${cfg.owner}/${cfg.repo}@${branch}: ${treeEntries.length} arquivos texto inline + ${binaryFiles.length} arquivos binários.`,
  );

  const batchSize = 3;
  for (let i = 0; i < binaryFiles.length; i += batchSize) {
    const slice = binaryFiles.slice(i, i + batchSize);
    try {
      const results = await Promise.all(
        slice.map(async (f) => {
          const contentBase64 = fs.readFileSync(f.fullPath).toString('base64');
          const blobResp = await fetch(`${repoBase}/git/blobs`, {
            method: 'POST',
            headers: jsonHeaders,
            body: JSON.stringify({content: contentBase64, encoding: 'base64'}),
          });
          if (!blobResp.ok) {
            const txt = await blobResp.text().catch(() => '');
            const err = new Error(
              blobResp.status === 403 || blobResp.status === 401
                ? 'GITHUB_TOKEN sem permissão de escrita no repositório (HTTP 403). Crie um Token Classic marcando "repo" e "workflow" e atualize GITHUB_TOKEN em Settings -> Secrets.'
                : `HTTP ${blobResp.status} ao enviar ${f.repoPath}: ${txt.slice(0, 120)}`,
            ) as Error & {statusCode?: number};
            err.statusCode = blobResp.status;
            throw err;
          }
          const blobData = (await blobResp.json()) as {sha?: string};
          if (!blobData.sha) {
            throw new Error(`SHA do blob ausente para ${f.repoPath}`);
          }
          return {
            path: f.repoPath,
            mode: '100644' as const,
            type: 'blob' as const,
            sha: blobData.sha,
          };
        }),
      );
      treeEntries.push(...results);
    } catch (err) {
      const typedErr = err as Error & {statusCode?: number};
      return {
        ok: false,
        statusCode:
          typedErr.statusCode && typedErr.statusCode >= 400 && typedErr.statusCode < 600
            ? typedErr.statusCode
            : 502,
        error: typedErr.message || 'Erro ao enviar arquivos binários para o GitHub.',
      };
    }
  }

  // 5. Create Git tree
  const treePayload: Record<string, unknown> = {tree: treeEntries};
  if (baseTreeSha) {
    treePayload.base_tree = baseTreeSha;
  }
  const treeResp = await fetch(`${repoBase}/git/trees`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify(treePayload),
  });
  if (!treeResp.ok) {
    const errText = await treeResp.text().catch(() => '');
    return {
      ok: false,
      statusCode: treeResp.status >= 400 && treeResp.status < 600 ? treeResp.status : 502,
      error: `Erro ao montar árvore Git (HTTP ${treeResp.status}): ${errText.slice(0, 160)}`,
    };
  }
  const treeData = (await treeResp.json()) as {sha?: string};
  if (!treeData.sha) {
    return {ok: false, statusCode: 502, error: 'GitHub não retornou SHA da árvore Git.'};
  }

  // 6. Create commit
  const newCommitResp = await fetch(`${repoBase}/git/commits`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify({
      message: `chore: sincronizar código e workflow mobile (${files.length} arquivos)`,
      tree: treeData.sha,
      parents: [parentCommitSha],
    }),
  });
  if (!newCommitResp.ok) {
    const errText = await newCommitResp.text().catch(() => '');
    return {
      ok: false,
      statusCode: newCommitResp.status >= 400 && newCommitResp.status < 600 ? newCommitResp.status : 502,
      error: `Erro ao criar commit no GitHub (HTTP ${newCommitResp.status}): ${errText.slice(0, 160)}`,
    };
  }
  const newCommit = (await newCommitResp.json()) as {sha?: string};
  if (!newCommit.sha) {
    return {ok: false, statusCode: 502, error: 'GitHub não retornou SHA do commit.'};
  }

  // 7. Update branch ref — GitHub REST API requires plural `/git/refs/heads/{branch}` for PATCH
  //    (whereas GET uses singular `/git/ref/heads/{branch}`).
  const updateRefUrl = `${repoBase}/git/refs/heads/${encodeURIComponent(branch)}`;
  const updateRefResp = await fetch(updateRefUrl, {
    method: 'PATCH',
    headers: jsonHeaders,
    body: JSON.stringify({sha: newCommit.sha, force: false}),
  });
  if (!updateRefResp.ok) {
    const errText = await updateRefResp.text().catch(() => '');
    const isWorkflowScopeError =
      updateRefResp.status === 403 ||
      updateRefResp.status === 422 ||
      errText.toLowerCase().includes('workflow');
    return {
      ok: false,
      statusCode: updateRefResp.status >= 400 && updateRefResp.status < 600 ? updateRefResp.status : 502,
      error: isWorkflowScopeError
        ? 'O GitHub bloqueou o envio do arquivo .github/workflows/mobile-build.yml porque o GITHUB_TOKEN precisa das permissões "repo" e "workflow" (Token Classic) ou "Contents + Workflows: Read and write" (Fine-grained). Atualize o GITHUB_TOKEN em Settings -> Secrets e tente novamente.'
        : `Erro ao atualizar branch "${branch}" (HTTP ${updateRefResp.status}): ${errText.slice(0, 160)}`,
    };
  }

  return {
    ok: true,
    branch,
    commitSha: newCommit.sha,
    filesCount: files.length,
    repoUrl:
      typeof repoMeta.html_url === 'string' && repoMeta.html_url.startsWith('https://github.com/')
        ? repoMeta.html_url
        : `https://github.com/${cfg.owner}/${cfg.repo}`,
  };
}

