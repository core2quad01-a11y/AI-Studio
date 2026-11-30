import React, {useState} from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  CloudOff,
  Download,
  Mail,
  MapPin,
  Plus,
  Printer,
  RefreshCw,
} from 'lucide-react';
import {
  ISP_CONTROLES_LISTA,
  ISP_EPIS_LISTA,
  ISP_PERGUNTAS_PREVIAS,
  ISP_RISCOS_LISTA,
} from '../data/ispAprModel';
import type {AprRecord, SmtpDiagnostic} from '../types/apr';
import {apiUrl, buildApiHeaders} from '../utils/api';
import {downloadAprPdfCopy} from '../utils/pdfDownload';

interface ReportViewProps {
  record: AprRecord;
  isOnline: boolean;
  autoDownloaded?: boolean;
  smtpDiagnostic?: SmtpDiagnostic;
  onRecheckSmtp?: () => void;
  onBack?: () => void;
  onNewApr: () => void;
  onRecordUpdated?: (updated: AprRecord) => void;
}

export const ReportView: React.FC<ReportViewProps> = ({
  record,
  isOnline,
  autoDownloaded = false,
  smtpDiagnostic,
  onRecheckSmtp,
  onBack,
  onNewApr,
  onRecordUpdated,
}) => {
  const [resending, setResending] = useState(false);
  const [downloadingCopy, setDownloadingCopy] = useState(false);
  const [copySaved, setCopySaved] = useState(autoDownloaded);
  const [feedback, setFeedback] = useState<{type: 'success' | 'error'; text: string} | null>(null);

  const isOfflinePending = Boolean(record.offlinePending);

  const handleDownloadCopy = async () => {
    if (isOfflinePending) {
      window.print();
      return;
    }
    setDownloadingCopy(true);
    setFeedback(null);
    const ok = await downloadAprPdfCopy(record);
    setDownloadingCopy(false);
    if (ok) {
      setCopySaved(true);
      setFeedback({
        type: 'success',
        text: `Cópia em PDF da ${record.id} baixada no dispositivo.`,
      });
    } else {
      setFeedback({
        type: 'error',
        text: 'Não foi possível baixar o PDF agora. Use o botão "Imprimir / Salvar PDF" como alternativa.',
      });
    }
  };

  const handleResendEmail = async () => {
    if (!isOnline || isOfflinePending) return;
    setResending(true);
    setFeedback(null);
    try {
      const response = await fetch(apiUrl(`/api/aprs/${encodeURIComponent(record.id)}/reenviar`), {
        method: 'POST',
        headers: buildApiHeaders({}, true),
      });
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        erro?: string;
        record?: AprRecord;
      };
      if (!response.ok || !data.ok) {
        if (data.record && onRecordUpdated) onRecordUpdated(data.record);
        throw new Error(data.erro || 'Não foi possível reenviar o e-mail.');
      }
      if (data.record && onRecordUpdated) onRecordUpdated(data.record);
      setFeedback({
        type: 'success',
        text: `PDF reenviado com sucesso para ${data.record?.emailDestinatario || 'o destinatário configurado'}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Falha ao reenviar e-mail.',
      });
    } finally {
      setResending(false);
    }
  };

  const perguntasPrevias = Array.isArray(record.perguntasPrevias) ? record.perguntasPrevias : [];
  const riscosMarcados = Array.isArray(record.riscosMarcados) ? record.riscosMarcados : [];
  const episMarcados = Array.isArray(record.episMarcados) ? record.episMarcados : [];
  const controlesMarcados = Array.isArray(record.controlesMarcados) ? record.controlesMarcados : [];
  const participantes =
    Array.isArray(record.participantes) && record.participantes.length > 0
      ? record.participantes
      : record.executorNome
        ? [
            {
              id: 'legacy-1',
              nome: record.executorNome,
              funcao: 'Técnico Telecom',
              assinaturaDataUrl: record.assinaturaDataUrl || '',
            },
          ]
        : [];

  const getPerguntaResposta = (id: string) =>
    perguntasPrevias.find((q) => q.id === id)?.resposta;

  const riscosCol1 = ISP_RISCOS_LISTA.slice(0, 11);
  const riscosCol2 = ISP_RISCOS_LISTA.slice(11, 22);
  const riscosCol3 = ISP_RISCOS_LISTA.slice(22, 31);

  const episCol1 = ISP_EPIS_LISTA.slice(0, 6);
  const episCol2 = ISP_EPIS_LISTA.slice(6, 12);
  const episCol3 = ISP_EPIS_LISTA.slice(12, 18);

  const ctrlCol1 = ISP_CONTROLES_LISTA.slice(0, 4);
  const ctrlCol2 = ISP_CONTROLES_LISTA.slice(4, 8);
  const ctrlCol3 = ISP_CONTROLES_LISTA.slice(8, 11);

  const participantRows = Array.from({length: 10}, (_, i) => participantes[i] || null);
  const displayLocal = record.local || record.endereco || '';
  const displayAtividade = record.atividade || record.servico || '';
  const displayData = record.dataAbertura || record.aberturaEm || '';

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Voltar</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleDownloadCopy}
            disabled={downloadingCopy}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-900 hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="h-4 w-4 text-emerald-700" />
            <span>
              {downloadingCopy
                ? 'Baixando cópia...'
                : isOfflinePending
                  ? 'Salvar Cópia (Imprimir PDF)'
                  : 'Baixar Cópia em PDF'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="h-4 w-4" />
            <span>Imprimir APR</span>
          </button>
          <button
            type="button"
            onClick={onNewApr}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Nova APR</span>
          </button>
        </div>
      </div>

      {/* Automatic PDF Copy Confirmation */}
      {copySaved && !isOfflinePending && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-950">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-sky-700 shrink-0" />
            <span>
              <strong>Cópia local baixada:</strong> uma cópia em PDF oficial desta APR foi salva no seu dispositivo.
            </span>
          </div>
          <button
            type="button"
            onClick={handleDownloadCopy}
            className="font-semibold text-sky-800 underline hover:text-sky-950 cursor-pointer"
          >
            Baixar novamente
          </button>
        </div>
      )}

      {/* Email / Sync Banner */}
      {isOfflinePending || record.emailStatus === 'pending_offline' ? (
        <div className="no-print flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
          <CloudOff className="h-4 w-4 text-amber-700 shrink-0" />
          <span>Salva na fila offline. Será enviada ao servidor e por e-mail assim que reconectar.</span>
        </div>
      ) : record.emailStatus === 'sent' ? (
        <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900">
          <div className="flex items-center gap-2.5">
            <Mail className="h-4 w-4 text-emerald-700 shrink-0" />
            <span>
              <strong>E-mail enviado</strong> para {record.emailDestinatario || 'destinatário configurado'} ({record.id}).
            </span>
          </div>
          <button
            type="button"
            onClick={handleResendEmail}
            disabled={resending || !isOnline}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${resending ? 'animate-spin' : ''}`} />
            <span>{resending ? 'Reenviando...' : 'Reenviar E-mail'}</span>
          </button>
        </div>
      ) : (
        <div className="no-print space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Mail className="mt-0.5 h-4 w-4 text-rose-700 shrink-0" />
              <div>
                <p className="font-bold">
                  APR salva ({record.id}), mas o envio por e-mail falhou:
                </p>
                <p className="mt-0.5 text-rose-800">
                  {record.emailError || smtpDiagnostic?.summary || 'Verifique a configuração SMTP no diagnóstico acima.'}
                </p>
                {smtpDiagnostic && smtpDiagnostic.status !== 'ok' && (
                  <p className="mt-1 font-mono text-[11px] text-rose-900/90">
                    Diagnóstico atual ({smtpDiagnostic.host}:{smtpDiagnostic.port} · {smtpDiagnostic.mode}): {smtpDiagnostic.hint}
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onRecheckSmtp && (
                <button
                  type="button"
                  onClick={onRecheckSmtp}
                  disabled={!isOnline}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-semibold text-rose-800 hover:bg-rose-100 cursor-pointer"
                >
                  <span>Testar SMTP</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleResendEmail}
                disabled={resending || !isOnline}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-800 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${resending ? 'animate-spin' : ''}`} />
                <span>{resending ? 'Tentando...' : 'Tentar Enviar E-mail'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`no-print rounded-xl border p-3 text-xs font-medium ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* EXACT 1-TO-1 ISP SERVIÇOS A4 PRINTABLE FORM */}
      <article className="print-only-container mx-auto max-w-[900px] overflow-x-auto rounded-xl border border-slate-300 bg-white p-4 text-black shadow-xs print:p-0 print:border-0">
        {/* Top Header */}
        <div className="mb-1.5 flex items-center justify-between gap-4 px-1">
          <img
            src="/template-assets/isp-logo.png"
            alt="ISP Serviços"
            className="h-10 w-auto object-contain"
          />
          <div className="flex items-baseline gap-3 text-right">
            <h1 className="text-lg font-bold tracking-tight text-black">
              APR - Análise Preliminar de Riscos
            </h1>
            <span className="text-[11px] font-bold text-black">ATUALIZAÇÃO: 11/01/2026</span>
          </div>
        </div>

        {record.status === 'paralisacao' && (
          <div className="mb-1.5 border border-rose-700 bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-900">
            ATIVIDADE PARALISADA (DIREITO DE RECUSA): {record.motivoParalisacao || 'Condição insegura identificada nas perguntas prévias.'}
          </div>
        )}

        {/* Main Official Table */}
        <table className="w-full border-collapse border border-black text-[10.5px] leading-tight print:text-[9px] print:leading-[1.15]">
          <tbody>
            {/* Local / Atividade / Data */}
            <tr>
              <td colSpan={4} className="border border-black px-1.5 py-1 align-top">
                <span className="font-bold">Local:</span> {displayLocal} - {record.cidade} ({record.osContrato})
              </td>
              <td colSpan={5} className="border border-black px-1.5 py-1 align-top">
                <span className="font-bold">Atividade:</span> {displayAtividade}
              </td>
              <td colSpan={3} className="border border-black px-1.5 py-1 align-top font-mono tabular-nums">
                <span className="font-sans font-bold">Data:</span> {displayData}
              </td>
            </tr>

            {/* 5 Passos Banner */}
            <tr>
              <td colSpan={12} className="border border-black bg-[#d9d9d9] px-1.5 py-0.5 text-center font-bold uppercase">
                SIGA OS 05 PASSOS DESCRITOS ABAIXO PARA UM EXCELENTE PLANEJAMENTO DE TAREFA
              </td>
            </tr>
            <tr>
              <td colSpan={4} className="border border-black px-1.5 py-1 align-top">
                <span className="font-bold">1- O que fazer?</span> {record.passo1OQueFazer}
              </td>
              <td colSpan={4} className="border border-black px-1.5 py-1 align-top">
                <span className="font-bold">2- Como fazer a tarefa?</span> {record.passo2ComoFazer}
              </td>
              <td colSpan={4} className="border border-black px-1.5 py-1 align-top">
                <span className="font-bold">3- O que necessito para fazê-lo?</span> {record.passo3OQueNecessito}
              </td>
            </tr>
            <tr>
              <td colSpan={4} className="border border-black px-1.5 py-1 align-top">
                <span className="font-bold">4- Como poderia ter um incidente?</span> {record.passo4ComoIncidente}
              </td>
              <td colSpan={8} className="border border-black px-1.5 py-1 align-top">
                <span className="font-bold">5- O que farei para evitar o incidente:</span> {record.passo5OQueFareiEvitar}
              </td>
            </tr>

            {/* 6 Perguntas Sim / Não */}
            <tr>
              <td colSpan={12} className="border border-black bg-[#d9d9d9] px-1.5 py-0.5 text-center font-bold">
                Se você responder &ldquo;NÃO&rdquo; em pelo menos uma das perguntas abaixo não comece o trabalho
              </td>
            </tr>
            {[0, 2, 4].map((pairStart) => {
              const leftQ = ISP_PERGUNTAS_PREVIAS[pairStart];
              const rightQ = ISP_PERGUNTAS_PREVIAS[pairStart + 1];
              const leftAns = getPerguntaResposta(leftQ.id);
              const rightAns = getPerguntaResposta(rightQ.id);
              return (
                <tr key={leftQ.id}>
                  <td className="w-8 border border-black px-1 py-0.5 text-center font-bold">
                    {leftAns === 'Sim' ? 'X Sim' : 'Sim'}
                  </td>
                  <td className="w-8 border border-black px-1 py-0.5 text-center font-bold">
                    {leftAns === 'Não' ? 'X Não' : 'Não'}
                  </td>
                  <td colSpan={4} className="border border-black px-1.5 py-0.5">
                    {leftQ.pergunta}
                  </td>
                  <td className="w-8 border border-black px-1 py-0.5 text-center font-bold">
                    {rightAns === 'Sim' ? 'X Sim' : 'Sim'}
                  </td>
                  <td className="w-8 border border-black px-1 py-0.5 text-center font-bold">
                    {rightAns === 'Não' ? 'X Não' : 'Não'}
                  </td>
                  <td colSpan={4} className="border border-black px-1.5 py-0.5">
                    {rightQ.pergunta}
                  </td>
                </tr>
              );
            })}

            {/* 31 Riscos + 32, 33 */}
            <tr>
              <td colSpan={12} className="border border-black bg-[#262626] px-1.5 py-0.5 text-center font-bold text-white">
                Marque com um X os principais riscos de Segurança e Saúde Ocupacional envolvidas na atividade
              </td>
            </tr>
            {Array.from({length: 11}, (_, rowIdx) => {
              const r1 = riscosCol1[rowIdx];
              const r2 = riscosCol2[rowIdx];
              const r3 = riscosCol3[rowIdx];
              const isExtra32 = rowIdx === 9;
              const isExtra33 = rowIdx === 10;
              return (
                <tr key={rowIdx}>
                  <td className="w-6 border border-black px-1 py-0.5 text-center font-bold">{r1.num}</td>
                  <td className="w-6 border border-black px-1 py-0.5 text-center font-bold">
                    {riscosMarcados.includes(r1.num) ? 'X' : ''}
                  </td>
                  <td colSpan={2} className="border border-black px-1.5 py-0.5">
                    {r1.label}
                  </td>

                  <td className="w-6 border border-black px-1 py-0.5 text-center font-bold">{r2.num}</td>
                  <td className="w-6 border border-black px-1 py-0.5 text-center font-bold">
                    {riscosMarcados.includes(r2.num) ? 'X' : ''}
                  </td>
                  <td colSpan={2} className="border border-black px-1.5 py-0.5">
                    {r2.label}
                  </td>

                  <td className="w-6 border border-black px-1 py-0.5 text-center font-bold">
                    {r3 ? r3.num : isExtra32 ? 32 : 33}
                  </td>
                  <td className="w-6 border border-black px-1 py-0.5 text-center font-bold">
                    {r3
                      ? riscosMarcados.includes(r3.num)
                        ? 'X'
                        : ''
                      : isExtra32
                        ? record.risco32Texto
                          ? 'X'
                          : ''
                        : record.risco33Texto
                          ? 'X'
                          : ''}
                  </td>
                  <td colSpan={2} className="border border-black px-1.5 py-0.5">
                    {r3 ? r3.label : isExtra32 ? record.risco32Texto : record.risco33Texto}
                  </td>
                </tr>
              );
            })}

            {/* EPIs */}
            <tr>
              <td colSpan={12} className="border border-black bg-[#d9d9d9] px-1.5 py-0.5 text-center font-bold">
                Marque com X os principais Equipamentos de Proteção Individual necessários
              </td>
            </tr>
            {Array.from({length: 6}, (_, rowIdx) => {
              const e1 = episCol1[rowIdx];
              const e2 = episCol2[rowIdx];
              const e3 = episCol3[rowIdx];
              return (
                <tr key={rowIdx}>
                  <td className="w-6 border border-black px-1 py-0.5 text-center font-bold">
                    {episMarcados.includes(e1.id) ? 'X' : ''}
                  </td>
                  <td colSpan={2} className="border border-black px-1.5 py-0.5">
                    {e1.label}
                  </td>

                  <td className="w-6 border border-black px-1 py-0.5 text-center font-bold">
                    {episMarcados.includes(e2.id) ? 'X' : ''}
                  </td>
                  <td colSpan={2} className="border border-black px-1.5 py-0.5">
                    {e2.label}
                  </td>

                  <td className="w-6 border border-black px-1 py-0.5 text-center font-bold">
                    {episMarcados.includes(e3.id) ? 'X' : ''}
                  </td>
                  <td colSpan={2} className="border border-black px-1.5 py-0.5">
                    {e3.label}
                  </td>

                  {rowIdx === 0 && (
                    <td colSpan={3} rowSpan={6} className="border border-black px-1.5 py-1 align-top">
                      <span className="font-bold">Outros:</span>
                      <div className="mt-1">{record.episOutros || ''}</div>
                    </td>
                  )}
                </tr>
              );
            })}

            {/* Medidas de Controle */}
            <tr>
              <td colSpan={12} className="border border-black bg-[#d9d9d9] px-1.5 py-0.5 text-center font-bold">
                Marque com X as principais medidas de controle adotadas
              </td>
            </tr>
            {Array.from({length: 4}, (_, rowIdx) => {
              const c1 = ctrlCol1[rowIdx];
              const c2 = ctrlCol2[rowIdx];
              const c3 = ctrlCol3[rowIdx];
              return (
                <tr key={rowIdx}>
                  <td className="w-6 border border-black px-1 py-0.5 text-center font-bold">
                    {controlesMarcados.includes(c1.id) ? 'X' : ''}
                  </td>
                  <td colSpan={3} className="border border-black px-1.5 py-0.5">
                    {c1.label}
                  </td>

                  <td className="w-6 border border-black px-1 py-0.5 text-center font-bold">
                    {controlesMarcados.includes(c2.id) ? 'X' : ''}
                  </td>
                  <td colSpan={3} className="border border-black px-1.5 py-0.5">
                    {c2.label}
                  </td>

                  <td className="w-6 border border-black px-1 py-0.5 text-center font-bold">
                    {c3
                      ? controlesMarcados.includes(c3.id)
                        ? 'X'
                        : ''
                      : record.controleExtraTexto
                        ? 'X'
                        : ''}
                  </td>
                  <td colSpan={3} className="border border-black px-1.5 py-0.5">
                    {c3 ? c3.label : record.controleExtraTexto}
                  </td>
                </tr>
              );
            })}
            <tr>
              <td colSpan={12} className="border border-black px-1.5 py-1 align-top">
                <span className="font-bold">Outras medidas de controle:</span> {record.outrasMedidasControle}
              </td>
            </tr>

            {/* Participantes da atividade */}
            <tr>
              <td colSpan={12} className="border border-black bg-[#d9d9d9] px-1.5 py-0.5 text-center font-bold">
                Participantes da atividade
              </td>
            </tr>
            <tr>
              <td className="w-6 border border-black px-1 py-0.5 text-center font-bold">#</td>
              <td colSpan={5} className="border border-black px-1.5 py-0.5 text-center font-bold">
                Nome
              </td>
              <td colSpan={3} className="border border-black px-1.5 py-0.5 text-center font-bold">
                Função
              </td>
              <td colSpan={3} className="border border-black px-1.5 py-0.5 text-center font-bold">
                Assinaturas
              </td>
            </tr>
            {participantRows.map((p, idx) => (
              <tr key={idx}>
                <td className="border border-black px-1 py-0.5 text-center font-bold">{idx + 1}</td>
                <td colSpan={5} className="border border-black px-1.5 py-0.5">
                  {p ? p.nome : ''}
                </td>
                <td colSpan={3} className="border border-black px-1.5 py-0.5">
                  {p ? p.funcao : ''}
                </td>
                <td colSpan={3} className="h-6 border border-black px-1.5 py-0.5 text-center">
                  {p?.assinaturaDataUrl ? (
                    <img
                      src={p.assinaturaDataUrl}
                      alt={`Assinatura de ${p.nome}`}
                      className="mx-auto h-5 w-32 object-contain"
                    />
                  ) : null}
                </td>
              </tr>
            ))}

            {/* Supervisor (Assinatura Digital Original Mantida!) */}
            <tr>
              <td colSpan={12} className="border border-black bg-[#d9d9d9] px-1.5 py-0.5 text-center font-bold">
                Supervisor
              </td>
            </tr>
            <tr>
              <td colSpan={12} className="border border-black p-0">
                <img
                  src="/template-assets/supervisor-assinatura.png"
                  alt="Assinatura digital original do Supervisor Celso Vieira Leonardo (gov.br)"
                  className="block w-full object-contain"
                />
              </td>
            </tr>
          </tbody>
        </table>

        {/* Autentique Digital Validation Footer */}
        <div className="mt-1.5">
          <img
            src="/template-assets/autentique-rodape.png"
            alt="Assinado com Assinatura Eletrônica Autentique - Hash SHA256 e link de validação"
            className="block w-full object-contain"
          />
        </div>

        {/* Complementary Audit & Field Photos (Page 2 on print if present) */}
        <div className="mt-4 border-t border-dashed border-slate-300 pt-3 text-[11px] text-slate-700">
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
            <span>Registro Digital: {record.id} · Emissor CPF: {record.executorCPF}</span>
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 text-amber-600" />
              {record.gps
                ? `GPS ${record.gps.lat.toFixed(6)}, ${record.gps.lng.toFixed(6)} (~${record.gps.precisao}m)`
                : 'GPS não capturado'}
            </span>
          </div>
          {record.integrityHash && (
            <div className="mt-1 font-mono text-[10px] text-slate-500 break-all">
              SHA-256 Emissão de Campo: {record.integrityHash}
            </div>
          )}

          {record.fotos && record.fotos.length > 0 && (
            <div className="mt-3 grid grid-cols-3 gap-3">
              {record.fotos.map((foto) => (
                <figure key={foto.id} className="rounded border border-slate-300 bg-slate-50 p-1">
                  {foto.dataUrl ? (
                    <img
                      src={foto.dataUrl}
                      alt={foto.legenda}
                      className="h-28 w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-28 items-center justify-center text-[10px] text-slate-400">
                      Foto armazenada no servidor
                    </div>
                  )}
                  <figcaption className="mt-1 text-[10px] text-slate-700">{foto.legenda}</figcaption>
                </figure>
              ))}
            </div>
          )}
        </div>
      </article>
    </div>
  );
};
