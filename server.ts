import {GoogleGenAI, Type} from '@google/genai';
import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import type {Request, Response} from 'express';
import fs from 'fs';
import nodemailer from 'nodemailer';
import path from 'path';
import {PDFDocument as PdfLibDocument} from 'pdf-lib';
import PDFDocument from 'pdfkit';
import {fileURLToPath} from 'url';
import {
  activateDeviceWithKey,
  countActiveSeats,
  generateEnrollmentKeyCode,
  getAdminAccessOverview,
  getAdminAuthStatus,
  getPublicAccessStatus,
  incrementDeviceAprCount,
  issueAdminBearerToken,
  readAccessStore,
  setupInitialAdminPassword,
  verifyAdminBearerToken,
  verifyAdminPassword,
  verifyDeviceTokenForRequest,
  writeAccessStore,
} from './scripts/access-control.ts';
import {
  appendActivityLog,
  buildBackupPayload,
  createBackupSnapshot,
  deleteBackupSnapshot,
  formatBackupDownloadFileName,
  getAdminBackupOverview,
  getSnapshotForDownload,
  isValidIntervalHours,
  startBackupScheduler,
  updateBackupScheduleConfig,
} from './scripts/backup-manager.ts';
import {
  dispatchMobileBuildWorkflow,
  fetchArtifactArchiveBuffer,
  fetchRecentWorkflowRuns,
  generateMobileBuildKit,
  getMobileBuildEnvConfig,
  syncProjectToGithubRepo,
  validateDispatchInput,
} from './scripts/mobile-build-service.ts';
import {runGithubBuildDiagnostics} from './scripts/github-diagnostic.ts';
import {runSmtpStartupAutoConfig} from './scripts/smtp-autoconfig.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BASE_DIR = __dirname;
const DATA_DIR = path.resolve(BASE_DIR, 'data');
const DATA_FILE = path.resolve(DATA_DIR, 'aprs.json');
const TEMPLATE_FILE = path.resolve(DATA_DIR, 'template.json');
const TEMPLATE_DOC_FILE = path.resolve(DATA_DIR, 'template-doc.bin');
const DIST_DIR = path.resolve(BASE_DIR, 'dist');
const PORT = Number(process.env.PORT || 3000);

interface FotoEntry {
  id: string;
  legenda: string;
  dataUrl: string;
  tamanhoKb: number;
}

interface GpsEntry {
  lat: number;
  lng: number;
  precisao: number;
  capturadoEm: string;
}

interface ParticipanteEntry {
  id: string;
  nome: string;
  funcao: string;
  assinaturaDataUrl: string;
}

interface PerguntaPreviaEntry {
  id: string;
  pergunta: string;
  resposta: 'Sim' | 'Não';
}

interface TemplateSnapshot {
  empresaNome: string;
  documentoTitulo: string;
  normas: string;
  responsavelTecnicoNome: string;
  responsavelTecnicoRegistro: string;
  responsavelTecnicoAssinaturaDataUrl?: string;
  logoDataUrl?: string;
  termoDeclaracao: string;
}

interface StoredTemplate extends TemplateSnapshot {
  ativo: boolean;
  usarItensDoModelo: boolean;
  anexarPdfModelo: boolean;
  arquivoModeloNome?: string;
  arquivoModeloMime?: string;
  arquivoModeloTamanhoKb?: number;
  checklistPadrao: Array<{id: string; norma: string; pergunta: string}>;
  riscosPadrao: Array<{
    id: string;
    perigo: string;
    categoria: string;
    probabilidade: number;
    severidade: number;
  }>;
  episPadrao: Array<{id: string; nome: string; ca: string}>;
  atualizadoEm: string;
}

interface StoredApr {
  id: string;
  clientUuid: string;
  servico: string;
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
  perguntasPrevias: PerguntaPreviaEntry[];
  riscosMarcados: number[];
  risco32Texto: string;
  risco33Texto: string;
  episMarcados: string[];
  episOutros: string;
  controlesMarcados: string[];
  controleExtraTexto: string;
  outrasMedidasControle: string;
  participantes: ParticipanteEntry[];
  executorNome: string;
  executorCPF: string;
  status: 'autorizada' | 'paralisacao';
  motivoParalisacao?: string;
  fotos: FotoEntry[];
  gps: GpsEntry | null;
  createdAt: string;
  integrityHash: string;
  emailStatus: 'sent' | 'failed' | 'smtp_not_configured';
  emailDestinatario?: string;
  emailError?: string;
  emailSentAt?: string;
  // Optional legacy fields for backward compatibility with older records in data/aprs.json
  endereco?: string;
  aberturaEm?: string;
  responsavel?: string;
  descricao?: string;
  assinaturaDataUrl?: string;
}

const ISP_PERGUNTAS_PREVIAS: Array<{id: string; pergunta: string}> = [
  {id: 'q1', pergunta: 'Eu já realizei este trabalho antes?'},
  {id: 'q4', pergunta: 'Estou ciente de minhas responsabilidades'},
  {id: 'q2', pergunta: 'Eu tenho as habilidades, conhecimento e as permissões de trabalho?'},
  {id: 'q5', pergunta: 'Há uma avaliação de risco ou ordem de serviço?'},
  {id: 'q3', pergunta: 'Todos os riscos estão controlados adequadamente'},
  {id: 'q6', pergunta: 'Recebi treinamentos para a atividade'},
];

const ISP_RISCOS_LISTA: Array<{num: number; label: string}> = [
  {num: 1, label: 'Atingido por'},
  {num: 2, label: 'Atropelamento'},
  {num: 3, label: 'Bater contra'},
  {num: 4, label: 'Calor'},
  {num: 5, label: 'Choque elétrico'},
  {num: 6, label: 'Curto circuito'},
  {num: 7, label: 'Condições climáticas'},
  {num: 8, label: 'Colisão'},
  {num: 9, label: 'Esforço físico'},
  {num: 10, label: 'Ferramentas inadequadas'},
  {num: 11, label: 'Posição antiergonômica'},
  {num: 12, label: 'Piso irregular/escorregadio'},
  {num: 13, label: 'Poeiras'},
  {num: 14, label: 'Fumos metálicos'},
  {num: 15, label: 'Quedas de objetos'},
  {num: 16, label: 'Carga suspensa'},
  {num: 17, label: 'Queda de pessoas'},
  {num: 18, label: 'Radiações'},
  {num: 19, label: 'Ruído'},
  {num: 20, label: 'Tombamento'},
  {num: 21, label: 'Vasos pressurizados'},
  {num: 22, label: 'Vazamento'},
  {num: 23, label: 'Espaço confinado'},
  {num: 24, label: 'Projeção partículas'},
  {num: 25, label: 'Incêndio/explosão'},
  {num: 26, label: 'Produtos químicos'},
  {num: 27, label: 'Iluminação deficiente'},
  {num: 28, label: 'Trabalho em altura'},
  {num: 29, label: 'Rompimento cabo/cinta'},
  {num: 30, label: 'Içamento de materiais'},
  {num: 31, label: 'Movimentação de cargas'},
];

const ISP_EPIS_LISTA: Array<{id: string; label: string}> = [
  {id: 'avental_raspa', label: 'Avental de raspa'},
  {id: 'bota_borracha', label: 'Bota de borracha'},
  {id: 'botina_couro', label: 'Botina de couro'},
  {id: 'capacete_jugular', label: 'Capacete com jugular'},
  {id: 'cinto_seguranca', label: 'Cinto de segurança'},
  {id: 'luva_antivibracao', label: 'Luva anti vibração'},
  {id: 'uniforme', label: 'Uniforme'},
  {id: 'creme_protetor', label: 'Creme protetor'},
  {id: 'luvas_seguranca', label: 'Luvas de segurança'},
  {id: 'mascara_solda', label: 'Máscara de solda'},
  {id: 'oculos_protecao', label: 'Óculos de proteção'},
  {id: 'colete_sinalizacao', label: 'Colete sinalização'},
  {id: 'perneira_couro', label: 'Perneira de couro'},
  {id: 'protetor_auricular', label: 'Protetor auricular'},
  {id: 'protetor_facial', label: 'Protetor facial'},
  {id: 'mascara_descartavel', label: 'Máscara descartável'},
  {id: 'mascara_semifacial', label: 'Máscara semi-facial'},
  {id: 'abafador_ruido', label: 'Abafador de ruído'},
];

const ISP_CONTROLES_LISTA: Array<{id: string; label: string}> = [
  {id: 'escoramento', label: 'Escoramento'},
  {id: 'ferramentas_boas', label: 'Ferramentas em boas condições'},
  {id: 'area_limpa', label: 'Manter a área limpa e organizada'},
  {id: 'checklist_equip', label: 'Realizar check list de equipamentos'},
  {id: 'distancia_segura', label: 'Manter distância segura dos equipamentos'},
  {id: 'nao_sob_cargas', label: 'Não ficar sob cargas suspensas'},
  {id: 'proteger_inflamaveis', label: 'Proteger materiais inflamáveis'},
  {id: 'bloqueio_energia', label: 'Realizar bloqueio de fonte de energia'},
  {id: 'sinalizar_local', label: 'Sinalizar o local'},
  {id: 'utilizar_epis', label: 'Utilizar os EPIs'},
  {id: 'realizar_isolamento', label: 'Realizar isolamento'},
];

function resolveTemplateAsset(filename: string): string | null {
  const safeName = path.basename(filename);
  const publicCandidate = path.resolve(BASE_DIR, 'public/template-assets', safeName);
  if (fs.existsSync(publicCandidate)) return publicCandidate;
  const distCandidate = path.resolve(DIST_DIR, 'template-assets', safeName);
  if (fs.existsSync(distCandidate)) return distCandidate;
  return null;
}

interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  explicitSecure: boolean;
  user: string;
  pass: string;
  from: string;
  to: string;
  resendApiKey?: string;
}

