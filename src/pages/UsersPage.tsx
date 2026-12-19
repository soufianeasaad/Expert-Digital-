import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  Briefcase,
  CheckCircle2,
  KeyRound,
  MinusCircle,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  UserCog,
  Users,
  UserX,
  X,
} from 'lucide-react';
import { Avatar } from '../components/ui/Avatar';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { TableSkeleton } from '../components/ui/Skeleton';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../services/api';
import type { SafeUser, UserRole } from '../types';
import { formatDateFr, readImageFileAsDataUrl } from '../utils/format';
import {
  PERMISSION_MATRIX,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  ROLE_TEXT_COLORS,
} from '../utils/permissions';

function RoleIcon({ role, className = 'h-4 w-4' }: { role: UserRole; className?: string }) {
  if (role === 'admin') return <ShieldCheck className={className} />;
  if (role === 'manager') return <UserCog className={className} />;
  return <Briefcase className={className} />;
}

function MatrixCell({ value }: { value: string }) {
  if (value === 'Complet') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        <span>{value}</span>
      </span>
    );
  }
  if (value === 'Refusé') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-600/80 dark:text-rose-400/90">
        <MinusCircle className="h-3.5 w-3.5 shrink-0" />
        <span>{value}</span>
      </span>
    );
  }
  return (
    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{value}</span>
  );
}

interface UserFormState {
  name: string;
  email: string;
  jobTitle: string;
  role: UserRole;
  isActive: boolean;
  avatarUrl: string;
  password: string;
  confirmPassword: string;
}

const EMPTY_FORM: UserFormState = {
  name: '',
  email: '',
  jobTitle: '',
  role: 'employee',
  isActive: true,
  avatarUrl: '',
  password: '',
  confirmPassword: '',
};

