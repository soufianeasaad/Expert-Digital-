import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  ArrowUpRight,
  Briefcase,
  Building2,
  Euro,
  Package,
  TrendingDown,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { AnimatedNumber } from '../components/ui/AnimatedNumber';
import { DashboardSkeleton } from '../components/ui/Skeleton';
import { StatusLabel } from '../components/ui/StatusLabel';
import { useTheme } from '../context/ThemeContext';
import { api } from '../services/api';
import type { DashboardPeriod, DashboardResponse } from '../types';
import { formatCurrency, formatDateFr } from '../utils/format';

const PERIOD_OPTIONS: { id: DashboardPeriod; label: string }[] = [
  { id: 'week', label: 'Cette semaine' },
  { id: 'month', label: 'Ce mois' },
  { id: '3months', label: '3 derniers mois' },
  { id: 'year', label: 'Cette année' },
  { id: 'custom', label: 'Personnalisé' },
];

export function DashboardPage() {
  const { theme } = useTheme();
  const [period, setPeriod] = useState<DashboardPeriod>('year');
  const [customStart, setCustomStart] = useState('2026-01-01');
  const [customEnd, setCustomEnd] = useState('2026-12-31');
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDashboard(period, customStart, customEnd);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les statistiques.');
    } finally {
      setLoading(false);
    }
  }, [period, customStart, customEnd]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const isDark = theme === 'dark';
  const gridColor = isDark ? '#1E293B' : '#E2E8F0';
  const axisColor = isDark ? '#94A3B8' : '#64748B';
  const tooltipStyle = {
    backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
    borderColor: isDark ? '#334155' : '#E2E8F0',
    borderRadius: '10px',
    color: isDark ? '#F8FAFC' : '#0F172A',
    fontSize: '12px',
    boxShadow: '0 8px 24px rgba(15, 23, 42, 0.12)',
  };

  if (loading && !data) {
    return <DashboardSkeleton />;
  }

  if (error && !data) {
    return (
      <div className="rounded-xl border border-rose-200 bg-white p-8 text-center dark:border-rose-900/60 dark:bg-slate-900">
        <p className="text-sm font-medium text-rose-700 dark:text-rose-400">{error}</p>
        <button
          type="button"
          onClick={() => void loadDashboard()}
          className="mt-4 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-medium text-white hover:bg-[#1D4ED8]"
        >
          Réessayer
        </button>
      </div>
    );
  }

  if (!data) return null;

  const { kpis } = data;
  const maxClients = Math.max(1, kpis.totalClients.value);
  const kpiCards = [
    {
      title: 'Total clients',
      value: kpis.totalClients.value,
      format: 'number' as const,
      delta: kpis.totalClients.delta,
      deltaSuffix: 'vs période préc.',
      progress: 100,
      icon: Building2,
    },
    {
      title: 'Total personnels',
      value: kpis.totalPersonnels.value,
      format: 'number' as const,
      delta: kpis.totalPersonnels.delta,
      deltaSuffix: 'effectif',
      progress: Math.min(100, Math.round((kpis.totalPersonnels.value / Math.max(1, kpis.totalPersonnels.value + 3)) * 100)),
      icon: Users,
    },
    {
      title: 'Packs proposés',
      value: kpis.totalPacks.value,
      format: 'number' as const,
      delta: kpis.totalPacks.delta,
      deltaSuffix: 'catalogue actif',
      progress: Math.min(100, kpis.totalPacks.value * 20),
      icon: Package,
    },
    {
      title: 'Clients actifs',
      value: kpis.activeClients.value,
      format: 'number' as const,
      delta: kpis.activeClients.delta,
      deltaSuffix: 'du portefeuille',
      progress: Math.round((kpis.activeClients.value / maxClients) * 100),
      icon: UserCheck,
    },
    {
      title: 'Nouveaux clients',
      value: kpis.newClients.value,
      format: 'number' as const,
      delta: kpis.newClients.delta,
      deltaSuffix: 'vs période préc.',
      progress: Math.round((kpis.newClients.value / maxClients) * 100),
      icon: UserPlus,
    },
    {
      title: "Chiffre d'affaires total",
      value: kpis.totalRevenue.value,
      format: 'currency' as const,
      delta: kpis.totalRevenue.delta,
      deltaSuffix: 'contrats signés',
      progress: 86,
      icon: Euro,
    },
    {
      title: 'Revenus mensuels',
      value: kpis.monthlyRevenue.value,
      format: 'currency' as const,
      delta: kpis.monthlyRevenue.delta,
      deltaSuffix: 'vs mois préc.',
      progress:
        kpis.totalRevenue.value > 0
          ? Math.min(100, Math.round(((kpis.monthlyRevenue.value * 12) / kpis.totalRevenue.value) * 100))
          : 0,
      icon: ArrowUpRight,
    },
    {
      title: 'Projets en cours',
      value: kpis.ongoingProjects.value,
      format: 'number' as const,
      delta: kpis.ongoingProjects.delta,
      deltaSuffix: 'taux d’occupation',
      progress: Math.round((kpis.ongoingProjects.value / maxClients) * 100),
      icon: Briefcase,
    },
  ];

  const totalPackLinks = data.clientsByPack.reduce((sum, p) => sum + p.clients, 0);

  return (
    <div className="space-y-6">
      {/* Toolbar & Period Filters */}
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Vue synthétique en temps réel ·{' '}
            <span className="font-medium text-slate-900 dark:text-slate-100">
              {data.period.label}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filtrer par période"
            className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-800 dark:bg-slate-900"
          >
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  period === opt.id
                    ? 'bg-[#0B1221] text-white dark:bg-[#2563EB]'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {period === 'custom' && (
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1 dark:border-slate-800 dark:bg-slate-900">
              <input
                type="date"
                aria-label="Date de début"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="bg-transparent text-xs text-slate-800 focus:outline-none dark:text-slate-200"
              />
              <span className="text-xs text-slate-400">au</span>
              <input
                type="date"
                aria-label="Date de fin"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="bg-transparent text-xs text-slate-800 focus:outline-none dark:text-slate-200"
              />
            </div>
          )}
        </div>
      </div>

      {/* 8 KPI Cards Grid */}
      <section aria-label="Indicateurs clés de performance" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpiCards.map((card, idx) => {
          const Icon = card.icon;
          const hasDelta = card.delta !== null;
          const isPositive = hasDelta && (card.delta as number) >= 0;
          return (
            <article
              key={card.title}
              style={{ animationDelay: `${idx * 35}ms` }}
              className="animate-fade-up rounded-xl border border-slate-200 bg-white p-5 transition-colors duration-150 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
            >
              <div className="flex items-center justify-between gap-3">
                <p className="truncate text-xs font-medium text-slate-600 dark:text-slate-400">
                  {card.title}
                </p>
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  <Icon className="h-4 w-4" />
                </div>
              </div>

              <div className="mt-3 flex items-baseline justify-between gap-2">
                <p className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  <AnimatedNumber value={card.value} format={card.format} />
                </p>
              </div>

              <div className="mt-3 flex items-center gap-1.5 text-xs">
                {hasDelta ? (
                  <>
                    {isPositive ? (
                      <TrendingUp className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <TrendingDown className="h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
                    )}
                    <span
                      className={`font-semibold tabular-nums ${
                        isPositive
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {isPositive && card.deltaSuffix !== 'du portefeuille' && card.deltaSuffix !== 'taux d’occupation'
                        ? `+${card.delta}%`
                        : `${card.delta}%`}
                    </span>
                    <span className="truncate text-slate-500 dark:text-slate-400">
                      {card.deltaSuffix}
                    </span>
                  </>
                ) : (
                  <span className="text-slate-400 dark:text-slate-500">
                    {card.deltaSuffix === 'catalogue actif'
                      ? 'Offres actives enregistrées'
                      : 'Base de comparaison insuffisante'}
                  </span>
                )}
              </div>

              {/* Subtle horizontal progression bar */}
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-[#2563EB] transition-[width] duration-500 ease-out"
                  style={{ width: `${Math.max(4, Math.min(100, card.progress))}%` }}
                />
              </div>
            </article>
          );
        })}
      </section>

      {/* Primary Charts Row: Revenue Line + Clients by Pack Donut */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 xl:col-span-2 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Évolution du chiffre d'affaires
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Revenus récurrents mensuels estimés à partir des contrats actifs
              </p>
            </div>
            <span className="text-xs font-medium tabular-nums text-slate-500 dark:text-slate-400">
              Masse salariale mensuelle : {formatCurrency(data.payrollMonthly)}
            </span>
          </div>

          <div className="h-[290px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.revenueTrend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="month"
                  tick={{ fill: axisColor, fontSize: 12 }}
                  axisLine={{ stroke: gridColor }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: axisColor, fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k€`}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(value: unknown, name: unknown) => [
                    formatCurrency(Number(value)),
                    name === 'revenus' ? 'Revenus mensuels' : 'Contrats signés',
                  ]}
                />
                <Line
                  type="monotone"
                  dataKey="revenus"
                  stroke="#2563EB"
                  strokeWidth={2.5}
                  dot={{ r: 3.5, fill: '#2563EB', strokeWidth: 0 }}
                  activeDot={{ r: 5.5, fill: '#2563EB' }}
                  animationDuration={650}
                />
                <Line
                  type="monotone"
                  dataKey="signes"
                  stroke={isDark ? '#64748B' : '#0F172A'}
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  dot={false}
                  animationDuration={750}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Donut Chart: Clients by Pack */}
        <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Répartition des clients par service
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Incluant les packs principaux et complémentaires
            </p>
          </div>

          <div className="relative my-3 h-[210px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data.clientsByPack}
                  dataKey="clients"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={58}
                  outerRadius={84}
                  paddingAngle={2}
                  animationDuration={650}
                >
                  {data.clientsByPack.map((entry) => (
                    <Cell key={entry.id} fill={entry.color} stroke="none" />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(value: unknown) => [`${Number(value)} client(s)`, 'Souscriptions']}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {totalPackLinks}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                souscriptions
              </span>
            </div>
          </div>

          <ul className="mt-auto space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            {data.clientsByPack.map((pack) => (
              <li key={pack.id} className="flex items-center justify-between gap-2 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-sm"
                    style={{ backgroundColor: pack.color }}
                    aria-hidden="true"
                  />
                  <span className="truncate text-slate-700 dark:text-slate-300">
                    {pack.name}
                  </span>
                </div>
                <span className="shrink-0 font-semibold tabular-nums text-slate-900 dark:text-white">
                  {pack.clients}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Secondary Charts Row: New Clients Bar + Performance Area */}
      <section className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-5">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Évolution des nouveaux clients
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Nombre mensuel de nouvelles collaborations enregistrées
            </p>
          </div>
          <div className="h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.revenueTrend} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="month"
                  tick={{ fill: axisColor, fontSize: 12 }}
                  axisLine={{ stroke: gridColor }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: axisColor, fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(value: unknown) => [`${Number(value)} client(s)`, 'Nouveaux clients']}
                />
                <Bar
                  dataKey="nouveauxClients"
                  fill="#2563EB"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={38}
                  animationDuration={650}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-5">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Performance globale de l'entreprise
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Progression cumulée des revenus récurrents sur la période
            </p>
          </div>
          <div className="h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.revenueTrend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="perfGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563EB" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="month"
                  tick={{ fill: axisColor, fontSize: 12 }}
                  axisLine={{ stroke: gridColor }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: axisColor, fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k€`}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(value: unknown) => [formatCurrency(Number(value)), 'Cumul CA']}
                />
                <Area
                  type="monotone"
                  dataKey="performanceCumulee"
                  stroke="#2563EB"
                  strokeWidth={2.5}
                  fill="url(#perfGradient)"
                  animationDuration={750}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Recent Clients Summary Table */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Dernières collaborations
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Clients récemment ajoutés au portefeuille Expert Digital
            </p>
          </div>
          <Link
            to="/clients"
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-semibold text-[#2563EB] hover:text-[#1D4ED8] dark:text-blue-400"
          >
            <span>Voir tous les clients</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                <th className="px-5 py-3">Entreprise</th>
                <th className="px-5 py-3">Responsable</th>
                <th className="px-5 py-3">Service principal</th>
                <th className="px-5 py-3">Début</th>
                <th className="px-5 py-3 text-right">Montant</th>
                <th className="px-5 py-3">Statut</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.recentClients.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-sm text-slate-500">
                    Aucun client enregistré pour le moment.
                  </td>
                </tr>
              ) : (
                data.recentClients.map((client) => (
                  <tr
                    key={client.id}
                    className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-5 py-3 font-semibold text-slate-900 dark:text-white">
                      {client.companyName}
                    </td>
                    <td className="px-5 py-3 text-slate-600 dark:text-slate-300">
                      {client.contactName}
                    </td>
                    <td className="px-5 py-3 text-slate-600 dark:text-slate-300">
                      {client.packName}
                    </td>
                    <td className="px-5 py-3 tabular-nums text-slate-600 dark:text-slate-400">
                      {formatDateFr(client.startDate)}
                    </td>
                    <td className="px-5 py-3 text-right font-semibold tabular-nums text-slate-900 dark:text-white">
                      {formatCurrency(client.contractAmount)}
                    </td>
                    <td className="px-5 py-3">
                      <StatusLabel status={client.status} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
