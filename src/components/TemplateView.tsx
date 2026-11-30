import React, {useState} from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  FileUp,
  Image as ImageIcon,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import type {AprTemplate} from '../types/apr';
import {apiUrl} from '../utils/api';
import {compressFieldPhoto} from '../utils/imageCompress';
import {SignaturePad} from './SignaturePad';

interface TemplateViewProps {
  template: AprTemplate | null;
  hasUploadedFile: boolean;
  isOnline: boolean;
  onTemplateSaved: (tpl: AprTemplate | null, hasFile: boolean) => void;
}

const DEFAULT_TEMPLATE: AprTemplate = {
  ativo: true,
  empresaNome: 'INFOLIC Telecom',
  documentoTitulo: 'APR Oficial Assinada Digitalmente',
  normas: 'NR-01 / NR-10 / NR-35',
  responsavelTecnicoNome: '',
  responsavelTecnicoRegistro: '',
  responsavelTecnicoAssinaturaDataUrl: undefined,
  logoDataUrl: undefined,
  termoDeclaracao:
    'Declaro que todas as medidas preventivas, EPIs e condições de segurança desta APR foram verificadas antes do início das atividades.',
  usarItensDoModelo: false,
  anexarPdfModelo: true,
  checklistPadrao: [],
  riscosPadrao: [],
  episPadrao: [],
  atualizadoEm: new Date().toISOString(),
};

