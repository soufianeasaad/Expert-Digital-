import { Link, BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import type { ReactNode } from 'react';
import { ShieldAlert } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './context/ToastContext';
import { DashboardLayout } from './layouts/DashboardLayout';
import { AiAssistantPage } from './pages/AiAssistantPage';
import { CalendarPage } from './pages/CalendarPage';
import { ClientsPage } from './pages/ClientsPage';
import { ContentStudioPage } from './pages/ContentStudioPage';
import { DashboardPage } from './pages/DashboardPage';
import { DocumentsPage } from './pages/DocumentsPage';
import { FinancesPage } from './pages/FinancesPage';
import { InvoicesPage } from './pages/InvoicesPage';
import { LoginPage } from './pages/LoginPage';
import { PacksPage } from './pages/PacksPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { PersonnelsPage } from './pages/PersonnelsPage';
import { QuotesPage } from './pages/QuotesPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { UsersPage } from './pages/UsersPage';
import type { UserRole } from './types';
import { ROLE_LABELS } from './utils/permissions';

function ProtectedShell({
  children,
  allowedRoles,
}: {
  children: ReactNode;
  allowedRoles?: UserRole[];
}) {
  const { isAuthenticated, isChecking, user } = useAuth();

  if (isChecking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F6FA] dark:bg-[#090E1A]">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-[#2563EB]" />
          <p className="text-xs font-medium text-slate-500">Chargement d’Expert Digital...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/connexion" replace />;
  }

  if (allowedRoles && (!user || !allowedRoles.includes(user.role))) {
    return (
      <DashboardLayout>
        <div className="mx-auto max-w-lg rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            Accès restreint
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Votre rôle actuel ({user ? ROLE_LABELS[user.role] : 'Utilisateur'}) ne permet pas
            d’accéder à ce module. Contactez un administrateur si vous avez besoin de droits
            supplémentaires.
          </p>
          <Link
            to="/"
            className="mt-6 inline-flex items-center justify-center rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8]"
          >
            Retour au tableau de bord
          </Link>
        </div>
      </DashboardLayout>
    );
  }

  return <DashboardLayout>{children}</DashboardLayout>;
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/connexion" element={<LoginPage />} />
              <Route
                path="/"
                element={
                  <ProtectedShell>
                    <DashboardPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/personnels"
                element={
                  <ProtectedShell allowedRoles={['admin', 'manager']}>
                    <PersonnelsPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/clients"
                element={
                  <ProtectedShell>
                    <ClientsPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/calendrier"
                element={
                  <ProtectedShell>
                    <CalendarPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/devis"
                element={
                  <ProtectedShell>
                    <QuotesPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/facturation"
                element={
                  <ProtectedShell>
                    <InvoicesPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/paiements"
                element={
                  <ProtectedShell>
                    <PaymentsPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/finances"
                element={
                  <ProtectedShell allowedRoles={['admin', 'manager']}>
                    <FinancesPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/documents"
                element={
                  <ProtectedShell>
                    <DocumentsPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/packs"
                element={
                  <ProtectedShell>
                    <PacksPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/rapports"
                element={
                  <ProtectedShell allowedRoles={['admin', 'manager']}>
                    <ReportsPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/assistant-ia"
                element={
                  <ProtectedShell allowedRoles={['admin', 'manager', 'employee']}>
                    <AiAssistantPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/studio-ia"
                element={
                  <ProtectedShell allowedRoles={['admin', 'manager', 'employee']}>
                    <ContentStudioPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/utilisateurs"
                element={
                  <ProtectedShell allowedRoles={['admin']}>
                    <UsersPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/parametres"
                element={
                  <ProtectedShell>
                    <SettingsPage />
                  </ProtectedShell>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
