import type {
  AppNotification,
  ClientRecord,
  DashboardPeriod,
  DatabaseState,
} from './types.ts';

const MONTH_LABELS_FR = [
  'Janv.',
  'Févr.',
  'Mars',
  'Avr.',
  'Mai',
  'Juin',
  'Juil.',
  'Août',
  'Sept.',
  'Oct.',
  'Nov.',
  'Déc.',
];

const PACK_COLORS = ['#2563EB', '#0F172A', '#0EA5E9', '#64748B', '#1D4ED8', '#334155'];

function parseIsoDate(value: string): Date {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
}

function formatIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function monthKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function monthsBetweenInclusive(start: Date, end: Date): number {
  const diff =
    (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (end.getUTCMonth() - start.getUTCMonth()) +
    1;
  return Math.max(1, diff);
}

function resolvePeriodRange(
  period: DashboardPeriod,
  customStart?: string,
  customEnd?: string
): { start: Date; end: Date; prevStart: Date; prevEnd: Date; label: string } {
  const today = new Date();
  const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));

  if (period === 'custom' && customStart && customEnd) {
    const s = parseIsoDate(customStart);
    const e = parseIsoDate(customEnd);
    const validStart = s <= e ? s : e;
    const validEnd = s <= e ? e : s;
    const spanMs = validEnd.getTime() - validStart.getTime() + 86400000;
    const prevEnd = new Date(validStart.getTime() - 86400000);
    const prevStart = new Date(prevEnd.getTime() - spanMs + 86400000);
    return {
      start: validStart,
      end: validEnd,
      prevStart,
      prevEnd,
      label: `Du ${formatIso(validStart)} au ${formatIso(validEnd)}`,
    };
  }

  if (period === 'week') {
    const start = new Date(end.getTime() - 6 * 86400000);
    const prevEnd = new Date(start.getTime() - 86400000);
    const prevStart = new Date(prevEnd.getTime() - 6 * 86400000);
    return { start, end, prevStart, prevEnd, label: 'Cette semaine' };
  }

  if (period === 'month') {
    const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1));
    const prevEnd = new Date(start.getTime() - 86400000);
    const prevStart = new Date(Date.UTC(prevEnd.getUTCFullYear(), prevEnd.getUTCMonth(), 1));
    return { start, end, prevStart, prevEnd, label: 'Ce mois' };
  }

  if (period === '3months') {
    const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 2, 1));
    const prevEnd = new Date(start.getTime() - 86400000);
    const prevStart = new Date(Date.UTC(prevEnd.getUTCFullYear(), prevEnd.getUTCMonth() - 2, 1));
    return { start, end, prevStart, prevEnd, label: '3 derniers mois' };
  }

  // default: year
  const start = new Date(Date.UTC(end.getUTCFullYear(), 0, 1));
  const prevStart = new Date(Date.UTC(end.getUTCFullYear() - 1, 0, 1));
  const prevEnd = new Date(Date.UTC(end.getUTCFullYear() - 1, 11, 31));
  return { start, end, prevStart, prevEnd, label: 'Cette année' };
}