export function UsersPage() {
  const { user: currentUser, setUser: setCurrentUser } = useAuth();
  const { showToast } = useToast();

  const [users, setUsers] = useState<SafeUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  // Create / Edit modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<SafeUser | null>(null);
  const [form, setForm] = useState<UserFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  // Reset password modal
  const [passwordTarget, setPasswordTarget] = useState<SafeUser | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [resettingPassword, setResettingPassword] = useState(false);

  // Delete dialog
  const [deleteTarget, setDeleteTarget] = useState<SafeUser | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Toggle active busy id
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getUsers();
      setUsers(res.items);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Impossible de charger les utilisateurs.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const counts = useMemo(() => {
    const activeAdmins = users.filter((u) => u.role === 'admin' && u.isActive).length;
    return {
      total: users.length,
      active: users.filter((u) => u.isActive).length,
      admins: users.filter((u) => u.role === 'admin').length,
      activeAdmins,
      managers: users.filter((u) => u.role === 'manager').length,
      activeManagers: users.filter((u) => u.role === 'manager' && u.isActive).length,
      employees: users.filter((u) => u.role === 'employee').length,
      activeEmployees: users.filter((u) => u.role === 'employee' && u.isActive).length,
    };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (statusFilter === 'active' && !u.isActive) return false;
      if (statusFilter === 'inactive' && u.isActive) return false;
      if (q) {
        return (
          u.name.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.jobTitle.toLowerCase().includes(q) ||
          ROLE_LABELS[u.role].toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [users, search, roleFilter, statusFilter]);

  const openCreate = () => {
    setEditingUser(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (target: SafeUser) => {
    setEditingUser(target);
    setForm({
      name: target.name,
      email: target.email,
      jobTitle: target.jobTitle,
      role: target.role,
      isActive: target.isActive,
      avatarUrl: target.avatarUrl,
      password: '',
      confirmPassword: '',
    });
    setFormError(null);
    setFormOpen(true);
  };

  const openPasswordReset = (target: SafeUser) => {
    setPasswordTarget(target);
    setNewPassword('');
    setConfirmNewPassword('');
    setPasswordError(null);
  };

  const handleAvatarPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readImageFileAsDataUrl(file, 320);
      setForm((prev) => ({ ...prev, avatarUrl: dataUrl }));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Image invalide.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handleSubmitForm = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = form.name.trim();
    const trimmedEmail = form.email.trim();
    if (trimmedName.length < 2) {
      setFormError('Le nom complet doit contenir au moins 2 caractères.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFormError('Veuillez saisir une adresse e-mail valide.');
      return;
    }
    if (!editingUser) {
      if (form.password.length < 8) {
        setFormError('Le mot de passe initial doit contenir au moins 8 caractères.');
        return;
      }
      if (form.password !== form.confirmPassword) {
        setFormError('Les mots de passe ne correspondent pas.');
        return;
      }
    }

    setSaving(true);
    try {
      if (editingUser) {
        const res = await api.updateUser(editingUser.id, {
          name: trimmedName,
          email: trimmedEmail,
          jobTitle: form.jobTitle.trim(),
          role: form.role,
          isActive: form.isActive,
          avatarUrl: form.avatarUrl,
        });
        setUsers((prev) => prev.map((u) => (u.id === res.item.id ? res.item : u)));
        if (currentUser?.id === res.item.id) {
          setCurrentUser(res.item);
        }
        showToast('Compte utilisateur mis à jour.', 'success');
      } else {
        const res = await api.createUser({
          name: trimmedName,
          email: trimmedEmail,
          jobTitle: form.jobTitle.trim(),
          role: form.role,
          password: form.password,
          isActive: form.isActive,
          avatarUrl: form.avatarUrl,
        });
        setUsers((prev) => [...prev, res.item]);
        showToast(`Compte créé pour ${res.item.name}.`, 'success');
      }
      setFormOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erreur lors de l’enregistrement.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (target: SafeUser) => {
    setTogglingId(target.id);
    try {
      const res = await api.updateUser(target.id, {
        name: target.name,
        email: target.email,
        jobTitle: target.jobTitle,
        role: target.role,
        isActive: !target.isActive,
        avatarUrl: target.avatarUrl,
      });
      setUsers((prev) => prev.map((u) => (u.id === res.item.id ? res.item : u)));
      showToast(
        res.item.isActive
          ? `${res.item.name} a été réactivé.`
          : `${res.item.name} a été désactivé.`,
        'info'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Impossible de modifier le statut.',
        'error'
      );
    } finally {
      setTogglingId(null);
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!passwordTarget) return;
    setPasswordError(null);

    if (newPassword.length < 8) {
      setPasswordError('Le nouveau mot de passe doit contenir au moins 8 caractères.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError('Les mots de passe ne correspondent pas.');
      return;
    }

    setResettingPassword(true);
    try {
      await api.resetUserPassword(passwordTarget.id, newPassword);
      showToast(`Mot de passe réinitialisé pour ${passwordTarget.name}.`, 'success');
      setPasswordTarget(null);
    } catch (err) {
      setPasswordError(
        err instanceof Error ? err.message : 'Impossible de réinitialiser le mot de passe.'
      );
    } finally {
      setResettingPassword(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteUser(deleteTarget.id);
      setUsers((prev) => prev.filter((u) => u.id !== deleteTarget.id));
      showToast(`Compte ${deleteTarget.name} supprimé.`, 'success');
      setDeleteTarget(null);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Impossible de supprimer ce compte.',
        'error'
      );
    } finally {
      setDeleting(false);
    }
  };

  const isEditingSelf = Boolean(editingUser && currentUser?.id === editingUser.id);

  return (
    <div className="space-y-6">
      {/* KPI cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Total utilisateurs
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <Users className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {counts.total}
          </p>
          <p className="mt-1 text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {counts.active} compte{counts.active > 1 ? 's' : ''} actif{counts.active > 1 ? 's' : ''}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Administrateurs
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
              <ShieldCheck className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {counts.admins}
          </p>
          <p className="mt-1 text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {counts.activeAdmins} actif{counts.activeAdmins > 1 ? 's' : ''}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Managers
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
              <UserCog className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {counts.managers}
          </p>
          <p className="mt-1 text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {counts.activeManagers} actif{counts.activeManagers > 1 ? 's' : ''}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Employés
            </span>
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <Briefcase className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-3 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {counts.employees}
          </p>
          <p className="mt-1 text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {counts.activeEmployees} actif{counts.activeEmployees > 1 ? 's' : ''}
          </p>
        </div>
      </div>

      {/* Users Table Card */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5 dark:border-slate-800">
          <div className="flex flex-1 flex-wrap items-center gap-2.5">
            <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher nom, e-mail, fonction..."
                className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pr-3 pl-9 text-sm text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-white"
              />
            </div>

            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'all' | UserRole)}
              aria-label="Filtrer par rôle"
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">Tous les rôles</option>
              <option value="admin">Administrateur</option>
              <option value="manager">Manager</option>
              <option value="employee">Employé</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
              aria-label="Filtrer par statut"
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">Tous les statuts</option>
              <option value="active">Actifs</option>
              <option value="inactive">Désactivés</option>
            </select>
          </div>

          <button
            type="button"
            onClick={openCreate}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8]"
          >
            <Plus className="h-4 w-4" />
            <span>Nouvel utilisateur</span>
          </button>
        </div>

        {loading ? (
          <div className="p-5">
            <TableSkeleton rows={4} cols={6} />
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Aucun compte utilisateur trouvé.
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Ajustez vos filtres ou créez un nouveau compte manager ou employé.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                  <th className="px-5 py-3">Utilisateur</th>
                  <th className="px-4 py-3">Fonction</th>
                  <th className="px-4 py-3">Rôle</th>
                  <th className="px-4 py-3">Statut</th>
                  <th className="px-4 py-3">Dernière connexion</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredUsers.map((u) => {
                  const isSelf = u.id === currentUser?.id;
                  const isLastActiveAdmin =
                    u.role === 'admin' && u.isActive && counts.activeAdmins <= 1;
                  const disableDeactivate = isSelf || isLastActiveAdmin || togglingId === u.id;
                  const disableDelete = isSelf || isLastActiveAdmin;

                  return (
                    <tr
                      key={u.id}
                      className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <Avatar src={u.avatarUrl} name={u.name} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900 dark:text-white">
                              {u.name}
                              {isSelf && (
                                <span className="ml-2 text-[11px] font-normal text-slate-400">
                                  (vous)
                                </span>
                              )}
                            </p>
                            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                              {u.email}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-slate-600 dark:text-slate-300">
                        {u.jobTitle || '—'}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-semibold ${ROLE_TEXT_COLORS[u.role]}`}
                        >
                          <RoleIcon role={u.role} className="h-3.5 w-3.5 shrink-0" />
                          <span>{ROLE_LABELS[u.role]}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium ${
                            u.isActive
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              u.isActive ? 'bg-emerald-500' : 'bg-slate-400'
                            }`}
                          />
                          <span>{u.isActive ? 'Actif' : 'Désactivé'}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                        {u.lastLoginAt ? formatDateFr(u.lastLoginAt) : 'Jamais connecté'}
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(u)}
                            title="Modifier"
                            aria-label={`Modifier ${u.name}`}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openPasswordReset(u)}
                            title="Réinitialiser le mot de passe"
                            aria-label={`Réinitialiser le mot de passe de ${u.name}`}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-blue-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-blue-400"
                          >
                            <KeyRound className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={disableDeactivate}
                            onClick={() => void handleToggleActive(u)}
                            title={
                              isSelf
                                ? 'Impossible de désactiver votre propre compte'
                                : isLastActiveAdmin
                                  ? 'Dernier administrateur actif requis'
                                  : u.isActive
                                    ? 'Désactiver le compte'
                                    : 'Activer le compte'
                            }
                            aria-label={
                              u.isActive ? `Désactiver ${u.name}` : `Activer ${u.name}`
                            }
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-amber-600 disabled:cursor-not-allowed disabled:opacity-35 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-amber-400"
                          >
                            {u.isActive ? (
                              <UserX className="h-4 w-4" />
                            ) : (
                              <UserCheck className="h-4 w-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={disableDelete}
                            onClick={() => setDeleteTarget(u)}
                            title={
                              isSelf
                                ? 'Impossible de supprimer votre propre compte'
                                : isLastActiveAdmin
                                  ? 'Impossible de supprimer le dernier administrateur'
                                  : 'Supprimer le compte'
                            }
                            aria-label={`Supprimer ${u.name}`}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-35 dark:text-slate-400 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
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
      </section>

      {/* Role descriptions & Permissions matrix */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Matrice des droits par rôle
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Les autorisations sont vérifiées à chaque requête côté serveur.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 border-b border-slate-100 p-5 md:grid-cols-3 dark:border-slate-800">
          {(['admin', 'manager', 'employee'] as UserRole[]).map((role) => (
            <div
              key={role}
              className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-800/40"
            >
              <div className={`flex items-center gap-2 text-sm font-semibold ${ROLE_TEXT_COLORS[role]}`}>
                <RoleIcon role={role} className="h-4 w-4" />
                <span>{ROLE_LABELS[role]}</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {ROLE_DESCRIPTIONS[role]}
              </p>
            </div>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/30 dark:text-slate-400">
                <th className="px-5 py-3">Module</th>
                <th className="px-4 py-3">Administrateur</th>
                <th className="px-4 py-3">Manager</th>
                <th className="px-5 py-3">Employé</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {PERMISSION_MATRIX.map((row) => (
                <tr key={row.module}>
                  <td className="px-5 py-3 text-xs font-medium text-slate-800 dark:text-slate-200">
                    {row.module}
                  </td>
                  <td className="px-4 py-3">
                    <MatrixCell value={row.admin} />
                  </td>
                  <td className="px-4 py-3">
                    <MatrixCell value={row.manager} />
                  </td>
                  <td className="px-5 py-3">
                    <MatrixCell value={row.employee} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Create / Edit Modal */}
      {formOpen && (
        <div
          className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setFormOpen(false)}
        >
          <div
            className="animate-scale-in max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  {editingUser ? 'Modifier le compte utilisateur' : 'Nouvel utilisateur'}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {editingUser
                    ? 'Ajustez les informations, la fonction ou le rôle attribué.'
                    : 'Créez un accès sécurisé pour un manager ou un employé.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                aria-label="Fermer"
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
              >
                {formError}
              </div>
            )}

            <form onSubmit={(e) => void handleSubmitForm(e)} className="space-y-4" noValidate>
              <div className="flex items-center gap-4">
                <Avatar src={form.avatarUrl} name={form.name || 'Utilisateur'} size="lg" />
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => void handleAvatarPick(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>Photo</span>
                  </button>
                  {form.avatarUrl && (
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, avatarUrl: '' }))}
                      className="text-xs text-slate-500 hover:text-rose-600"
                    >
                      Retirer
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Nom complet
                  </label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder="Ex : Nadia Benali"
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Fonction / Poste
                  </label>
                  <input
                    type="text"
                    value={form.jobTitle}
                    onChange={(e) => setForm((prev) => ({ ...prev, jobTitle: e.target.value }))}
                    placeholder="Ex : Chef de projet SEO"
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Adresse e-mail
                </label>
                <input
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
                  placeholder="collaborateur@expertdigital.fr"
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Rôle
                  </label>
                  <select
                    value={form.role}
                    disabled={isEditingSelf}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, role: e.target.value as UserRole }))
                    }
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="admin">Administrateur</option>
                    <option value="manager">Manager</option>
                    <option value="employee">Employé</option>
                  </select>
                  {isEditingSelf && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      Vous ne pouvez pas modifier votre propre rôle.
                    </p>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Statut du compte
                  </label>
                  <select
                    value={form.isActive ? 'active' : 'inactive'}
                    disabled={isEditingSelf}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, isActive: e.target.value === 'active' }))
                    }
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="active">Actif</option>
                    <option value="inactive">Désactivé</option>
                  </select>
                </div>
              </div>

              {!editingUser && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Mot de passe (8 car. min.)
                    </label>
                    <input
                      type="password"
                      required
                      autoComplete="new-password"
                      value={form.password}
                      onChange={(e) => setForm((prev) => ({ ...prev, password: e.target.value }))}
                      className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Confirmer
                    </label>
                    <input
                      type="password"
                      required
                      autoComplete="new-password"
                      value={form.confirmPassword}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, confirmPassword: e.target.value }))
                      }
                      className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                </div>
              )}

              <p className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                {ROLE_DESCRIPTIONS[form.role]}
              </p>

              <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  disabled={saving}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
                >
                  {saving
                    ? 'Enregistrement...'
                    : editingUser
                      ? 'Enregistrer'
                      : 'Créer le compte'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {passwordTarget && (
        <div
          className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setPasswordTarget(null)}
        >
          <div
            className="animate-scale-in w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Réinitialiser le mot de passe
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Compte : {passwordTarget.name} ({passwordTarget.email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPasswordTarget(null)}
                aria-label="Fermer"
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {passwordError && (
              <div
                role="alert"
                className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
              >
                {passwordError}
              </div>
            )}

            <form onSubmit={(e) => void handleResetPassword(e)} className="space-y-4" noValidate>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Nouveau mot de passe (8 car. min.)
                </label>
                <input
                  type="password"
                  required
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Confirmer le mot de passe
                </label>
                <input
                  type="password"
                  required
                  autoComplete="new-password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setPasswordTarget(null)}
                  disabled={resettingPassword}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={resettingPassword}
                  className="rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
                >
                  {resettingPassword ? 'Mise à jour...' : 'Mettre à jour'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Supprimer cet utilisateur ?"
        description={
          deleteTarget
            ? `Le compte « ${deleteTarget.name} » (${deleteTarget.email}) sera définitivement supprimé et ne pourra plus se connecter.`
            : ''
        }
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
