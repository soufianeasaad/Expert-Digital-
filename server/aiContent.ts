import { GoogleGenAI } from '@google/genai';
import { AiServiceError } from './ai.ts';
import type {
  AdsContentOutput,
  DatabaseState,
  MarketingContentOutput,
  MarketingContentType,
  SeoContentOutput,
  SocialContentOutput,
} from './types.ts';

const MODEL_NAME = 'gemini-helium';

let cachedClient: GoogleGenAI | null = null;
let cachedKey = '';

function getAiClient(): GoogleGenAI {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key || key === 'MY_GEMINI_API_KEY') {
    throw new AiServiceError(
      503,
      "Le studio IA n’est pas encore activé. Configurez la clé Gemini dans les paramètres Secrets du projet."
    );
  }
  if (!cachedClient || cachedKey !== key) {
    cachedClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    cachedKey = key;
  }
  return cachedClient;
}

function mapGeminiError(err: unknown): AiServiceError {
  if (err instanceof AiServiceError) return err;
  const lower = (err instanceof Error ? err.message : String(err)).toLowerCase();
  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return new AiServiceError(
      502,
      'La clé Gemini est invalide ou ne dispose pas des droits requis. Vérifiez-la dans le panneau Secrets.'
    );
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return new AiServiceError(
      429,
      'Le quota de l’API Gemini est temporairement atteint. Réessayez dans quelques instants.'
    );
  }
  return new AiServiceError(
    502,
    'Impossible de générer le contenu IA pour le moment. Réessayez dans un instant.'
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
      const transient =
        msg.includes('503') ||
        msg.includes('500') ||
        msg.includes('unavailable') ||
        msg.includes('timeout') ||
        msg.includes('fetch failed');
      if (!transient || attempt === maxRetries) break;
      await new Promise((resolve) => setTimeout(resolve, 400 * Math.pow(2, attempt)));
    }
  }
  throw mapGeminiError(lastError);
}

export interface MarketingGenerateParams {
  type: MarketingContentType;
  clientId: string;
  channel: string;
  objective: string;
  tone: string;
  brief: string;
  primaryKeyword: string;
  secondaryKeywords: string;
  targetAudience: string;
  wordCount: 'court' | 'standard' | 'complet';
  variantsCount: number;
  monthlyBudget: number;
  offer: string;
}