function pctChange(current: number, previous: number): number | null {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function clientMonthlyValue(client: ClientRecord): number {
  const s = parseIsoDate(client.startDate);
  const e = parseIsoDate(client.endDate);
  return client.contractAmount / monthsBetweenInclusive(s, e);
}

function isActiveDuringMonth(client: ClientRecord, year: number, monthIndex: number): boolean {
  const monthStart = new Date(Date.UTC(year, monthIndex, 1));
  const monthEnd = new Date(Date.UTC(year, monthIndex + 1, 0));
  const s = parseIsoDate(client.startDate);
  const e = parseIsoDate(client.endDate);
  return s <= monthEnd && e >= monthStart;
}

export function buildDashboardPayload(
  state: DatabaseState,
  period: DashboardPeriod,
  customStart?: string,
  customEnd?: string
) {
  const range = resolvePeriodRange(period, customStart, customEnd);
  const { start, end, prevStart, prevEnd } = range;

  const totalClients = state.clients.length;
  const totalPersonnels = state.personnels.length;
  const totalPacks = state.packs.length;
  const activeClients = state.clients.filter((c) => c.status === 'Actif').length;
  const ongoingProjects = state.clients.filter(
    (c) => c.status === 'Actif' || c.status === 'En attente'
  ).length;

  const newClientsCurrent = state.clients.filter((c) => {
    const s = parseIsoDate(c.startDate);
    return s >= start && s <= end;
  }).length;

  const newClientsPrev = state.clients.filter((c) => {
    const s = parseIsoDate(c.startDate);
    return s >= prevStart && s <= prevEnd;
  }).length;

  const totalRevenue = Math.round(
    state.clients
      .filter((c) => c.status !== 'Inactif')
      .reduce((sum, c) => sum + c.contractAmount, 0)
  );

  const revenueSignedCurrent = state.clients
    .filter((c) => {
      const s = parseIsoDate(c.startDate);
      return c.status !== 'Inactif' && s >= start && s <= end;
    })
    .reduce((sum, c) => sum + c.contractAmount, 0);

  const revenueSignedPrev = state.clients
    .filter((c) => {
      const s = parseIsoDate(c.startDate);
      return c.status !== 'Inactif' && s >= prevStart && s <= prevEnd;
    })
    .reduce((sum, c) => sum + c.contractAmount, 0);

  const now = new Date();
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth();
  const prevMonthDate = new Date(Date.UTC(currentYear, currentMonth - 1, 1));

  const monthlyRevenue = Math.round(
    state.clients
      .filter((c) => c.status === 'Actif' && isActiveDuringMonth(c, currentYear, currentMonth))
      .reduce((sum, c) => sum + clientMonthlyValue(c), 0)
  );

  const prevMonthlyRevenue = Math.round(
    state.clients
      .filter(
        (c) =>
          c.status === 'Actif' &&
          isActiveDuringMonth(c, prevMonthDate.getUTCFullYear(), prevMonthDate.getUTCMonth())
      )
      .reduce((sum, c) => sum + clientMonthlyValue(c), 0)
  );

  const personnelsBeforeRange = state.personnels.filter(
    (p) => parseIsoDate(p.hireDate) < start
  ).length;

  // Monthly time buckets covering the selected range (at least 6 months for visual readability if week/month)
  const bucketEnd = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1));
  let bucketStart = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
  if (period === 'week' || period === 'month') {
    bucketStart = new Date(Date.UTC(bucketEnd.getUTCFullYear(), bucketEnd.getUTCMonth() - 5, 1));
  } else if (period === '3months') {
    bucketStart = new Date(Date.UTC(bucketEnd.getUTCFullYear(), bucketEnd.getUTCMonth() - 5, 1));
  }

  const buckets: { year: number; month: number; key: string; label: string }[] = [];
  const cursor = new Date(bucketStart.getTime());
  let guard = 0;
  while (cursor <= bucketEnd && guard < 24) {
    const y = cursor.getUTCFullYear();
    const m = cursor.getUTCMonth();
    buckets.push({
      year: y,
      month: m,
      key: monthKey(cursor),
      label: `${MONTH_LABELS_FR[m]} ${String(y).slice(2)}`,
    });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    guard += 1;
  }

  let cumulativeRevenue = 0;
  const revenueTrend = buckets.map((bucket) => {
    const mrr = Math.round(
      state.clients
        .filter((c) => c.status !== 'Inactif' && isActiveDuringMonth(c, bucket.year, bucket.month))
        .reduce((sum, c) => sum + clientMonthlyValue(c), 0)
    );
    const signed = Math.round(
      state.clients
        .filter((c) => {
          const s = parseIsoDate(c.startDate);
          return (
            c.status !== 'Inactif' &&
            s.getUTCFullYear() === bucket.year &&
            s.getUTCMonth() === bucket.month
          );
        })
        .reduce((sum, c) => sum + c.contractAmount, 0)
    );
    const newCount = state.clients.filter((c) => {
      const s = parseIsoDate(c.startDate);
      return s.getUTCFullYear() === bucket.year && s.getUTCMonth() === bucket.month;
    }).length;
    const activeCount = state.clients.filter(
      (c) => c.status === 'Actif' && isActiveDuringMonth(c, bucket.year, bucket.month)
    ).length;

    cumulativeRevenue += mrr;

    return {
      month: bucket.label,
      key: bucket.key,
      revenus: mrr,
      signes: signed,
      nouveauxClients: newCount,
      clientsActifs: activeCount,
      performanceCumulee: cumulativeRevenue,
    };
  });

  // Distribution by pack using normalized clientPacks join table (primary + additional packs)
  const clientsByPack = state.packs.map((pack, index) => {
    const linkedClientIds = new Set(
      state.clientPacks.filter((cp) => cp.packId === pack.id).map((cp) => cp.clientId)
    );
    const revenue = Math.round(
      state.clients
        .filter((c) => c.packId === pack.id && c.status !== 'Inactif')
        .reduce((sum, c) => sum + c.contractAmount, 0)
    );
    return {
      id: pack.id,
      code: pack.code,
      name: pack.name,
      clients: linkedClientIds.size,
      revenue,
      color: PACK_COLORS[index % PACK_COLORS.length],
    };
  });

  // Recent clients & upcoming renewals
  const recentClients = [...state.clients]
    .sort((a, b) => b.startDate.localeCompare(a.startDate))
    .slice(0, 5)
    .map((c) => ({
      id: c.id,
      companyName: c.companyName,
      contactName: c.contactName,
      packName: state.packs.find((p) => p.id === c.packId)?.name || 'Service personnalisé',
      contractAmount: c.contractAmount,
      startDate: c.startDate,
      status: c.status,
    }));

  const payrollMonthly = state.personnels
    .filter((p) => p.status === 'Actif')
    .reduce((sum, p) => sum + p.salary, 0);

  return {
    period: {
      type: period,
      label: range.label,
      startDate: formatIso(start),
      endDate: formatIso(end),
    },
    kpis: {
      totalClients: {
        value: totalClients,
        delta: pctChange(newClientsCurrent, newClientsPrev),
      },
      totalPersonnels: {
        value: totalPersonnels,
        delta:
          personnelsBeforeRange > 0 && totalPersonnels !== personnelsBeforeRange
            ? pctChange(totalPersonnels, personnelsBeforeRange)
            : null,
      },
      totalPacks: {
        value: totalPacks,
        delta: null,
      },
      activeClients: {
        value: activeClients,
        delta:
          totalClients > 0 ? Math.round((activeClients / totalClients) * 1000) / 10 : null,
      },
      newClients: {
        value: newClientsCurrent,
        delta: pctChange(newClientsCurrent, newClientsPrev),
      },
      totalRevenue: {
        value: totalRevenue,
        delta: pctChange(revenueSignedCurrent, revenueSignedPrev),
      },
      monthlyRevenue: {
        value: monthlyRevenue,
        delta: pctChange(monthlyRevenue, prevMonthlyRevenue),
      },
      ongoingProjects: {
        value: ongoingProjects,
        delta:
          totalClients > 0 ? Math.round((ongoingProjects / totalClients) * 1000) / 10 : null,
      },
    },
    payrollMonthly,
    revenueTrend,
    clientsByPack,
    recentClients,
  };
}

