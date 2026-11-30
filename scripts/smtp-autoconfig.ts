import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
import path from 'path';
import {fileURLToPath} from 'url';

dotenv.config();

export interface SmtpEnvCheckItem {
  key: string;
  valid: boolean;
  source: 'env' | 'default' | 'missing';
  displayValue: string;
  issue?: string;
}

export interface SmtpAttemptProfile {
  port: number;
  secure: boolean;
  mode: string;
}

export interface SmtpAutoConfigResult {
  ready: boolean;
  status: 'ok' | 'warning' | 'error' | 'not_configured';
  provider: 'smtp' | 'resend';
  host: string;
  configuredPort: number;
  resolvedPort: number;
  configuredSecure: boolean;
  resolvedSecure: boolean;
  mode: string;
  usedFallback: boolean;
  fallbackNote?: string;
  userMasked: string | null;
  fromMasked: string | null;
  toMasked: string | null;
  hasPassword: boolean;
  connected: boolean;
  authOk: boolean;
  latencyMs?: number;
  errorCode?: string;
  summary: string;
  hint: string;
  checkedAt: string;
  checks: SmtpEnvCheckItem[];
  resolvedConfig: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    pass: string;
    from: string;
    to: string;
    resendApiKey?: string;
  } | null;
}

export function maskEmailAddress(email: string): string {
  const parts = email.split('@');
  if (parts.length !== 2) return '***';
  const local = parts[0];
  const visible = local.length <= 2 ? local[0] || '' : local.slice(0, 2);
  return `${visible}***@${parts[1]}`;
}

function isPlausibleEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isPlausibleHost(value: string): boolean {
  return /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(value) || value === 'localhost';
}

