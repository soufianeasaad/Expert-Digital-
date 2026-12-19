import { GoogleGenAI } from '@google/genai';
import { buildDashboardPayload, buildFinancePayload } from './analytics.ts';
import { computeInvoicePaidAmount, resolveInvoiceTotals } from './store.ts';
import type { AiMessageRecord, DatabaseState, UserRole } from './types.ts';

export type AiPeriod = 'month' | '3months' | 'year';

const MODEL_NAME = 'gemini-helium';

let cachedClient: GoogleGenAI | null = null;
let cachedKeyUsed = '';

export function isAiConfigured(): boolean {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  return key.length > 0 && key !== 'MY_GEMINI_API_KEY';
}

function getAiClient(): GoogleGenAI {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key || key === 'MY_GEMINI_API_KEY') {
    throw new AiServiceError(
      503,
      "L’assistant IA n’est pas encore activé. Configurez la clé Gemini dans les paramètres Secrets du projet."
    );
  }
  if (!cachedClient || cachedKeyUsed !== key) {
    cachedClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedKeyUsed = key;
  }
  return cachedClient;
}

export class AiServiceError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function mapGeminiError(err: unknown): AiServiceError {
  if (err instanceof AiServiceError) return err;
  const rawMessage = err instanceof Error ? err.message : String(err);
  const lower = rawMessage.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return new AiServiceError(
      502,
      "La clé Gemini est invalide ou ne dispose pas des droits requis. Vérifiez-la dans le panneau Secrets."
    );
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return new AiServiceError(
      429,
      "Le quota de l’API Gemini est temporairement atteint. Réessayez dans quelques instants."
    );
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return new AiServiceError(
      502,
      "Le modèle d’analyse IA est temporairement indisponible. Réessayez ultérieurement."
    );
  }
  return new AiServiceError(
    502,
    "Impossible de joindre le service d’analyse IA pour le moment. Réessayez dans un instant."
  );
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
      const isTransient =
        msg.includes('503') ||
        msg.includes('500') ||
        msg.includes('unavailable') ||
        msg.includes('timeout') ||
        msg.includes('fetch failed');
      if (!isTransient || attempt === maxRetries) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * Math.pow(2, attempt)));
    }
  }
  throw mapGeminiError(lastError);
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export interface AiOverviewPayload {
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
    // Confidential (admin & manager only)
    activeStaffCount: number | null;
    monthlyPayrollEstimate: number | null;
    periodRevenues: number | null;
    periodExpenses: number | null;
    periodNetProfit: number | null;
    profitMargin: number | null;
  };
}