export function buildReportsPayload(
  state: DatabaseState,
  startDate?: string,
  endDate?: string
) {
  const filteredClients = state.clients.filter((c) => {
    if (startDate && c.startDate < startDate) return false;
    if (endDate && c.startDate > endDate) return false;
    return true;
  });

  const filteredStaff = state.personnels.filter((p) => {
    if (startDate && p.hireDate < startDate) return false;
    if (endDate && p.hireDate > endDate) return false;
    return true;
  });

  const dashboard = buildDashboardPayload(
    { ...state, clients: filteredClients },
    startDate && endDate ? 'custom' : 'year',
    startDate,
    endDate
  );

  const packPerformance = state.packs.map((pack) => {
    const matchingPrimary = filteredClients.filter((c) => c.packId === pack.id);
    const totalLinked = new Set(
      filteredClients
        .filter((c) => c.packId === pack.id || c.additionalPackIds.includes(pack.id))
        .map((c) => c.id)
    ).size;
    const revenue = matchingPrimary
      .filter((c) => c.status !== 'Inactif')
      .reduce((sum, c) => sum + c.contractAmount, 0);
    const activeCount = matchingPrimary.filter((c) => c.status === 'Actif').length;
    return {
      id: pack.id,
      code: pack.code,
      name: pack.name,
      monthlyPrice: pack.monthlyPrice,
      clientsCount: totalLinked,
      activeContracts: activeCount,
      revenue: Math.round(revenue),
    };
  });

  const clientsByStatus = {
    Actif: filteredClients.filter((c) => c.status === 'Actif').length,
    'En attente': filteredClients.filter((c) => c.status === 'En attente').length,
    Inactif: filteredClients.filter((c) => c.status === 'Inactif').length,
  };

  const departmentMap = new Map<string, { department: string; count: number; totalSalary: number }>();
  for (const person of filteredStaff) {
    const existing = departmentMap.get(person.department) || {
      department: person.department,
      count: 0,
      totalSalary: 0,
    };
    existing.count += 1;
    if (person.status === 'Actif') {
      existing.totalSalary += person.salary;
    }
    departmentMap.set(person.department, existing);
  }

  return {
    filters: {
      startDate: startDate || null,
      endDate: endDate || null,
    },
    summary: {
      totalRevenue: Math.round(
        filteredClients
          .filter((c) => c.status !== 'Inactif')
          .reduce((sum, c) => sum + c.contractAmount, 0)
      ),
      monthlyRecurring: dashboard.kpis.monthlyRevenue.value,
      totalClients: filteredClients.length,
      activeClients: clientsByStatus.Actif,
      totalStaff: filteredStaff.length,
      activeStaff: filteredStaff.filter((p) => p.status === 'Actif').length,
      monthlyPayroll: Math.round(
        filteredStaff
          .filter((p) => p.status === 'Actif')
          .reduce((sum, p) => sum + p.salary, 0)
      ),
    },
    clientsByStatus,
    packPerformance,
    departmentBreakdown: Array.from(departmentMap.values()),
    monthlySeries: dashboard.revenueTrend,
    clients: filteredClients.map((c) => ({
      ...c,
      packName: state.packs.find((p) => p.id === c.packId)?.name || '—',
    })),
    personnels: filteredStaff,
  };
}

