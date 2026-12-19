import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  ChevronDown,
  CreditCard,
  FileText,
  FolderOpen,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  Receipt,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { BrandMark } from '../components/BrandMark';
import { Avatar } from '../components/ui/Avatar';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { api } from '../services/api';
import type { AppNotification } from '../types';
import { formatDateFr } from '../utils/format';
import { canAccessPath, isManagerOrAdmin, ROLE_LABELS } from '../utils/permissions';

interface NavItem {
  to: string;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Tableau de bord', shortLabel: 'Tableau', icon: LayoutDashboard },
  {
    to: '/personnels',
    label: 'Personnels Expert Digital',
    shortLabel: 'Personnels',
    icon: Users,
  },
  { to: '/clients', label: 'Clients', shortLabel: 'Clients', icon: Building2 },
  { to: '/calendrier', label: 'Calendrier', shortLabel: 'Calendrier', icon: CalendarDays },
  { to: '/devis', label: 'Devis', shortLabel: 'Devis', icon: FileText },
  { to: '/facturation', label: 'Facturation', shortLabel: 'Factures', icon: Receipt },
  { to: '/paiements', label: 'Paiements', shortLabel: 'Paiements', icon: CreditCard },
  { to: '/finances', label: 'Finances', shortLabel: 'Finances', icon: TrendingUp },
  { to: '/documents', label: 'Documents', shortLabel: 'Stockage', icon: FolderOpen },
  { to: '/packs', label: 'Nos Packs', shortLabel: 'Packs', icon: Package },
  { to: '/rapports', label: 'Rapports', shortLabel: 'Rapports', icon: BarChart3 },
  { to: '/assistant-ia', label: 'Assistant IA', shortLabel: 'IA', icon: Sparkles },
  { to: '/studio-ia', label: 'Studio IA', shortLabel: 'Studio', icon: PenTool },
  { to: '/utilisateurs', label: 'Utilisateurs', shortLabel: 'Comptes', icon: ShieldCheck },
  { to: '/parametres', label: 'Paramètres', shortLabel: 'Paramètres', icon: Settings },
];

const PAGE_TITLES: Record<string, string> = {
  '/': 'Tableau de bord',
  '/personnels': 'Personnels Expert Digital',
  '/clients': 'Clients',
  '/calendrier': 'Calendrier',
  '/devis': 'Devis',
  '/facturation': 'Facturation',
  '/paiements': 'Suivi des paiements',
  '/finances': 'Finances',
  '/documents': 'Espace de stockage',
  '/packs': 'Nos Packs',
  '/rapports': 'Rapports',
  '/assistant-ia': 'Assistant IA',
  '/studio-ia': 'Studio IA Marketing',
  '/utilisateurs': 'Utilisateurs et rôles',
  '/parametres': 'Paramètres',
};

interface SearchResult {
  id: string;
  title: string;
  subtitle: string;
  group: 'Client' | 'Personnel' | 'Pack' | 'Calendrier' | 'Devis' | 'Facture' | 'Paiement' | 'Finance' | 'Document';
  target: string;
}

