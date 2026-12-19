import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileDown,
  Lock,
  Pencil,
  Percent,
  Plus,
  RefreshCw,
  Repeat,
  Search,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Pagination } from '../components/ui/Pagination';
import { SkeletonBlock, TableSkeleton } from '../components/ui/Skeleton';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { api, ApiError } from '../services/api';
import type {
  FinanceEntry,
  FinanceEntryStatus,
  FinanceEntryType,
  FinancePeriod,
  FinanceResponse,
  PaymentMethod,
} from '../types';
import { exportFinanceReportPdf } from '../utils/financeReportPdf';
import { downloadCsv, formatCurrency, formatDateFr } from '../utils/format';

const PERIOD_OPTIONS: { value: FinancePeriod; label: string }[] = [
  { value: 'month', label: 'Ce mois' },
  { value: '3months', label: '3 mois' },
  { value: '6months', label: '6 mois' },
  { value: 'year', label: 'Cette année' },
  { value: 'custom', label: 'Personnalisé' },
];

const EXPENSE_CATEGORIES = [
  'Logiciels & SaaS',
  'Loyer & bureaux',
  'Marketing & publicité',
  'Comptabilité & juridique',
  'Matériel & équipement',
  'Sous-traitance',
  'Assurances & banque',
  'Déplacements & repas',
  'Taxes & impôts',
  'Autre dépense',
];

const REVENUE_CATEGORIES = [
  'Conseil & formation',
  'Affiliation & partenariats',
  'Maintenance & support',
  'Subvention & aide',
  'Produits numériques',
  'Autre revenu',
];

const PAYMENT_METHODS: PaymentMethod[] = [
  'Virement bancaire',
  'Carte bancaire',
  'Prélèvement',
  'Chèque',
  'Espèces',
];

const PAGE_SIZE = 10;

function formatExactCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

interface EntryFormState {
  type: FinanceEntryType;
  title: string;
  category: string;
  customCategory: string;
  amount: string;
  date: string;
  status: FinanceEntryStatus;
  method: PaymentMethod;
  counterparty: string;
  reference: string;
  recurring: boolean;
  notes: string;
}

function getDefaultForm(type: FinanceEntryType = 'Dépense'): EntryFormState {
  return {
    type,
    title: '',
    category: type === 'Dépense' ? EXPENSE_CATEGORIES[0] : REVENUE_CATEGORIES[0],
    customCategory: '',
    amount: '',
    date: new Date().toISOString().slice(0, 10),
    status: 'Validé',
    method: 'Carte bancaire',
    counterparty: '',
    reference: '',
    recurring: false,
    notes: '',
  };
}