interface SmtpDiagnostic {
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

function readRawSmtpSettings(): {
  host: string;
  port: number;
  secure: boolean;
  explicitSecure: boolean;
  user: string;
  pass: string;
  from: string;
  to: string;
  resendApiKey: string;
} {
  const host = (process.env.SMTP_HOST || 'email-ssl.com.br').trim();
  const parsedPort = Number(process.env.SMTP_PORT || 465);
  const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 465;

  const rawSecureEnv = (process.env.SMTP_SSL ?? process.env.SMTP_SECURE ?? '').trim().toLowerCase();
  const explicitSecure = rawSecureEnv !== '';
  let secure: boolean;
  if (explicitSecure) {
    secure = rawSecureEnv === '1' || rawSecureEnv === 'true' || rawSecureEnv === 'yes';
  } else {
    // Smart generic default: implicit SSL on 465, STARTTLS on 587/25/2525
    secure = port === 465;
  }

  const user = (process.env.SMTP_USER || 'compras@infolic.com.br').trim();
  const pass = (process.env.SMTP_PASSWORD || process.env.SMTP_PASS || '').trim();
  const from = (process.env.EMAIL_FROM || user || 'compras@infolic.com.br').trim();
  const to = (process.env.EMAIL_TO || 'aprinfolic@gmail.com').trim();
  const resendApiKey = (process.env.RESEND_API_KEY || '').trim();

  return {host, port, secure, explicitSecure, user, pass, from, to, resendApiKey};
}

let resolvedStartupSmtpProfile: {host: string; port: number; secure: boolean} | null = null;

function getSmtpConfig(): SmtpConfig | null {
  const raw = readRawSmtpSettings();
  const useResolved =
    resolvedStartupSmtpProfile && resolvedStartupSmtpProfile.host === raw.host;
  const activePort = useResolved ? resolvedStartupSmtpProfile!.port : raw.port;
  const activeSecure = useResolved ? resolvedStartupSmtpProfile!.secure : raw.secure;

  if (raw.resendApiKey && raw.from && raw.to) {
    return {
      host: raw.host,
      port: activePort,
      secure: activeSecure,
      explicitSecure: raw.explicitSecure,
      user: raw.user,
      pass: raw.pass,
      from: raw.from,
      to: raw.to,
      resendApiKey: raw.resendApiKey,
    };
  }
  if (!raw.host || !raw.user || !raw.pass || !raw.from || !raw.to) {
    return null;
  }
  return {
    host: raw.host,
    port: activePort,
    secure: activeSecure,
    explicitSecure: raw.explicitSecure,
    user: raw.user,
    pass: raw.pass,
    from: raw.from,
    to: raw.to,
  };
}

function buildSmtpAttempts(cfg: {host: string; port: number; secure: boolean}): Array<{port: number; secure: boolean; mode: string}> {
  const attempts: Array<{port: number; secure: boolean; mode: string}> = [];
  const pushUnique = (port: number, secure: boolean) => {
    if (!attempts.some((a) => a.port === port && a.secure === secure)) {
      attempts.push({
        port,
        secure,
        mode: secure ? `SSL/TLS (${port})` : `STARTTLS (${port})`,
      });
    }
  };

  // Correct common port/TLS mismatches immediately so we never hang 10s waiting for "Greeting never received"
  if (cfg.port === 587 && cfg.secure) {
    pushUnique(587, false);
    pushUnique(465, true);
  } else if (cfg.port === 465 && !cfg.secure) {
    pushUnique(465, true);
    pushUnique(587, false);
  } else {
    pushUnique(cfg.port, cfg.secure);
    if (cfg.port === 465) {
      pushUnique(587, false);
    } else if (cfg.port === 587) {
      pushUnique(465, true);
    }
  }
  return attempts;
}

function createSmtpTransporter(smtp: {host: string; user: string; pass: string}, port: number, secure: boolean) {
  return nodemailer.createTransport({
    host: smtp.host,
    port,
    secure,
    requireTLS: !secure && port === 587,
    auth: {
      user: smtp.user,
      pass: smtp.pass,
    },
    tls: {
      servername: smtp.host,
      minVersion: 'TLSv1.2',
    },
    connectionTimeout: 12000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  });
}

function isAuthError(err: unknown): boolean {
  const e = err as {code?: string; responseCode?: number; message?: string};
  const msg = String(e?.message || '').toLowerCase();
  return (
    e?.code === 'EAUTH' ||
    e?.responseCode === 535 ||
    e?.responseCode === 534 ||
    e?.responseCode === 530 ||
    msg.includes('authentication failed') ||
    msg.includes('invalid login') ||
    msg.includes('username and password not accepted')
  );
}

function diagnoseSmtpError(
  err: unknown,
  host: string,
  port: number,
): {code: string; connected: boolean; summary: string; hint: string} {
  const e = err as {code?: string; responseCode?: number; message?: string};
  const code = String(e?.code || e?.responseCode || 'SMTP_ERROR');
  const rawMsg = String(e?.message || 'Erro desconhecido no servidor SMTP');
  const lower = rawMsg.toLowerCase();

  if (isAuthError(err)) {
    return {
      code,
      connected: true,
      summary: 'Usuário ou senha SMTP recusados pelo servidor (falha de autenticação).',
      hint: 'Verifique SMTP_USER e SMTP_PASSWORD em Settings -> Secrets. No Gmail, use uma Senha de App (16 caracteres). Na Locaweb/provedor próprio, confirme se a senha da conta de e-mail está ativa e sem bloqueio SMTP.',
    };
  }
  if (lower.includes('enotfound') || code === 'ENOTFOUND') {
    return {
      code: 'ENOTFOUND',
      connected: false,
      summary: `Servidor SMTP "${host}" não encontrado (erro de DNS).`,
      hint: 'Verifique o endereço informado em SMTP_HOST (ex: email-ssl.com.br, smtp.gmail.com ou smtp.office365.com).',
    };
  }
  if (
    lower.includes('greeting never received') ||
    lower.includes('timeout') ||
    code === 'ETIMEDOUT' ||
    code === 'ESOCKET' ||
    code === 'ECONNECTION' ||
    code === 'ECONNREFUSED'
  ) {
    return {
      code,
      connected: false,
      summary: `Sem resposta do servidor SMTP ${host}:${port} (${rawMsg.slice(0, 80)}).`,
      hint: 'O servidor SMTP demorou para responder ou recusou a porta. Tente SMTP_PORT=587 com SMTP_SSL=false (STARTTLS), ou use um SMTP genérico como Gmail (smtp.gmail.com:465 com Senha de App) ou Brevo/Resend.',
    };
  }
  if (lower.includes('wrong version number') || lower.includes('certificate') || lower.includes('tls')) {
    return {
      code,
      connected: false,
      summary: `Erro de negociação SSL/TLS com ${host}:${port}.`,
      hint: 'Para porta 465 use SMTP_SSL=true; para porta 587 use SMTP_SSL=false (STARTTLS).',
    };
  }
  return {
    code,
    connected: false,
    summary: `Falha ao conectar/enviar via ${host}:${port}: ${rawMsg.slice(0, 110)}`,
    hint: 'Revise SMTP_HOST, SMTP_PORT, SMTP_SSL, SMTP_USER, SMTP_PASSWORD e EMAIL_TO em Settings -> Secrets.',
  };
}

let cachedSmtpDiagnostic: {result: SmtpDiagnostic; expiresAt: number} | null = null;

async function runSmtpDiagnostic(force = false): Promise<SmtpDiagnostic> {
  const now = Date.now();
  if (!force && cachedSmtpDiagnostic && cachedSmtpDiagnostic.expiresAt > now) {
    return cachedSmtpDiagnostic.result;
  }

  const raw = readRawSmtpSettings();
  const checkedAt = new Date().toISOString();
  const mode = raw.secure ? `SSL/TLS (${raw.port})` : `STARTTLS (${raw.port})`;

  if (raw.resendApiKey) {
    const result: SmtpDiagnostic = {
      status: 'ok',
      provider: 'resend',
      host: 'api.resend.com',
      port: 443,
      mode: 'HTTPS API (Resend)',
      userMasked: maskEmail(raw.from),
      fromMasked: maskEmail(raw.from),
      toMasked: raw.to ? maskEmail(raw.to) : null,
      hasPassword: true,
      connected: true,
      authOk: true,
      summary: 'Envio configurado via API HTTPS (Resend).',
      hint: `Pronto para enviar PDFs automaticamente para ${maskEmail(raw.to)}.`,
      checkedAt,
    };
    cachedSmtpDiagnostic = {result, expiresAt: now + 30000};
    return result;
  }

  if (!raw.pass) {
    const result: SmtpDiagnostic = {
      status: 'not_configured',
      provider: 'smtp',
      host: raw.host,
      port: raw.port,
      mode,
      userMasked: raw.user ? maskEmail(raw.user) : null,
      fromMasked: raw.from ? maskEmail(raw.from) : null,
      toMasked: raw.to ? maskEmail(raw.to) : null,
      hasPassword: false,
      connected: false,
      authOk: false,
      errorCode: 'MISSING_PASSWORD',
      summary: 'Senha SMTP (SMTP_PASSWORD) não configurada no servidor.',
      hint: 'Abra Settings -> Secrets e adicione SMTP_PASSWORD (e, se quiser trocar de provedor, SMTP_HOST, SMTP_PORT, SMTP_SSL, SMTP_USER, EMAIL_FROM e EMAIL_TO).',
      checkedAt,
    };
    cachedSmtpDiagnostic = {result, expiresAt: now + 15000};
    return result;
  }

  const attempts = buildSmtpAttempts({host: raw.host, port: raw.port, secure: raw.secure});
  let lastErr: unknown = null;

  for (let i = 0; i < attempts.length; i++) {
    const attempt = attempts[i];
    try {
      const transporter = createSmtpTransporter(raw, attempt.port, attempt.secure);
      await transporter.verify();
      const usedFallback = attempt.port !== raw.port || attempt.secure !== raw.secure;
      const result: SmtpDiagnostic = {
        status: 'ok',
        provider: 'smtp',
        host: raw.host,
        port: attempt.port,
        mode: attempt.mode,
        userMasked: maskEmail(raw.user),
        fromMasked: maskEmail(raw.from),
        toMasked: maskEmail(raw.to),
        hasPassword: true,
        connected: true,
        authOk: true,
        usedFallback,
        fallbackNote: usedFallback
          ? `Ajuste automático aplicado: conectado via ${attempt.mode} (em vez de ${mode}).`
          : undefined,
        summary: `Conexão e autenticação SMTP validadas em ${raw.host}:${attempt.port}.`,
        hint: `Envio automático pronto para ${maskEmail(raw.to)}.`,
        checkedAt,
      };
      cachedSmtpDiagnostic = {result, expiresAt: now + 30000};
      return result;
    } catch (err) {
      lastErr = err;
      // If server explicitly rejected username/password, no need to retry alternate port
      if (isAuthError(err)) {
        break;
      }
    }
  }

  const diag = diagnoseSmtpError(lastErr, raw.host, raw.port);
  const result: SmtpDiagnostic = {
    status: 'error',
    provider: 'smtp',
    host: raw.host,
    port: raw.port,
    mode,
    userMasked: raw.user ? maskEmail(raw.user) : null,
    fromMasked: raw.from ? maskEmail(raw.from) : null,
    toMasked: raw.to ? maskEmail(raw.to) : null,
    hasPassword: true,
    connected: diag.connected,
    authOk: false,
    errorCode: diag.code,
    summary: diag.summary,
    hint: diag.hint,
    checkedAt,
  };
  cachedSmtpDiagnostic = {result, expiresAt: now + 20000};
  return result;
}

function maskEmail(email: string): string {
  const parts = email.split('@');
  if (parts.length !== 2) return '***';
  const local = parts[0];
  const visible = local.length <= 2 ? local[0] || '' : local.slice(0, 2);
  return `${visible}***@${parts[1]}`;
}

function ensureStorage(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true});
  }
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, '[]', 'utf8');
  }
}

function readAprs(): StoredApr[] {
  ensureStorage();
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredApr[]) : [];
  } catch {
    return [];
  }
}

function writeAprs(aprs: StoredApr[]): void {
  ensureStorage();
  const tmpFile = path.resolve(DATA_DIR, `aprs.${process.pid}.tmp`);
  fs.writeFileSync(tmpFile, JSON.stringify(aprs, null, 2), 'utf8');
  fs.renameSync(tmpFile, DATA_FILE);
}

function readTemplate(): StoredTemplate | null {
  ensureStorage();
  if (!fs.existsSync(TEMPLATE_FILE)) return null;
  try {
    const raw = fs.readFileSync(TEMPLATE_FILE, 'utf8');
    return JSON.parse(raw) as StoredTemplate;
  } catch {
    return null;
  }
}

function writeTemplate(template: StoredTemplate): void {
  ensureStorage();
  const tmpFile = path.resolve(DATA_DIR, `template.${process.pid}.tmp`);
  fs.writeFileSync(tmpFile, JSON.stringify(template, null, 2), 'utf8');
  fs.renameSync(tmpFile, TEMPLATE_FILE);
}

function isValidCpfServer(value: string): boolean {
  const cpf = value.replace(/\D/g, '');
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(cpf[i]) * (10 - i);
  let rem = (sum * 10) % 11;
  if (rem >= 10) rem = 0;
  if (rem !== Number(cpf[9])) return false;
  sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(cpf[i]) * (11 - i);
  rem = (sum * 10) % 11;
  if (rem >= 10) rem = 0;
  return rem === Number(cpf[10]);
}

function decodeDataUrl(dataUrl: string): Buffer | null {
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return null;
  const buf = Buffer.from(match[2], 'base64');
  return buf.length > 0 ? buf : null;
}

function validateUploadedDocBytes(buf: Buffer, mimeType: string): boolean {
  if (buf.length === 0 || buf.length > 10 * 1024 * 1024) return false;
  if (mimeType === 'application/pdf') {
    return buf.subarray(0, 4).equals(Buffer.from('%PDF'));
  }
  if (mimeType === 'image/png') {
    return buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  }
  if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  return false;
}

function sanitizeHeaderLine(text: string, maxLen = 200): string {
  return text.replace(/[\r\n]+/g, ' ').trim().slice(0, maxLen);
}

function sanitizeFilename(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 120);
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

function generateNextId(existing: StoredApr[]): string {
  const year = new Date().getFullYear();
  const prefix = `APR-TEL-${year}-`;
  let maxNum = 0;
  for (const item of existing) {
    if (typeof item.id === 'string' && item.id.startsWith(prefix)) {
      const seq = Number(item.id.slice(prefix.length));
      if (Number.isInteger(seq) && seq > maxNum) {
        maxNum = seq;
      }
    }
  }
  return `${prefix}${String(maxNum + 1).padStart(4, '0')}`;
}

async function analyzeTemplateDocumentWithGemini(
  fileBuffer: Buffer,
  mimeType: string,
): Promise<{
  analyzed: boolean;
  message?: string;
  extracted?: Partial<StoredTemplate>;
}> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return {
      analyzed: false,
      message:
        'Arquivo salvo! Para extração automática dos campos via IA, configure GEMINI_API_KEY em Settings -> Secrets; ou preencha os campos manualmente abaixo.',
    };
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType,
              data: fileBuffer.toString('base64'),
            },
          },
          {
            text:
              'Analise esta Análise Preliminar de Risco (APR) assinada digitalmente e extraia seus dados institucionais e itens padrão para servir como modelo reutilizável. Retorne apenas informações presentes ou equivalentes ao documento em português do Brasil.',
          },
        ],
      },
      config: {
        systemInstruction:
          'Você extrai metadados e listas de verificação de modelos de APR de segurança do trabalho no Brasil (NR-01, NR-10, NR-35). Se algum campo não existir no documento, retorne string vazia ou lista vazia.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            empresaNome: {type: Type.STRING, description: 'Nome da empresa emissora no cabeçalho'},
            documentoTitulo: {type: Type.STRING, description: 'Título ou código do documento APR'},
            normas: {type: Type.STRING, description: 'Normas citadas, ex: NR-01 / NR-10 / NR-35'},
            responsavelTecnicoNome: {
              type: Type.STRING,
              description: 'Nome do engenheiro ou técnico de segurança que assinou o modelo',
            },
            responsavelTecnicoRegistro: {
              type: Type.STRING,
              description: 'Registro profissional (CREA, MTE, CPF ou cargo)',
            },
            termoDeclaracao: {
              type: Type.STRING,
              description: 'Texto de termo de responsabilidade ou declaração final do documento',
            },
            checklistPadrao: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  norma: {type: Type.STRING},
                  pergunta: {type: Type.STRING},
                },
              },
            },
            riscosPadrao: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  perigo: {type: Type.STRING},
                  categoria: {type: Type.STRING},
                  probabilidade: {type: Type.INTEGER},
                  severidade: {type: Type.INTEGER},
                },
              },
            },
            episPadrao: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  nome: {type: Type.STRING},
                  ca: {type: Type.STRING},
                },
              },
            },
          },
        },
      },
    });

    const jsonText = (response.text ?? '{}').trim();
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;

    const checklistRaw = Array.isArray(parsed.checklistPadrao) ? parsed.checklistPadrao : [];
    const riscosRaw = Array.isArray(parsed.riscosPadrao) ? parsed.riscosPadrao : [];
    const episRaw = Array.isArray(parsed.episPadrao) ? parsed.episPadrao : [];

    return {
      analyzed: true,
      extracted: {
        empresaNome: String(parsed.empresaNome || '').trim(),
        documentoTitulo: String(parsed.documentoTitulo || '').trim(),
        normas: String(parsed.normas || 'NR-01 / NR-10 / NR-35').trim(),
        responsavelTecnicoNome: String(parsed.responsavelTecnicoNome || '').trim(),
        responsavelTecnicoRegistro: String(parsed.responsavelTecnicoRegistro || '').trim(),
        termoDeclaracao: String(parsed.termoDeclaracao || '').trim(),
        checklistPadrao: checklistRaw
          .map((item, idx) => {
            const obj = item as Record<string, unknown>;
            return {
              id: `tpl-chk-${idx + 1}`,
              norma: String(obj.norma || 'NR-01').trim(),
              pergunta: String(obj.pergunta || '').trim(),
            };
          })
          .filter((c) => c.pergunta.length > 0),
        riscosPadrao: riscosRaw
          .map((item, idx) => {
            const obj = item as Record<string, unknown>;
            return {
              id: `tpl-r-${idx + 1}`,
              perigo: String(obj.perigo || '').trim(),
              categoria: String(obj.categoria || 'Operacional').trim(),
              probabilidade: Math.min(5, Math.max(1, Number(obj.probabilidade) || 3)),
              severidade: Math.min(5, Math.max(1, Number(obj.severidade) || 3)),
            };
          })
          .filter((r) => r.perigo.length > 0),
        episPadrao: episRaw
          .map((item, idx) => {
            const obj = item as Record<string, unknown>;
            return {
              id: `tpl-epi-${idx + 1}`,
              nome: String(obj.nome || '').trim(),
              ca: String(obj.ca || 'CA Válido').trim(),
            };
          })
          .filter((e) => e.nome.length > 0),
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Erro ao analisar documento';
    return {
      analyzed: false,
      message: `Arquivo salvo, mas a leitura automática não pôde ser concluída (${msg}). Você pode preencher os campos manualmente.`,
    };
  }
}

