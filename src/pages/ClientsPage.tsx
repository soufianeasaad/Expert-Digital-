import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowUpDown,
  ChevronDown,
  ChevronUp,
  Eye,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Pagination } from '../components/ui/Pagination';
import { TableSkeleton } from '../components/ui/Skeleton';
import { StatusLabel } from '../components/ui/StatusLabel';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { api } from '../services/api';
import type { Client, Pack } from '../types';
import { formatCurrency, formatDateFr } from '../utils/format';

const clientFormSchema = z
  .object({
    companyName: z.string().trim().min(2, "Le nom de l'entreprise est requis."),
    contactName: z.string().trim().min(2, 'Le nom du responsable est requis.'),
    email: z.string().trim().email('Adresse e-mail invalide.'),
    phone: z.string().trim().min(6, 'Numéro de téléphone invalide.'),
    address: z.string().trim().min(3, "L'adresse est requise."),
    industry: z.string().trim().min(2, "Le secteur d'activité est requis."),
    packId: z.string().trim().min(1, 'Veuillez sélectionner un pack principal.'),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date de début requise.'),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date de fin requise.'),
    contractAmount: z.coerce.number().min(0, 'Le montant doit être positif.'),
    status: z.enum(['Actif', 'En attente', 'Inactif']),
    notes: z.string().trim().optional().default(''),
  })
  .refine((data) => data.endDate >= data.startDate, {
    message: 'La date de fin doit être postérieure ou égale à la date de début.',
    path: ['endDate'],
  });

type ClientFormValues = z.infer<typeof clientFormSchema>;
type SortField = 'companyName' | 'contactName' | 'industry' | 'contractAmount' | 'startDate' | 'status';

function defaultDates() {
  const start = new Date();
  const end = new Date(start);
  end.setFullYear(end.getFullYear() + 1);
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  };
}

