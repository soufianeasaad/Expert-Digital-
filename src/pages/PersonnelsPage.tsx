import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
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
  Upload,
  X,
} from 'lucide-react';
import { Avatar } from '../components/ui/Avatar';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { Pagination } from '../components/ui/Pagination';
import { TableSkeleton } from '../components/ui/Skeleton';
import { StatusLabel } from '../components/ui/StatusLabel';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { api } from '../services/api';
import type { Personnel } from '../types';
import { formatCurrency, formatDateFr, readImageFileAsDataUrl } from '../utils/format';

const staffFormSchema = z.object({
  fullName: z.string().trim().min(2, 'Le nom et prénom sont requis.'),
  photoUrl: z.string().trim().optional().default(''),
  email: z.string().trim().email('Adresse e-mail invalide.'),
  phone: z.string().trim().min(6, 'Numéro de téléphone invalide.'),
  position: z.string().trim().min(2, 'Le poste occupé est requis.'),
  department: z.string().trim().min(2, 'Le département est requis.'),
  hireDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date de recrutement requise.'),
  contractType: z.enum(['CDI', 'CDD', 'Freelance', 'Stage']),
  salary: z.coerce.number().min(0, 'Le salaire doit être positif.'),
  status: z.enum(['Actif', 'Inactif']),
});

type StaffFormValues = z.infer<typeof staffFormSchema>;
type SortField = 'fullName' | 'position' | 'department' | 'hireDate' | 'salary' | 'status';

const DEFAULT_DEPARTMENTS = [
  'Réseaux sociaux',
  'Développement Web',
  'SEO & Contenu',
  'SEA & Acquisition',
  'Design & Création',
  'Direction & Gestion',
];

const EMPTY_FORM: StaffFormValues = {
  fullName: '',
  photoUrl: '',
  email: '',
  phone: '',
  position: '',
  department: 'Développement Web',
  hireDate: new Date().toISOString().slice(0, 10),
  contractType: 'CDI',
  salary: 3500,
  status: 'Actif',
};