async function generateAprPdfBuffer(apr: StoredApr): Promise<Buffer> {
  const basePdfBuffer = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 0,
      autoFirstPage: true,
      info: {
        Title: `APR ${apr.id} - ${apr.osContrato}`,
        Author: apr.executorNome,
        Subject: 'APR - Análise Preliminar de Riscos - ISP Serviços',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const dejaVuRegular = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
    const dejaVuBold = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
    let FONT_REGULAR = 'Helvetica';
    let FONT_BOLD = 'Helvetica-Bold';
    if (fs.existsSync(dejaVuRegular) && fs.existsSync(dejaVuBold)) {
      doc.registerFont('DejaVuRegular', dejaVuRegular);
      doc.registerFont('DejaVuBold', dejaVuBold);
      FONT_REGULAR = 'DejaVuRegular';
      FONT_BOLD = 'DejaVuBold';
    }

    const X0 = 24;
    const W = doc.page.width - 48; // ~547.28 pt on A4
    const isStopped = apr.status === 'paralisacao';

    const localDisplay = apr.local || apr.endereco || '';
    const atividadeDisplay = apr.atividade || apr.servico || '';
    const dataDisplay = apr.dataAbertura || apr.aberturaEm || '';
    const perguntasPrevias = Array.isArray(apr.perguntasPrevias) ? apr.perguntasPrevias : [];
    const riscosMarcados = Array.isArray(apr.riscosMarcados) ? apr.riscosMarcados : [];
    const episMarcados = Array.isArray(apr.episMarcados) ? apr.episMarcados : [];
    const controlesMarcados = Array.isArray(apr.controlesMarcados) ? apr.controlesMarcados : [];
    const participantes: ParticipanteEntry[] =
      Array.isArray(apr.participantes) && apr.participantes.length > 0
        ? apr.participantes
        : apr.executorNome
          ? [
              {
                id: 'legacy-1',
                nome: apr.executorNome,
                funcao: 'Técnico Telecom',
                assinaturaDataUrl: apr.assinaturaDataUrl || '',
              },
            ]
          : [];

    const box = (x: number, yPos: number, w: number, h: number, fillColor?: string, strokeColor = '#000000') => {
      if (fillColor) {
        doc.save().rect(x, yPos, w, h).fill(fillColor).restore();
      }
      doc.save().lineWidth(0.6).rect(x, yPos, w, h).strokeColor(strokeColor).stroke().restore();
    };

    const cellText = (
      text: string,
      x: number,
      yPos: number,
      w: number,
      h: number,
      opts?: {
        bold?: boolean;
        size?: number;
        color?: string;
        align?: 'left' | 'center' | 'right';
        padX?: number;
        padY?: number;
      },
    ) => {
      const size = opts?.size ?? 7;
      const padX = opts?.padX ?? 3;
      const padY = opts?.padY ?? 2.5;
      doc
        .fillColor(opts?.color ?? '#000000')
        .font(opts?.bold ? FONT_BOLD : FONT_REGULAR)
        .fontSize(size)
        .text(text, x + padX, yPos + padY, {
          width: Math.max(4, w - padX * 2),
          height: Math.max(6, h - padY * 2),
          align: opts?.align ?? 'left',
          ellipsis: true,
        });
    };

    const drawLabelValue = (
      label: string,
      value: string,
      x: number,
      yPos: number,
      w: number,
      h: number,
      size = 6.2,
    ) => {
      doc
        .fillColor('#000000')
        .font(FONT_BOLD)
        .fontSize(size)
        .text(label, x + 3, yPos + 1.8, {
          width: w - 6,
          continued: Boolean(value),
        });
      if (value) {
        doc
          .font(FONT_REGULAR)
          .text(` ${value}`, {
            width: w - 6,
            height: h - 3,
            ellipsis: true,
          });
      }
    };

    // 1. Top Header (Logo + Title + Atualização)
    const logoPath = resolveTemplateAsset('isp-logo.png');
    if (logoPath) {
      try {
        doc.image(logoPath, X0 + 2, 16, {fit: [92, 26]});
      } catch {
        cellText('ISP Serviços', X0 + 2, 20, 100, 20, {bold: true, size: 12});
      }
    } else {
      cellText('ISP Serviços', X0 + 2, 20, 100, 20, {bold: true, size: 12});
    }

    doc
      .fillColor('#000000')
      .font(FONT_BOLD)
      .fontSize(12.5)
      .text('APR - Análise Preliminar de Riscos', X0 + 120, 23, {width: 310, align: 'center'});
    doc
      .fillColor('#000000')
      .font(FONT_BOLD)
      .fontSize(6.8)
      .text('ATUALIZAÇÃO: 11/01/2026', X0 + W - 120, 27, {width: 120, align: 'right'});

    let y = 46;

    // Optional Stoppage Strip
    if (isStopped) {
      box(X0, y, W, 14, '#FEF2F2', '#B91C1C');
      cellText(
        `ATIVIDADE PARALISADA (DIREITO DE RECUSA): ${apr.motivoParalisacao || 'Condição insegura identificada.'}`,
        X0,
        y,
        W,
        14,
        {bold: true, size: 6.5, color: '#991B1B', padY: 3},
      );
      y += 15;
    }

    // 2. Local | Atividade | Data
    const metaH = isStopped ? 20 : 22;
    const localW = 215;
    const ativW = 232.28;
    const dataW = W - localW - ativW;
    box(X0, y, localW, metaH);
    drawLabelValue('Local:', `${localDisplay}${apr.cidade ? ` - ${apr.cidade}` : ''} (${apr.osContrato})`, X0, y, localW, metaH, 6.5);
    box(X0 + localW, y, ativW, metaH);
    drawLabelValue('Atividade:', atividadeDisplay, X0 + localW, y, ativW, metaH, 6.5);
    box(X0 + localW + ativW, y, dataW, metaH);
    drawLabelValue('Data:', dataDisplay, X0 + localW + ativW, y, dataW, metaH, 6.5);
    y += metaH;

    // 3. Banner 05 Passos
    box(X0, y, W, 12, '#D9D9D9');
    cellText(
      'SIGA OS 05 PASSOS DESCRITOS ABAIXO PARA UM EXCELENTE PLANEJAMENTO DE TAREFA',
      X0,
      y,
      W,
      12,
      {bold: true, size: 6.6, align: 'center', padY: 2.2},
    );
    y += 12;

    const thirdW = W / 3;
    const stepRow1H = 33;
    box(X0, y, thirdW, stepRow1H);
    drawLabelValue('1- O que fazer?', apr.passo1OQueFazer || apr.descricao || '', X0, y, thirdW, stepRow1H, 6.1);
    box(X0 + thirdW, y, thirdW, stepRow1H);
    drawLabelValue('2- Como fazer a tarefa?', apr.passo2ComoFazer || '', X0 + thirdW, y, thirdW, stepRow1H, 6.1);
    box(X0 + thirdW * 2, y, thirdW, stepRow1H);
    drawLabelValue('3- O que necessito para fazê-lo?', apr.passo3OQueNecessito || '', X0 + thirdW * 2, y, thirdW, stepRow1H, 6.1);
    y += stepRow1H;

    const stepRow2H = 31;
    box(X0, y, thirdW, stepRow2H);
    drawLabelValue('4- Como poderia ter um incidente?', apr.passo4ComoIncidente || '', X0, y, thirdW, stepRow2H, 6.1);
    box(X0 + thirdW, y, W - thirdW, stepRow2H);
    drawLabelValue('5- O que farei para evitar o incidente:', apr.passo5OQueFareiEvitar || '', X0 + thirdW, y, W - thirdW, stepRow2H, 6.1);
    y += stepRow2H;

    // 4. Banner Perguntas Prévias
    box(X0, y, W, 12, '#D9D9D9');
    cellText(
      'Se você responder "NÃO" em pelo menos uma das perguntas abaixo não comece o trabalho',
      X0,
      y,
      W,
      12,
      {bold: true, size: 6.6, align: 'center', padY: 2.2},
    );
    y += 12;

    const halfW = W / 2;
    const simW = 24;
    const naoW = 24;
    const qTextW = halfW - simW - naoW;
    const qRowH = 18;
    const getResp = (id: string) => perguntasPrevias.find((q) => q.id === id)?.resposta;

    for (const pairIdx of [0, 2, 4]) {
      const leftQ = ISP_PERGUNTAS_PREVIAS[pairIdx];
      const rightQ = ISP_PERGUNTAS_PREVIAS[pairIdx + 1];
      const leftAns = getResp(leftQ.id);
      const rightAns = getResp(rightQ.id);

      // Left half
      box(X0, y, simW, qRowH);
      cellText(leftAns === 'Sim' ? 'X Sim' : 'Sim', X0, y, simW, qRowH, {bold: leftAns === 'Sim', size: 6.1, align: 'center', padX: 1, padY: 5});
      box(X0 + simW, y, naoW, qRowH);
      cellText(leftAns === 'Não' ? 'X Não' : 'Não', X0 + simW, y, naoW, qRowH, {
        bold: leftAns === 'Não',
        color: leftAns === 'Não' ? '#B91C1C' : '#000000',
        size: 6.1,
        align: 'center',
        padX: 1,
        padY: 5,
      });
      box(X0 + simW + naoW, y, qTextW, qRowH);
      cellText(leftQ.pergunta, X0 + simW + naoW, y, qTextW, qRowH, {size: 6.0, padY: 1.5});

      // Right half
      const rx = X0 + halfW;
      box(rx, y, simW, qRowH);
      cellText(rightAns === 'Sim' ? 'X Sim' : 'Sim', rx, y, simW, qRowH, {bold: rightAns === 'Sim', size: 6.1, align: 'center', padX: 1, padY: 5});
      box(rx + simW, y, naoW, qRowH);
      cellText(rightAns === 'Não' ? 'X Não' : 'Não', rx + simW, y, naoW, qRowH, {
        bold: rightAns === 'Não',
        color: rightAns === 'Não' ? '#B91C1C' : '#000000',
        size: 6.1,
        align: 'center',
        padX: 1,
        padY: 5,
      });
      box(rx + simW + naoW, y, qTextW, qRowH);
      cellText(rightQ.pergunta, rx + simW + naoW, y, qTextW, qRowH, {size: 6.0, padY: 1.5});

      y += qRowH;
    }

    // 5. Banner Riscos (Dark bar)
    box(X0, y, W, 13, '#262626');
    cellText(
      'Marque com um X os principais riscos de Segurança e Saúde Ocupacional envolvidas na atividade',
      X0,
      y,
      W,
      13,
      {bold: true, size: 6.8, color: '#FFFFFF', align: 'center', padY: 3},
    );
    y += 13;

    const riskRowH = 12.5;
    const rNumW = 17;
    const rBoxW = 16;
    const rLabW = thirdW - rNumW - rBoxW;

    for (let rowIdx = 0; rowIdx < 11; rowIdx++) {
      const r1 = ISP_RISCOS_LISTA[rowIdx];
      const r2 = ISP_RISCOS_LISTA[rowIdx + 11];
      const r3 = ISP_RISCOS_LISTA[rowIdx + 22];
      const is32 = rowIdx === 9;
      const is33 = rowIdx === 10;

      const cols = [
        {num: r1.num, mark: riscosMarcados.includes(r1.num), label: r1.label},
        {num: r2.num, mark: riscosMarcados.includes(r2.num), label: r2.label},
        {
          num: r3 ? r3.num : is32 ? 32 : 33,
          mark: r3 ? riscosMarcados.includes(r3.num) : is32 ? Boolean(apr.risco32Texto) : Boolean(apr.risco33Texto),
          label: r3 ? r3.label : is32 ? apr.risco32Texto || '' : apr.risco33Texto || '',
        },
      ];

      cols.forEach((c, colIndex) => {
        const cx = X0 + colIndex * thirdW;
        box(cx, y, rNumW, riskRowH);
        cellText(String(c.num), cx, y, rNumW, riskRowH, {bold: true, size: 6.5, align: 'center', padX: 1, padY: 2.8});
        box(cx + rNumW, y, rBoxW, riskRowH);
        if (c.mark) {
          cellText('X', cx + rNumW, y, rBoxW, riskRowH, {bold: true, size: 7, align: 'center', padX: 1, padY: 2.5});
        }
        box(cx + rNumW + rBoxW, y, rLabW, riskRowH);
        cellText(c.label, cx + rNumW + rBoxW, y, rLabW, riskRowH, {size: 6.5, padY: 2.8});
      });

      y += riskRowH;
    }

    // 6. Banner EPIs
    box(X0, y, W, 12, '#D9D9D9');
    cellText(
      'Marque com X os principais Equipamentos de Proteção Individual necessários',
      X0,
      y,
      W,
      12,
      {bold: true, size: 6.8, align: 'center', padY: 2.5},
    );
    y += 12;

    const epiRowH = 12.5;
    const epiGroupW = 138;
    const epiBoxW = 16;
    const epiLabW = epiGroupW - epiBoxW;
    const outrosW = W - epiGroupW * 3;
    const epiStartY = y;

    for (let rowIdx = 0; rowIdx < 6; rowIdx++) {
      const items = [
        ISP_EPIS_LISTA[rowIdx],
        ISP_EPIS_LISTA[rowIdx + 6],
        ISP_EPIS_LISTA[rowIdx + 12],
      ];
      items.forEach((item, colIndex) => {
        const cx = X0 + colIndex * epiGroupW;
        box(cx, y, epiBoxW, epiRowH);
        if (episMarcados.includes(item.id)) {
          cellText('X', cx, y, epiBoxW, epiRowH, {bold: true, size: 7, align: 'center', padX: 1, padY: 2.5});
        }
        box(cx + epiBoxW, y, epiLabW, epiRowH);
        cellText(item.label, cx + epiBoxW, y, epiLabW, epiRowH, {size: 6.5, padY: 2.8});
      });
      y += epiRowH;
    }
    // Outros box spanning 6 rows
    box(X0 + epiGroupW * 3, epiStartY, outrosW, epiRowH * 6);
    drawLabelValue('Outros:', apr.episOutros || '', X0 + epiGroupW * 3, epiStartY, outrosW, epiRowH * 6, 6.5);

    // 7. Banner Medidas de Controle
    box(X0, y, W, 12, '#D9D9D9');
    cellText(
      'Marque com X as principais medidas de controle adotadas',
      X0,
      y,
      W,
      12,
      {bold: true, size: 6.8, align: 'center', padY: 2.5},
    );
    y += 12;

    const ctrlRowH = 13;
    const ctrlBoxW = 16;
    const ctrlLabW = thirdW - ctrlBoxW;

    for (let rowIdx = 0; rowIdx < 4; rowIdx++) {
      const c1 = ISP_CONTROLES_LISTA[rowIdx];
      const c2 = ISP_CONTROLES_LISTA[rowIdx + 4];
      const c3 = ISP_CONTROLES_LISTA[rowIdx + 8];
      const cols = [
        {mark: controlesMarcados.includes(c1.id), label: c1.label},
        {mark: controlesMarcados.includes(c2.id), label: c2.label},
        {
          mark: c3 ? controlesMarcados.includes(c3.id) : Boolean(apr.controleExtraTexto),
          label: c3 ? c3.label : apr.controleExtraTexto || '',
        },
      ];
      cols.forEach((c, colIndex) => {
        const cx = X0 + colIndex * thirdW;
        box(cx, y, ctrlBoxW, ctrlRowH);
        if (c.mark) {
          cellText('X', cx, y, ctrlBoxW, ctrlRowH, {bold: true, size: 7, align: 'center', padX: 1, padY: 2.8});
        }
        box(cx + ctrlBoxW, y, ctrlLabW, ctrlRowH);
        cellText(c.label, cx + ctrlBoxW, y, ctrlLabW, ctrlRowH, {size: 6.4, padY: 3});
      });
      y += ctrlRowH;
    }

    // Outras medidas de controle
    const outrasH = 17;
    box(X0, y, W, outrasH);
    drawLabelValue('Outras medidas de controle:', apr.outrasMedidasControle || '', X0, y, W, outrasH, 6.6);
    y += outrasH;

    // 8. Participantes da atividade
    box(X0, y, W, 12, '#D9D9D9');
    cellText('Participantes da atividade', X0, y, W, 12, {bold: true, size: 6.8, align: 'center', padY: 2.5});
    y += 12;

    const pNumW = 18;
    const pNomeW = 225;
    const pFuncW = 135;
    const pAssW = W - pNumW - pNomeW - pFuncW;
    box(X0, y, pNumW, 12);
    cellText('#', X0, y, pNumW, 12, {bold: true, size: 6.5, align: 'center', padX: 1, padY: 2.5});
    box(X0 + pNumW, y, pNomeW, 12);
    cellText('Nome', X0 + pNumW, y, pNomeW, 12, {bold: true, size: 6.8, align: 'center', padY: 2.5});
    box(X0 + pNumW + pNomeW, y, pFuncW, 12);
    cellText('Função', X0 + pNumW + pNomeW, y, pFuncW, 12, {bold: true, size: 6.8, align: 'center', padY: 2.5});
    box(X0 + pNumW + pNomeW + pFuncW, y, pAssW, 12);
    cellText('Assinaturas', X0 + pNumW + pNomeW + pFuncW, y, pAssW, 12, {bold: true, size: 6.8, align: 'center', padY: 2.5});
    y += 12;

    const pRowH = isStopped ? 13 : 14.5;
    for (let i = 0; i < 10; i++) {
      const p = participantes[i];
      box(X0, y, pNumW, pRowH);
      cellText(String(i + 1), X0, y, pNumW, pRowH, {bold: true, size: 6.5, align: 'center', padX: 1, padY: 3.5});
      box(X0 + pNumW, y, pNomeW, pRowH);
      if (p?.nome) {
        cellText(p.nome, X0 + pNumW, y, pNomeW, pRowH, {size: 6.6, padY: 3.5});
      }
      box(X0 + pNumW + pNomeW, y, pFuncW, pRowH);
      if (p?.funcao) {
        cellText(p.funcao, X0 + pNumW + pNomeW, y, pFuncW, pRowH, {size: 6.6, padY: 3.5});
      }
      box(X0 + pNumW + pNomeW + pFuncW, y, pAssW, pRowH);
      if (p?.assinaturaDataUrl) {
        const sigBuf = decodeDataUrl(p.assinaturaDataUrl);
        if (sigBuf) {
          try {
            doc.image(sigBuf, X0 + pNumW + pNomeW + pFuncW + 4, y + 1, {
              fit: [pAssW - 8, pRowH - 2],
              align: 'center',
              valign: 'center',
            });
          } catch {
            // Ignore malformed image
          }
        }
      }
      y += pRowH;
    }

    // 9. Supervisor (Intact Digital Signature from Official Template)
    box(X0, y, W, 12, '#D9D9D9');
    cellText('Supervisor', X0, y, W, 12, {bold: true, size: 6.8, align: 'center', padY: 2.5});
    y += 12;

    const supH = Number((W * 0.1047).toFixed(2));
    const supPath = resolveTemplateAsset('supervisor-assinatura.png');
    if (supPath) {
      try {
        doc.image(supPath, X0, y, {width: W, height: supH});
      } catch {
        box(X0, y, W, supH);
        cellText('CELSO VIEIRA LEONARDO - TST / Eletrotécnica / Telecom / TI', X0, y + 20, W, 20, {bold: true, align: 'center'});
      }
    } else {
      box(X0, y, W, supH);
      cellText('CELSO VIEIRA LEONARDO - TST / Eletrotécnica / Telecom / TI', X0, y + 20, W, 20, {bold: true, align: 'center'});
    }
    y += supH;

    // 10. Autentique Footer
    const autH = Number((W * 0.0854).toFixed(2));
    const autPath = resolveTemplateAsset('autentique-rodape.png');
    if (autPath) {
      try {
        doc.image(autPath, X0, y + 4, {width: W, height: autH});
      } catch {
        // Ignore missing footer
      }
    }

    // 11. Subtle Field Audit Line at bottom margin of Page 1
    const gpsSummary = apr.gps
      ? `GPS ${apr.gps.lat.toFixed(5)}, ${apr.gps.lng.toFixed(5)} (~${apr.gps.precisao}m)`
      : 'GPS não capturado';
    doc
      .fillColor('#475569')
      .font(FONT_REGULAR)
      .fontSize(5.8)
      .text(
        `Emissão Digital: ${apr.id} · Emissor: ${apr.executorNome} (CPF ${apr.executorCPF}) · ${gpsSummary} · Hash: ${apr.integrityHash.slice(0, 32)}...`,
        X0,
        y + 4 + autH + 4,
        {width: W, align: 'center'},
      );

    // Page 2: Field Photos & Complete Audit Trail (only if photos exist)
    if (apr.fotos && apr.fotos.length > 0) {
      doc.addPage();
      let p2y = 32;
      doc.rect(X0, p2y, W, 38).fill('#0F172A');
      doc.fillColor('#F59E0B').font(FONT_BOLD).fontSize(8).text('ANEXO DE AUDITORIA & EVIDÊNCIAS DE CAMPO', X0 + 12, p2y + 8);
      doc.fillColor('#FFFFFF').font(FONT_BOLD).fontSize(12).text(`APR ${apr.id} · ${apr.osContrato}`, X0 + 12, p2y + 19);
      p2y += 50;

      doc.fillColor('#0F172A').font(FONT_BOLD).fontSize(9).text('Dados de Rastreabilidade', X0, p2y);
      p2y += 14;
      doc.fillColor('#334155').font(FONT_REGULAR).fontSize(8.5).text(`Técnico Emissor: ${apr.executorNome} (CPF ${apr.executorCPF})`, X0, p2y);
      p2y += 13;
      doc.text(`Local / Cidade: ${localDisplay} — ${apr.cidade}`, X0, p2y);
      p2y += 13;
      doc.text(`Data/Hora Emissão: ${new Date(apr.createdAt).toLocaleString('pt-BR')}`, X0, p2y);
      p2y += 13;
      doc.text(
        apr.gps
          ? `Coordenadas GPS: ${apr.gps.lat.toFixed(6)}, ${apr.gps.lng.toFixed(6)} (precisão ~${apr.gps.precisao} m)`
          : 'Coordenadas GPS: Não capturado pelo dispositivo',
        X0,
        p2y,
      );
      p2y += 13;
      doc.fillColor('#64748B').font(FONT_REGULAR).fontSize(7.5).text(`Hash SHA-256 Completo: ${apr.integrityHash}`, X0, p2y, {width: W});
      p2y += 22;

      doc.fillColor('#0F172A').font(FONT_BOLD).fontSize(9.5).text('Evidências Fotográficas de Campo', X0, p2y);
      p2y += 16;

      const thumbW = 172;
      const thumbH = 128;
      let col = 0;
      for (const foto of apr.fotos) {
        const imgBuf = decodeDataUrl(foto.dataUrl);
        if (!imgBuf) continue;
        const x = X0 + col * (thumbW + 15);
        try {
          doc.roundedRect(x, p2y, thumbW, thumbH, 4).strokeColor('#CBD5E1').lineWidth(0.75).stroke();
          doc.image(imgBuf, x + 2, p2y + 2, {fit: [thumbW - 4, thumbH - 4], align: 'center', valign: 'center'});
          doc.fillColor('#334155').font(FONT_REGULAR).fontSize(8).text(foto.legenda || 'Evidência de campo', x, p2y + thumbH + 5, {width: thumbW});
        } catch {
          // Ignore invalid photo
        }
        col++;
        if (col >= 3) {
          col = 0;
          p2y += thumbH + 26;
        }
      }
    }

    doc.end();
  });

  // Optionally merge additional uploaded PDF pages if user explicitly enabled that option in Modelo Oficial
  const activeTemplate = readTemplate();
  if (
    activeTemplate &&
    activeTemplate.ativo &&
    activeTemplate.anexarPdfModelo &&
    activeTemplate.arquivoModeloMime === 'application/pdf' &&
    fs.existsSync(TEMPLATE_DOC_FILE)
  ) {
    try {
      const mergedPdf = await PdfLibDocument.load(basePdfBuffer);
      const templateBytes = fs.readFileSync(TEMPLATE_DOC_FILE);
      const templatePdf = await PdfLibDocument.load(templateBytes, {ignoreEncryption: true});
      const pages = await mergedPdf.copyPages(templatePdf, templatePdf.getPageIndices());
      for (const page of pages) {
        mergedPdf.addPage(page);
      }
      const mergedBytes = await mergedPdf.save();
      return Buffer.from(mergedBytes);
    } catch {
      return basePdfBuffer;
    }
  }

  return basePdfBuffer;
}