export function buildNotifications(state: DatabaseState): AppNotification[] {
  const notifications: AppNotification[] = [];
  const today = new Date();
  const msInDay = 86400000;

  for (const client of state.clients) {
    if (client.status === 'Actif') {
      const endDate = parseIsoDate(client.endDate);
      const diffDays = Math.ceil((endDate.getTime() - today.getTime()) / msInDay);
      if (diffDays >= 0 && diffDays <= 45) {
        notifications.push({
          id: `notif-renew-${client.id}`,
          title: 'Renouvellement de contrat',
          message: `Le contrat de ${client.companyName} arrive à échéance dans ${diffDays} jour${diffDays > 1 ? 's' : ''}.`,
          category: 'contract',
          date: client.endDate,
          targetPath: '/clients',
        });
      }
    }
    if (client.status === 'En attente') {
      notifications.push({
        id: `notif-pending-${client.id}`,
        title: 'Client en attente de validation',
        message: `${client.companyName} (${client.contactName}) attend la confirmation de démarrage.`,
        category: 'client',
        date: client.startDate,
        targetPath: '/clients',
      });
    }
  }

  for (const event of state.events || []) {
    if (event.status === 'Planifié') {
      const eventDate = parseIsoDate(event.date);
      const diffDays = Math.ceil((eventDate.getTime() - today.getTime()) / msInDay);
      if (diffDays >= 0 && diffDays <= 3) {
        notifications.push({
          id: `notif-evt-${event.id}`,
          title: `${event.type} · ${event.startTime}`,
          message:
            diffDays === 0
              ? `Aujourd'hui : ${event.title}.`
              : `Dans ${diffDays} jour${diffDays > 1 ? 's' : ''} : ${event.title}.`,
          category: 'event',
          date: event.date,
          targetPath: '/calendrier',
        });
      }
    }
  }

  for (const quote of state.quotes || []) {
    if (quote.status === 'Envoyé') {
      const validDate = parseIsoDate(quote.validUntil);
      const diffDays = Math.ceil((validDate.getTime() - today.getTime()) / msInDay);
      if (diffDays >= 0 && diffDays <= 10) {
        notifications.push({
          id: `notif-quo-${quote.id}`,
          title: `Devis ${quote.quoteNumber}`,
          message: `Le devis pour ${quote.clientName} expire dans ${diffDays} jour${diffDays > 1 ? 's' : ''}.`,
          category: 'quote',
          date: quote.validUntil,
          targetPath: '/devis',
        });
      }
    }
  }

  for (const invoice of state.invoices || []) {
    const paid = (state.payments || [])
      .filter((p) => p.invoiceId === invoice.id)
      .reduce((sum, p) => sum + p.amount, 0);
    const remaining = Math.max(0, Math.round((invoice.totalTTC - paid) * 100) / 100);

    if (invoice.status === 'En retard' && remaining > 0) {
      notifications.push({
        id: `notif-inv-late-${invoice.id}`,
        title: `Facture en retard · ${invoice.invoiceNumber}`,
        message: `${invoice.clientName} : solde restant de ${remaining.toLocaleString('fr-FR')} € échu le ${invoice.dueDate}.`,
        category: 'invoice',
        date: invoice.dueDate,
        targetPath: '/paiements',
      });
    } else if ((invoice.status === 'Émise' || invoice.status === 'Partiellement payée') && remaining > 0) {
      const dueDate = parseIsoDate(invoice.dueDate);
      const diffDays = Math.ceil((dueDate.getTime() - today.getTime()) / msInDay);
      if (diffDays >= 0 && diffDays <= 7) {
        notifications.push({
          id: `notif-inv-due-${invoice.id}`,
          title:
            invoice.status === 'Partiellement payée'
              ? `Solde partiel · ${invoice.invoiceNumber}`
              : `Échéance facture · ${invoice.invoiceNumber}`,
          message: `${invoice.clientName} : ${remaining.toLocaleString('fr-FR')} € restants sous ${diffDays} jour${diffDays > 1 ? 's' : ''}.`,
          category: 'payment',
          date: invoice.dueDate,
          targetPath: '/paiements',
        });
      }
    }
  }

  const recentHires = [...state.personnels]
    .sort((a, b) => b.hireDate.localeCompare(a.hireDate))
    .slice(0, 2);

  for (const person of recentHires) {
    notifications.push({
      id: `notif-hire-${person.id}`,
      title: 'Collaborateur récent',
      message: `${person.fullName} a rejoint l'équipe (${person.position}).`,
      category: 'team',
      date: person.hireDate,
      targetPath: '/personnels',
    });
  }

  return notifications.slice(0, 10);
}