export function DashboardLayout({ children }: { children: ReactNode }) {
  const { user, settings, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { showToast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);

  const profileRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);

  const pageTitle = PAGE_TITLES[location.pathname] || 'Expert Digital';
  const companyName = settings?.companyName || 'Expert Digital';

  useEffect(() => {
    setMobileOpen(false);
    setProfileMenuOpen(false);
    setNotifOpen(false);
    setSearchOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
        setProfileMenuOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setNotifOpen(false);
      }
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    let active = true;
    const loadNotifs = async () => {
      try {
        const res = await api.getNotifications();
        if (active) setNotifications(res.items);
      } catch {
        // non-fatal
      }
    };
    void loadNotifs();
    return () => {
      active = false;
    };
  }, [location.pathname]);

  useEffect(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) {
      setSearchResults([]);
      setSearchLoading(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearchLoading(true);
      try {
        const canManage = isManagerOrAdmin(user?.role);
        const [clientsRes, staffRes, packsRes, eventsRes, quotesRes, invoicesRes, paymentsRes, financesRes, docsRes] = await Promise.all([
          api.getClients(),
          canManage ? api.getPersonnels() : Promise.resolve({ items: [] }),
          api.getPacks(),
          api.getEvents(),
          api.getQuotes(),
          api.getInvoices(),
          api.getPayments(),
          canManage ? api.getFinances('year') : Promise.resolve({ entries: [] }),
          api.getDocuments(),
        ]);
        if (cancelled) return;
        const results: SearchResult[] = [];
        for (const c of clientsRes.items) {
          if (
            c.companyName.toLowerCase().includes(q) ||
            c.contactName.toLowerCase().includes(q) ||
            c.email.toLowerCase().includes(q)
          ) {
            results.push({
              id: c.id,
              title: c.companyName,
              subtitle: `${c.contactName} · ${c.industry}`,
              group: 'Client',
              target: `/clients?q=${encodeURIComponent(c.companyName)}`,
            });
          }
        }
        for (const p of staffRes.items) {
          if (
            p.fullName.toLowerCase().includes(q) ||
            p.email.toLowerCase().includes(q) ||
            p.position.toLowerCase().includes(q)
          ) {
            results.push({
              id: p.id,
              title: p.fullName,
              subtitle: `${p.position} · ${p.department}`,
              group: 'Personnel',
              target: `/personnels?q=${encodeURIComponent(p.fullName)}`,
            });
          }
        }
        for (const pack of packsRes.items) {
          if (pack.name.toLowerCase().includes(q) || pack.code.toLowerCase().includes(q)) {
            results.push({
              id: pack.id,
              title: `${pack.code} — ${pack.name}`,
              subtitle: pack.description,
              group: 'Pack',
              target: '/packs',
            });
          }
        }
        for (const ev of eventsRes.items) {
          if (
            ev.title.toLowerCase().includes(q) ||
            ev.location.toLowerCase().includes(q) ||
            ev.type.toLowerCase().includes(q)
          ) {
            results.push({
              id: ev.id,
              title: ev.title,
              subtitle: `${ev.type} · ${formatDateFr(ev.date)} à ${ev.startTime}`,
              group: 'Calendrier',
              target: `/calendrier?date=${encodeURIComponent(ev.date)}`,
            });
          }
        }
        for (const qu of quotesRes.items) {
          if (
            qu.quoteNumber.toLowerCase().includes(q) ||
            qu.clientName.toLowerCase().includes(q)
          ) {
            results.push({
              id: qu.id,
              title: `${qu.quoteNumber} — ${qu.clientName}`,
              subtitle: `${qu.status} · ${formatDateFr(qu.issueDate)}`,
              group: 'Devis',
              target: `/devis?q=${encodeURIComponent(qu.quoteNumber)}`,
            });
          }
        }
        for (const inv of invoicesRes.items) {
          if (
            inv.invoiceNumber.toLowerCase().includes(q) ||
            inv.clientName.toLowerCase().includes(q)
          ) {
            results.push({
              id: inv.id,
              title: `${inv.invoiceNumber} — ${inv.clientName}`,
              subtitle: `${inv.status} · ${inv.vatStatus}`,
              group: 'Facture',
              target: `/facturation?q=${encodeURIComponent(inv.invoiceNumber)}`,
            });
          }
        }
        for (const pay of paymentsRes.items) {
          if (
            pay.receiptNumber.toLowerCase().includes(q) ||
            pay.clientName.toLowerCase().includes(q) ||
            pay.invoiceNumber.toLowerCase().includes(q) ||
            pay.reference.toLowerCase().includes(q)
          ) {
            results.push({
              id: pay.id,
              title: `${pay.receiptNumber} — ${pay.clientName}`,
              subtitle: `${pay.invoiceNumber} · ${formatDateFr(pay.date)}`,
              group: 'Paiement',
              target: `/paiements?q=${encodeURIComponent(pay.receiptNumber)}`,
            });
          }
        }
        for (const fin of financesRes.entries) {
          if (
            fin.source === 'manual' &&
            (fin.title.toLowerCase().includes(q) ||
              fin.category.toLowerCase().includes(q) ||
              fin.counterparty.toLowerCase().includes(q) ||
              fin.reference.toLowerCase().includes(q))
          ) {
            results.push({
              id: fin.id,
              title: fin.title,
              subtitle: `${fin.type} · ${fin.category} · ${formatDateFr(fin.date)}`,
              group: 'Finance',
              target: `/finances?q=${encodeURIComponent(fin.title)}`,
            });
          }
        }
        for (const doc of docsRes.items) {
          if (
            doc.name.toLowerCase().includes(q) ||
            doc.originalFileName.toLowerCase().includes(q) ||
            doc.clientName.toLowerCase().includes(q) ||
            doc.tags.some((t) => t.toLowerCase().includes(q))
          ) {
            results.push({
              id: doc.id,
              title: doc.name,
              subtitle: `${doc.category}${doc.clientName ? ` · ${doc.clientName}` : ''}`,
              group: 'Document',
              target: `/documents?q=${encodeURIComponent(doc.name)}`,
            });
          }
        }
        setSearchResults(results.slice(0, 8));
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setSearchLoading(false);
      }
    }, 200);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, user?.role]);

  const handleLogout = async () => {
    await logout();
    showToast('Vous avez été déconnecté.', 'info');
    navigate('/connexion', { replace: true });
  };

  return (
    <div className="flex min-h-screen w-full bg-[#F4F6FA] text-slate-900 dark:bg-[#090E1A] dark:text-slate-100">
      {/* Mobile backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/60 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex flex-col border-r border-slate-800/80 bg-[#0B1221] text-slate-200 transition-[width,transform] duration-200 ease-out dark:bg-[#060A13] ${
          collapsed ? 'lg:w-[76px]' : 'lg:w-[264px]'
        } w-[264px] ${mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Brand header */}
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-slate-800/80 px-4">
          <NavLink to="/" className="min-w-0 flex-1 focus:outline-none">
            <BrandMark
              compact={collapsed}
              logoUrl={settings?.logoUrl}
              companyName={companyName}
              inverted
            />
          </NavLink>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Fermer le menu"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation links */}
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Navigation principale">
          {NAV_ITEMS.filter((item) => canAccessPath(user?.role, item.to)).map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  `group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors duration-150 ${
                    collapsed ? 'lg:justify-center lg:px-0' : ''
                  } ${
                    isActive
                      ? 'bg-[#2563EB] text-white shadow-sm'
                      : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                  }`
                }
              >
                <Icon className="h-[18px] w-[18px] shrink-0" />
                <span className={`truncate whitespace-nowrap ${collapsed ? 'lg:hidden' : ''}`}>
                  {item.label}
                </span>
              </NavLink>
            );
          })}
        </nav>

        {/* Collapse toggle (Desktop) */}
        <div className="hidden border-t border-slate-800/80 px-3 py-2 lg:block">
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium text-slate-400 transition-colors hover:bg-slate-800/80 hover:text-white ${
              collapsed ? 'justify-center px-0' : ''
            }`}
            aria-label={collapsed ? 'Agrandir la barre latérale' : 'Réduire la barre latérale'}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4 shrink-0" />
            ) : (
              <>
                <PanelLeftClose className="h-4 w-4 shrink-0" />
                <span className="whitespace-nowrap">Réduire le menu</span>
              </>
            )}
          </button>
        </div>

        {/* Admin profile footer */}
        <div className="border-t border-slate-800/80 p-3">
          <div
            className={`flex items-center gap-3 rounded-lg bg-slate-900/70 p-2.5 ${
              collapsed ? 'lg:justify-center lg:p-2' : ''
            }`}
          >
            <Avatar src={user?.avatarUrl} name={user?.name || 'Admin'} size="sm" />
            <div className={`min-w-0 flex-1 ${collapsed ? 'lg:hidden' : ''}`}>
              <p className="truncate text-sm font-semibold text-white">
                {user?.name || 'Administrateur'}
              </p>
              <p className="truncate text-xs text-slate-400">
                {user?.jobTitle || (user?.role ? ROLE_LABELS[user.role] : 'Utilisateur')}
              </p>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div
        className={`flex min-w-0 flex-1 flex-col transition-[padding-left] duration-200 ease-out ${
          collapsed ? 'lg:pl-[76px]' : 'lg:pl-[264px]'
        }`}
      >
        {/* Topbar */}
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm sm:px-6 dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Ouvrir le menu"
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="truncate whitespace-nowrap text-base font-semibold tracking-tight text-slate-900 sm:text-lg dark:text-white">
              {pageTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Global Search */}
            <div ref={searchRef} className="relative hidden md:block">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={searchQuery}
                  onFocus={() => setSearchOpen(true)}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setSearchOpen(true);
                  }}
                  placeholder="Rechercher client, membre, pack..."
                  className="h-9 w-64 rounded-lg border border-slate-200 bg-slate-50 pr-3 pl-9 text-sm text-slate-900 placeholder-slate-400 transition-colors focus:border-blue-600 focus:bg-white focus:outline-none lg:w-72 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:placeholder-slate-500 dark:focus:border-blue-500 dark:focus:bg-slate-800"
                />
              </div>

              {searchOpen && searchQuery.trim().length >= 2 && (
                <div className="animate-fade-up absolute top-11 right-0 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
                  {searchLoading ? (
                    <p className="px-4 py-3 text-xs text-slate-500">Recherche en cours...</p>
                  ) : searchResults.length === 0 ? (
                    <p className="px-4 py-3 text-xs text-slate-500">
                      Aucun résultat pour « {searchQuery} ».
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                      {searchResults.map((res) => (
                        <li key={`${res.group}-${res.id}`}>
                          <button
                            type="button"
                            onClick={() => {
                              setSearchOpen(false);
                              setSearchQuery('');
                              navigate(res.target);
                            }}
                            className="flex w-full items-start justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-slate-900 dark:text-white">
                                {res.title}
                              </p>
                              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                                {res.subtitle}
                              </p>
                            </div>
                            <span className="shrink-0 text-[11px] font-medium text-slate-400">
                              {res.group}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {/* Theme Quick Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Passer en mode clair' : 'Passer en mode sombre'}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {/* Notifications */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((prev) => !prev)}
                aria-label="Notifications"
                className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <Bell className="h-4 w-4" />
                {notifications.length > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-600 px-1 text-[10px] font-semibold tabular-nums text-white">
                    {notifications.length}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="animate-fade-up absolute top-11 right-0 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl sm:w-96 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Notifications
                    </h2>
                    <span className="text-xs tabular-nums text-slate-500">
                      {notifications.length} alerte{notifications.length > 1 ? 's' : ''}
                    </span>
                  </div>
                  {notifications.length === 0 ? (
                    <p className="px-4 py-6 text-center text-sm text-slate-500">
                      Aucune notification en cours.
                    </p>
                  ) : (
                    <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
                      {notifications.map((n) => (
                        <li key={n.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setNotifOpen(false);
                              navigate(n.targetPath);
                            }}
                            className="block w-full px-4 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-semibold text-slate-900 dark:text-white">
                                {n.title}
                              </p>
                              <span className="shrink-0 tabular-nums text-[11px] text-slate-400">
                                {formatDateFr(n.date)}
                              </span>
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                              {n.message}
                            </p>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>

            {/* Admin Avatar Dropdown */}
            <div ref={profileRef} className="relative">
              <button
                type="button"
                onClick={() => setProfileMenuOpen((prev) => !prev)}
                className="flex items-center gap-2.5 rounded-lg p-1 pr-2 transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-haspopup="menu"
                aria-expanded={profileMenuOpen}
              >
                <Avatar src={user?.avatarUrl} name={user?.name || 'Admin'} size="sm" />
                <span className="hidden max-w-[140px] truncate whitespace-nowrap text-sm font-medium text-slate-800 sm:block dark:text-slate-100">
                  {user?.name || 'Administrateur'}
                </span>
                <ChevronDown className="hidden h-4 w-4 text-slate-400 sm:block" />
              </button>

              {profileMenuOpen && (
                <div
                  role="menu"
                  className="animate-fade-up absolute top-12 right-0 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white py-1.5 shadow-xl dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="border-b border-slate-100 px-3.5 py-2.5 dark:border-slate-800">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                      {user?.name}
                    </p>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                      {user?.email}
                    </p>
                    {user?.role && (
                      <p className="mt-1 text-[11px] font-medium text-blue-600 dark:text-blue-400">
                        {ROLE_LABELS[user.role]}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      navigate('/parametres');
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-sm text-slate-700 transition-colors hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <UserCog className="h-4 w-4 text-slate-400" />
                    <span>Mon profil et paramètres</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleLogout()}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-sm text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>Déconnexion</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Viewport */}
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div key={location.pathname} className="animate-fade-up">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