export function ClientsPage() {
  const { showToast } = useToast();
  const { density } = useTheme();
  const [searchParams] = useSearchParams();
  const formSectionRef = useRef<HTMLDivElement>(null);

  const [clients, setClients] = useState<Client[]>([]);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [additionalPackIds, setAdditionalPackIds] = useState<string[]>([]);
  const [viewing, setViewing] = useState<Client | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Client | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [searchQuery, setSearchQuery] = useState(searchParams.get('q') || '');
  const [packFilter, setPackFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortField, setSortField] = useState<SortField>('startDate');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const pageSize = 7;

  const dates = useMemo(() => defaultDates(), []);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<ClientFormValues>({
    resolver: zodResolver(clientFormSchema),
    defaultValues: {
      companyName: '',
      contactName: '',
      email: '',
      phone: '',
      address: '',
      industry: '',
      packId: '',
      startDate: dates.startDate,
      endDate: dates.endDate,
      contractAmount: 18000,
      status: 'Actif',
      notes: '',
    },
  });

  const selectedPrimaryPackId = watch('packId');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [clientsRes, packsRes] = await Promise.all([api.getClients(), api.getPacks()]);
      setClients(clientsRes.items);
      setPacks(packsRes.items);
      if (packsRes.items.length > 0) {
        reset((prev) => ({
          ...prev,
          packId: prev.packId || packsRes.items[0].id,
        }));
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erreur lors du chargement des clients.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [reset, showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const q = searchParams.get('q');
    if (q !== null) setSearchQuery(q);
  }, [searchParams]);

  const packById = useMemo(() => {
    const map = new Map<string, Pack>();
    for (const p of packs) map.set(p.id, p);
    return map;
  }, [packs]);

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = clients.filter((c) => {
      if (packFilter !== 'all' && c.packId !== packFilter && !c.additionalPackIds.includes(packFilter)) {
        return false;
      }
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (
        q &&
        !c.companyName.toLowerCase().includes(q) &&
        !c.contactName.toLowerCase().includes(q) &&
        !c.email.toLowerCase().includes(q) &&
        !c.industry.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      const mult = sortDir === 'asc' ? 1 : -1;
      if (sortField === 'contractAmount') return (a.contractAmount - b.contractAmount) * mult;
      return String(a[sortField]).localeCompare(String(b[sortField]), 'fr') * mult;
    });
  }, [clients, searchQuery, packFilter, statusFilter, sortField, sortDir]);

  const pagedItems = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredAndSorted.slice(start, start + pageSize);
  }, [filteredAndSorted, page]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, packFilter, statusFilter]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const handleResetForm = () => {
    const d = defaultDates();
    setEditingId(null);
    setAdditionalPackIds([]);
    reset({
      companyName: '',
      contactName: '',
      email: '',
      phone: '',
      address: '',
      industry: '',
      packId: packs[0]?.id || '',
      startDate: d.startDate,
      endDate: d.endDate,
      contractAmount: 18000,
      status: 'Actif',
      notes: '',
    });
  };

  const handleEdit = (client: Client) => {
    setEditingId(client.id);
    setAdditionalPackIds(client.additionalPackIds || []);
    setFormOpen(true);
    reset({
      companyName: client.companyName,
      contactName: client.contactName,
      email: client.email,
      phone: client.phone,
      address: client.address,
      industry: client.industry,
      packId: client.packId,
      startDate: client.startDate,
      endDate: client.endDate,
      contractAmount: client.contractAmount,
      status: client.status,
      notes: client.notes,
    });
    formSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const toggleExtraPack = (packId: string) => {
    setAdditionalPackIds((prev) =>
      prev.includes(packId) ? prev.filter((id) => id !== packId) : [...prev, packId]
    );
  };

  const onSubmit = async (values: ClientFormValues) => {
    try {
      const payload = {
        ...values,
        notes: values.notes || '',
        additionalPackIds: additionalPackIds.filter((id) => id !== values.packId),
      };
      if (editingId) {
        const res = await api.updateClient(editingId, payload);
        setClients((prev) => prev.map((c) => (c.id === editingId ? res.item : c)));
        showToast(`${res.item.companyName} a été mis à jour.`, 'success');
      } else {
        const res = await api.createClient(payload);
        setClients((prev) => [res.item, ...prev]);
        showToast(`${res.item.companyName} a été ajouté avec succès.`, 'success');
      }
      handleResetForm();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Impossible d’enregistrer le client.',
        'error'
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteClient(deleteTarget.id);
      setClients((prev) => prev.filter((c) => c.id !== deleteTarget.id));
      if (editingId === deleteTarget.id) handleResetForm();
      if (viewing?.id === deleteTarget.id) setViewing(null);
      showToast(`${deleteTarget.companyName} a été supprimé.`, 'success');
      setDeleteTarget(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur lors de la suppression.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const totalRevenue = clients
    .filter((c) => c.status !== 'Inactif')
    .reduce((sum, c) => sum + c.contractAmount, 0);
  const activeCount = clients.filter((c) => c.status === 'Actif').length;
  const rowPy = density === 'compact' ? 'py-2' : 'py-3';

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
            {clients.length}
          </span>{' '}
          clients ·{' '}
          <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
            {activeCount}
          </span>{' '}
          actifs · Portefeuille engagé :{' '}
          <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
            {formatCurrency(totalRevenue)}
          </span>
        </p>

        <button
          type="button"
          onClick={() => setFormOpen((prev) => !prev)}
          className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8]"
        >
          <Plus className="h-4 w-4" />
          <span>{formOpen ? 'Masquer le formulaire' : 'Ajouter un client'}</span>
          {formOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
      </div>

      {/* Add / Edit Client Form */}
      {formOpen && (
        <section
          ref={formSectionRef}
          aria-label="Formulaire de client"
          className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="mb-5 flex items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {editingId ? 'Modifier la fiche client' : 'Ajouter un client'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Les statistiques du tableau de bord s’actualisent automatiquement après chaque opération.
              </p>
            </div>
            {editingId && (
              <button
                type="button"
                onClick={handleResetForm}
                className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                Annuler la modification
              </button>
            )}
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Entreprise / client
                </label>
                <input
                  type="text"
                  placeholder="Ex : Maison Lumière"
                  {...register('companyName')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {errors.companyName && (
                  <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                    {errors.companyName.message}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Nom du responsable
                </label>
                <input
                  type="text"
                  placeholder="Ex : Claire Moreau"
                  {...register('contactName')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {errors.contactName && (
                  <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                    {errors.contactName.message}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Adresse e-mail
                </label>
                <input
                  type="email"
                  placeholder="contact@entreprise.fr"
                  {...register('email')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {errors.email && (
                  <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                    {errors.email.message}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Numéro de téléphone
                </label>
                <input
                  type="tel"
                  placeholder="+33 1 00 00 00 00"
                  {...register('phone')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {errors.phone && (
                  <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                    {errors.phone.message}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Secteur d'activité
                </label>
                <input
                  type="text"
                  placeholder="Ex : Mode & E-commerce"
                  {...register('industry')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {errors.industry && (
                  <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                    {errors.industry.message}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Adresse
                </label>
                <input
                  type="text"
                  placeholder="Rue, code postal, ville"
                  {...register('address')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {errors.address && (
                  <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                    {errors.address.message}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Service / pack principal
                </label>
                <select
                  {...register('packId')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  {packs.map((pack) => (
                    <option key={pack.id} value={pack.id}>
                      {pack.code} — {pack.name}
                    </option>
                  ))}
                </select>
                {errors.packId && (
                  <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                    {errors.packId.message}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Date de début de collaboration
                </label>
                <input
                  type="date"
                  {...register('startDate')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {errors.startDate && (
                  <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                    {errors.startDate.message}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Date de fin du contrat
                </label>
                <input
                  type="date"
                  {...register('endDate')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {errors.endDate && (
                  <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                    {errors.endDate.message}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Montant du contrat (€)
                </label>
                <input
                  type="number"
                  step="100"
                  min="0"
                  {...register('contractAmount')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {errors.contractAmount && (
                  <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                    {errors.contractAmount.message}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Statut du client
                </label>
                <select
                  {...register('status')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="Actif">Actif</option>
                  <option value="En attente">En attente</option>
                  <option value="Inactif">Inactif</option>
                </select>
              </div>

              {/* Additional Services multi-select */}
              <div className="md:col-span-2 xl:col-span-3">
                <p className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Packs complémentaires associés (optionnel)
                </p>
                <div className="flex flex-wrap gap-3">
                  {packs
                    .filter((p) => p.id !== selectedPrimaryPackId)
                    .map((pack) => {
                      const checked = additionalPackIds.includes(pack.id);
                      return (
                        <label
                          key={pack.id}
                          className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleExtraPack(pack.id)}
                            className="h-4 w-4 rounded border-slate-300 accent-[#2563EB]"
                          />
                          <span>
                            {pack.code} · {pack.name}
                          </span>
                        </label>
                      );
                    })}
                </div>
              </div>

              <div className="md:col-span-2 xl:col-span-3">
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Description ou observations
                </label>
                <textarea
                  rows={2}
                  placeholder="Contexte, objectifs de campagne, livrables clés..."
                  {...register('notes')}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={handleResetForm}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Réinitialiser</span>
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                <span>
                  {isSubmitting
                    ? 'Enregistrement...'
                    : editingId
                      ? 'Mettre à jour'
                      : 'Enregistrer'}
                </span>
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Clients Table */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5 dark:border-slate-800">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher entreprise, contact..."
              className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pr-3 pl-9 text-sm text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filtrer par service"
              value={packFilter}
              onChange={(e) => setPackFilter(e.target.value)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">Tous les services</option>
              {packs.map((pack) => (
                <option key={pack.id} value={pack.id}>
                  {pack.code} — {pack.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrer par statut"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">Tous les statuts</option>
              <option value="Actif">Actif</option>
              <option value="En attente">En attente</option>
              <option value="Inactif">Inactif</option>
            </select>
          </div>
        </div>

        {loading ? (
          <TableSkeleton rows={6} cols={8} />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1100px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                    <th className="px-5 py-3">
                      <button
                        type="button"
                        onClick={() => handleSort('companyName')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                      >
                        <span>Entreprise</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => handleSort('contactName')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                      >
                        <span>Responsable</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3">E-mail</th>
                    <th className="px-4 py-3">Téléphone</th>
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => handleSort('industry')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                      >
                        <span>Secteur</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3">Service souscrit</th>
                    <th className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleSort('contractAmount')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                      >
                        <span>Montant</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => handleSort('startDate')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                      >
                        <span>Collaboration</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => handleSort('status')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                      >
                        <span>Statut</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pagedItems.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-5 py-12 text-center">
                        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                          Aucun client trouvé.
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          Ajustez vos critères de filtre ou ajoutez un nouveau client.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    pagedItems.map((client) => {
                      const primaryPack = packById.get(client.packId);
                      const extraCount = client.additionalPackIds?.length || 0;
                      return (
                        <tr
                          key={client.id}
                          className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                        >
                          <td className={`px-5 ${rowPy} font-semibold text-slate-900 dark:text-white`}>
                            {client.companyName}
                          </td>
                          <td className={`px-4 ${rowPy} text-slate-700 dark:text-slate-300`}>
                            {client.contactName}
                          </td>
                          <td className={`px-4 ${rowPy} text-slate-600 dark:text-slate-400`}>
                            {client.email}
                          </td>
                          <td className={`px-4 ${rowPy} whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-400`}>
                            {client.phone}
                          </td>
                          <td className={`px-4 ${rowPy} text-slate-600 dark:text-slate-400`}>
                            {client.industry}
                          </td>
                          <td className={`px-4 ${rowPy}`}>
                            <p className="text-slate-800 dark:text-slate-200">
                              {primaryPack ? primaryPack.name : 'Service'}
                            </p>
                            {extraCount > 0 && (
                              <p className="text-xs text-slate-500">
                                +{extraCount} pack{extraCount > 1 ? 's' : ''} complémentaire
                                {extraCount > 1 ? 's' : ''}
                              </p>
                            )}
                          </td>
                          <td className={`px-4 ${rowPy} whitespace-nowrap text-right font-semibold tabular-nums text-slate-900 dark:text-white`}>
                            {formatCurrency(client.contractAmount)}
                          </td>
                          <td className={`px-4 ${rowPy} whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-400`}>
                            {formatDateFr(client.startDate)}
                          </td>
                          <td className={`px-4 ${rowPy}`}>
                            <StatusLabel status={client.status} />
                          </td>
                          <td className={`px-5 ${rowPy} text-right`}>
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => setViewing(client)}
                                title="Consulter la fiche"
                                aria-label={`Détails de ${client.companyName}`}
                                className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
                              >
                                <Eye className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleEdit(client)}
                                title="Modifier"
                                aria-label={`Modifier ${client.companyName}`}
                                className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950/60 dark:hover:text-blue-400"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(client)}
                                title="Supprimer"
                                aria-label={`Supprimer ${client.companyName}`}
                                className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <Pagination
              page={page}
              pageSize={pageSize}
              totalItems={filteredAndSorted.length}
              onPageChange={setPage}
            />
          </>
        )}
      </section>

      {/* Client Detail Modal */}
      {viewing && (
        <div
          className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setViewing(null)}
        >
          <div
            className="animate-scale-in w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  {viewing.companyName}
                </h3>
                <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
                  {viewing.industry} · {viewing.contactName}
                </p>
                <div className="mt-2">
                  <StatusLabel status={viewing.status} />
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewing(null)}
                aria-label="Fermer"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <dl className="mt-5 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-medium text-slate-500">E-mail</dt>
                <dd className="mt-1 font-medium text-slate-900 dark:text-white">{viewing.email}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Téléphone</dt>
                <dd className="mt-1 tabular-nums font-medium text-slate-900 dark:text-white">
                  {viewing.phone}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium text-slate-500">Adresse</dt>
                <dd className="mt-1 font-medium text-slate-900 dark:text-white">
                  {viewing.address}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Période du contrat</dt>
                <dd className="mt-1 tabular-nums font-medium text-slate-900 dark:text-white">
                  {formatDateFr(viewing.startDate)} — {formatDateFr(viewing.endDate)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Montant du contrat</dt>
                <dd className="mt-1 tabular-nums font-bold text-[#2563EB] dark:text-blue-400">
                  {formatCurrency(viewing.contractAmount)}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium text-slate-500">Services souscrits</dt>
                <dd className="mt-1 text-slate-800 dark:text-slate-200">
                  {[viewing.packId, ...(viewing.additionalPackIds || [])]
                    .map((id) => packById.get(id)?.name)
                    .filter(Boolean)
                    .join(' · ') || '—'}
                </dd>
              </div>
              {viewing.notes && (
                <div className="sm:col-span-2">
                  <dt className="text-xs font-medium text-slate-500">Observations</dt>
                  <dd className="mt-1 leading-relaxed text-slate-700 dark:text-slate-300">
                    {viewing.notes}
                  </dd>
                </div>
              )}
            </dl>

            <div className="mt-6 flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  const item = viewing;
                  setViewing(null);
                  handleEdit(item);
                }}
                className="rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-medium text-white hover:bg-[#1D4ED8]"
              >
                Modifier la fiche
              </button>
              <button
                type="button"
                onClick={() => setViewing(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Supprimer ce client ?"
        description={`Vous êtes sur le point de supprimer définitivement ${deleteTarget?.companyName || ''}. Les statistiques du tableau de bord seront recalculées.`}
        loading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