const FINANCE_COLORS = [
  '#2563EB',
  '#0F172A',
  '#0EA5E9',
  '#10B981',
  '#F59E0B',
  '#64748B',
  '#1D4ED8',
  '#334155',
];

export type FinancePeriod = 'month' | '3months' | '6months' | 'year' | 'custom';

function resolveFinanceRange(
  period: FinancePeriod,
  customStart?: string,
  customEnd?: string
): { start: Date; end: Date; label: string } {
  const today = new Date();
  const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));

  if (period === 'custom' && customStart && customEnd) {
    const s = parseIsoDate(customStart);
    const e = parseIsoDate(customEnd);
    const validStart = s <= e ? s : e;
    const validEnd = s <= e ? e : s;
    return {
      start: validStart,
      end: validEnd,
      label: `Du ${formatIso(validStart)} au ${formatIso(validEnd)}`,
    };
  }
  if (period === 'month') {
    const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1));
    return { start, end, label: 'Ce mois' };
  }
  if (period === '3months') {
    const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 2, 1));
    return { start, end, label: '3 derniers mois' };
  }
  if (period === '6months') {
    const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 5, 1));
    return { start, end, label: '6 derniers mois' };
  }
  const start = new Date(Date.UTC(end.getUTCFullYear(), 0, 1));
  return { start, end, label: 'Cette année' };
}

