import React, {useState} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  MailWarning,
  RefreshCw,
  Send,
  Server,
  XCircle,
} from 'lucide-react';
import type {SmtpDiagnostic} from '../types/apr';
import {apiUrl} from '../utils/api';

interface SmtpDiagnosticIndicatorProps {
  diagnostic?: SmtpDiagnostic;
  checking: boolean;
  isOnline: boolean;
  onRecheck: () => void;
}

export const SmtpDiagnosticIndicator: React.FC<SmtpDiagnosticIndicatorProps> = ({
  diagnostic,
  checking,
  isOnline,
  onRecheck,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{ok: boolean; text: string} | null>(null);

  if (!isOnline) {
    return null;
  }

  const status = diagnostic?.status ?? 'not_configured';
  const isOk = status === 'ok';
  const isNotConfigured = status === 'not_configured';

  const handleSendTest = async () => {
    setSendingTest(true);
    setTestFeedback(null);
    try {
      const resp = await fetch(apiUrl('/api/smtp/test-email'), {method: 'POST'});
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        destinatario?: string;
        mode?: string;
        erro?: string;
      };
      if (resp.ok && data.ok) {
        setTestFeedback({
          ok: true,
          text: `E-mail de teste entregue para ${data.destinatario || diagnostic?.toMasked || 'destinatário'} via ${data.mode || diagnostic?.mode || 'SMTP'}.`,
        });
      } else {
        setTestFeedback({
          ok: false,
          text: data.erro || 'Não foi possível enviar o e-mail de teste.',
        });
        setExpanded(true);
      }
    } catch {
      setTestFeedback({
        ok: false,
        text: 'Erro de comunicação com o servidor ao enviar o e-mail de teste.',
      });
    } finally {
      setSendingTest(false);
    }
  };

  const containerTone = isOk
    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
    : isNotConfigured
      ? 'border-amber-200 bg-amber-50/80 text-amber-950'
      : 'border-rose-200 bg-rose-50/85 text-rose-950';

  const dotColor = isOk
    ? 'bg-emerald-500'
    : isNotConfigured
      ? 'bg-amber-500'
      : 'bg-rose-600';

  const statusLabel = checking && !diagnostic
    ? 'Verificando servidor de e-mail (SMTP)...'
    : isOk
      ? `E-mail SMTP OK · ${diagnostic?.host}:${diagnostic?.port} → ${diagnostic?.toMasked || ''}`
      : isNotConfigured
        ? `SMTP não configurado · ${diagnostic?.summary || 'Defina SMTP_PASSWORD em Secrets'}`
        : `Falha no SMTP (${diagnostic?.errorCode || 'ERRO'}) · ${diagnostic?.summary || 'Verifique a configuração'}`;

  return (
    <section
      aria-label="Diagnóstico de configuração de e-mail SMTP"
      className={`no-print border-b text-xs transition-colors ${containerTone}`}
    >
      <div className="mx-auto max-w-6xl px-4 py-2 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
          >
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotColor}`} aria-hidden="true" />
            <span className="truncate font-semibold">{statusLabel}</span>
            {diagnostic?.usedFallback && (
              <span className="hidden font-mono text-[11px] opacity-80 sm:inline">
                ({diagnostic.mode})
              </span>
            )}
          </button>

          <div className="flex items-center gap-2 shrink-0">
            {isOk && (
              <button
                type="button"
                onClick={handleSendTest}
                disabled={sendingTest || checking}
                className="inline-flex min-h-[30px] items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Send className={`h-3 w-3 ${sendingTest ? 'animate-pulse' : ''}`} />
                <span>{sendingTest ? 'Enviando...' : 'Enviar Teste'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onRecheck}
              disabled={checking}
              className="inline-flex min-h-[30px] items-center gap-1.5 rounded-lg border border-current/20 bg-white/80 px-2.5 py-1 text-[11px] font-semibold transition-colors hover:bg-white disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className={`h-3 w-3 ${checking ? 'animate-spin' : ''}`} />
              <span>{checking ? 'Testando...' : 'Testar SMTP'}</span>
            </button>
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-current/20 bg-white/80 px-2.5 py-1 text-[11px] font-semibold transition-colors hover:bg-white whitespace-nowrap cursor-pointer"
            >
              <span>{expanded ? 'Ocultar' : 'Detalhes'}</span>
              {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>

        {testFeedback && (
          <div
            className={`mt-2 flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-[11px] font-semibold ${
              testFeedback.ok
                ? 'border-emerald-300 bg-white text-emerald-900'
                : 'border-rose-300 bg-white text-rose-900'
            }`}
          >
            <span>{testFeedback.text}</span>
            <button
              type="button"
              onClick={() => setTestFeedback(null)}
              className="text-[10px] font-bold underline cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}

        {expanded && diagnostic && (
          <div className="mt-3 rounded-xl border border-slate-200 bg-white p-4 text-slate-800 shadow-xs">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-start gap-2.5">
                {isOk ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-600 shrink-0" />
                ) : isNotConfigured ? (
                  <MailWarning className="mt-0.5 h-4 w-4 text-amber-600 shrink-0" />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 text-rose-600 shrink-0" />
                )}
                <div>
                  <p className="text-xs font-bold text-slate-900">{diagnostic.summary}</p>
                  <p className="mt-0.5 text-xs text-slate-600">{diagnostic.hint}</p>
                  {diagnostic.fallbackNote && (
                    <p className="mt-1 text-[11px] font-medium text-emerald-700">
                      {diagnostic.fallbackNote}
                    </p>
                  )}
                </div>
              </div>
              <span className="font-mono text-[10px] text-slate-400">
                Verificado às {new Date(diagnostic.checkedAt).toLocaleTimeString('pt-BR')}
              </span>
            </div>

            <dl className="mt-3 grid grid-cols-2 gap-3 text-[11px] sm:grid-cols-5">
              <div className="rounded-lg bg-slate-50 p-2.5">
                <dt className="text-slate-500">Servidor & Porta</dt>
                <dd className="mt-0.5 font-mono font-semibold text-slate-900">
                  {diagnostic.host}:{diagnostic.port}
                </dd>
              </div>
              <div className="rounded-lg bg-slate-50 p-2.5">
                <dt className="text-slate-500">Modo / Protocolo</dt>
                <dd className="mt-0.5 font-mono font-semibold text-slate-900">{diagnostic.mode}</dd>
              </div>
              <div className="rounded-lg bg-slate-50 p-2.5">
                <dt className="text-slate-500">Remetente / Destino</dt>
                <dd className="mt-0.5 font-mono font-semibold text-slate-900">
                  {diagnostic.userMasked || '—'} → {diagnostic.toMasked || '—'}
                </dd>
              </div>
              <div className="rounded-lg bg-slate-50 p-2.5">
                <dt className="text-slate-500">Conexão TCP/TLS</dt>
                <dd
                  className={`mt-0.5 font-semibold ${
                    diagnostic.connected ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {diagnostic.connected ? 'Conectado' : 'Sem conexão'}
                </dd>
              </div>
              <div className="rounded-lg bg-slate-50 p-2.5">
                <dt className="text-slate-500">Autenticação</dt>
                <dd
                  className={`mt-0.5 font-semibold ${
                    diagnostic.authOk
                      ? 'text-emerald-700'
                      : !diagnostic.hasPassword
                        ? 'text-amber-700'
                        : 'text-rose-700'
                  }`}
                >
                  {diagnostic.authOk
                    ? 'Aprovada'
                    : !diagnostic.hasPassword
                      ? 'Senha ausente'
                      : `Recusada (${diagnostic.errorCode || 'EAUTH'})`}
                </dd>
              </div>
            </dl>

            {!isOk && (
              <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-700">
                <div className="flex items-center gap-1.5 font-bold text-slate-900">
                  <Server className="h-3.5 w-3.5 text-amber-600" />
                  <span>Configurações Genéricas Compatíveis (em Settings → Secrets)</span>
                </div>
                <div className="mt-2 grid grid-cols-1 gap-2 font-mono text-[10.5px] sm:grid-cols-3">
                  <div className="rounded border border-slate-200 bg-white p-2">
                    <p className="font-sans font-bold text-slate-900">Locaweb / Provedor Próprio</p>
                    <p>SMTP_HOST=email-ssl.com.br</p>
                    <p>SMTP_PORT=465 (ou 587)</p>
                    <p>SMTP_USER=seu@dominio.com.br</p>
                    <p>SMTP_PASSWORD=senha_da_conta</p>
                  </div>
                  <div className="rounded border border-slate-200 bg-white p-2">
                    <p className="font-sans font-bold text-slate-900">Gmail (Senha de App)</p>
                    <p>SMTP_HOST=smtp.gmail.com</p>
                    <p>SMTP_PORT=465 (ou 587)</p>
                    <p>SMTP_USER=conta@gmail.com</p>
                    <p>SMTP_PASSWORD=senha_app_16_digitos</p>
                  </div>
                  <div className="rounded border border-slate-200 bg-white p-2">
                    <p className="font-sans font-bold text-slate-900">Outlook / SMTP Genérico</p>
                    <p>SMTP_HOST=smtp.office365.com</p>
                    <p>SMTP_PORT=587 · SMTP_SSL=false</p>
                    <p>EMAIL_TO=destino@dominio.com</p>
                    <p>Ou defina RESEND_API_KEY</p>
                  </div>
                </div>
                <p className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-600">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                  <span>
                    Mesmo se o e-mail falhar, o aplicativo salva a APR no histórico e baixa automaticamente uma cópia em PDF no dispositivo.
                  </span>
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