export function PersonnelsPage() {
  const { showToast } = useToast();
  const { density } = useTheme();
  const [searchParams] = useSearchParams();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const formSectionRef = useRef<HTMLDivElement>(null);

  const [items, setItems] = useState<Personnel[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [viewing, setViewing] = useState<Personnel | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Personnel | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [searchQuery, setSearchQuery] = useState(searchParams.get('q') || '');
  const [deptFilter, setDeptFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortField, setSortField] = useState<SortField>('hireDate');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const pageSize = 6;

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<StaffFormValues>({
    resolver: zodResolver(staffFormSchema),
    defaultValues: EMPTY_FORM,
  });

  const watchedPhoto = watch('photoUrl');
  const watchedName = watch('fullName');

  const loadPersonnels = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getPersonnels();
      setItems(res.items);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erreur lors du chargement du personnel.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadPersonnels();
  }, [loadPersonnels]);

  useEffect(() => {
    const q = searchParams.get('q');
    if (q !== null) setSearchQuery(q);
  }, [searchParams]);

  const departments = useMemo(() => {
    const unique = new Set([...DEFAULT_DEPARTMENTS, ...items.map((p) => p.department)]);
    return Array.from(unique).sort();
  }, [items]);

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = items.filter((p) => {
      if (deptFilter !== 'all' && p.department !== deptFilter) return false;
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (
        q &&
        !p.fullName.toLowerCase().includes(q) &&
        !p.email.toLowerCase().includes(q) &&
        !p.position.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      const mult = sortDir === 'asc' ? 1 : -1;
      if (sortField === 'salary') return (a.salary - b.salary) * mult;
      return String(a[sortField]).localeCompare(String(b[sortField]), 'fr') * mult;
    });
  }, [items, searchQuery, deptFilter, statusFilter, sortField, sortDir]);

  const pagedItems = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredAndSorted.slice(start, start + pageSize);
  }, [filteredAndSorted, page]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, deptFilter, statusFilter]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const handleResetForm = () => {
    setEditingId(null);
    reset(EMPTY_FORM);
  };

  const handleEdit = (person: Personnel) => {
    setEditingId(person.id);
    setFormOpen(true);
    reset({
      fullName: person.fullName,
      photoUrl: person.photoUrl,
      email: person.email,
      phone: person.phone,
      position: person.position,
      department: person.department,
      hireDate: person.hireDate,
      contractType: person.contractType,
      salary: person.salary,
      status: person.status,
    });
    formSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handlePhotoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readImageFileAsDataUrl(file, 400);
      setValue('photoUrl', dataUrl, { shouldDirty: true });
      showToast('Photo chargée avec succès.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Image invalide.', 'error');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const onSubmit = async (values: StaffFormValues) => {
    try {
      const payload = {
        ...values,
        photoUrl: values.photoUrl || '',
      };
      if (editingId) {
        const res = await api.updatePersonnel(editingId, payload);
        setItems((prev) => prev.map((p) => (p.id === editingId ? res.item : p)));
        showToast(`${res.item.fullName} a été mis à jour.`, 'success');
      } else {
        const res = await api.createPersonnel(payload);
        setItems((prev) => [res.item, ...prev]);
        showToast(`${res.item.fullName} a été ajouté à l’équipe.`, 'success');
      }
      handleResetForm();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Impossible d’enregistrer le collaborateur.',
        'error'
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deletePersonnel(deleteTarget.id);
      setItems((prev) => prev.filter((p) => p.id !== deleteTarget.id));
      if (editingId === deleteTarget.id) handleResetForm();
      if (viewing?.id === deleteTarget.id) setViewing(null);
      showToast(`${deleteTarget.fullName} a été supprimé.`, 'success');
      setDeleteTarget(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur lors de la suppression.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const activeCount = items.filter((p) => p.status === 'Actif').length;
  const totalPayroll = items
    .filter((p) => p.status === 'Actif')
    .reduce((sum, p) => sum + p.salary, 0);
  const rowPy = density === 'compact' ? 'py-2' : 'py-3';

  return (
    <div className="space-y-6">
      {/* Header summary strip */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
            {items.length}
          </span>{' '}
          collaborateurs ·{' '}
          <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
            {activeCount}
          </span>{' '}
          actifs · Masse salariale mensuelle :{' '}
          <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
            {formatCurrency(totalPayroll)}
          </span>
        </p>

        <button
          type="button"
          onClick={() => setFormOpen((prev) => !prev)}
          className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8]"
        >
          <Plus className="h-4 w-4" />
          <span>{formOpen ? 'Masquer le formulaire' : 'Ajouter un collaborateur'}</span>
          {formOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
      </div>

      {/* Add / Edit Staff Form */}
      {formOpen && (
        <section
          ref={formSectionRef}
          aria-label="Formulaire de personnel"
          className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="mb-5 flex items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {editingId ? 'Modifier le collaborateur' : 'Ajouter un collaborateur'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Tous les champs marqués sont validés avant l’enregistrement.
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
                  Nom et prénom
                </label>
                <input
                  type="text"
                  placeholder="Ex : Sarah Benali"
                  {...register('fullName')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {errors.fullName && (
                  <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                    {errors.fullName.message}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Adresse e-mail
                </label>
                <input
                  type="email"
                  placeholder="prenom.nom@expertdigital.fr"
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
                  placeholder="+33 6 00 00 00 00"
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
                  Poste occupé
                </label>
                <input
                  type="text"
                  placeholder="Ex : Développeur Full-Stack"
                  {...register('position')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {errors.position && (
                  <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                    {errors.position.message}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Département / spécialité
                </label>
                <select
                  {...register('department')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  {departments.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </select>
                {errors.department && (
                  <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                    {errors.department.message}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Date de recrutement
                </label>
                <input
                  type="date"
                  {...register('hireDate')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {errors.hireDate && (
                  <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                    {errors.hireDate.message}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Type de contrat
                </label>
                <select
                  {...register('contractType')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="CDI">CDI</option>
                  <option value="CDD">CDD</option>
                  <option value="Freelance">Freelance</option>
                  <option value="Stage">Stage</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Salaire mensuel (€)
                </label>
                <input
                  type="number"
                  step="50"
                  min="0"
                  {...register('salary')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {errors.salary && (
                  <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                    {errors.salary.message}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Statut
                </label>
                <select
                  {...register('status')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="Actif">Actif</option>
                  <option value="Inactif">Inactif</option>
                </select>
              </div>

              {/* Photo de profil */}
              <div className="md:col-span-2 xl:col-span-3">
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Photo de profil (URL ou fichier image)
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <Avatar src={watchedPhoto} name={watchedName || 'Nouveau membre'} size="lg" />
                  <input
                    type="text"
                    placeholder="https://... (optionnel)"
                    {...register('photoUrl')}
                    className="h-10 min-w-[220px] flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => void handlePhotoUpload(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Importer</span>
                  </button>
                  {watchedPhoto && (
                    <button
                      type="button"
                      onClick={() => setValue('photoUrl', '')}
                      className="text-xs font-medium text-slate-500 hover:text-rose-600"
                    >
                      Retirer
                    </button>
                  )}
                </div>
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

      {/* Staff Table */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5 dark:border-slate-800">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher par nom, e-mail..."
              className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pr-3 pl-9 text-sm text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filtrer par département"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">Tous les départements</option>
              {departments.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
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
              <option value="Inactif">Inactif</option>
            </select>
          </div>
        </div>

        {loading ? (
          <TableSkeleton rows={5} cols={7} />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                    <th className="px-5 py-3">Photo</th>
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => handleSort('fullName')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                      >
                        <span>Nom complet</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => handleSort('position')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                      >
                        <span>Poste</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => handleSort('department')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                      >
                        <span>Département</span>
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </th>
                    <th className="px-4 py-3">E-mail</th>
                    <th className="px-4 py-3">Téléphone</th>
                    <th className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => handleSort('hireDate')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                      >
                        <span>Recrutement</span>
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
                      <td colSpan={9} className="px-5 py-12 text-center">
                        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                          Aucun collaborateur ne correspond à votre recherche.
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          Modifiez les filtres ou ajoutez un nouveau membre via le formulaire ci-dessus.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    pagedItems.map((person) => (
                      <tr
                        key={person.id}
                        className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                      >
                        <td className={`px-5 ${rowPy}`}>
                          <Avatar src={person.photoUrl} name={person.fullName} size="md" />
                        </td>
                        <td className={`px-4 ${rowPy}`}>
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {person.fullName}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {person.contractType} · {formatCurrency(person.salary)}
                          </p>
                        </td>
                        <td className={`px-4 ${rowPy} text-slate-700 dark:text-slate-300`}>
                          {person.position}
                        </td>
                        <td className={`px-4 ${rowPy} text-slate-600 dark:text-slate-400`}>
                          {person.department}
                        </td>
                        <td className={`px-4 ${rowPy} text-slate-600 dark:text-slate-400`}>
                          {person.email}
                        </td>
                        <td className={`px-4 ${rowPy} whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-400`}>
                          {person.phone}
                        </td>
                        <td className={`px-4 ${rowPy} whitespace-nowrap tabular-nums text-slate-600 dark:text-slate-400`}>
                          {formatDateFr(person.hireDate)}
                        </td>
                        <td className={`px-4 ${rowPy}`}>
                          <StatusLabel status={person.status} />
                        </td>
                        <td className={`px-5 ${rowPy} text-right`}>
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setViewing(person)}
                              title="Consulter les détails"
                              aria-label={`Détails de ${person.fullName}`}
                              className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
                            >
                              <Eye className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleEdit(person)}
                              title="Modifier"
                              aria-label={`Modifier ${person.fullName}`}
                              className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950/60 dark:hover:text-blue-400"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(person)}
                              title="Supprimer"
                              aria-label={`Supprimer ${person.fullName}`}
                              className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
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

      {/* Detail Modal */}
      {viewing && (
        <div
          className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setViewing(null)}
        >
          <div
            className="animate-scale-in w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
              <div className="flex items-center gap-4">
                <Avatar src={viewing.photoUrl} name={viewing.fullName} size="xl" />
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                    {viewing.fullName}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400">{viewing.position}</p>
                  <div className="mt-1.5">
                    <StatusLabel status={viewing.status} />
                  </div>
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
                <dt className="text-xs font-medium text-slate-500">Département</dt>
                <dd className="mt-1 font-medium text-slate-900 dark:text-white">
                  {viewing.department}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Type de contrat</dt>
                <dd className="mt-1 font-medium text-slate-900 dark:text-white">
                  {viewing.contractType}
                </dd>
              </div>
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
              <div>
                <dt className="text-xs font-medium text-slate-500">Date de recrutement</dt>
                <dd className="mt-1 tabular-nums font-medium text-slate-900 dark:text-white">
                  {formatDateFr(viewing.hireDate)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-slate-500">Salaire mensuel</dt>
                <dd className="mt-1 tabular-nums font-semibold text-slate-900 dark:text-white">
                  {formatCurrency(viewing.salary)}
                </dd>
              </div>
            </dl>

            <div className="mt-6 flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  const person = viewing;
                  setViewing(null);
                  handleEdit(person);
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
        title="Supprimer ce collaborateur ?"
        description={`Vous êtes sur le point de supprimer définitivement la fiche de ${deleteTarget?.fullName || ''}. Cette action est irréversible.`}
        loading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