async function sendViaResendApi(
  apiKey: string,
  from: string,
  to: string,
  subject: string,
  text: string,
  filename: string,
  pdfBuffer: Buffer,
): Promise<{sent: boolean; error?: string}> {
  try {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject,
        text,
        attachments: [
          {
            filename,
            content: pdfBuffer.toString('base64'),
          },
        ],
      }),
    });
    if (!resp.ok) {
      const errBody = await resp.text().catch(() => '');
      return {sent: false, error: `Resend HTTP ${resp.status}: ${errBody.slice(0, 140)}`};
    }
    return {sent: true};
  } catch (err) {
    return {sent: false, error: err instanceof Error ? err.message : 'Erro ao conectar à API Resend'};
  }
}

async function sendMailWithFallback(
  smtp: SmtpConfig,
  payload: {
    subject: string;
    text: string;
    attachments?: Array<{filename: string; content: Buffer; contentType: string}>;
  },
): Promise<{sent: boolean; mode?: string; messageId?: string; error?: string}> {
  if (smtp.resendApiKey) {
    const primaryAttachment = payload.attachments?.[0];
    const resendRes = await sendViaResendApi(
      smtp.resendApiKey,
      smtp.from,
      smtp.to,
      payload.subject,
      payload.text,
      primaryAttachment?.filename || 'APR.pdf',
      primaryAttachment?.content || Buffer.alloc(0),
    );
    if (resendRes.sent) {
      return {sent: true, mode: 'HTTPS API (Resend)'};
    }
    if (!smtp.pass) {
      return {sent: false, error: resendRes.error};
    }
  }

  const attempts = buildSmtpAttempts({host: smtp.host, port: smtp.port, secure: smtp.secure});
  let lastErr: unknown = null;

  for (const attempt of attempts) {
    try {
      const transporter = createSmtpTransporter(smtp, attempt.port, attempt.secure);
      try {
        const info = await transporter.sendMail({
          from: smtp.from,
          to: smtp.to,
          subject: payload.subject,
          text: payload.text,
          attachments: payload.attachments,
        });
        return {sent: true, mode: attempt.mode, messageId: info?.messageId};
      } catch (mailErr) {
        const msg = String((mailErr as {message?: string})?.message || '').toLowerCase();
        const code = (mailErr as {responseCode?: number})?.responseCode;
        const senderMismatch =
          smtp.user &&
          smtp.from.toLowerCase() !== smtp.user.toLowerCase() &&
          (code === 553 || code === 550 || msg.includes('sender') || msg.includes('not owned') || msg.includes('from'));
        if (senderMismatch) {
          const info = await transporter.sendMail({
            from: smtp.user,
            replyTo: smtp.from,
            to: smtp.to,
            subject: payload.subject,
            text: payload.text,
            attachments: payload.attachments,
          });
          return {sent: true, mode: attempt.mode, messageId: info?.messageId};
        }
        throw mailErr;
      }
    } catch (err) {
      lastErr = err;
      if (isAuthError(err)) {
        break;
      }
    }
  }

  const diag = diagnoseSmtpError(lastErr, smtp.host, smtp.port);
  return {sent: false, error: `${diag.summary} ${diag.hint}`};
}