export function buildAiSnapshot(
  db: DatabaseState,
  role: UserRole,
  period: AiPeriod = 'year'
): { overview: AiOverviewPayload; contextText: string } {
  const canSeeConfidential = role === 'admin' || role === 'manager';
  const dashboard = buildDashboardPayload(db, period);
  const todayIso = new Date().toISOString().slice(0, 10);
  const next30 = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
  const next45 = new Date(Date.now() + 45 * 86400000).toISOString().slice(0, 10);

  const activeClients = db.clients.filter((c) => c.status === 'Actif');
  const pendingClients = db.clients.filter((c) => c.status === 'En attente');
  const inactiveClients = db.clients.filter((c) => c.status === 'Inactif');

  const renewalsSoon = db.clients
    .filter((c) => c.status === 'Actif' && c.endDate >= todayIso && c.endDate <= next45)
    .sort((a, b) => a.endDate.localeCompare(b.endDate))
    .slice(0, 10);

  const topClients = [...db.clients]
    .sort((a, b) => b.contractAmount - a.contractAmount)
    .slice(0, 10);

  const openQuotes = db.quotes.filter((q) => q.status === 'Brouillon' || q.status === 'Envoyé');
  const openQuotesValue = round2(openQuotes.reduce((sum, q) => sum + (q.totalTTC || 0), 0));
  const acceptedQuotes = db.quotes.filter((q) => q.status === 'Accepté');
  const rejectedQuotes = db.quotes.filter((q) => q.status === 'Refusé');

  const invoiceDetails = db.invoices.map((inv) => {
    const totals = resolveInvoiceTotals(inv.items, inv.discountRate, inv.vatStatus, inv.taxRate);
    const paid = computeInvoicePaidAmount(db.payments, inv.id);
    const balance = Math.max(0, round2(totals.totalTTC - paid));
    const isOverdue =
      inv.status === 'En retard' ||
      (balance > 0 && inv.status !== 'Brouillon' && inv.status !== 'Annulée' && inv.dueDate < todayIso);
    return {
      invoiceNumber: inv.invoiceNumber,
      clientName: inv.clientName,
      status: inv.status,
      vatStatus: inv.vatStatus,
      dueDate: inv.dueDate,
      totalTTC: totals.totalTTC,
      paid,
      balance,
      isOverdue,
    };
  });

  const unpaidInvoices = invoiceDetails.filter(
    (i) => i.balance > 0 && i.status !== 'Brouillon' && i.status !== 'Annulée'
  );
  const unpaidInvoicesBalance = round2(unpaidInvoices.reduce((sum, i) => sum + i.balance, 0));
  const overdueInvoices = unpaidInvoices.filter((i) => i.isOverdue);

  const totalCollectedPayments = round2(db.payments.reduce((sum, p) => sum + p.amount, 0));

  const upcomingEvents = db.events
    .filter((ev) => ev.status === 'Planifié' && ev.date >= todayIso && ev.date <= next30)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 12);

  const packStats = db.packs.map((pack) => {
    const linkedIds = new Set(
      db.clientPacks.filter((cp) => cp.packId === pack.id).map((cp) => cp.clientId)
    );
    const linkedClients = db.clients.filter((c) => linkedIds.has(c.id));
    const totalValue = round2(linkedClients.reduce((sum, c) => sum + c.contractAmount, 0));
    return {
      code: pack.code,
      name: pack.name,
      monthlyPrice: pack.monthlyPrice,
      clientsCount: linkedIds.size,
      totalContractValue: totalValue,
    };
  });

  const financePayload = canSeeConfidential ? buildFinancePayload(db, period) : null;
  const activeStaff = canSeeConfidential ? db.personnels.filter((p) => p.status === 'Actif') : [];
  const monthlyPayrollEstimate = canSeeConfidential
    ? round2(activeStaff.reduce((sum, p) => sum + p.salary, 0))
    : null;

  const overview: AiOverviewPayload = {
    configured: isAiConfigured(),
    role,
    period,
    periodLabel: dashboard.period.label,
    includeConfidentialFinance: canSeeConfidential,
    metrics: {
      totalClients: db.clients.length,
      activeClients: activeClients.length,
      pendingClients: pendingClients.length,
      inactiveClients: inactiveClients.length,
      totalContractValue: round2(dashboard.kpis.totalRevenue.value),
      monthlyRecurringRevenue: round2(dashboard.kpis.monthlyRevenue.value),
      openQuotesCount: openQuotes.length,
      openQuotesValue,
      unpaidInvoicesCount: unpaidInvoices.length,
      unpaidInvoicesBalance,
      overdueInvoicesCount: overdueInvoices.length,
      upcomingEventsCount: upcomingEvents.length,
      documentsCount: db.documents.length,
      totalCollectedPayments,
      activeStaffCount: canSeeConfidential ? activeStaff.length : null,
      monthlyPayrollEstimate,
      periodRevenues: financePayload ? financePayload.summary.totalRevenues : null,
      periodExpenses: financePayload ? financePayload.summary.totalExpenses : null,
      periodNetProfit: financePayload ? financePayload.summary.netProfit : null,
      profitMargin: financePayload ? financePayload.summary.profitMargin : null,
    },
  };

  // Build concise, factual, role-scoped context text for Gemini
  const sections: string[] = [
    `AGENCE : ${db.settings.companyName}`,
    `DATE DU JOUR : ${todayIso}`,
    `PÉRIODE ANALYSÉE : ${dashboard.period.label} (${dashboard.period.startDate} → ${dashboard.period.endDate})`,
    `RÔLE UTILISATEUR CONNECTÉ : ${role === 'admin' ? 'Administrateur' : role === 'manager' ? 'Manager' : 'Employé'}`,
    '',
    '=== CLIENTS & CONTRATS ===',
    `- Total clients : ${db.clients.length} (Actifs : ${activeClients.length}, En attente : ${pendingClients.length}, Inactifs : ${inactiveClients.length})`,
    `- Valeur totale des contrats : ${overview.metrics.totalContractValue} EUR`,
    `- Revenus mensuels récurrents estimés (MRR) : ${overview.metrics.monthlyRecurringRevenue} EUR`,
    `- Renouvellements sous 45 jours : ${
      renewalsSoon.length === 0
        ? 'aucun'
        : renewalsSoon
            .map((c) => `${c.companyName} (fin le ${c.endDate}, ${c.contractAmount} EUR)`)
            .join(' ; ')
    }`,
    `- Top clients par montant de contrat : ${topClients
      .map(
        (c) =>
          `${c.companyName} [${c.status}] (${c.industry}, ${c.contractAmount} EUR, fin ${c.endDate})`
      )
      .join(' ; ')}`,
    '',
    '=== PACKS DE SERVICES ===',
    ...packStats.map(
      (p) =>
        `- ${p.code} ${p.name} : ${p.clientsCount} client(s) associé(s), tarif mensuel ${p.monthlyPrice} EUR, valeur contrats liés ${p.totalContractValue} EUR`
    ),
    '',
    '=== DEVIS (PIPELINE COMMERCIAL) ===',
    `- Total devis : ${db.quotes.length} | Ouverts (Brouillon/Envoyé) : ${openQuotes.length} (${openQuotesValue} EUR TTC) | Acceptés : ${acceptedQuotes.length} | Refusés : ${rejectedQuotes.length}`,
    ...db.quotes
      .slice(0, 15)
      .map(
        (q) =>
          `- ${q.quoteNumber} | ${q.clientName} | ${q.status} | ${q.totalTTC} EUR TTC | émis ${q.issueDate}, valide jusqu'au ${q.validUntil}`
      ),
    '',
    '=== FACTURES & PAIEMENTS ===',
    `- Total encaissé (paiements enregistrés) : ${totalCollectedPayments} EUR (${db.payments.length} règlement(s))`,
    `- Factures impayées ou partielles : ${unpaidInvoices.length} (solde restant total : ${unpaidInvoicesBalance} EUR) | En retard : ${overdueInvoices.length}`,
    ...invoiceDetails
      .slice(0, 20)
      .map(
        (i) =>
          `- ${i.invoiceNumber} | ${i.clientName} | ${i.status} | TVA: ${i.vatStatus} | Total: ${i.totalTTC} EUR | Payé: ${i.paid} EUR | Reste: ${i.balance} EUR | Échéance: ${i.dueDate}${i.isOverdue ? ' [EN RETARD]' : ''}`
      ),
    '',
    '=== CALENDRIER (30 PROCHAINS JOURS) ===',
    upcomingEvents.length === 0
      ? '- Aucun rendez-vous planifié sur les 30 prochains jours.'
      : upcomingEvents
          .map((e) => `- ${e.date} ${e.startTime} : ${e.title} (${e.type}${e.location ? `, ${e.location}` : ''})`)
          .join('\n'),
    '',
    '=== DOCUMENTS (STOCKAGE) ===',
    `- Total fichiers archivés : ${db.documents.length}`,
  ];

  if (canSeeConfidential && financePayload) {
    const deptCounts = new Map<string, number>();
    for (const p of activeStaff) {
      deptCounts.set(p.department, (deptCounts.get(p.department) || 0) + 1);
    }
    sections.push(
      '',
      '=== FINANCES CONFIDENTIELLES (ADMIN/MANAGER) ===',
      `- Revenus validés (${financePayload.period.label}) : ${financePayload.summary.totalRevenues} EUR (dont paiements clients : ${financePayload.summary.paymentsRevenue} EUR, revenus manuels : ${financePayload.summary.manualRevenue} EUR)`,
      `- Dépenses validées (${financePayload.period.label}) : ${financePayload.summary.totalExpenses} EUR`,
      `- Bénéfice net (${financePayload.period.label}) : ${financePayload.summary.netProfit} EUR`,
      `- Marge nette : ${financePayload.summary.profitMargin}%`,
      `- Revenus en attente : ${financePayload.summary.pendingRevenues} EUR | Dépenses en attente : ${financePayload.summary.pendingExpenses} EUR`,
      `- Répartition dépenses : ${
        financePayload.expensesByCategory.length === 0
          ? 'aucune'
          : financePayload.expensesByCategory
              .map((c) => `${c.category}: ${c.amount} EUR (${c.percentage}%)`)
              .join(' ; ')
      }`,
      `- Répartition revenus : ${
        financePayload.revenuesByCategory.length === 0
          ? 'aucune'
          : financePayload.revenuesByCategory
              .map((c) => `${c.category}: ${c.amount} EUR (${c.percentage}%)`)
              .join(' ; ')
      }`,
      `- Évolution mensuelle (Revenus / Dépenses / Bénéfice) : ${financePayload.monthlySeries
        .map((m) => `${m.month}: +${m.revenus} / -${m.depenses} = ${m.benefice} EUR`)
        .join(' ; ')}`,
      '',
      '=== ÉQUIPE & MASSE SALARIALE (ADMIN/MANAGER) ===',
      `- Effectif total : ${db.personnels.length} (Actifs : ${activeStaff.length})`,
      `- Masse salariale mensuelle estimée : ${monthlyPayrollEstimate} EUR`,
      `- Départements : ${Array.from(deptCounts.entries())
        .map(([dept, cnt]) => `${dept} (${cnt})`)
        .join(', ')}`
    );
  } else {
    sections.push(
      '',
      "NOTE DE CONFIDENTIALITÉ : L'utilisateur a le rôle Employé. Tu n'as pas accès aux salaires, au détail du personnel ni aux dépenses/bénéfices nets. Si on te les demande, explique poliment que ces données sont réservées aux Managers et Administrateurs."
    );
  }

  return {
    overview,
    contextText: sections.join('\n'),
  };
}

