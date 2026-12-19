import { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Download, FileSpreadsheet, FileText, RotateCcw } from 'lucide-react';
import { SkeletonBlock } from '../components/ui/Skeleton';
import { StatusLabel } from '../components/ui/StatusLabel';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { api } from '../services/api';
import type { ReportsResponse } from '../types';
import { downloadCsv, formatCurrency, formatDateFr } from '../utils/format';

type ReportTab = 'synthese' | 'clients' | 'personnels' | 'packs';

export function ReportsPage() {
  const { theme } = useTheme();
  const { showToast } = useToast();

  const [startDate, setStartDate] = useState('2026-01-01');
  const [endDate, setEndDate] = useState('2026-12-31');
  const [activeTab, setActiveTab] = useState<ReportTab>('synthese');
  const [data, setData] = useState<ReportsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadReports = useCallback(
    async (s?: string, e?: string) => {
      setLoading(true);
      try {
        const res = await api.getReports(s, e);
        setData(res);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Erreur lors du chargement des rapports.',
          'error'
        );
      } finally {
        setLoading(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    void loadReports(startDate, endDate);
  }, [loadReports, startDate, endDate]);

  const applyPreset = (preset: 'year' | 'h2' | 'q4' | 'all') => {
    if (preset === 'year') {
      setStartDate('2026-01-01');
      setEndDate('2026-12-31');
    } else if (preset === 'h2') {
      setStartDate('2026-07-01');
      setEndDate('2026-12-31');
    } else if (preset === 'q4') {
      setStartDate('2026-10-01');
      setEndDate('2026-12-31');
    } else {
      setStartDate('');
      setEndDate('');
    }
  };

  const handleExportCsv = () => {
    if (!data) return;
    if (activeTab === 'personnels') {
      downloadCsv(
        'expert-digital-personnels.csv',
        [
          'Nom complet',
          'Poste',
          'Département',
          'E-mail',
          'Téléphone',
          'Contrat',
          'Date de recrutement',
          'Salaire (€)',
          'Statut',
        ],
        data.personnels.map((p) => [
          p.fullName,
          p.position,
          p.department,
          p.email,
          p.phone,
          p.contractType,
          p.hireDate,
          p.salary,
          p.status,
        ])
      );
      showToast('Export CSV des personnels téléchargé.', 'success');
      return;
    }

    if (activeTab === 'packs') {
      downloadCsv(
        'expert-digital-packs.csv',
        [
          'Code',
          'Service',
          'Tarif mensuel (€)',
          'Clients liés',
          'Contrats actifs',
          'Chiffre d’affaires (€)',
        ],
        data.packPerformance.map((p) => [
          p.code,
          p.name,
          p.monthlyPrice,
          p.clientsCount,
          p.activeContracts,
          p.revenue,
        ])
      );
      showToast('Export CSV des packs téléchargé.', 'success');
      return;
    }

    downloadCsv(
      'expert-digital-clients.csv',
      [
        'Entreprise',
        'Responsable',
        'E-mail',
        'Téléphone',
        'Secteur',
        'Service principal',
        'Début',
        'Fin',
        'Montant (€)',
        'Statut',
      ],
      data.clients.map((c) => [
        c.companyName,
        c.contactName,
        c.email,
        c.phone,
        c.industry,
        c.packName,
        c.startDate,
        c.endDate,
        c.contractAmount,
        c.status,
      ])
    );
    showToast('Export CSV des clients téléchargé.', 'success');
  };

  const handleExportPdf = () => {
    if (!data) return;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const periodText =
      startDate && endDate
        ? `Période : ${formatDateFr(startDate)} au ${formatDateFr(endDate)}`
        : 'Période : Ensemble des données';

    doc.setFillColor(11, 18, 33);
    doc.rect(0, 0, 210, 32, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(18);
    doc.text('Expert Digital', 14, 15);
    doc.setFontSize(11);
    doc.setTextColor(191, 219, 254);
    doc.text(`Rapport d'activité et de performance · ${periodText}`, 14, 24);

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(12);
    doc.text('Synthèse exécutive', 14, 44);

    autoTable(doc, {
      startY: 48,
      head: [['Indicateur', 'Valeur']],
      body: [
        ['Chiffre d’affaires total (hors inactifs)', formatCurrency(data.summary.totalRevenue)],
        ['Revenus mensuels récurrents (est.)', formatCurrency(data.summary.monthlyRecurring)],
        ['Nombre de clients (actifs / total)', `${data.summary.activeClients} / ${data.summary.totalClients}`],
        ['Collaborateurs (actifs / total)', `${data.summary.activeStaff} / ${data.summary.totalStaff}`],
        ['Masse salariale mensuelle', formatCurrency(data.summary.monthlyPayroll)],
      ],
      styles: { fontSize: 9, cellPadding: 3 },
      headStyles: { fillColor: [37, 99, 235] },
    });

    const afterSummary = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 95;

    doc.setFontSize(12);
    doc.text('Performance par pack de services', 14, afterSummary + 12);

    autoTable(doc, {
      startY: afterSummary + 16,
      head: [['Code', 'Service', 'Clients', 'Contrats actifs', 'CA engagé']],
      body: data.packPerformance.map((p) => [
        p.code,
        p.name,
        String(p.clientsCount),
        String(p.activeContracts),
        formatCurrency(p.revenue),
      ]),
      styles: { fontSize: 8.5, cellPadding: 2.8 },
      headStyles: { fillColor: [11, 18, 33] },
    });

    const afterPacks = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 150;

    doc.setFontSize(12);
    doc.text('Détail des clients sur la période', 14, afterPacks + 12);

    autoTable(doc, {
      startY: afterPacks + 16,
      head: [['Entreprise', 'Service', 'Début', 'Montant', 'Statut']],
      body: data.clients.map((c) => [
        c.companyName,
        c.packName,
        formatDateFr(c.startDate),
        formatCurrency(c.contractAmount),
        c.status,
      ]),
      styles: { fontSize: 8, cellPadding: 2.5 },
      headStyles: { fillColor: [37, 99, 235] },
    });

    doc.save('expert-digital-rapport.pdf');
    showToast('Rapport PDF généré et téléchargé.', 'success');
  };

  const isDark = theme === 'dark';
  const gridColor = isDark ? '#1E293B' : '#E2E8F0';
  const axisColor = isDark ? '#94A3B8' : '#64748B';
  const tooltipStyle = {
    backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
    borderColor: isDark ? '#334155' : '#E2E8F0',
    borderRadius: '10px',
    color: isDark ? '#F8FAFC' : '#0F172A',
    fontSize: '12px',
  };

  return (
    <div className="space-y-6">
      {/* Controls Bar */}
      <section className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5 xl:flex-row xl:items-center xl:justify-between dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-800">
            <input
              type="date"
              aria-label="Date de début du rapport"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="bg-transparent text-xs text-slate-800 focus:outline-none dark:text-slate-100"
            />
            <span className="text-xs text-slate-400">au</span>
            <input
              type="date"
              aria-label="Date de fin du rapport"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="bg-transparent text-xs text-slate-800 focus:outline-none dark:text-slate-100"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => applyPreset('year')}
              className="rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Année 2026
            </button>
            <button
              type="button"
              onClick={() => applyPreset('h2')}
              className="rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              6 derniers mois
            </button>
            <button
              type="button"
              onClick={() => applyPreset('q4')}
              className="rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              T4 2026
            </button>
            <button
              type="button"
              onClick={() => applyPreset('all')}
              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Tout</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!data}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span>Exporter CSV / Excel</span>
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={!data}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-50"
          >
            <FileText className="h-4 w-4" />
            <span>Exporter PDF</span>
            <Download className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>

      {loading && !data ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <SkeletonBlock key={i} className="h-24 w-full" />
          ))}
        </div>
      ) : data ? (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500">Chiffre d'affaires période</p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {formatCurrency(data.summary.totalRevenue)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                MRR estimé : {formatCurrency(data.summary.monthlyRecurring)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500">Clients sur la période</p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {data.summary.totalClients}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {data.clientsByStatus.Actif} actifs · {data.clientsByStatus['En attente']} en attente · {data.clientsByStatus.Inactif} inactifs
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500">Recrutements période</p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {data.summary.totalStaff}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {data.summary.activeStaff} collaborateurs actifs
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-medium text-slate-500">Masse salariale mensuelle</p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {formatCurrency(data.summary.monthlyPayroll)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Collaborateurs actifs uniquement
              </p>
            </div>
          </div>

          {/* Section Tabs */}
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 w-fit dark:border-slate-800 dark:bg-slate-900">
            {[
              { id: 'synthese', label: 'Synthèse analytique' },
              { id: 'clients', label: `Rapport clients (${data.clients.length})` },
              { id: 'personnels', label: `Rapport personnels (${data.personnels.length})` },
              { id: 'packs', label: `Performance packs (${data.packPerformance.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as ReportTab)}
                className={`whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-medium transition-colors ${
                  activeTab === tab.id
                    ? 'bg-[#0B1221] text-white dark:bg-[#2563EB]'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab === 'synthese' && (
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Chiffre d'affaires par pack
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Comparaison des revenus engagés selon l'offre principale
                </p>
                <div className="mt-4 h-[260px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.packPerformance} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                      <XAxis
                        dataKey="code"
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
                        formatter={(val: unknown) => [formatCurrency(Number(val)), 'CA engagé']}
                      />
                      <Bar dataKey="revenue" fill="#2563EB" radius={[6, 6, 0, 0]} maxBarSize={48} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Revenus mensuels & acquisitions
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Progression mensuelle des revenus sur la période sélectionnée
                </p>
                <div className="mt-4 h-[260px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data.monthlySeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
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
                        formatter={(val: unknown, name: unknown) => [
                          name === 'revenus' ? formatCurrency(Number(val)) : String(val),
                          name === 'revenus' ? 'Revenus mensuels' : 'Nouveaux clients',
                        ]}
                      />
                      <Line
                        type="monotone"
                        dataKey="revenus"
                        stroke="#2563EB"
                        strokeWidth={2.5}
                        dot={{ r: 3 }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Department summary */}
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white xl:col-span-2 dark:border-slate-800 dark:bg-slate-900">
                <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    Répartition de l'équipe par département
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                        <th className="px-5 py-3">Département</th>
                        <th className="px-5 py-3 text-right">Collaborateurs</th>
                        <th className="px-5 py-3 text-right">Masse salariale active (€ / mois)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.departmentBreakdown.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="px-5 py-8 text-center text-slate-500">
                            Aucun collaborateur recruté sur cette période.
                          </td>
                        </tr>
                      ) : (
                        data.departmentBreakdown.map((row) => (
                          <tr key={row.department}>
                            <td className="px-5 py-3 font-medium text-slate-900 dark:text-white">
                              {row.department}
                            </td>
                            <td className="px-5 py-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                              {row.count}
                            </td>
                            <td className="px-5 py-3 text-right font-semibold tabular-nums text-slate-900 dark:text-white">
                              {formatCurrency(row.totalSalary)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'clients' && (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                      <th className="px-5 py-3">Entreprise</th>
                      <th className="px-4 py-3">Responsable</th>
                      <th className="px-4 py-3">Secteur</th>
                      <th className="px-4 py-3">Service principal</th>
                      <th className="px-4 py-3">Collaboration</th>
                      <th className="px-4 py-3 text-right">Montant</th>
                      <th className="px-5 py-3">Statut</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.clients.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-5 py-8 text-center text-slate-500">
                          Aucun client sur la période sélectionnée.
                        </td>
                      </tr>
                    ) : (
                      data.clients.map((c) => (
                        <tr key={c.id}>
                          <td className="px-5 py-3 font-semibold text-slate-900 dark:text-white">
                            {c.companyName}
                          </td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                            {c.contactName}
                          </td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                            {c.industry}
                          </td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                            {c.packName}
                          </td>
                          <td className="px-4 py-3 tabular-nums text-slate-600 dark:text-slate-400">
                            {formatDateFr(c.startDate)}
                          </td>
                          <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900 dark:text-white">
                            {formatCurrency(c.contractAmount)}
                          </td>
                          <td className="px-5 py-3">
                            <StatusLabel status={c.status} />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'personnels' && (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                      <th className="px-5 py-3">Collaborateur</th>
                      <th className="px-4 py-3">Poste</th>
                      <th className="px-4 py-3">Département</th>
                      <th className="px-4 py-3">Contrat</th>
                      <th className="px-4 py-3">Recrutement</th>
                      <th className="px-4 py-3 text-right">Salaire</th>
                      <th className="px-5 py-3">Statut</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.personnels.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-5 py-8 text-center text-slate-500">
                          Aucun collaborateur recruté sur la période sélectionnée.
                        </td>
                      </tr>
                    ) : (
                      data.personnels.map((p) => (
                        <tr key={p.id}>
                          <td className="px-5 py-3 font-semibold text-slate-900 dark:text-white">
                            {p.fullName}
                          </td>
                          <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                            {p.position}
                          </td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                            {p.department}
                          </td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                            {p.contractType}
                          </td>
                          <td className="px-4 py-3 tabular-nums text-slate-600 dark:text-slate-400">
                            {formatDateFr(p.hireDate)}
                          </td>
                          <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900 dark:text-white">
                            {formatCurrency(p.salary)}
                          </td>
                          <td className="px-5 py-3">
                            <StatusLabel status={p.status} />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'packs' && (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                      <th className="px-5 py-3">Code</th>
                      <th className="px-4 py-3">Service</th>
                      <th className="px-4 py-3 text-right">Tarif mensuel</th>
                      <th className="px-4 py-3 text-right">Clients liés</th>
                      <th className="px-4 py-3 text-right">Contrats actifs</th>
                      <th className="px-5 py-3 text-right">Chiffre d'affaires</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.packPerformance.map((p) => (
                      <tr key={p.id}>
                        <td className="px-5 py-3 font-semibold text-[#2563EB] dark:text-blue-400">
                          {p.code}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                          {p.name}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                          {formatCurrency(p.monthlyPrice)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                          {p.clientsCount}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                          {p.activeContracts}
                        </td>
                        <td className="px-5 py-3 text-right font-semibold tabular-nums text-slate-900 dark:text-white">
                          {formatCurrency(p.revenue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