export function buildAutoConfigAttempts(cfg: {
  port: number;
  secure: boolean;
}): SmtpAttemptProfile[] {
  const attempts: SmtpAttemptProfile[] = [];
  const pushUnique = (port: number, secure: boolean) => {
    if (!attempts.some((a) => a.port === port && a.secure === secure)) {
      attempts.push({
        port,
        secure,
        mode: secure ? `SSL/TLS (${port})` : `STARTTLS (${port})`,
      });
    }
  };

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

function isSmtpAuthError(err: unknown): boolean {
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

function classifySmtpError(
  err: unknown,
  host: string,
  port: number,
): {code: string; connected: boolean; summary: string; hint: string} {
  const e = err as {code?: string; responseCode?: number; message?: string};
  const code = String(e?.code || e?.responseCode || 'SMTP_ERROR');
  const rawMsg = String(e?.message || 'Erro desconhecido no servidor SMTP');
  const lower = rawMsg.toLowerCase();

  if (isSmtpAuthError(err)) {
    return {
      code,
      connected: true,
      summary: 'Usuário ou senha SMTP recusados pelo servidor (falha de autenticação).',
      hint: 'Verifique SMTP_USER e SMTP_PASSWORD em Settings -> Secrets. No Gmail, use Senha de App (16 dígitos).',
    };
  }
  if (lower.includes('enotfound') || code === 'ENOTFOUND') {
    return {
      code: 'ENOTFOUND',
      connected: false,
      summary: `Servidor SMTP "${host}" não encontrado (DNS).`,
      hint: 'Revise SMTP_HOST (ex: email-ssl.com.br, smtp.gmail.com ou smtp.office365.com).',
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
      summary: `Sem resposta de ${host}:${port} (${rawMsg.slice(0, 80)}).`,
      hint: 'Confirme porta e criptografia (465 com SSL/TLS ou 587 com STARTTLS) ou firewall do provedor.',
    };
  }
  if (lower.includes('wrong version number') || lower.includes('certificate') || lower.includes('tls')) {
    return {
      code,
      connected: false,
      summary: `Erro de negociação SSL/TLS em ${host}:${port}.`,
      hint: 'Use SMTP_SSL=true para porta 465 e SMTP_SSL=false para porta 587.',
    };
  }
  return {
    code,
    connected: false,
    summary: `Falha ao validar ${host}:${port}: ${rawMsg.slice(0, 100)}`,
    hint: 'Revise SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD e EMAIL_TO.',
  };
}

export function validateSmtpEnvironment(): {
  checks: SmtpEnvCheckItem[];
  host: string;
  port: number;
  secure: boolean;
  explicitSecure: boolean;
  user: string;
  pass: string;
  from: string;
  to: string;
  resendApiKey: string;
  hasCriticalErrors: boolean;
} {
  const rawHostEnv = (process.env.SMTP_HOST || '').trim();
  const host = (rawHostEnv || 'email-ssl.com.br').replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  const hostValid = isPlausibleHost(host);

  const rawPortEnv = (process.env.SMTP_PORT || '').trim();
  const parsedPort = rawPortEnv ? Number(rawPortEnv) : 465;
  const portValid = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535;
  const port = portValid ? parsedPort : 465;

  const rawSecureEnv = (process.env.SMTP_SSL ?? process.env.SMTP_SECURE ?? '').trim().toLowerCase();
  const explicitSecure = rawSecureEnv !== '';
  const secure = explicitSecure
    ? rawSecureEnv === '1' || rawSecureEnv === 'true' || rawSecureEnv === 'yes'
    : port === 465;

  const rawUserEnv = (process.env.SMTP_USER || '').trim();
  const user = rawUserEnv || 'compras@infolic.com.br';
  const userValid = user.length > 0 && isPlausibleEmail(user);

  const rawPassEnv = (process.env.SMTP_PASSWORD || process.env.SMTP_PASS || '').trim();
  const pass = rawPassEnv;
  const passSourceKey = process.env.SMTP_PASSWORD ? 'SMTP_PASSWORD' : process.env.SMTP_PASS ? 'SMTP_PASS' : 'SMTP_PASSWORD';

  const rawFromEnv = (process.env.EMAIL_FROM || '').trim();
  const from = rawFromEnv || user;
  const fromValid = isPlausibleEmail(from);

  const rawToEnv = (process.env.EMAIL_TO || '').trim();
  const to = rawToEnv || 'aprinfolic@gmail.com';
  const toValid = isPlausibleEmail(to);

  const resendApiKey = (process.env.RESEND_API_KEY || '').trim();

  const portTlsMismatch = (port === 465 && !secure) || (port === 587 && secure);

  const checks: SmtpEnvCheckItem[] = [
    {
      key: 'SMTP_HOST',
      valid: hostValid,
      source: rawHostEnv ? 'env' : 'default',
      displayValue: host,
      issue: hostValid ? undefined : 'Hostname SMTP inválido',
    },
    {
      key: 'SMTP_PORT',
      valid: portValid,
      source: rawPortEnv ? 'env' : 'default',
      displayValue: `${port} (${secure ? 'SSL/TLS' : 'STARTTLS'})`,
      issue: !portValid
        ? 'Porta inválida (use 465 ou 587)'
        : portTlsMismatch
          ? `Divergência detectada (${port} com ${secure ? 'SSL=true' : 'SSL=false'}) — ajuste automático ativo`
          : undefined,
    },
    {
      key: 'SMTP_USER',
      valid: userValid,
      source: rawUserEnv ? 'env' : 'default',
      displayValue: user ? maskEmailAddress(user) : '(ausente)',
      issue: userValid ? undefined : 'E-mail de autenticação inválido ou ausente',
    },
    {
      key: passSourceKey,
      valid: Boolean(pass || resendApiKey),
      source: pass ? 'env' : 'missing',
      displayValue: pass
        ? 'Definida (oculta por segurança)'
        : resendApiKey
          ? 'Ignorada (RESEND_API_KEY ativa)'
          : 'Não configurada',
      issue: pass || resendApiKey ? undefined : 'Defina SMTP_PASSWORD (ou SMTP_PASS) em Settings -> Secrets',
    },
    {
      key: 'EMAIL_FROM',
      valid: fromValid,
      source: rawFromEnv ? 'env' : 'default',
      displayValue: from ? maskEmailAddress(from) : '(ausente)',
      issue: fromValid ? undefined : 'Endereço EMAIL_FROM inválido',
    },
    {
      key: 'EMAIL_TO',
      valid: toValid,
      source: rawToEnv ? 'env' : 'default',
      displayValue: to ? maskEmailAddress(to) : '(ausente)',
      issue: toValid ? undefined : 'Endereço de destino EMAIL_TO inválido',
    },
  ];

  const hasCriticalErrors = !hostValid || !portValid || !userValid || !fromValid || !toValid;

  return {
    checks,
    host,
    port,
    secure,
    explicitSecure,
    user,
    pass,
    from,
    to,
    resendApiKey,
    hasCriticalErrors,
  };
}

export function formatSmtpDiagnosticBanner(result: SmtpAutoConfigResult): string {
  const line = '======================================================================';
  const subline = '----------------------------------------------------------------------';
  const rows: string[] = [
    '',
    line,
    '  [SMTP AUTO-CONFIG] Diagnóstico de Inicialização de E-mail',
    line,
    '  Variáveis de Ambiente:',
  ];

  for (const item of result.checks) {
    const tag = item.valid ? '[OK]  ' : '[ERRO]';
    const srcLabel = item.source === 'env' ? 'env' : item.source === 'default' ? 'padrão' : 'ausente';
    const extra = item.issue ? ` -> ${item.issue}` : '';
    rows.push(`    ${tag} ${item.key.padEnd(13)} : ${item.displayValue} (${srcLabel})${extra}`);
  }

  rows.push(subline);
  rows.push('  Teste de Conexão em Tempo Real:');
  rows.push(`    Provedor / Modo : ${result.provider === 'resend' ? 'Resend HTTPS API' : `${result.host}:${result.resolvedPort} · ${result.mode}`}`);
  if (typeof result.latencyMs === 'number') {
    rows.push(`    Latência        : ${result.latencyMs} ms`);
  }
  rows.push(`    Conexão TCP/TLS : ${result.connected ? 'CONECTADO' : 'FALHOU'}`);
  rows.push(`    Autenticação    : ${result.authOk ? 'APROVADA' : result.hasPassword ? 'RECUSADA' : 'PENDENTE (SENHA AUSENTE)'}`);
  if (result.fallbackNote) {
    rows.push(`    Auto-Ajuste     : ${result.fallbackNote}`);
  }
  rows.push(subline);

  if (result.ready) {
    rows.push(`  STATUS FINAL : [PRONTO PARA ENVIO] ${result.summary}`);
    rows.push(`  DESTINO      : ${result.toMasked || 'não definido'}`);
  } else if (result.status === 'not_configured') {
    rows.push(`  STATUS FINAL : [NÃO CONFIGURADO] ${result.summary}`);
    rows.push(`  AÇÃO         : ${result.hint}`);
  } else {
    rows.push(`  STATUS FINAL : [FALHA SMTP - ${result.errorCode || 'ERRO'}] ${result.summary}`);
    rows.push(`  AÇÃO         : ${result.hint}`);
  }

  rows.push(line);
  rows.push('');
  return rows.join('\n');
}

export async function runSmtpStartupAutoConfig(options?: {
  printToTerminal?: boolean;
}): Promise<SmtpAutoConfigResult> {
  const printToTerminal = options?.printToTerminal !== false;
  const env = validateSmtpEnvironment();
  const checkedAt = new Date().toISOString();
  const configuredMode = env.secure ? `SSL/TLS (${env.port})` : `STARTTLS (${env.port})`;

  const finalize = (result: SmtpAutoConfigResult): SmtpAutoConfigResult => {
    if (printToTerminal) {
      const output = formatSmtpDiagnosticBanner(result);
      if (result.ready) {
        console.log(output);
      } else {
        console.warn(output);
      }
    }
    return result;
  };

  if (env.resendApiKey && env.from && env.to) {
    return finalize({
      ready: true,
      status: 'ok',
      provider: 'resend',
      host: 'api.resend.com',
      configuredPort: 443,
      resolvedPort: 443,
      configuredSecure: true,
      resolvedSecure: true,
      mode: 'HTTPS API (Resend)',
      usedFallback: false,
      userMasked: maskEmailAddress(env.from),
      fromMasked: maskEmailAddress(env.from),
      toMasked: maskEmailAddress(env.to),
      hasPassword: true,
      connected: true,
      authOk: true,
      summary: 'Envio configurado e pronto via API HTTPS (Resend).',
      hint: `Pronto para enviar PDFs automaticamente para ${maskEmailAddress(env.to)}.`,
      checkedAt,
      checks: env.checks,
      resolvedConfig: {
        host: env.host,
        port: env.port,
        secure: env.secure,
        user: env.user,
        pass: env.pass,
        from: env.from,
        to: env.to,
        resendApiKey: env.resendApiKey,
      },
    });
  }

  if (!env.pass) {
    return finalize({
      ready: false,
      status: 'not_configured',
      provider: 'smtp',
      host: env.host,
      configuredPort: env.port,
      resolvedPort: env.port,
      configuredSecure: env.secure,
      resolvedSecure: env.secure,
      mode: configuredMode,
      usedFallback: false,
      userMasked: env.user ? maskEmailAddress(env.user) : null,
      fromMasked: env.from ? maskEmailAddress(env.from) : null,
      toMasked: env.to ? maskEmailAddress(env.to) : null,
      hasPassword: false,
      connected: false,
      authOk: false,
      errorCode: 'MISSING_PASSWORD',
      summary: 'Senha SMTP (SMTP_PASSWORD / SMTP_PASS) ausente nas variáveis de ambiente.',
      hint: 'Configure SMTP_PASSWORD em Settings -> Secrets (ou .env) e reinicie o servidor.',
      checkedAt,
      checks: env.checks,
      resolvedConfig: null,
    });
  }

  if (env.hasCriticalErrors) {
    const failedKeys = env.checks
      .filter((c) => !c.valid)
      .map((c) => c.key)
      .join(', ');
    return finalize({
      ready: false,
      status: 'error',
      provider: 'smtp',
      host: env.host,
      configuredPort: env.port,
      resolvedPort: env.port,
      configuredSecure: env.secure,
      resolvedSecure: env.secure,
      mode: configuredMode,
      usedFallback: false,
      userMasked: env.user ? maskEmailAddress(env.user) : null,
      fromMasked: env.from ? maskEmailAddress(env.from) : null,
      toMasked: env.to ? maskEmailAddress(env.to) : null,
      hasPassword: true,
      connected: false,
      authOk: false,
      errorCode: 'INVALID_ENV',
      summary: `Variáveis SMTP inválidas: ${failedKeys}.`,
      hint: 'Corrija os valores sinalizados acima em Settings -> Secrets ou no arquivo .env.',
      checkedAt,
      checks: env.checks,
      resolvedConfig: null,
    });
  }

  const attempts = buildAutoConfigAttempts({port: env.port, secure: env.secure});
  let lastErr: unknown = null;

  for (const attempt of attempts) {
    const startedAt = Date.now();
    try {
      const transporter = nodemailer.createTransport({
        host: env.host,
        port: attempt.port,
        secure: attempt.secure,
        requireTLS: !attempt.secure && attempt.port === 587,
        auth: {
          user: env.user,
          pass: env.pass,
        },
        tls: {
          servername: env.host,
          minVersion: 'TLSv1.2',
        },
        connectionTimeout: 12000,
        greetingTimeout: 10000,
        socketTimeout: 20000,
      });

      await transporter.verify();
      const latencyMs = Date.now() - startedAt;
      const usedFallback = attempt.port !== env.port || attempt.secure !== env.secure;

      return finalize({
        ready: true,
        status: 'ok',
        provider: 'smtp',
        host: env.host,
        configuredPort: env.port,
        resolvedPort: attempt.port,
        configuredSecure: env.secure,
        resolvedSecure: attempt.secure,
        mode: attempt.mode,
        usedFallback,
        fallbackNote: usedFallback
          ? `Ajuste automático aplicado: conectado via ${attempt.mode} (em vez de ${configuredMode}).`
          : undefined,
        userMasked: maskEmailAddress(env.user),
        fromMasked: maskEmailAddress(env.from),
        toMasked: maskEmailAddress(env.to),
        hasPassword: true,
        connected: true,
        authOk: true,
        latencyMs,
        summary: `Conexão e autenticação SMTP validadas em ${env.host}:${attempt.port}.`,
        hint: `Envio automático pronto para ${maskEmailAddress(env.to)}.`,
        checkedAt,
        checks: env.checks,
        resolvedConfig: {
          host: env.host,
          port: attempt.port,
          secure: attempt.secure,
          user: env.user,
          pass: env.pass,
          from: env.from,
          to: env.to,
        },
      });
    } catch (err) {
      lastErr = err;
      if (isSmtpAuthError(err)) {
        break;
      }
    }
  }

  const diag = classifySmtpError(lastErr, env.host, env.port);
  return finalize({
    ready: false,
    status: 'error',
    provider: 'smtp',
    host: env.host,
    configuredPort: env.port,
    resolvedPort: env.port,
    configuredSecure: env.secure,
    resolvedSecure: env.secure,
    mode: configuredMode,
    usedFallback: false,
    userMasked: env.user ? maskEmailAddress(env.user) : null,
    fromMasked: env.from ? maskEmailAddress(env.from) : null,
    toMasked: env.to ? maskEmailAddress(env.to) : null,
    hasPassword: true,
    connected: diag.connected,
    authOk: false,
    errorCode: diag.code,
    summary: diag.summary,
    hint: diag.hint,
    checkedAt,
    checks: env.checks,
    resolvedConfig: null,
  });
}

// Allow running directly as a standalone CLI script: `npm run smtp:check` or `tsx scripts/smtp-autoconfig.ts`
const currentFilePath = path.resolve(fileURLToPath(import.meta.url));
const invokedFilePath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedFilePath === currentFilePath) {
  runSmtpStartupAutoConfig({printToTerminal: true})
    .then((result) => {
      process.exitCode = result.ready ? 0 : 1;
    })
    .catch((err) => {
      console.error('[SMTP AUTO-CONFIG] Erro inesperado durante o diagnóstico:', err);
      process.exitCode = 1;
    });
}
