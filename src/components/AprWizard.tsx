import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  MapPin,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import {
  getIspPresetByServico,
  ISP_CONTROLES_LISTA,
  ISP_EPIS_LISTA,
  ISP_PERGUNTAS_PREVIAS,
  ISP_RISCOS_LISTA,
} from '../data/ispAprModel';
import {SERVICOS_TELECOM} from '../data/telecomCatalog';
import type {
  AprPayload,
  FotoEvidencia,
  GpsData,
  ParticipanteItem,
  RespostaSimNao,
  TipoServicoTelecom,
} from '../types/apr';
import {formatCPF, isValidCPF} from '../utils/cpf';
import {compressFieldPhoto} from '../utils/imageCompress';
import {loadTechnicianProfile, saveTechnicianProfile} from '../utils/offlineDb';
import {SignaturePad} from './SignaturePad';

interface AprWizardProps {
  isOnline: boolean;
  emailDestinatario: string | null;
  smtpConfigured: boolean;
  submitting: boolean;
  onSubmit: (payload: AprPayload) => Promise<void>;
}

const STEP_LABELS = [
  'Planejamento',
  'Perguntas Prévias',
  'Riscos (1–33)',
  'EPIs e Controles',
  'Participantes',
];

export const AprWizard: React.FC<AprWizardProps> = ({
  isOnline,
  emailDestinatario,
  smtpConfigured,
  submitting,
  onSubmit,
}) => {
  const initialProfile = useMemo(() => loadTechnicianProfile(), []);

  const [step, setStep] = useState(1);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Step 1: Header + 5 Passos
  const [servico, setServico] = useState<TipoServicoTelecom | ''>('');
  const [osContrato, setOsContrato] = useState('');
  const [local, setLocal] = useState('');
  const [cidade, setCidade] = useState(initialProfile.cidade);
  const [atividade, setAtividade] = useState('');
  const [dataAbertura] = useState(() => {
    const now = new Date();
    return now.toLocaleDateString('pt-BR') + ' ' + now.toLocaleTimeString('pt-BR', {hour: '2-digit', minute: '2-digit'});
  });

  const [passo1OQueFazer, setPasso1OQueFazer] = useState('');
  const [passo2ComoFazer, setPasso2ComoFazer] = useState('');
  const [passo3OQueNecessito, setPasso3OQueNecessito] = useState('');
  const [passo4ComoIncidente, setPasso4ComoIncidente] = useState('');
  const [passo5OQueFareiEvitar, setPasso5OQueFareiEvitar] = useState('');

  // Step 2: 6 Perguntas Sim/Não
  const [respostasPerguntas, setRespostasPerguntas] = useState<Record<string, RespostaSimNao | undefined>>({});
  const [motivoParalisacao, setMotivoParalisacao] = useState('');

  // Step 3: 31 Riscos + 32, 33
  const [riscosMarcados, setRiscosMarcados] = useState<number[]>([]);
  const [risco32Texto, setRisco32Texto] = useState('');
  const [risco33Texto, setRisco33Texto] = useState('');

  // Step 4: 18 EPIs + Outros + 11 Controles + Outras medidas + Fotos
  const [episMarcados, setEpisMarcados] = useState<string[]>([]);
  const [episOutros, setEpisOutros] = useState('');
  const [controlesMarcados, setControlesMarcados] = useState<string[]>([]);
  const [controleExtraTexto, setControleExtraTexto] = useState('');
  const [outrasMedidasControle, setOutrasMedidasControle] = useState('');
  const [fotos, setFotos] = useState<FotoEvidencia[]>([]);
  const [compressingPhoto, setCompressingPhoto] = useState(false);

  // Step 5: Participantes (1–10) + CPF + GPS
  const [executorCPF, setExecutorCPF] = useState(initialProfile.cpf);
  const [participantes, setParticipantes] = useState<ParticipanteItem[]>([
    {
      id: 'p-1',
      nome: initialProfile.nome,
      funcao: initialProfile.funcao || 'Técnico Telecom',
      assinaturaDataUrl: '',
    },
  ]);
  const [gps, setGps] = useState<GpsData | null>(null);
  const [gpsStatus, setGpsStatus] = useState<'loading' | 'ok' | 'unavailable'>('loading');

  const fetchGps = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('unavailable');
      return;
    }
    setGpsStatus('loading');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGps({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          precisao: Math.round(pos.coords.accuracy),
          capturadoEm: new Date().toISOString(),
        });
        setGpsStatus('ok');
      },
      () => {
        setGpsStatus('unavailable');
      },
      {enableHighAccuracy: true, timeout: 8000, maximumAge: 60000},
    );
  }, []);

  useEffect(() => {
    fetchGps();
  }, [fetchGps]);

  const handleServicoChange = (novoServico: TipoServicoTelecom) => {
    setServico(novoServico);
    setAtividade(novoServico);
    const preset = getIspPresetByServico(novoServico);
    setPasso1OQueFazer(preset.oQueFazer);
    setPasso2ComoFazer(preset.comoFazer);
    setPasso3OQueNecessito(preset.oQueNecessito);
    setPasso4ComoIncidente(preset.comoIncidente);
    setPasso5OQueFareiEvitar(preset.oQueFareiEvitar);
    setRiscosMarcados(preset.riscosPadrao);
    setEpisMarcados(preset.episPadrao);
    setControlesMarcados(preset.controlesPadrao);
    setErrorMsg(null);
  };

  const hasPerguntaNao = useMemo(
    () => ISP_PERGUNTAS_PREVIAS.some((q) => respostasPerguntas[q.id] === 'Não'),
    [respostasPerguntas],
  );

  const perguntasRespondidasCount = useMemo(
    () => ISP_PERGUNTAS_PREVIAS.filter((q) => Boolean(respostasPerguntas[q.id])).length,
    [respostasPerguntas],
  );

  const toggleRisco = (num: number) => {
    setRiscosMarcados((prev) =>
      prev.includes(num) ? prev.filter((n) => n !== num) : [...prev, num].sort((a, b) => a - b),
    );
  };

  const toggleEpi = (id: string) => {
    setEpisMarcados((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const toggleControle = (id: string) => {
    setControlesMarcados((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    if (fotos.length >= 3) {
      setErrorMsg('Limite máximo de 3 evidências fotográficas por APR.');
      return;
    }

    setCompressingPhoto(true);
    setErrorMsg(null);
    try {
      const compressed = await compressFieldPhoto(files[0]);
      const defaultCaptions = [
        'Sinalização e escada posicionada',
        'Conferência de EPIs e cinto',
        'Condição do poste / ponto de acesso',
      ];
      setFotos((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          legenda: defaultCaptions[prev.length] || 'Evidência de campo',
          dataUrl: compressed.dataUrl,
          tamanhoKb: compressed.tamanhoKb,
        },
      ]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao processar foto.');
    } finally {
      setCompressingPhoto(false);
      e.target.value = '';
    }
  };

  const validateStep = (targetStep: number): string | null => {
    if (targetStep === 1) {
      if (
        !servico ||
        !osContrato.trim() ||
        !local.trim() ||
        !cidade.trim() ||
        !atividade.trim() ||
        !passo1OQueFazer.trim() ||
        !passo2ComoFazer.trim() ||
        !passo3OQueNecessito.trim() ||
        !passo4ComoIncidente.trim() ||
        !passo5OQueFareiEvitar.trim()
      ) {
        return 'Preencha todos os campos de identificação e os 05 passos de planejamento da tarefa.';
      }
    }

    if (targetStep === 2) {
      const pendentes = ISP_PERGUNTAS_PREVIAS.some((q) => !respostasPerguntas[q.id]);
      if (pendentes) {
        return 'Responda todas as 6 perguntas prévias (Sim ou Não) antes de continuar.';
      }
      if (hasPerguntaNao && !motivoParalisacao.trim()) {
        return 'Você marcou "NÃO" em uma das perguntas: não inicie o trabalho e descreva o motivo da paralisação.';
      }
    }

    if (targetStep === 3) {
      if (riscosMarcados.length === 0 && !risco32Texto.trim() && !risco33Texto.trim()) {
        return 'Marque pelo menos um risco envolvido na atividade (itens 1 a 33).';
      }
    }

    if (targetStep === 4) {
      if (episMarcados.length === 0 && !episOutros.trim()) {
        return 'Marque pelo menos um EPI necessário para a execução da atividade.';
      }
      if (controlesMarcados.length === 0 && !outrasMedidasControle.trim()) {
        return 'Marque pelo menos uma medida de controle adotada.';
      }
    }

    if (targetStep === 5) {
      const principal = participantes[0];
      if (!principal?.nome.trim() || !principal?.funcao.trim()) {
        return 'Informe o Nome e a Função do participante principal (linha 1).';
      }
      if (!isValidCPF(executorCPF)) {
        return 'Informe um CPF válido para o técnico responsável pela emissão.';
      }
      if (!principal.assinaturaDataUrl) {
        return 'A assinatura digital do participante principal é obrigatória.';
      }
      for (let i = 1; i < participantes.length; i++) {
        const p = participantes[i];
        if ((p.nome.trim() || p.assinaturaDataUrl) && (!p.nome.trim() || !p.funcao.trim() || !p.assinaturaDataUrl)) {
          return `Complete Nome, Função e Assinatura do Participante ${i + 1} ou remova a linha.`;
        }
      }
    }

    return null;
  };

  const goToStep = (target: number) => {
    if (target === step) return;
    if (target > step) {
      for (let s = step; s < target; s++) {
        const err = validateStep(s);
        if (err) {
          setErrorMsg(err);
          setStep(s);
          window.scrollTo({top: 0, behavior: 'smooth'});
          return;
        }
      }
    }
    setErrorMsg(null);
    setStep(target);
    window.scrollTo({top: 0, behavior: 'smooth'});
  };

  const handleFinalSubmit = async () => {
    for (let s = 1; s <= 5; s++) {
      const err = validateStep(s);
      if (err) {
        setErrorMsg(err);
        setStep(s);
        window.scrollTo({top: 0, behavior: 'smooth'});
        return;
      }
    }

    const principal = participantes[0];
    setErrorMsg(null);
    saveTechnicianProfile({
      nome: principal.nome.trim(),
      cpf: formatCPF(executorCPF),
      cidade: cidade.trim(),
      funcao: principal.funcao.trim(),
    });

    const validParticipants = participantes
      .filter((p) => p.nome.trim() && p.assinaturaDataUrl)
      .slice(0, 10)
      .map((p) => ({
        ...p,
        nome: p.nome.trim(),
        funcao: p.funcao.trim() || 'Técnico',
      }));

    const payload: AprPayload = {
      clientUuid: crypto.randomUUID(),
      servico: servico as TipoServicoTelecom,
      osContrato: osContrato.trim(),
      local: local.trim(),
      cidade: cidade.trim(),
      atividade: atividade.trim(),
      dataAbertura,
      passo1OQueFazer: passo1OQueFazer.trim(),
      passo2ComoFazer: passo2ComoFazer.trim(),
      passo3OQueNecessito: passo3OQueNecessito.trim(),
      passo4ComoIncidente: passo4ComoIncidente.trim(),
      passo5OQueFareiEvitar: passo5OQueFareiEvitar.trim(),
      perguntasPrevias: ISP_PERGUNTAS_PREVIAS.map((q) => ({
        id: q.id,
        pergunta: q.pergunta,
        resposta: (respostasPerguntas[q.id] || 'Sim') as RespostaSimNao,
      })),
      riscosMarcados,
      risco32Texto: risco32Texto.trim(),
      risco33Texto: risco33Texto.trim(),
      episMarcados,
      episOutros: episOutros.trim(),
      controlesMarcados,
      controleExtraTexto: controleExtraTexto.trim(),
      outrasMedidasControle: outrasMedidasControle.trim(),
      participantes: validParticipants,
      executorNome: principal.nome.trim(),
      executorCPF: formatCPF(executorCPF),
      status: hasPerguntaNao ? 'paralisacao' : 'autorizada',
      motivoParalisacao: hasPerguntaNao ? motivoParalisacao.trim() : undefined,
      fotos,
      gps,
    };

    await onSubmit(payload);
  };

  return (
    <div className="space-y-6">
      {/* Modelo Oficial Ativo Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-700">
        <div className="flex items-center gap-3">
          <img
            src="/template-assets/isp-logo.png"
            alt="ISP Serviços"
            className="h-6 w-auto object-contain"
          />
          <span className="text-slate-300" aria-hidden="true">|</span>
          <span>
            Modelo oficial ativo: <strong className="text-slate-900">APR - Análise Preliminar de Riscos (11/01/2026)</strong> · Supervisor:{' '}
            <strong className="text-slate-900">Celso Vieira Leonardo</strong> (Assinatura gov.br / Autentique preservada)
          </span>
        </div>
      </div>

      {/* Stepper */}
      <nav aria-label="Etapas da APR" className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="grid grid-cols-5 gap-2">
          {STEP_LABELS.map((label, idx) => {
            const num = idx + 1;
            const isCurrent = step === num;
            const isDone = step > num;
            return (
              <button
                key={label}
                type="button"
                onClick={() => goToStep(num)}
                className="group flex flex-col items-center gap-1.5 text-center cursor-pointer"
              >
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-full text-xs font-bold tabular-nums transition-colors ${
                    isCurrent
                      ? 'bg-amber-500 text-slate-950'
                      : isDone
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-200 text-slate-600 group-hover:bg-slate-300'
                  }`}
                >
                  {isDone ? <Check className="h-4 w-4" /> : num}
                </span>
                <span
                  className={`hidden text-xs sm:block ${
                    isCurrent ? 'font-bold text-slate-900' : 'font-medium text-slate-500'
                  }`}
                >
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm font-medium text-rose-900"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-xs font-bold text-rose-700 hover:underline cursor-pointer"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-8 lg:col-span-8">
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-bold text-slate-900">01. Identificação e 05 Passos de Planejamento</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Selecione o serviço para preencher os 05 passos, riscos, EPIs e medidas de controle automaticamente (editáveis).
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                    Tipo de Serviço Telecom <span className="text-rose-600">*</span>
                  </label>
                  <select
                    value={servico}
                    onChange={(e) => handleServicoChange(e.target.value as TipoServicoTelecom)}
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-amber-500 focus:bg-white focus:outline-none"
                  >
                    <option value="">Selecione o serviço...</option>
                    {SERVICOS_TELECOM.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                    Nº da O.S. / Contrato <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={osContrato}
                    onChange={(e) => setOsContrato(e.target.value)}
                    placeholder="Ex: OS #894210"
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 font-mono text-sm text-slate-900 focus:border-amber-500 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                    Local (Endereço / Ponto) <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={local}
                    onChange={(e) => setLocal(e.target.value)}
                    placeholder="Ex: Rua das Flores, 140 - Centro"
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-amber-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                    Cidade <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={cidade}
                    onChange={(e) => setCidade(e.target.value)}
                    placeholder="Ex: São Fidélis - RJ"
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-amber-500 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                    Atividade (impresso no topo da APR) <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={atividade}
                    onChange={(e) => setAtividade(e.target.value)}
                    placeholder="Ex: Instalação de Internet FTTH"
                    className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-amber-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-slate-800">Data</label>
                  <input
                    type="text"
                    value={dataAbertura}
                    readOnly
                    className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2.5 font-mono tabular-nums text-sm text-slate-600"
                  />
                </div>
              </div>

              {/* 5 Passos */}
              <div className="space-y-3 border-t border-slate-200 pt-4">
                <h3 className="text-sm font-bold text-slate-900">
                  Siga os 05 passos para planejamento da tarefa
                </h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      1- O que fazer? <span className="text-rose-600">*</span>
                    </label>
                    <textarea
                      rows={2}
                      value={passo1OQueFazer}
                      onChange={(e) => setPasso1OQueFazer(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-slate-50 p-2.5 text-xs text-slate-900 focus:border-amber-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      2- Como fazer a tarefa? <span className="text-rose-600">*</span>
                    </label>
                    <textarea
                      rows={2}
                      value={passo2ComoFazer}
                      onChange={(e) => setPasso2ComoFazer(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-slate-50 p-2.5 text-xs text-slate-900 focus:border-amber-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      3- O que necessito para fazê-lo? <span className="text-rose-600">*</span>
                    </label>
                    <textarea
                      rows={2}
                      value={passo3OQueNecessito}
                      onChange={(e) => setPasso3OQueNecessito(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-slate-50 p-2.5 text-xs text-slate-900 focus:border-amber-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      4- Como poderia ter um incidente? <span className="text-rose-600">*</span>
                    </label>
                    <textarea
                      rows={2}
                      value={passo4ComoIncidente}
                      onChange={(e) => setPasso4ComoIncidente(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-slate-50 p-2.5 text-xs text-slate-900 focus:border-amber-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      5- O que farei para evitar o incidente <span className="text-rose-600">*</span>
                    </label>
                    <textarea
                      rows={2}
                      value={passo5OQueFareiEvitar}
                      onChange={(e) => setPasso5OQueFareiEvitar(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-slate-50 p-2.5 text-xs text-slate-900 focus:border-amber-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  02. Verificação Prévia de Segurança
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Se você responder &ldquo;NÃO&rdquo; em pelo menos uma das perguntas abaixo, não comece o trabalho.
                </p>
              </div>

              <div className="divide-y divide-slate-200 rounded-xl border border-slate-200">
                {ISP_PERGUNTAS_PREVIAS.map((q) => {
                  const answer = respostasPerguntas[q.id];
                  return (
                    <div
                      key={q.id}
                      className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                    >
                      <span className="text-sm font-medium text-slate-800">{q.pergunta}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        {(['Sim', 'Não'] as const).map((opt) => {
                          const active = answer === opt;
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() =>
                                setRespostasPerguntas((prev) => ({...prev, [q.id]: opt}))
                              }
                              className={`min-h-[44px] min-w-[68px] rounded-xl border px-4 text-xs font-bold transition-colors cursor-pointer ${
                                active
                                  ? opt === 'Sim'
                                    ? 'border-emerald-600 bg-emerald-600 text-white'
                                    : 'border-rose-600 bg-rose-600 text-white'
                                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {hasPerguntaNao && (
                <div className="space-y-3 rounded-xl border border-rose-300 bg-rose-50 p-4">
                  <div className="flex items-start gap-2.5 text-rose-900">
                    <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" />
                    <div>
                      <p className="text-sm font-bold">
                        Trabalho Não Liberado — Registro de Paralisação / Direito de Recusa
                      </p>
                      <p className="mt-0.5 text-xs text-rose-800">
                        Descreva a condição impeditiva encontrada para registrar a paralisação e notificar o supervisor.
                      </p>
                    </div>
                  </div>
                  <textarea
                    rows={3}
                    value={motivoParalisacao}
                    onChange={(e) => setMotivoParalisacao(e.target.value)}
                    placeholder="Ex: Falta de permissão de trabalho / poste sem condições seguras de apoio..."
                    className="w-full rounded-xl border border-rose-300 bg-white p-3 text-sm text-slate-900 focus:border-rose-500 focus:outline-none"
                  />
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  03. Principais Riscos de Segurança e Saúde Ocupacional
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Marque os itens (1 a 31) aplicáveis à atividade. Os campos 32 e 33 são opcionais para riscos extras.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {ISP_RISCOS_LISTA.map((r) => {
                  const checked = riscosMarcados.includes(r.num);
                  return (
                    <label
                      key={r.num}
                      className={`flex min-h-[44px] items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                        checked
                          ? 'border-amber-500 bg-amber-50 text-slate-950 font-semibold'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRisco(r.num)}
                        className="h-4 w-4 rounded accent-amber-500 shrink-0"
                      />
                      <span className="font-mono tabular-nums text-slate-500">{String(r.num).padStart(2, '0')}</span>
                      <span className="truncate">{r.label}</span>
                    </label>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-3 border-t border-slate-200 pt-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">32. Outro risco (opcional)</label>
                  <input
                    type="text"
                    value={risco32Texto}
                    onChange={(e) => setRisco32Texto(e.target.value)}
                    placeholder="Ex: Ataque de insetos / cães"
                    className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs focus:border-amber-500 focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">33. Outro risco (opcional)</label>
                  <input
                    type="text"
                    value={risco33Texto}
                    onChange={(e) => setRisco33Texto(e.target.value)}
                    placeholder="Ex: Tráfego intenso em cruzamento"
                    className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs focus:border-amber-500 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  04. EPIs Necessários, Medidas de Controle & Fotos
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Selecione os EPIs e medidas de controle exatamente conforme o modelo oficial da APR.
                </p>
              </div>

              {/* EPIs */}
              <div className="space-y-3">
                <h3 className="text-sm font-bold text-slate-900">
                  Equipamentos de Proteção Individual ({episMarcados.length} marcados)
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {ISP_EPIS_LISTA.map((epi) => {
                    const checked = episMarcados.includes(epi.id);
                    return (
                      <label
                        key={epi.id}
                        className={`flex min-h-[44px] items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                          checked
                            ? 'border-amber-500 bg-amber-50 text-slate-950 font-semibold'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleEpi(epi.id)}
                          className="h-4 w-4 rounded accent-amber-500 shrink-0"
                        />
                        <span>{epi.label}</span>
                      </label>
                    );
                  })}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">Outros EPIs:</label>
                  <input
                    type="text"
                    value={episOutros}
                    onChange={(e) => setEpisOutros(e.target.value)}
                    placeholder="Ex: Luva isolante BT classe 00, detector de tensão..."
                    className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs focus:border-amber-500 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              {/* Medidas de Controle */}
              <div className="space-y-3 border-t border-slate-200 pt-5">
                <h3 className="text-sm font-bold text-slate-900">
                  Principais Medidas de Controle Adotadas ({controlesMarcados.length} marcadas)
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {ISP_CONTROLES_LISTA.map((ctrl) => {
                    const checked = controlesMarcados.includes(ctrl.id);
                    return (
                      <label
                        key={ctrl.id}
                        className={`flex min-h-[44px] items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                          checked
                            ? 'border-emerald-600 bg-emerald-50 text-slate-950 font-semibold'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleControle(ctrl.id)}
                          className="h-4 w-4 rounded accent-emerald-600 shrink-0"
                        />
                        <span>{ctrl.label}</span>
                      </label>
                    );
                  })}
                  <div>
                    <input
                      type="text"
                      value={controleExtraTexto}
                      onChange={(e) => setControleExtraTexto(e.target.value)}
                      placeholder="Outro controle (quadro extra)"
                      className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs focus:border-amber-500 focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Outras medidas de controle:
                  </label>
                  <textarea
                    rows={2}
                    value={outrasMedidasControle}
                    onChange={(e) => setOutrasMedidasControle(e.target.value)}
                    placeholder="Ex: Teste de ausência de tensão com detector antes de tocar no mensageiro..."
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 p-3 text-xs focus:border-amber-500 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              {/* Fotos */}
              <div className="space-y-3 border-t border-slate-200 pt-5">
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Evidências Fotográficas de Campo ({fotos.length}/3)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Fotos são incluídas na folha anexa de evidências e no PDF enviado por e-mail.
                    </p>
                  </div>
                  {fotos.length < 3 && (
                    <label className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer">
                      <Camera className="h-4 w-4 text-amber-400" />
                      <span>{compressingPhoto ? 'Comprimindo...' : 'Tirar / Anexar Foto'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        disabled={compressingPhoto}
                        onChange={handlePhotoUpload}
                        className="hidden"
                      />
                    </label>
                  )}
                </div>

                {fotos.length > 0 && (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    {fotos.map((foto) => (
                      <div key={foto.id} className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                        <div className="relative">
                          <img src={foto.dataUrl} alt={foto.legenda} className="h-32 w-full object-cover" />
                          <button
                            type="button"
                            onClick={() => setFotos((prev) => prev.filter((f) => f.id !== foto.id))}
                            aria-label="Remover foto"
                            className="absolute top-2 right-2 flex h-8 w-8 items-center justify-center rounded-lg bg-slate-950/80 text-white hover:bg-rose-600 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                        <div className="p-2">
                          <input
                            type="text"
                            value={foto.legenda}
                            onChange={(e) =>
                              setFotos((prev) =>
                                prev.map((f) =>
                                  f.id === foto.id ? {...f, legenda: e.target.value} : f,
                                ),
                              )
                            }
                            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="space-y-6">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  05. Participantes da Atividade & Validação
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Preencha os participantes (linhas 1 a 10). A assinatura digital original do Supervisor é mantida no documento.
                </p>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                  CPF do Técnico Emissor <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={executorCPF}
                  onChange={(e) => setExecutorCPF(formatCPF(e.target.value))}
                  placeholder="000.000.000-00"
                  className="min-h-[44px] w-full max-w-xs rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 font-mono tabular-nums text-sm text-slate-900 focus:border-amber-500 focus:bg-white focus:outline-none"
                />
              </div>

              <div className="space-y-4">
                {participantes.map((p, index) => (
                  <div key={p.id} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-slate-700">
                        Participante {index + 1} {index === 0 && '(Técnico Responsável)'}
                      </span>
                      {index > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setParticipantes((prev) => prev.filter((item) => item.id !== p.id))
                          }
                          className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Remover</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700">Nome</label>
                        <input
                          type="text"
                          value={p.nome}
                          onChange={(e) =>
                            setParticipantes((prev) =>
                              prev.map((item) =>
                                item.id === p.id ? {...item, nome: e.target.value} : item,
                              ),
                            )
                          }
                          placeholder="Nome completo"
                          className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700">Função</label>
                        <input
                          type="text"
                          value={p.funcao}
                          onChange={(e) =>
                            setParticipantes((prev) =>
                              prev.map((item) =>
                                item.id === p.id ? {...item, funcao: e.target.value} : item,
                              ),
                            )
                          }
                          placeholder="Ex: Técnico Telecom"
                          className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                        />
                      </div>
                    </div>

                    <SignaturePad
                      value={p.assinaturaDataUrl}
                      onChange={(dataUrl) =>
                        setParticipantes((prev) =>
                          prev.map((item) =>
                            item.id === p.id ? {...item, assinaturaDataUrl: dataUrl} : item,
                          ),
                        )
                      }
                    />
                  </div>
                ))}

                {participantes.length < 10 && (
                  <button
                    type="button"
                    onClick={() =>
                      setParticipantes((prev) => [
                        ...prev,
                        {
                          id: `p-${Date.now()}`,
                          nome: '',
                          funcao: 'Auxiliar Técnico',
                          assinaturaDataUrl: '',
                        },
                      ])
                    }
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                  >
                    <UserPlus className="h-4 w-4" />
                    <span>Adicionar Participante ({participantes.length}/10)</span>
                  </button>
                )}
              </div>

              {/* Supervisor Original Preview + GPS */}
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <span className="block text-xs font-bold text-slate-800">
                  Assinatura Digital Original do Supervisor (mantida na impressão e PDF):
                </span>
                <img
                  src="/template-assets/supervisor-assinatura.png"
                  alt="Assinatura digital original do supervisor Celso Vieira Leonardo"
                  className="w-full rounded-lg border border-slate-200 bg-white"
                />
                <div className="flex flex-col justify-between gap-2 pt-2 text-xs text-slate-600 sm:flex-row sm:items-center">
                  <div className="flex items-center gap-1.5 font-mono tabular-nums">
                    <MapPin className="h-4 w-4 text-amber-600 shrink-0" />
                    <span>
                      {gpsStatus === 'loading'
                        ? 'GPS: Obtendo localização...'
                        : gpsStatus === 'ok' && gps
                          ? `GPS: ${gps.lat.toFixed(6)}, ${gps.lng.toFixed(6)} (~${gps.precisao} m)`
                          : 'GPS: Não autorizado'}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-slate-500">
                      Destino: {smtpConfigured && emailDestinatario ? emailDestinatario : 'E-mail configurado no servidor'}
                    </span>
                    <button
                      type="button"
                      onClick={fetchGps}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" />
                      <span>Atualizar GPS</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Footer Buttons */}
          <div className="mt-8 flex items-center justify-between gap-3 border-t border-slate-200 pt-5">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => goToStep(step - 1)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Voltar</span>
              </button>
            ) : (
              <div />
            )}

            {step < 5 ? (
              <button
                type="button"
                onClick={() => goToStep(step + 1)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Próximo: {STEP_LABELS[step]}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={submitting}
                onClick={handleFinalSubmit}
                className={`inline-flex min-h-[46px] items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-bold text-white transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer ${
                  hasPerguntaNao
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {hasPerguntaNao ? (
                  <AlertOctagon className="h-4 w-4" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                <span>
                  {submitting
                    ? 'Emitindo e gerando cópia PDF...'
                    : hasPerguntaNao
                      ? isOnline
                        ? 'Registrar Paralisação, Baixar Cópia e Enviar E-mail'
                        : 'Salvar Paralisação Offline'
                      : isOnline
                        ? 'Emitir APR, Baixar Cópia e Enviar E-mail'
                        : 'Salvar APR na Fila Offline'}
                </span>
              </button>
            )}
          </div>
        </section>

        {/* Right Summary Sidebar */}
        <aside className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h3 className="text-sm font-bold text-slate-900">Resumo do Modelo ISP</h3>
            <ShieldCheck className="h-4 w-4 text-amber-600" />
          </div>
          <dl className="space-y-3 text-xs">
            <div>
              <dt className="text-slate-500">Atividade</dt>
              <dd className="mt-0.5 font-semibold text-slate-900">{atividade || 'Não selecionada'}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Local / O.S.</dt>
              <dd className="mt-0.5 font-mono tabular-nums font-semibold text-slate-900">
                {local ? `${local} (${osContrato || '—'})` : '—'}
              </dd>
            </div>
            <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3">
              <div>
                <dt className="text-slate-500">Perguntas (Sim/Não)</dt>
                <dd className="mt-0.5 font-mono tabular-nums font-bold text-slate-900">
                  {perguntasRespondidasCount}/6
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Riscos Marcados</dt>
                <dd className="mt-0.5 font-mono tabular-nums font-bold text-slate-900">
                  {riscosMarcados.length} itens
                </dd>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3">
              <div>
                <dt className="text-slate-500">EPIs / Controles</dt>
                <dd className="mt-0.5 font-mono tabular-nums font-bold text-slate-900">
                  {episMarcados.length} / {controlesMarcados.length}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Participantes</dt>
                <dd className="mt-0.5 font-mono tabular-nums font-bold text-slate-900">
                  {participantes.length}/10
                </dd>
              </div>
            </div>
            <div className="border-t border-slate-100 pt-3">
              <dt className="text-slate-500">Status Previsto</dt>
              <dd className={`mt-0.5 font-semibold ${hasPerguntaNao ? 'text-rose-700' : 'text-emerald-700'}`}>
                {hasPerguntaNao ? 'Paralisação (NÃO marcado)' : 'Autorizada com assinatura do Supervisor'}
              </dd>
            </div>
          </dl>
        </aside>
      </div>
    </div>
  );
};
