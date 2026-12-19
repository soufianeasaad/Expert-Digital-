import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Download,
  Edit2,
  Eye,
  FilePenLine,
  Percent,
  PieChart,
  Plus,
  Receipt,
  Search,
  Send,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { api, ApiError } from '../services/api';
import type {
  Client,
  ClientPayment,
  Invoice,
  InvoiceStatus,
  Pack,
  PaymentMethod,
  QuoteItem,
  VatStatus,
} from '../types';
import { formatDateFr } from '../utils/format';
import { exportInvoicePdf } from '../utils/invoicePdf';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Pagination } from '../components/ui/Pagination';
import { TableSkeleton } from '../components/ui/Skeleton';

const PAGE_SIZE = 8;

const STATUS_OPTIONS: InvoiceStatus[] = [
  'Brouillon',
  'Émise',
  'Partiellement payée',
  'Payée',
  'En retard',
  'Annulée',
];
const VAT_OPTIONS: VatStatus[] = ['TVA applicable', 'Exonéré de TVA', 'Autoliquidation'];
const PAYMENT_METHODS: PaymentMethod[] = [
  'Virement bancaire',
  'Carte bancaire',
  'Chèque',
  'Prélèvement',
  'Espèces',
];

const DEFAULT_PAYMENT_TERMS = 'Règlement par virement bancaire sous 30 jours.';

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

function defaultVatNote(vatStatus: VatStatus): string {
  if (vatStatus === 'Exonéré de TVA') return 'TVA non applicable, art. 293 B du CGI.';
  if (vatStatus === 'Autoliquidation')
    return 'Autoliquidation de la TVA par le preneur — art. 283-2 du CGI.';
  return '';
}

function computeTotals(
  items: QuoteItem[],
  discountRate: number,
  vatStatus: VatStatus,
  taxRate: number
) {
  const safeDiscount = Math.min(100, Math.max(0, Number.isFinite(discountRate) ? discountRate : 0));
  const effectiveTaxRate =
    vatStatus === 'TVA applicable'
      ? Math.min(100, Math.max(0, Number.isFinite(taxRate) ? taxRate : 0))
      : 0;
  const subtotalHT = round2(
    items.reduce((sum, item) => {
      const qty = Number.isFinite(item.quantity) ? Math.max(0, item.quantity) : 0;
      const price = Number.isFinite(item.unitPrice) ? Math.max(0, item.unitPrice) : 0;
      return sum + qty * price;
    }, 0)
  );
  const discountAmount = round2(subtotalHT * (safeDiscount / 100));
  const netCommercialHT = round2(Math.max(0, subtotalHT - discountAmount));
  const taxAmount = round2(netCommercialHT * (effectiveTaxRate / 100));
  const totalTTC = round2(netCommercialHT + taxAmount);
  return { effectiveTaxRate, subtotalHT, discountAmount, netCommercialHT, taxAmount, totalTTC };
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
  return `iline-${Math.random().toString(36).slice(2, 10)}`;
}

function InvoiceStatusIndicator({ status }: { status: InvoiceStatus }) {
  switch (status) {
    case 'Payée':
      return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>Payée</span>
        </span>
      );
    case 'Partiellement payée':
      return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-amber-700 dark:text-amber-400">
          <PieChart className="h-3.5 w-3.5 shrink-0" />
          <span>Partiellement payée</span>
        </span>
      );
    case 'Émise':
      return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-blue-700 dark:text-blue-400">
          <Send className="h-3.5 w-3.5 shrink-0" />
          <span>Émise</span>
        </span>
      );
    case 'En retard':
      return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-rose-700 dark:text-rose-400">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>En retard</span>
        </span>
      );
    case 'Annulée':
      return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-slate-500 dark:text-slate-500">
          <Ban className="h-3.5 w-3.5 shrink-0" />
          <span>Annulée</span>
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

function VatStatusText({ vatStatus, taxRate }: { vatStatus: VatStatus; taxRate: number }) {
  if (vatStatus === 'TVA applicable') {
    return (
      <span className="whitespace-nowrap text-xs font-medium tabular-nums text-slate-700 dark:text-slate-300">
        TVA {taxRate}%
      </span>
    );
  }
  if (vatStatus === 'Autoliquidation') {
    return (
      <span className="whitespace-nowrap text-xs font-medium text-blue-700 dark:text-blue-400">
        Autoliquidation
      </span>
    );
  }
  return (
    <span className="whitespace-nowrap text-xs font-medium text-amber-700 dark:text-amber-400">
      Exonéré
    </span>
  );
}

interface InvoiceFormState {
  sourceQuoteId: string;
  sourceQuoteNumber: string;
  clientId: string;
  clientName: string;
  clientContact: string;
  clientEmail: string;
  clientAddress: string;
  clientVatNumber: string;
  issueDate: string;
  dueDate: string;
  paidDate: string;
  status: InvoiceStatus;
  vatStatus: VatStatus;
  vatExemptionNote: string;
  paymentMethod: PaymentMethod;
  items: QuoteItem[];
  discountRate: number;
  taxRate: number;
  paymentTerms: string;
  notes: string;
}