export function FinancesPage() {
  const { settings } = useAuth();
  const { theme, density } = useTheme();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const [period, setPeriod] = useState<FinancePeriod>('year');
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    return `${d.getUTCFullYear()}-01-01`;
  });
  const [customEnd, setCustomEnd] = useState(() => new Date().toISOString().slice(0, 10));

  const [data, setData] = useState<FinanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filters for unified ledger
  const [searchQuery, setSearchQuery] = useState(() => searchParams.get('q') || '');
  const [typeFilter, setTypeFilter] = useState<'all' | FinanceEntryType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | FinanceEntryStatus>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'payment' | 'manual'>('all');
  const [page, setPage] = useState(1);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<FinanceEntry | null>(null);
  const [form, setForm] = useState<EntryFormState>(() => getDefaultForm('Dépense'));
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<FinanceEntry | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Sync ?q= param when navigating from global search
  useEffect(() => {
    const q = searchParams.get('q');
    if (q !== null) {
      setSearchQuery(q);
      setPage(1);
    }
  }, [searchParams]);

  const loadFinances = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const res = await api.getFinances(
          period,
          period === 'custom' ? customStart : undefined,
          period === 'custom' ? customEnd : undefined
        );
        setData(res);
      } catch (err) {
        const msg = err instanceof ApiError ? err.message : 'Impossible de charger les données financières.';
        setError(msg);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [period, customStart, customEnd]
  );

  useEffect(() => {
    void loadFinances(false);
  }, [loadFinances]);

  const isDark = theme === 'dark';
  const gridStroke = isDark ? '#1E293B' : '#E2E8F0';
  const axisTickColor = isDark ? '#94A3B8' : '#64748B';
  const tooltipStyle = {
    backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
    borderColor: isDark ? '#1E293B' : '#E2E8F0',
    borderRadius: '10px',
    fontSize: '12px',
    color: isDark ? '#F8FAFC' : '#0F172A',
    boxShadow: '0 10px 25px -5px rgba(15, 23, 42, 0.16)',
  };

  const cellPad = density === 'compact' ? 'py-2.5 px-4' : 'py-3.5 px-5';

  const filteredEntries = useMemo(() => {
    const entries = data?.entries || [];
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((entry) => {
      if (typeFilter !== 'all' && entry.type !== typeFilter) return false;
      if (statusFilter !== 'all' && entry.status !== statusFilter) return false;
      if (sourceFilter !== 'all' && entry.source !== sourceFilter) return false;
      if (q) {
        const hay = `${entry.title} ${entry.category} ${entry.counterparty} ${entry.reference} ${entry.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, searchQuery, typeFilter, statusFilter, sourceFilter]);

  const paginatedEntries = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filteredEntries.slice(start, start + PAGE_SIZE);
  }, [filteredEntries, page]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, typeFilter, statusFilter, sourceFilter, period]);

  const openCreateModal = (initialType: FinanceEntryType = 'Dépense') => {
    setEditingEntry(null);
    setForm(getDefaultForm(initialType));
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (entry: FinanceEntry) => {
    if (entry.readOnly) return;
    const presets = entry.type === 'Dépense' ? EXPENSE_CATEGORIES : REVENUE_CATEGORIES;
    const isPreset = presets.includes(entry.category);
    setEditingEntry(entry);
    setForm({
      type: entry.type,
      title: entry.title,
      category: isPreset ? entry.category : '__custom__',
      customCategory: isPreset ? '' : entry.category,
      amount: String(entry.amount),
      date: entry.date,
      status: entry.status,
      method: entry.method,
      counterparty: entry.counterparty,
      reference: entry.reference,
      recurring: entry.recurring,
      notes: entry.notes,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleTypeChange = (nextType: FinanceEntryType) => {
    const presets = nextType === 'Dépense' ? EXPENSE_CATEGORIES : REVENUE_CATEGORIES;
    setForm((prev) => ({
      ...prev,
      type: nextType,
      category: presets.includes(prev.category) ? prev.category : presets[0],
      customCategory: '',
    }));
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const title = form.title.trim();
    const category = (form.category === '__custom__' ? form.customCategory : form.category).trim();
    const amount = Number(form.amount.replace(',', '.'));

    if (title.length < 2) {
      setFormError('Le libellé doit contenir au moins 2 caractères.');
      return;
    }
    if (!category) {
      setFormError('Veuillez sélectionner ou saisir une catégorie.');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setFormError('Le montant doit être supérieur à 0 €.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) {
      setFormError('Veuillez sélectionner une date valide.');
      return;
    }

    const payload = {
      type: form.type,
      title,
      category,
      amount: Math.round(amount * 100) / 100,
      date: form.date,
      status: form.status,
      method: form.method,
      counterparty: form.counterparty.trim(),
      reference: form.reference.trim(),
      recurring: form.recurring,
      notes: form.notes.trim(),
    };

    setSaving(true);
    try {
      if (editingEntry) {
        await api.updateFinanceEntry(editingEntry.id, payload);
        showToast('Opération financière mise à jour.', 'success');
      } else {
        await api.createFinanceEntry(payload);
        showToast(`${form.type} enregistré${form.type === 'Dépense' ? 'e' : ''} avec succès.`, 'success');
      }
      setModalOpen(false);
      await loadFinances(true);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Erreur lors de l’enregistrement.';
      setFormError(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteFinanceEntry(deleteTarget.id);
      showToast('Opération financière supprimée.', 'success');
      setDeleteTarget(null);
      await loadFinances(true);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Suppression impossible.';
      showToast(msg, 'error');
    } finally {
      setDeleting(false);
    }
  };

  const handleExportCsv = () => {
    if (!data || filteredEntries.length === 0) {
      showToast('Aucune opération à exporter.', 'info');
      return;
    }
    downloadCsv(
      `finances-${data.period.startDate}-${data.period.endDate}.csv`,
      [
        'Date',
        'Type',
        'Libellé',
        'Catégorie',
        'Contrepartie',
        'Référence',
        'Statut',
        'Source',
        'Moyen de paiement',
        'Récurrent',
        'Montant (€)',
        'Notes',
      ],
      filteredEntries.map((entry) => [
        entry.date,
        entry.type,
        entry.title,
        entry.category,
        entry.counterparty,
        entry.reference,
        entry.status,
        entry.source === 'payment' ? 'Paiement client' : 'Saisie manuelle',
        entry.method,
        entry.recurring ? 'Oui' : 'Non',
        entry.type === 'Revenu' ? entry.amount : -entry.amount,
        entry.notes,
      ])
    );
    showToast('Export CSV généré.', 'success');
  };

  const handleExportPdf = () => {
    if (!data) return;
    try {
      exportFinanceReportPdf(data, settings);
      showToast('Rapport financier PDF téléchargé.', 'success');
    } catch {
      showToast('Impossible de générer le PDF financier.', 'error');
    }
  };

  const clearSearch = () => {
    setSearchQuery('');
    if (searchParams.has('q')) {
      const next = new URLSearchParams(searchParams);
      next.delete('q');
      setSearchParams(next, { replace: true });
    }
  };

  const summary = data?.summary;
  const categoryOptions = form.type === 'Dépense' ? EXPENSE_CATEGORIES : REVENUE_CATEGORIES;

  return (
    <div className="space-y-6">
      {/* Header & Period Controls */}
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Suivez vos revenus (paiements clients synchronisés automatiquement + autres entrées), vos dépenses et votre rentabilité nette.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadFinances(true)}
            disabled={refreshing}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Actualiser</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!data || filteredEntries.length === 0}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            onClick={handleExportPdf}
            disabled={!data}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <FileDown className="h-3.5 w-3.5" />
            <span>Rapport PDF</span>
          </button>

          <button
            type="button"
            onClick={() => openCreateModal('Dépense')}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-950"
          >
            <TrendingDown className="h-3.5 w-3.5" />
            <span>Dépense</span>
          </button>

          <button
            type="button"
            onClick={() => openCreateModal('Revenu')}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#2563EB] px-3.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#1D4ED8]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Nouvelle opération</span>
          </button>
        </div>
      </div>

      {/* Period Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-1.5">
          {PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setPeriod(opt.value)}
              className={`h-8 shrink-0 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-colors ${
                period === opt.value
                  ? 'bg-[#0B1221] text-white dark:bg-[#2563EB]'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {period === 'custom' ? (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
              <span>Du</span>
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </label>
            <label className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
              <span>au</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </label>
          </div>
        ) : (
          data && (
            <p className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
              Période :{' '}
              <span className="font-medium text-slate-700 dark:text-slate-200">
                {formatDateFr(data.period.startDate)} – {formatDateFr(data.period.endDate)}
              </span>
            </p>
          )
        )}
      </div>

      {error && (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadFinances(false)}
            className="shrink-0 whitespace-nowrap font-semibold underline"
          >
            Réessayer
          </button>
        </div>
      )}

      {/* KPI Cards */}
      {loading && !data ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <SkeletonBlock className="h-4 w-28" />
              <SkeletonBlock className="mt-4 h-8 w-32" />
              <SkeletonBlock className="mt-3 h-3 w-40" />
            </div>
          ))}
        </div>
      ) : summary ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {/* Revenus validés */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Revenus validés
              </p>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                <ArrowUpRight className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-3 text-2xl font-bold tabular-nums tracking-tight text-slate-900 dark:text-white">
              {formatExactCurrency(summary.totalRevenues)}
            </p>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] tabular-nums text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <span>Clients : {formatCurrency(summary.paymentsRevenue)}</span>
              <span>Autres : {formatCurrency(summary.manualRevenue)}</span>
            </div>
            {summary.pendingRevenues > 0 && (
              <p className="mt-1 text-[11px] tabular-nums text-amber-600 dark:text-amber-400">
                + {formatExactCurrency(summary.pendingRevenues)} en attente
              </p>
            )}
          </div>

          {/* Dépenses validées */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Dépenses validées
              </p>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
                <ArrowDownLeft className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-3 text-2xl font-bold tabular-nums tracking-tight text-slate-900 dark:text-white">
              {formatExactCurrency(summary.totalExpenses)}
            </p>
            <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] tabular-nums text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <span>En attente : {formatExactCurrency(summary.pendingExpenses)}</span>
              <span>{data.expensesByCategory.length} cat.</span>
            </div>
          </div>

          {/* Bénéfice net */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Bénéfice net
              </p>
              <span
                className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                  summary.netProfit >= 0
                    ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400'
                    : 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400'
                }`}
              >
                <Wallet className="h-4 w-4" />
              </span>
            </div>
            <p
              className={`mt-3 text-2xl font-bold tabular-nums tracking-tight ${
                summary.netProfit >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {summary.netProfit > 0 ? '+' : ''}
              {formatExactCurrency(summary.netProfit)}
            </p>
            <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] tabular-nums text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <span>{summary.entriesCount} opération{summary.entriesCount > 1 ? 's' : ''}</span>
              <span>Revenus − dépenses</span>
            </div>
          </div>

          {/* Marge nette */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Marge nette
              </p>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                <Percent className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-3 text-2xl font-bold tabular-nums tracking-tight text-slate-900 dark:text-white">
              {summary.profitMargin !== null
                ? `${summary.profitMargin.toFixed(1).replace('.', ',')} %`
                : '—'}
            </p>
            <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] tabular-nums text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <span title="Repère informatif basé sur les salaires actifs, non déduit automatiquement des dépenses">
                Masse sal. est. : {formatCurrency(summary.monthlyPayrollEstimate)}/mois
              </span>
            </div>
          </div>
        </div>
      ) : null}

      {/* Charts Section */}
      {data && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
          {/* Monthly Revenues / Expenses / Net Profit */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 xl:col-span-2 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Revenus, dépenses et bénéfice mensuels
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Comparaison des flux validés mois par mois
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
                  Revenus
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" />
                  Dépenses
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-0.5 w-3.5 rounded-full bg-[#2563EB]" />
                  Bénéfice
                </span>
              </div>
            </div>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={data.monthlySeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis
                    dataKey="month"
                    tick={{ fill: axisTickColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: axisTickColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`}
                    width={42}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(value, name) => {
                      const label =
                        name === 'revenus'
                          ? 'Revenus'
                          : name === 'depenses'
                            ? 'Dépenses'
                            : 'Bénéfice net';
                      return [formatExactCurrency(Number(value)), label];
                    }}
                  />
                  <Bar dataKey="revenus" fill="#10B981" radius={[4, 4, 0, 0]} maxBarSize={26} />
                  <Bar dataKey="depenses" fill="#F43F5E" radius={[4, 4, 0, 0]} maxBarSize={26} />
                  <Line
                    type="monotone"
                    dataKey="benefice"
                    stroke="#2563EB"
                    strokeWidth={2.5}
                    dot={{ r: 3.5, fill: '#2563EB', strokeWidth: 0 }}
                    activeDot={{ r: 5 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </section>

          {/* Expenses by Category Donut */}
          <section className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Répartition des dépenses
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Par catégorie sur la période
              </p>
            </div>

            {data.expensesByCategory.length === 0 ? (
              <div className="flex flex-1 items-center justify-center py-12 text-center text-xs text-slate-500">
                Aucune dépense validée sur cette période.
              </div>
            ) : (
              <>
                <div className="h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={data.expensesByCategory}
                        dataKey="amount"
                        nameKey="category"
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={72}
                        paddingAngle={2}
                        stroke="none"
                      >
                        {data.expensesByCategory.map((item) => (
                          <Cell key={item.category} fill={item.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={tooltipStyle}
                        formatter={(value) => [formatExactCurrency(Number(value)), 'Dépense']}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>

                <ul className="mt-3 flex-1 space-y-2 overflow-y-auto">
                  {data.expensesByCategory.slice(0, 6).map((cat) => (
                    <li
                      key={cat.category}
                      className="flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: cat.color }}
                        />
                        <span className="truncate text-slate-700 dark:text-slate-300">
                          {cat.category}
                        </span>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {formatCurrency(cat.amount)}
                        </span>
                        <span className="ml-1.5 text-[11px] text-slate-400">
                          {cat.percentage.toFixed(0)}%
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          {/* Cumulative Net Cash Flow Area Chart */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 xl:col-span-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Évolution de la trésorerie nette cumulée
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Solde cumulé des revenus validés moins les dépenses validées
                </p>
              </div>
              {data.monthlySeries.length > 0 && (
                <p className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  Solde de fin de période :{' '}
                  <span
                    className={`font-semibold ${
                      data.monthlySeries[data.monthlySeries.length - 1].tresorerieCumulee >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatExactCurrency(
                      data.monthlySeries[data.monthlySeries.length - 1].tresorerieCumulee
                    )}
                  </span>
                </p>
              )}
            </div>

            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.monthlySeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="cashflowGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563EB" stopOpacity={isDark ? 0.35 : 0.2} />
                      <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis
                    dataKey="month"
                    tick={{ fill: axisTickColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: axisTickColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `${Math.round(Number(v) / 1000)}k`}
                    width={42}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(value) => [formatExactCurrency(Number(value)), 'Trésorerie cumulée']}
                  />
                  <Area
                    type="monotone"
                    dataKey="tresorerieCumulee"
                    stroke="#2563EB"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#cashflowGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </section>
        </div>
      )}

      {/* Unified Financial Ledger */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Journal financier
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {filteredEntries.length} opération{filteredEntries.length > 1 ? 's' : ''} affichée
              {filteredEntries.length > 1 ? 's' : ''} — les paiements clients sont synchronisés sans double comptage
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher libellé, catégorie..."
                className="h-9 w-56 rounded-lg border border-slate-200 bg-slate-50 pr-7 pl-8 text-xs text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={clearSearch}
                  aria-label="Effacer la recherche"
                  className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              aria-label="Filtrer par type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | FinanceEntryType)}
              className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">Tous types</option>
              <option value="Revenu">Revenus</option>
              <option value="Dépense">Dépenses</option>
            </select>

            <select
              aria-label="Filtrer par statut"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | FinanceEntryStatus)}
              className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">Tous statuts</option>
              <option value="Validé">Validé</option>
              <option value="En attente">En attente</option>
            </select>

            <select
              aria-label="Filtrer par source"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as 'all' | 'payment' | 'manual')}
              className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">Toutes sources</option>
              <option value="payment">Paiements clients</option>
              <option value="manual">Saisies manuelles</option>
            </select>
          </div>
        </div>

        {loading && !data ? (
          <TableSkeleton rows={6} cols={7} />
        ) : filteredEntries.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <TrendingUp className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-700" />
            <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-300">
              Aucune opération financière trouvée
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Ajustez vos filtres ou ajoutez une nouvelle entrée ou dépense.
            </p>
            <button
              type="button"
              onClick={() => openCreateModal('Dépense')}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Ajouter une opération</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                  <th className="px-5 py-3">Date</th>
                  <th className="px-5 py-3">Libellé & Contrepartie</th>
                  <th className="px-5 py-3">Catégorie</th>
                  <th className="px-5 py-3">Type</th>
                  <th className="px-5 py-3">Statut</th>
                  <th className="px-5 py-3">Source</th>
                  <th className="px-5 py-3 text-right">Montant</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginatedEntries.map((entry) => {
                  const isRevenue = entry.type === 'Revenu';
                  return (
                    <tr
                      key={entry.id}
                      className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                    >
                      <td className={`${cellPad} whitespace-nowrap text-xs tabular-nums text-slate-600 dark:text-slate-400`}>
                        {formatDateFr(entry.date)}
                      </td>

                      <td className={`${cellPad} min-w-[210px]`}>
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium text-slate-900 dark:text-white">
                            {entry.title}
                          </span>
                          {entry.recurring && (
                            <span
                              title="Opération récurrente"
                              className="text-slate-400 dark:text-slate-500"
                            >
                              <Repeat className="h-3.5 w-3.5" />
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {entry.counterparty || entry.method}
                          {entry.reference ? ` · ${entry.reference}` : ''}
                        </p>
                      </td>

                      <td className={`${cellPad} whitespace-nowrap text-xs text-slate-700 dark:text-slate-300`}>
                        {entry.category}
                      </td>

                      <td className={`${cellPad} whitespace-nowrap`}>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-medium ${
                            isRevenue
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {isRevenue ? (
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          ) : (
                            <ArrowDownLeft className="h-3.5 w-3.5" />
                          )}
                          <span>{entry.type}</span>
                        </span>
                      </td>

                      <td className={`${cellPad} whitespace-nowrap`}>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-medium ${
                            entry.status === 'Validé'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {entry.status === 'Validé' ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <Clock className="h-3.5 w-3.5" />
                          )}
                          <span>{entry.status}</span>
                        </span>
                      </td>

                      <td className={`${cellPad} whitespace-nowrap text-xs`}>
                        {entry.source === 'payment' ? (
                          <Link
                            to={`/paiements?q=${encodeURIComponent(entry.reference)}`}
                            className="inline-flex items-center gap-1 font-medium text-[#2563EB] hover:underline dark:text-blue-400"
                            title="Voir le règlement client d'origine"
                          >
                            <Lock className="h-3 w-3" />
                            <span>Paiement auto</span>
                          </Link>
                        ) : (
                          <span className="text-slate-500 dark:text-slate-400">Manuel</span>
                        )}
                      </td>

                      <td
                        className={`${cellPad} whitespace-nowrap text-right text-sm font-semibold tabular-nums ${
                          isRevenue
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {isRevenue ? '+' : '-'}
                        {formatExactCurrency(entry.amount)}
                      </td>

                      <td className={`${cellPad} whitespace-nowrap text-right`}>
                        {entry.readOnly ? (
                          <Link
                            to={`/paiements?q=${encodeURIComponent(entry.reference)}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#2563EB] dark:hover:bg-slate-800"
                            title="Gérer dans Paiements"
                            aria-label="Gérer dans Paiements"
                          >
                            <ExternalLink className="h-4 w-4" />
                          </Link>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(entry)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                              title="Modifier"
                              aria-label="Modifier"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(entry)}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                              title="Supprimer"
                              aria-label="Supprimer"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {filteredEntries.length > 0 && (
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            totalItems={filteredEntries.length}
            onPageChange={setPage}
          />
        )}
      </section>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div
          className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="finance-modal-title"
          onClick={() => !saving && setModalOpen(false)}
        >
          <div
            className="animate-scale-in max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <h3
                id="finance-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-white"
              >
                {editingEntry ? 'Modifier l’opération financière' : 'Nouvelle opération financière'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                disabled={saving}
                aria-label="Fermer"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSave(e)} className="space-y-4 p-6">
              {/* Type Segmented Toggle */}
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => handleTypeChange('Dépense')}
                  className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-all ${
                    form.type === 'Dépense'
                      ? 'bg-white text-rose-600 shadow-sm dark:bg-slate-900 dark:text-rose-400'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  <ArrowDownLeft className="h-3.5 w-3.5" />
                  <span>Dépense</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleTypeChange('Revenu')}
                  className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-all ${
                    form.type === 'Revenu'
                      ? 'bg-white text-emerald-600 shadow-sm dark:bg-slate-900 dark:text-emerald-400'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  <ArrowUpRight className="h-3.5 w-3.5" />
                  <span>Revenu additionnel</span>
                </button>
              </div>

              {form.type === 'Revenu' && !editingEntry && (
                <p className="rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
                  Les paiements de factures clients sont déjà importés automatiquement. Utilisez ce formulaire uniquement pour les revenus hors facturation (conseil, affiliation, subventions…).
                </p>
              )}

              {formError && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                  {formError}
                </p>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Libellé *
                </label>
                <input
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder={
                    form.type === 'Dépense'
                      ? 'Ex. Abonnement Figma & Notion'
                      : 'Ex. Atelier SEO – Groupe Horizon'
                  }
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Catégorie *
                  </label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm((prev) => ({ ...prev, category: e.target.value }))}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    {categoryOptions.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                    <option value="__custom__">Autre (personnalisée)...</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Montant (€) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={form.amount}
                    onChange={(e) => setForm((prev) => ({ ...prev, amount: e.target.value }))}
                    placeholder="0.00"
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
              </div>

              {form.category === '__custom__' && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Nom de la catégorie personnalisée *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.customCategory}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, customCategory: e.target.value }))
                    }
                    placeholder="Ex. Frais événementiels"
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={form.date}
                    onChange={(e) => setForm((prev) => ({ ...prev, date: e.target.value }))}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Statut
                  </label>
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        status: e.target.value as FinanceEntryStatus,
                      }))
                    }
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="Validé">Validé</option>
                    <option value="En attente">En attente</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Paiement
                  </label>
                  <select
                    value={form.method}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, method: e.target.value as PaymentMethod }))
                    }
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    {form.type === 'Dépense' ? 'Fournisseur / Bénéficiaire' : 'Client / Partenaire'}
                  </label>
                  <input
                    type="text"
                    value={form.counterparty}
                    onChange={(e) => setForm((prev) => ({ ...prev, counterparty: e.target.value }))}
                    placeholder="Ex. OVHcloud, Google Ads..."
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Référence / N° pièce
                  </label>
                  <input
                    type="text"
                    value={form.reference}
                    onChange={(e) => setForm((prev) => ({ ...prev, reference: e.target.value }))}
                    placeholder="Ex. F-2026-084"
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={form.recurring}
                  onChange={(e) => setForm((prev) => ({ ...prev, recurring: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span>Opération récurrente (mensuelle / annuelle)</span>
              </label>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
                  placeholder="Précisions comptables, échéance ou commentaire interne..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  disabled={saving}
                  className="whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="whitespace-nowrap rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
                >
                  {saving
                    ? 'Enregistrement...'
                    : editingEntry
                      ? 'Enregistrer les modifications'
                      : `Ajouter ${form.type === 'Dépense' ? 'la dépense' : 'le revenu'}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Supprimer cette opération ?"
        description={
          deleteTarget
            ? `Voulez-vous vraiment supprimer « ${deleteTarget.title} » (${formatExactCurrency(deleteTarget.amount)}) ? Les statistiques financières seront immédiatement recalculées.`
            : ''
        }
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => !deleting && setDeleteTarget(null)}
      />
    </div>
  );
}
