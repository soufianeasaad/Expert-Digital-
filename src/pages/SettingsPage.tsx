import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Building2, KeyRound, Moon, Save, SlidersHorizontal, Sun, Upload, User } from 'lucide-react';
import { Avatar } from '../components/ui/Avatar';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { api } from '../services/api';
import { readImageFileAsDataUrl } from '../utils/format';
import { ROLE_LABELS } from '../utils/permissions';

const companySchema = z.object({
  companyName: z.string().trim().min(2, "Le nom de l'entreprise est requis."),
  logoUrl: z.string().trim().optional().default(''),
  address: z.string().trim().min(3, "L'adresse est requise."),
  email: z.string().trim().email('E-mail professionnel invalide.'),
  phone: z.string().trim().min(6, 'Numéro de téléphone invalide.'),
  description: z.string().trim().min(5, 'Description requise.'),
});

const profileSchema = z.object({
  name: z.string().trim().min(2, 'Le nom complet est requis.'),
  email: z.string().trim().email('Adresse e-mail invalide.'),
  avatarUrl: z.string().trim().optional().default(''),
});

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Saisissez le mot de passe actuel.'),
    newPassword: z.string().min(8, '8 caractères minimum.'),
    confirmPassword: z.string().min(1, 'Confirmez le nouveau mot de passe.'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Les nouveaux mots de passe ne correspondent pas.',
    path: ['confirmPassword'],
  });

type CompanyValues = z.infer<typeof companySchema>;
type ProfileValues = z.infer<typeof profileSchema>;
type PasswordValues = z.infer<typeof passwordSchema>;