function emptyFormState(): InvoiceFormState {
  const issue = todayIso();
  return {
    sourceQuoteId: '',
    sourceQuoteNumber: '',
    clientId: '',
    clientName: '',
    clientContact: '',
    clientEmail: '',
    clientAddress: '',
    clientVatNumber: '',
    issueDate: issue,
    dueDate: addDaysIso(issue, 30),
    paidDate: '',
    status: 'Brouillon',
    vatStatus: 'TVA applicable',
    vatExemptionNote: '',
    paymentMethod: 'Virement bancaire',
    items: [{ id: makeTempLineId(), description: '', quantity: 1, unitPrice: 0 }],
    discountRate: 0,
    taxRate: 20,
    paymentTerms: DEFAULT_PAYMENT_TERMS,
    notes: '',
  };
}

export function InvoicesPage() {
  const { settings } = useAuth();
  const { density } = useTheme();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<ClientPayment[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState(() => searchParams.get('q') ?? '');
  const [statusFilter, setStatusFilter] = useState<'all' | InvoiceStatus>('all');
  const [vatFilter, setVatFilter] = useState<'all' | VatStatus>('all');
  const [page, setPage] = useState(1);

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
  const [form, setForm] = useState<InvoiceFormState>(emptyFormState);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [selectedPackId, setSelectedPackId] = useState('');

  const [previewInvoice, setPreviewInvoice] = useState<Invoice | null>(null);
  const [statusUpdatingId, setStatusUpdatingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Invoice | null>(null);
  const [deleting, setDeleting] = useState(false);

  const cellPad = density === 'compact' ? 'px-4 py-2.5' : 'px-5 py-3.5';

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [invoicesRes, clientsRes, packsRes, paymentsRes] = await Promise.all([
        api.getInvoices(),
        api.getClients(),
        api.getPacks(),
        api.getPayments(),
      ]);
      setInvoices(invoicesRes.items);
      setClients(clientsRes.items);
      setPacks(packsRes.items);
      setPayments(paymentsRes.items);
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : 'Impossible de charger les factures.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Sync URL ?q= when navigating from Topbar search or Quote conversion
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
    const totalCount = invoices.length;
    const paidInvoices = invoices.filter((i) => i.status === 'Payée');
    const pendingInvoices = invoices.filter(
      (i) => i.status === 'Émise' || i.status === 'Partiellement payée' || i.status === 'En retard'
    );
    const overdueCount = invoices.filter((i) => i.status === 'En retard').length;
    const paidTotal = invoices
      .filter((i) => i.status !== 'Annulée' && i.status !== 'Brouillon')
      .reduce((sum, i) => sum + (i.amountPaid ?? (i.status === 'Payée' ? i.totalTTC : 0)), 0);
    const pendingTotal = pendingInvoices.reduce(
      (sum, i) => sum + (i.remainingBalance ?? Math.max(0, i.totalTTC - (i.amountPaid ?? 0))),
      0
    );

    const activeForVat = invoices.filter(
      (i) => i.status !== 'Annulée' && i.status !== 'Brouillon'
    );
    const vatCollected = activeForVat.reduce((sum, i) => sum + i.taxAmount, 0);
    const exemptCount = invoices.filter(
      (i) => i.vatStatus === 'Exonéré de TVA' || i.vatStatus === 'Autoliquidation'
    ).length;

    return {
      totalCount,
      paidCount: paidInvoices.length,
      paidTotal,
      pendingCount: pendingInvoices.length,
      pendingTotal,
      overdueCount,
      vatCollected,
      exemptCount,
    };
  }, [invoices]);

  // Filtered + paginated
  const filteredInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (statusFilter !== 'all' && inv.status !== statusFilter) return false;
      if (vatFilter !== 'all' && inv.vatStatus !== vatFilter) return false;
      if (!q) return true;
      return (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.clientName.toLowerCase().includes(q) ||
        inv.clientContact.toLowerCase().includes(q) ||
        inv.clientEmail.toLowerCase().includes(q) ||
        inv.sourceQuoteNumber.toLowerCase().includes(q)
      );
    });
  }, [invoices, search, statusFilter, vatFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredInvoices.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paginatedInvoices = useMemo(
    () => filteredInvoices.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [filteredInvoices, currentPage]
  );

  // Live totals calculation
  const liveTotals = useMemo(
    () => computeTotals(form.items, form.discountRate, form.vatStatus, form.taxRate),
    [form.items, form.discountRate, form.vatStatus, form.taxRate]
  );

  const openCreateModal = () => {
    setEditingInvoice(null);
    setForm(emptyFormState());
    setSelectedPackId('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (invoice: Invoice) => {
    setEditingInvoice(invoice);
    setForm({
      sourceQuoteId: invoice.sourceQuoteId,
      sourceQuoteNumber: invoice.sourceQuoteNumber,
      clientId: invoice.clientId,
      clientName: invoice.clientName,
      clientContact: invoice.clientContact,
      clientEmail: invoice.clientEmail,
      clientAddress: invoice.clientAddress,
      clientVatNumber: invoice.clientVatNumber,
      issueDate: invoice.issueDate,
      dueDate: invoice.dueDate,
      paidDate: invoice.paidDate,
      status: invoice.status,
      vatStatus: invoice.vatStatus,
      vatExemptionNote: invoice.vatExemptionNote,
      paymentMethod: invoice.paymentMethod,
      items: invoice.items.map((item) => ({ ...item })),
      discountRate: invoice.discountRate,
      taxRate: invoice.vatStatus === 'TVA applicable' ? invoice.taxRate : 0,
      paymentTerms: invoice.paymentTerms,
      notes: invoice.notes,
    });
    setSelectedPackId('');
    setFormError(null);
    setPreviewInvoice(null);
    setFormOpen(true);
  };

  const openDuplicateModal = (invoice: Invoice) => {
    const issue = todayIso();
    setEditingInvoice(null);
    setForm({
      sourceQuoteId: '',
      sourceQuoteNumber: '',
      clientId: invoice.clientId,
      clientName: invoice.clientName,
      clientContact: invoice.clientContact,
      clientEmail: invoice.clientEmail,
      clientAddress: invoice.clientAddress,
      clientVatNumber: invoice.clientVatNumber,
      issueDate: issue,
      dueDate: addDaysIso(issue, 30),
      paidDate: '',
      status: 'Brouillon',
      vatStatus: invoice.vatStatus,
      vatExemptionNote: invoice.vatExemptionNote,
      paymentMethod: invoice.paymentMethod,
      items: invoice.items.map((item) => ({ ...item, id: makeTempLineId() })),
      discountRate: invoice.discountRate,
      taxRate: invoice.vatStatus === 'TVA applicable' ? invoice.taxRate : 0,
      paymentTerms: invoice.paymentTerms,
      notes: invoice.notes,
    });
    setSelectedPackId('');
    setFormError(null);
    setPreviewInvoice(null);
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

  const handleVatStatusChange = (nextVatStatus: VatStatus) => {
    setForm((prev) => ({
      ...prev,
      vatStatus: nextVatStatus,
      taxRate: nextVatStatus === 'TVA applicable' ? (prev.taxRate > 0 ? prev.taxRate : 20) : 0,
      vatExemptionNote:
        nextVatStatus === 'TVA applicable' ? '' : defaultVatNote(nextVatStatus),
    }));
  };

  const handleStatusChange = (nextStatus: InvoiceStatus) => {
    setForm((prev) => ({
      ...prev,
      status: nextStatus,
      paidDate: nextStatus === 'Payée' ? prev.paidDate || todayIso() : '',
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
      if (
        prev.items.length === 1 &&
        !prev.items[0].description.trim() &&
        prev.items[0].unitPrice === 0
      ) {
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
    if (
      form.clientEmail.trim() &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.clientEmail.trim())
    ) {
      return "L'adresse e-mail du client est invalide.";
    }
    if (!form.issueDate || !form.dueDate) {
      return "Veuillez renseigner les dates d'émission et d'échéance.";
    }
    if (form.dueDate < form.issueDate) {
      return "La date d'échéance doit être postérieure ou égale à la date d'émission.";
    }
    if (form.items.length === 0) {
      return 'Ajoutez au moins une ligne de facturation.';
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
    if (
      form.vatStatus === 'TVA applicable' &&
      (!Number.isFinite(form.taxRate) || form.taxRate < 0 || form.taxRate > 100)
    ) {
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
      sourceQuoteId: form.sourceQuoteId,
      sourceQuoteNumber: form.sourceQuoteNumber,
      clientId: form.clientId,
      clientName: form.clientName.trim(),
      clientContact: form.clientContact.trim(),
      clientEmail: form.clientEmail.trim(),
      clientAddress: form.clientAddress.trim(),
      clientVatNumber: form.clientVatNumber.trim(),
      issueDate: form.issueDate,
      dueDate: form.dueDate,
      paidDate: form.status === 'Payée' ? form.paidDate || todayIso() : '',
      status: form.status,
      vatStatus: form.vatStatus,
      vatExemptionNote:
        form.vatStatus === 'TVA applicable'
          ? ''
          : form.vatExemptionNote.trim() || defaultVatNote(form.vatStatus),
      paymentMethod: form.paymentMethod,
      items: form.items.map((item) => ({
        id: item.id,
        packId: item.packId || undefined,
        description: item.description.trim(),
        quantity: Number(item.quantity),
        unitPrice: Number(item.unitPrice),
      })),
      discountRate: Number(form.discountRate),
      taxRate: form.vatStatus === 'TVA applicable' ? Number(form.taxRate) : 0,
      paymentTerms: form.paymentTerms.trim(),
      notes: form.notes.trim(),
    };

    try {
      let saved: Invoice;
      if (editingInvoice) {
        const res = await api.updateInvoice(editingInvoice.id, payload);
        saved = res.item;
        setInvoices((prev) => prev.map((inv) => (inv.id === saved.id ? saved : inv)));
        showToast(`Facture ${saved.invoiceNumber} mise à jour.`);
      } else {
        const res = await api.createInvoice(payload);
        saved = res.item;
        setInvoices((prev) => [saved, ...prev]);
        showToast(`Facture ${saved.invoiceNumber} créée automatiquement.`);
      }

      setFormOpen(false);
      if (exportAfterSave) {
        exportInvoicePdf(saved, settings);
      }
    } catch (err) {
      setFormError(
        err instanceof ApiError ? err.message : "Erreur lors de l'enregistrement de la facture."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickStatusUpdate = async (invoice: Invoice, nextStatus: InvoiceStatus) => {
    setStatusUpdatingId(invoice.id);
    try {
      const res = await api.updateInvoice(invoice.id, {
        sourceQuoteId: invoice.sourceQuoteId,
        sourceQuoteNumber: invoice.sourceQuoteNumber,
        clientId: invoice.clientId,
        clientName: invoice.clientName,
        clientContact: invoice.clientContact,
        clientEmail: invoice.clientEmail,
        clientAddress: invoice.clientAddress,
        clientVatNumber: invoice.clientVatNumber,
        issueDate: invoice.issueDate,
        dueDate: invoice.dueDate,
        paidDate: nextStatus === 'Payée' ? invoice.paidDate || todayIso() : '',
        status: nextStatus,
        vatStatus: invoice.vatStatus,
        vatExemptionNote: invoice.vatExemptionNote,
        paymentMethod: invoice.paymentMethod,
        items: invoice.items,
        discountRate: invoice.discountRate,
        taxRate: invoice.taxRate,
        paymentTerms: invoice.paymentTerms,
        notes: invoice.notes,
      });
      const updated = res.item;
      setInvoices((prev) => prev.map((inv) => (inv.id === updated.id ? updated : inv)));
      if (previewInvoice?.id === updated.id) {
        setPreviewInvoice(updated);
      }
      if (nextStatus === 'Payée') {
        try {
          const payRes = await api.getPayments();
          setPayments(payRes.items);
        } catch {
          // non-fatal
        }
      }
      showToast(`Statut de ${updated.invoiceNumber} passé à « ${nextStatus} ».`);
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
      await api.deleteInvoice(deleteTarget.id);
      setInvoices((prev) => prev.filter((inv) => inv.id !== deleteTarget.id));
      if (previewInvoice?.id === deleteTarget.id) {
        setPreviewInvoice(null);
      }
      showToast(`Facture ${deleteTarget.invoiceNumber} supprimée.`);
      setDeleteTarget(null);
    } catch (err) {
      showToast(
        err instanceof ApiError ? err.message : 'Impossible de supprimer la facture.',
        'error'
      );
    } finally {
      setDeleting(false);
    }
  };

  const handleExportPdf = (invoice: Invoice) => {
    try {
      exportInvoicePdf(invoice, settings);
      showToast(`Export PDF lancé pour ${invoice.invoiceNumber}.`, 'info');
    } catch {
      showToast('Erreur lors de la génération du PDF.', 'error');
    }
  };

  const previewNetCommercial = previewInvoice
    ? round2(Math.max(0, previewInvoice.subtotalHT - previewInvoice.discountAmount))
    : 0;

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 transition-shadow hover:shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Factures émises
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              <Receipt className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {kpis.totalCount}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Numérotation séquentielle FAC
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 transition-shadow hover:shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
              CA encaissé TTC
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
              <Wallet className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {formatEuroPrecise(kpis.paidTotal)}
          </p>
          <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
            {kpis.paidCount} facture{kpis.paidCount > 1 ? 's' : ''} acquittée
            {kpis.paidCount > 1 ? 's' : ''}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 transition-shadow hover:shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
              En attente d’encaissement
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
              <Clock className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {formatEuroPrecise(kpis.pendingTotal)}
          </p>
          <p
            className={`mt-1 text-xs ${
              kpis.overdueCount > 0
                ? 'font-medium text-rose-600 dark:text-rose-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {kpis.overdueCount > 0
              ? `${kpis.overdueCount} en retard sur ${kpis.pendingCount} en cours`
              : `${kpis.pendingCount} facture${kpis.pendingCount > 1 ? 's' : ''} à encaisser`}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 transition-shadow hover:shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
              TVA collectée
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              <Percent className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {formatEuroPrecise(kpis.vatCollected)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {kpis.exemptCount} hors TVA / autoliquidation
          </p>
        </div>
      </div>

      {/* Main Card: Toolbar + Table */}
      <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800">
          <div className="flex flex-1 flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Rechercher n°, client, devis..."
                aria-label="Rechercher une facture"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500 dark:focus:bg-slate-800"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'all' | InvoiceStatus);
                setPage(1);
              }}
              aria-label="Filtrer par statut de facture"
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">Tous les statuts</option>
              {STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>

            <select
              value={vatFilter}
              onChange={(e) => {
                setVatFilter(e.target.value as 'all' | VatStatus);
                setPage(1);
              }}
              aria-label="Filtrer par statut TVA"
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">Tous régimes TVA</option>
              {VAT_OPTIONS.map((vt) => (
                <option key={vt} value={vt}>
                  {vt}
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
            <span>Nouvelle facture</span>
          </button>
        </div>

        {loading ? (
          <TableSkeleton rows={5} cols={8} />
        ) : filteredInvoices.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
              <Receipt className="h-6 w-6" />
            </div>
            <h3 className="mt-4 text-sm font-semibold text-slate-900 dark:text-white">
              {invoices.length === 0 ? 'Aucune facture enregistrée' : 'Aucune facture ne correspond'}
            </h3>
            <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
              {invoices.length === 0
                ? 'Créez votre première facture avec numérotation automatique, gestion de la TVA et export PDF.'
                : 'Modifiez votre recherche ou réinitialisez les filtres de statut et TVA.'}
            </p>
            {invoices.length === 0 ? (
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-4 inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Créer une facture</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  handleSearchChange('');
                  setStatusFilter('all');
                  setVatFilter('all');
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
              <table className="w-full min-w-[900px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                    <th className="px-5 py-3">N° Facture</th>
                    <th className="px-5 py-3">Client</th>
                    <th className="px-5 py-3">Émission</th>
                    <th className="px-5 py-3">Échéance</th>
                    <th className="px-5 py-3">Statut TVA</th>
                    <th className="px-5 py-3 text-right">Total HT</th>
                    <th className="px-5 py-3 text-right">Total TTC</th>
                    <th className="px-5 py-3">Statut</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {paginatedInvoices.map((inv) => (
                    <tr
                      key={inv.id}
                      className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className={`${cellPad} whitespace-nowrap`}>
                        <button
                          type="button"
                          onClick={() => setPreviewInvoice(inv)}
                          className="font-mono text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                        >
                          {inv.invoiceNumber}
                        </button>
                        {inv.sourceQuoteNumber && (
                          <div className="text-[11px] text-slate-400 dark:text-slate-500">
                            Devis {inv.sourceQuoteNumber}
                          </div>
                        )}
                      </td>
                      <td className={cellPad}>
                        <div className="font-medium text-slate-900 dark:text-white">
                          {inv.clientName}
                        </div>
                        {inv.clientContact && (
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {inv.clientContact}
                          </div>
                        )}
                      </td>
                      <td
                        className={`${cellPad} whitespace-nowrap text-xs tabular-nums text-slate-600 dark:text-slate-300`}
                      >
                        {formatDateFr(inv.issueDate)}
                      </td>
                      <td
                        className={`${cellPad} whitespace-nowrap text-xs tabular-nums ${
                          inv.status === 'En retard'
                            ? 'font-medium text-rose-600 dark:text-rose-400'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {formatDateFr(inv.dueDate)}
                      </td>
                      <td className={`${cellPad} whitespace-nowrap`}>
                        <VatStatusText vatStatus={inv.vatStatus} taxRate={inv.taxRate} />
                      </td>
                      <td
                        className={`${cellPad} whitespace-nowrap text-right text-xs tabular-nums text-slate-600 dark:text-slate-300`}
                      >
                        {formatEuroPrecise(inv.subtotalHT - inv.discountAmount)}
                      </td>
                      <td
                        className={`${cellPad} whitespace-nowrap text-right font-semibold tabular-nums text-slate-900 dark:text-white`}
                      >
                        <div>{formatEuroPrecise(inv.totalTTC)}</div>
                        {(inv.amountPaid ?? 0) > 0 && (inv.remainingBalance ?? 0) > 0.009 && (
                          <div className="text-[11px] font-normal text-amber-700 dark:text-amber-400">
                            Reste : {formatEuroPrecise(inv.remainingBalance ?? 0)}
                          </div>
                        )}
                      </td>
                      <td className={`${cellPad} whitespace-nowrap`}>
                        <InvoiceStatusIndicator status={inv.status} />
                      </td>
                      <td className={`${cellPad} whitespace-nowrap text-right`}>
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewInvoice(inv)}
                            title="Aperçu de la facture"
                            aria-label={`Aperçu ${inv.invoiceNumber}`}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExportPdf(inv)}
                            title="Télécharger en PDF"
                            aria-label={`Télécharger PDF ${inv.invoiceNumber}`}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-blue-50 hover:text-blue-600 dark:text-slate-400 dark:hover:bg-blue-950/60 dark:hover:text-blue-400"
                          >
                            <Download className="h-4 w-4" />
                          </button>
                          {(inv.status === 'Émise' || inv.status === 'En retard') && (
                            <button
                              type="button"
                              disabled={statusUpdatingId === inv.id}
                              onClick={() => void handleQuickStatusUpdate(inv, 'Payée')}
                              title="Marquer comme payée"
                              aria-label={`Marquer payée ${inv.invoiceNumber}`}
                              className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-emerald-50 hover:text-emerald-600 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-emerald-950/60 dark:hover:text-emerald-400"
                            >
                              <CheckCircle2 className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(inv)}
                            title="Modifier"
                            aria-label={`Modifier ${inv.invoiceNumber}`}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                          >
                            <Edit2 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openDuplicateModal(inv)}
                            title="Dupliquer"
                            aria-label={`Dupliquer ${inv.invoiceNumber}`}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                          >
                            <Copy className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(inv)}
                            title="Supprimer"
                            aria-label={`Supprimer ${inv.invoiceNumber}`}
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
              totalItems={filteredInvoices.length}
              onPageChange={setPage}
            />
          </>
        )}
      </div>

      {/* Invoice Builder Modal */}
      {formOpen && (
        <div
          className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[2px] sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-labelledby="invoice-modal-title"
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
                  id="invoice-modal-title"
                  className="text-base font-semibold text-slate-900 dark:text-white"
                >
                  {editingInvoice
                    ? `Modifier la facture ${editingInvoice.invoiceNumber}`
                    : 'Nouvelle facture'}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {editingInvoice
                    ? 'La numérotation automatique est verrouillée ; les montants et la TVA sont vérifiés côté serveur.'
                    : 'Le numéro séquentiel (FAC-AAAA-NNN) est attribué automatiquement à l’enregistrement.'}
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

              {/* Client & Dates */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2 md:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Importer depuis la base clients (optionnel)
                  </label>
                  <select
                    value={form.clientId}
                    onChange={(e) => handleSelectClient(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="">Saisie libre</option>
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
                    placeholder="Ex. Maison Verrière"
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
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, clientContact: e.target.value }))
                    }
                    placeholder="Ex. Claire Moreau"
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
                    placeholder="compta@client.fr"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    N° TVA intracommunautaire client
                  </label>
                  <input
                    type="text"
                    value={form.clientVatNumber}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, clientVatNumber: e.target.value }))
                    }
                    placeholder="Ex. FR48812345678"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Adresse de facturation
                  </label>
                  <input
                    type="text"
                    value={form.clientAddress}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, clientAddress: e.target.value }))
                    }
                    placeholder="24 Rue du Faubourg Saint-Honoré, 75008 Paris"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-4 md:col-span-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Date d’émission *
                    </label>
                    <input
                      type="date"
                      value={form.issueDate}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, issueDate: e.target.value }))
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Échéance *
                    </label>
                    <input
                      type="date"
                      value={form.dueDate}
                      onChange={(e) => setForm((prev) => ({ ...prev, dueDate: e.target.value }))}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Statut facture
                    </label>
                    <select
                      value={form.status}
                      onChange={(e) => handleStatusChange(e.target.value as InvoiceStatus)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    >
                      {STATUS_OPTIONS.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Mode de paiement
                    </label>
                    <select
                      value={form.paymentMethod}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          paymentMethod: e.target.value as PaymentMethod,
                        }))
                      }
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    >
                      {PAYMENT_METHODS.map((pm) => (
                        <option key={pm} value={pm}>
                          {pm}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {form.status === 'Payée' && (
                  <div className="sm:max-w-xs">
                    <label className="mb-1 block text-xs font-medium text-emerald-700 dark:text-emerald-400">
                      Date de règlement effectif
                    </label>
                    <input
                      type="date"
                      value={form.paidDate}
                      onChange={(e) => setForm((prev) => ({ ...prev, paidDate: e.target.value }))}
                      className="w-full rounded-lg border border-emerald-300 bg-emerald-50/40 px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-white"
                    />
                  </div>
                )}

                {/* VAT Regime Block */}
                <div className="rounded-xl bg-slate-50 p-4 md:col-span-2 dark:bg-slate-800/50">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">
                        Statut et régime de TVA
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Applique automatiquement le taux légal et la mention sur le PDF.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {VAT_OPTIONS.map((option) => (
                        <button
                          key={option}
                          type="button"
                          onClick={() => handleVatStatusChange(option)}
                          className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                            form.vatStatus === option
                              ? 'bg-[#2563EB] text-white shadow-sm'
                              : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                          }`}
                        >
                          {option}
                        </button>
                      ))}
                    </div>
                  </div>

                  {form.vatStatus !== 'TVA applicable' && (
                    <div className="mt-3">
                      <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                        Mention légale affichée sur la facture PDF
                      </label>
                      <input
                        type="text"
                        value={form.vatExemptionNote}
                        onChange={(e) =>
                          setForm((prev) => ({ ...prev, vatExemptionNote: e.target.value }))
                        }
                        placeholder={defaultVatNote(form.vatStatus)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Line Items Editor */}
              <div className="space-y-3 border-t border-slate-200 pt-5 dark:border-slate-800">
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Prestations facturées
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Sélectionnez un pack ou ajoutez une ligne personnalisée.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={selectedPackId}
                      onChange={(e) => handleAddPackLine(e.target.value)}
                      aria-label="Ajouter un pack"
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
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
                              placeholder="Ex. Gestion mensuelle des campagnes Google Ads"
                              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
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
                              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-right text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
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
                              className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-right text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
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

              {/* Terms + Live Totals */}
              <div className="grid grid-cols-1 gap-6 border-t border-slate-200 pt-5 md:grid-cols-12 dark:border-slate-800">
                <div className="space-y-4 md:col-span-7">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Conditions de règlement
                    </label>
                    <input
                      type="text"
                      value={form.paymentTerms}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, paymentTerms: e.target.value }))
                      }
                      placeholder={DEFAULT_PAYMENT_TERMS}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Notes & coordonnées de paiement
                    </label>
                    <textarea
                      rows={3}
                      value={form.notes}
                      onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
                      placeholder="IBAN, référence bon de commande, mention particulière..."
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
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
                        <span className="text-slate-600 dark:text-slate-400">
                          Net commercial HT
                        </span>
                        <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                          {formatEuroPrecise(liveTotals.netCommercialHT)}
                        </span>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-3 py-1.5 text-sm">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-slate-600 dark:text-slate-400">
                          {form.vatStatus === 'TVA applicable'
                            ? 'TVA (%)'
                            : `TVA (${form.vatStatus})`}
                        </span>
                        {form.vatStatus === 'TVA applicable' && (
                          <>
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
                              aria-label="Taux de TVA"
                              className="w-14 rounded-md border border-slate-200 bg-white px-2 py-1 text-right text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                            />
                            <div className="flex items-center gap-1">
                              {[5.5, 10, 20].map((preset) => (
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
                          </>
                        )}
                      </div>
                      <span className="tabular-nums text-slate-900 dark:text-white">
                        + {formatEuroPrecise(liveTotals.taxAmount)}
                      </span>
                    </div>

                    <div className="mt-3 flex items-center justify-between rounded-lg bg-[#2563EB] px-4 py-3 text-white">
                      <span className="text-sm font-semibold">
                        {form.status === 'Payée' ? 'Total payé TTC' : 'Net à payer TTC'}
                      </span>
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

      {/* Invoice Preview Modal */}
      {previewInvoice && (
        <div
          className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[2px] sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-labelledby="invoice-preview-title"
          onClick={() => setPreviewInvoice(null)}
        >
          <div
            className="animate-scale-in flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-800/50">
              <div className="flex items-center gap-3">
                <span
                  id="invoice-preview-title"
                  className="font-mono text-sm font-bold text-slate-900 dark:text-white"
                >
                  {previewInvoice.invoiceNumber}
                </span>
                <InvoiceStatusIndicator status={previewInvoice.status} />
                <span className="text-xs text-slate-400">·</span>
                <VatStatusText
                  vatStatus={previewInvoice.vatStatus}
                  taxRate={previewInvoice.taxRate}
                />
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleExportPdf(previewInvoice)}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#1D4ED8]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Exporter PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => openEditModal(previewInvoice)}
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Edit2 className="h-3.5 w-3.5" />
                  <span>Modifier</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewInvoice(null)}
                  aria-label="Fermer l'aperçu"
                  className="rounded-md p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Document Preview */}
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
                    <div className="text-2xl font-bold tracking-wide">FACTURE</div>
                    <div className="mt-0.5 font-mono text-sm text-blue-300">
                      {previewInvoice.invoiceNumber}
                    </div>
                    <div className="mt-1 text-xs text-slate-300">
                      Statut : {previewInvoice.status}
                      {previewInvoice.sourceQuoteNumber
                        ? ` · Devis ${previewInvoice.sourceQuoteNumber}`
                        : ''}
                    </div>
                  </div>
                </div>

                {/* Recipient & Dates */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                  <div className="rounded-lg bg-slate-50 p-4 sm:col-span-7 dark:bg-slate-900">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Facturé à
                    </p>
                    <p className="mt-1.5 text-sm font-bold text-slate-900 dark:text-white">
                      {previewInvoice.clientName}
                    </p>
                    {previewInvoice.clientContact && (
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                        À l’attention de : {previewInvoice.clientContact}
                      </p>
                    )}
                    {previewInvoice.clientAddress && (
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                        {previewInvoice.clientAddress}
                      </p>
                    )}
                    {previewInvoice.clientEmail && (
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                        {previewInvoice.clientEmail}
                      </p>
                    )}
                    {previewInvoice.clientVatNumber && (
                      <p className="mt-1 font-mono text-xs font-semibold text-slate-700 dark:text-slate-200">
                        N° TVA : {previewInvoice.clientVatNumber}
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
                          {formatDateFr(previewInvoice.issueDate)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500 dark:text-slate-400">Échéance</span>
                        <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                          {formatDateFr(previewInvoice.dueDate)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500 dark:text-slate-400">Régime TVA</span>
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {previewInvoice.vatStatus}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500 dark:text-slate-400">Paiement</span>
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {previewInvoice.paymentMethod}
                        </span>
                      </div>
                      {previewInvoice.status === 'Payée' && previewInvoice.paidDate && (
                        <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                          <span>Payée le</span>
                          <span className="font-semibold tabular-nums">
                            {formatDateFr(previewInvoice.paidDate)}
                          </span>
                        </div>
                      )}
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
                      {previewInvoice.items.map((item) => (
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

                {/* Legal VAT Mention + Terms + Totals */}
                <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-12">
                  <div className="space-y-3 text-xs sm:col-span-6">
                    {previewInvoice.vatStatus !== 'TVA applicable' &&
                      previewInvoice.vatExemptionNote && (
                        <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3 dark:border-blue-900/60 dark:bg-blue-950/30">
                          <p className="text-[11px] font-bold uppercase tracking-wide text-blue-800 dark:text-blue-300">
                            Mention TVA · {previewInvoice.vatStatus}
                          </p>
                          <p className="mt-1 text-xs text-blue-900 dark:text-blue-200">
                            {previewInvoice.vatExemptionNote}
                          </p>
                        </div>
                      )}
                    {previewInvoice.paymentTerms && (
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-white">
                          Conditions de règlement
                        </p>
                        <p className="mt-0.5 leading-relaxed text-slate-600 dark:text-slate-400">
                          {previewInvoice.paymentTerms}
                        </p>
                      </div>
                    )}
                    {previewInvoice.notes && (
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-white">
                          Notes & mentions
                        </p>
                        <p className="mt-0.5 whitespace-pre-line leading-relaxed text-slate-600 dark:text-slate-400">
                          {previewInvoice.notes}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="sm:col-span-6">
                    <div className="rounded-lg bg-slate-50 p-3.5 text-xs dark:bg-slate-900">
                      <div className="flex justify-between py-1">
                        <span className="text-slate-600 dark:text-slate-400">Sous-total HT</span>
                        <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
                          {formatEuroPrecise(previewInvoice.subtotalHT)}
                        </span>
                      </div>
                      {previewInvoice.discountRate > 0 && (
                        <>
                          <div className="flex justify-between py-1">
                            <span className="text-slate-600 dark:text-slate-400">
                              Remise ({previewInvoice.discountRate}%)
                            </span>
                            <span className="tabular-nums text-rose-600 dark:text-rose-400">
                              - {formatEuroPrecise(previewInvoice.discountAmount)}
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
                          {previewInvoice.vatStatus === 'TVA applicable'
                            ? `TVA (${previewInvoice.taxRate}%)`
                            : `TVA (${previewInvoice.vatStatus})`}
                        </span>
                        <span className="tabular-nums text-slate-900 dark:text-white">
                          {formatEuroPrecise(previewInvoice.taxAmount)}
                        </span>
                      </div>
                      {(previewInvoice.amountPaid ?? 0) > 0 &&
                        (previewInvoice.remainingBalance ?? 0) > 0.009 && (
                          <div className="flex justify-between py-1 text-emerald-700 dark:text-emerald-400">
                            <span>Déjà versé</span>
                            <span className="font-semibold tabular-nums">
                              - {formatEuroPrecise(previewInvoice.amountPaid ?? 0)}
                            </span>
                          </div>
                        )}
                      <div
                        className={`mt-2 flex items-center justify-between rounded-md px-3 py-2 text-sm font-bold text-white ${
                          previewInvoice.status === 'Payée' ? 'bg-emerald-600' : 'bg-[#2563EB]'
                        }`}
                      >
                        <span>
                          {previewInvoice.status === 'Payée'
                            ? 'Total payé TTC'
                            : (previewInvoice.amountPaid ?? 0) > 0
                              ? 'Solde restant dû'
                              : 'Net à payer TTC'}
                        </span>
                        <span className="tabular-nums">
                          {formatEuroPrecise(
                            (previewInvoice.amountPaid ?? 0) > 0 &&
                              (previewInvoice.remainingBalance ?? 0) > 0.009
                              ? previewInvoice.remainingBalance ?? 0
                              : previewInvoice.totalTTC
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Linked Payment History */}
                {(() => {
                  const invPayments = payments.filter((p) => p.invoiceId === previewInvoice.id);
                  if (invPayments.length === 0) return null;
                  return (
                    <div className="mt-6 border-t border-slate-200 pt-5 dark:border-slate-800">
                      <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        Historique des règlements ({invPayments.length})
                      </p>
                      <div className="space-y-1.5">
                        {invPayments.map((p) => (
                          <div
                            key={p.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-50/60 px-3 py-2 text-xs dark:bg-emerald-950/20"
                          >
                            <div className="flex flex-wrap items-center gap-2.5">
                              <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                                {p.receiptNumber}
                              </span>
                              <span className="text-slate-600 dark:text-slate-300">
                                {formatDateFr(p.date)} · {p.method}
                              </span>
                              {p.reference && (
                                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                  {p.reference}
                                </span>
                              )}
                            </div>
                            <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                              + {formatEuroPrecise(p.amount)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Quick Status Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="flex flex-wrap items-center gap-2">
                {previewInvoice.status !== 'Payée' && previewInvoice.status !== 'Annulée' && (
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewInvoice(null);
                      navigate(`/paiements?q=${encodeURIComponent(previewInvoice.invoiceNumber)}`);
                    }}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <CreditCard className="h-3.5 w-3.5" />
                    <span>Gérer les paiements</span>
                  </button>
                )}
                {previewInvoice.status === 'Brouillon' && (
                  <button
                    type="button"
                    disabled={statusUpdatingId === previewInvoice.id}
                    onClick={() => void handleQuickStatusUpdate(previewInvoice, 'Émise')}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100 disabled:opacity-50 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-950"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Émettre la facture</span>
                  </button>
                )}
                {previewInvoice.status !== 'Payée' && previewInvoice.status !== 'Annulée' && (
                  <button
                    type="button"
                    disabled={statusUpdatingId === previewInvoice.id}
                    onClick={() => void handleQuickStatusUpdate(previewInvoice, 'Payée')}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Marquer payée</span>
                  </button>
                )}
                {previewInvoice.status === 'Émise' && (
                  <button
                    type="button"
                    disabled={statusUpdatingId === previewInvoice.id}
                    onClick={() => void handleQuickStatusUpdate(previewInvoice, 'En retard')}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-950"
                  >
                    <AlertCircle className="h-3.5 w-3.5" />
                    <span>Signaler en retard</span>
                  </button>
                )}
                {previewInvoice.status !== 'Annulée' && previewInvoice.status !== 'Payée' && (
                  <button
                    type="button"
                    disabled={statusUpdatingId === previewInvoice.id}
                    onClick={() => void handleQuickStatusUpdate(previewInvoice, 'Annulée')}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                  >
                    <Ban className="h-3.5 w-3.5" />
                    <span>Annuler</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setDeleteTarget(previewInvoice)}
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
        title="Supprimer cette facture ?"
        description={
          deleteTarget
            ? `Êtes-vous sûr de vouloir supprimer définitivement la facture ${deleteTarget.invoiceNumber} pour ${deleteTarget.clientName} ? Cette action est irréversible.`
            : ''
        }
        loading={deleting}
        onCancel={() => !deleting && setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
