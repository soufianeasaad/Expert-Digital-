import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

const LOGIN_STUDIO_IMAGE = '/src/assets/images/login_agency_studio_1797690732360.jpg';

const loginSchema = z.object({
  email: z.string().trim().email('Adresse e-mail invalide.'),
  password: z.string().min(1, 'Veuillez saisir votre mot de passe.'),
});

const setupSchema = z
  .object({
    name: z.string().trim().min(2, 'Le nom complet doit contenir au moins 2 caractères.'),
    email: z.string().trim().email('Adresse e-mail invalide.'),
    password: z
      .string()
      .min(8, 'Le mot de passe doit contenir au moins 8 caractères.'),
    confirmPassword: z.string().min(1, 'Veuillez confirmer votre mot de passe.'),
  })
  .refine((val) => val.password === val.confirmPassword, {
    message: 'Les mots de passe ne correspondent pas.',
    path: ['confirmPassword'],
  });

type LoginFormValues = z.infer<typeof loginSchema>;
type SetupFormValues = z.infer<typeof setupSchema>;

export function LoginPage() {
  const { authStatus, isAuthenticated, login, setup } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const setupRequired = Boolean(authStatus?.setupRequired);

  const loginForm = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: authStatus?.defaultEmail || 'asaadsoufiane31@gmail.com',
      password: '',
    },
  });

  const setupForm = useForm<SetupFormValues>({
    resolver: zodResolver(setupSchema),
    defaultValues: {
      name: 'Soufiane Asaad',
      email: authStatus?.defaultEmail || 'asaadsoufiane31@gmail.com',
      password: '',
      confirmPassword: '',
    },
  });

  useEffect(() => {
    if (authStatus?.defaultEmail) {
      loginForm.setValue('email', authStatus.defaultEmail);
      setupForm.setValue('email', authStatus.defaultEmail);
    }
  }, [authStatus?.defaultEmail, loginForm, setupForm]);

  useEffect(() => {
    if (isAuthenticated) {
      navigate('/', { replace: true });
    }
  }, [isAuthenticated, navigate]);

  const handleLogin = async (values: LoginFormValues) => {
    setServerError(null);
    try {
      await login(values.email, values.password);
      showToast('Connexion réussie. Bienvenue sur Expert Digital.', 'success');
      navigate('/', { replace: true });
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Identifiants incorrects.');
    }
  };

  const handleSetup = async (values: SetupFormValues) => {
    setServerError(null);
    try {
      await setup(values.name, values.email, values.password);
      showToast('Compte administrateur configuré avec succès.', 'success');
      navigate('/', { replace: true });
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : 'Impossible de créer le compte administrateur.'
      );
    }
  };

  return (
    <div className="grid min-h-screen w-full grid-cols-1 bg-[#F4F6FA] lg:grid-cols-12 dark:bg-[#090E1A]">
      {/* Left architectural brand panel */}
      <div className="relative hidden overflow-hidden bg-[#0B1221] lg:col-span-6 lg:flex lg:flex-col lg:justify-between xl:col-span-7">
        {!heroImgFailed && (
          <img
            src={LOGIN_STUDIO_IMAGE}
            alt="Studio d'agence Expert Digital"
            referrerPolicy="no-referrer"
            onError={() => setHeroImgFailed(true)}
            className="absolute inset-0 h-full w-full object-cover object-center opacity-80"
          />
        )}
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#0B1221] via-[#0B1221]/65 to-[#0B1221]/45"
          aria-hidden="true"
        />

        <div className="relative z-10 p-10 xl:p-14">
          <BrandMark companyName={authStatus?.companyName || 'Expert Digital'} inverted />
        </div>

        <div className="relative z-10 max-w-xl p-10 xl:p-14">
          <h1
            className="text-3xl font-bold leading-tight tracking-tight text-white xl:text-4xl"
            style={{ textWrap: 'balance' }}
          >
            Pilotez chaque pôle de votre agence depuis un espace unifié.
          </h1>
          <p className="mt-4 text-base leading-relaxed text-slate-300">
            Centralisez vos équipes, vos contrats clients, vos packs de services et vos rapports
            financiers dans une interface conçue pour les dirigeants d’agence digitale.
          </p>

          <div className="mt-8 grid grid-cols-3 gap-6 border-t border-white/15 pt-6 text-slate-200">
            <div>
              <p className="text-sm font-semibold text-white">Réseaux sociaux</p>
              <p className="mt-1 text-xs text-slate-400">Stratégie & contenus</p>
            </div>
            <div>
              <p className="text-sm font-semibold text-white">Web & SEO</p>
              <p className="mt-1 text-xs text-slate-400">Sites & visibilité</p>
            </div>
            <div>
              <p className="text-sm font-semibold text-white">Acquisition SEA</p>
              <p className="mt-1 text-xs text-slate-400">Google Ads & ROI</p>
            </div>
          </div>
        </div>
      </div>

      {/* Right auth form panel */}
      <div className="flex flex-col items-center justify-center px-6 py-12 sm:px-10 lg:col-span-6 xl:col-span-5">
        <div className="w-full max-w-[420px]">
          <div className="mb-8 lg:hidden">
            <BrandMark
              companyName={authStatus?.companyName || 'Expert Digital'}
              inverted={false}
            />
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-7 shadow-sm sm:p-8 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-6">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
                {setupRequired ? (
                  <ShieldCheck className="h-5 w-5" />
                ) : (
                  <Lock className="h-5 w-5" />
                )}
              </div>
              <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                {setupRequired ? 'Configuration initiale' : 'Connexion'}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                {setupRequired
                  ? 'Définissez les identifiants du compte administrateur principal pour sécuriser votre espace Expert Digital.'
                  : 'Connectez-vous avec votre compte administrateur, manager ou employé pour accéder à l’agence.'}
              </p>
            </div>

            {serverError && (
              <div
                role="alert"
                className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
              >
                {serverError}
              </div>
            )}

            {setupRequired ? (
              <form onSubmit={setupForm.handleSubmit(handleSetup)} className="space-y-4" noValidate>
                <div>
                  <label
                    htmlFor="setup-name"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Nom complet
                  </label>
                  <input
                    id="setup-name"
                    type="text"
                    autoComplete="name"
                    {...setupForm.register('name')}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  {setupForm.formState.errors.name && (
                    <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                      {setupForm.formState.errors.name.message}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="setup-email"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Adresse e-mail
                  </label>
                  <input
                    id="setup-email"
                    type="email"
                    autoComplete="email"
                    {...setupForm.register('email')}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  {setupForm.formState.errors.email && (
                    <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                      {setupForm.formState.errors.email.message}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="setup-password"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Mot de passe (8 caractères minimum)
                  </label>
                  <div className="relative">
                    <input
                      id="setup-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      {...setupForm.register('password')}
                      className="h-10 w-full rounded-lg border border-slate-200 bg-white pr-10 pl-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Masquer' : 'Afficher'}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {setupForm.formState.errors.password && (
                    <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                      {setupForm.formState.errors.password.message}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="setup-confirm"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Confirmer le mot de passe
                  </label>
                  <input
                    id="setup-confirm"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    {...setupForm.register('confirmPassword')}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  {setupForm.formState.errors.confirmPassword && (
                    <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                      {setupForm.formState.errors.confirmPassword.message}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={setupForm.formState.isSubmitting}
                  className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-60"
                >
                  <span>
                    {setupForm.formState.isSubmitting
                      ? 'Configuration...'
                      : 'Créer le compte administrateur'}
                  </span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>
            ) : (
              <form onSubmit={loginForm.handleSubmit(handleLogin)} className="space-y-4" noValidate>
                <div>
                  <label
                    htmlFor="login-email"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Adresse e-mail
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    {...loginForm.register('email')}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  {loginForm.formState.errors.email && (
                    <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                      {loginForm.formState.errors.email.message}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Mot de passe
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      {...loginForm.register('password')}
                      className="h-10 w-full rounded-lg border border-slate-200 bg-white pr-10 pl-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Masquer' : 'Afficher'}
                      className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {loginForm.formState.errors.password && (
                    <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">
                      {loginForm.formState.errors.password.message}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={loginForm.formState.isSubmitting}
                  className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-60"
                >
                  <span>
                    {loginForm.formState.isSubmitting ? 'Connexion...' : 'Se connecter'}
                  </span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>
            )}
          </div>

          <p className="mt-6 text-center text-xs text-slate-500 dark:text-slate-400">
            Accès protégé par session JWT · {authStatus?.companyName || 'Expert Digital'}
          </p>
        </div>
      </div>
    </div>
  );
}
