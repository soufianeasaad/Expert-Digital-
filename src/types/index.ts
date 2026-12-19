export type StaffStatus = 'Actif' | 'Inactif';
export type ClientStatus = 'Actif' | 'En attente' | 'Inactif';
export type ContractType = 'CDI' | 'CDD' | 'Freelance' | 'Stage';
export type PackIconKey = 'share' | 'code' | 'search' | 'target' | 'layers' | 'megaphone';
export type DashboardPeriod = 'week' | 'month' | '3months' | 'year' | 'custom';
export type ThemeMode = 'light' | 'dark';
export type DensityMode = 'comfortable' | 'compact';

export type UserRole = 'admin' | 'manager' | 'employee';

export interface SafeUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  jobTitle: string;
  avatarUrl: string;
  isActive: boolean;
  lastLoginAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuthStatusResponse {
  setupRequired: boolean;
  configuredViaEnv: boolean;
  defaultEmail: string;
  companyName: string;
}

export interface Personnel {
  id: string;
  fullName: string;
  photoUrl: string;
  email: string;
  phone: string;
  position: string;
  department: string;
  hireDate: string;
  contractType: ContractType;
  salary: number;
  status: StaffStatus;
  createdAt: string;
  updatedAt: string;
}

export interface Pack {
  id: string;
  code: string;
  name: string;
  icon: PackIconKey;
  description: string;
  features: string[];
  monthlyPrice: number;
  isActive: boolean;
  clientsCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface Client {
  id: string;
  companyName: string;
  contactName: string;
  email: string;
  phone: string;
  address: string;
  industry: string;
  packId: string;
  additionalPackIds: string[];
  startDate: string;
  endDate: string;
  contractAmount: number;
  status: ClientStatus;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface AgencySettings {
  companyName: string;
  logoUrl: string;
  address: string;
  email: string;
  phone: string;
  description: string;
  language: 'fr' | 'en';
  theme: ThemeMode;
  density: DensityMode;
  notificationsEnabled: boolean;
  emailReportsEnabled: boolean;
  renewalAlertsEnabled: boolean;
  updatedAt: string;
}

export interface KpiMetric {
  value: number;
  delta: number | null;
}

export interface DashboardResponse {
  period: {
    type: DashboardPeriod;
    label: string;
    startDate: string;
    endDate: string;
  };
  kpis: {
    totalClients: KpiMetric;
    totalPersonnels: KpiMetric;
    totalPacks: KpiMetric;
    activeClients: KpiMetric;
    newClients: KpiMetric;
    totalRevenue: KpiMetric;
    monthlyRevenue: KpiMetric;
    ongoingProjects: KpiMetric;
  };
  payrollMonthly: number;
  revenueTrend: {
    month: string;
    key: string;
    revenus: number;
    signes: number;
    nouveauxClients: number;
    clientsActifs: number;
    performanceCumulee: number;
  }[];
  clientsByPack: {
    id: string;
    code: string;
    name: string;
    clients: number;
    revenue: number;
    color: string;
  }[];
  recentClients: {
    id: string;
    companyName: string;
    contactName: string;
    packName: string;
    contractAmount: number;
    startDate: string;
    status: ClientStatus;
  }[];
}

export interface ReportsResponse {
  filters: {
    startDate: string | null;
    endDate: string | null;
  };
  summary: {
    totalRevenue: number;
    monthlyRecurring: number;
    totalClients: number;
    activeClients: number;
    totalStaff: number;
    activeStaff: number;
    monthlyPayroll: number;
  };
  clientsByStatus: Record<ClientStatus, number>;
  packPerformance: {
    id: string;
    code: string;
    name: string;
    monthlyPrice: number;
    clientsCount: number;
    activeContracts: number;
    revenue: number;
  }[];
  departmentBreakdown: {
    department: string;
    count: number;
    totalSalary: number;
  }[];
  monthlySeries: DashboardResponse['revenueTrend'];
  clients: (Client & { packName: string })[];
  personnels: Personnel[];
}

export type EventType = 'Rendez-vous' | 'Réunion' | 'Échéance';
export type EventStatus = 'Planifié' | 'Terminé' | 'Annulé';

export interface CalendarEvent {
  id: string;
  title: string;
  type: EventType;
  date: string;
  startTime: string;
  endTime: string;
  clientId: string;
  personnelIds: string[];
  location: string;
  notes: string;
  status: EventStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ClientDeadline {
  id: string;
  clientId: string;
  title: string;
  date: string;
  contactName: string;
  contractAmount: number;
  status: ClientStatus;
}

export interface EventsResponse {
  items: CalendarEvent[];
  clientDeadlines: ClientDeadline[];
}

export type QuoteStatus = 'Brouillon' | 'Envoyé' | 'Accepté' | 'Refusé' | 'Expiré';

export interface QuoteItem {
  id: string;
  packId?: string;
  description: string;
  quantity: number;
  unitPrice: number;
}

export interface Quote {
  id: string;
  quoteNumber: string;
  clientId: string;
  clientName: string;
  clientContact: string;
  clientEmail: string;
  clientAddress: string;
  issueDate: string;
  validUntil: string;
  status: QuoteStatus;
  items: QuoteItem[];
  discountRate: number;
  taxRate: number;
  subtotalHT: number;
  discountAmount: number;
  taxAmount: number;
  totalTTC: number;
  paymentTerms: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export type InvoiceStatus = 'Brouillon' | 'Émise' | 'Partiellement payée' | 'Payée' | 'En retard' | 'Annulée';
export type VatStatus = 'TVA applicable' | 'Exonéré de TVA' | 'Autoliquidation';
export type PaymentMethod = 'Virement bancaire' | 'Carte bancaire' | 'Chèque' | 'Prélèvement' | 'Espèces';

export interface Invoice {
  id: string;
  invoiceNumber: string;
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
  subtotalHT: number;
  discountAmount: number;
  taxAmount: number;
  totalTTC: number;
  amountPaid?: number;
  remainingBalance?: number;
  paymentTerms: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClientPayment {
  id: string;
  receiptNumber: string;
  invoiceId: string;
  invoiceNumber: string;
  clientId: string;
  clientName: string;
  amount: number;
  date: string;
  method: PaymentMethod;
  reference: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClientBalance {
  clientKey: string;
  clientId: string;
  clientName: string;
  invoicesCount: number;
  paidInvoicesCount: number;
  partialInvoicesCount: number;
  overdueCount: number;
  totalInvoiced: number;
  totalPaid: number;
  remainingBalance: number;
  lastPaymentDate: string;
}

export interface PaymentsResponse {
  items: ClientPayment[];
  summary: {
    totalCollected: number;
    totalInvoicedActive: number;
    totalRemaining: number;
    partialInvoicesCount: number;
    overdueRemaining: number;
    paymentsCount: number;
  };
  clientBalances: ClientBalance[];
}

export type FinanceEntryType = 'Revenu' | 'Dépense';
export type FinanceEntryStatus = 'Validé' | 'En attente';
export type FinancePeriod = 'month' | '3months' | '6months' | 'year' | 'custom';

export interface FinanceEntry {
  id: string;
  sourceId: string;
  source: 'payment' | 'manual';
  readOnly: boolean;
  type: FinanceEntryType;
  title: string;
  category: string;
  amount: number;
  date: string;
  status: FinanceEntryStatus;
  method: PaymentMethod;
  counterparty: string;
  reference: string;
  recurring: boolean;
  notes: string;
}

export interface FinanceCategoryBreakdown {
  category: string;
  amount: number;
  percentage: number;
  color: string;
}

export interface FinanceResponse {
  period: {
    type: FinancePeriod;
    label: string;
    startDate: string;
    endDate: string;
  };
  summary: {
    totalRevenues: number;
    totalExpenses: number;
    netProfit: number;
    profitMargin: number | null;
    paymentsRevenue: number;
    manualRevenue: number;
    pendingRevenues: number;
    pendingExpenses: number;
    entriesCount: number;
    monthlyPayrollEstimate: number;
  };
  monthlySeries: {
    month: string;
    key: string;
    revenus: number;
    depenses: number;
    benefice: number;
    tresorerieCumulee: number;
  }[];
  expensesByCategory: FinanceCategoryBreakdown[];
  revenuesByCategory: FinanceCategoryBreakdown[];
  entries: FinanceEntry[];
}

export type DocumentCategory = 'Contrat' | 'Devis' | 'Facture' | 'Fichier client';

export interface DocumentItem {
  id: string;
  name: string;
  category: DocumentCategory;
  clientId: string;
  clientName: string;
  linkedEntityType: '' | 'quote' | 'invoice';
  linkedEntityId: string;
  linkedEntityLabel: string;
  originalFileName: string;
  mimeType: string;
  sizeBytes: number;
  previewable: boolean;
  tags: string[];
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClientDocumentFolder {
  clientId: string;
  companyName: string;
  contactName: string;
  status: ClientStatus;
  filesCount: number;
  totalBytes: number;
  quotesCount: number;
  invoicesCount: number;
  lastUpdated: string;
}

export interface DocumentsResponse {
  items: DocumentItem[];
  summary: {
    totalFiles: number;
    totalBytes: number;
    quotaBytes: number;
    categories: Record<DocumentCategory, number>;
  };
  clientFolders: ClientDocumentFolder[];
}

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  category: 'contract' | 'client' | 'team' | 'event' | 'quote' | 'invoice' | 'payment';
  date: string;
  targetPath: string;
}

export type AiPeriod = 'month' | '3months' | 'year';

export interface AiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

export interface AiConversationSummary {
  id: string;
  title: string;
  messageCount: number;
  lastMessagePreview: string;
  createdAt: string;
  updatedAt: string;
}

export interface AiConversation {
  id: string;
  userId: string;
  title: string;
  messages: AiMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface AiOverviewResponse {
  configured: boolean;
  role: UserRole;
  period: AiPeriod;
  periodLabel: string;
  includeConfidentialFinance: boolean;
  metrics: {
    totalClients: number;
    activeClients: number;
    pendingClients: number;
    inactiveClients: number;
    totalContractValue: number;
    monthlyRecurringRevenue: number;
    openQuotesCount: number;
    openQuotesValue: number;
    unpaidInvoicesCount: number;
    unpaidInvoicesBalance: number;
    overdueInvoicesCount: number;
    upcomingEventsCount: number;
    documentsCount: number;
    totalCollectedPayments: number;
    activeStaffCount: number | null;
    monthlyPayrollEstimate: number | null;
    periodRevenues: number | null;
    periodExpenses: number | null;
    periodNetProfit: number | null;
    profitMargin: number | null;
  };
}

export interface AiDiagnosticReport {
  score: number;
  healthLabel: 'Excellente' | 'Solide' | 'À surveiller' | 'Critique';
  executiveSummary: string;
  strengths: string[];
  risks: string[];
  recommendations: {
    title: string;
    priority: 'Haute' | 'Moyenne' | 'Basse';
    impact: string;
    action: string;
  }[];
  generatedAt: string;
  periodLabel: string;
}

export type MarketingContentType = 'social' | 'seo' | 'ads';
export type MarketingContentStatus = 'Brouillon' | 'Validé' | 'Publié';

export interface SocialPostVariant {
  hook: string;
  caption: string;
  cta: string;
  hashtags: string[];
  visualIdea: string;
  bestPostingTime: string;
}

export interface SocialContentOutput {
  kind: 'social';
  platform: string;
  variants: SocialPostVariant[];
}

export interface SeoContentOutput {
  kind: 'seo';
  seoTitle: string;
  metaDescription: string;
  slug: string;
  targetKeywords: string[];
  articleMarkdown: string;
  faqItems: { question: string; answer: string }[];
  internalLinkIdeas: string[];
}

export interface AdsContentOutput {
  kind: 'ads';
  channel: string;
  campaignName: string;
  strategySummary: string;
  audiences: string[];
  adCopies: { headline: string; headline2: string; description: string; cta: string }[];
  keywords: string[];
  budgetSplit: { segment: string; percentage: number; rationale: string }[];
  targetKpis: { metric: string; target: string }[];
}

export type MarketingContentOutput =
  | SocialContentOutput
  | SeoContentOutput
  | AdsContentOutput;

export interface ContentGenerationItem {
  id: string;
  userId: string;
  authorName: string;
  type: MarketingContentType;
  title: string;
  clientId: string;
  clientName: string;
  channel: string;
  objective: string;
  tone: string;
  brief: string;
  status: MarketingContentStatus;
  output: MarketingContentOutput;
  createdAt: string;
  updatedAt: string;
}
