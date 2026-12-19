import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Edit2,
  Eye,
  FileText,
  Plus,
  Receipt,
  Search,
  Send,
  Trash2,
  TrendingUp,
  X,
  XCircle,
  AlertCircle,
  FilePenLine,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { api, ApiError } from '../services/api';
import type { Client, Pack, Quote, QuoteItem, QuoteStatus } from '../types';
import { formatDateFr } from '../utils/format';
import { exportQuotePdf } from '../utils/quotePdf';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Pagination } from '../components/ui/Pagination';
import { TableSkeleton } from '../components/ui/Skeleton';

const PAGE_SIZE = 8;

const STATUS_OPTIONS: QuoteStatus[] = ['Brouillon', 'Envoyé', 'Accepté', 'Refusé', 'Expiré'];

const DEFAULT_PAYMENT_TERMS = 'Acompte de 30 % à la commande, solde à 30 jours fin de mois.';

const preciseEuroFormatter = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatEuroPrecise(amount: number): string {
  return preciseEuroFormatter.format(Number.isFinite(amount) ? amount : 0);
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function computeTotals(items: QuoteItem[], discountRate: number, taxRate: number) {
  const safeDiscount = Math.min(100, Math.max(0, Number.isFinite(discountRate) ? discountRate : 0));
  const safeTax = Math.min(100, Math.max(0, Number.isFinite(taxRate) ? taxRate : 0));
  const subtotalHT = round2(
    items.reduce((sum, item) => {
      const qty = Number.isFinite(item.quantity) ? Math.max(0, item.quantity) : 0;
      const price = Number.isFinite(item.unitPrice) ? Math.max(0, item.unitPrice) : 0;
      return sum + qty * price;
    }, 0)
  );
  const discountAmount = round2(subtotalHT * (safeDiscount / 100));
  const netCommercialHT = round2(Math.max(0, subtotalHT - discountAmount));
  const taxAmount = round2(netCommercialHT * (safeTax / 100));
  const totalTTC = round2(netCommercialHT + taxAmount);
  return { subtotalHT, discountAmount, netCommercialHT, taxAmount, totalTTC };
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(isoDate: string, days: number): string {
  const base = isoDate ? new Date(`${isoDate}T00:00:00Z`) : new Date();
  if (Number.isNaN(base.getTime())) return todayIso();
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

function makeTempLineId(): string {
  return `line-${Math.random().toString(36).slice(2, 10)}`;
}

function QuoteStatusIndicator({ status }: { status: QuoteStatus }) {
  switch (status) {
    case 'Accepté':
      return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>Accepté</span>
        </span>
      );
    case 'Envoyé':
      return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-blue-700 dark:text-blue-400">
          <Send className="h-3.5 w-3.5 shrink-0" />
          <span>Envoyé</span>
        </span>
      );
    case 'Refusé':
      return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-rose-700 dark:text-rose-400">
          <XCircle className="h-3.5 w-3.5 shrink-0" />
          <span>Refusé</span>
        </span>
      );
    case 'Expiré':
      return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-amber-700 dark:text-amber-400">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>Expiré</span>
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-slate-600 dark:text-slate-400">
          <FilePenLine className="h-3.5 w-3.5 shrink-0" />
          <span>Brouillon</span>
        </span>
      );
  }
}

interface QuoteFormState {
  clientId: string;
  clientName: string;
  clientContact: string;
  clientEmail: string;
  clientAddress: string;
  issueDate: string;
  validUntil: string;
  status: QuoteStatus;
  items: QuoteItem[];
  discountRate: number;
  taxRate: number;
  paymentTerms: string;
  notes: string;
}

function emptyFormState(): QuoteFormState {
  const issue = todayIso();
  return {
    clientId: '',
    clientName: '',
    clientContact: '',
    clientEmail: '',
    clientAddress: '',
    issueDate: issue,
    validUntil: addDaysIso(issue, 30),
    status: 'Brouillon',
    items: [{ id: makeTempLineId(), description: '', quantity: 1, unitPrice: 0 }],
    discountRate: 0,
    taxRate: 20,
    paymentTerms: DEFAULT_PAYMENT_TERMS,
    notes: '',
  };
}