export function buildFinancePayload(
  state: DatabaseState,
  period: FinancePeriod,
  customStart?: string,
  customEnd?: string
) {
  const range = resolveFinanceRange(period, customStart, customEnd);
  const startStr = formatIso(range.start);
  const endStr = formatIso(range.end);

  const paymentEntries = (state.payments || []).map((p) => ({
    id: `pay-${p.id}`,
    sourceId: p.id,
    source: 'payment' as const,
    readOnly: true,
    type: 'Revenu' as const,
    title: `Paiement ${p.invoiceNumber}`,
    category: 'Paiements clients',
    amount: Math.round(p.amount * 100) / 100,
    date: p.date,
    status: 'Validé' as const,
    method: p.method,
    counterparty: p.clientName,
    reference: p.receiptNumber,
    recurring: false,
    notes: p.notes || (p.reference ? `Réf. ${p.reference}` : ''),
  }));

  const manualEntries = (state.finances || []).map((f) => ({
    id: f.id,
    sourceId: f.id,
    source: 'manual' as const,
    readOnly: false,
    type: f.type,
    title: f.title,
    category: f.category,
    amount: Math.round(f.amount * 100) / 100,
    date: f.date,
    status: f.status,
    method: f.method,
    counterparty: f.counterparty,
    reference: f.reference,
    recurring: f.recurring,
    notes: f.notes,
  }));

  const allEntries = [...paymentEntries, ...manualEntries].sort((a, b) =>
    b.date.localeCompare(a.date)
  );

  const entries = allEntries.filter((e) => e.date >= startStr && e.date <= endStr);

  const validatedRevenues = entries.filter((e) => e.type === 'Revenu' && e.status === 'Validé');
  const validatedExpenses = entries.filter((e) => e.type === 'Dépense' && e.status === 'Validé');
  const pendingRevenuesList = entries.filter((e) => e.type === 'Revenu' && e.status === 'En attente');
  const pendingExpensesList = entries.filter((e) => e.type === 'Dépense' && e.status === 'En attente');

  const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
  const totalRevenues = round2(validatedRevenues.reduce((sum, e) => sum + e.amount, 0));
  const totalExpenses = round2(validatedExpenses.reduce((sum, e) => sum + e.amount, 0));
  const netProfit = round2(totalRevenues - totalExpenses);
  const profitMargin = totalRevenues > 0 ? Math.round((netProfit / totalRevenues) * 1000) / 10 : null;
  const paymentsRevenue = round2(
    validatedRevenues.filter((e) => e.source === 'payment').reduce((sum, e) => sum + e.amount, 0)
  );
  const manualRevenue = round2(
    validatedRevenues.filter((e) => e.source === 'manual').reduce((sum, e) => sum + e.amount, 0)
  );
  const pendingRevenues = round2(pendingRevenuesList.reduce((sum, e) => sum + e.amount, 0));
  const pendingExpenses = round2(pendingExpensesList.reduce((sum, e) => sum + e.amount, 0));

  const monthlyPayrollEstimate = round2(
    state.personnels.filter((p) => p.status === 'Actif').reduce((sum, p) => sum + p.salary, 0)
  );

  // Build monthly series (at least 6 months for readability when viewing month/3months)
  const bucketEnd = new Date(Date.UTC(range.end.getUTCFullYear(), range.end.getUTCMonth(), 1));
  let bucketStart = new Date(Date.UTC(range.start.getUTCFullYear(), range.start.getUTCMonth(), 1));
  if (period === 'month' || period === '3months') {
    bucketStart = new Date(Date.UTC(bucketEnd.getUTCFullYear(), bucketEnd.getUTCMonth() - 5, 1));
  }

  let runningNet = 0;
  const monthlySeries: {
    month: string;
    key: string;
    revenus: number;
    depenses: number;
    benefice: number;
    tresorerieCumulee: number;
  }[] = [];

  const cursor = new Date(bucketStart.getTime());
  let guard = 0;
  while (cursor <= bucketEnd && guard < 24) {
    const y = cursor.getUTCFullYear();
    const m = cursor.getUTCMonth();
    const key = monthKey(cursor);
    const label = `${MONTH_LABELS_FR[m]} ${String(y).slice(2)}`;

    const monthRevs = round2(
      allEntries
        .filter((e) => e.type === 'Revenu' && e.status === 'Validé' && e.date.slice(0, 7) === key)
        .reduce((sum, e) => sum + e.amount, 0)
    );
    const monthExps = round2(
      allEntries
        .filter((e) => e.type === 'Dépense' && e.status === 'Validé' && e.date.slice(0, 7) === key)
        .reduce((sum, e) => sum + e.amount, 0)
    );
    const monthProfit = round2(monthRevs - monthExps);
    runningNet = round2(runningNet + monthProfit);

    monthlySeries.push({
      month: label,
      key,
      revenus: monthRevs,
      depenses: monthExps,
      benefice: monthProfit,
      tresorerieCumulee: runningNet,
    });

    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    guard += 1;
  }

  // Category breakdowns
  const buildBreakdown = (
    list: typeof validatedRevenues,
    total: number
  ): { category: string; amount: number; percentage: number; color: string }[] => {
    const map = new Map<string, number>();
    for (const item of list) {
      map.set(item.category, round2((map.get(item.category) || 0) + item.amount));
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([category, amount], index) => ({
        category,
        amount,
        percentage: total > 0 ? Math.round((amount / total) * 1000) / 10 : 0,
        color: FINANCE_COLORS[index % FINANCE_COLORS.length],
      }));
  };

  return {
    period: {
      type: period,
      label: range.label,
      startDate: startStr,
      endDate: endStr,
    },
    summary: {
      totalRevenues,
      totalExpenses,
      netProfit,
      profitMargin,
      paymentsRevenue,
      manualRevenue,
      pendingRevenues,
      pendingExpenses,
      entriesCount: entries.length,
      monthlyPayrollEstimate,
    },
    monthlySeries,
    expensesByCategory: buildBreakdown(validatedExpenses, totalExpenses),
    revenuesByCategory: buildBreakdown(validatedRevenues, totalRevenues),
    entries,
  };
}

