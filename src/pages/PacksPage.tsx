import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Check,
  Code2,
  Eye,
  Layers,
  Megaphone,
  Pencil,
  Plus,
  Search,
  Share2,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { SkeletonBlock } from '../components/ui/Skeleton';
import { useToast } from '../context/ToastContext';
import { api } from '../services/api';
import type { Pack, PackIconKey } from '../types';
import { formatCurrency } from '../utils/format';

const packSchema = z.object({
  code: z.string().trim().min(2, 'Numéro de pack requis (ex : PACK 05).'),
  name: z.string().trim().min(3, 'Le nom du service est requis.'),
  icon: z.enum(['share', 'code', 'search', 'target', 'layers', 'megaphone']),
  description: z.string().trim().min(10, 'Veuillez saisir une description courte.'),
  featuresText: z.string().trim().min(3, 'Ajoutez au moins une prestation (une par ligne).'),
  monthlyPrice: z.coerce.number().min(0, 'Le tarif doit être positif.'),
  isActive: z.boolean().default(true),
});

type PackFormValues = z.infer<typeof packSchema>;

const ICON_MAP: Record<PackIconKey, typeof Share2> = {
  share: Share2,
  code: Code2,
  search: Search,
  target: Target,
  layers: Layers,
  megaphone: Megaphone,
};

const ICON_LABELS: { key: PackIconKey; label: string }[] = [
  { key: 'share', label: 'Réseaux sociaux' },
  { key: 'code', label: 'Développement Web' },
  { key: 'search', label: 'SEO / Recherche' },
  { key: 'target', label: 'SEA / Publicité' },
  { key: 'layers', label: 'Stratégie globale' },
  { key: 'megaphone', label: 'Communication' },
];