function buildBrandContext(db: DatabaseState, clientId: string): {
  clientName: string;
  contextLines: string;
} {
  const client = clientId ? db.clients.find((c) => c.id === clientId) : undefined;
  if (!client) {
    return {
      clientName: '',
      contextLines: [
        `MARQUE : ${db.settings.companyName} (Agence digitale)`,
        `POSITIONNEMENT : ${db.settings.description}`,
      ].join('\n'),
    };
  }
  const linkedPackIds = new Set(
    db.clientPacks.filter((cp) => cp.clientId === client.id).map((cp) => cp.packId)
  );
  const packNames = db.packs
    .filter((p) => linkedPackIds.has(p.id))
    .map((p) => p.name)
    .join(', ');

  return {
    clientName: client.companyName,
    contextLines: [
      `CLIENT : ${client.companyName}`,
      `SECTEUR D'ACTIVITÉ : ${client.industry}`,
      packNames ? `PACKS SOUSCRITS : ${packNames}` : '',
      client.notes ? `NOTES CONTEXTUELLES : ${client.notes}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
  };
}

export async function generateMarketingContent(
  db: DatabaseState,
  params: MarketingGenerateParams
): Promise<{ title: string; clientName: string; output: MarketingContentOutput }> {
  const ai = getAiClient();
  const { clientName, contextLines } = buildBrandContext(db, params.clientId);

  const baseSystem = [
    `Tu es un directeur de création, rédacteur SEO senior et expert en acquisition payante travaillant pour l’agence « ${db.settings.companyName} ».`,
    `Tu produis exclusivement des livrables en français irréprochable, immédiatement exploitables en production pour le client ou l’agence.`,
    `Adapte précisément le vocabulaire, les angles marketing et les appels à l’action au secteur et à l’audience indiqués.`,
    '',
    'CONTEXTE MARQUE / CLIENT :',
    contextLines,
  ].join('\n');

  if (params.type === 'social') {
    const prompt = [
      `Génère exactement ${params.variantsCount} variante(s) distincte(s) de publication pour **${params.channel}**.`,
      `- Objectif : ${params.objective}`,
      `- Ton : ${params.tone}`,
      params.targetAudience ? `- Audience cible : ${params.targetAudience}` : '',
      params.offer ? `- Offre / point clé : ${params.offer}` : '',
      `- Brief : ${params.brief}`,
      '',
      `Pour chaque variante :`,
      `- hook : accroche forte (1 phrase courte qui arrête le scroll).`,
      `- caption : texte complet prêt à publier avec sauts de ligne naturels et rythme adapté à ${params.channel}.`,
      `- cta : appel à l'action clair.`,
      `- hashtags : 5 à 8 hashtags pertinents sans doublons (commençant par #).`,
      `- visualIdea : idée concrète de visuel, carrousel ou vidéo courte.`,
      `- bestPostingTime : créneau optimal recommandé (ex. "Mardi 11h30 – 12h30").`,
      `- suggestedTitle : titre interne concis pour archiver cette création.`,
    ]
      .filter(Boolean)
      .join('\n');

    const interaction = await withRetry(() =>
      ai.interactions.create({
        model: MODEL_NAME,
        input: prompt,
        system_instruction: baseSystem,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              suggestedTitle: { type: 'string' },
              variants: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    hook: { type: 'string' },
                    caption: { type: 'string' },
                    cta: { type: 'string' },
                    hashtags: { type: 'array', items: { type: 'string' } },
                    visualIdea: { type: 'string' },
                    bestPostingTime: { type: 'string' },
                  },
                  required: ['hook', 'caption', 'cta', 'hashtags', 'visualIdea', 'bestPostingTime'],
                },
              },
            },
            required: ['suggestedTitle', 'variants'],
          },
        },
      })
    );

    const parsed = parseJsonObject<{
      suggestedTitle: string;
      variants: SocialContentOutput['variants'];
    }>(interaction.output_text);

    const output: SocialContentOutput = {
      kind: 'social',
      platform: params.channel,
      variants: Array.isArray(parsed.variants)
        ? parsed.variants.slice(0, Math.min(3, Math.max(1, params.variantsCount)))
        : [],
    };
    if (output.variants.length === 0) {
      throw new AiServiceError(502, 'Aucune variante de publication n’a été générée.');
    }

    return {
      title: parsed.suggestedTitle?.trim() || `${params.channel} — ${params.objective}`,
      clientName,
      output,
    };
  }

  if (params.type === 'seo') {
    const wordTarget =
      params.wordCount === 'court' ? '400 à 500 mots' : params.wordCount === 'complet' ? '1 100 à 1 300 mots' : '750 à 900 mots';

    const prompt = [
      `Rédige un contenu SEO complet de type **${params.channel}**.`,
      `- Objectif : ${params.objective}`,
      `- Ton : ${params.tone}`,
      `- Longueur visée : ${wordTarget}`,
      params.primaryKeyword ? `- Mot-clé principal : ${params.primaryKeyword}` : '',
      params.secondaryKeywords ? `- Mots-clés secondaires : ${params.secondaryKeywords}` : '',
      params.targetAudience ? `- Audience cible : ${params.targetAudience}` : '',
      `- Brief : ${params.brief}`,
      '',
      `Exigences strictes :`,
      `- seoTitle : balise Title optimisée (50 à 60 caractères max).`,
      `- metaDescription : méta-description engageante (140 à 160 caractères max).`,
      `- slug : URL courte en minuscules avec tirets (sans accents ni espaces).`,
      `- targetKeywords : 6 à 10 mots-clés / expressions longue traîne.`,
      `- articleMarkdown : contenu complet structuré en Markdown (## H2, ### H3, paragraphes fluides, listes à puces, conclusion avec CTA).`,
      `- faqItems : 3 questions/réponses optimisées pour les extraits enrichis (Featured Snippets).`,
      `- internalLinkIdeas : 3 idées de maillage interne pertinentes.`,
    ]
      .filter(Boolean)
      .join('\n');

    const interaction = await withRetry(() =>
      ai.interactions.create({
        model: MODEL_NAME,
        input: prompt,
        system_instruction: baseSystem,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              seoTitle: { type: 'string' },
              metaDescription: { type: 'string' },
              slug: { type: 'string' },
              targetKeywords: { type: 'array', items: { type: 'string' } },
              articleMarkdown: { type: 'string' },
              faqItems: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    question: { type: 'string' },
                    answer: { type: 'string' },
                  },
                  required: ['question', 'answer'],
                },
              },
              internalLinkIdeas: { type: 'array', items: { type: 'string' } },
            },
            required: [
              'seoTitle',
              'metaDescription',
              'slug',
              'targetKeywords',
              'articleMarkdown',
              'faqItems',
              'internalLinkIdeas',
            ],
          },
        },
      })
    );

    const parsed = parseJsonObject<Omit<SeoContentOutput, 'kind'>>(interaction.output_text);
    if (!parsed.articleMarkdown?.trim()) {
      throw new AiServiceError(502, 'Le contenu SEO généré était vide. Veuillez réessayer.');
    }

    const output: SeoContentOutput = {
      kind: 'seo',
      seoTitle: String(parsed.seoTitle || '').trim(),
      metaDescription: String(parsed.metaDescription || '').trim(),
      slug: String(parsed.slug || '').trim(),
      targetKeywords: Array.isArray(parsed.targetKeywords) ? parsed.targetKeywords.map(String) : [],
      articleMarkdown: String(parsed.articleMarkdown || '').trim(),
      faqItems: Array.isArray(parsed.faqItems) ? parsed.faqItems : [],
      internalLinkIdeas: Array.isArray(parsed.internalLinkIdeas)
        ? parsed.internalLinkIdeas.map(String)
        : [],
    };

    return {
      title: output.seoTitle || `${params.channel} — ${params.primaryKeyword || params.objective}`,
      clientName,
      output,
    };
  }

  // Ads campaign
  const budgetNote =
    params.monthlyBudget > 0
      ? `${params.monthlyBudget.toLocaleString('fr-FR')} € / mois`
      : 'Budget à optimiser selon les tests initiaux';

  const prompt = [
    `Conçois une campagne publicitaire complète et opérationnelle sur **${params.channel}**.`,
    `- Objectif : ${params.objective}`,
    `- Ton : ${params.tone}`,
    `- Budget mensuel : ${budgetNote}`,
    params.targetAudience ? `- Audience cible : ${params.targetAudience}` : '',
    params.offer ? `- Offre / proposition de valeur : ${params.offer}` : '',
    `- Brief : ${params.brief}`,
    '',
    `Exigences :`,
    `- campaignName : nom clair et structuré de la campagne.`,
    `- strategySummary : stratégie synthétique en 3 phrases.`,
    `- audiences : 3 à 4 segments d'audience précis à cibler.`,
    `- adCopies : 3 annonces complètes et variées (headline <= 30-45 car., headline2 accroche secondaire, description persuasive, cta).`,
    `- keywords : 8 à 12 mots-clés / centres d'intérêt cibles.`,
    `- budgetSplit : répartition en pourcentage (somme = 100%) sur 3 phases ou segments avec justification.`,
    `- targetKpis : 4 KPI cibles réalistes (ex. CTR, CPC, CPA, ROAS) avec objectifs chiffrés indicatifs.`,
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await withRetry(() =>
    ai.interactions.create({
      model: MODEL_NAME,
      input: prompt,
      system_instruction: baseSystem,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            campaignName: { type: 'string' },
            strategySummary: { type: 'string' },
            audiences: { type: 'array', items: { type: 'string' } },
            adCopies: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  headline: { type: 'string' },
                  headline2: { type: 'string' },
                  description: { type: 'string' },
                  cta: { type: 'string' },
                },
                required: ['headline', 'headline2', 'description', 'cta'],
              },
            },
            keywords: { type: 'array', items: { type: 'string' } },
            budgetSplit: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  segment: { type: 'string' },
                  percentage: { type: 'integer' },
                  rationale: { type: 'string' },
                },
                required: ['segment', 'percentage', 'rationale'],
              },
            },
            targetKpis: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  metric: { type: 'string' },
                  target: { type: 'string' },
                },
                required: ['metric', 'target'],
              },
            },
          },
          required: [
            'campaignName',
            'strategySummary',
            'audiences',
            'adCopies',
            'keywords',
            'budgetSplit',
            'targetKpis',
          ],
        },
      },
    })
  );

  const parsed = parseJsonObject<Omit<AdsContentOutput, 'kind' | 'channel'>>(interaction.output_text);
  const output: AdsContentOutput = {
    kind: 'ads',
    channel: params.channel,
    campaignName: String(parsed.campaignName || '').trim(),
    strategySummary: String(parsed.strategySummary || '').trim(),
    audiences: Array.isArray(parsed.audiences) ? parsed.audiences.map(String) : [],
    adCopies: Array.isArray(parsed.adCopies) ? parsed.adCopies : [],
    keywords: Array.isArray(parsed.keywords) ? parsed.keywords.map(String) : [],
    budgetSplit: Array.isArray(parsed.budgetSplit) ? parsed.budgetSplit : [],
    targetKpis: Array.isArray(parsed.targetKpis) ? parsed.targetKpis : [],
  };

  if (output.adCopies.length === 0) {
    throw new AiServiceError(502, 'Aucune annonce publicitaire n’a été générée.');
  }

  return {
    title: output.campaignName || `${params.channel} — ${params.objective}`,
    clientName,
    output,
  };
}

function parseJsonObject<T>(rawText: string | undefined): T {
  const clean = (rawText || '').trim();
  if (!clean) {
    throw new AiServiceError(502, 'Le service IA n’a renvoyé aucun contenu.');
  }
  try {
    return JSON.parse(clean) as T;
  } catch {
    throw new AiServiceError(
      502,
      'La réponse IA n’a pas pu être interprétée. Veuillez relancer la génération.'
    );
  }
}
