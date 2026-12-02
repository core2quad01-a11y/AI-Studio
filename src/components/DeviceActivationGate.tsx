import React, {useState} from 'react';
import {AlertTriangle, Globe, KeyRound, Lock, ShieldCheck, Smartphone} from 'lucide-react';
import type {AccessPublicStatus} from '../types/apr';
import {
  apiUrl,
  getApiBaseUrl,
  isAiStudioPrivatePreviewUrl,
  normalizeApiBaseUrl,
  setRuntimeApiBaseUrl,
  setRuntimeDeviceToken,
} from '../utils/api';
import {saveDeviceLicense} from '../utils/offlineDb';

interface DeviceActivationGateProps {
  deviceFingerprint: string;
  accessStatus: AccessPublicStatus | null;
  isOnline: boolean;
  onActivated: () => void;
  onOpenMasterPanel: () => void;
}

export const DeviceActivationGate: React.FC<DeviceActivationGateProps> = ({
  deviceFingerprint,
  accessStatus,
  isOnline,
  onActivated,
  onOpenMasterPanel,
}) => {
  const [technicianName, setTechnicianName] = useState('');
  const [deviceName, setDeviceName] = useState(() => {
    const ua = navigator.userAgent || '';
    if (/android/i.test(ua)) return 'Celular Android Campo';
    if (/iphone|ipad/i.test(ua)) return 'iPhone / iPad Campo';
    return 'Dispositivo de Campo';
  });
  const [keyCode, setKeyCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showServerConfig, setShowServerConfig] = useState(() => isAiStudioPrivatePreviewUrl(getApiBaseUrl()));
  const [serverUrlInput, setServerUrlInput] = useState(() => getApiBaseUrl());
  const [serverTestMsg, setServerTestMsg] = useState<{ok: boolean; text: string} | null>(null);
  const [testingServer, setTestingServer] = useState(false);

  const currentServerUrl = getApiBaseUrl();
  const isPrivatePreview = isAiStudioPrivatePreviewUrl(currentServerUrl);
  const isRevoked = accessStatus?.deviceStatus === 'revoked';

  const handleSaveAndTestServerUrl = async () => {
    setServerTestMsg(null);
    const normalized = normalizeApiBaseUrl(serverUrlInput);
    if (!normalized) {
      setServerTestMsg({
        ok: false,
        text: 'Informe uma URL HTTPS pública válida (ex.: https://seu-app.run.app).',
      });
      return;
    }
    if (isAiStudioPrivatePreviewUrl(normalized)) {
      setServerTestMsg({
        ok: false,
        text: 'Endereços ais-dev-* / ais-pre-* são pré-visualizações privadas do AI Studio (exigem login Google) e bloqueiam o APK. Use a URL pública do Deploy.',
      });
      return;
    }

    setTestingServer(true);
    try {
      const resp = await fetch(`${normalized}/api/health`, {cache: 'no-store'});
      const contentType = resp.headers.get('content-type') || '';
      if (!resp.ok || !contentType.includes('application/json')) {
        setServerTestMsg({
          ok: false,
          text: `O servidor respondeu HTTP ${resp.status} sem JSON válido. Verifique se o backend está publicado com acesso público.`,
        });
        return;
      }
      setRuntimeApiBaseUrl(normalized);
      setServerUrlInput(normalized);
      setError(null);
      setServerTestMsg({
        ok: true,
        text: 'Servidor público conectado com sucesso! Agora você já pode ativar o aparelho abaixo.',
      });
    } catch {
      setServerTestMsg({
        ok: false,
        text: 'Não foi possível alcançar este endereço. Verifique a internet e se a URL pública está online.',
      });
    } finally {
      setTestingServer(false);
    }
  };

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isOnline) {
      setError('Conecte-se à internet para validar sua chave de ativação na primeira vez.');
      return;
    }
    if (isAiStudioPrivatePreviewUrl(getApiBaseUrl())) {
      setShowServerConfig(true);
      setError(
        'Este APK está apontando para o link privado de pré-visualização do AI Studio (ais-dev/ais-pre), que exige login Google e bloqueia o celular. Informe a URL pública do servidor acima ou gere o APK sem exigir ativação.',
      );
      return;
    }
    setSubmitting(true);
    try {
      const resp = await fetch(apiUrl('/api/access/activate'), {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          keyCode: keyCode.trim().toUpperCase(),
          deviceFingerprint,
          deviceName: deviceName.trim(),
          technicianName: technicianName.trim(),
        }),
      });
      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        setShowServerConfig(true);
        setError(
          `O servidor retornou HTML/redirecionamento (HTTP ${resp.status}) em vez da API. Confirme se a URL configurada é de um servidor publicado publicamente (sem login intermediário).`,
        );
        return;
      }
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        deviceToken?: string;
        device?: {deviceName: string; technicianName: string; activatedAt: string};
        erro?: string;
      };
      if (!resp.ok || !data.ok || !data.deviceToken) {
        setError(data.erro || 'Não foi possível ativar este aparelho.');
        return;
      }

      setRuntimeDeviceToken(data.deviceToken);
      await saveDeviceLicense({
        id: 'current',
        deviceFingerprint,
        deviceToken: data.deviceToken,
        deviceName: data.device?.deviceName || deviceName.trim(),
        technicianName: data.device?.technicianName || technicianName.trim(),
        activatedAt: data.device?.activatedAt || new Date().toISOString(),
      });
      onActivated();
    } catch {
      setShowServerConfig(true);
      setError(
        'Falha ao comunicar com o servidor em nuvem. Verifique se a URL do servidor abaixo está publicada com acesso público (links ais-dev/ais-pre do AI Studio bloqueiam o APK).',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-amber-400">
          <Lock className="h-6 w-6" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-slate-900">Ativação de Acesso Obrigatória</h2>
          <p className="text-xs text-slate-500">
            {accessStatus?.organizationName || 'APR Digital Pro Telecom'} · Controle de Licenças
          </p>
        </div>
      </div>

      {isPrivatePreview && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-1.5"
        >
          <p className="flex items-center gap-1.5 font-bold text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
            <span>URL privada do AI Studio detectada</span>
          </p>
          <p className="leading-relaxed">
            O endereço atual (<span className="font-mono break-all">{currentServerUrl}</span>) exige login Google no navegador e bloqueia conexões do APK. Informe abaixo a URL pública do seu servidor publicado (Cloud Run / Render) ou gere o APK com a opção de ativação desmarcada para uso offline.
          </p>
        </div>
      )}

      {isRevoked && (
        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-semibold text-rose-900">
          Este dispositivo foi bloqueado pelo administrador no Painel Mestre. Solicite a reativação ou liberação de vaga.
        </div>
      )}

      {accessStatus && (
        <div className="mt-4 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
          <span className="text-slate-600">Vagas disponíveis no servidor</span>
          <span className="font-mono font-bold text-slate-900">
            {accessStatus.availableSeats} / {accessStatus.maxSeats}
          </span>
        </div>
      )}

      {showServerConfig && (
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Globe className="h-3.5 w-3.5 text-slate-600" />
              <span>URL Pública do Servidor</span>
            </span>
            <button
              type="button"
              onClick={() => setShowServerConfig(false)}
              className="text-[11px] font-semibold text-slate-500 underline cursor-pointer"
            >
              Ocultar
            </button>
          </div>
          <input
            type="url"
            value={serverUrlInput}
            onChange={(e) => setServerUrlInput(e.target.value)}
            placeholder="https://seu-servidor-publico.run.app"
            className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-amber-500 focus:outline-none"
          />
          <button
            type="button"
            disabled={testingServer}
            onClick={() => void handleSaveAndTestServerUrl()}
            className="inline-flex min-h-[36px] w-full items-center justify-center rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            {testingServer ? 'Testando conexão...' : 'Salvar e Testar Servidor'}
          </button>
          {serverTestMsg && (
            <p className={`text-[11px] font-semibold ${serverTestMsg.ok ? 'text-emerald-700' : 'text-rose-700'}`}>
              {serverTestMsg.text}
            </p>
          )}
        </div>
      )}

      <form onSubmit={handleActivate} className="mt-5 space-y-4">
        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 leading-relaxed">
            {error}
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-700">Nome do Técnico</label>
          <input
            type="text"
            value={technicianName}
            onChange={(e) => setTechnicianName(e.target.value)}
            required
            placeholder="Ex.: Carlos Eduardo Silva"
            className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700">Identificação do Aparelho</label>
          <div className="relative mt-1">
            <Smartphone className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              required
              placeholder="Ex.: Samsung A54 - Carro 03"
              className="min-h-[44px] w-full rounded-xl border border-slate-300 pr-3.5 pl-9 text-sm text-slate-900 focus:border-amber-500 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700">Chave de Liberação</label>
          <div className="relative mt-1">
            <KeyRound className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={keyCode}
              onChange={(e) => setKeyCode(e.target.value.toUpperCase())}
              required
              placeholder="APR-XXXX-XXXX"
              className="min-h-[44px] w-full rounded-xl border border-slate-300 pr-3.5 pl-9 font-mono text-sm uppercase text-slate-900 focus:border-amber-500 focus:outline-none"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting || !isOnline}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition-colors hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
        >
          <ShieldCheck className="h-4 w-4" />
          <span>{submitting ? 'Validando chave...' : 'Ativar Aparelho'}</span>
        </button>
      </form>

      <div className="mt-5 flex flex-col items-center gap-2 border-t border-slate-100 pt-4 text-center">
        {!showServerConfig && (
          <button
            type="button"
            onClick={() => setShowServerConfig(true)}
            className="text-xs font-semibold text-slate-500 underline hover:text-slate-800 cursor-pointer"
          >
            Configurar URL do Servidor ({currentServerUrl || 'mesmo domínio'})
          </button>
        )}
        <button
          type="button"
          onClick={onOpenMasterPanel}
          className="text-xs font-semibold text-slate-600 underline hover:text-slate-900 cursor-pointer"
        >
          Sou Administrador — Abrir Painel Mestre
        </button>
      </div>
    </div>
  );
};