export function PacksPage() {
  const { showToast } = useToast();
  const [packs, setPacks] = useState<Pack[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingPack, setEditingPack] = useState<Pack | null>(null);
  const [viewingPack, setViewingPack] = useState<Pack | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Pack | null>(null);
  const [deleting, setDeleting] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PackFormValues>({
    resolver: zodResolver(packSchema),
    defaultValues: {
      code: '',
      name: '',
      icon: 'layers',
      description: '',
      featuresText: '',
      monthlyPrice: 1500,
      isActive: true,
    },
  });

  const loadPacks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getPacks();
      setPacks(res.items);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur lors du chargement des packs.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadPacks();
  }, [loadPacks]);

  const openCreateModal = () => {
    const nextNum = String(packs.length + 1).padStart(2, '0');
    setEditingPack(null);
    reset({
      code: `PACK ${nextNum}`,
      name: '',
      icon: 'layers',
      description: '',
      featuresText: '',
      monthlyPrice: 1600,
      isActive: true,
    });
    setModalOpen(true);
  };

  const openEditModal = (pack: Pack) => {
    setEditingPack(pack);
    reset({
      code: pack.code,
      name: pack.name,
      icon: pack.icon,
      description: pack.description,
      featuresText: pack.features.join('\n'),
      monthlyPrice: pack.monthlyPrice,
      isActive: pack.isActive,
    });
    setModalOpen(true);
  };

  const onSubmit = async (values: PackFormValues) => {
    const features = values.featuresText
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length >= 2);

    if (features.length === 0) {
      showToast('Ajoutez au moins une prestation valide (une par ligne).', 'error');
      return;
    }

    const payload = {
      code: values.code,
      name: values.name,
      icon: values.icon,
      description: values.description,
      features,
      monthlyPrice: values.monthlyPrice,
      isActive: values.isActive,
    };

    try {
      if (editingPack) {
        const res = await api.updatePack(editingPack.id, payload);
        setPacks((prev) => prev.map((p) => (p.id === editingPack.id ? res.item : p)));
        showToast(`${res.item.name} a été mis à jour.`, 'success');
      } else {
        const res = await api.createPack(payload);
        setPacks((prev) => [...prev, res.item]);
        showToast(`${res.item.name} a été ajouté au catalogue.`, 'success');
      }
      setModalOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deletePack(deleteTarget.id);
      setPacks((prev) => prev.filter((p) => p.id !== deleteTarget.id));
      if (viewingPack?.id === deleteTarget.id) setViewingPack(null);
      showToast(`${deleteTarget.name} a été supprimé.`, 'success');
      setDeleteTarget(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Suppression impossible.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Catalogue des{' '}
          <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
            {packs.length}
          </span>{' '}
          services digitaux proposés par Expert Digital.
        </p>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1D4ED8]"
        >
          <Plus className="h-4 w-4" />
          <span>Ajouter un pack</span>
        </button>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
            >
              <SkeletonBlock className="h-10 w-10" />
              <SkeletonBlock className="mt-4 h-6 w-56" />
              <SkeletonBlock className="mt-2 h-12 w-full" />
              <SkeletonBlock className="mt-5 h-32 w-full" />
            </div>
          ))}
        </div>
      ) : packs.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            Aucun pack enregistré pour le moment.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-medium text-white hover:bg-[#1D4ED8]"
          >
            <Plus className="h-4 w-4" />
            <span>Créer le premier pack</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {packs.map((pack, idx) => {
            const Icon = ICON_MAP[pack.icon] || Layers;
            return (
              <article
                key={pack.id}
                style={{ animationDelay: `${idx * 45}ms` }}
                className="animate-fade-up flex flex-col rounded-xl border border-slate-200 bg-white p-6 transition-colors duration-150 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-4">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0B1221] text-white dark:bg-[#2563EB]">
                      <Icon className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-[#2563EB] dark:text-blue-400">
                        {pack.code} · {pack.clientsCount ?? 0} client
                        {(pack.clientsCount ?? 0) > 1 ? 's' : ''}
                      </p>
                      <h2 className="mt-1 text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                        {pack.name}
                      </h2>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-base font-bold tabular-nums text-slate-900 dark:text-white">
                      {formatCurrency(pack.monthlyPrice)}
                    </p>
                    <p className="text-[11px] text-slate-500">par mois</p>
                  </div>
                </div>

                <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  {pack.description}
                </p>

                <ul className="mt-5 flex-1 space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                  {pack.features.map((feature, fIdx) => (
                    <li
                      key={`${pack.id}-feat-${fIdx}`}
                      className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-300"
                    >
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB] dark:text-blue-400" />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setViewingPack(pack)}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0B1221] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8]"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>Voir les détails</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(pack)}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Modifier</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(pack)}
                    className="ml-auto inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-rose-600 transition-colors hover:border-rose-200 hover:bg-rose-50 dark:border-slate-700 dark:bg-slate-800 dark:text-rose-400 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Supprimer</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Add / Edit Pack Modal */}
      {modalOpen && (
        <div
          className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="animate-scale-in max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                {editingPack ? 'Modifier le pack' : 'Ajouter un pack'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Fermer"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Numéro du pack
                  </label>
                  <input
                    type="text"
                    placeholder="PACK 05"
                    {...register('code')}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  {errors.code && (
                    <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                      {errors.code.message}
                    </p>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Tarif mensuel indicatif (€)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="50"
                    {...register('monthlyPrice')}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  {errors.monthlyPrice && (
                    <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                      {errors.monthlyPrice.message}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Nom du service
                </label>
                <input
                  type="text"
                  placeholder="Ex : Branding & Identité Visuelle"
                  {...register('name')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {errors.name && (
                  <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                    {errors.name.message}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Icône associée
                </label>
                <select
                  {...register('icon')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  {ICON_LABELS.map((item) => (
                    <option key={item.key} value={item.key}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Description courte
                </label>
                <textarea
                  rows={2}
                  {...register('description')}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {errors.description && (
                  <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                    {errors.description.message}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Prestations incluses (une par ligne)
                </label>
                <textarea
                  rows={5}
                  placeholder={'Audit initial\nStratégie opérationnelle\nReporting mensuel'}
                  {...register('featuresText')}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {errors.featuresText && (
                  <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                    {errors.featuresText.message}
                  </p>
                )}
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  {...register('isActive')}
                  className="h-4 w-4 rounded border-slate-300 accent-[#2563EB]"
                />
                <span>Pack actif dans le catalogue</span>
              </label>

              <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
                >
                  {isSubmitting
                    ? 'Enregistrement...'
                    : editingPack
                      ? 'Mettre à jour'
                      : 'Créer le pack'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Pack Detail Modal */}
      {viewingPack && (
        <div
          className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setViewingPack(null)}
        >
          <div
            className="animate-scale-in w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
              <div>
                <p className="text-xs font-semibold text-[#2563EB] dark:text-blue-400">
                  {viewingPack.code}
                </p>
                <h3 className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                  {viewingPack.name}
                </h3>
                <p className="mt-1 text-sm tabular-nums text-slate-500">
                  {formatCurrency(viewingPack.monthlyPrice)} / mois · {viewingPack.clientsCount ?? 0}{' '}
                  client{(viewingPack.clientsCount ?? 0) > 1 ? 's' : ''} souscrit
                  {(viewingPack.clientsCount ?? 0) > 1 ? 's' : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingPack(null)}
                aria-label="Fermer"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              {viewingPack.description}
            </p>

            <h4 className="mt-5 text-xs font-semibold text-slate-500">Prestations incluses</h4>
            <ul className="mt-2.5 space-y-2">
              {viewingPack.features.map((feat, i) => (
                <li
                  key={i}
                  className="flex items-start gap-2.5 text-sm text-slate-800 dark:text-slate-200"
                >
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB] dark:text-blue-400" />
                  <span>{feat}</span>
                </li>
              ))}
            </ul>

            <div className="mt-6 flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  const p = viewingPack;
                  setViewingPack(null);
                  openEditModal(p);
                }}
                className="rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-medium text-white hover:bg-[#1D4ED8]"
              >
                Modifier ce pack
              </button>
              <button
                type="button"
                onClick={() => setViewingPack(null)}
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
        title="Supprimer ce pack ?"
        description={`Voulez-vous vraiment supprimer ${deleteTarget?.code || ''} — ${deleteTarget?.name || ''} ? La suppression sera bloquée si des clients l’utilisent comme service principal.`}
        loading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