function buildSystemInstruction(companyName: string, contextText: string): string {
  return [
    `Tu es l’assistant IA stratégique et analytique de l’agence digitale « ${companyName} ».`,
    `Tu t'exprimes exclusivement en français, de manière claire, structurée, concise et professionnelle (comme un directeur financier et opérationnel senior).`,
    `Appuie TOUTES tes réponses uniquement sur les données réelles ci-dessous. N'invente jamais de chiffre, de client, de facture ou de contrat qui n'apparaît pas dans le contexte.`,
    `Lorsque tu cites des montants, utilise le format français (ex. : 12 450 €).`,
    `Privilégie les listes à puces concises, les titres Markdown courts (###) et des recommandations actionnables et chiffrées.`,
    '',
    'DONNÉES ACTUELLES DE L’AGENCE (SOURCE DE VÉRITÉ) :',
    contextText,
  ].join('\n');
}

export async function generateAiChatReply(
  db: DatabaseState,
  role: UserRole,
  period: AiPeriod,
  history: AiMessageRecord[],
  newUserMessage: string
): Promise<string> {
  const ai = getAiClient();
  const { contextText } = buildAiSnapshot(db, role, period);
  const systemInstruction = buildSystemInstruction(db.settings.companyName, contextText);

  // Keep last 12 messages for clean stateless replay (zero server-side session retention)
  const recentHistory = history.slice(-12);
  const input = [
    ...recentHistory.map((m) =>
      m.role === 'user'
        ? {
            type: 'user_input' as const,
            content: [{ type: 'text' as const, text: m.content }],
          }
        : {
            type: 'model_output' as const,
            content: [{ type: 'text' as const, text: m.content }],
          }
    ),
    {
      type: 'user_input' as const,
      content: [{ type: 'text' as const, text: newUserMessage }],
    },
  ];

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: MODEL_NAME,
      input,
      system_instruction: systemInstruction,
      store: false,
    })
  );

  const replyText = (interaction.output_text || '').trim();
  if (!replyText) {
    throw new AiServiceError(
      502,
      "L’assistant IA n’a renvoyé aucune réponse exploitable. Veuillez reformuler votre question."
    );
  }
  return replyText;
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

