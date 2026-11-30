import React, {useCallback, useEffect, useState} from 'react';
import {BarChart3, RefreshCw} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {AdminAprStats, AprStatsRange} from '../types/apr';
import {apiUrl, buildApiHeaders} from '../utils/api';

interface DashboardStatsProps {
  adminToken: string;
  refreshNonce?: number;
  onAuthExpired?: () => void;
}

const RANGE_OPTIONS: Array<{id: AprStatsRange; label: string}> = [
  {id: '7d', label: '7 dias'},
  {id: '14d', label: '14 dias'},
  {id: '30d', label: '30 dias'},
  {id: '6m', label: '6 meses'},
];

interface TooltipPayloadItem {
  name?: string;
  value?: number;
  color?: string;
  dataKey?: string;
}

interface CustomTooltipProps {
  active?: boolean;
  label?: string;
  payload?: TooltipPayloadItem[];
}

const TrendTooltip: React.FC<CustomTooltipProps> = ({active, label, payload}) => {
  if (!active || !payload || payload.length === 0) return null;
  const total = payload.reduce((acc, item) => acc + (Number(item.value) || 0), 0);

  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs shadow-sm">
      <p className="font-mono font-bold text-slate-900">{label}</p>
      <div className="mt-1.5 space-y-1">
        {payload.map((entry) => (
          <div key={String(entry.dataKey || entry.name)} className="flex items-center justify-between gap-4">
            <span className="text-slate-600">{entry.name}</span>
            <span className="font-mono font-semibold tabular-nums text-slate-900">
              {entry.value ?? 0}
            </span>
          </div>
        ))}
        <div className="mt-1 flex items-center justify-between gap-4 border-t border-slate-100 pt-1">
          <span className="font-semibold text-slate-700">Total</span>
          <span className="font-mono font-bold tabular-nums text-slate-900">{total}</span>
        </div>
      </div>
    </div>
  );
};