export function SettingsPage() {
  const { user, settings, setUser, setSettings, authStatus } = useAuth();
  const { theme, density, setTheme, setDensity } = useTheme();
  const { showToast } = useToast();
  const isAdmin = user?.role === 'admin';

  const logoInputRef = useRef<HTMLInputElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const [prefs, setPrefs] = useState({
    language: (settings?.language || 'fr') as 'fr' | 'en',
    notificationsEnabled: settings?.notificationsEnabled ?? true,
    emailReportsEnabled: settings?.emailReportsEnabled ?? true,
    renewalAlertsEnabled: settings?.renewalAlertsEnabled ?? true,
  });
  const [savingPrefs, setSavingPrefs] = useState(false);

  const companyForm = useForm<CompanyValues>({
    resolver: zodResolver(companySchema),
    defaultValues: {
      companyName: settings?.companyName || 'Expert Digital',
      logoUrl: settings?.logoUrl || '',
      address: settings?.address || '',
      email: settings?.email || '',
      phone: settings?.phone || '',
      description: settings?.description || '',
    },
  });

  const profileForm = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      name: user?.name || '',
      email: user?.email || '',
      avatarUrl: user?.avatarUrl || '',
    },
  });

  const passwordForm = useForm<PasswordValues>({
    resolver: zodResolver(passwordSchema),
    defaultValues: {
      currentPassword: '',
      newPassword: '',
      confirmPassword: '',
    },
  });

  useEffect(() => {
    const loadSettings = async () => {
      try {
        const res = await api.getSettings();
        setSettings(res.settings);
        companyForm.reset({
          companyName: res.settings.companyName,
          logoUrl: res.settings.logoUrl,
          address: res.settings.address,
          email: res.settings.email,
          phone: res.settings.phone,
          description: res.settings.description,
        });
        setPrefs({
          language: res.settings.language,
          notificationsEnabled: res.settings.notificationsEnabled,
          emailReportsEnabled: res.settings.emailReportsEnabled,
          renewalAlertsEnabled: res.settings.renewalAlertsEnabled,
        });
      } catch {
        // use context defaults
      }
    };
    void loadSettings();
  }, [companyForm, setSettings]);

  useEffect(() => {
    if (user) {
      profileForm.reset({
        name: user.name,
        email: user.email,
        avatarUrl: user.avatarUrl,
      });
    }
  }, [profileForm, user]);

  const handleSaveCompany = async (values: CompanyValues) => {
    try {
      const res = await api.updateSettings({
        ...values,
        logoUrl: values.logoUrl || '',
        language: prefs.language,
        theme,
        density,
        notificationsEnabled: prefs.notificationsEnabled,
        emailReportsEnabled: prefs.emailReportsEnabled,
        renewalAlertsEnabled: prefs.renewalAlertsEnabled,
      });
      setSettings(res.settings);
      showToast('Informations de l’entreprise enregistrées.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur de sauvegarde.', 'error');
    }
  };

  const handleSaveProfile = async (values: ProfileValues) => {
    try {
      const res = await api.updateProfile({
        name: values.name,
        email: values.email,
        avatarUrl: values.avatarUrl || '',
      });
      setUser(res.user);
      showToast('Profil mis à jour.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur de mise à jour du profil.', 'error');
    }
  };

  const handleChangePassword = async (values: PasswordValues) => {
    try {
      await api.changePassword({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });
      passwordForm.reset();
      showToast('Mot de passe modifié avec succès.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur de modification du mot de passe.', 'error');
    }
  };

  const handleSavePreferences = async () => {
    setSavingPrefs(true);
    try {
      const currentCompany = companyForm.getValues();
      const res = await api.updateSettings({
        companyName: currentCompany.companyName || settings?.companyName || 'Expert Digital',
        logoUrl: currentCompany.logoUrl || '',
        address: currentCompany.address || settings?.address || 'Paris, France',
        email: currentCompany.email || settings?.email || 'contact@expertdigital.fr',
        phone: currentCompany.phone || settings?.phone || '+33 1 86 95 42 10',
        description:
          currentCompany.description || settings?.description || 'Agence digitale Expert Digital',
        language: prefs.language,
        theme,
        density,
        notificationsEnabled: prefs.notificationsEnabled,
        emailReportsEnabled: prefs.emailReportsEnabled,
        renewalAlertsEnabled: prefs.renewalAlertsEnabled,
      });
      setSettings(res.settings);
      showToast('Préférences enregistrées.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur de sauvegarde.', 'error');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleImagePick = async (
    e: ChangeEvent<HTMLInputElement>,
    onLoaded: (dataUrl: string) => void
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readImageFileAsDataUrl(file, 400);
      onLoaded(dataUrl);
      showToast('Image chargée. Pensez à enregistrer les modifications.', 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Image invalide.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const watchedLogo = companyForm.watch('logoUrl');
  const watchedAvatar = profileForm.watch('avatarUrl');
  const watchedAdminName = profileForm.watch('name');

  return (
    <div className="space-y-6">
      {/* 1. Informations de l'entreprise */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-5 flex items-center gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <Building2 className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Informations de l'entreprise
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Identité affichée dans la barre latérale et sur vos exports officiels.
            </p>
          </div>
        </div>

        {!isAdmin && (
          <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
            Consultation seule. La modification des informations de l’entreprise est réservée à l’administrateur.
          </div>
        )}

        <form onSubmit={companyForm.handleSubmit(handleSaveCompany)} className="space-y-4" noValidate>
          <fieldset disabled={!isAdmin} className="grid grid-cols-1 gap-4 md:grid-cols-2 disabled:opacity-75">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Nom de l'entreprise
              </label>
              <input
                type="text"
                {...companyForm.register('companyName')}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              {companyForm.formState.errors.companyName && (
                <p className="mt-1 text-xs text-rose-600">
                  {companyForm.formState.errors.companyName.message}
                </p>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                E-mail professionnel
              </label>
              <input
                type="email"
                {...companyForm.register('email')}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              {companyForm.formState.errors.email && (
                <p className="mt-1 text-xs text-rose-600">
                  {companyForm.formState.errors.email.message}
                </p>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Téléphone
              </label>
              <input
                type="tel"
                {...companyForm.register('phone')}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Adresse
              </label>
              <input
                type="text"
                {...companyForm.register('address')}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div className="md:col-span-2">
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Logo de l'entreprise
              </label>
              <div className="flex flex-wrap items-center gap-3">
                {watchedLogo ? (
                  <img
                    src={watchedLogo}
                    alt="Logo"
                    referrerPolicy="no-referrer"
                    className="h-11 w-11 rounded-lg object-cover ring-1 ring-slate-200 dark:ring-slate-700"
                  />
                ) : (
                  <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#0B1221] text-xs font-bold text-white">
                    ED
                  </div>
                )}
                <input
                  type="text"
                  placeholder="URL du logo (optionnel)"
                  {...companyForm.register('logoUrl')}
                  className="h-10 min-w-[200px] flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) =>
                    void handleImagePick(e, (url) =>
                      companyForm.setValue('logoUrl', url, { shouldDirty: true })
                    )
                  }
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Importer</span>
                </button>
              </div>
            </div>

            <div className="md:col-span-2">
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Description de l'entreprise
              </label>
              <textarea
                rows={3}
                {...companyForm.register('description')}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </fieldset>

          {isAdmin && (
            <div className="flex justify-end border-t border-slate-100 pt-4 dark:border-slate-800">
              <button
                type="submit"
                disabled={companyForm.formState.isSubmitting}
                className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                <span>Enregistrer l'entreprise</span>
              </button>
            </div>
          )}
        </form>
      </section>

      {/* 2. Compte administrateur + Mot de passe */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-5 flex items-center gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <User className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Paramètres du compte
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Profil du compte connecté{user?.role ? ` · ${ROLE_LABELS[user.role]}` : ''}
              </p>
            </div>
          </div>

          <form onSubmit={profileForm.handleSubmit(handleSaveProfile)} className="space-y-4" noValidate>
            <div className="flex items-center gap-4">
              <Avatar src={watchedAvatar} name={watchedAdminName || 'Admin'} size="xl" />
              <div className="flex flex-wrap gap-2">
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) =>
                    void handleImagePick(e, (url) =>
                      profileForm.setValue('avatarUrl', url, { shouldDirty: true })
                    )
                  }
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Changer la photo</span>
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Nom complet
              </label>
              <input
                type="text"
                {...profileForm.register('name')}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              {profileForm.formState.errors.name && (
                <p className="mt-1 text-xs text-rose-600">
                  {profileForm.formState.errors.name.message}
                </p>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Adresse e-mail
              </label>
              <input
                type="email"
                {...profileForm.register('email')}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              {profileForm.formState.errors.email && (
                <p className="mt-1 text-xs text-rose-600">
                  {profileForm.formState.errors.email.message}
                </p>
              )}
            </div>

            <div className="flex justify-end border-t border-slate-100 pt-4 dark:border-slate-800">
              <button
                type="submit"
                disabled={profileForm.formState.isSubmitting}
                className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                <span>Mettre à jour le profil</span>
              </button>
            </div>
          </form>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-5 flex items-center gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Modification du mot de passe
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Stocké de manière sécurisée avec empreinte cryptographique
              </p>
            </div>
          </div>

          {authStatus?.configuredViaEnv && user?.role === 'admin' ? (
            <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
              Le mot de passe administrateur est actuellement piloté par la variable d'environnement{' '}
              <span className="font-mono text-xs font-semibold">ADMIN_PASSWORD</span>. Mettez-le à
              jour directement dans les secrets du projet.
            </p>
          ) : (
            <form
              onSubmit={passwordForm.handleSubmit(handleChangePassword)}
              className="space-y-4"
              noValidate
            >
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Mot de passe actuel
                </label>
                <input
                  type="password"
                  autoComplete="current-password"
                  {...passwordForm.register('currentPassword')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {passwordForm.formState.errors.currentPassword && (
                  <p className="mt-1 text-xs text-rose-600">
                    {passwordForm.formState.errors.currentPassword.message}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Nouveau mot de passe (8 caractères min.)
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  {...passwordForm.register('newPassword')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {passwordForm.formState.errors.newPassword && (
                  <p className="mt-1 text-xs text-rose-600">
                    {passwordForm.formState.errors.newPassword.message}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Confirmer le nouveau mot de passe
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  {...passwordForm.register('confirmPassword')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {passwordForm.formState.errors.confirmPassword && (
                  <p className="mt-1 text-xs text-rose-600">
                    {passwordForm.formState.errors.confirmPassword.message}
                  </p>
                )}
              </div>

              <div className="flex justify-end border-t border-slate-100 pt-4 dark:border-slate-800">
                <button
                  type="submit"
                  disabled={passwordForm.formState.isSubmitting}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0B1221] px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8]"
                >
                  <KeyRound className="h-4 w-4" />
                  <span>Modifier le mot de passe</span>
                </button>
              </div>
            </form>
          )}
        </section>
      </div>

      {/* 3. Préférences d'affichage & Notifications */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-5 flex items-center gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <SlidersHorizontal className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Préférences
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Apparence, langue, densité des tableaux et alertes
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="space-y-4">
            <div>
              <p className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                Apparence
              </p>
              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-medium transition-colors ${
                    theme === 'light'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                  <span>Mode clair</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('dark')}
                  className={`inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-medium transition-colors ${
                    theme === 'dark'
                      ? 'bg-[#0B1221] text-white shadow-sm'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" />
                  <span>Mode sombre</span>
                </button>
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                Densité des tableaux
              </p>
              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setDensity('comfortable')}
                  className={`rounded-md px-3.5 py-2 text-xs font-medium transition-colors ${
                    density === 'comfortable'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Confortable
                </button>
                <button
                  type="button"
                  onClick={() => setDensity('compact')}
                  className={`rounded-md px-3.5 py-2 text-xs font-medium transition-colors ${
                    density === 'compact'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Compacte
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="pref-lang"
                className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Langue de l'interface
              </label>
              <select
                id="pref-lang"
                value={prefs.language}
                onChange={(e) =>
                  setPrefs((prev) => ({
                    ...prev,
                    language: e.target.value === 'en' ? 'en' : 'fr',
                  }))
                }
                className="h-10 w-full max-w-xs rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="fr">Français</option>
                <option value="en">English</option>
              </select>
            </div>
          </div>

          <div className="space-y-3.5">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Notifications
            </p>
            <label className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border border-slate-200 p-3.5 dark:border-slate-800">
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-white">
                  Notifications in-app
                </p>
                <p className="text-xs text-slate-500">
                  Afficher les alertes d'activité dans la barre supérieure.
                </p>
              </div>
              <input
                type="checkbox"
                checked={prefs.notificationsEnabled}
                onChange={(e) =>
                  setPrefs((prev) => ({ ...prev, notificationsEnabled: e.target.checked }))
                }
                className="mt-1 h-4 w-4 accent-[#2563EB]"
              />
            </label>

            <label className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border border-slate-200 p-3.5 dark:border-slate-800">
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-white">
                  Alertes de renouvellement
                </p>
                <p className="text-xs text-slate-500">
                  Signaler les contrats arrivant à échéance sous 45 jours.
                </p>
              </div>
              <input
                type="checkbox"
                checked={prefs.renewalAlertsEnabled}
                onChange={(e) =>
                  setPrefs((prev) => ({ ...prev, renewalAlertsEnabled: e.target.checked }))
                }
                className="mt-1 h-4 w-4 accent-[#2563EB]"
              />
            </label>

            <label className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border border-slate-200 p-3.5 dark:border-slate-800">
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-white">
                  Synthèse hebdomadaire
                </p>
                <p className="text-xs text-slate-500">
                  Activer la préférence de réception des rapports récapitulatifs.
                </p>
              </div>
              <input
                type="checkbox"
                checked={prefs.emailReportsEnabled}
                onChange={(e) =>
                  setPrefs((prev) => ({ ...prev, emailReportsEnabled: e.target.checked }))
                }
                className="mt-1 h-4 w-4 accent-[#2563EB]"
              />
            </label>
          </div>
        </div>

        {isAdmin ? (
          <div className="mt-6 flex justify-end border-t border-slate-100 pt-4 dark:border-slate-800">
            <button
              type="button"
              disabled={savingPrefs}
              onClick={() => void handleSavePreferences()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              <span>{savingPrefs ? 'Enregistrement...' : 'Enregistrer les préférences'}</span>
            </button>
          </div>
        ) : (
          <p className="mt-6 border-t border-slate-100 pt-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            Le thème et la densité sont appliqués immédiatement sur votre poste. Les notifications globales sont gérées par l’administrateur.
          </p>
        )}
      </section>
    </div>
  );
}