export const TemplateView: React.FC<TemplateViewProps> = ({
  template,
  hasUploadedFile,
  isOnline,
  onTemplateSaved,
}) => {
  const [form, setForm] = useState<AprTemplate>(() => template || DEFAULT_TEMPLATE);
  const [fileUploaded, setFileUploaded] = useState(hasUploadedFile);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showSigPad, setShowSigPad] = useState(false);
  const [feedback, setFeedback] = useState<{type: 'success' | 'warning' | 'error'; text: string} | null>(null);

  const [newChkNorma, setNewChkNorma] = useState('NR-35');
  const [newChkPergunta, setNewChkPergunta] = useState('');
  const [newRiskPerigo, setNewRiskPerigo] = useState('');
  const [newRiskCategoria, setNewRiskCategoria] = useState('Altura / Elétrico');
  const [newEpiNome, setNewEpiNome] = useState('');
  const [newEpiCa, setNewEpiCa] = useState('');

  const handleUploadSignedDoc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg'];
    if (!allowed.includes(file.type)) {
      setFeedback({type: 'error', text: 'Envie um arquivo PDF, PNG ou JPG da APR assinada digitalmente.'});
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setFeedback({type: 'error', text: 'O arquivo excede o limite de 10 MB.'});
      return;
    }

    setUploading(true);
    setFeedback(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || '');
          const commaIdx = result.indexOf(',');
          resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
        };
        reader.onerror = () => reject(new Error('Não foi possível ler o arquivo selecionado.'));
        reader.readAsDataURL(file);
      });

      const resp = await fetch(apiUrl('/api/template/upload'), {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type,
          dataBase64: base64,
          analyzeWithAi: true,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        erro?: string;
        template?: AprTemplate;
        hasUploadedFile?: boolean;
        aiAnalyzed?: boolean;
        aiMessage?: string;
      };
      if (!resp.ok || !data.ok || !data.template) {
        throw new Error(data.erro || 'Falha ao enviar o arquivo de modelo.');
      }

      setForm(data.template);
      setFileUploaded(Boolean(data.hasUploadedFile));
      onTemplateSaved(data.template, Boolean(data.hasUploadedFile));

      if (data.aiAnalyzed) {
        setFeedback({
          type: 'success',
          text: 'Modelo enviado e campos extraídos automaticamente! Revise os dados abaixo e clique em Salvar Modelo Oficial.',
        });
      } else {
        setFeedback({
          type: 'warning',
          text:
            data.aiMessage ||
            'Arquivo da APR assinada salvo com sucesso! Complete ou ajuste os dados abaixo e salve.',
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao enviar arquivo do modelo.',
      });
    } finally {
      setUploading(false);
    }
  };

  const handleUploadLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const compressed = await compressFieldPhoto(file, 512, 0.85);
      setForm((prev) => ({...prev, logoDataUrl: compressed.dataUrl}));
    } catch (err) {
      setFeedback({type: 'error', text: err instanceof Error ? err.message : 'Imagem inválida.'});
    }
  };

  const handleUploadRespSignature = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      const compressed = await compressFieldPhoto(file, 640, 0.88);
      setForm((prev) => ({...prev, responsavelTecnicoAssinaturaDataUrl: compressed.dataUrl}));
      setShowSigPad(false);
    } catch (err) {
      setFeedback({type: 'error', text: err instanceof Error ? err.message : 'Imagem inválida.'});
    }
  };

  const handleSave = async () => {
    if (!isOnline) {
      setFeedback({type: 'error', text: 'Conecte-se à internet para salvar o modelo oficial no servidor.'});
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const resp = await fetch(apiUrl('/api/template'), {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(form),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        erro?: string;
        template?: AprTemplate;
        hasUploadedFile?: boolean;
      };
      if (!resp.ok || !data.ok || !data.template) {
        throw new Error(data.erro || 'Não foi possível salvar o modelo.');
      }
      setForm(data.template);
      setFileUploaded(Boolean(data.hasUploadedFile));
      onTemplateSaved(data.template, Boolean(data.hasUploadedFile));
      setFeedback({
        type: 'success',
        text: data.template.ativo
          ? 'Modelo oficial salvo e ativado para todas as novas APRs.'
          : 'Modelo salvo como inativo (usando padrão Telecom).',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao salvar modelo.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTemplate = async () => {
    if (!isOnline) return;
    setDeleting(true);
    setFeedback(null);
    try {
      const resp = await fetch(apiUrl('/api/template'), {method: 'DELETE'});
      if (!resp.ok) throw new Error('Falha ao remover modelo.');
      setForm(DEFAULT_TEMPLATE);
      setFileUploaded(false);
      onTemplateSaved(null, false);
      setFeedback({type: 'success', text: 'Modelo oficial removido. O app voltou ao padrão Telecom.'});
    } catch (err) {
      setFeedback({type: 'error', text: err instanceof Error ? err.message : 'Erro ao remover.'});
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Modelo Oficial de APR Assinada</h2>
          <p className="mt-1 text-sm text-slate-500">
            Envie o PDF ou imagem da sua APR assinada digitalmente para padronizar cabeçalho, co-assinatura técnica, itens e anexo em todas as novas APRs.
          </p>
        </div>

        <label className="inline-flex min-h-[42px] items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 cursor-pointer">
          <input
            type="checkbox"
            checked={form.ativo}
            onChange={(e) => setForm((prev) => ({...prev, ativo: e.target.checked}))}
            className="h-4 w-4 rounded accent-amber-500"
          />
          <span>Anexar documento adicional em todas as APRs</span>
        </label>
      </div>

      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-950">
        <p className="font-bold">Modelo Padrão Ativo: ISP Serviços (Assinado Digitalmente)</p>
        <p className="mt-1 text-emerald-900">
          Todas as APRs preenchidas já são geradas 1-para-1 no layout oficial da ISP Serviços (05 Passos, 6 perguntas prévias, 33 riscos, 18 EPIs, 11 controles, 10 participantes) mantendo intacta a assinatura digital gov.br do Supervisor Celso Vieira Leonardo e o selo Autentique. Use os campos abaixo apenas se precisar anexar uma folha complementar extra ao PDF.
        </p>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border p-4 text-sm font-medium ${
            feedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : feedback.type === 'warning'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Upload Signed APR File */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h3 className="text-base font-bold text-slate-900">01. Enviar APR Assinada Digitalmente</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Formatos aceitos: PDF, PNG ou JPG (até 10 MB). O arquivo fica guardado no servidor para referência e anexo automático.
            </p>
          </div>
          <label className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0 cursor-pointer">
            <FileUp className="h-4 w-4" />
            <span>{uploading ? 'Enviando e lendo...' : 'Enviar Arquivo Assinado'}</span>
            <input
              type="file"
              accept="application/pdf,image/png,image/jpeg"
              disabled={uploading || !isOnline}
              onChange={handleUploadSignedDoc}
              className="hidden"
            />
          </label>
        </div>

        {fileUploaded && form.arquivoModeloNome && (
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <FileCheck2 className="h-5 w-5 text-emerald-600 shrink-0" />
              <div className="text-xs">
                <p className="font-semibold text-slate-900">{form.arquivoModeloNome}</p>
                <p className="font-mono tabular-nums text-slate-500">
                  {form.arquivoModeloMime} · {form.arquivoModeloTamanhoKb || 0} KB
                </p>
              </div>
            </div>
            <a
              href={apiUrl('/api/template/file')}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Abrir Documento Enviado</span>
            </a>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
          <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={form.anexarPdfModelo}
              disabled={form.arquivoModeloMime !== 'application/pdf'}
              onChange={(e) => setForm((prev) => ({...prev, anexarPdfModelo: e.target.checked}))}
              className="mt-0.5 h-4 w-4 rounded accent-amber-500"
            />
            <div>
              <span className="block font-semibold text-slate-900">
                Anexar o PDF assinado ao final de todo PDF gerado
              </span>
              <span className="text-slate-500">
                Quando o técnico emitir uma APR, o PDF enviado por e-mail incluirá o documento modelo assinado em seguida.
              </span>
            </div>
          </label>

          <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={form.usarItensDoModelo}
              onChange={(e) => setForm((prev) => ({...prev, usarItensDoModelo: e.target.checked}))}
              className="mt-0.5 h-4 w-4 rounded accent-amber-500"
            />
            <div>
              <span className="block font-semibold text-slate-900">
                Substituir checklist, riscos e EPIs pelos do modelo
              </span>
              <span className="text-slate-500">
                Usa os itens listados abaixo em todas as novas APRs (desmarcado mantém os itens dinâmicos por serviço).
              </span>
            </div>
          </label>
        </div>
      </section>

      {/* Institutional Header & Technical Responsible */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
        <div>
          <h3 className="text-base font-bold text-slate-900">02. Cabeçalho Institucional e Co-Assinatura Técnica</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Estes dados e a assinatura/carimbo do Responsável Técnico aparecerão no relatório e no PDF de todas as APRs emitidas.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Empresa / Emissora</label>
            <input
              type="text"
              value={form.empresaNome}
              onChange={(e) => setForm((prev) => ({...prev, empresaNome: e.target.value}))}
              placeholder="Ex: INFOLIC Telecom"
              className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm focus:border-amber-500 focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Título / Código do Modelo</label>
            <input
              type="text"
              value={form.documentoTitulo}
              onChange={(e) => setForm((prev) => ({...prev, documentoTitulo: e.target.value}))}
              placeholder="Ex: APR-001 Rev. 03"
              className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm focus:border-amber-500 focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Normas Aplicáveis</label>
            <input
              type="text"
              value={form.normas}
              onChange={(e) => setForm((prev) => ({...prev, normas: e.target.value}))}
              placeholder="Ex: NR-01 / NR-10 / NR-35"
              className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm focus:border-amber-500 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Responsável Técnico que Assina o Modelo (Engenheiro / TST)
            </label>
            <input
              type="text"
              value={form.responsavelTecnicoNome}
              onChange={(e) => setForm((prev) => ({...prev, responsavelTecnicoNome: e.target.value}))}
              placeholder="Nome completo do responsável técnico"
              className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm focus:border-amber-500 focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Registro Profissional (CREA / MTE / CPF)
            </label>
            <input
              type="text"
              value={form.responsavelTecnicoRegistro}
              onChange={(e) => setForm((prev) => ({...prev, responsavelTecnicoRegistro: e.target.value}))}
              placeholder="Ex: CREA-RJ 2020101234"
              className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 font-mono text-sm focus:border-amber-500 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 border-t border-slate-200 pt-4 sm:grid-cols-2">
          {/* Logo */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-slate-700">Logo da Empresa (opcional)</span>
            <div className="flex items-center gap-3">
              {form.logoDataUrl ? (
                <img
                  src={form.logoDataUrl}
                  alt="Logo da empresa"
                  className="h-14 w-14 rounded-lg border border-slate-200 bg-white object-contain p-1"
                />
              ) : (
                <div className="flex h-14 w-14 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 text-slate-400">
                  <ImageIcon className="h-5 w-5" />
                </div>
              )}
              <label className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                <span>Enviar Logo</span>
                <input type="file" accept="image/*" onChange={handleUploadLogo} className="hidden" />
              </label>
              {form.logoDataUrl && (
                <button
                  type="button"
                  onClick={() => setForm((prev) => ({...prev, logoDataUrl: ''}))}
                  className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                >
                  Remover
                </button>
              )}
            </div>
          </div>

          {/* Technical Responsible Signature Image */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-slate-700">
              Assinatura / Carimbo do Responsável Técnico
            </span>
            <div className="flex flex-wrap items-center gap-3">
              {form.responsavelTecnicoAssinaturaDataUrl && (
                <img
                  src={form.responsavelTecnicoAssinaturaDataUrl}
                  alt="Assinatura do responsável técnico"
                  className="h-14 w-36 rounded-lg border border-slate-200 bg-white object-contain p-1"
                />
              )}
              <label className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                <span>Enviar Imagem</span>
                <input type="file" accept="image/*" onChange={handleUploadRespSignature} className="hidden" />
              </label>
              <button
                type="button"
                onClick={() => setShowSigPad((v) => !v)}
                className="inline-flex min-h-[40px] items-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {showSigPad ? 'Fechar Quadro' : 'Assinar na Tela'}
              </button>
              {form.responsavelTecnicoAssinaturaDataUrl && (
                <button
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({...prev, responsavelTecnicoAssinaturaDataUrl: ''}))
                  }
                  className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                >
                  Limpar
                </button>
              )}
            </div>
            {showSigPad && (
              <div className="pt-2">
                <SignaturePad
                  value={form.responsavelTecnicoAssinaturaDataUrl || ''}
                  onChange={(dataUrl) =>
                    setForm((prev) => ({...prev, responsavelTecnicoAssinaturaDataUrl: dataUrl}))
                  }
                />
              </div>
            )}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-700">
            Termo de Declaração / Responsabilidade do Modelo
          </label>
          <textarea
            rows={2}
            value={form.termoDeclaracao}
            onChange={(e) => setForm((prev) => ({...prev, termoDeclaracao: e.target.value}))}
            className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-sm focus:border-amber-500 focus:bg-white focus:outline-none"
          />
        </div>
      </section>

      {/* Editable Checklist, Risks & EPIs extracted from template */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-6">
        <div>
          <h3 className="text-base font-bold text-slate-900">03. Itens Padrão Extraídos / Configurados no Modelo</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Ajuste os itens de checklist, riscos e EPIs que serão carregados automaticamente quando a opção &ldquo;Substituir checklist, riscos e EPIs pelos do modelo&rdquo; estiver marcada.
          </p>
        </div>

        {/* Checklist Items */}
        <div className="space-y-2.5">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Checklist ({form.checklistPadrao.length})
          </h4>
          {form.checklistPadrao.map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
              <div>
                <span className="font-mono font-semibold text-slate-500">[{item.norma}]</span>{' '}
                <span className="text-slate-900">{item.pergunta}</span>
              </div>
              <button
                type="button"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    checklistPadrao: prev.checklistPadrao.filter((c) => c.id !== item.id),
                  }))
                }
                className="text-rose-600 hover:text-rose-800 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={newChkNorma}
              onChange={(e) => setNewChkNorma(e.target.value)}
              placeholder="Norma"
              className="min-h-[40px] rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs sm:w-28"
            />
            <input
              type="text"
              value={newChkPergunta}
              onChange={(e) => setNewChkPergunta(e.target.value)}
              placeholder="Adicionar pergunta do checklist do modelo..."
              className="min-h-[40px] flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs"
            />
            <button
              type="button"
              onClick={() => {
                if (!newChkPergunta.trim()) return;
                setForm((prev) => ({
                  ...prev,
                  checklistPadrao: [
                    ...prev.checklistPadrao,
                    {id: `tpl-chk-${Date.now()}`, norma: newChkNorma.trim() || 'NR-01', pergunta: newChkPergunta.trim()},
                  ],
                }));
                setNewChkPergunta('');
              }}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Adicionar</span>
            </button>
          </div>
        </div>

        {/* Risk Items */}
        <div className="space-y-2.5 border-t border-slate-200 pt-4">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Riscos Padrão ({form.riscosPadrao.length})
          </h4>
          {form.riscosPadrao.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
              <div>
                <span className="font-semibold text-slate-900">{r.perigo}</span>{' '}
                <span className="text-slate-500">· {r.categoria} · P{r.probabilidade} × S{r.severidade}</span>
              </div>
              <button
                type="button"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    riscosPadrao: prev.riscosPadrao.filter((item) => item.id !== r.id),
                  }))
                }
                className="text-rose-600 hover:text-rose-800 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={newRiskPerigo}
              onChange={(e) => setNewRiskPerigo(e.target.value)}
              placeholder="Adicionar perigo/risco do modelo..."
              className="min-h-[40px] flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs"
            />
            <input
              type="text"
              value={newRiskCategoria}
              onChange={(e) => setNewRiskCategoria(e.target.value)}
              placeholder="Categoria"
              className="min-h-[40px] rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs sm:w-40"
            />
            <button
              type="button"
              onClick={() => {
                if (!newRiskPerigo.trim()) return;
                setForm((prev) => ({
                  ...prev,
                  riscosPadrao: [
                    ...prev.riscosPadrao,
                    {
                      id: `tpl-r-${Date.now()}`,
                      perigo: newRiskPerigo.trim(),
                      categoria: newRiskCategoria.trim() || 'Operacional',
                      probabilidade: 3,
                      severidade: 4,
                    },
                  ],
                }));
                setNewRiskPerigo('');
              }}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Adicionar</span>
            </button>
          </div>
        </div>

        {/* EPI Items */}
        <div className="space-y-2.5 border-t border-slate-200 pt-4">
          <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
            EPIs Padrão ({form.episPadrao.length})
          </h4>
          {form.episPadrao.map((epi) => (
            <div key={epi.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
              <div>
                <span className="font-semibold text-slate-900">{epi.nome}</span>{' '}
                <span className="font-mono text-amber-700">({epi.ca})</span>
              </div>
              <button
                type="button"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    episPadrao: prev.episPadrao.filter((item) => item.id !== epi.id),
                  }))
                }
                className="text-rose-600 hover:text-rose-800 cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={newEpiNome}
              onChange={(e) => setNewEpiNome(e.target.value)}
              placeholder="Adicionar EPI do modelo..."
              className="min-h-[40px] flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs"
            />
            <input
              type="text"
              value={newEpiCa}
              onChange={(e) => setNewEpiCa(e.target.value)}
              placeholder="CA (ex: CA 36.142)"
              className="min-h-[40px] rounded-xl border border-slate-300 bg-slate-50 px-3 font-mono text-xs sm:w-36"
            />
            <button
              type="button"
              onClick={() => {
                if (!newEpiNome.trim()) return;
                setForm((prev) => ({
                  ...prev,
                  episPadrao: [
                    ...prev.episPadrao,
                    {id: `tpl-epi-${Date.now()}`, nome: newEpiNome.trim(), ca: newEpiCa.trim() || 'CA Válido'},
                  ],
                }));
                setNewEpiNome('');
                setNewEpiCa('');
              }}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Adicionar</span>
            </button>
          </div>
        </div>
      </section>

      {/* Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {template ? (
          <button
            type="button"
            disabled={deleting || !isOnline}
            onClick={handleDeleteTemplate}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-rose-300 bg-white px-4 py-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
          >
            <Trash2 className="h-4 w-4" />
            <span>{deleting ? 'Removendo...' : 'Remover Modelo'}</span>
          </button>
        ) : (
          <div />
        )}

        <button
          type="button"
          disabled={saving || !isOnline}
          onClick={handleSave}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
        >
          {saving ? <CheckCircle2 className="h-4 w-4" /> : <Save className="h-4 w-4" />}
          <span>{saving ? 'Salvando...' : 'Salvar Modelo Oficial'}</span>
        </button>
      </div>
    </div>
  );
};
