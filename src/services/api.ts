import type {
  AgencySettings,
  AiConversation,
  AiConversationSummary,
  AiDiagnosticReport,
  AiMessage,
  AiOverviewResponse,
  AiPeriod,
  AppNotification,
  AuthStatusResponse,
  CalendarEvent,
  Client,
  ClientPayment,
  ContentGenerationItem,
  DashboardPeriod,
  DashboardResponse,
  DocumentCategory,
  DocumentItem,
  DocumentsResponse,
  EventsResponse,
  FinanceEntryStatus,
  FinanceEntryType,
  FinancePeriod,
  FinanceResponse,
  Invoice,
  MarketingContentStatus,
  MarketingContentType,
  Pack,
  PaymentMethod,
  PaymentsResponse,
  Personnel,
  Quote,
  ReportsResponse,
  SafeUser,
  UserRole,
} from '../types';

// Keep JWT strictly in JS/React memory (never localStorage or sessionStorage)
let memoryToken: string | null = null;
let onUnauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export function setOnUnauthorized(handler: (() => void) | null): void {
  onUnauthorizedHandler = handler;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}, skipAuthRedirect = false): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }

  const response = await fetch(path, {
    ...options,
    headers,
  });

  if (response.status === 401 && !skipAuthRedirect) {
    memoryToken = null;
    if (onUnauthorizedHandler) {
      onUnauthorizedHandler();
    }
  }

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Erreur serveur (${response.status}).`;
    throw new ApiError(message, response.status);
  }

  return data as T;
}

export const api = {
  // Auth
  getAuthStatus: () => request<AuthStatusResponse>('/api/auth/status', {}, true),
  setupAdmin: (payload: { name: string; email: string; password: string }) =>
    request<{ token: string; user: SafeUser }>(
      '/api/auth/setup',
      { method: 'POST', body: JSON.stringify(payload) },
      true
    ),
  login: (payload: { email: string; password: string }) =>
    request<{ token: string; user: SafeUser }>(
      '/api/auth/login',
      { method: 'POST', body: JSON.stringify(payload) },
      true
    ),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }, true),
  me: () => request<{ user: SafeUser }>('/api/auth/me'),
  updateProfile: (payload: { name: string; email: string; avatarUrl?: string }) =>
    request<{ user: SafeUser }>('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  changePassword: (payload: { currentPassword: string; newPassword: string }) =>
    request<{ ok: boolean }>('/api/auth/password', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // Dashboard & Notifications
  getDashboard: (period: DashboardPeriod, startDate?: string, endDate?: string) => {
    const params = new URLSearchParams({ period });
    if (period === 'custom' && startDate && endDate) {
      params.set('startDate', startDate);
      params.set('endDate', endDate);
    }
    return request<DashboardResponse>(`/api/dashboard?${params.toString()}`);
  },
  getNotifications: () => request<{ items: AppNotification[] }>('/api/notifications'),

  // Personnels
  getPersonnels: () => request<{ items: Personnel[] }>('/api/personnels'),
  createPersonnel: (payload: Omit<Personnel, 'id' | 'createdAt' | 'updatedAt'>) =>
    request<{ item: Personnel }>('/api/personnels', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updatePersonnel: (id: string, payload: Omit<Personnel, 'id' | 'createdAt' | 'updatedAt'>) =>
    request<{ item: Personnel }>(`/api/personnels/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deletePersonnel: (id: string) =>
    request<{ ok: boolean }>(`/api/personnels/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Clients
  getClients: () => request<{ items: Client[] }>('/api/clients'),
  createClient: (payload: Omit<Client, 'id' | 'createdAt' | 'updatedAt'>) =>
    request<{ item: Client }>('/api/clients', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateClient: (id: string, payload: Omit<Client, 'id' | 'createdAt' | 'updatedAt'>) =>
    request<{ item: Client }>(`/api/clients/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteClient: (id: string) =>
    request<{ ok: boolean }>(`/api/clients/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Packs
  getPacks: () => request<{ items: Pack[] }>('/api/packs'),
  createPack: (payload: Omit<Pack, 'id' | 'createdAt' | 'updatedAt' | 'clientsCount'>) =>
    request<{ item: Pack }>('/api/packs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updatePack: (id: string, payload: Omit<Pack, 'id' | 'createdAt' | 'updatedAt' | 'clientsCount'>) =>
    request<{ item: Pack }>(`/api/packs/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deletePack: (id: string) =>
    request<{ ok: boolean }>(`/api/packs/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Reports
  getReports: (startDate?: string, endDate?: string) => {
    const params = new URLSearchParams();
    if (startDate) params.set('startDate', startDate);
    if (endDate) params.set('endDate', endDate);
    const query = params.toString();
    return request<ReportsResponse>(`/api/reports${query ? `?${query}` : ''}`);
  },

  // Calendar Events
  getEvents: () => request<EventsResponse>('/api/events'),
  createEvent: (payload: Omit<CalendarEvent, 'id' | 'createdAt' | 'updatedAt'>) =>
    request<{ item: CalendarEvent }>('/api/events', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateEvent: (id: string, payload: Omit<CalendarEvent, 'id' | 'createdAt' | 'updatedAt'>) =>
    request<{ item: CalendarEvent }>(`/api/events/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteEvent: (id: string) =>
    request<{ ok: boolean }>(`/api/events/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Quotes (Devis)
  getQuotes: () => request<{ items: Quote[] }>('/api/quotes'),
  createQuote: (
    payload: Omit<
      Quote,
      'id' | 'quoteNumber' | 'subtotalHT' | 'discountAmount' | 'taxAmount' | 'totalTTC' | 'createdAt' | 'updatedAt'
    >
  ) =>
    request<{ item: Quote }>('/api/quotes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateQuote: (
    id: string,
    payload: Omit<
      Quote,
      'id' | 'quoteNumber' | 'subtotalHT' | 'discountAmount' | 'taxAmount' | 'totalTTC' | 'createdAt' | 'updatedAt'
    >
  ) =>
    request<{ item: Quote }>(`/api/quotes/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteQuote: (id: string) =>
    request<{ ok: boolean }>(`/api/quotes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Invoices (Facturation)
  getInvoices: () => request<{ items: Invoice[] }>('/api/invoices'),
  createInvoice: (
    payload: Omit<
      Invoice,
      'id' | 'invoiceNumber' | 'subtotalHT' | 'discountAmount' | 'taxAmount' | 'totalTTC' | 'createdAt' | 'updatedAt'
    >
  ) =>
    request<{ item: Invoice }>('/api/invoices', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  createInvoiceFromQuote: (quoteId: string) =>
    request<{ item: Invoice; quote: Quote }>(
      `/api/invoices/from-quote/${encodeURIComponent(quoteId)}`,
      { method: 'POST' }
    ),
  updateInvoice: (
    id: string,
    payload: Omit<
      Invoice,
      'id' | 'invoiceNumber' | 'subtotalHT' | 'discountAmount' | 'taxAmount' | 'totalTTC' | 'createdAt' | 'updatedAt'
    >
  ) =>
    request<{ item: Invoice }>(`/api/invoices/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteInvoice: (id: string) =>
    request<{ ok: boolean }>(`/api/invoices/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Payments (Suivi des paiements)
  getPayments: () => request<PaymentsResponse>('/api/payments'),
  createPayment: (payload: {
    invoiceId: string;
    amount: number;
    date: string;
    method: PaymentMethod;
    reference?: string;
    notes?: string;
  }) =>
    request<{ item: ClientPayment; invoice: Invoice }>('/api/payments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updatePayment: (
    id: string,
    payload: {
      invoiceId: string;
      amount: number;
      date: string;
      method: PaymentMethod;
      reference?: string;
      notes?: string;
    }
  ) =>
    request<{ item: ClientPayment; invoice: Invoice }>(
      `/api/payments/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(payload) }
    ),
  deletePayment: (id: string) =>
    request<{ ok: boolean; invoice: Invoice | null }>(
      `/api/payments/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),

  // Finances (Revenus, Dépenses & Bénéfices)
  getFinances: (period: FinancePeriod, startDate?: string, endDate?: string) => {
    const params = new URLSearchParams({ period });
    if (period === 'custom' && startDate && endDate) {
      params.set('startDate', startDate);
      params.set('endDate', endDate);
    }
    return request<FinanceResponse>(`/api/finances?${params.toString()}`);
  },
  createFinanceEntry: (payload: {
    type: FinanceEntryType;
    title: string;
    category: string;
    amount: number;
    date: string;
    status: FinanceEntryStatus;
    method: PaymentMethod;
    counterparty?: string;
    reference?: string;
    recurring?: boolean;
    notes?: string;
  }) =>
    request<{ item: unknown }>('/api/finances', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateFinanceEntry: (
    id: string,
    payload: {
      type: FinanceEntryType;
      title: string;
      category: string;
      amount: number;
      date: string;
      status: FinanceEntryStatus;
      method: PaymentMethod;
      counterparty?: string;
      reference?: string;
      recurring?: boolean;
      notes?: string;
    }
  ) =>
    request<{ item: unknown }>(`/api/finances/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteFinanceEntry: (id: string) =>
    request<{ ok: boolean }>(`/api/finances/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Documents (Espace de stockage)
  getDocuments: () => request<DocumentsResponse>('/api/documents'),
  uploadDocument: (payload: {
    name: string;
    category: DocumentCategory;
    clientId?: string;
    linkedEntityType?: '' | 'quote' | 'invoice';
    linkedEntityId?: string;
    tags?: string[];
    notes?: string;
    fileName: string;
    mimeType: string;
    contentBase64: string;
  }) =>
    request<{ item: DocumentItem }>('/api/documents', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateDocument: (
    id: string,
    payload: {
      name: string;
      category: DocumentCategory;
      clientId?: string;
      linkedEntityType?: '' | 'quote' | 'invoice';
      linkedEntityId?: string;
      tags?: string[];
      notes?: string;
    }
  ) =>
    request<{ item: DocumentItem }>(`/api/documents/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteDocument: (id: string) =>
    request<{ ok: boolean }>(`/api/documents/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  fetchDocumentBlob: async (id: string, inline = false): Promise<Blob> => {
    const headers = new Headers();
    if (memoryToken) {
      headers.set('Authorization', `Bearer ${memoryToken}`);
    }
    const url = `/api/documents/${encodeURIComponent(id)}/download${inline ? '?inline=1' : ''}`;
    const response = await fetch(url, { headers });
    if (response.status === 401) {
      memoryToken = null;
      if (onUnauthorizedHandler) onUnauthorizedHandler();
      throw new ApiError('Session expirée. Veuillez vous reconnecter.', 401);
    }
    if (!response.ok) {
      throw new ApiError('Impossible de récupérer le fichier.', response.status);
    }
    return response.blob();
  },

  // Users & Roles (Admin only)
  getUsers: () => request<{ items: SafeUser[] }>('/api/users'),
  createUser: (payload: {
    name: string;
    email: string;
    jobTitle?: string;
    role: UserRole;
    password: string;
    isActive?: boolean;
    avatarUrl?: string;
  }) =>
    request<{ item: SafeUser }>('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateUser: (
    id: string,
    payload: {
      name: string;
      email: string;
      jobTitle?: string;
      role: UserRole;
      isActive: boolean;
      avatarUrl?: string;
    }
  ) =>
    request<{ item: SafeUser }>(`/api/users/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  resetUserPassword: (id: string, newPassword: string) =>
    request<{ ok: boolean }>(`/api/users/${encodeURIComponent(id)}/password`, {
      method: 'PUT',
      body: JSON.stringify({ newPassword }),
    }),
  deleteUser: (id: string) =>
    request<{ ok: boolean }>(`/api/users/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Assistant IA (Gemini Analytics)
  getAiOverview: (period: AiPeriod = 'year') =>
    request<AiOverviewResponse>(`/api/ai/overview?period=${encodeURIComponent(period)}`),
  getAiConversations: () =>
    request<{ items: AiConversationSummary[] }>('/api/ai/conversations'),
  getAiConversation: (id: string) =>
    request<{ conversation: AiConversation }>(`/api/ai/conversations/${encodeURIComponent(id)}`),
  deleteAiConversation: (id: string) =>
    request<{ ok: boolean }>(`/api/ai/conversations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  sendAiChat: (payload: { conversationId?: string; message: string; period: AiPeriod }) =>
    request<{ conversation: AiConversation; reply: AiMessage }>('/api/ai/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  runAiDiagnostic: (period: AiPeriod) =>
    request<{ report: AiDiagnosticReport }>('/api/ai/analyze', {
      method: 'POST',
      body: JSON.stringify({ period }),
    }),

  // Studio IA Marketing (Publications, SEO, Campagnes Ads)
  getMarketingContents: (filters?: {
    type?: MarketingContentType | 'all';
    status?: MarketingContentStatus | 'all';
    clientId?: string;
    q?: string;
  }) => {
    const params = new URLSearchParams();
    if (filters?.type && filters.type !== 'all') params.set('type', filters.type);
    if (filters?.status && filters.status !== 'all') params.set('status', filters.status);
    if (filters?.clientId) params.set('clientId', filters.clientId);
    if (filters?.q) params.set('q', filters.q);
    const qs = params.toString();
    return request<{ items: ContentGenerationItem[] }>(`/api/ai/content${qs ? `?${qs}` : ''}`);
  },
  generateMarketingContent: (payload: {
    type: MarketingContentType;
    clientId?: string;
    channel: string;
    objective: string;
    tone: string;
    brief: string;
    primaryKeyword?: string;
    secondaryKeywords?: string;
    targetAudience?: string;
    wordCount?: 'court' | 'standard' | 'complet';
    variantsCount?: number;
    monthlyBudget?: number;
    offer?: string;
  }) =>
    request<{ item: ContentGenerationItem }>('/api/ai/content/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateMarketingContent: (
    id: string,
    payload: { title?: string; status?: MarketingContentStatus }
  ) =>
    request<{ item: ContentGenerationItem }>(`/api/ai/content/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteMarketingContent: (id: string) =>
    request<{ ok: boolean }>(`/api/ai/content/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Settings
  getSettings: () => request<{ settings: AgencySettings }>('/api/settings'),
  updateSettings: (payload: Omit<AgencySettings, 'updatedAt'>) =>
    request<{ settings: AgencySettings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
};