async function sendAprEmail(
  apr: StoredApr,
  pdfBuffer: Buffer,
  smtp: SmtpConfig,
): Promise<{sent: boolean; destinatario: string; mode?: string; messageId?: string; error?: string}> {
  const dataStr = apr.dataAbertura || apr.aberturaEm || '';
  const dataCurta = (dataStr.split(',')[0] || dataStr.split(' ')[0] || '').trim();
  const statusTag = apr.status === 'paralisacao' ? '[PARALISAÇÃO] ' : '';
  const subject = sanitizeHeaderLine(`${statusTag}${apr.executorNome} - ${dataCurta} - ${apr.cidade} (${apr.id})`, 220);
  const safeTech = apr.executorNome.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeDate = dataCurta.replace(/\//g, '-');
  const filename = sanitizeFilename(`APR_${apr.id}_${safeTech}_${safeDate}.pdf`);

  const gpsLine = apr.gps
    ? `https://maps.google.com/?q=${apr.gps.lat.toFixed(6)},${apr.gps.lng.toFixed(6)} (precisão ~${apr.gps.precisao}m)`
    : 'Não capturado';

  const localDisplay = apr.local || apr.endereco || '';
  const atividadeDisplay = apr.atividade || apr.servico || '';
  const participantesCount = Array.isArray(apr.participantes) ? apr.participantes.length : 1;

  const bodyLines = [
    'Prezados,',
    '',
    apr.status === 'paralisacao'
      ? 'ALERTA DE SEGURANÇA: Foi registrada uma PARALISAÇÃO / DIREITO DE RECUSA em campo.'
      : 'Segue em anexo a Análise Preliminar de Riscos (APR - Modelo ISP Serviços) preenchida e assinada eletronicamente.',
    '',
    `Identificação: ${apr.id}`,
    `Status: ${apr.status === 'paralisacao' ? 'PARALISAÇÃO / IMPEDIMENTO' : 'AUTORIZADA'}`,
    `Serviço: ${apr.servico}`,
    `Atividade: ${atividadeDisplay}`,
    `O.S. / Contrato: ${apr.osContrato}`,
    `Local / Cidade: ${localDisplay} - ${apr.cidade}`,
    `Responsável Emissor: ${apr.executorNome} (CPF ${apr.executorCPF})`,
    `Participantes Assinados: ${participantesCount}`,
    `Supervisor Responsável (Assinatura Digital Original): Celso Vieira Leonardo`,
    `Data/Hora: ${dataStr}`,
    `Localização GPS: ${gpsLine}`,
    `Evidências Fotográficas: ${apr.fotos.length} foto(s) anexada(s) ao PDF`,
    `Hash de Integridade (SHA-256): ${apr.integrityHash}`,
  ];

  if (apr.status === 'paralisacao' && apr.motivoParalisacao) {
    bodyLines.push('', `Motivo da Paralisação: ${apr.motivoParalisacao}`);
  }

  bodyLines.push('', 'E-mail enviado automaticamente pelo APR Digital Pro Telecom.');
  const textBody = bodyLines.join('\n');

  const sendRes = await sendMailWithFallback(smtp, {
    subject,
    text: textBody,
    attachments: [
      {
        filename,
        content: pdfBuffer,
        contentType: 'application/pdf',
      },
    ],
  });

  if (sendRes.sent) {
    return {sent: true, destinatario: smtp.to, mode: sendRes.mode, messageId: sendRes.messageId};
  }
  return {sent: false, destinatario: smtp.to, error: sendRes.error};
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({limit: '16mb'}));

  const configuredCorsOrigins = (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const allowedMobileOrigins = new Set<string>([
    'capacitor://localhost',
    'ionic://localhost',
    'https://localhost',
    'http://localhost',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    ...configuredCorsOrigins,
  ]);

  app.use('/api', (req: Request, res: Response, next) => {
    const origin = (req.headers.origin || '').trim().replace(/\/+$/, '');
    if (origin && allowedMobileOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Device-Token');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // --- Master PC Access Control & Seat-Limited APK Licensing Routes ---
  const requireAdminAuth = (req: Request, res: Response, next: () => void) => {
    if (!verifyAdminBearerToken(req.headers.authorization)) {
      res.status(401).json({erro: 'Sessão de administrador inválida ou expirada. Faça login no Painel Mestre.'});
      return;
    }
    next();
  };

  app.get('/api/access/status', (req: Request, res: Response) => {
    const token = typeof req.headers['x-device-token'] === 'string' ? req.headers['x-device-token'] : undefined;
    res.json(getPublicAccessStatus(token));
  });

  app.post('/api/access/activate', (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const result = activateDeviceWithKey({
      keyCode: String(body.keyCode || ''),
      deviceFingerprint: String(body.deviceFingerprint || ''),
      deviceName: String(body.deviceName || ''),
      technicianName: String(body.technicianName || ''),
    });
    if (!result.ok) {
      res.status(result.statusCode).json({erro: result.error});
      return;
    }
    res.status(201).json({
      ok: true,
      deviceToken: result.deviceToken,
      device: result.device,
    });
    appendActivityLog({
      category: 'license',
      action: 'license.device_activated',
      actor: result.device.technicianName,
      summary: `Aparelho "${result.device.deviceName}" ativado com chave ${result.device.keyCodeUsed}.`,
      metadata: {deviceId: result.device.id},
    });
  });

  app.get('/api/admin/status', (_req: Request, res: Response) => {
    res.json(getAdminAuthStatus());
  });

  app.post('/api/admin/setup', (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const password = String(body.password || '');
    const setupRes = setupInitialAdminPassword(password);
    if (!setupRes.ok) {
      res.status(409).json({erro: setupRes.error || 'Não foi possível definir a senha mestre.'});
      return;
    }
    const session = issueAdminBearerToken();
    appendActivityLog({
      category: 'admin',
      action: 'admin.password_initialized',
      actor: 'admin',
      summary: 'Senha mestre inicial configurada no servidor.',
    });
    res.status(201).json({ok: true, token: session.token, expiresAt: session.expiresAt});
  });

  app.post('/api/admin/login', (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const password = String(body.password || '');
    if (!verifyAdminPassword(password)) {
      appendActivityLog({
        category: 'admin',
        action: 'admin.login_failed',
        level: 'warning',
        actor: 'admin',
        summary: 'Tentativa de autenticação no Painel Mestre com senha incorreta.',
      });
      res.status(401).json({erro: 'Senha mestre incorreta.'});
      return;
    }
    const session = issueAdminBearerToken();
    appendActivityLog({
      category: 'admin',
      action: 'admin.login_success',
      actor: 'admin',
      summary: 'Sessão autenticada iniciada no Painel Mestre.',
    });
    res.json({ok: true, token: session.token, expiresAt: session.expiresAt});
  });

  app.get('/api/admin/access/overview', requireAdminAuth, (_req: Request, res: Response) => {
    res.json(getAdminAccessOverview());
  });

  app.put('/api/admin/access/settings', requireAdminAuth, (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const store = readAccessStore();

    if (typeof body.maxSeats === 'number' || typeof body.maxSeats === 'string') {
      const parsedSeats = Number(body.maxSeats);
      if (!Number.isInteger(parsedSeats) || parsedSeats < 1 || parsedSeats > 500) {
        res.status(400).json({erro: 'O limite de acessos deve ser um número inteiro entre 1 e 500.'});
        return;
      }
      store.maxSeats = parsedSeats;
    }
    if (typeof body.requireDeviceActivation === 'boolean') {
      store.requireDeviceActivation = body.requireDeviceActivation;
    }
    if (typeof body.organizationName === 'string' && body.organizationName.trim()) {
      store.organizationName = body.organizationName.trim().slice(0, 120);
    }
    if (typeof body.cloudServerUrl === 'string') {
      const rawUrl = body.cloudServerUrl.trim().replace(/\/+$/, '');
      if (rawUrl) {
        try {
          const u = new URL(rawUrl);
          if (u.protocol !== 'https:' && !(u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'))) {
            res.status(400).json({erro: 'A URL do servidor em nuvem deve começar com https://'});
            return;
          }
          store.cloudServerUrl = u.origin + u.pathname.replace(/\/+$/, '');
        } catch {
          res.status(400).json({erro: 'URL do servidor em nuvem inválida.'});
          return;
        }
      } else {
        store.cloudServerUrl = '';
      }
    }

    writeAccessStore(store);
    appendActivityLog({
      category: 'license',
      action: 'license.settings_updated',
      actor: 'admin',
      summary: `Política atualizada: cota máxima ${store.maxSeats} vaga(s), ativação obrigatória ${
        store.requireDeviceActivation ? 'ativada' : 'desativada'
      }.`,
      metadata: {
        maxSeats: store.maxSeats,
        requireDeviceActivation: store.requireDeviceActivation,
      },
    });
    res.json({ok: true, overview: getAdminAccessOverview()});
  });

  app.post('/api/admin/access/keys', requireAdminAuth, (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const label = String(body.label || 'Equipe de Campo').trim().slice(0, 80) || 'Equipe de Campo';
    const rawMaxUses = Number(body.maxUses ?? 0);
    const maxUses = Number.isInteger(rawMaxUses) && rawMaxUses >= 0 && rawMaxUses <= 500 ? rawMaxUses : 0;
    const expiresDays = Number(body.expiresDays ?? 0);
    const expiresAt =
      Number.isFinite(expiresDays) && expiresDays > 0 && expiresDays <= 3650
        ? new Date(Date.now() + expiresDays * 24 * 60 * 60 * 1000).toISOString()
        : undefined;

    const store = readAccessStore();
    const newKey = {
      id: `KEY-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      code: generateEnrollmentKeyCode(),
      label,
      maxUses,
      usedCount: 0,
      active: true,
      createdAt: new Date().toISOString(),
      expiresAt,
    };
    store.enrollmentKeys.unshift(newKey);
    writeAccessStore(store);
    appendActivityLog({
      category: 'license',
      action: 'license.key_created',
      actor: 'admin',
      summary: `Nova chave de liberação criada (${newKey.code} — ${newKey.label}).`,
      metadata: {keyId: newKey.id, maxUses},
    });
    res.status(201).json({ok: true, key: newKey, overview: getAdminAccessOverview()});
  });

  app.post('/api/admin/access/keys/:id/revoke', requireAdminAuth, (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    const store = readAccessStore();
    const idx = store.enrollmentKeys.findIndex((k) => k.id === id);
    if (idx === -1) {
      res.status(404).json({erro: 'Chave não encontrada.'});
      return;
    }
    const nextActive = !store.enrollmentKeys[idx].active;
    store.enrollmentKeys[idx] = {
      ...store.enrollmentKeys[idx],
      active: nextActive,
    };
    writeAccessStore(store);
    appendActivityLog({
      category: 'license',
      action: nextActive ? 'license.key_reactivated' : 'license.key_revoked',
      actor: 'admin',
      summary: `Chave ${store.enrollmentKeys[idx].code} ${nextActive ? 'reativada' : 'revogada'}.`,
      metadata: {keyId: id},
    });
    res.json({ok: true, overview: getAdminAccessOverview()});
  });

  app.post('/api/admin/access/devices/:id/toggle', requireAdminAuth, (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    const store = readAccessStore();
    const idx = store.devices.findIndex((d) => d.id === id);
    if (idx === -1) {
      res.status(404).json({erro: 'Aparelho não encontrado.'});
      return;
    }
    const target = store.devices[idx];
    if (target.status === 'revoked') {
      const activeSeats = countActiveSeats(store);
      if (activeSeats >= store.maxSeats) {
        res.status(409).json({
          erro: `Limite atual de ${store.maxSeats} acesso(s) já está ocupado. Aumente o limite antes de reativar este aparelho.`,
        });
        return;
      }
      store.devices[idx] = {...target, status: 'active'};
    } else {
      store.devices[idx] = {...target, status: 'revoked'};
    }
    writeAccessStore(store);
    appendActivityLog({
      category: 'license',
      action: store.devices[idx].status === 'active' ? 'license.device_reactivated' : 'license.device_revoked',
      actor: 'admin',
      summary: `Aparelho "${target.deviceName}" (${target.technicianName}) ${
        store.devices[idx].status === 'active' ? 'reativado' : 'bloqueado'
      }.`,
      metadata: {deviceId: id},
    });
    res.json({ok: true, overview: getAdminAccessOverview()});
  });

  app.delete('/api/admin/access/devices/:id', requireAdminAuth, (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    const store = readAccessStore();
    const target = store.devices.find((d) => d.id === id);
    const before = store.devices.length;
    store.devices = store.devices.filter((d) => d.id !== id);
    if (store.devices.length === before) {
      res.status(404).json({erro: 'Aparelho não encontrado.'});
      return;
    }
    writeAccessStore(store);
    appendActivityLog({
      category: 'license',
      action: 'license.device_deleted',
      actor: 'admin',
      summary: `Aparelho "${target?.deviceName || id}" removido da cota de licenças.`,
      metadata: {deviceId: id},
    });
    res.json({ok: true, overview: getAdminAccessOverview()});
  });

  app.get('/api/admin/access/stats', requireAdminAuth, (req: Request, res: Response) => {
    const rawRange = String(req.query.range || '14d').trim().toLowerCase();
    const range: '7d' | '14d' | '30d' | '6m' =
      rawRange === '7d' || rawRange === '14d' || rawRange === '30d' || rawRange === '6m'
        ? rawRange
        : '14d';

    const aprs = readAprs();
    const now = new Date();
    const pad2 = (n: number) => String(n).padStart(2, '0');
    const monthShortNames = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

    const buckets = new Map<
      string,
      {key: string; label: string; total: number; autorizadas: number; paralisacoes: number}
    >();

    if (range === '6m') {
      for (let offset = 5; offset >= 0; offset--) {
        const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
        const key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
        const label = `${monthShortNames[d.getMonth()]}/${String(d.getFullYear()).slice(-2)}`;
        buckets.set(key, {key, label, total: 0, autorizadas: 0, paralisacoes: 0});
      }
    } else {
      const days = range === '7d' ? 7 : range === '30d' ? 30 : 14;
      for (let offset = days - 1; offset >= 0; offset--) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
        const key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
        const label = `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`;
        buckets.set(key, {key, label, total: 0, autorizadas: 0, paralisacoes: 0});
      }
    }

    let inPeriodTotal = 0;
    let autorizadasCount = 0;
    let paralisacoesCount = 0;
    let emailsEnviadosCount = 0;
    const technicians = new Set<string>();
    const serviceCounts = new Map<string, number>();

    for (const apr of aprs) {
      const parsedDate = new Date(apr.createdAt || '');
      if (Number.isNaN(parsedDate.getTime())) continue;
      const key =
        range === '6m'
          ? `${parsedDate.getFullYear()}-${pad2(parsedDate.getMonth() + 1)}`
          : `${parsedDate.getFullYear()}-${pad2(parsedDate.getMonth() + 1)}-${pad2(parsedDate.getDate())}`;

      const bucket = buckets.get(key);
      if (!bucket) continue;

      bucket.total += 1;
      inPeriodTotal += 1;
      if (apr.status === 'paralisacao') {
        bucket.paralisacoes += 1;
        paralisacoesCount += 1;
      } else {
        bucket.autorizadas += 1;
        autorizadasCount += 1;
      }
      if (apr.emailStatus === 'sent') {
        emailsEnviadosCount += 1;
      }
      if (apr.executorNome && apr.executorNome.trim()) {
        technicians.add(apr.executorNome.trim().toLowerCase());
      }
      const svc = (apr.servico || 'Outros').trim();
      serviceCounts.set(svc, (serviceCounts.get(svc) || 0) + 1);
    }

    const topServices = Array.from(serviceCounts.entries())
      .map(([servico, count]) => ({servico, count}))
      .sort((a, b) => b.count - a.count)
      .slice(0, 4);

    res.json({
      range,
      summary: {
        totalAprs: aprs.length,
        inPeriodTotal,
        autorizadasCount,
        paralisacoesCount,
        emailsEnviadosCount,
        uniqueTechnicians: technicians.size,
      },
      series: Array.from(buckets.values()),
      topServices,
      generatedAt: new Date().toISOString(),
    });
  });

  const getBackupDataSources = () => ({
    aprs: readAprs() as unknown as Array<Record<string, unknown>>,
    template: readTemplate() as unknown as Record<string, unknown> | null,
    smtpSummary: cachedSmtpDiagnostic?.result
      ? ({
          status: cachedSmtpDiagnostic.result.status,
          provider: cachedSmtpDiagnostic.result.provider,
          host: cachedSmtpDiagnostic.result.host,
          port: cachedSmtpDiagnostic.result.port,
          mode: cachedSmtpDiagnostic.result.mode,
          userMasked: cachedSmtpDiagnostic.result.userMasked,
          toMasked: cachedSmtpDiagnostic.result.toMasked,
          checkedAt: cachedSmtpDiagnostic.result.checkedAt,
        } as Record<string, unknown>)
      : null,
  });

  app.get('/api/admin/backup/overview', requireAdminAuth, (_req: Request, res: Response) => {
    const aprsCount = readAprs().length;
    res.json(getAdminBackupOverview(aprsCount));
  });

  app.put('/api/admin/backup/config', requireAdminAuth, (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const patch: {
      enabled?: boolean;
      intervalHours?: 6 | 12 | 24 | 72 | 168;
      retentionCount?: number;
      includePhotos?: boolean;
    } = {};

    if (typeof body.enabled === 'boolean') {
      patch.enabled = body.enabled;
    }
    if (body.intervalHours !== undefined) {
      const parsedInterval = Number(body.intervalHours);
      if (!isValidIntervalHours(parsedInterval)) {
        res.status(400).json({erro: 'Intervalo inválido. Use 6, 12, 24, 72 ou 168 horas.'});
        return;
      }
      patch.intervalHours = parsedInterval;
    }
    if (body.retentionCount !== undefined) {
      const parsedRetention = Number(body.retentionCount);
      if (!Number.isInteger(parsedRetention) || parsedRetention < 1 || parsedRetention > 30) {
        res.status(400).json({erro: 'A retenção deve ser um número inteiro entre 1 e 30 backups.'});
        return;
      }
      patch.retentionCount = parsedRetention;
    }
    if (typeof body.includePhotos === 'boolean') {
      patch.includePhotos = body.includePhotos;
    }

    const config = updateBackupScheduleConfig(patch);
    const aprsCount = readAprs().length;
    res.json({ok: true, config, overview: getAdminBackupOverview(aprsCount)});
  });

  app.post('/api/admin/backup/run', requireAdminAuth, (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const includePhotosOverride =
      typeof body.includePhotos === 'boolean' ? body.includePhotos : undefined;
    try {
      const sources = getBackupDataSources();
      const snapshot = createBackupSnapshot(sources, 'manual_snapshot', includePhotosOverride);
      res.status(201).json({
        ok: true,
        snapshot,
        overview: getAdminBackupOverview(sources.aprs.length),
      });
    } catch (err) {
      res.status(500).json({
        erro: err instanceof Error ? err.message : 'Não foi possível gerar o snapshot de backup.',
      });
    }
  });

  app.get('/api/admin/backup/export', requireAdminAuth, (req: Request, res: Response) => {
    const includePhotos = req.query.includePhotos !== 'false' && req.query.includePhotos !== '0';
    const sources = getBackupDataSources();
    const {payload, counts} = buildBackupPayload(sources, {
      includePhotos,
      trigger: 'manual_download',
    });

    appendActivityLog({
      category: 'backup',
      action: 'backup.manual_export',
      actor: 'admin',
      summary: `Backup JSON completo baixado pelo administrador (${counts.aprs} APRs, ${counts.devices} aparelhos, ${counts.logs} logs).`,
      metadata: {includePhotos, aprs: counts.aprs, devices: counts.devices, logs: counts.logs},
    });

    const fileName = formatBackupDownloadFileName(new Date());
    const serialized = JSON.stringify(payload, null, 2);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(serialized);
  });

  app.get('/api/admin/backup/snapshots/:id/download', requireAdminAuth, (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    const target = getSnapshotForDownload(id);
    if (!target) {
      res.status(404).json({erro: 'Snapshot de backup não encontrado.'});
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFilename(target.fileName)}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(target.filePath);
  });

  app.delete('/api/admin/backup/snapshots/:id', requireAdminAuth, (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    const deleted = deleteBackupSnapshot(id);
    if (!deleted) {
      res.status(404).json({erro: 'Snapshot de backup não encontrado.'});
      return;
    }
    res.json({ok: true, overview: getAdminBackupOverview(readAprs().length)});
  });

  app.get('/api/admin/mobile-build/status', requireAdminAuth, async (_req: Request, res: Response) => {
    const cfg = getMobileBuildEnvConfig();
    console.info(
      `[MOBILE BUILD API] GET /status -> configured=${cfg.configured} missing=[${cfg.missingVars.join(',')}]`,
    );
    if (!cfg.configured) {
      res.json({...cfg, runs: []});
      return;
    }
    try {
      const {runs, apiError} = await fetchRecentWorkflowRuns(cfg);
      if (apiError) {
        console.warn(`[MOBILE BUILD API] GitHub API warning: ${apiError}`);
      }
      res.json({...cfg, runs, apiError});
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao consultar GitHub Actions.';
      console.error(`[MOBILE BUILD API] Erro ao consultar GitHub Actions: ${msg}`);
      res.json({
        ...cfg,
        runs: [],
        apiError: msg,
      });
    }
  });

  app.get('/api/admin/mobile-build/diagnostics', requireAdminAuth, async (_req: Request, res: Response) => {
    try {
      const report = await runGithubBuildDiagnostics();
      console.info(
        `[GITHUB DIAGNOSTIC] status=${report.overallStatus} repo=${report.owner || '-'}/${report.repo || '-'} tokenType=${report.tokenType} scopes=[${report.detectedScopes.join(',')}] missingScopes=[${report.missingScopes.join(',')}] workflowFound=${report.workflowFound}`,
      );
      res.json(report);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao executar diagnóstico do GitHub.';
      console.error(`[GITHUB DIAGNOSTIC] Exceção: ${msg}`);
      res.status(500).json({erro: msg});
    }
  });

  app.post('/api/admin/mobile-build/dispatch', requireAdminAuth, async (req: Request, res: Response) => {
    const cfg = getMobileBuildEnvConfig();
    const body = (req.body || {}) as Record<string, unknown>;
    const validated = validateDispatchInput(body, cfg.defaultRef);
    if (!validated.ok) {
      console.warn(`[MOBILE BUILD API] POST /dispatch rejeitado na validação: ${validated.error}`);
      res.status(400).json({erro: validated.error});
      return;
    }

    console.info(
      `[MOBILE BUILD API] POST /dispatch -> platform=${validated.platform} ref=${validated.ref} configured=${cfg.configured} repo=${cfg.owner || '-'}/${cfg.repo || '-'}`,
    );

    const result = await dispatchMobileBuildWorkflow(cfg, {
      platform: validated.platform,
      serverUrl: validated.serverUrl,
      requireActivation: validated.requireActivation,
      appName: validated.appName,
      appId: validated.appId,
      ref: validated.ref,
    });

    if (!result.ok) {
      console.warn(`[MOBILE BUILD API] Falha ao acionar workflow (GitHub HTTP ${result.statusCode}): ${result.error}`);
      const httpCode = result.statusCode === 503 ? 503 : 422;
      res.status(httpCode).json({
        ok: false,
        erro: result.error,
        upstreamStatus: result.statusCode,
        workflowId: cfg.workflowId,
        repo: cfg.owner && cfg.repo ? `${cfg.owner}/${cfg.repo}` : '',
      });
      return;
    }

    appendActivityLog({
      category: 'admin',
      action: 'mobile_build.dispatched',
      actor: 'admin',
      summary: `Build mobile (${validated.platform.toUpperCase()}) disparado no GitHub Actions na branch ${validated.ref}.`,
      metadata: {
        platform: validated.platform,
        appId: validated.appId,
        ref: validated.ref,
      },
    });

    res.status(202).json({
      ok: true,
      workflowId: cfg.workflowId,
      repo: `${cfg.owner}/${cfg.repo}`,
      message: `Compilação (${validated.platform.toUpperCase()}) enviada ao GitHub Actions na branch "${validated.ref}".`,
    });
  });

  app.post('/api/admin/mobile-build/sync-repo', requireAdminAuth, async (req: Request, res: Response) => {
    const cfg = getMobileBuildEnvConfig();
    const body = (req.body || {}) as Record<string, unknown>;
    const requestedBranch = typeof body.ref === 'string' ? body.ref.trim() : '';

    console.info(
      `[MOBILE BUILD API] POST /sync-repo -> configured=${cfg.configured} repo=${cfg.owner || '-'}/${cfg.repo || '-'} ref=${requestedBranch || cfg.defaultRef}`,
    );

    try {
      const result = await syncProjectToGithubRepo(cfg, requestedBranch || undefined);
      if (!result.ok) {
        console.warn(`[MOBILE BUILD API] Falha ao sincronizar repositório (GitHub HTTP ${result.statusCode}): ${result.error}`);
        appendActivityLog({
          category: 'admin',
          action: 'mobile_build.repo_sync_failed',
          level: 'error',
          actor: 'admin',
          summary: `Falha ao enviar código ao GitHub (HTTP ${result.statusCode}): ${result.error.slice(0, 180)}`,
        });
        const httpCode = result.statusCode === 503 ? 503 : 422;
        res.status(httpCode).json({
          ok: false,
          erro: result.error,
          upstreamStatus: result.statusCode,
        });
        return;
      }

      appendActivityLog({
        category: 'admin',
        action: 'mobile_build.repo_synced',
        actor: 'admin',
        summary: `Código do app e workflow mobile-build.yml enviados ao GitHub (${cfg.owner}/${cfg.repo}@${result.branch} · ${result.filesCount} arquivos).`,
        metadata: {
          branch: result.branch,
          filesCount: result.filesCount,
          commitSha: result.commitSha.slice(0, 10),
        },
      });

      res.json({
        ok: true,
        branch: result.branch,
        commitSha: result.commitSha,
        filesCount: result.filesCount,
        workflowUpdated: result.workflowUpdated,
        repoUrl: result.repoUrl,
        message: `.github/workflows/mobile-build.yml gravado via PUT (${result.filesCount} arquivo(s) atualizado(s) em ${cfg.owner}/${cfg.repo} na branch "${result.branch}"). Agora clique em "Gerar APK na Nuvem"!`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro inesperado ao sincronizar repositório GitHub.';
      console.error(`[MOBILE BUILD API] Exceção ao sincronizar repositório: ${msg}`);
      appendActivityLog({
        category: 'admin',
        action: 'mobile_build.repo_sync_exception',
        level: 'error',
        actor: 'admin',
        summary: `Exceção ao sincronizar GitHub: ${msg.slice(0, 180)}`,
      });
      res.status(422).json({ok: false, erro: msg});
    }
  });

  app.get(
    '/api/admin/mobile-build/artifacts/:artifactId/download',
    requireAdminAuth,
    async (req: Request, res: Response) => {
      const cfg = getMobileBuildEnvConfig();
      const artifactId = String(req.params.artifactId || '').trim();
      const result = await fetchArtifactArchiveBuffer(cfg, artifactId);
      if (!result.ok) {
        res.status(result.statusCode).json({erro: result.error});
        return;
      }
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${sanitizeFilename(result.fileName)}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.send(result.buffer);
    },
  );

  app.get('/api/admin/mobile-build/kit', requireAdminAuth, (req: Request, res: Response) => {
    const overview = getAdminAccessOverview();
    const fallbackServer =
      overview.cloudServerUrl || `${req.protocol}://${req.get('host') || 'localhost:3000'}`;
    const validated = validateDispatchInput(
      {
        platform: 'both',
        serverUrl: typeof req.query.serverUrl === 'string' && req.query.serverUrl.trim()
          ? req.query.serverUrl
          : fallbackServer,
        requireActivation: req.query.requireActivation !== 'false',
        appName: typeof req.query.appName === 'string' ? req.query.appName : 'APR Digital Pro',
        appId: typeof req.query.appId === 'string' ? req.query.appId : 'br.com.infolic.aprdigital',
        ref: 'main',
      },
      'main',
    );

    if (!validated.ok) {
      res.status(400).json({erro: validated.error});
      return;
    }

    const kit = generateMobileBuildKit({
      serverUrl: validated.serverUrl,
      requireActivation: validated.requireActivation,
      appName: validated.appName,
      appId: validated.appId,
    });

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="apr-mobile-build-kit.json"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(JSON.stringify(kit, null, 2));
  });

  app.get('/api/health', async (req: Request, res: Response) => {
    const smtp = getSmtpConfig();
    const aprs = readAprs();
    const tpl = readTemplate();
    const configuredTo = (process.env.EMAIL_TO || 'aprinfolic@gmail.com').trim();
    const forceCheck = req.query.checkSmtp === 'true' || req.query.checkSmtp === '1';
    const smtpDiagnostic = await runSmtpDiagnostic(forceCheck);
    res.json({
      status: 'ok',
      smtpConfigured: Boolean(smtp),
      emailDestinatario: configuredTo ? maskEmail(configuredTo) : null,
      totalAprs: aprs.length,
      hasActiveTemplate: Boolean(tpl && tpl.ativo),
      smtpDiagnostic,
    });
  });

  let lastTestEmailAt = 0;
  app.post('/api/smtp/test-email', async (_req: Request, res: Response) => {
    const now = Date.now();
    if (now - lastTestEmailAt < 5000) {
      res.status(429).json({erro: 'Aguarde alguns segundos antes de enviar outro e-mail de teste.'});
      return;
    }
    const smtp = getSmtpConfig();
    if (!smtp) {
      res.status(503).json({
        erro: 'SMTP não configurado no servidor. Defina SMTP_PASSWORD em Settings -> Secrets.',
      });
      return;
    }
    lastTestEmailAt = now;
    const timestamp = new Date().toLocaleString('pt-BR');
    const result = await sendMailWithFallback(smtp, {
      subject: sanitizeHeaderLine(`[TESTE] APR Digital Pro Telecom - Validação SMTP (${timestamp})`, 200),
      text: [
        'Este é um e-mail de teste enviado pelo APR Digital Pro Telecom.',
        '',
        `Data/Hora: ${timestamp}`,
        `Servidor SMTP: ${smtp.host}`,
        `Destinatário: ${smtp.to}`,
        '',
        'Se você recebeu esta mensagem, o envio automático de APRs com PDF em anexo está operacional.',
      ].join('\n'),
    });
    if (result.sent) {
      res.json({
        ok: true,
        destinatario: maskEmail(smtp.to),
        mode: result.mode,
        messageId: result.messageId,
      });
    } else {
      res.status(502).json({erro: result.error || 'Falha ao enviar e-mail de teste.'});
    }
  });

  // Template management endpoints
  app.get('/api/template', (_req: Request, res: Response) => {
    const template = readTemplate();
    const hasUploadedFile = fs.existsSync(TEMPLATE_DOC_FILE);
    res.json({template, hasUploadedFile});
  });

  app.get('/api/template/file', (_req: Request, res: Response) => {
    const template = readTemplate();
    if (!fs.existsSync(TEMPLATE_DOC_FILE)) {
      res.status(404).json({erro: 'Nenhum arquivo de modelo enviado ainda.'});
      return;
    }
    const mime = template?.arquivoModeloMime || 'application/pdf';
    const fileName = sanitizeFilename(template?.arquivoModeloNome || 'modelo_apr.pdf');
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
    res.sendFile(TEMPLATE_DOC_FILE);
  });

  app.post('/api/template/upload', async (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const fileName = String(body.fileName || 'modelo_apr').trim().slice(0, 140);
    const mimeType = String(body.mimeType || '').trim().toLowerCase();
    const dataBase64 = String(body.dataBase64 || '').trim();
    const analyzeWithAi = body.analyzeWithAi !== false;

    const allowedMimes = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg'];
    if (!allowedMimes.includes(mimeType) || !dataBase64) {
      res.status(400).json({erro: 'Envie um arquivo PDF, PNG ou JPG válido.'});
      return;
    }

    const fileBuffer = Buffer.from(dataBase64, 'base64');
    if (!validateUploadedDocBytes(fileBuffer, mimeType)) {
      res.status(400).json({erro: 'Arquivo inválido ou maior que o limite permitido de 10 MB.'});
      return;
    }

    ensureStorage();
    fs.writeFileSync(TEMPLATE_DOC_FILE, fileBuffer);

    const existing = readTemplate();
    let aiResult: Awaited<ReturnType<typeof analyzeTemplateDocumentWithGemini>> = {
      analyzed: false,
    };
    if (analyzeWithAi) {
      aiResult = await analyzeTemplateDocumentWithGemini(fileBuffer, mimeType);
    }

    const extracted = aiResult.extracted || {};
    const merged: StoredTemplate = {
      ativo: true,
      empresaNome: extracted.empresaNome || existing?.empresaNome || 'Empresa Telecom',
      documentoTitulo: extracted.documentoTitulo || existing?.documentoTitulo || 'APR Oficial Assinada',
      normas: extracted.normas || existing?.normas || 'NR-01 / NR-10 / NR-35',
      responsavelTecnicoNome: extracted.responsavelTecnicoNome || existing?.responsavelTecnicoNome || '',
      responsavelTecnicoRegistro: extracted.responsavelTecnicoRegistro || existing?.responsavelTecnicoRegistro || '',
      responsavelTecnicoAssinaturaDataUrl: existing?.responsavelTecnicoAssinaturaDataUrl,
      logoDataUrl: existing?.logoDataUrl,
      termoDeclaracao:
        extracted.termoDeclaracao ||
        existing?.termoDeclaracao ||
        'Declaro que todas as medidas preventivas, EPIs e condições de segurança desta APR foram verificadas antes do início das atividades.',
      usarItensDoModelo: existing?.usarItensDoModelo ?? Boolean(extracted.checklistPadrao?.length),
      anexarPdfModelo: mimeType === 'application/pdf' ? (existing?.anexarPdfModelo ?? true) : false,
      arquivoModeloNome: fileName,
      arquivoModeloMime: mimeType,
      arquivoModeloTamanhoKb: Math.max(1, Math.round(fileBuffer.length / 1024)),
      checklistPadrao:
        extracted.checklistPadrao && extracted.checklistPadrao.length > 0
          ? extracted.checklistPadrao
          : existing?.checklistPadrao || [],
      riscosPadrao:
        extracted.riscosPadrao && extracted.riscosPadrao.length > 0
          ? extracted.riscosPadrao
          : existing?.riscosPadrao || [],
      episPadrao:
        extracted.episPadrao && extracted.episPadrao.length > 0
          ? extracted.episPadrao
          : existing?.episPadrao || [],
      atualizadoEm: new Date().toISOString(),
    };

    writeTemplate(merged);
    res.json({
      ok: true,
      template: merged,
      hasUploadedFile: true,
      aiAnalyzed: aiResult.analyzed,
      aiMessage: aiResult.message,
    });
  });

  app.put('/api/template', (req: Request, res: Response) => {
    const body = (req.body || {}) as Partial<StoredTemplate>;
    const existing = readTemplate();

    const assinatura =
      typeof body.responsavelTecnicoAssinaturaDataUrl === 'string' &&
      decodeDataUrl(body.responsavelTecnicoAssinaturaDataUrl)
        ? body.responsavelTecnicoAssinaturaDataUrl
        : body.responsavelTecnicoAssinaturaDataUrl === ''
          ? undefined
          : existing?.responsavelTecnicoAssinaturaDataUrl;

    const logo =
      typeof body.logoDataUrl === 'string' && decodeDataUrl(body.logoDataUrl)
        ? body.logoDataUrl
        : body.logoDataUrl === ''
          ? undefined
          : existing?.logoDataUrl;

    const checklistPadrao = Array.isArray(body.checklistPadrao)
      ? body.checklistPadrao
          .map((item, idx) => ({
            id: String(item.id || `tpl-chk-${idx + 1}`),
            norma: String(item.norma || 'NR-01').trim().slice(0, 32),
            pergunta: String(item.pergunta || '').trim().slice(0, 350),
          }))
          .filter((c) => c.pergunta.length > 0)
      : existing?.checklistPadrao || [];

    const riscosPadrao = Array.isArray(body.riscosPadrao)
      ? body.riscosPadrao
          .map((item, idx) => ({
            id: String(item.id || `tpl-r-${idx + 1}`),
            perigo: String(item.perigo || '').trim().slice(0, 220),
            categoria: String(item.categoria || 'Operacional').trim().slice(0, 60),
            probabilidade: Math.min(5, Math.max(1, Number(item.probabilidade) || 3)),
            severidade: Math.min(5, Math.max(1, Number(item.severidade) || 3)),
          }))
          .filter((r) => r.perigo.length > 0)
      : existing?.riscosPadrao || [];

    const episPadrao = Array.isArray(body.episPadrao)
      ? body.episPadrao
          .map((item, idx) => ({
            id: String(item.id || `tpl-epi-${idx + 1}`),
            nome: String(item.nome || '').trim().slice(0, 140),
            ca: String(item.ca || 'CA Válido').trim().slice(0, 40),
          }))
          .filter((e) => e.nome.length > 0)
      : existing?.episPadrao || [];

    const updated: StoredTemplate = {
      ativo: body.ativo ?? existing?.ativo ?? true,
      empresaNome: String(body.empresaNome ?? existing?.empresaNome ?? '').trim().slice(0, 120),
      documentoTitulo: String(body.documentoTitulo ?? existing?.documentoTitulo ?? '').trim().slice(0, 140),
      normas: String(body.normas ?? existing?.normas ?? 'NR-01 / NR-10 / NR-35').trim().slice(0, 100),
      responsavelTecnicoNome: String(body.responsavelTecnicoNome ?? existing?.responsavelTecnicoNome ?? '').trim().slice(0, 120),
      responsavelTecnicoRegistro: String(body.responsavelTecnicoRegistro ?? existing?.responsavelTecnicoRegistro ?? '').trim().slice(0, 80),
      responsavelTecnicoAssinaturaDataUrl: assinatura,
      logoDataUrl: logo,
      termoDeclaracao: String(body.termoDeclaracao ?? existing?.termoDeclaracao ?? '').trim().slice(0, 1000),
      usarItensDoModelo: body.usarItensDoModelo ?? existing?.usarItensDoModelo ?? false,
      anexarPdfModelo: body.anexarPdfModelo ?? existing?.anexarPdfModelo ?? false,
      arquivoModeloNome: existing?.arquivoModeloNome,
      arquivoModeloMime: existing?.arquivoModeloMime,
      arquivoModeloTamanhoKb: existing?.arquivoModeloTamanhoKb,
      checklistPadrao,
      riscosPadrao,
      episPadrao,
      atualizadoEm: new Date().toISOString(),
    };

    writeTemplate(updated);
    res.json({ok: true, template: updated, hasUploadedFile: fs.existsSync(TEMPLATE_DOC_FILE)});
  });

  app.delete('/api/template', (_req: Request, res: Response) => {
    if (fs.existsSync(TEMPLATE_FILE)) fs.unlinkSync(TEMPLATE_FILE);
    if (fs.existsSync(TEMPLATE_DOC_FILE)) fs.unlinkSync(TEMPLATE_DOC_FILE);
    res.json({ok: true});
  });

  app.get('/api/aprs', (req: Request, res: Response) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const aprs = readAprs();
    const filtered = q
      ? aprs.filter(
          (a) =>
            a.id.toLowerCase().includes(q) ||
            a.osContrato.toLowerCase().includes(q) ||
            a.executorNome.toLowerCase().includes(q) ||
            a.cidade.toLowerCase().includes(q) ||
            a.servico.toLowerCase().includes(q) ||
            (a.local || a.endereco || '').toLowerCase().includes(q) ||
            (a.atividade || '').toLowerCase().includes(q),
        )
      : aprs;

    const summary = filtered.map((a) => ({
      ...a,
      fotos: Array.isArray(a.fotos) ? a.fotos.map((f) => ({...f, dataUrl: ''})) : [],
      fotoCount: Array.isArray(a.fotos) ? a.fotos.length : 0,
    }));
    res.json({items: summary});
  });

  app.get('/api/aprs/:id', (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    if (!/^APR-TEL-\d{4}-\d{4}$/.test(id)) {
      res.status(400).json({erro: 'Identificador de APR inválido.'});
      return;
    }
    const aprs = readAprs();
    const found = aprs.find((a) => a.id === id);
    if (!found) {
      res.status(404).json({erro: 'APR não encontrada.'});
      return;
    }
    res.json({record: found});
  });

  app.get('/api/aprs/:id/pdf', async (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    if (!/^APR-TEL-\d{4}-\d{4}$/.test(id)) {
      res.status(400).json({erro: 'Identificador de APR inválido.'});
      return;
    }
    const aprs = readAprs();
    const found = aprs.find((a) => a.id === id);
    if (!found) {
      res.status(404).json({erro: 'APR não encontrada.'});
      return;
    }
    try {
      const pdfBuffer = await generateAprPdfBuffer(found);
      const filename = sanitizeFilename(`${found.id}_${found.executorNome.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(pdfBuffer);
    } catch {
      res.status(500).json({erro: 'Não foi possível gerar o PDF desta APR.'});
    }
  });

  app.post('/api/aprs', async (req: Request, res: Response) => {
    const deviceToken =
      typeof req.headers['x-device-token'] === 'string' ? req.headers['x-device-token'] : undefined;
    const accessCheck = verifyDeviceTokenForRequest(deviceToken, req.headers.authorization);
    if (!accessCheck.allowed) {
      res.status(403).json({
        erro: accessCheck.reason || 'Acesso não autorizado para este dispositivo.',
        code: 'DEVICE_NOT_AUTHORIZED',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const clientUuid = String(body.clientUuid || '').trim();
    const servico = String(body.servico || '').trim();
    const osContrato = String(body.osContrato || '').trim().slice(0, 120);
    const local = String(body.local || body.endereco || '').trim().slice(0, 220);
    const cidade = String(body.cidade || '').trim().slice(0, 120);
    const atividade = String(body.atividade || body.descricao || servico).trim().slice(0, 240);
    const dataAbertura = String(body.dataAbertura || body.aberturaEm || new Date().toLocaleDateString('pt-BR')).trim().slice(0, 40);

    const passo1OQueFazer = String(body.passo1OQueFazer || body.descricao || '').trim().slice(0, 500);
    const passo2ComoFazer = String(body.passo2ComoFazer || '').trim().slice(0, 500);
    const passo3OQueNecessito = String(body.passo3OQueNecessito || '').trim().slice(0, 500);
    const passo4ComoIncidente = String(body.passo4ComoIncidente || '').trim().slice(0, 500);
    const passo5OQueFareiEvitar = String(body.passo5OQueFareiEvitar || '').trim().slice(0, 500);

    const status = body.status === 'paralisacao' ? 'paralisacao' : 'autorizada';
    const motivoParalisacao =
      typeof body.motivoParalisacao === 'string' ? body.motivoParalisacao.trim().slice(0, 600) : undefined;
    const executorNome = String(body.executorNome || '').trim().slice(0, 140);
    const executorCPF = String(body.executorCPF || '').trim().slice(0, 20);

    if (
      !clientUuid ||
      !servico ||
      !osContrato ||
      !local ||
      !cidade ||
      !atividade ||
      !passo1OQueFazer ||
      !passo2ComoFazer ||
      !passo3OQueNecessito ||
      !passo4ComoIncidente ||
      !passo5OQueFareiEvitar ||
      !executorNome ||
      !executorCPF
    ) {
      res.status(400).json({erro: 'Preencha todos os campos obrigatórios da APR.'});
      return;
    }
    if (!isValidCpfServer(executorCPF)) {
      res.status(400).json({erro: 'CPF do técnico executor inválido.'});
      return;
    }

    const rawParticipantes = Array.isArray(body.participantes) ? body.participantes : [];
    const participantes: ParticipanteEntry[] = rawParticipantes
      .slice(0, 10)
      .map((item, idx) => {
        const obj = (item || {}) as Record<string, unknown>;
        return {
          id: String(obj.id || `p-${idx + 1}`),
          nome: String(obj.nome || '').trim().slice(0, 120),
          funcao: String(obj.funcao || '').trim().slice(0, 80),
          assinaturaDataUrl: String(obj.assinaturaDataUrl || '').trim(),
        };
      })
      .filter((p) => p.nome.length > 0 && p.funcao.length > 0 && Boolean(decodeDataUrl(p.assinaturaDataUrl)));

    if (participantes.length === 0) {
      res.status(400).json({erro: 'Adicione ao menos 1 participante com nome, função e assinatura digital válida.'});
      return;
    }

    const rawPerguntas = Array.isArray(body.perguntasPrevias) ? body.perguntasPrevias : [];
    const perguntasPrevias: PerguntaPreviaEntry[] = rawPerguntas
      .slice(0, 6)
      .map((item, idx) => {
        const obj = (item || {}) as Record<string, unknown>;
        const resp: 'Sim' | 'Não' = obj.resposta === 'Não' ? 'Não' : 'Sim';
        return {
          id: String(obj.id || `q${idx + 1}`),
          pergunta: String(obj.pergunta || '').trim().slice(0, 220),
          resposta: resp,
        };
      })
      .filter((q) => q.pergunta.length > 0);

    const riscosMarcados = Array.isArray(body.riscosMarcados)
      ? Array.from(
          new Set(
            body.riscosMarcados
              .map((n) => Number(n))
              .filter((n) => Number.isInteger(n) && n >= 1 && n <= 31),
          ),
        )
      : [];
    const risco32Texto = String(body.risco32Texto || '').trim().slice(0, 80);
    const risco33Texto = String(body.risco33Texto || '').trim().slice(0, 80);

    const validEpiIds = new Set(ISP_EPIS_LISTA.map((e) => e.id));
    const episMarcados = Array.isArray(body.episMarcados)
      ? Array.from(new Set(body.episMarcados.map((id) => String(id)).filter((id) => validEpiIds.has(id))))
      : [];
    const episOutros = String(body.episOutros || '').trim().slice(0, 250);

    const validCtrlIds = new Set(ISP_CONTROLES_LISTA.map((c) => c.id));
    const controlesMarcados = Array.isArray(body.controlesMarcados)
      ? Array.from(new Set(body.controlesMarcados.map((id) => String(id)).filter((id) => validCtrlIds.has(id))))
      : [];
    const controleExtraTexto = String(body.controleExtraTexto || '').trim().slice(0, 100);
    const outrasMedidasControle = String(body.outrasMedidasControle || '').trim().slice(0, 500);

    const rawFotos = Array.isArray(body.fotos) ? (body.fotos as FotoEntry[]) : [];
    const fotos: FotoEntry[] = rawFotos
      .slice(0, 3)
      .filter((f) => typeof f?.dataUrl === 'string' && Boolean(decodeDataUrl(f.dataUrl)))
      .map((f) => ({
        id: String(f.id || crypto.randomUUID()),
        legenda: String(f.legenda || 'Evidência de campo').slice(0, 120),
        dataUrl: f.dataUrl,
        tamanhoKb: Number(f.tamanhoKb || 0),
      }));

    const gpsRaw = body.gps as GpsEntry | null | undefined;
    const gps: GpsEntry | null =
      gpsRaw && typeof gpsRaw.lat === 'number' && typeof gpsRaw.lng === 'number'
        ? {
            lat: gpsRaw.lat,
            lng: gpsRaw.lng,
            precisao: Number(gpsRaw.precisao || 0),
            capturadoEm: String(gpsRaw.capturadoEm || new Date().toISOString()),
          }
        : null;

    const existing = readAprs();
    const duplicate = existing.find((item) => item.clientUuid === clientUuid);
    if (duplicate) {
      res.status(200).json({ok: true, record: duplicate, deduplicated: true});
      return;
    }

    const id = generateNextId(existing);
    const createdAt = new Date().toISOString();
    const hashPayload = JSON.stringify({
      id,
      clientUuid,
      servico,
      osContrato,
      local,
      cidade,
      atividade,
      dataAbertura,
      passo1OQueFazer,
      passo2ComoFazer,
      passo3OQueNecessito,
      passo4ComoIncidente,
      passo5OQueFareiEvitar,
      perguntasPrevias,
      riscosMarcados,
      episMarcados,
      controlesMarcados,
      participantes: participantes.map((p) => ({
        nome: p.nome,
        funcao: p.funcao,
        sigPrefix: p.assinaturaDataUrl.slice(0, 80),
      })),
      executorNome,
      executorCPF,
      status,
    });
    const integrityHash = crypto.createHash('sha256').update(hashPayload).digest('hex');

    const newRecord: StoredApr = {
      id,
      clientUuid,
      servico,
      osContrato,
      local,
      cidade,
      atividade,
      dataAbertura,
      passo1OQueFazer,
      passo2ComoFazer,
      passo3OQueNecessito,
      passo4ComoIncidente,
      passo5OQueFareiEvitar,
      perguntasPrevias,
      riscosMarcados,
      risco32Texto,
      risco33Texto,
      episMarcados,
      episOutros,
      controlesMarcados,
      controleExtraTexto,
      outrasMedidasControle,
      participantes,
      executorNome,
      executorCPF,
      status,
      motivoParalisacao,
      fotos,
      gps,
      createdAt,
      integrityHash,
      emailStatus: 'smtp_not_configured',
    };

    const smtp = getSmtpConfig();
    if (smtp) {
      const pdfBuffer = await generateAprPdfBuffer(newRecord);
      const emailResult = await sendAprEmail(newRecord, pdfBuffer, smtp);
      newRecord.emailDestinatario = maskEmail(emailResult.destinatario);
      if (emailResult.sent) {
        newRecord.emailStatus = 'sent';
        newRecord.emailSentAt = new Date().toISOString();
      } else {
        newRecord.emailStatus = 'failed';
        newRecord.emailError = emailResult.error;
      }
    } else {
      newRecord.emailStatus = 'smtp_not_configured';
      newRecord.emailError = 'Configure SMTP_PASSWORD nas variáveis de ambiente (Settings -> Secrets) para ativar o envio automático.';
    }

    existing.unshift(newRecord);
    writeAprs(existing.slice(0, 500));
    incrementDeviceAprCount(accessCheck.deviceId);
    appendActivityLog({
      category: 'apr',
      action: 'apr.created',
      level: newRecord.status === 'paralisacao' ? 'warning' : 'info',
      actor: newRecord.executorNome,
      summary: `APR ${newRecord.id} registrada (${newRecord.status === 'paralisacao' ? 'Paralisação' : 'Autorizada'} · ${newRecord.cidade} · e-mail: ${newRecord.emailStatus}).`,
      metadata: {
        aprId: newRecord.id,
        status: newRecord.status,
        emailStatus: newRecord.emailStatus,
      },
    });

    res.status(201).json({ok: true, record: newRecord});
  });

  app.post('/api/aprs/:id/reenviar', async (req: Request, res: Response) => {
    const deviceToken =
      typeof req.headers['x-device-token'] === 'string' ? req.headers['x-device-token'] : undefined;
    const accessCheck = verifyDeviceTokenForRequest(deviceToken, req.headers.authorization);
    if (!accessCheck.allowed) {
      res.status(403).json({
        erro: accessCheck.reason || 'Acesso não autorizado para este dispositivo.',
        code: 'DEVICE_NOT_AUTHORIZED',
      });
      return;
    }

    const id = String(req.params.id || '').trim();
    if (!/^APR-TEL-\d{4}-\d{4}$/.test(id)) {
      res.status(400).json({erro: 'Identificador de APR inválido.'});
      return;
    }
    const aprs = readAprs();
    const index = aprs.findIndex((a) => a.id === id);
    if (index === -1) {
      res.status(404).json({erro: 'APR não encontrada.'});
      return;
    }

    const smtp = getSmtpConfig();
    if (!smtp) {
      res.status(503).json({
        erro: 'SMTP não configurado no servidor. Defina SMTP_PASSWORD em Settings -> Secrets.',
      });
      return;
    }

    const record = aprs[index];
    const pdfBuffer = await generateAprPdfBuffer(record);
    const emailResult = await sendAprEmail(record, pdfBuffer, smtp);

    record.emailDestinatario = maskEmail(emailResult.destinatario);
    if (emailResult.sent) {
      record.emailStatus = 'sent';
      record.emailSentAt = new Date().toISOString();
      record.emailError = undefined;
      aprs[index] = record;
      writeAprs(aprs);
      appendActivityLog({
        category: 'email',
        action: 'apr.email_resent',
        actor: 'system',
        summary: `PDF da APR ${record.id} reenviado com sucesso por e-mail.`,
        metadata: {aprId: record.id},
      });
      res.json({ok: true, record});
    } else {
      record.emailStatus = 'failed';
      record.emailError = emailResult.error;
      aprs[index] = record;
      writeAprs(aprs);
      appendActivityLog({
        category: 'email',
        action: 'apr.email_resend_failed',
        level: 'error',
        actor: 'system',
        summary: `Falha ao reenviar PDF da APR ${record.id}: ${emailResult.error || 'erro SMTP'}.`,
        metadata: {aprId: record.id},
      });
      res.status(502).json({erro: `Falha no envio SMTP: ${emailResult.error}`, record});
    }
  });

  app.post('/api/enviar-apr', async (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const tecnico = String(body.tecnico || '').trim();
    const dataApr = String(body.data || '').trim();
    const cidade = String(body.cidade || '').trim();
    const aprId = String(body.apr_id || '').trim();
    const pdfBase64 = String(body.pdf_base64 || '');
    const nomeArquivo = sanitizeFilename(String(body.arquivo || 'APR.pdf'));

    if (!tecnico || !dataApr || !cidade || !aprId || !pdfBase64) {
      res.status(400).json({erro: 'Dados obrigatórios ausentes. Confira técnico, data, cidade e PDF.'});
      return;
    }

    const pdfBytes = Buffer.from(pdfBase64, 'base64');
    if (!pdfBytes.subarray(0, 4).equals(Buffer.from('%PDF'))) {
      res.status(400).json({erro: 'O anexo recebido não é um PDF válido.'});
      return;
    }

    const smtp = getSmtpConfig();
    if (!smtp) {
      res.status(503).json({
        erro: 'SMTP não configurado no servidor. Defina SMTP_PASSWORD em Settings -> Secrets.',
      });
      return;
    }

    const subject = sanitizeHeaderLine(`${tecnico} - ${dataApr} - ${cidade}`, 220);
    const textBody = `Prezados,\n\nSegue em anexo a APR ${aprId}.\nTécnico: ${tecnico}\nData: ${dataApr}\nCidade: ${cidade}`;

    const sendRes = await sendMailWithFallback(smtp, {
      subject,
      text: textBody,
      attachments: [{filename: nomeArquivo, content: pdfBytes, contentType: 'application/pdf'}],
    });
    if (sendRes.sent) {
      res.json({ok: true, destinatario: maskEmail(smtp.to), assunto: subject, mode: sendRes.mode});
      return;
    }
    res.status(502).json({erro: sendRes.error || 'Falha no envio SMTP.'});
  });

  if (process.env.NODE_ENV !== 'production') {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: false,
        hmr: false,
      },
      appType: 'spa',
    });
    // Serve a WebSocket-free /@vite/client shim when HMR is disabled so CSS injection works
    // without triggering failing wss://...:24678 WebSocket errors behind the preview proxy.
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(
        [
          'const sheetsMap = new Map();',
          'let lastInsertedStyle;',
          'export function updateStyle(id, content) {',
          '  let style = sheetsMap.get(id);',
          '  if (!style) {',
          '    style = document.createElement("style");',
          '    style.setAttribute("type", "text/css");',
          '    style.setAttribute("data-vite-dev-id", id);',
          '    style.textContent = content;',
          '    if (!lastInsertedStyle) {',
          '      document.head.appendChild(style);',
          '      setTimeout(() => { lastInsertedStyle = undefined; }, 0);',
          '    } else {',
          '      lastInsertedStyle.insertAdjacentElement("afterend", style);',
          '    }',
          '    lastInsertedStyle = style;',
          '  } else if (style.textContent !== content) {',
          '    style.textContent = content;',
          '  }',
          '  sheetsMap.set(id, style);',
          '}',
          'export function removeStyle(id) {',
          '  const style = sheetsMap.get(id);',
          '  if (style) {',
          '    style.remove();',
          '    sheetsMap.delete(id);',
          '  }',
          '}',
          'export function createHotContext() {',
          '  return { data: {}, accept() {}, acceptExports() {}, dispose() {}, prune() {}, decline() {}, invalidate() {}, on() {}, off() {}, send() {} };',
          '}',
          'export function injectQuery(url) { return url; }',
          'export class ErrorOverlay extends HTMLElement {}',
          '',
        ].join('\n'),
      );
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(DIST_DIR)) {
    app.use(express.static(DIST_DIR));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(DIST_DIR, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`APR Digital Pro Telecom server running on http://0.0.0.0:${PORT}`);
    startBackupScheduler(getBackupDataSources);
    void runSmtpStartupAutoConfig({printToTerminal: true})
      .then((autoCfg) => {
        if (autoCfg.ready && autoCfg.provider === 'smtp') {
          resolvedStartupSmtpProfile = {
            host: autoCfg.host,
            port: autoCfg.resolvedPort,
            secure: autoCfg.resolvedSecure,
          };
        }
        cachedSmtpDiagnostic = {
          result: {
            status: autoCfg.status,
            provider: autoCfg.provider,
            host: autoCfg.host,
            port: autoCfg.resolvedPort,
            mode: autoCfg.mode,
            userMasked: autoCfg.userMasked,
            fromMasked: autoCfg.fromMasked,
            toMasked: autoCfg.toMasked,
            hasPassword: autoCfg.hasPassword,
            connected: autoCfg.connected,
            authOk: autoCfg.authOk,
            usedFallback: autoCfg.usedFallback,
            fallbackNote: autoCfg.fallbackNote,
            errorCode: autoCfg.errorCode,
            summary: autoCfg.summary,
            hint: autoCfg.hint,
            checkedAt: autoCfg.checkedAt,
          },
          expiresAt: Date.now() + (autoCfg.ready ? 30000 : 20000),
        };
      })
      .catch((err) => {
        console.warn('[SMTP AUTO-CONFIG] Erro ao executar diagnóstico inicial:', err);
      });
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
