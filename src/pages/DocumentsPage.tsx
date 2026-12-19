import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, DragEvent, FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Download,
  ExternalLink,
  Eye,
  FileArchive,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  LayoutGrid,
  Link2,
  List,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Pagination } from '../components/ui/Pagination';
import { SkeletonBlock, TableSkeleton } from '../components/ui/Skeleton';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { api, ApiError } from '../services/api';
import type {
  Client,
  DocumentCategory,
  DocumentItem,
  DocumentsResponse,
  Invoice,
  Quote,
} from '../types';
import { formatCurrency, formatDateFr } from '../utils/format';
import { exportInvoicePdf } from '../utils/invoicePdf';
import { exportQuotePdf } from '../utils/quotePdf';

const CATEGORIES: DocumentCategory[] = ['Contrat', 'Devis', 'Facture', 'Fichier client'];
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ACCEPTED_EXTENSIONS = '.pdf,.png,.jpg,.jpeg,.webp,.txt,.csv,.doc,.docx,.xls,.xlsx,.pptx,.zip';
const PAGE_SIZE = 12;

type ActiveTab = 'files' | 'folders' | 'generated';
type ViewMode = 'grid' | 'list';

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 o';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace('.', ',')} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace('.', ',')} Mo`;
}

function getFileVisual(mimeType: string, fileName: string) {
  const lowerMime = mimeType.toLowerCase();
  const lowerName = fileName.toLowerCase();
  if (lowerMime === 'application/pdf' || lowerName.endsWith('.pdf')) {
    return {
      icon: FileText,
      label: 'PDF',
      className: 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400',
    };
  }
  if (lowerMime.startsWith('image/')) {
    return {
      icon: ImageIcon,
      label: 'Image',
      className: 'bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400',
    };
  }
  if (
    lowerMime.includes('sheet') ||
    lowerMime.includes('excel') ||
    lowerMime.includes('csv') ||
    lowerName.endsWith('.xlsx') ||
    lowerName.endsWith('.xls') ||
    lowerName.endsWith('.csv')
  ) {
    return {
      icon: FileSpreadsheet,
      label: 'Tableur',
      className: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400',
    };
  }
  if (lowerMime.includes('zip') || lowerName.endsWith('.zip')) {
    return {
      icon: FileArchive,
      label: 'Archive',
      className: 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400',
    };
  }
  return {
    icon: FileCheck2,
    label: 'Doc',
    className: 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400',
  };
}

function getCategoryColorClass(category: DocumentCategory): string {
  switch (category) {
    case 'Contrat':
      return 'text-indigo-700 dark:text-indigo-300';
    case 'Devis':
      return 'text-blue-700 dark:text-blue-400';
    case 'Facture':
      return 'text-emerald-700 dark:text-emerald-400';
    default:
      return 'text-slate-600 dark:text-slate-300';
  }
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const commaIdx = reader.result.indexOf(',');
        resolve(commaIdx >= 0 ? reader.result.slice(commaIdx + 1) : reader.result);
      } else {
        reject(new Error('Impossible de lire le fichier sélectionné.'));
      }
    };
    reader.onerror = () => reject(new Error('Erreur de lecture du fichier.'));
    reader.readAsDataURL(file);
  });
}

interface DocFormState {
  name: string;
  category: DocumentCategory;
  clientId: string;
  linkedEntityType: '' | 'quote' | 'invoice';
  linkedEntityId: string;
  tagsInput: string;
  notes: string;
}

function defaultForm(overrides?: Partial<DocFormState>): DocFormState {
  return {
    name: '',
    category: 'Contrat',
    clientId: '',
    linkedEntityType: '',
    linkedEntityId: '',
    tagsInput: '',
    notes: '',
    ...overrides,
  };
}

