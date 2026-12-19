import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  CreditCard,
  Download,
  Edit2,
  FileSpreadsheet,
  PieChart,
  Plus,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { api, ApiError } from '../services/api';
import type { ClientBalance, ClientPayment, Invoice, PaymentMethod } from '../types';
import { downloadCsv, formatDateFr } from '../utils/format';
import { exportPaymentReceiptPdf } from '../utils/paymentReceiptPdf';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Pagination } from '../components/ui/Pagination';
import { TableSkeleton } from '../components/ui/Skeleton';

const PAGE_SIZE = 8;

const PAYMENT_METHODS: PaymentMethod[] = [
  'Virement bancaire',
  'Carte bancaire',
  'Chèque',
  'Prélèvement',
  'Espèces',
];

const preciseEuroFormatter = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatEuro(amount: number): string {
  return preciseEuroFormatter.format(Number.isFinite(amount) ? amount : 0);
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

type ActiveTab = 'history' | 'balances';

interface PaymentFormState {
  invoiceId: string;
  amount: string;
  date: string;
  method: PaymentMethod;
  reference: string;
  notes: string;
}

export function PaymentsPage() {
  const { settings } = useAuth();
  const { density } = useTheme();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [payments, setPayments] = useState<ClientPayment[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [clientBalances, setClientBalances] = useState<ClientBalance[]>([]);
  const [summary, setSummary] = useState({
    totalCollected: 0,
    totalInvoicedActive: 0,
    totalRemaining: 0,
    partialInvoicesCount: 0,
    overdueRemaining: 0,
    paymentsCount: 0,
  });
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<ActiveTab>('history');
  const [search, setSearch] = useState(() => searchParams.get('q') ?? '');
  const [methodFilter, setMethodFilter] = useState<'all' | PaymentMethod>('all');
  const [balanceFilter, setBalanceFilter] = useState<'all' | 'due' | 'settled'>('all');
  const [page, setPage] = useState(1);
  const [expandedClientKey, setExpandedClientKey] = useState<string | null>(null);

  // Payment Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState<ClientPayment | null>(null);
  const [form, setForm] = useState<PaymentFormState>({
    invoiceId: '',
    amount: '',
    date: todayIso(),
    method: 'Virement bancaire',
    reference: '',
    notes: '',
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<ClientPayment | null>(null);
  const [deleting, setDeleting] = useState(false);

  const cellPad = density === 'compact' ? 'px-4 py-2.5' : 'px-5 py-3.5';

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [payRes, invRes] = await Promise.all([api.getPayments(), api.getInvoices()]);
      setPayments(payRes.items);
      setSummary(payRes.summary);
      setClientBalances(payRes.clientBalances);
      setInvoices(invRes.items);
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : 'Impossible de charger les paiements.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const q = searchParams.get('q');
    if (q !== null && q !== search) {
      setSearch(q);
      setPage(1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const handleSearchChange = (value: string) => {
    setSearch(value);
    setPage(1);
    if (value.trim()) {
      setSearchParams({ q: value }, { replace: true });
    } else if (searchParams.has('q')) {
      searchParams.delete('q');
      setSearchParams(searchParams, { replace: true });
    }
  };

  const invoiceMap = useMemo(() => {
    const map = new Map<string, Invoice>();
    for (const inv of invoices) map.set(inv.id, inv);
    return map;
  }, [invoices]);

  // Invoices eligible for payment (not cancelled, and either has remaining balance or is the editing payment's invoice)
  const payableInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      if (inv.status === 'Annulée') return false;
      if (editingPayment && inv.id === editingPayment.invoiceId) return true;
      const remaining = inv.remainingBalance ?? Math.max(0, inv.totalTTC - (inv.amountPaid || 0));
      return remaining > 0.009;
    });
  }, [invoices, editingPayment]);

  const selectedInvoice = form.invoiceId ? invoiceMap.get(form.invoiceId) : undefined;

  const selectedInvoiceStats = useMemo(() => {
    if (!selectedInvoice) return null;
    const totalTTC = selectedInvoice.totalTTC;
    const currentPaid = selectedInvoice.amountPaid ?? 0;
    const paidWithoutEditing =
      editingPayment && editingPayment.invoiceId === selectedInvoice.id
        ? round2(Math.max(0, currentPaid - editingPayment.amount))
        : currentPaid;
    const maxPayable = round2(Math.max(0, totalTTC - paidWithoutEditing));
    const entered = Number(form.amount);
    const validEntered = Number.isFinite(entered) && entered > 0 ? entered : 0;
    const projectedRemaining = round2(Math.max(0, maxPayable - validEntered));
    return {
      totalTTC,
      paidWithoutEditing,
      maxPayable,
      projectedRemaining,
      isOverpayment: validEntered > maxPayable + 0.009,
    };
  }, [selectedInvoice, editingPayment, form.amount]);

  // Filtered History
  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (methodFilter !== 'all' && p.method !== methodFilter) return false;
      if (!q) return true;
      return (
        p.receiptNumber.toLowerCase().includes(q) ||
        p.invoiceNumber.toLowerCase().includes(q) ||
        p.clientName.toLowerCase().includes(q) ||
        p.reference.toLowerCase().includes(q)
      );
    });
  }, [payments, search, methodFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredPayments.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paginatedPayments = useMemo(
    () => filteredPayments.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [filteredPayments, currentPage]
  );

  // Filtered Balances
  const filteredBalances = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clientBalances.filter((cb) => {
      if (balanceFilter === 'due' && cb.remainingBalance <= 0.009) return false;
      if (balanceFilter === 'settled' && cb.remainingBalance > 0.009) return false;
      if (!q) return true;
      return cb.clientName.toLowerCase().includes(q);
    });
  }, [clientBalances, search, balanceFilter]);

  const collectionRate =
    summary.totalInvoicedActive > 0
      ? Math.round((summary.totalCollected / summary.totalInvoicedActive) * 100)
      : 0;

  const openCreateModal = (preselectedInvoice?: Invoice) => {
    setEditingPayment(null);
    const targetInv =
      preselectedInvoice ||
      invoices.find(
        (inv) =>
          inv.status !== 'Annulée' &&
          inv.status !== 'Brouillon' &&
          (inv.remainingBalance ?? inv.totalTTC - (inv.amountPaid || 0)) > 0.009
      ) ||
      invoices.find(
        (inv) =>
          inv.status !== 'Annulée' &&
          (inv.remainingBalance ?? inv.totalTTC - (inv.amountPaid || 0)) > 0.009
      );

    const remaining = targetInv
      ? round2(targetInv.remainingBalance ?? Math.max(0, targetInv.totalTTC - (targetInv.amountPaid || 0)))
      : 0;

    setForm({
      invoiceId: targetInv?.id || '',
      amount: remaining > 0 ? String(remaining) : '',
      date: todayIso(),
      method: targetInv?.paymentMethod || 'Virement bancaire',
      reference: '',
      notes: '',
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (payment: ClientPayment) => {
    setEditingPayment(payment);
    setForm({
      invoiceId: payment.invoiceId,
      amount: String(payment.amount),
      date: payment.date,
      method: payment.method,
      reference: payment.reference,
      notes: payment.notes,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleInvoiceSelect = (invoiceId: string) => {
    const inv = invoiceMap.get(invoiceId);
    if (!inv) {
      setForm((prev) => ({ ...prev, invoiceId: '', amount: '' }));
      return;
    }
    const currentPaid = inv.amountPaid ?? 0;
    const paidWithoutEditing =
      editingPayment && editingPayment.invoiceId === inv.id
        ? round2(Math.max(0, currentPaid - editingPayment.amount))
        : currentPaid;
    const remaining = round2(Math.max(0, inv.totalTTC - paidWithoutEditing));
    setForm((prev) => ({
      ...prev,
      invoiceId,
      amount: remaining > 0 ? String(remaining) : '',
      method: inv.paymentMethod || prev.method,
    }));
  };

  const handleSubmit = async () => {
    if (!form.invoiceId) {
      setFormError('Veuillez sélectionner une facture.');
      return;
    }
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setFormError('Veuillez saisir un montant supérieur à 0 €.');
      return;
    }
    if (selectedInvoiceStats && amount > selectedInvoiceStats.maxPayable + 0.009) {
      setFormError(
        `Le montant saisi dépasse le solde restant (${formatEuro(selectedInvoiceStats.maxPayable)}).`
      );
      return;
    }
    if (!form.date) {
      setFormError('Veuillez sélectionner une date de paiement.');
      return;
    }

    setFormError(null);
    setSubmitting(true);
    const payload = {
      invoiceId: form.invoiceId,
      amount: round2(amount),
      date: form.date,
      method: form.method,
      reference: form.reference.trim(),
      notes: form.notes.trim(),
    };

    try {
      if (editingPayment) {
        const res = await api.updatePayment(editingPayment.id, payload);
        showToast(`Paiement ${res.item.receiptNumber} mis à jour.`);
      } else {
        const res = await api.createPayment(payload);
        const remaining = res.invoice?.remainingBalance ?? 0;
        showToast(
          remaining <= 0.009
            ? `Paiement ${res.item.receiptNumber} enregistré — facture ${res.item.invoiceNumber} soldée !`
            : `Paiement partiel ${res.item.receiptNumber} enregistré (reste ${formatEuro(remaining)}).`
        );
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      setFormError(
        err instanceof ApiError ? err.message : "Erreur lors de l'enregistrement du paiement."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deletePayment(deleteTarget.id);
      showToast(`Paiement ${deleteTarget.receiptNumber} supprimé et solde recalculé.`);
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : 'Impossible de supprimer ce paiement.',
        'error'
      );
    } finally {
      setDeleting(false);
    }
  };

  const handleExportCsv = () => {
    downloadCsv(
      `historique-paiements-${todayIso()}.csv`,
      ['N° Reçu', 'Facture', 'Client', 'Date', 'Mode', 'Référence', 'Montant EUR', 'Notes'],
      filteredPayments.map((p) => [
        p.receiptNumber,
        p.invoiceNumber,
        p.clientName,
        p.date,
        p.method,
        p.reference,
        p.amount.toFixed(2).replace('.', ','),
        p.notes,
      ])
    );
    showToast('Export CSV des paiements téléchargé.', 'info');
  };

  const handleExportReceipt = (payment: ClientPayment) => {
    try {
      exportPaymentReceiptPdf(payment, invoiceMap.get(payment.invoiceId), settings);
      showToast(`Reçu PDF ${payment.receiptNumber} téléchargé.`, 'info');
    } catch {
      showToast('Erreur lors de la génération du reçu PDF.', 'error');
    }
  };

  const openClientPayModal = (cb: ClientBalance) => {
    const oldestUnpaid = invoices
      .filter(
        (inv) =>
          (inv.clientId === cb.clientId ||
            inv.clientName.toLowerCase() === cb.clientName.toLowerCase()) &&
          inv.status !== 'Annulée' &&
          inv.status !== 'Brouillon' &&
          (inv.remainingBalance ?? 0) > 0.009
      )
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];

    openCreateModal(oldestUnpaid);
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 transition-shadow hover:shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Total encaissé
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
              <Wallet className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {formatEuro(summary.totalCollected)}
          </p>
          <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
            {collectionRate} % du facturé actif · {summary.paymentsCount} règlement
            {summary.paymentsCount > 1 ? 's' : ''}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 transition-shadow hover:shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Soldes restants dus
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
              <Clock className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {formatEuro(summary.totalRemaining)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Sur {formatEuro(summary.totalInvoicedActive)} facturés TTC
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 transition-shadow hover:shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Paiements partiels
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
              <PieChart className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {summary.partialInvoicesCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Facture{summary.partialInvoicesCount > 1 ? 's' : ''} réglée
            {summary.partialInvoicesCount > 1 ? 's' : ''} partiellement
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 transition-shadow hover:shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Solde en retard
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
              <AlertCircle className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {formatEuro(summary.overdueRemaining)}
          </p>
          <p
            className={`mt-1 text-xs ${
              summary.overdueRemaining > 0
                ? 'font-medium text-rose-600 dark:text-rose-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {summary.overdueRemaining > 0 ? 'Relance client recommandée' : 'Aucun impayé en retard'}
          </p>
        </div>
      </div>

      {/* Main Card with Tabs */}
      <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {/* Underline Tab Header */}
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 pt-3 sm:flex-row sm:items-end sm:justify-between dark:border-slate-800">
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => {
                setActiveTab('history');
                setPage(1);
              }}
              className={`whitespace-nowrap border-b-2 pb-3 text-sm font-medium transition-colors ${
                activeTab === 'history'
                  ? 'border-[#2563EB] text-[#2563EB] dark:text-blue-400'
                  : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              Historique des paiements ({payments.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('balances')}
              className={`whitespace-nowrap border-b-2 pb-3 text-sm font-medium transition-colors ${
                activeTab === 'balances'
                  ? 'border-[#2563EB] text-[#2563EB] dark:text-blue-400'
                  : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              Soldes clients & restes dus ({clientBalances.length})
            </button>
          </div>

          <div className="flex items-center gap-2 pb-3">
            {activeTab === 'history' && payments.length > 0 && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Export CSV</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-medium text-white shadow-sm transition-colors hover:bg-[#1D4ED8] sm:text-sm"
            >
              <Plus className="h-4 w-4" />
              <span>Enregistrer un paiement</span>
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-col gap-2.5 border-b border-slate-200 px-5 py-3.5 sm:flex-row sm:items-center dark:border-slate-800">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder={
                activeTab === 'history'
                  ? 'Rechercher reçu, facture, client...'
                  : 'Rechercher un client...'
              }
              aria-label="Rechercher"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500"
            />
          </div>

          {activeTab === 'history' ? (
            <select
              value={methodFilter}
              onChange={(e) => {
                setMethodFilter(e.target.value as 'all' | PaymentMethod);
                setPage(1);
              }}
              aria-label="Filtrer par mode de paiement"
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">Tous les modes</option>
              {PAYMENT_METHODS.map((pm) => (
                <option key={pm} value={pm}>
                  {pm}
                </option>
              ))}
            </select>
          ) : (
            <select
              value={balanceFilter}
              onChange={(e) => setBalanceFilter(e.target.value as 'all' | 'due' | 'settled')}
              aria-label="Filtrer par solde"
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">Tous les clients</option>
              <option value="due">Avec solde restant dû</option>
              <option value="settled">Soldés intégralement</option>
            </select>
          )}
        </div>

        {/* Content */}
        {loading ? (
          <TableSkeleton rows={5} cols={7} />
        ) : activeTab === 'history' ? (
          filteredPayments.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
                <CreditCard className="h-6 w-6" />
              </div>
              <h3 className="mt-4 text-sm font-semibold text-slate-900 dark:text-white">
                {payments.length === 0 ? 'Aucun paiement enregistré' : 'Aucun résultat'}
              </h3>
              <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
                Enregistrez un acompte, un paiement partiel ou un solde pour mettre à jour
                automatiquement les factures et soldes clients.
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[860px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                      <th className="px-5 py-3">N° Reçu</th>
                      <th className="px-5 py-3">Facture</th>
                      <th className="px-5 py-3">Client</th>
                      <th className="px-5 py-3">Date</th>
                      <th className="px-5 py-3">Mode & Référence</th>
                      <th className="px-5 py-3 text-right">Montant versé</th>
                      <th className="px-5 py-3 text-right">Solde facture</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {paginatedPayments.map((payment) => {
                      const inv = invoiceMap.get(payment.invoiceId);
                      const remaining = inv?.remainingBalance ?? 0;
                      return (
                        <tr
                          key={payment.id}
                          className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                        >
                          <td className={`${cellPad} whitespace-nowrap font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400`}>
                            {payment.receiptNumber}
                          </td>
                          <td className={`${cellPad} whitespace-nowrap`}>
                            <button
                              type="button"
                              onClick={() =>
                                navigate(`/facturation?q=${encodeURIComponent(payment.invoiceNumber)}`)
                              }
                              className="font-mono text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                            >
                              {payment.invoiceNumber}
                            </button>
                          </td>
                          <td className={cellPad}>
                            <div className="font-medium text-slate-900 dark:text-white">
                              {payment.clientName}
                            </div>
                          </td>
                          <td
                            className={`${cellPad} whitespace-nowrap text-xs tabular-nums text-slate-600 dark:text-slate-300`}
                          >
                            {formatDateFr(payment.date)}
                          </td>
                          <td className={cellPad}>
                            <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                              {payment.method}
                            </div>
                            {payment.reference && (
                              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                {payment.reference}
                              </div>
                            )}
                          </td>
                          <td
                            className={`${cellPad} whitespace-nowrap text-right font-semibold tabular-nums text-emerald-700 dark:text-emerald-400`}
                          >
                            + {formatEuro(payment.amount)}
                          </td>
                          <td className={`${cellPad} whitespace-nowrap text-right text-xs tabular-nums`}>
                            {remaining <= 0.009 ? (
                              <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Soldée
                              </span>
                            ) : (
                              <span className="font-medium text-amber-700 dark:text-amber-400">
                                {formatEuro(remaining)}
                              </span>
                            )}
                          </td>
                          <td className={`${cellPad} whitespace-nowrap text-right`}>
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => handleExportReceipt(payment)}
                                title="Télécharger le reçu PDF"
                                aria-label={`Reçu PDF ${payment.receiptNumber}`}
                                className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-blue-50 hover:text-blue-600 dark:text-slate-400 dark:hover:bg-blue-950/60 dark:hover:text-blue-400"
                              >
                                <Download className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(payment)}
                                title="Modifier"
                                aria-label={`Modifier ${payment.receiptNumber}`}
                                className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                              >
                                <Edit2 className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(payment)}
                                title="Supprimer"
                                aria-label={`Supprimer ${payment.receiptNumber}`}
                                className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <Pagination
                page={currentPage}
                pageSize={PAGE_SIZE}
                totalItems={filteredPayments.length}
                onPageChange={setPage}
              />
            </>
          )
        ) : filteredBalances.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
              <Wallet className="h-6 w-6" />
            </div>
            <h3 className="mt-4 text-sm font-semibold text-slate-900 dark:text-white">
              Aucun solde client trouvé
            </h3>
            <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
              Les factures émises apparaissent ici avec leur suivi d’encaissement et reste dû.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                  <th className="px-5 py-3">Client</th>
                  <th className="px-5 py-3">Factures</th>
                  <th className="px-5 py-3 text-right">Total facturé TTC</th>
                  <th className="px-5 py-3 text-right">Total payé</th>
                  <th className="px-5 py-3">Progression</th>
                  <th className="px-5 py-3 text-right">Solde restant</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredBalances.map((cb) => {
                  const pct =
                    cb.totalInvoiced > 0
                      ? Math.min(100, Math.round((cb.totalPaid / cb.totalInvoiced) * 100))
                      : 0;
                  const isExpanded = expandedClientKey === cb.clientKey;
                  const clientInvoices = invoices.filter(
                    (inv) =>
                      inv.status !== 'Annulée' &&
                      inv.status !== 'Brouillon' &&
                      (inv.clientId === cb.clientId ||
                        inv.clientName.toLowerCase() === cb.clientName.toLowerCase())
                  );

                  return (
                    <Fragment key={cb.clientKey}>
                      <tr
                        className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                      >
                        <td className={cellPad}>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedClientKey(isExpanded ? null : cb.clientKey)
                            }
                            className="flex items-center gap-2 text-left font-medium text-slate-900 hover:text-blue-600 dark:text-white dark:hover:text-blue-400"
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
                            ) : (
                              <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                            )}
                            <div>
                              <div>{cb.clientName}</div>
                              {cb.lastPaymentDate && (
                                <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                                  Dernier règlement : {formatDateFr(cb.lastPaymentDate)}
                                </div>
                              )}
                            </div>
                          </button>
                        </td>
                        <td className={`${cellPad} whitespace-nowrap text-xs text-slate-600 dark:text-slate-300`}>
                          <div className="tabular-nums">
                            {cb.invoicesCount} facture{cb.invoicesCount > 1 ? 's' : ''}
                          </div>
                          {cb.overdueCount > 0 ? (
                            <div className="font-medium text-rose-600 dark:text-rose-400">
                              {cb.overdueCount} en retard
                            </div>
                          ) : cb.partialInvoicesCount > 0 ? (
                            <div className="font-medium text-amber-600 dark:text-amber-400">
                              {cb.partialInvoicesCount} partielle
                              {cb.partialInvoicesCount > 1 ? 's' : ''}
                            </div>
                          ) : (
                            <div className="text-emerald-600 dark:text-emerald-400">À jour</div>
                          )}
                        </td>
                        <td
                          className={`${cellPad} whitespace-nowrap text-right text-xs tabular-nums text-slate-700 dark:text-slate-300`}
                        >
                          {formatEuro(cb.totalInvoiced)}
                        </td>
                        <td
                          className={`${cellPad} whitespace-nowrap text-right text-xs font-medium tabular-nums text-emerald-700 dark:text-emerald-400`}
                        >
                          {formatEuro(cb.totalPaid)}
                        </td>
                        <td className={`${cellPad} min-w-[140px]`}>
                          <div className="flex items-center gap-2">
                            <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${
                                  pct >= 100
                                    ? 'bg-emerald-500'
                                    : cb.overdueCount > 0
                                      ? 'bg-rose-500'
                                      : 'bg-[#2563EB]'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="w-9 text-right text-[11px] font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                              {pct}%
                            </span>
                          </div>
                        </td>
                        <td
                          className={`${cellPad} whitespace-nowrap text-right font-semibold tabular-nums ${
                            cb.remainingBalance > 0.009
                              ? 'text-slate-900 dark:text-white'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {cb.remainingBalance > 0.009 ? formatEuro(cb.remainingBalance) : 'Soldé'}
                        </td>
                        <td className={`${cellPad} whitespace-nowrap text-right`}>
                          {cb.remainingBalance > 0.009 ? (
                            <button
                              type="button"
                              onClick={() => openClientPayModal(cb)}
                              className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#1D4ED8]"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>Encaisser</span>
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Soldé
                            </span>
                          )}
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr key={`${cb.clientKey}-detail`} className="bg-slate-50/70 dark:bg-slate-800/30">
                          <td colSpan={7} className="px-8 py-4">
                            <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                              Détail des factures de {cb.clientName}
                            </p>
                            <div className="space-y-2">
                              {clientInvoices.map((inv) => {
                                const paid = inv.amountPaid ?? 0;
                                const rem = inv.remainingBalance ?? Math.max(0, inv.totalTTC - paid);
                                return (
                                  <div
                                    key={inv.id}
                                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                                  >
                                    <div className="flex flex-wrap items-center gap-3">
                                      <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                                        {inv.invoiceNumber}
                                      </span>
                                      <span className="text-slate-500 dark:text-slate-400">
                                        Échéance {formatDateFr(inv.dueDate)}
                                      </span>
                                      <span className="font-medium text-slate-700 dark:text-slate-300">
                                        {inv.status}
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-4 tabular-nums">
                                      <span className="text-slate-500 dark:text-slate-400">
                                        TTC : <strong className="text-slate-900 dark:text-white">{formatEuro(inv.totalTTC)}</strong>
                                      </span>
                                      <span className="text-emerald-700 dark:text-emerald-400">
                                        Payé : <strong>{formatEuro(paid)}</strong>
                                      </span>
                                      <span className={rem > 0.009 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}>
                                        Reste : <strong>{formatEuro(rem)}</strong>
                                      </span>
                                      {rem > 0.009 && (
                                        <button
                                          type="button"
                                          onClick={() => openCreateModal(inv)}
                                          className="rounded-md bg-blue-50 px-2.5 py-1 font-medium text-blue-700 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-950"
                                        >
                                          + Paiement
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Record / Edit Payment Modal */}
      {modalOpen && (
        <div
          className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[2px] sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-labelledby="payment-modal-title"
          onClick={() => !submitting && setModalOpen(false)}
        >
          <div
            className="animate-scale-in w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <div>
                <h2
                  id="payment-modal-title"
                  className="text-base font-semibold text-slate-900 dark:text-white"
                >
                  {editingPayment
                    ? `Modifier le règlement ${editingPayment.receiptNumber}`
                    : 'Enregistrer un paiement client'}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Accepte les acomptes, paiements partiels ou le règlement intégral du solde.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !submitting && setModalOpen(false)}
                aria-label="Fermer"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 px-6 py-5">
              {formError && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Facture concernée *
                </label>
                <select
                  value={form.invoiceId}
                  onChange={(e) => handleInvoiceSelect(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="">Sélectionner une facture...</option>
                  {payableInvoices.map((inv) => {
                    const rem = inv.remainingBalance ?? Math.max(0, inv.totalTTC - (inv.amountPaid || 0));
                    return (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoiceNumber} — {inv.clientName} (reste {formatEuro(rem)})
                      </option>
                    );
                  })}
                </select>
              </div>

              {selectedInvoiceStats && (
                <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-center text-xs dark:bg-slate-800/60">
                  <div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Total TTC</p>
                    <p className="mt-0.5 font-semibold tabular-nums text-slate-900 dark:text-white">
                      {formatEuro(selectedInvoiceStats.totalTTC)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Déjà versé</p>
                    <p className="mt-0.5 font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatEuro(selectedInvoiceStats.paidWithoutEditing)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Solde restant</p>
                    <p className="mt-0.5 font-semibold tabular-nums text-blue-700 dark:text-blue-400">
                      {formatEuro(selectedInvoiceStats.maxPayable)}
                    </p>
                  </div>
                </div>
              )}

              <div>
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Montant du versement (€) *
                  </label>
                  {selectedInvoiceStats && selectedInvoiceStats.maxPayable > 0 && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            amount: String(round2(selectedInvoiceStats.maxPayable * 0.3)),
                          }))
                        }
                        className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        30 %
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            amount: String(round2(selectedInvoiceStats.maxPayable * 0.5)),
                          }))
                        }
                        className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        50 %
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            amount: String(selectedInvoiceStats.maxPayable),
                          }))
                        }
                        className="rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300"
                      >
                        Solder (100 %)
                      </button>
                    </div>
                  )}
                </div>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={form.amount}
                  onChange={(e) => setForm((prev) => ({ ...prev, amount: e.target.value }))}
                  placeholder="Ex. 1500.00"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {selectedInvoiceStats && Number(form.amount) > 0 && (
                  <p
                    className={`mt-1 text-xs tabular-nums ${
                      selectedInvoiceStats.isOverpayment
                        ? 'font-medium text-rose-600 dark:text-rose-400'
                        : selectedInvoiceStats.projectedRemaining <= 0.009
                          ? 'font-medium text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {selectedInvoiceStats.isOverpayment
                      ? `Dépasse le solde restant de ${formatEuro(round2(Number(form.amount) - selectedInvoiceStats.maxPayable))}`
                      : selectedInvoiceStats.projectedRemaining <= 0.009
                        ? 'La facture sera automatiquement marquée comme Payée (solde : 0,00 €).'
                        : `Paiement partiel — nouveau solde restant : ${formatEuro(selectedInvoiceStats.projectedRemaining)}`}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Date du règlement *
                  </label>
                  <input
                    type="date"
                    value={form.date}
                    onChange={(e) => setForm((prev) => ({ ...prev, date: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Mode de paiement
                  </label>
                  <select
                    value={form.method}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, method: e.target.value as PaymentMethod }))
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Référence de transaction (optionnel)
                </label>
                <input
                  type="text"
                  value={form.reference}
                  onChange={(e) => setForm((prev) => ({ ...prev, reference: e.target.value }))}
                  placeholder="Ex. VIR-2026-1219, n° chèque..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Notes (optionnel)
                </label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
                  placeholder="Acompte, échéance intermédiaire, commentaire interne..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50/70 px-6 py-3.5 dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                disabled={submitting}
                className="whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => void handleSubmit()}
                disabled={submitting}
                className="whitespace-nowrap rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-60"
              >
                {submitting
                  ? 'Enregistrement...'
                  : editingPayment
                    ? 'Mettre à jour'
                    : 'Enregistrer le paiement'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Supprimer ce paiement ?"
        description={
          deleteTarget
            ? `Supprimer le règlement ${deleteTarget.receiptNumber} de ${formatEuro(deleteTarget.amount)} (${deleteTarget.invoiceNumber}) ? Le solde restant et le statut de la facture seront recalculés automatiquement.`
            : ''
        }
        loading={deleting}
        onCancel={() => !deleting && setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