export const DashboardStats: React.FC<DashboardStatsProps> = ({
  adminToken,
  refreshNonce = 0,
  onAuthExpired,
}) => {
  const [range, setRange] = useState<AprStatsRange>('14d');
  const [stats, setStats] = useState<AdminAprStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadStats = useCallback(
    async (selectedRange: AprStatsRange) => {
      if (!adminToken) return;
      setLoading(true);
      setError(null);
      try {
        const resp = await fetch(
          apiUrl(`/api/admin/access/stats?range=${encodeURIComponent(selectedRange)}`),
          {
            headers: buildApiHeaders({}, true),
            cache: 'no-store',
          },
        );
        if (resp.status === 401) {
          onAuthExpired?.();
          return;
        }
        if (!resp.ok) {
          throw new Error('Não foi possível carregar as estatísticas de APRs.');
        }
        const data = (await resp.json()) as AdminAprStats;
        setStats(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Erro ao consultar tendência de APRs.');
      } finally {
        setLoading(false);
      }
    },
    [adminToken, onAuthExpired],
  );

  useEffect(() => {
    void loadStats(range);
  }, [loadStats, range, refreshNonce]);

  const emailRate =
    stats && stats.summary.inPeriodTotal > 0
      ? Math.round((stats.summary.emailsEnviadosCount / stats.summary.inPeriodTotal) * 100)
      : 0;

  return (
    <section
      aria-label="Tendência de emissão de APRs da equipe"
      className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6"
    >
      {/* Header & Interactive Timeframe Control */}
      <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center">
        <div>
          <h3 className="text-base font-bold text-slate-900">Atividade da Equipe — Tendência de APRs</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Volume de APRs emitidas em campo por período, separando atividades autorizadas e paralisações.
          </p>
        </div>

        <div className="flex items-center gap-1 self-start rounded-xl bg-slate-100 p-1 sm:self-auto">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setRange(opt.id)}
              className={`min-h-[34px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                range === opt.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Loading Skeleton */}
      {loading && !stats ? (
        <div className="mt-5 space-y-5">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
          <div className="h-64 animate-pulse rounded-xl bg-slate-100" />
        </div>
      ) : error ? (
        <div className="mt-5 flex flex-col items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900 sm:flex-row sm:items-center">
          <p className="font-semibold">{error}</p>
          <button
            type="button"
            onClick={() => void loadStats(range)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-semibold text-rose-800 hover:bg-rose-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Tentar novamente</span>
          </button>
        </div>
      ) : stats ? (
        <div className="mt-5 space-y-6">
          {/* 4-Column Hairline KPI Strip (Zero Nested Cards) */}
          <dl className="grid grid-cols-2 divide-y divide-slate-200 border-b border-slate-100 pb-5 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
            <div className="py-2 pr-4 sm:py-0">
              <dt className="text-xs font-medium text-slate-500">APRs no período</dt>
              <dd className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {stats.summary.inPeriodTotal}
              </dd>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Total acumulado: <span className="font-mono tabular-nums">{stats.summary.totalAprs}</span>
              </p>
            </div>

            <div className="py-2 sm:px-4 sm:py-0">
              <dt className="text-xs font-medium text-slate-500">Autorizadas</dt>
              <dd className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700">
                {stats.summary.autorizadasCount}
              </dd>
              <p className="mt-0.5 text-[11px] text-slate-500">Liberações normais</p>
            </div>

            <div className="py-2 pr-4 sm:px-4 sm:py-0">
              <dt className="text-xs font-medium text-slate-500">Paralisações</dt>
              <dd className="mt-1 font-mono text-2xl font-bold tabular-nums text-rose-700">
                {stats.summary.paralisacoesCount}
              </dd>
              <p className="mt-0.5 text-[11px] text-slate-500">Direito de recusa</p>
            </div>

            <div className="py-2 sm:pl-4 sm:py-0">
              <dt className="text-xs font-medium text-slate-500">E-mails entregues</dt>
              <dd className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
                {stats.summary.emailsEnviadosCount}
                <span className="ml-1.5 text-xs font-medium text-slate-500">({emailRate}%)</span>
              </dd>
              <p className="mt-0.5 text-[11px] text-slate-500">
                <span className="font-mono tabular-nums">{stats.summary.uniqueTechnicians}</span> técnico(s) ativo(s)
              </p>
            </div>
          </dl>

          {/* Bar Chart Viewport */}
          {stats.summary.inPeriodTotal === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 px-6 py-12 text-center">
              <BarChart3 className="h-7 w-7 text-slate-400" />
              <p className="mt-2 text-sm font-semibold text-slate-900">
                Nenhuma APR emitida neste intervalo
              </p>
              <p className="mt-1 max-w-md text-xs text-slate-500">
                Assim que os técnicos emitirem APRs em campo ou você ampliar o filtro de período acima, o gráfico exibirá a evolução diária ou mensal automaticamente.
              </p>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={stats.series}
                  margin={{top: 8, right: 8, left: -16, bottom: 0}}
                  barCategoryGap="24%"
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                  <XAxis
                    dataKey="label"
                    tick={{fontSize: 11, fill: '#64748B'}}
                    tickLine={false}
                    axisLine={{stroke: '#CBD5E1'}}
                    interval={range === '30d' ? 3 : 0}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{fontSize: 11, fill: '#64748B'}}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip content={<TrendTooltip />} cursor={{fill: '#F8FAFC'}} />
                  <Legend
                    wrapperStyle={{fontSize: '12px', paddingTop: '10px'}}
                    iconType="square"
                    iconSize={10}
                  />
                  <Bar
                    dataKey="autorizadas"
                    name="Autorizadas"
                    stackId="apr"
                    fill="#16A34A"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={36}
                  />
                  <Bar
                    dataKey="paralisacoes"
                    name="Paralisações"
                    stackId="apr"
                    fill="#DC2626"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={36}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Compact Service Breakdown */}
          {stats.topServices.length > 0 && (
            <div className="border-t border-slate-100 pt-4">
              <p className="text-xs font-semibold text-slate-700">
                Principais serviços no período
              </p>
              <div className="mt-2.5 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                {stats.topServices.map((item) => {
                  const pct =
                    stats.summary.inPeriodTotal > 0
                      ? Math.round((item.count / stats.summary.inPeriodTotal) * 100)
                      : 0;
                  return (
                    <div key={item.servico} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate text-slate-700">{item.servico}</span>
                        <span className="font-mono font-semibold tabular-nums text-slate-900 shrink-0">
                          {item.count} <span className="font-normal text-slate-400">({pct}%)</span>
                        </span>
                      </div>
                      <progress
                        value={item.count}
                        max={Math.max(1, stats.summary.inPeriodTotal)}
                        aria-label={item.servico}
                        className="h-1.5 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-slate-100 [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-amber-500 [&::-moz-progress-bar]:bg-amber-500"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
};