export function DocumentsPage() {
  const { settings } = useAuth();
  const { density } = useTheme();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [data, setData] = useState<DocumentsResponse | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('files');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [searchQuery, setSearchQuery] = useState(() => searchParams.get('q') || '');
  const [categoryFilter, setCategoryFilter] = useState<'all' | DocumentCategory>('all');
  const [clientFilter, setClientFilter] = useState<string>('all');
  const [page, setPage] = useState(1);

  // Drag & drop state
  const [isDraggingOverPage, setIsDraggingOverPage] = useState(false);

  // Upload / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<DocumentItem | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [form, setForm] = useState<DocFormState>(() => defaultForm());
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Preview modal state
  const [previewDoc, setPreviewDoc] = useState<DocumentItem | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Delete dialog state
  const [deleteTarget, setDeleteTarget] = useState<DocumentItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Sync ?q= from global search
  useEffect(() => {
    const q = searchParams.get('q');
    if (q !== null) {
      setSearchQuery(q);
      setActiveTab('files');
      setPage(1);
    }
  }, [searchParams]);

  const loadAll = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [docsRes, clientsRes, quotesRes, invoicesRes] = await Promise.all([
        api.getDocuments(),
        api.getClients(),
        api.getQuotes(),
        api.getInvoices(),
      ]);
      setData(docsRes);
      setClients(clientsRes.items);
      setQuotes(quotesRes.items);
      setInvoices(invoicesRes.items);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Impossible de charger l’espace de stockage.';
      setError(msg);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  // Clean up preview blob URL on close / unmount
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const closePreview = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setPreviewText(null);
    setPreviewDoc(null);
  };

  const openPreview = async (doc: DocumentItem) => {
    if (!doc.previewable) {
      await handleDownload(doc);
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setPreviewText(null);
    setPreviewDoc(doc);
    setPreviewLoading(true);
    try {
      const blob = await api.fetchDocumentBlob(doc.id, true);
      if (doc.mimeType === 'text/plain') {
        const text = await blob.text();
        setPreviewText(text);
      } else {
        const url = URL.createObjectURL(blob);
        setPreviewUrl(url);
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Aperçu impossible.';
      showToast(msg, 'error');
      setPreviewDoc(null);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDownload = async (doc: DocumentItem) => {
    try {
      const blob = await api.fetchDocumentBlob(doc.id, false);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = doc.originalFileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      showToast(`Téléchargement de « ${doc.originalFileName} » lancé.`, 'success');
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Téléchargement impossible.';
      showToast(msg, 'error');
    }
  };

  const openUploadModal = (overrides?: Partial<DocFormState>, preselectedFile?: File) => {
    setEditingDoc(null);
    setSelectedFile(preselectedFile || null);
    const baseName = preselectedFile
      ? preselectedFile.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim()
      : '';
    setForm(defaultForm({ name: baseName, ...overrides }));
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (doc: DocumentItem) => {
    setEditingDoc(doc);
    setSelectedFile(null);
    setForm({
      name: doc.name,
      category: doc.category,
      clientId: doc.clientId,
      linkedEntityType: doc.linkedEntityType,
      linkedEntityId: doc.linkedEntityId,
      tagsInput: doc.tags.join(', '),
      notes: doc.notes,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleFileSelection = (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      setFormError('Ce fichier dépasse la limite maximale de 10 Mo.');
      return;
    }
    if (file.size === 0) {
      setFormError('Le fichier sélectionné est vide.');
      return;
    }
    setFormError(null);
    setSelectedFile(file);
    if (!form.name.trim()) {
      const suggested = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      setForm((prev) => ({ ...prev, name: suggested }));
    }
  };

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    handleFileSelection(e.target.files?.[0]);
    e.target.value = '';
  };

  const handleDropZoneDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingOverPage(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      showToast('Le fichier dépasse la taille maximale autorisée (10 Mo).', 'error');
      return;
    }
    openUploadModal(
      {
        clientId: clientFilter !== 'all' ? clientFilter : '',
        category: categoryFilter !== 'all' ? categoryFilter : 'Fichier client',
      },
      file
    );
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const name = form.name.trim();
    if (name.length < 2) {
      setFormError('Veuillez saisir un nom de document (2 caractères minimum).');
      return;
    }
    if (!editingDoc && !selectedFile) {
      setFormError('Veuillez sélectionner un fichier à importer.');
      return;
    }

    const tags = form.tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 8);

    const linkedEntityType = form.linkedEntityId ? form.linkedEntityType : '';
    const linkedEntityId = linkedEntityType ? form.linkedEntityId : '';

    setSaving(true);
    try {
      if (editingDoc) {
        await api.updateDocument(editingDoc.id, {
          name,
          category: form.category,
          clientId: form.clientId,
          linkedEntityType,
          linkedEntityId,
          tags,
          notes: form.notes.trim(),
        });
        showToast('Informations du document mises à jour.', 'success');
      } else if (selectedFile) {
        const contentBase64 = await readFileAsBase64(selectedFile);
        await api.uploadDocument({
          name,
          category: form.category,
          clientId: form.clientId,
          linkedEntityType,
          linkedEntityId,
          tags,
          notes: form.notes.trim(),
          fileName: selectedFile.name,
          mimeType: selectedFile.type || 'application/octet-stream',
          contentBase64,
        });
        showToast('Fichier enregistré dans votre espace de stockage.', 'success');
      }
      setModalOpen(false);
      await loadAll(true);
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
      await api.deleteDocument(deleteTarget.id);
      showToast('Document supprimé définitivement.', 'success');
      setDeleteTarget(null);
      await loadAll(true);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Suppression impossible.';
      showToast(msg, 'error');
    } finally {
      setDeleting(false);
    }
  };

  const filteredItems = useMemo(() => {
    const items = data?.items || [];
    const q = searchQuery.trim().toLowerCase();
    return items.filter((doc) => {
      if (categoryFilter !== 'all' && doc.category !== categoryFilter) return false;
      if (clientFilter !== 'all' && doc.clientId !== clientFilter) return false;
      if (q) {
        const hay = `${doc.name} ${doc.originalFileName} ${doc.clientName} ${doc.category} ${doc.linkedEntityLabel} ${doc.tags.join(' ')} ${doc.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, searchQuery, categoryFilter, clientFilter]);

  const paginatedItems = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filteredItems.slice(start, start + PAGE_SIZE);
  }, [filteredItems, page]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, categoryFilter, clientFilter]);

  const availableQuotesForForm = useMemo(
    () => (form.clientId ? quotes.filter((q) => q.clientId === form.clientId) : quotes),
    [quotes, form.clientId]
  );

  const availableInvoicesForForm = useMemo(
    () => (form.clientId ? invoices.filter((i) => i.clientId === form.clientId) : invoices),
    [invoices, form.clientId]
  );

  const clearSearch = () => {
    setSearchQuery('');
    if (searchParams.has('q')) {
      const next = new URLSearchParams(searchParams);
      next.delete('q');
      setSearchParams(next, { replace: true });
    }
  };

  const openClientFolder = (clientId: string) => {
    setClientFilter(clientId);
    setCategoryFilter('all');
    setActiveTab('files');
  };

  const summary = data?.summary;
  const usagePct = summary
    ? Math.min(100, Math.round((summary.totalBytes / summary.quotaBytes) * 1000) / 10)
    : 0;
  const cellPad = density === 'compact' ? 'py-2.5 px-4' : 'py-3.5 px-5';

  const generatedDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list: {
      kind: 'quote' | 'invoice';
      id: string;
      number: string;
      clientId: string;
      clientName: string;
      date: string;
      totalTTC: number;
      status: string;
      rawQuote?: Quote;
      rawInvoice?: Invoice;
    }[] = [
      ...quotes.map((qu) => ({
        kind: 'quote' as const,
        id: qu.id,
        number: qu.quoteNumber,
        clientId: qu.clientId,
        clientName: qu.clientName,
        date: qu.issueDate,
        totalTTC: qu.totalTTC,
        status: qu.status,
        rawQuote: qu,
      })),
      ...invoices.map((inv) => ({
        kind: 'invoice' as const,
        id: inv.id,
        number: inv.invoiceNumber,
        clientId: inv.clientId,
        clientName: inv.clientName,
        date: inv.issueDate,
        totalTTC: inv.totalTTC,
        status: inv.status,
        rawInvoice: inv,
      })),
    ].sort((a, b) => b.date.localeCompare(a.date));

    return list.filter((item) => {
      if (clientFilter !== 'all' && item.clientId !== clientFilter) return false;
      if (q && !`${item.number} ${item.clientName} ${item.status}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [quotes, invoices, searchQuery, clientFilter]);

  return (
    <div
      className="space-y-6"
      onDragOver={(e) => {
        e.preventDefault();
        if (!modalOpen) setIsDraggingOverPage(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingOverPage(false);
      }}
      onDrop={handleDropZoneDrop}
    >
      {/* Drag overlay */}
      {isDraggingOverPage && !modalOpen && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-slate-950/45 backdrop-blur-[2px]">
          <div className="rounded-2xl border-2 border-dashed border-[#2563EB] bg-white px-10 py-8 text-center shadow-2xl dark:bg-slate-900">
            <Upload className="mx-auto h-10 w-10 text-[#2563EB]" />
            <p className="mt-3 text-base font-semibold text-slate-900 dark:text-white">
              Déposez votre fichier pour l’archiver
            </p>
            <p className="mt-1 text-xs text-slate-500">
              PDF, images, Office, TXT, CSV ou ZIP (max. 10 Mo)
            </p>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Centralisez, classez et retrouvez vos contrats signés, devis, factures archivées et fichiers clients en toute sécurité.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAll(true)}
            disabled={refreshing}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Actualiser</span>
          </button>

          <button
            type="button"
            onClick={() =>
              openUploadModal({
                category: categoryFilter !== 'all' ? categoryFilter : 'Contrat',
                clientId: clientFilter !== 'all' ? clientFilter : '',
              })
            }
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#2563EB] px-4 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#1D4ED8]"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Importer un fichier</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadAll(false)}
            className="shrink-0 whitespace-nowrap font-semibold underline"
          >
            Réessayer
          </button>
        </div>
      )}

      {/* Storage KPI Cards */}
      {loading && !data ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <SkeletonBlock className="h-4 w-28" />
              <SkeletonBlock className="mt-4 h-8 w-24" />
              <SkeletonBlock className="mt-3 h-2 w-full" />
            </div>
          ))}
        </div>
      ) : summary ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Espace utilisé
              </p>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
                <HardDrive className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-3 text-2xl font-bold tabular-nums tracking-tight text-slate-900 dark:text-white">
              {formatFileSize(summary.totalBytes)}
            </p>
            <div className="mt-3">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-[#2563EB] transition-all"
                  style={{ width: `${Math.max(usagePct, summary.totalFiles > 0 ? 3 : 0)}%` }}
                />
              </div>
              <p className="mt-1.5 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                {summary.totalFiles} fichier{summary.totalFiles > 1 ? 's' : ''} · quota {formatFileSize(summary.quotaBytes)}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setActiveTab('files');
              setCategoryFilter('Contrat');
            }}
            className="rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-700"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Contrats
              </p>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                <FileCheck2 className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-3 text-2xl font-bold tabular-nums tracking-tight text-slate-900 dark:text-white">
              {summary.categories.Contrat}
            </p>
            <p className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">
              Contrats cadres & avenants archivés
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('files');
              setCategoryFilter('Devis');
            }}
            className="rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-700"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Devis & Factures
              </p>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                <Receipt className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-3 text-2xl font-bold tabular-nums tracking-tight text-slate-900 dark:text-white">
              {summary.categories.Devis + summary.categories.Facture}
            </p>
            <p className="mt-2.5 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              {summary.categories.Devis} devis · {summary.categories.Facture} facture
              {summary.categories.Facture > 1 ? 's' : ''}
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('files');
              setCategoryFilter('Fichier client');
            }}
            className="rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-700"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Fichiers clients
              </p>
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                <FolderOpen className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-3 text-2xl font-bold tabular-nums tracking-tight text-slate-900 dark:text-white">
              {summary.categories['Fichier client']}
            </p>
            <p className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">
              Briefs, chartes, visuels & livrables
            </p>
          </button>
        </div>
      ) : null}

      {/* Navigation Tabs + Filters Bar */}
      <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-3.5 xl:flex-row xl:items-center xl:justify-between dark:border-slate-800">
          {/* Tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('files')}
              className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors ${
                activeTab === 'files'
                  ? 'bg-[#0B1221] text-white dark:bg-[#2563EB]'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Tous les fichiers</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('folders')}
              className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors ${
                activeTab === 'folders'
                  ? 'bg-[#0B1221] text-white dark:bg-[#2563EB]'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Folder className="h-3.5 w-3.5" />
              <span>Dossiers clients ({data?.clientFolders.length ?? 0})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('generated')}
              className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors ${
                activeTab === 'generated'
                  ? 'bg-[#0B1221] text-white dark:bg-[#2563EB]'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>Devis & Factures générés ({quotes.length + invoices.length})</span>
            </button>
          </div>

          {/* Search & Client Filter */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher un document, tag..."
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

            {activeTab !== 'folders' && (
              <select
                aria-label="Filtrer par client"
                value={clientFilter}
                onChange={(e) => setClientFilter(e.target.value)}
                className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="all">Tous les clients</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.companyName}
                  </option>
                ))}
              </select>
            )}

            {activeTab === 'files' && (
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  aria-label="Vue grille"
                  className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
                    viewMode === 'grid'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  aria-label="Vue liste"
                  className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
                    viewMode === 'list'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                  }`}
                >
                  <List className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Category sub-filter bar for Files tab */}
        {activeTab === 'files' && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/50 px-5 py-2.5 dark:border-slate-800/80 dark:bg-slate-800/20">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['all', ...CATEGORIES] as const).map((cat) => {
                const count =
                  cat === 'all'
                    ? summary?.totalFiles ?? 0
                    : summary?.categories[cat] ?? 0;
                const active = categoryFilter === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`h-7 shrink-0 whitespace-nowrap rounded-md px-2.5 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[#2563EB] text-white'
                        : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {cat === 'all' ? 'Toutes catégories' : cat}{' '}
                    <span className={active ? 'text-blue-100' : 'text-slate-400'}>
                      ({count})
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="hidden text-[11px] text-slate-500 md:block dark:text-slate-400">
              Glissez-déposez un fichier n’importe où sur la page pour l’ajouter
            </p>
          </div>
        )}

        {/* TAB 1: ALL FILES */}
        {activeTab === 'files' && (
          <>
            {loading && !data ? (
              <TableSkeleton rows={5} cols={6} />
            ) : filteredItems.length === 0 ? (
              <div className="px-6 py-16 text-center">
                <FolderOpen className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-700" />
                <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-300">
                  Aucun document trouvé
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Importez un contrat, un devis signé, une facture ou un fichier client.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    openUploadModal({
                      category: categoryFilter !== 'all' ? categoryFilter : 'Contrat',
                      clientId: clientFilter !== 'all' ? clientFilter : '',
                    })
                  }
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Importer un fichier</span>
                </button>
              </div>
            ) : viewMode === 'grid' ? (
              <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
                {paginatedItems.map((doc) => {
                  const visual = getFileVisual(doc.mimeType, doc.originalFileName);
                  const FileIcon = visual.icon;
                  return (
                    <article
                      key={doc.id}
                      className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-blue-700"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${visual.className}`}
                        >
                          <FileIcon className="h-5 w-5" />
                        </div>
                        <span
                          className={`text-[11px] font-semibold ${getCategoryColorClass(doc.category)}`}
                        >
                          {doc.category}
                        </span>
                      </div>

                      <div className="mt-3 flex-1">
                        <h3 className="line-clamp-2 text-sm font-semibold text-slate-900 dark:text-white">
                          {doc.name}
                        </h3>
                        <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
                          {doc.clientName || 'Document interne'}
                          {doc.linkedEntityLabel ? ` · ${doc.linkedEntityLabel}` : ''}
                        </p>
                        <p className="mt-1 text-[11px] tabular-nums text-slate-400">
                          {visual.label} · {formatFileSize(doc.sizeBytes)} ·{' '}
                          {formatDateFr(doc.createdAt.slice(0, 10))}
                        </p>

                        {doc.tags.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {doc.tags.slice(0, 3).map((tag) => (
                              <span
                                key={tag}
                                className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                        <div className="flex items-center gap-1">
                          {doc.previewable && (
                            <button
                              type="button"
                              onClick={() => void openPreview(doc)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                              title="Aperçu"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>Aperçu</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDownload(doc)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-blue-50 hover:text-[#2563EB] dark:text-slate-400 dark:hover:bg-slate-800"
                            title="Télécharger"
                            aria-label="Télécharger"
                          >
                            <Download className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(doc)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                            title="Modifier les informations"
                            aria-label="Modifier"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(doc)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                            title="Supprimer"
                            aria-label="Supprimer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                      <th className="px-5 py-3">Document</th>
                      <th className="px-5 py-3">Catégorie</th>
                      <th className="px-5 py-3">Client / Réf.</th>
                      <th className="px-5 py-3">Taille</th>
                      <th className="px-5 py-3">Ajouté le</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {paginatedItems.map((doc) => {
                      const visual = getFileVisual(doc.mimeType, doc.originalFileName);
                      const FileIcon = visual.icon;
                      return (
                        <tr
                          key={doc.id}
                          className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                        >
                          <td className={`${cellPad} min-w-[240px]`}>
                            <div className="flex items-center gap-3">
                              <div
                                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${visual.className}`}
                              >
                                <FileIcon className="h-4 w-4" />
                              </div>
                              <div className="min-w-0">
                                <p className="truncate font-medium text-slate-900 dark:text-white">
                                  {doc.name}
                                </p>
                                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                                  {doc.originalFileName}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td
                            className={`${cellPad} whitespace-nowrap text-xs font-semibold ${getCategoryColorClass(doc.category)}`}
                          >
                            {doc.category}
                          </td>
                          <td className={`${cellPad} whitespace-nowrap text-xs text-slate-700 dark:text-slate-300`}>
                            {doc.clientName || '—'}
                            {doc.linkedEntityLabel && (
                              <span className="ml-1.5 text-slate-400">
                                ({doc.linkedEntityLabel})
                              </span>
                            )}
                          </td>
                          <td className={`${cellPad} whitespace-nowrap text-xs tabular-nums text-slate-600 dark:text-slate-400`}>
                            {formatFileSize(doc.sizeBytes)}
                          </td>
                          <td className={`${cellPad} whitespace-nowrap text-xs tabular-nums text-slate-600 dark:text-slate-400`}>
                            {formatDateFr(doc.createdAt.slice(0, 10))}
                          </td>
                          <td className={`${cellPad} whitespace-nowrap text-right`}>
                            <div className="inline-flex items-center gap-1">
                              {doc.previewable && (
                                <button
                                  type="button"
                                  onClick={() => void openPreview(doc)}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                                  title="Aperçu"
                                  aria-label="Aperçu"
                                >
                                  <Eye className="h-4 w-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => void handleDownload(doc)}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-blue-50 hover:text-[#2563EB] dark:text-slate-400 dark:hover:bg-slate-800"
                                title="Télécharger"
                                aria-label="Télécharger"
                              >
                                <Download className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(doc)}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                                title="Modifier"
                                aria-label="Modifier"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(doc)}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                                title="Supprimer"
                                aria-label="Supprimer"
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
            )}

            {filteredItems.length > 0 && (
              <Pagination
                page={page}
                pageSize={PAGE_SIZE}
                totalItems={filteredItems.length}
                onPageChange={setPage}
              />
            )}
          </>
        )}

        {/* TAB 2: CLIENT FOLDERS */}
        {activeTab === 'folders' && (
          <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
            {(data?.clientFolders || [])
              .filter((folder) => {
                const q = searchQuery.trim().toLowerCase();
                if (!q) return true;
                return `${folder.companyName} ${folder.contactName}`.toLowerCase().includes(q);
              })
              .map((folder) => (
                <div
                  key={folder.clientId}
                  className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-blue-700"
                >
                  <button
                    type="button"
                    onClick={() => openClientFolder(folder.clientId)}
                    className="flex items-start gap-3 text-left"
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[#2563EB] dark:bg-blue-950/60 dark:text-blue-400">
                      {folder.filesCount > 0 ? (
                        <FolderOpen className="h-5 w-5" />
                      ) : (
                        <Folder className="h-5 w-5" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {folder.companyName}
                      </h3>
                      <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                        {folder.contactName}
                      </p>
                    </div>
                  </button>

                  <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 pt-3 text-[11px] tabular-nums text-slate-600 dark:border-slate-800 dark:text-slate-400">
                    <span>
                      <strong className="text-slate-900 dark:text-white">
                        {folder.filesCount}
                      </strong>{' '}
                      fichier{folder.filesCount > 1 ? 's' : ''}
                    </span>
                    <span>{formatFileSize(folder.totalBytes)}</span>
                    <span>{folder.quotesCount} devis</span>
                    <span>{folder.invoicesCount} fact.</span>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => openClientFolder(folder.clientId)}
                      className="text-xs font-semibold text-[#2563EB] hover:underline dark:text-blue-400"
                    >
                      Ouvrir le dossier
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openUploadModal({
                          clientId: folder.clientId,
                          category: 'Fichier client',
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Ajouter</span>
                    </button>
                  </div>
                </div>
              ))}
          </div>
        )}

        {/* TAB 3: GENERATED QUOTES & INVOICES */}
        {activeTab === 'generated' && (
          <div className="overflow-x-auto">
            {generatedDocs.length === 0 ? (
              <div className="px-6 py-12 text-center text-sm text-slate-500">
                Aucun devis ou facture correspondant aux filtres.
              </div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                    <th className="px-5 py-3">Numéro</th>
                    <th className="px-5 py-3">Type</th>
                    <th className="px-5 py-3">Client</th>
                    <th className="px-5 py-3">Émission</th>
                    <th className="px-5 py-3">Statut</th>
                    <th className="px-5 py-3 text-right">Total TTC</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {generatedDocs.map((item) => (
                    <tr
                      key={`${item.kind}-${item.id}`}
                      className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                    >
                      <td className={`${cellPad} whitespace-nowrap font-mono text-xs font-semibold text-slate-900 dark:text-white`}>
                        {item.number}
                      </td>
                      <td className={`${cellPad} whitespace-nowrap text-xs font-medium`}>
                        <span
                          className={
                            item.kind === 'quote'
                              ? 'text-blue-700 dark:text-blue-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }
                        >
                          {item.kind === 'quote' ? 'Devis' : 'Facture'}
                        </span>
                      </td>
                      <td className={`${cellPad} whitespace-nowrap text-xs text-slate-700 dark:text-slate-300`}>
                        {item.clientName}
                      </td>
                      <td className={`${cellPad} whitespace-nowrap text-xs tabular-nums text-slate-600 dark:text-slate-400`}>
                        {formatDateFr(item.date)}
                      </td>
                      <td className={`${cellPad} whitespace-nowrap text-xs text-slate-600 dark:text-slate-300`}>
                        {item.status}
                      </td>
                      <td className={`${cellPad} whitespace-nowrap text-right text-xs font-semibold tabular-nums text-slate-900 dark:text-white`}>
                        {formatCurrency(item.totalTTC)}
                      </td>
                      <td className={`${cellPad} whitespace-nowrap text-right`}>
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              if (item.kind === 'quote' && item.rawQuote) {
                                exportQuotePdf(item.rawQuote, settings);
                              } else if (item.kind === 'invoice' && item.rawInvoice) {
                                exportInvoicePdf(item.rawInvoice, settings);
                              }
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>PDF</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              openUploadModal({
                                name: `${item.kind === 'quote' ? 'Devis signé' : 'Facture archivée'} ${item.number}`,
                                category: item.kind === 'quote' ? 'Devis' : 'Facture',
                                clientId: item.clientId,
                                linkedEntityType: item.kind,
                                linkedEntityId: item.id,
                              })
                            }
                            className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[#2563EB] hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
                            title="Importer une copie signée ou archivée"
                          >
                            <Upload className="h-3.5 w-3.5" />
                            <span>Archiver</span>
                          </button>
                          <Link
                            to={
                              item.kind === 'quote'
                                ? `/devis?q=${encodeURIComponent(item.number)}`
                                : `/facturation?q=${encodeURIComponent(item.number)}`
                            }
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
                            title="Ouvrir dans le module"
                            aria-label="Ouvrir dans le module"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>

      {/* Upload / Edit Modal */}
      {modalOpen && (
        <div
          className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="doc-modal-title"
          onClick={() => !saving && setModalOpen(false)}
        >
          <div
            className="animate-scale-in max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <h3
                id="doc-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-white"
              >
                {editingDoc ? 'Modifier les informations' : 'Importer un document'}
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
              {formError && (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                  {formError}
                </p>
              )}

              {!editingDoc && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Fichier *
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={ACCEPTED_EXTENSIONS}
                    onChange={handleFileInputChange}
                    className="hidden"
                  />
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleFileSelection(e.dataTransfer.files?.[0]);
                    }}
                    className="cursor-pointer rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/70 px-4 py-6 text-center transition-colors hover:border-[#2563EB] hover:bg-blue-50/40 dark:border-slate-700 dark:bg-slate-800/40 dark:hover:border-blue-500"
                  >
                    <Upload className="mx-auto h-6 w-6 text-slate-400" />
                    {selectedFile ? (
                      <div className="mt-2">
                        <p className="text-xs font-semibold text-slate-900 dark:text-white">
                          {selectedFile.name}
                        </p>
                        <p className="mt-0.5 text-[11px] tabular-nums text-slate-500">
                          {formatFileSize(selectedFile.size)} — cliquez pour remplacer
                        </p>
                      </div>
                    ) : (
                      <div className="mt-2">
                        <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                          Cliquez ou glissez un fichier ici
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          PDF, PNG, JPG, WebP, Office, TXT, CSV, ZIP · max. 10 Mo
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Titre du document *
                </label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="Ex. Contrat annuel signé — Maison Verrière"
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
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        category: e.target.value as DocumentCategory,
                      }))
                    }
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Client associé
                  </label>
                  <select
                    value={form.clientId}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        clientId: e.target.value,
                        linkedEntityId: '',
                      }))
                    }
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="">Document interne / non rattaché</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.companyName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Lier à un élément existant
                  </label>
                  <select
                    value={form.linkedEntityType}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        linkedEntityType: e.target.value as '' | 'quote' | 'invoice',
                        linkedEntityId: '',
                      }))
                    }
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="">Aucun lien</option>
                    <option value="quote">Devis</option>
                    <option value="invoice">Facture</option>
                  </select>
                </div>

                {form.linkedEntityType && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      {form.linkedEntityType === 'quote' ? 'Devis concerné' : 'Facture concernée'}
                    </label>
                    <select
                      value={form.linkedEntityId}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, linkedEntityId: e.target.value }))
                      }
                      className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    >
                      <option value="">Sélectionner...</option>
                      {form.linkedEntityType === 'quote'
                        ? availableQuotesForForm.map((qu) => (
                            <option key={qu.id} value={qu.id}>
                              {qu.quoteNumber} — {qu.clientName}
                            </option>
                          ))
                        : availableInvoicesForForm.map((inv) => (
                            <option key={inv.id} value={inv.id}>
                              {inv.invoiceNumber} — {inv.clientName}
                            </option>
                          ))}
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Étiquettes (séparées par des virgules)
                </label>
                <input
                  type="text"
                  value={form.tagsInput}
                  onChange={(e) => setForm((prev) => ({ ...prev, tagsInput: e.target.value }))}
                  placeholder="Ex. Signé, 2026, SEO"
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
                  placeholder="Contexte, version, signataire..."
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
                    : editingDoc
                      ? 'Enregistrer'
                      : 'Importer et classer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Preview Modal */}
      {previewDoc && (
        <div
          className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={closePreview}
        >
          <div
            className="flex h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                  {previewDoc.name}
                </h3>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                  {previewDoc.originalFileName} · {formatFileSize(previewDoc.sizeBytes)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownload(previewDoc)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Télécharger</span>
                </button>
                <button
                  type="button"
                  onClick={closePreview}
                  aria-label="Fermer l'aperçu"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto bg-slate-100 p-4 dark:bg-slate-950">
              {previewLoading ? (
                <div className="flex h-full items-center justify-center">
                  <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-[#2563EB]" />
                </div>
              ) : previewDoc.mimeType === 'application/pdf' && previewUrl ? (
                <iframe
                  src={previewUrl}
                  title={previewDoc.name}
                  className="h-full w-full rounded-lg border border-slate-200 bg-white dark:border-slate-800"
                />
              ) : previewDoc.mimeType.startsWith('image/') && previewUrl ? (
                <div className="flex h-full items-center justify-center">
                  <img
                    src={previewUrl}
                    alt={previewDoc.name}
                    className="max-h-full max-w-full rounded-lg object-contain shadow-md"
                  />
                </div>
              ) : previewText !== null ? (
                <pre className="mx-auto max-w-3xl whitespace-pre-wrap rounded-xl border border-slate-200 bg-white p-6 font-mono text-xs leading-relaxed text-slate-800 shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
                  {previewText}
                </pre>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Supprimer ce document ?"
        description={
          deleteTarget
            ? `Voulez-vous supprimer définitivement « ${deleteTarget.name} » (${deleteTarget.originalFileName}) de l’espace de stockage ?`
            : ''
        }
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => !deleting && setDeleteTarget(null)}
      />
    </div>
  );
}
