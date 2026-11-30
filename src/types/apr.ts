export type TipoServicoTelecom =
  | 'Instalação de Internet (FTTH / Cliente)'
  | 'Reparo em Cliente (Residencial / Empresarial)'
  | 'Reparo em Rede UTP / Metálica'
  | 'Reparo em Rede Óptica / Backbone';

export type RespostaSimNao = 'Sim' | 'Não';

export type StatusAPR = 'autorizada' | 'paralisacao';

export type StatusEmail = 'sent' | 'failed' | 'smtp_not_configured' | 'pending_offline';

export interface FotoEvidencia {
  id: string;
  legenda: string;
  dataUrl: string;
  tamanhoKb: number;
}

export interface GpsData {
  lat: number;
  lng: number;
  precisao: number;
  capturadoEm: string;
}

export interface ParticipanteItem {
  id: string;
  nome: string;
  funcao: string;
  assinaturaDataUrl: string;
}

export interface PerguntaPreviaResposta {
  id: string;
  pergunta: string;
  resposta: RespostaSimNao;
}

export interface AprPayload {
  clientUuid: string;
  servico: TipoServicoTelecom;
  osContrato: string;
  local: string;
  cidade: string;
  atividade: string;
  dataAbertura: string;
  passo1OQueFazer: string;
  passo2ComoFazer: string;
  passo3OQueNecessito: string;
  passo4ComoIncidente: string;
  passo5OQueFareiEvitar: string;
  perguntasPrevias: PerguntaPreviaResposta[];
  riscosMarcados: number[];
  risco32Texto: string;
  risco33Texto: string;
  episMarcados: string[];
  episOutros: string;
  controlesMarcados: string[];
  controleExtraTexto: string;
  outrasMedidasControle: string;
  participantes: ParticipanteItem[];
  executorNome: string;
  executorCPF: string;
  status: StatusAPR;
  motivoParalisacao?: string;
  fotos: FotoEvidencia[];
  gps: GpsData | null;
}

export interface AprRecord extends AprPayload {
  id: string;
  createdAt: string;
  integrityHash: string;
  emailStatus: StatusEmail;
  emailDestinatario?: string;
  emailError?: string;
  emailSentAt?: string;
  offlinePending?: boolean;
  // Optional legacy fields for backward compatibility with records stored prior to the ISP 1:1 schema
  endereco?: string;
  aberturaEm?: string;
  responsavel?: string;
  descricao?: string;
  assinaturaDataUrl?: string;
}

export interface TechnicianProfile {
  nome: string;
  cpf: string;
  cidade: string;
  funcao?: string;
}

export interface SmtpDiagnostic {
  status: 'ok' | 'warning' | 'error' | 'not_configured';
  provider: 'smtp' | 'resend';
  host: string;
  port: number;
  mode: string;
  userMasked: string | null;
  fromMasked: string | null;
  toMasked: string | null;
  hasPassword: boolean;
  connected: boolean;
  authOk: boolean;
  usedFallback?: boolean;
  fallbackNote?: string;
  errorCode?: string;
  summary: string;
  hint: string;
  checkedAt: string;
}

export interface ServerHealth {
  status: string;
  smtpConfigured: boolean;
  emailDestinatario: string | null;
  totalAprs: number;
  hasActiveTemplate?: boolean;
  smtpDiagnostic?: SmtpDiagnostic;
}

export interface TemplateChecklistItem {
  id: string;
  norma: string;
  pergunta: string;
}

export interface TemplateRiscoItem {
  id: string;
  perigo: string;
  categoria: string;
  probabilidade: number;
  severidade: number;
}

export interface TemplateEpiItem {
  id: string;
  nome: string;
  ca: string;
}

export interface AprTemplate {
  ativo: boolean;
  empresaNome: string;
  documentoTitulo: string;
  normas: string;
  responsavelTecnicoNome: string;
  responsavelTecnicoRegistro: string;
  responsavelTecnicoAssinaturaDataUrl?: string;
  logoDataUrl?: string;
  termoDeclaracao: string;
  usarItensDoModelo: boolean;
  anexarPdfModelo: boolean;
  arquivoModeloNome?: string;
  arquivoModeloMime?: string;
  arquivoModeloTamanhoKb?: number;
  checklistPadrao: TemplateChecklistItem[];
  riscosPadrao: TemplateRiscoItem[];
  episPadrao: TemplateEpiItem[];
  atualizadoEm: string;
}

export interface EnrollmentKey {
  id: string;
  code: string;
  label: string;
  maxUses: number;
  usedCount: number;
  active: boolean;
  createdAt: string;
  expiresAt?: string;
}

export interface RegisteredDevice {
  id: string;
  deviceFingerprint: string;
  deviceName: string;
  technicianName: string;
  keyCodeUsed: string;
  status: 'active' | 'revoked';
  activatedAt: string;
  lastSeenAt: string;
  aprsCount: number;
}

export interface AccessPublicStatus {
  requireDeviceActivation: boolean;
  maxSeats: number;
  activeSeats: number;
  availableSeats: number;
  organizationName: string;
  deviceAuthorized: boolean;
  deviceStatus: 'none' | 'active' | 'revoked' | 'invalid';
  deviceName?: string;
  technicianName?: string;
}

export interface AdminAuthStatus {
  configuredViaEnv: boolean;
  needsSetup: boolean;
}

export interface AdminAccessOverview {
  requireDeviceActivation: boolean;
  maxSeats: number;
  activeSeats: number;
  availableSeats: number;
  organizationName: string;
  cloudServerUrl: string;
  enrollmentKeys: EnrollmentKey[];
  devices: RegisteredDevice[];
  updatedAt: string;
}

export type AprStatsRange = '7d' | '14d' | '30d' | '6m';

export interface AprTrendPoint {
  key: string;
  label: string;
  total: number;
  autorizadas: number;
  paralisacoes: number;
}

export interface AprServiceBreakdown {
  servico: string;
  count: number;
}

export interface AdminAprStats {
  range: AprStatsRange;
  summary: {
    totalAprs: number;
    inPeriodTotal: number;
    autorizadasCount: number;
    paralisacoesCount: number;
    emailsEnviadosCount: number;
    uniqueTechnicians: number;
  };
  series: AprTrendPoint[];
  topServices: AprServiceBreakdown[];
  generatedAt: string;
}

export type BackupIntervalHours = 6 | 12 | 24 | 72 | 168;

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

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  category: 'apr' | 'license' | 'admin' | 'backup' | 'email';
  action: string;
  level: 'info' | 'warning' | 'error';
  actor: string;
  summary: string;
}

export interface AdminBackupOverview {
  config: BackupScheduleConfig;
  counts: BackupSnapshotCounts;
  snapshots: BackupSnapshotMeta[];
  recentLogs: ActivityLogEntry[];
}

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

export interface AdminMobileBuildStatus {
  configured: boolean;
  owner: string;
  repo: string;
  workflowId: string;
  defaultRef: string;
  missingVars: string[];
  workflowFileExists: boolean;
  localAndroidProjectExists: boolean;
  runs: MobileBuildRun[];
  apiError?: string;
}

export interface GithubDiagnosticCheck {
  id: 'env' | 'token' | 'scopes' | 'repo' | 'actions_workflow';
  label: string;
  status: 'ok' | 'warning' | 'error';
  summary: string;
  hint?: string;
  httpStatus?: number | null;
}

export interface GithubBuildDiagnosticReport {
  overallStatus: 'ok' | 'warning' | 'error';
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