export function QuotesPage() {
  const { settings } = useAuth();
  const { density } = useTheme();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState(() => searchParams.get('q') ?? '');
  const [statusFilter, setStatusFilter] = useState<'all' | QuoteStatus>('all');
  const [page, setPage] = useState(1);

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editingQuote, setEditingQuote] = useState<Quote | null>(null);
  const [form, setForm] = useState<QuoteFormState>(emptyFormState);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [selectedPackId, setSelectedPackId] = useState('');

  const [previewQuote, setPreviewQuote] = useState<Quote | null>(null);
  const [statusUpdatingId, setStatusUpdatingId] = useState<string | null>(null);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Quote | null>(null);
  const [deleting, setDeleting] = useState(false);

  const cellPad = density === 'compact' ? 'px-4 py-2.5' : 'px-5 py-3.5';

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [quotesRes, clientsRes, packsRes] = await Promise.all([
        api.getQuotes(),
        api.getClients(),
        api.getPacks(),
      ]);
      setQuotes(quotesRes.items);
      setClients(clientsRes.items);
      setPacks(packsRes.items);
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : 'Impossible de charger les devis.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Keep search synced if URL query changes via topbar global search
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

  // KPIs
  const kpis = useMemo(() => {
    const totalCount = quotes.length;
    const acceptedQuotes = quotes.filter((q) => q.status === 'Accepté');
    const pendingQuotes = quotes.filter((q) => q.status === 'Envoyé');
    const refusedCount = quotes.filter((q) => q.status === 'Refusé').length;

    const acceptedTotal = acceptedQuotes.reduce((sum, q) => sum + q.totalTTC, 0);
    const pendingTotal = pendingQuotes.reduce((sum, q) => sum + q.totalTTC, 0);
    const decidedCount = acceptedQuotes.length + refusedCount;
    const acceptanceRate = decidedCount > 0 ? Math.round((acceptedQuotes.length / decidedCount) * 100) : null;

    return {
      totalCount,
      acceptedCount: acceptedQuotes.length,
      acceptedTotal,
      pendingCount: pendingQuotes.length,
      pendingTotal,
      acceptanceRate,
      decidedCount,
    };
  }, [quotes]);

  // Filtered + paginated quotes
  const filteredQuotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return quotes.filter((quote) => {
      if (statusFilter !== 'all' && quote.status !== statusFilter) return false;
      if (!q) return true;
      return (
        quote.quoteNumber.toLowerCase().includes(q) ||
        quote.clientName.toLowerCase().includes(q) ||
        quote.clientContact.toLowerCase().includes(q) ||
        quote.clientEmail.toLowerCase().includes(q)
      );
    });
  }, [quotes, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredQuotes.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paginatedQuotes = useMemo(
    () => filteredQuotes.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [filteredQuotes, currentPage]
  );

  // Live form calculation
  const liveTotals = useMemo(
    () => computeTotals(form.items, form.discountRate, form.taxRate),
    [form.items, form.discountRate, form.taxRate]
  );

  const openCreateModal = () => {
    setEditingQuote(null);
    setForm(emptyFormState());
    setSelectedPackId('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (quote: Quote) => {
    setEditingQuote(quote);
    setForm({
      clientId: quote.clientId,
      clientName: quote.clientName,
      clientContact: quote.clientContact,
      clientEmail: quote.clientEmail,
      clientAddress: quote.clientAddress,
      issueDate: quote.issueDate,
      validUntil: quote.validUntil,
      status: quote.status,
      items: quote.items.map((item) => ({ ...item })),
      discountRate: quote.discountRate,
      taxRate: quote.taxRate,
      paymentTerms: quote.paymentTerms,
      notes: quote.notes,
    });
    setSelectedPackId('');
    setFormError(null);
    setPreviewQuote(null);
    setFormOpen(true);
  };

  const openDuplicateModal = (quote: Quote) => {
    const issue = todayIso();
    setEditingQuote(null);
    setForm({
      clientId: quote.clientId,
      clientName: quote.clientName,
      clientContact: quote.clientContact,
      clientEmail: quote.clientEmail,
      clientAddress: quote.clientAddress,
      issueDate: issue,
      validUntil: addDaysIso(issue, 30),
      status: 'Brouillon',
      items: quote.items.map((item) => ({ ...item, id: makeTempLineId() })),
      discountRate: quote.discountRate,
      taxRate: quote.taxRate,
      paymentTerms: quote.paymentTerms,
      notes: quote.notes,
    });
    setSelectedPackId('');
    setFormError(null);
    setPreviewQuote(null);
    setFormOpen(true);
  };

  const handleSelectClient = (clientId: string) => {
    if (!clientId) {
      setForm((prev) => ({ ...prev, clientId: '' }));
      return;
    }
    const found = clients.find((c) => c.id === clientId);
    if (!found) return;
    setForm((prev) => ({
      ...prev,
      clientId: found.id,
      clientName: found.companyName,
      clientContact: found.contactName,
      clientEmail: found.email,
      clientAddress: found.address,
    }));
  };

  const handleAddPackLine = (packId: string) => {
    setSelectedPackId('');
    if (!packId) return;
    const pack = packs.find((p) => p.id === packId);
    if (!pack) return;
    const newLine: QuoteItem = {
      id: makeTempLineId(),
      packId: pack.id,
      description: `${pack.code} — ${pack.name}`,
      quantity: 1,
      unitPrice: pack.monthlyPrice,
    };
    setForm((prev) => {
      // Replace single blank default row for smoother UX
      if (prev.items.length === 1 && !prev.items[0].description.trim() && prev.items[0].unitPrice === 0) {
        return { ...prev, items: [newLine] };
      }
      return { ...prev, items: [...prev.items, newLine] };
    });
  };

  const handleAddCustomLine = () => {
    setForm((prev) => ({
      ...prev,
      items: [...prev.items, { id: makeTempLineId(), description: '', quantity: 1, unitPrice: 0 }],
    }));
  };

  const handleUpdateLine = (id: string, patch: Partial<QuoteItem>) => {
    setForm((prev) => ({
      ...prev,
      items: prev.items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    }));
  };

  const handleRemoveLine = (id: string) => {
    setForm((prev) => {
      if (prev.items.length <= 1) return prev;
      return { ...prev, items: prev.items.filter((item) => item.id !== id) };
    });
  };

  const validateForm = (): string | null => {
    if (form.clientName.trim().length < 2) {
      return "Veuillez saisir le nom du client ou de l'entreprise.";
    }
    if (form.clientEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.clientEmail.trim())) {
      return "L'adresse e-mail du client est invalide.";
    }
    if (!form.issueDate || !form.validUntil) {
      return "Veuillez renseigner les dates d'émission et de validité.";
    }
    if (form.validUntil < form.issueDate) {
      return "La date de validité doit être postérieure ou égale à la date d'émission.";
    }
    if (form.items.length === 0) {
      return 'Ajoutez au moins une ligne de prestation.';
    }
    for (let i = 0; i < form.items.length; i++) {
      const line = form.items[i];
      if (line.description.trim().length < 2) {
        return `La description de la ligne ${i + 1} doit contenir au moins 2 caractères.`;
      }
      if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
        return `La quantité de la ligne ${i + 1} doit être supérieure à 0.`;
      }
      if (!Number.isFinite(line.unitPrice) || line.unitPrice < 0) {
        return `Le prix unitaire de la ligne ${i + 1} doit être positif ou nul.`;
      }
    }
    if (!Number.isFinite(form.discountRate) || form.discountRate < 0 || form.discountRate > 100) {
      return 'La remise doit être comprise entre 0 % et 100 %.';
    }
    if (!Number.isFinite(form.taxRate) || form.taxRate < 0 || form.taxRate > 100) {
      return 'Le taux de TVA doit être compris entre 0 % et 100 %.';
    }
    return null;
  };

  const handleSubmit = async (exportAfterSave: boolean) => {
    const error = validateForm();
    if (error) {
      setFormError(error);
      return;
    }

    setFormError(null);
    setSubmitting(true);
    const payload = {
      clientId: form.clientId,
      clientName: form.clientName.trim(),
      clientContact: form.clientContact.trim(),
      clientEmail: form.clientEmail.trim(),
      clientAddress: form.clientAddress.trim(),
      issueDate: form.issueDate,
      validUntil: form.validUntil,
      status: form.status,
      items: form.items.map((item) => ({
        id: item.id,
        packId: item.packId || undefined,
        description: item.description.trim(),
        quantity: Number(item.quantity),
        unitPrice: Number(item.unitPrice),
      })),
      discountRate: Number(form.discountRate),
      taxRate: Number(form.taxRate),
      paymentTerms: form.paymentTerms.trim(),
      notes: form.notes.trim(),
    };

    try {
      let saved: Quote;
      if (editingQuote) {
        const res = await api.updateQuote(editingQuote.id, payload);
        saved = res.item;
        setQuotes((prev) => prev.map((q) => (q.id === saved.id ? saved : q)));
        showToast(`Devis ${saved.quoteNumber} mis à jour.`);
      } else {
        const res = await api.createQuote(payload);
        saved = res.item;
        setQuotes((prev) => [saved, ...prev]);
        showToast(`Devis ${saved.quoteNumber} créé avec succès.`);
      }

      setFormOpen(false);
      if (exportAfterSave) {
        exportQuotePdf(saved, settings);
      }
    } catch (err) {
      setFormError(
        err instanceof ApiError ? err.message : "Erreur lors de l'enregistrement du devis."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickStatusUpdate = async (quote: Quote, nextStatus: QuoteStatus) => {
    setStatusUpdatingId(quote.id);
    try {
      const res = await api.updateQuote(quote.id, {
        clientId: quote.clientId,
        clientName: quote.clientName,
        clientContact: quote.clientContact,
        clientEmail: quote.clientEmail,
        clientAddress: quote.clientAddress,
        issueDate: quote.issueDate,
        validUntil: quote.validUntil,
        status: nextStatus,
        items: quote.items,
        discountRate: quote.discountRate,
        taxRate: quote.taxRate,
        paymentTerms: quote.paymentTerms,
        notes: quote.notes,
      });
      const updated = res.item;
      setQuotes((prev) => prev.map((q) => (q.id === updated.id ? updated : q)));
      if (previewQuote?.id === updated.id) {
        setPreviewQuote(updated);
      }
      showToast(`Statut du devis ${updated.quoteNumber} passé à « ${nextStatus} ».`);
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : 'Impossible de mettre à jour le statut.',
        'error'
      );
    } finally {
      setStatusUpdatingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteQuote(deleteTarget.id);
      setQuotes((prev) => prev.filter((q) => q.id !== deleteTarget.id));
      if (previewQuote?.id === deleteTarget.id) {
        setPreviewQuote(null);
      }
      showToast(`Devis ${deleteTarget.quoteNumber} supprimé.`);
      setDeleteTarget(null);
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : 'Impossible de supprimer le devis.',
        'error'
      );
    } finally {
      setDeleting(false);
    }
  };

  const handleExportPdf = (quote: Quote) => {
    try {
      exportQuotePdf(quote, settings);
      showToast(`Export PDF lancé pour ${quote.quoteNumber}.`, 'info');
    } catch {
      showToast('Erreur lors de la génération du PDF.', 'error');
    }
  };

  const handleConvertToInvoice = async (quote: Quote) => {
    setConvertingId(quote.id);
    try {
      const res = await api.createInvoiceFromQuote(quote.id);
      setQuotes((prev) => prev.map((q) => (q.id === res.quote.id ? res.quote : q)));
      setPreviewQuote(null);
      showToast(
        `Facture ${res.item.invoiceNumber} générée depuis ${quote.quoteNumber}.`
      );
      navigate(`/facturation?q=${encodeURIComponent(res.item.invoiceNumber)}`);
    } catch (err) {
      showToast(
        err instanceof ApiError
          ? err.message
          : 'Impossible de convertir ce devis en facture.',
        'error'
      );
    } finally {
      setConvertingId(null);
    }
  };

  const previewNetCommercial = previewQuote
    ? round2(Math.max(0, previewQuote.subtotalHT - previewQuote.discountAmount))
    : 0;

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 transition-shadow hover:shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Devis émis
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              <FileText className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {kpis.totalCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {kpis.acceptedCount} accepté{kpis.acceptedCount > 1 ? 's' : ''} au total
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 transition-shadow hover:shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Montant accepté TTC
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {formatEuroPrecise(kpis.acceptedTotal)}
          </p>
          <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
            Signé et validé client
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 transition-shadow hover:shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
              En attente (Envoyés)
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
              <Clock className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {formatEuroPrecise(kpis.pendingTotal)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {kpis.pendingCount} devis en cours de réponse
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 transition-shadow hover:shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Taux d’acceptation
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {kpis.acceptanceRate !== null ? `${kpis.acceptanceRate} %` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {kpis.decidedCount > 0
              ? `Sur ${kpis.decidedCount} devis clôturé${kpis.decidedCount > 1 ? 's' : ''}`
              : 'Aucun devis clôturé pour le moment'}
          </p>
        </div>
      </div>

      {/* Main Card: Toolbar + Table */}
      <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <div className="flex flex-1 flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Rechercher un n°, client..."
                aria-label="Rechercher un devis"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500 dark:focus:bg-slate-800"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'all' | QuoteStatus);
                setPage(1);
              }}
              aria-label="Filtrer par statut"
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">Tous les statuts</option>
              {STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-[#1D4ED8]"
          >
            <Plus className="h-4 w-4" />
            <span>Nouveau devis</span>
          </button>
        </div>

        {loading ? (
          <TableSkeleton rows={5} cols={7} />
        ) : filteredQuotes.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
              <FileText className="h-6 w-6" />
            </div>
            <h3 className="mt-4 text-sm font-semibold text-slate-900 dark:text-white">
              {quotes.length === 0 ? 'Aucun devis enregistré' : 'Aucun devis ne correspond'}
            </h3>
            <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
              {quotes.length === 0
                ? 'Créez votre premier devis professionnel avec calcul automatique HT/TVA/TTC et export PDF.'
                : 'Essayez de modifier votre recherche ou de réinitialiser le filtre de statut.'}
            </p>
            {quotes.length === 0 ? (
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-4 inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Créer un devis</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  handleSearchChange('');
                  setStatusFilter('all');
                }}
                className="mt-4 rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Réinitialiser les filtres
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                    <th className="px-5 py-3">N°</th>
                    <th className="px-5 py-3">Client</th>
                    <th className="px-5 py-3">Émission</th>
                    <th className="px-5 py-3">Validité</th>
                    <th className="px-5 py-3 text-right">Total HT</th>
                    <th className="px-5 py-3 text-right">Total TTC</th>
                    <th className="px-5 py-3">Statut</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {paginatedQuotes.map((quote) => (
                    <tr
                      key={quote.id}
                      className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className={`${cellPad} whitespace-nowrap`}>
                        <button
                          type="button"
                          onClick={() => setPreviewQuote(quote)}
                          className="font-mono text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                        >
                          {quote.quoteNumber}
                        </button>
                      </td>
                      <td className={cellPad}>
                        <div className="font-medium text-slate-900 dark:text-white">
                          {quote.clientName}
                        </div>
                        {quote.clientContact && (
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {quote.clientContact}
                          </div>
                        )}
                      </td>
                      <td
                        className={`${cellPad} whitespace-nowrap text-xs tabular-nums text-slate-600 dark:text-slate-300`}
                      >
                        {formatDateFr(quote.issueDate)}
                      </td>
                      <td
                        className={`${cellPad} whitespace-nowrap text-xs tabular-nums text-slate-600 dark:text-slate-300`}
                      >
                        {formatDateFr(quote.validUntil)}
                      </td>
                      <td
                        className={`${cellPad} whitespace-nowrap text-right text-xs tabular-nums text-slate-600 dark:text-slate-300`}
                      >
                        {formatEuroPrecise(quote.subtotalHT - quote.discountAmount)}
                      </td>
                      <td
                        className={`${cellPad} whitespace-nowrap text-right font-semibold tabular-nums text-slate-900 dark:text-white`}
                      >
                        {formatEuroPrecise(quote.totalTTC)}
                      </td>
                      <td className={`${cellPad} whitespace-nowrap`}>
                        <QuoteStatusIndicator status={quote.status} />
                      </td>
                      <td className={`${cellPad} whitespace-nowrap text-right`}>
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewQuote(quote)}
                            title="Aperçu du devis"
                            aria-label={`Aperçu ${quote.quoteNumber}`}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExportPdf(quote)}
                            title="Télécharger en PDF"
                            aria-label={`Télécharger PDF ${quote.quoteNumber}`}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-blue-50 hover:text-blue-600 dark:text-slate-400 dark:hover:bg-blue-950/60 dark:hover:text-blue-400"
                          >
                            <Download className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={convertingId === quote.id}
                            onClick={() => void handleConvertToInvoice(quote)}
                            title="Convertir en facture"
                            aria-label={`Convertir ${quote.quoteNumber} en facture`}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-emerald-50 hover:text-emerald-600 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-emerald-950/60 dark:hover:text-emerald-400"
                          >
                            <Receipt className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(quote)}
                            title="Modifier"
                            aria-label={`Modifier ${quote.quoteNumber}`}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                          >
                            <Edit2 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openDuplicateModal(quote)}
                            title="Dupliquer"
                            aria-label={`Dupliquer ${quote.quoteNumber}`}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                          >
                            <Copy className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(quote)}
                            title="Supprimer"
                            aria-label={`Supprimer ${quote.quoteNumber}`}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <Pagination
              page={currentPage}
              pageSize={PAGE_SIZE}
              totalItems={filteredQuotes.length}
              onPageChange={setPage}
            />
          </>
        )}
      </div>

      {/* Quote Builder Modal */}
      {formOpen && (
        <div
          className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[2px] sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-labelledby="quote-modal-title"
          onClick={() => !submitting && setFormOpen(false)}
        >
          <div
            className="animate-scale-in flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <div>
                <h2
                  id="quote-modal-title"
                  className="text-base font-semibold text-slate-900 dark:text-white"
                >
                  {editingQuote ? `Modifier le devis ${editingQuote.quoteNumber}` : 'Nouveau devis professionnel'}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Les totaux HT, remise, TVA et TTC sont calculés automatiquement côté client et vérifiés par le serveur.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !submitting && setFormOpen(false)}
                aria-label="Fermer"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
              {formError && (
                <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Client & Metadata */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-3 md:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Importer depuis la base clients (optionnel)
                  </label>
                  <select
                    value={form.clientId}
                    onChange={(e) => handleSelectClient(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="">Saisie libre (prospect ou nouveau client)</option>
                    {clients.map((client) => (
                      <option key={client.id} value={client.id}>
                        {client.companyName} — {client.contactName}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Entreprise / Client *
                  </label>
                  <input
                    type="text"
                    value={form.clientName}
                    onChange={(e) => setForm((prev) => ({ ...prev, clientName: e.target.value }))}
                    placeholder="Ex. Atelier Horizon"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Interlocuteur
                  </label>
                  <input
                    type="text"
                    value={form.clientContact}
                    onChange={(e) => setForm((prev) => ({ ...prev, clientContact: e.target.value }))}
                    placeholder="Ex. Claire Laurent"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Adresse e-mail
                  </label>
                  <input
                    type="email"
                    value={form.clientEmail}
                    onChange={(e) => setForm((prev) => ({ ...prev, clientEmail: e.target.value }))}
                    placeholder="contact@client.fr"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Adresse postale
                  </label>
                  <input
                    type="text"
                    value={form.clientAddress}
                    onChange={(e) => setForm((prev) => ({ ...prev, clientAddress: e.target.value }))}
                    placeholder="12 Rue de la République, 75001 Paris"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 md:col-span-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Date d’émission *
                    </label>
                    <input
                      type="date"
                      value={form.issueDate}
                      onChange={(e) => setForm((prev) => ({ ...prev, issueDate: e.target.value }))}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Valable jusqu’au *
                    </label>
                    <input
                      type="date"
                      value={form.validUntil}
                      onChange={(e) => setForm((prev) => ({ ...prev, validUntil: e.target.value }))}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Statut
                    </label>
                    <select
                      value={form.status}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, status: e.target.value as QuoteStatus }))
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    >
                      {STATUS_OPTIONS.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Line Items Editor */}
              <div className="space-y-3 border-t border-slate-200 pt-5 dark:border-slate-800">
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Prestations & lignes de facturation
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Ajoutez des packs depuis votre catalogue ou des prestations personnalisées.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={selectedPackId}
                      onChange={(e) => handleAddPackLine(e.target.value)}
                      aria-label="Ajouter un pack"
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <option value="">+ Ajouter un pack...</option>
                      {packs.map((pack) => (
                        <option key={pack.id} value={pack.id}>
                          {pack.code} — {pack.name} ({formatEuroPrecise(pack.monthlyPrice)} HT)
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleAddCustomLine}
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Ajouter une ligne</span>
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <div className="min-w-[640px] space-y-2">
                    <div className="grid grid-cols-12 gap-2 px-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      <div className="col-span-6">Description</div>
                      <div className="col-span-2 text-right">Quantité</div>
                      <div className="col-span-2 text-right">PU HT (€)</div>
                      <div className="col-span-1 text-right">Total HT</div>
                      <div className="col-span-1" />
                    </div>
                    {form.items.map((item) => {
                      const rowTotal =
                        (Number.isFinite(item.quantity) ? Math.max(0, item.quantity) : 0) *
                        (Number.isFinite(item.unitPrice) ? Math.max(0, item.unitPrice) : 0);
                      return (
                        <div
                          key={item.id}
                          className="grid grid-cols-12 items-center gap-2 rounded-lg bg-slate-50/80 p-2 dark:bg-slate-800/50"
                        >
                          <div className="col-span-6">
                            <input
                              type="text"
                              value={item.description}
                              onChange={(e) =>
                                handleUpdateLine(item.id, { description: e.target.value })
                              }
                              placeholder="Ex. Gestion mensuelle des réseaux sociaux"
                              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                            />
                          </div>
                          <div className="col-span-2">
                            <input
                              type="number"
                              min="0.01"
                              step="0.5"
                              value={item.quantity}
                              onChange={(e) =>
                                handleUpdateLine(item.id, {
                                  quantity: e.target.value === '' ? 0 : Number(e.target.value),
                                })
                              }
                              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-right text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                            />
                          </div>
                          <div className="col-span-2">
                            <input
                              type="number"
                              min="0"
                              step="1"
                              value={item.unitPrice}
                              onChange={(e) =>
                                handleUpdateLine(item.id, {
                                  unitPrice: e.target.value === '' ? 0 : Number(e.target.value),
                                })
                              }
                              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-right text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                            />
                          </div>
                          <div className="col-span-1 text-right text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-100">
                            {formatEuroPrecise(rowTotal).replace(/\s€$/, ' €')}
                          </div>
                          <div className="col-span-1 flex justify-end">
                            <button
                              type="button"
                              onClick={() => handleRemoveLine(item.id)}
                              disabled={form.items.length <= 1}
                              title="Supprimer la ligne"
                              aria-label="Supprimer la ligne"
                              className="rounded p-1 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Terms + Live Summary */}
              <div className="grid grid-cols-1 gap-6 border-t border-slate-200 pt-5 md:grid-cols-12 dark:border-slate-800">
                <div className="space-y-4 md:col-span-7">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Conditions de règlement
                    </label>
                    <input
                      type="text"
                      value={form.paymentTerms}
                      onChange={(e) => setForm((prev) => ({ ...prev, paymentTerms: e.target.value }))}
                      placeholder={DEFAULT_PAYMENT_TERMS}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Notes & précisions
                    </label>
                    <textarea
                      rows={3}
                      value={form.notes}
                      onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
                      placeholder="Délais de livraison, livrables inclus, modalités d’accompagnement..."
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                </div>

                {/* Live Calculation Panel */}
                <div className="md:col-span-5">
                  <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60">
                    <div className="flex items-center justify-between py-1.5 text-sm">
                      <span className="text-slate-600 dark:text-slate-400">Sous-total HT</span>
                      <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                        {formatEuroPrecise(liveTotals.subtotalHT)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-3 py-1.5 text-sm">
                      <div className="flex items-center gap-2">
                        <span className="text-slate-600 dark:text-slate-400">Remise (%)</span>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.5"
                          value={form.discountRate}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              discountRate: e.target.value === '' ? 0 : Number(e.target.value),
                            }))
                          }
                          aria-label="Remise en pourcentage"
                          className="w-16 rounded-md border border-slate-200 bg-white px-2 py-1 text-right text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                      </div>
                      <span className="tabular-nums text-rose-600 dark:text-rose-400">
                        - {formatEuroPrecise(liveTotals.discountAmount)}
                      </span>
                    </div>

                    {form.discountRate > 0 && (
                      <div className="flex items-center justify-between py-1.5 text-sm">
                        <span className="text-slate-600 dark:text-slate-400">Net commercial HT</span>
                        <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                          {formatEuroPrecise(liveTotals.netCommercialHT)}
                        </span>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-3 py-1.5 text-sm">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-slate-600 dark:text-slate-400">TVA (%)</span>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.5"
                          value={form.taxRate}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              taxRate: e.target.value === '' ? 0 : Number(e.target.value),
                            }))
                          }
                          aria-label="TVA en pourcentage"
                          className="w-14 rounded-md border border-slate-200 bg-white px-2 py-1 text-right text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                        <div className="flex items-center gap-1">
                          {[0, 10, 20].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setForm((prev) => ({ ...prev, taxRate: preset }))}
                              className={`rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums transition-colors ${
                                form.taxRate === preset
                                  ? 'bg-[#2563EB] text-white'
                                  : 'bg-white text-slate-600 hover:bg-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-700'
                              }`}
                            >
                              {preset}%
                            </button>
                          ))}
                        </div>
                      </div>
                      <span className="tabular-nums text-slate-900 dark:text-white">
                        + {formatEuroPrecise(liveTotals.taxAmount)}
                      </span>
                    </div>

                    <div className="mt-3 flex items-center justify-between rounded-lg bg-[#2563EB] px-4 py-3 text-white">
                      <span className="text-sm font-semibold">Total TTC</span>
                      <span className="text-lg font-bold tabular-nums">
                        {formatEuroPrecise(liveTotals.totalTTC)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="flex flex-col-reverse items-stretch justify-end gap-2.5 border-t border-slate-200 bg-slate-50/70 px-6 py-3.5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                disabled={submitting}
                className="whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => void handleSubmit(false)}
                disabled={submitting}
                className="whitespace-nowrap rounded-lg bg-[#0B1221] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 disabled:opacity-60 dark:bg-slate-700 dark:hover:bg-slate-600"
              >
                {submitting ? 'Enregistrement...' : 'Enregistrer'}
              </button>
              <button
                type="button"
                onClick={() => void handleSubmit(true)}
                disabled={submitting}
                className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-60"
              >
                <Download className="h-4 w-4" />
                <span>Enregistrer et exporter PDF</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quote Preview Modal */}
      {previewQuote && (
        <div
          className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[2px] sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-labelledby="quote-preview-title"
          onClick={() => setPreviewQuote(null)}
        >
          <div
            className="animate-scale-in flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-800/50">
              <div className="flex items-center gap-3">
                <span
                  id="quote-preview-title"
                  className="font-mono text-sm font-bold text-slate-900 dark:text-white"
                >
                  {previewQuote.quoteNumber}
                </span>
                <QuoteStatusIndicator status={previewQuote.status} />
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleExportPdf(previewQuote)}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#1D4ED8]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Exporter PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => openEditModal(previewQuote)}
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Edit2 className="h-3.5 w-3.5" />
                  <span>Modifier</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewQuote(null)}
                  aria-label="Fermer l'aperçu"
                  className="rounded-md p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* A4-inspired Document Preview */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-8">
              <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 dark:border-slate-700 dark:bg-slate-950">
                {/* Navy Header Banner */}
                <div className="-mx-6 -mt-6 mb-6 flex flex-col justify-between gap-4 rounded-t-xl border-b-2 border-[#2563EB] bg-[#0B1221] p-6 text-white sm:-mx-8 sm:-mt-8 sm:flex-row sm:items-start">
                  <div className="flex items-start gap-3">
                    {settings?.logoUrl && (
                      <img
                        src={settings.logoUrl}
                        alt={settings.companyName}
                        className="h-11 w-11 rounded-lg bg-white/10 object-cover"
                      />
                    )}
                    <div>
                      <h3 className="text-lg font-bold tracking-tight">
                        {settings?.companyName || 'Expert Digital'}
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-300">
                        {settings?.address || '28 Avenue des Champs-Élysées, 75008 Paris'}
                      </p>
                      <p className="text-xs text-slate-300">
                        {settings?.email || 'contact@expertdigital.fr'} ·{' '}
                        {settings?.phone || '+33 1 86 95 42 10'}
                      </p>
                    </div>
                  </div>

                  <div className="sm:text-right">
                    <div className="text-2xl font-bold tracking-wide">DEVIS</div>
                    <div className="mt-0.5 font-mono text-sm text-blue-300">
                      {previewQuote.quoteNumber}
                    </div>
                    <div className="mt-1 text-xs text-slate-300">
                      Statut : {previewQuote.status}
                    </div>
                  </div>
                </div>

                {/* Recipient & Dates */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                  <div className="rounded-lg bg-slate-50 p-4 sm:col-span-7 dark:bg-slate-900">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Destinataire
                    </p>
                    <p className="mt-1.5 text-sm font-bold text-slate-900 dark:text-white">
                      {previewQuote.clientName}
                    </p>
                    {previewQuote.clientContact && (
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                        À l’attention de : {previewQuote.clientContact}
                      </p>
                    )}
                    {previewQuote.clientAddress && (
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                        {previewQuote.clientAddress}
                      </p>
                    )}
                    {previewQuote.clientEmail && (
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                        {previewQuote.clientEmail}
                      </p>
                    )}
                  </div>

                  <div className="rounded-lg bg-slate-50 p-4 sm:col-span-5 dark:bg-slate-900">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Informations
                    </p>
                    <div className="mt-2 space-y-1.5 text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-500 dark:text-slate-400">Date d’émission</span>
                        <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                          {formatDateFr(previewQuote.issueDate)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500 dark:text-slate-400">Valable jusqu’au</span>
                        <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                          {formatDateFr(previewQuote.validUntil)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500 dark:text-slate-400">Devise</span>
                        <span className="font-semibold text-slate-900 dark:text-white">EUR (€)</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Items Table */}
                <div className="mt-6 overflow-x-auto">
                  <table className="w-full min-w-[460px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="bg-[#0B1221] text-white">
                        <th className="rounded-tl-md px-3.5 py-2.5 font-semibold">
                          Description de la prestation
                        </th>
                        <th className="px-3.5 py-2.5 text-right font-semibold">Qté</th>
                        <th className="px-3.5 py-2.5 text-right font-semibold">PU HT</th>
                        <th className="rounded-tr-md px-3.5 py-2.5 text-right font-semibold">
                          Total HT
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {previewQuote.items.map((item) => (
                        <tr key={item.id}>
                          <td className="px-3.5 py-2.5 text-slate-800 dark:text-slate-200">
                            {item.description}
                          </td>
                          <td className="px-3.5 py-2.5 text-right tabular-nums text-slate-600 dark:text-slate-300">
                            {item.quantity}
                          </td>
                          <td className="px-3.5 py-2.5 text-right tabular-nums text-slate-600 dark:text-slate-300">
                            {formatEuroPrecise(item.unitPrice)}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums text-slate-900 dark:text-white">
                            {formatEuroPrecise(item.quantity * item.unitPrice)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Terms + Totals */}
                <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-12">
                  <div className="space-y-3 text-xs sm:col-span-6">
                    {previewQuote.paymentTerms && (
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-white">
                          Conditions de règlement
                        </p>
                        <p className="mt-0.5 leading-relaxed text-slate-600 dark:text-slate-400">
                          {previewQuote.paymentTerms}
                        </p>
                      </div>
                    )}
                    {previewQuote.notes && (
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-white">
                          Notes & précisions
                        </p>
                        <p className="mt-0.5 whitespace-pre-line leading-relaxed text-slate-600 dark:text-slate-400">
                          {previewQuote.notes}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="sm:col-span-6">
                    <div className="rounded-lg bg-slate-50 p-3.5 text-xs dark:bg-slate-900">
                      <div className="flex justify-between py-1">
                        <span className="text-slate-600 dark:text-slate-400">Sous-total HT</span>
                        <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                          {formatEuroPrecise(previewQuote.subtotalHT)}
                        </span>
                      </div>
                      {previewQuote.discountRate > 0 && (
                        <>
                          <div className="flex justify-between py-1">
                            <span className="text-slate-600 dark:text-slate-400">
                              Remise ({previewQuote.discountRate}%)
                            </span>
                            <span className="tabular-nums text-rose-600 dark:text-rose-400">
                              - {formatEuroPrecise(previewQuote.discountAmount)}
                            </span>
                          </div>
                          <div className="flex justify-between py-1">
                            <span className="text-slate-600 dark:text-slate-400">
                              Net commercial HT
                            </span>
                            <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                              {formatEuroPrecise(previewNetCommercial)}
                            </span>
                          </div>
                        </>
                      )}
                      <div className="flex justify-between py-1">
                        <span className="text-slate-600 dark:text-slate-400">
                          TVA ({previewQuote.taxRate}%)
                        </span>
                        <span className="tabular-nums text-slate-900 dark:text-white">
                          {formatEuroPrecise(previewQuote.taxAmount)}
                        </span>
                      </div>
                      <div className="mt-2 flex items-center justify-between rounded-md bg-[#2563EB] px-3 py-2 text-sm font-bold text-white">
                        <span>Total TTC</span>
                        <span className="tabular-nums">
                          {formatEuroPrecise(previewQuote.totalTTC)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Quick Status Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="flex flex-wrap items-center gap-2">
                {previewQuote.status !== 'Envoyé' && previewQuote.status !== 'Accepté' && (
                  <button
                    type="button"
                    disabled={statusUpdatingId === previewQuote.id}
                    onClick={() => void handleQuickStatusUpdate(previewQuote, 'Envoyé')}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100 disabled:opacity-50 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-950"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Marquer envoyé</span>
                  </button>
                )}
                {previewQuote.status !== 'Accepté' && (
                  <button
                    type="button"
                    disabled={statusUpdatingId === previewQuote.id}
                    onClick={() => void handleQuickStatusUpdate(previewQuote, 'Accepté')}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Marquer accepté</span>
                  </button>
                )}
                {previewQuote.status !== 'Refusé' && (
                  <button
                    type="button"
                    disabled={statusUpdatingId === previewQuote.id}
                    onClick={() => void handleQuickStatusUpdate(previewQuote, 'Refusé')}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-950"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    <span>Marquer refusé</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={convertingId === previewQuote.id}
                  onClick={() => void handleConvertToInvoice(previewQuote)}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Receipt className="h-3.5 w-3.5" />
                  <span>{convertingId === previewQuote.id ? 'Conversion...' : 'Convertir en facture'}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setDeleteTarget(previewQuote)}
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/60"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Supprimer</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Supprimer ce devis ?"
        description={
          deleteTarget
            ? `Êtes-vous sûr de vouloir supprimer définitivement le devis ${deleteTarget.quoteNumber} pour ${deleteTarget.clientName} ? Cette action est irréversible.`
            : ''
        }
        loading={deleting}
        onCancel={() => !deleting && setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