export async function generateAiDiagnostic(
  db: DatabaseState,
  role: UserRole,
  period: AiPeriod
): Promise<AiDiagnosticReport> {
  const ai = getAiClient();
  const { overview, contextText } = buildAiSnapshot(db, role, period);
  const systemInstruction = buildSystemInstruction(db.settings.companyName, contextText);

  const prompt = [
    `Réalise un diagnostic exécutif complet et chiffré des performances de l'agence pour la période « ${overview.periodLabel} ».`,
    `Appuie-toi exclusivement sur les chiffres réels du contexte.`,
    `- score : entier entre 0 et 100 reflétant la santé globale (recouvrement, pipeline devis, rétention clients${overview.includeConfidentialFinance ? ', marge et rentabilité' : ''}).`,
    `- healthLabel : exactement l'une de ces valeurs : "Excellente", "Solide", "À surveiller", "Critique".`,
    `- executiveSummary : synthèse claire en 3 à 4 phrases avec chiffres précis.`,
    `- strengths : 3 à 4 points forts concrets et chiffrés.`,
    `- risks : 3 à 4 points de vigilance ou risques concrets et chiffrés.`,
    `- recommendations : 4 actions prioritaires très concrètes, avec priority ("Haute", "Moyenne" ou "Basse"), impact attendu et action immédiate.`,
  ].join('\n');

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: MODEL_NAME,
      input: prompt,
      system_instruction: systemInstruction,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            score: { type: 'integer' },
            healthLabel: {
              type: 'string',
              enum: ['Excellente', 'Solide', 'À surveiller', 'Critique'],
            },
            executiveSummary: { type: 'string' },
            strengths: {
              type: 'array',
              items: { type: 'string' },
            },
            risks: {
              type: 'array',
              items: { type: 'string' },
            },
            recommendations: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  priority: { type: 'string', enum: ['Haute', 'Moyenne', 'Basse'] },
                  impact: { type: 'string' },
                  action: { type: 'string' },
                },
                required: ['title', 'priority', 'impact', 'action'],
              },
            },
          },
          required: ['score', 'healthLabel', 'executiveSummary', 'strengths', 'risks', 'recommendations'],
        },
      },
    })
  );

  const rawJson = (interaction.output_text || '').trim();
  if (!rawJson) {
    throw new AiServiceError(
      502,
      "Impossible de générer le diagnostic IA pour le moment. Réessayez."
    );
  }

  let parsed: Omit<AiDiagnosticReport, 'generatedAt' | 'periodLabel'>;
  try {
    parsed = JSON.parse(rawJson) as Omit<AiDiagnosticReport, 'generatedAt' | 'periodLabel'>;
  } catch {
    throw new AiServiceError(
      502,
      "Le format de réponse du diagnostic IA était invalide. Veuillez relancer l’analyse."
    );
  }

  const clampedScore = Math.max(0, Math.min(100, Math.round(Number(parsed.score) || 0)));
  const validHealth = ['Excellente', 'Solide', 'À surveiller', 'Critique'].includes(
    parsed.healthLabel
  )
    ? parsed.healthLabel
    : clampedScore >= 80
      ? 'Excellente'
      : clampedScore >= 60
        ? 'Solide'
        : clampedScore >= 40
          ? 'À surveiller'
          : 'Critique';

  return {
    score: clampedScore,
    healthLabel: validHealth,
    executiveSummary: String(parsed.executiveSummary || ''),
    strengths: Array.isArray(parsed.strengths) ? parsed.strengths.map(String).slice(0, 6) : [],
    risks: Array.isArray(parsed.risks) ? parsed.risks.map(String).slice(0, 6) : [],
    recommendations: Array.isArray(parsed.recommendations)
      ? parsed.recommendations.slice(0, 6).map((r) => ({
          title: String(r?.title || ''),
          priority:
            r?.priority === 'Haute' || r?.priority === 'Moyenne' || r?.priority === 'Basse'
              ? r.priority
              : 'Moyenne',
          impact: String(r?.impact || ''),
          action: String(r?.action || ''),
        }))
      : [],
    generatedAt: new Date().toISOString(),
    periodLabel: overview.periodLabel,
  };
}
