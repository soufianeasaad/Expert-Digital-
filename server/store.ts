import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { buildStarterPdfBuffer, ensureUploadsDir, resolveSafeUploadPath } from './documents.ts';
import type {
  CalendarEventRecord,
  ClientPackLink,
  ClientRecord,
  DatabaseState,
  DocumentRecord,
  FinanceRecord,
  InvoiceRecord,
  PackRecord,
  PaymentRecord,
  PersonnelRecord,
  QuoteItemRecord,
  QuoteRecord,
  UserRecord,
  VatStatus,
} from './types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'expert-digital.json');

function buildClientPacks(clients: ClientRecord[]): ClientPackLink[] {
  const links: ClientPackLink[] = [];
  for (const client of clients) {
    links.push({
      id: `cp-${client.id}-${client.packId}`,
      clientId: client.id,
      packId: client.packId,
      isPrimary: true,
      startDate: client.startDate,
      endDate: client.endDate,
    });
    const extras = Array.from(new Set(client.additionalPackIds || [])).filter(
      (id) => id !== client.packId
    );
    for (const packId of extras) {
      links.push({
        id: `cp-${client.id}-${packId}`,
        clientId: client.id,
        packId,
        isPrimary: false,
        startDate: client.startDate,
        endDate: client.endDate,
      });
    }
  }
  return links;
}

function createInitialSeed(): DatabaseState {
  const now = new Date().toISOString();

  const packs: PackRecord[] = [
    {
      id: 'pack-01',
      code: 'PACK 01',
      name: 'Gestion des réseaux sociaux',
      icon: 'share',
      description:
        'Gestion et développement de la présence digitale des entreprises sur les réseaux sociaux.',
      features: [
        'Gestion des comptes Facebook, Instagram, LinkedIn et TikTok',
        'Création de contenus visuels',
        'Planification des publications',
        'Animation des communautés',
        'Analyse des performances',
        'Élaboration de stratégies Social Media',
      ],
      monthlyPrice: 1450,
      isActive: true,
      createdAt: '2025-01-10T09:00:00.000Z',
      updatedAt: '2025-01-10T09:00:00.000Z',
    },
    {
      id: 'pack-02',
      code: 'PACK 02',
      name: 'Création de sites Web',
      icon: 'code',
      description:
        'Conception et développement de solutions web modernes adaptées aux besoins des entreprises.',
      features: [
        'Création de sites vitrines',
        'Création de sites e-commerce',
        'Design UI/UX responsive',
        'Développement Frontend et Backend',
        'Optimisation des performances',
        'Maintenance et mise à jour des sites',
      ],
      monthlyPrice: 2800,
      isActive: true,
      createdAt: '2025-01-10T09:05:00.000Z',
      updatedAt: '2025-01-10T09:05:00.000Z',
    },
    {
      id: 'pack-03',
      code: 'PACK 03',
      name: 'Référencement naturel (SEO)',
      icon: 'search',
      description:
        'Amélioration de la visibilité des sites web sur les moteurs de recherche.',
      features: [
        'Audit SEO',
        'Recherche de mots-clés',
        'Optimisation On-page',
        'Optimisation technique',
        'Stratégie de contenu SEO',
        'Netlinking',
        'Suivi des positions et du trafic organique',
      ],
      monthlyPrice: 1850,
      isActive: true,
      createdAt: '2025-01-10T09:10:00.000Z',
      updatedAt: '2025-01-10T09:10:00.000Z',
    },
    {
      id: 'pack-04',
      code: 'PACK 04',
      name: 'Référencement payant (SEA)',
      icon: 'target',
      description:
        "Création et optimisation de campagnes publicitaires afin d'acquérir du trafic qualifié et de développer les ventes.",
      features: [
        'Création de campagnes Google Ads',
        'Gestion des campagnes publicitaires',
        'Recherche de mots-clés publicitaires',
        'Optimisation du budget',
        'Suivi des conversions',
        'Analyse des KPI : CPC, CPM, CTR, CPA et ROAS',
        'Reporting des performances publicitaires',
      ],
      monthlyPrice: 2200,
      isActive: true,
      createdAt: '2025-01-10T09:15:00.000Z',
      updatedAt: '2025-01-10T09:15:00.000Z',
    },
  ];

  const personnels: PersonnelRecord[] = [
    {
      id: 'staff-01',
      fullName: 'Salma Benjelloun',
      photoUrl: '/src/assets/images/staff_portrait_one_1797690732196.jpg',
      email: 'salma.benjelloun@expertdigital.fr',
      phone: '+33 6 42 18 75 90',
      position: 'Directrice Social Media',
      department: 'Réseaux sociaux',
      hireDate: '2023-03-14',
      contractType: 'CDI',
      salary: 4200,
      status: 'Actif',
      createdAt: '2023-03-14T09:00:00.000Z',
      updatedAt: now,
    },
    {
      id: 'staff-02',
      fullName: 'Julien Delacroix',
      photoUrl: '/src/assets/images/staff_portrait_two_1797690733056.jpg',
      email: 'julien.delacroix@expertdigital.fr',
      phone: '+33 6 58 29 11 43',
      position: 'Architecte Web Full-Stack',
      department: 'Développement Web',
      hireDate: '2022-09-01',
      contractType: 'CDI',
      salary: 5100,
      status: 'Actif',
      createdAt: '2022-09-01T09:00:00.000Z',
      updatedAt: now,
    },
    {
      id: 'staff-03',
      fullName: 'Camille Laurent',
      photoUrl: '/src/assets/images/staff_portrait_three_1797690733147.jpg',
      email: 'camille.laurent@expertdigital.fr',
      phone: '+33 6 71 04 38 62',
      position: 'Responsable Stratégie SEO',
      department: 'SEO & Contenu',
      hireDate: '2024-01-15',
      contractType: 'CDI',
      salary: 4000,
      status: 'Actif',
      createdAt: '2024-01-15T09:00:00.000Z',
      updatedAt: now,
    },
    {
      id: 'staff-04',
      fullName: 'Mehdi El Fassi',
      photoUrl: '',
      email: 'mehdi.elfassi@expertdigital.fr',
      phone: '+33 6 33 90 12 78',
      position: 'Consultant Senior Google Ads',
      department: 'SEA & Acquisition',
      hireDate: '2024-06-03',
      contractType: 'CDI',
      salary: 3900,
      status: 'Actif',
      createdAt: '2024-06-03T09:00:00.000Z',
      updatedAt: now,
    },
    {
      id: 'staff-05',
      fullName: 'Inès Chraïbi',
      photoUrl: '',
      email: 'ines.chraibi@expertdigital.fr',
      phone: '+33 6 88 15 47 21',
      position: 'Designer UI/UX',
      department: 'Développement Web',
      hireDate: '2025-02-10',
      contractType: 'CDD',
      salary: 3300,
      status: 'Actif',
      createdAt: '2025-02-10T09:00:00.000Z',
      updatedAt: now,
    },
    {
      id: 'staff-06',
      fullName: 'Thomas Mercier',
      photoUrl: '',
      email: 'thomas.mercier@expertdigital.fr',
      phone: '+33 6 19 64 82 55',
      position: 'Chargé de Production Vidéo',
      department: 'Réseaux sociaux',
      hireDate: '2026-04-06',
      contractType: 'Freelance',
      salary: 2900,
      status: 'Inactif',
      createdAt: '2026-04-06T09:00:00.000Z',
      updatedAt: now,
    },
    {
      id: 'staff-07',
      fullName: 'Nadia Mansouri',
      photoUrl: '',
      email: 'nadia.mansouri@expertdigital.fr',
      phone: '+33 6 95 27 60 14',
      position: 'Spécialiste Traffic & Analytics',
      department: 'SEA & Acquisition',
      hireDate: '2026-11-16',
      contractType: 'CDI',
      salary: 3750,
      status: 'Actif',
      createdAt: '2026-11-16T09:00:00.000Z',
      updatedAt: now,
    },
  ];

  const clients: ClientRecord[] = [
    {
      id: 'cli-01',
      companyName: 'Maison Verrière',
      contactName: 'Claire Moreau',
      email: 'c.moreau@maisonverriere.fr',
      phone: '+33 1 42 68 19 20',
      address: '24 Rue du Faubourg Saint-Honoré, 75008 Paris',
      industry: 'Architecture & Design',
      packId: 'pack-02',
      additionalPackIds: ['pack-03'],
      startDate: '2026-01-12',
      endDate: '2027-01-11',
      contractAmount: 38500,
      status: 'Actif',
      notes: 'Refonte complète du site vitrine et optimisation SEO sur les requêtes architecturales.',
      createdAt: '2026-01-12T10:00:00.000Z',
      updatedAt: now,
    },
    {
      id: 'cli-02',
      companyName: 'Atlas Mobilité',
      contactName: 'Youssef Berrada',
      email: 'y.berrada@atlasmobilite.ma',
      phone: '+212 5 22 49 31 08',
      address: "Boulevard d'Anfa, 20000 Casablanca",
      industry: 'Transport & Logistique',
      packId: 'pack-04',
      additionalPackIds: ['pack-01'],
      startDate: '2026-02-05',
      endDate: '2027-02-04',
      contractAmount: 31200,
      status: 'Actif',
      notes: 'Campagnes Search & Performance Max B2B avec suivi CPA hebdomadaire.',
      createdAt: '2026-02-05T10:00:00.000Z',
      updatedAt: now,
    },
    {
      id: 'cli-03',
      companyName: 'Clinique Lumière',
      contactName: 'Dr. Hélène Garnier',
      email: 'direction@cliniquelumiere.fr',
      phone: '+33 4 72 19 45 60',
      address: '18 Cours Lafayette, 69003 Lyon',
      industry: 'Santé & Bien-être',
      packId: 'pack-03',
      additionalPackIds: [],
      startDate: '2026-03-02',
      endDate: '2027-03-01',
      contractAmount: 22200,
      status: 'Actif',
      notes: 'SEO local multi-praticiens et rédaction de guides santé vérifiés.',
      createdAt: '2026-03-02T10:00:00.000Z',
      updatedAt: now,
    },
    {
      id: 'cli-04',
      companyName: 'Atelier Kenza',
      contactName: 'Kenza Tazi',
      email: 'hello@atelierkenza.com',
      phone: '+33 1 55 82 34 11',
      address: '9 Rue de Turenne, 75004 Paris',
      industry: 'Mode & E-commerce',
      packId: 'pack-01',
      additionalPackIds: ['pack-02'],
      startDate: '2026-04-10',
      endDate: '2027-04-09',
      contractAmount: 29400,
      status: 'Actif',
      notes: 'Direction artistique Instagram/TikTok et maintenance de la boutique e-commerce.',
      createdAt: '2026-04-10T10:00:00.000Z',
      updatedAt: now,
    },
    {
      id: 'cli-05',
      companyName: 'Horizon Énergie',
      contactName: 'Benoît Carpentier',
      email: 'b.carpentier@horizonenergie.fr',
      phone: '+33 5 61 48 92 17',
      address: '42 Allées Jean-Jaurès, 31000 Toulouse',
      industry: 'Énergies renouvelables',
      packId: 'pack-04',
      additionalPackIds: ['pack-03'],
      startDate: '2026-05-18',
      endDate: '2027-05-17',
      contractAmount: 36000,
      status: 'Actif',
      notes: 'Acquisition de leads solaires résidentiels via Google Ads.',
      createdAt: '2026-05-18T10:00:00.000Z',
      updatedAt: now,
    },
    {
      id: 'cli-06',
      companyName: 'Soraia Cosmétique',
      contactName: 'Amine Lahlou',
      email: 'amine@soraiacosmetique.fr',
      phone: '+33 4 91 54 67 28',
      address: '15 Rue Paradis, 13001 Marseille',
      industry: 'Beauté & Cosmétiques',
      packId: 'pack-01',
      additionalPackIds: [],
      startDate: '2026-06-08',
      endDate: '2027-01-22',
      contractAmount: 16800,
      status: 'Actif',
      notes: 'Calendrier éditorial mensuel et campagnes UGC.',
      createdAt: '2026-06-08T10:00:00.000Z',
      updatedAt: now,
    },
    {
      id: 'cli-07',
      companyName: 'Cabinet Valois',
      contactName: 'Marc Valois',
      email: 'm.valois@cabinetvalois.fr',
      phone: '+33 1 40 22 73 59',
      address: '7 Avenue Franklin Roosevelt, 75008 Paris',
      industry: 'Conseil & Finance',
      packId: 'pack-02',
      additionalPackIds: [],
      startDate: '2026-07-01',
      endDate: '2027-01-15',
      contractAmount: 24500,
      status: 'Actif',
      notes: 'Portail institutionnel sécurisé et espace documentation client.',
      createdAt: '2026-07-01T10:00:00.000Z',
      updatedAt: now,
    },
    {
      id: 'cli-08',
      companyName: 'Nordic Habitat',
      contactName: 'Sophie Lindqvist',
      email: 's.lindqvist@nordichabitat.fr',
      phone: '+33 3 20 85 19 42',
      address: '31 Rue Nationale, 59800 Lille',
      industry: 'Immobilier & Mobilier',
      packId: 'pack-03',
      additionalPackIds: ['pack-04'],
      startDate: '2026-08-19',
      endDate: '2027-08-18',
      contractAmount: 27600,
      status: 'Actif',
      notes: 'Stratégie de contenu longue traîne et netlinking spécialisé décoration.',
      createdAt: '2026-08-19T10:00:00.000Z',
      updatedAt: now,
    },
    {
      id: 'cli-09',
      companyName: 'Saveurs du Sud',
      contactName: 'Karim Benali',
      email: 'contact@saveursdusud.fr',
      phone: '+33 4 67 33 10 84',
      address: '5 Place de la Comédie, 34000 Montpellier',
      industry: 'Restauration & Food',
      packId: 'pack-01',
      additionalPackIds: [],
      startDate: '2026-09-07',
      endDate: '2027-03-06',
      contractAmount: 9600,
      status: 'Inactif',
      notes: 'Pause saisonnière demandée par le client après la campagne de rentrée.',
      createdAt: '2026-09-07T10:00:00.000Z',
      updatedAt: now,
    },
    {
      id: 'cli-10',
      companyName: 'NovaTech Industriel',
      contactName: 'David Roche',
      email: 'd.roche@novatech-ind.fr',
      phone: '+33 2 40 71 28 36',
      address: '14 Rue de la Loire, 44000 Nantes',
      industry: 'Industrie & B2B',
      packId: 'pack-02',
      additionalPackIds: ['pack-03'],
      startDate: '2026-10-12',
      endDate: '2027-10-11',
      contractAmount: 42000,
      status: 'Actif',
      notes: 'Catalogue produit sur mesure et migration SEO sans perte de trafic.',
      createdAt: '2026-10-12T10:00:00.000Z',
      updatedAt: now,
    },
    {
      id: 'cli-11',
      companyName: 'Rive Gauche Voyages',
      contactName: 'Laura Petit',
      email: 'l.petit@rivegauche-voyages.fr',
      phone: '+33 1 45 48 90 12',
      address: '62 Boulevard Saint-Germain, 75005 Paris',
      industry: 'Tourisme & Loisirs',
      packId: 'pack-04',
      additionalPackIds: [],
      startDate: '2026-11-23',
      endDate: '2027-05-22',
      contractAmount: 18400,
      status: 'En attente',
      notes: 'Proposition validée verbalement, lancement des campagnes Google Ads prévu début janvier.',
      createdAt: '2026-11-23T10:00:00.000Z',
      updatedAt: now,
    },
    {
      id: 'cli-12',
      companyName: 'GreenPulse SaaS',
      contactName: 'Antoine Lefèvre',
      email: 'antoine@greenpulse.io',
      phone: '+33 1 84 60 52 19',
      address: '11 Rue du Sentier, 75002 Paris',
      industry: 'Technologie & SaaS',
      packId: 'pack-03',
      additionalPackIds: ['pack-04'],
      startDate: '2026-12-14',
      endDate: '2027-12-13',
      contractAmount: 34800,
      status: 'Actif',
      notes: 'Accompagnement acquisition organique et payante pour le lancement Europe.',
      createdAt: '2026-12-14T10:00:00.000Z',
      updatedAt: now,
    },
  ];

  const defaultEmail = (process.env.ADMIN_EMAIL || 'asaadsoufiane31@gmail.com').trim().toLowerCase();

  const primaryAdmin = {
    id: 'admin-01',
    name: 'Soufiane Asaad',
    email: defaultEmail,
    role: 'Directeur Général',
    avatarUrl: '/src/assets/images/admin_avatar_1797690732255.jpg',
    passwordHash: '',
    passwordSalt: '',
    createdAt: '2025-01-01T08:00:00.000Z',
    updatedAt: now,
  };

  const users: UserRecord[] = [
    {
      id: primaryAdmin.id,
      name: primaryAdmin.name,
      email: primaryAdmin.email,
      jobTitle: primaryAdmin.role,
      role: 'admin',
      avatarUrl: primaryAdmin.avatarUrl,
      isActive: true,
      passwordHash: primaryAdmin.passwordHash,
      passwordSalt: primaryAdmin.passwordSalt,
      lastLoginAt: '',
      createdAt: primaryAdmin.createdAt,
      updatedAt: primaryAdmin.updatedAt,
    },
  ];

  return {
    admin: primaryAdmin,
    users,
    personnels,
    packs,
    clients,
    clientPacks: buildClientPacks(clients),
    events: createInitialEvents(now),
    quotes: createInitialQuotes(now),
    invoices: createInitialInvoices(now),
    payments: createInitialPayments(now),
    finances: createInitialFinances(now),
    documents: createInitialDocuments(now),
    aiConversations: [],
    contentGenerations: [],
    settings: {
      companyName: 'Expert Digital',
      logoUrl: '',
      address: '28 Avenue des Champs-Élysées, 75008 Paris',
      email: 'contact@expertdigital.fr',
      phone: '+33 1 86 95 42 10',
      description:
        'Agence spécialisée en stratégie digitale, création de sites web sur mesure, référencement naturel (SEO) et campagnes publicitaires (SEA).',
      language: 'fr',
      theme: 'light',
      density: 'comfortable',
      notificationsEnabled: true,
      emailReportsEnabled: true,
      renewalAlertsEnabled: true,
      updatedAt: now,
    },
  };
}

function createInitialEvents(now: string): CalendarEventRecord[] {
  return [
    {
      id: 'evt-01',
      title: 'Point mensuel SEO & trafic organique',
      type: 'Réunion',
      date: '2026-12-16',
      startTime: '10:00',
      endTime: '11:00',
      clientId: 'cli-03',
      personnelIds: ['staff-03'],
      location: 'Visio Google Meet',
      notes: 'Revue des positions locales et plan d’articles Q1 2027 pour Clinique Lumière.',
      status: 'Terminé',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'evt-02',
      title: 'Validation maquettes refonte web',
      type: 'Rendez-vous',
      date: '2026-12-19',
      startTime: '14:30',
      endTime: '15:30',
      clientId: 'cli-01',
      personnelIds: ['staff-02', 'staff-05'],
      location: 'Bureau Paris · Salle Verrière',
      notes: 'Présentation des pages clés et validation du responsive mobile avant intégration.',
      status: 'Planifié',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'evt-03',
      title: 'Livrable calendrier éditorial janvier',
      type: 'Échéance',
      date: '2026-12-21',
      startTime: '17:00',
      endTime: '18:00',
      clientId: 'cli-04',
      personnelIds: ['staff-01'],
      location: 'Espace client partagé',
      notes: 'Envoi des 16 visuels Instagram et scripts TikTok pour validation finale.',
      status: 'Planifié',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'evt-04',
      title: 'Comité hebdomadaire d’agence',
      type: 'Réunion',
      date: '2026-12-22',
      startTime: '09:30',
      endTime: '10:30',
      clientId: '',
      personnelIds: ['staff-01', 'staff-02', 'staff-03', 'staff-04', 'staff-07'],
      location: 'Salle de réunion principale',
      notes: 'Suivi de charge des équipes, avancement des livrables et objectifs fin d’année.',
      status: 'Planifié',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'evt-05',
      title: 'Audit campagnes Google Ads & ROAS',
      type: 'Rendez-vous',
      date: '2026-12-23',
      startTime: '11:00',
      endTime: '12:15',
      clientId: 'cli-05',
      personnelIds: ['staff-04', 'staff-07'],
      location: 'Visio Google Meet',
      notes: 'Analyse des coûts par lead solaire et arbitrages budgétaires pour janvier.',
      status: 'Planifié',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'evt-06',
      title: 'Clôture migration catalogue produit',
      type: 'Échéance',
      date: '2026-12-28',
      startTime: '16:00',
      endTime: '17:30',
      clientId: 'cli-10',
      personnelIds: ['staff-02', 'staff-03'],
      location: 'Préproduction client',
      notes: 'Vérification des redirections 301 et recette technique avant mise en ligne.',
      status: 'Planifié',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'evt-07',
      title: 'Kick-off campagnes acquisition',
      type: 'Rendez-vous',
      date: '2027-01-05',
      startTime: '10:30',
      endTime: '11:30',
      clientId: 'cli-11',
      personnelIds: ['staff-04'],
      location: 'Visio Google Meet',
      notes: 'Lancement opérationnel Rive Gauche Voyages et validation des audiences.',
      status: 'Planifié',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function computeQuoteTotals(
  items: { quantity: number; unitPrice: number }[],
  discountRate: number,
  taxRate: number
): {
  subtotalHT: number;
  discountAmount: number;
  taxAmount: number;
  totalTTC: number;
} {
  const rawSubtotal = items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
  const subtotalHT = Math.round(rawSubtotal * 100) / 100;
  const clampedDiscount = Math.min(100, Math.max(0, discountRate));
  const clampedTax = Math.min(100, Math.max(0, taxRate));
  const discountAmount = Math.round(subtotalHT * (clampedDiscount / 100) * 100) / 100;
  const taxableBase = Math.max(0, subtotalHT - discountAmount);
  const taxAmount = Math.round(taxableBase * (clampedTax / 100) * 100) / 100;
  const totalTTC = Math.round((taxableBase + taxAmount) * 100) / 100;
  return { subtotalHT, discountAmount, taxAmount, totalTTC };
}

export function generateNextQuoteNumber(quotes: QuoteRecord[], issueDate?: string): string {
  const year = issueDate && /^\d{4}/.test(issueDate) ? issueDate.slice(0, 4) : String(new Date().getFullYear());
  const prefix = `DEV-${year}-`;
  let maxSeq = 0;
  for (const q of quotes) {
    if (q.quoteNumber.startsWith(prefix)) {
      const seq = Number(q.quoteNumber.slice(prefix.length));
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

function buildSeedQuote(
  id: string,
  quoteNumber: string,
  data: {
    clientId: string;
    clientName: string;
    clientContact: string;
    clientEmail: string;
    clientAddress: string;
    issueDate: string;
    validUntil: string;
    status: QuoteRecord['status'];
    items: QuoteItemRecord[];
    discountRate: number;
    taxRate: number;
    paymentTerms: string;
    notes: string;
  },
  now: string
): QuoteRecord {
  const totals = computeQuoteTotals(data.items, data.discountRate, data.taxRate);
  return {
    id,
    quoteNumber,
    ...data,
    ...totals,
    createdAt: now,
    updatedAt: now,
  };
}

function createInitialQuotes(now: string): QuoteRecord[] {
  return [
    buildSeedQuote(
      'quo-01',
      'DEV-2026-001',
      {
        clientId: 'cli-01',
        clientName: 'Maison Verrière',
        clientContact: 'Claire Moreau',
        clientEmail: 'c.moreau@maisonverriere.fr',
        clientAddress: '24 Rue du Faubourg Saint-Honoré, 75008 Paris',
        issueDate: '2026-11-28',
        validUntil: '2026-12-28',
        status: 'Accepté',
        items: [
          {
            id: 'qi-01',
            packId: 'pack-02',
            description: 'PACK 02 — Création de sites Web (refonte vitrine responsive & back-office)',
            quantity: 1,
            unitPrice: 8500,
          },
          {
            id: 'qi-02',
            packId: 'pack-03',
            description: 'PACK 03 — Référencement naturel (SEO) · Audit & accompagnement 3 mois',
            quantity: 3,
            unitPrice: 1850,
          },
        ],
        discountRate: 5,
        taxRate: 20,
        paymentTerms: 'Acompte de 40 % à la commande, solde à la mise en ligne.',
        notes: 'Inclut la migration des redirections 301 et la formation éditoriale (2h).',
      },
      now
    ),
    buildSeedQuote(
      'quo-02',
      'DEV-2026-002',
      {
        clientId: 'cli-11',
        clientName: 'Rive Gauche Voyages',
        clientContact: 'Laura Petit',
        clientEmail: 'l.petit@rivegauche-voyages.fr',
        clientAddress: '62 Boulevard Saint-Germain, 75005 Paris',
        issueDate: '2026-12-12',
        validUntil: '2026-12-26',
        status: 'Envoyé',
        items: [
          {
            id: 'qi-03',
            packId: 'pack-04',
            description: 'PACK 04 — Référencement payant (SEA) · Gestion Google Ads mensuelle',
            quantity: 6,
            unitPrice: 2200,
          },
          {
            id: 'qi-04',
            description: 'Paramétrage initial tracking GA4 & conversions serveur',
            quantity: 1,
            unitPrice: 950,
          },
        ],
        discountRate: 0,
        taxRate: 20,
        paymentTerms: 'Facturation mensuelle à échoir, virement à 30 jours.',
        notes: 'Budget média Google Ads facturé directement par Google au client.',
      },
      now
    ),
    buildSeedQuote(
      'quo-03',
      'DEV-2026-003',
      {
        clientId: 'cli-06',
        clientName: 'Soraia Cosmétique',
        clientContact: 'Amine Lahlou',
        clientEmail: 'amine@soraiacosmetique.fr',
        clientAddress: '15 Rue Paradis, 13001 Marseille',
        issueDate: '2026-12-18',
        validUntil: '2027-01-17',
        status: 'Brouillon',
        items: [
          {
            id: 'qi-05',
            packId: 'pack-01',
            description: 'PACK 01 — Gestion des réseaux sociaux (Instagram, TikTok & LinkedIn)',
            quantity: 3,
            unitPrice: 1450,
          },
          {
            id: 'qi-06',
            description: 'Production de 6 vidéos courtes UGC & montage vertical',
            quantity: 1,
            unitPrice: 1600,
          },
        ],
        discountRate: 10,
        taxRate: 20,
        paymentTerms: '50 % à la validation, 50 % à réception des livrables.',
        notes: 'Proposition de renouvellement incluant la campagne hivernale.',
      },
      now
    ),
  ];
}

export function getDefaultVatNote(vatStatus: VatStatus): string {
  if (vatStatus === 'Exonéré de TVA') {
    return 'TVA non applicable, art. 293 B du CGI.';
  }
  if (vatStatus === 'Autoliquidation') {
    return 'Autoliquidation de la TVA par le preneur — art. 283-2 du CGI.';
  }
  return '';
}

export function resolveInvoiceTotals(
  items: { quantity: number; unitPrice: number }[],
  discountRate: number,
  vatStatus: VatStatus,
  taxRate: number
): {
  effectiveTaxRate: number;
  subtotalHT: number;
  discountAmount: number;
  taxAmount: number;
  totalTTC: number;
} {
  const effectiveTaxRate = vatStatus === 'TVA applicable' ? Math.min(100, Math.max(0, taxRate)) : 0;
  const totals = computeQuoteTotals(items, discountRate, effectiveTaxRate);
  return { effectiveTaxRate, ...totals };
}

export function generateNextInvoiceNumber(invoices: InvoiceRecord[], issueDate?: string): string {
  const year =
    issueDate && /^\d{4}/.test(issueDate) ? issueDate.slice(0, 4) : String(new Date().getFullYear());
  const prefix = `FAC-${year}-`;
  let maxSeq = 0;
  for (const inv of invoices) {
    if (inv.invoiceNumber.startsWith(prefix)) {
      const seq = Number(inv.invoiceNumber.slice(prefix.length));
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

function buildSeedInvoice(
  id: string,
  invoiceNumber: string,
  data: {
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
    status: InvoiceRecord['status'];
    vatStatus: VatStatus;
    vatExemptionNote: string;
    paymentMethod: InvoiceRecord['paymentMethod'];
    items: QuoteItemRecord[];
    discountRate: number;
    taxRate: number;
    paymentTerms: string;
    notes: string;
  },
  now: string
): InvoiceRecord {
  const { effectiveTaxRate, subtotalHT, discountAmount, taxAmount, totalTTC } = resolveInvoiceTotals(
    data.items,
    data.discountRate,
    data.vatStatus,
    data.taxRate
  );
  return {
    id,
    invoiceNumber,
    ...data,
    taxRate: effectiveTaxRate,
    subtotalHT,
    discountAmount,
    taxAmount,
    totalTTC,
    createdAt: now,
    updatedAt: now,
  };
}

function createInitialInvoices(now: string): InvoiceRecord[] {
  return [
    buildSeedInvoice(
      'inv-01',
      'FAC-2026-001',
      {
        sourceQuoteId: 'quo-01',
        sourceQuoteNumber: 'DEV-2026-001',
        clientId: 'cli-01',
        clientName: 'Maison Verrière',
        clientContact: 'Claire Moreau',
        clientEmail: 'c.moreau@maisonverriere.fr',
        clientAddress: '24 Rue du Faubourg Saint-Honoré, 75008 Paris',
        clientVatNumber: 'FR48812345678',
        issueDate: '2026-11-30',
        dueDate: '2026-12-15',
        paidDate: '2026-12-11',
        status: 'Payée',
        vatStatus: 'TVA applicable',
        vatExemptionNote: '',
        paymentMethod: 'Virement bancaire',
        items: [
          {
            id: 'ii-01',
            packId: 'pack-02',
            description: 'PACK 02 — Création de sites Web (acompte 40 % refonte vitrine)',
            quantity: 1,
            unitPrice: 3400,
          },
          {
            id: 'ii-02',
            packId: 'pack-03',
            description: 'PACK 03 — Référencement naturel (SEO) · Audit initial',
            quantity: 1,
            unitPrice: 1850,
          },
        ],
        discountRate: 0,
        taxRate: 20,
        paymentTerms: 'Règlement par virement bancaire sous 15 jours.',
        notes: 'Merci pour votre confiance. Référence devis : DEV-2026-001.',
      },
      now
    ),
    buildSeedInvoice(
      'inv-02',
      'FAC-2026-002',
      {
        sourceQuoteId: '',
        sourceQuoteNumber: '',
        clientId: 'cli-05',
        clientName: 'Horizon Énergie',
        clientContact: 'Benoît Carpentier',
        clientEmail: 'b.carpentier@horizonenergie.fr',
        clientAddress: '42 Allées Jean-Jaurès, 31000 Toulouse',
        clientVatNumber: 'FR19765432109',
        issueDate: '2026-12-05',
        dueDate: '2026-12-23',
        paidDate: '',
        status: 'Émise',
        vatStatus: 'TVA applicable',
        vatExemptionNote: '',
        paymentMethod: 'Virement bancaire',
        items: [
          {
            id: 'ii-03',
            packId: 'pack-04',
            description: 'PACK 04 — Gestion Google Ads · Décembre 2026',
            quantity: 1,
            unitPrice: 2200,
          },
          {
            id: 'ii-04',
            packId: 'pack-03',
            description: 'PACK 03 — Suivi SEO & netlinking mensuel',
            quantity: 1,
            unitPrice: 1850,
          },
        ],
        discountRate: 5,
        taxRate: 20,
        paymentTerms: 'Virement bancaire à réception, échéance 18 jours.',
        notes: 'Indiquer le numéro FAC-2026-002 en libellé de virement.',
      },
      now
    ),
    buildSeedInvoice(
      'inv-03',
      'FAC-2026-003',
      {
        sourceQuoteId: '',
        sourceQuoteNumber: '',
        clientId: 'cli-02',
        clientName: 'Atlas Mobilité',
        clientContact: 'Youssef Berrada',
        clientEmail: 'y.berrada@atlasmobilite.ma',
        clientAddress: "Boulevard d'Anfa, 20000 Casablanca",
        clientVatNumber: 'MA002198432000056',
        issueDate: '2026-11-18',
        dueDate: '2026-12-10',
        paidDate: '',
        status: 'En retard',
        vatStatus: 'Exonéré de TVA',
        vatExemptionNote: 'Exonération de TVA — prestation export hors UE (art. 259-1° du CGI).',
        paymentMethod: 'Virement bancaire',
        items: [
          {
            id: 'ii-05',
            packId: 'pack-04',
            description: 'PACK 04 — Campagnes Search & Performance Max B2B · Novembre',
            quantity: 1,
            unitPrice: 2200,
          },
          {
            id: 'ii-06',
            packId: 'pack-01',
            description: 'PACK 01 — Animation LinkedIn B2B · Novembre',
            quantity: 1,
            unitPrice: 1450,
          },
        ],
        discountRate: 0,
        taxRate: 0,
        paymentTerms: 'Virement international SWIFT sous 21 jours.',
        notes: 'Relance envoyée le 12 décembre 2026.',
      },
      now
    ),
    buildSeedInvoice(
      'inv-04',
      'FAC-2026-004',
      {
        sourceQuoteId: '',
        sourceQuoteNumber: '',
        clientId: 'cli-12',
        clientName: 'GreenPulse SaaS',
        clientContact: 'Antoine Lefèvre',
        clientEmail: 'antoine@greenpulse.io',
        clientAddress: '11 Rue du Sentier, 75002 Paris',
        clientVatNumber: 'FR92901234567',
        issueDate: '2026-12-16',
        dueDate: '2027-01-15',
        paidDate: '',
        status: 'Brouillon',
        vatStatus: 'Autoliquidation',
        vatExemptionNote: 'Autoliquidation de la TVA par le preneur — art. 283-2 du CGI.',
        paymentMethod: 'Prélèvement',
        items: [
          {
            id: 'ii-07',
            packId: 'pack-03',
            description: 'PACK 03 — Stratégie SEO lancement Europe · Q1 2027',
            quantity: 1,
            unitPrice: 2900,
          },
        ],
        discountRate: 0,
        taxRate: 0,
        paymentTerms: 'Prélèvement automatique à 30 jours fin de mois.',
        notes: 'En attente de validation du bon de commande interne.',
      },
      now
    ),
  ];
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function generateNextReceiptNumber(payments: PaymentRecord[], paymentDate?: string): string {
  const year =
    paymentDate && /^\d{4}/.test(paymentDate)
      ? paymentDate.slice(0, 4)
      : String(new Date().getFullYear());
  const prefix = `REG-${year}-`;
  let maxSeq = 0;
  for (const p of payments) {
    if (p.receiptNumber.startsWith(prefix)) {
      const seq = Number(p.receiptNumber.slice(prefix.length));
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export function computeInvoicePaidAmount(payments: PaymentRecord[], invoiceId: string): number {
  const total = payments
    .filter((p) => p.invoiceId === invoiceId)
    .reduce((sum, p) => sum + (Number.isFinite(p.amount) ? p.amount : 0), 0);
  return roundMoney(total);
}

export function enrichInvoiceWithPayments(
  invoice: InvoiceRecord,
  payments: PaymentRecord[]
): InvoiceRecord & { amountPaid: number; remainingBalance: number } {
  const amountPaid = computeInvoicePaidAmount(payments, invoice.id);
  const remainingBalance = roundMoney(Math.max(0, invoice.totalTTC - amountPaid));
  return {
    ...invoice,
    amountPaid,
    remainingBalance,
  };
}

export function syncInvoicePaymentStatus(
  state: DatabaseState,
  invoiceId: string
): (InvoiceRecord & { amountPaid: number; remainingBalance: number }) | null {
  if (!Array.isArray(state.payments)) state.payments = [];
  const idx = state.invoices.findIndex((inv) => inv.id === invoiceId);
  if (idx === -1) return null;

  const inv = state.invoices[idx];
  const invoicePayments = state.payments
    .filter((p) => p.invoiceId === invoiceId)
    .sort((a, b) => b.date.localeCompare(a.date));
  const amountPaid = roundMoney(invoicePayments.reduce((sum, p) => sum + p.amount, 0));
  const remainingBalance = roundMoney(Math.max(0, inv.totalTTC - amountPaid));
  const today = new Date().toISOString().slice(0, 10);

  let nextStatus = inv.status;
  let nextPaidDate = inv.paidDate;

  if (inv.status !== 'Annulée') {
    if (amountPaid >= inv.totalTTC - 0.009 && inv.totalTTC > 0) {
      nextStatus = 'Payée';
      nextPaidDate = invoicePayments[0]?.date || inv.paidDate || today;
    } else if (amountPaid > 0) {
      nextStatus = 'Partiellement payée';
      nextPaidDate = '';
    } else if (inv.status === 'Payée' || inv.status === 'Partiellement payée') {
      nextStatus = inv.dueDate < today ? 'En retard' : 'Émise';
      nextPaidDate = '';
    }
  }

  const updated: InvoiceRecord = {
    ...inv,
    status: nextStatus,
    paidDate: nextPaidDate,
    amountPaid,
    remainingBalance,
    updatedAt: new Date().toISOString(),
  };
  state.invoices[idx] = updated;
  return { ...updated, amountPaid, remainingBalance };
}

function createInitialPayments(now: string): PaymentRecord[] {
  return [
    {
      id: 'pay-01',
      receiptNumber: 'REG-2026-001',
      invoiceId: 'inv-01',
      invoiceNumber: 'FAC-2026-001',
      clientId: 'cli-01',
      clientName: 'Maison Verrière',
      amount: 2520,
      date: '2026-12-02',
      method: 'Virement bancaire',
      reference: 'VIR-MV-20261202',
      notes: 'Acompte de 40 % à la commande.',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'pay-02',
      receiptNumber: 'REG-2026-002',
      invoiceId: 'inv-01',
      invoiceNumber: 'FAC-2026-001',
      clientId: 'cli-01',
      clientName: 'Maison Verrière',
      amount: 3780,
      date: '2026-12-11',
      method: 'Virement bancaire',
      reference: 'VIR-MV-20261211',
      notes: 'Solde final de la facture FAC-2026-001.',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'pay-03',
      receiptNumber: 'REG-2026-003',
      invoiceId: 'inv-02',
      invoiceNumber: 'FAC-2026-002',
      clientId: 'cli-05',
      clientName: 'Horizon Énergie',
      amount: 2000,
      date: '2026-12-10',
      method: 'Virement bancaire',
      reference: 'VIR-HE-1012',
      notes: 'Paiement partiel reçu — solde attendu avant le 23 décembre.',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

function createInitialFinances(now: string): FinanceRecord[] {
  return [
    {
      id: 'fin-01',
      type: 'Dépense',
      title: 'Abonnement suite logicielle (Figma, Slack, Google Workspace)',
      category: 'Logiciels & SaaS',
      amount: 420,
      date: '2026-12-03',
      status: 'Validé',
      method: 'Carte bancaire',
      counterparty: 'Éditeurs SaaS',
      reference: 'CB-SAAS-1226',
      recurring: true,
      notes: 'Outils collaboratifs mensuels de l’équipe.',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'fin-02',
      type: 'Dépense',
      title: 'Loyer espace bureau Paris 8e',
      category: 'Loyer & Bureaux',
      amount: 1650,
      date: '2026-12-01',
      status: 'Validé',
      method: 'Prélèvement',
      counterparty: 'SCI Élysées Bureaux',
      reference: 'PRLV-LOY-1226',
      recurring: true,
      notes: 'Loyer charges comprises décembre 2026.',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'fin-03',
      type: 'Dépense',
      title: 'Campagne acquisition agence (Google Ads & LinkedIn)',
      category: 'Marketing & Pub',
      amount: 680,
      date: '2026-11-24',
      status: 'Validé',
      method: 'Carte bancaire',
      counterparty: 'Google Ireland / LinkedIn',
      reference: 'ADS-1126-ED',
      recurring: true,
      notes: 'Génération de leads entrants pour le Q4.',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'fin-04',
      type: 'Revenu',
      title: 'Atelier formation SEO & Analytics (intra-entreprise)',
      category: 'Conseil & Formation',
      amount: 1950,
      date: '2026-11-19',
      status: 'Validé',
      method: 'Virement bancaire',
      counterparty: 'École Supérieure du Web',
      reference: 'VIR-FORM-1119',
      recurring: false,
      notes: 'Journée de formation hors contrat récurrent.',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'fin-05',
      type: 'Dépense',
      title: 'Honoraires expert-comptable trimestriel',
      category: 'Frais bancaires & Juridique',
      amount: 540,
      date: '2026-10-15',
      status: 'Validé',
      method: 'Prélèvement',
      counterparty: 'Cabinet Fiduciaire Paris',
      reference: 'PRLV-COMPTA-Q4',
      recurring: true,
      notes: 'Tenue comptable et déclarations TVA.',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'fin-06',
      type: 'Dépense',
      title: 'Loyer espace bureau Paris 8e (novembre)',
      category: 'Loyer & Bureaux',
      amount: 1650,
      date: '2026-11-01',
      status: 'Validé',
      method: 'Prélèvement',
      counterparty: 'SCI Élysées Bureaux',
      reference: 'PRLV-LOY-1126',
      recurring: true,
      notes: '',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'fin-07',
      type: 'Revenu',
      title: 'Commission partenariat hébergement cloud',
      category: 'Affiliation',
      amount: 780,
      date: '2026-10-28',
      status: 'Validé',
      method: 'Virement bancaire',
      counterparty: 'CloudHost Pro',
      reference: 'AFF-2026-10',
      recurring: false,
      notes: 'Programme partenaire sur 6 sites clients hébergés.',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'fin-08',
      type: 'Dépense',
      title: 'Renouvellement outils SEO (Semrush & Screaming Frog)',
      category: 'Logiciels & SaaS',
      amount: 890,
      date: '2026-12-22',
      status: 'En attente',
      method: 'Carte bancaire',
      counterparty: 'Semrush Inc.',
      reference: 'RNW-SEO-2027',
      recurring: true,
      notes: 'Échéance annuelle prévue fin décembre.',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'fin-09',
      type: 'Dépense',
      title: 'Station de travail & écran calibré UI/UX',
      category: 'Matériel',
      amount: 1320,
      date: '2026-09-14',
      status: 'Validé',
      method: 'Carte bancaire',
      counterparty: 'LDLC Pro',
      reference: 'FACT-LDLC-908',
      recurring: false,
      notes: 'Équipement design pôle web.',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

function createInitialDocuments(now: string): DocumentRecord[] {
  ensureUploadsDir();

  const starterSpecs: {
    id: string;
    name: string;
    category: DocumentRecord['category'];
    clientId: string;
    linkedEntityType: '' | 'quote' | 'invoice';
    linkedEntityId: string;
    originalFileName: string;
    storedFileName: string;
    mimeType: string;
    tags: string[];
    notes: string;
    createdAt: string;
    buildBuffer: () => Buffer;
  }[] = [
    {
      id: 'doc-01',
      name: 'Contrat annuel de prestation — Maison Verrière',
      category: 'Contrat',
      clientId: 'cli-01',
      linkedEntityType: '',
      linkedEntityId: '',
      originalFileName: 'Contrat-Maison-Verriere-2026.pdf',
      storedFileName: 'seed-doc-01-contrat-mv.pdf',
      mimeType: 'application/pdf',
      tags: ['Signé', 'Annuel', 'Web + SEO'],
      notes: 'Contrat cadre signé par Claire Moreau le 12 janvier 2026.',
      createdAt: '2026-01-12T11:30:00.000Z',
      buildBuffer: () =>
        buildStarterPdfBuffer(
          'CONTRAT DE PRESTATION DIGITALE',
          'Client : Maison Verriere — Ref. ED-CTR-2026-01',
          [
            'Objet : Refonte complete du site vitrine et accompagnement SEO.',
            'Date de debut : 12 janvier 2026',
            'Date de fin : 11 janvier 2027',
            'Montant global contractuel : 38 500,00 EUR HT',
            'Signataires : Soufiane Asaad (Expert Digital) & Claire Moreau (Maison Verriere).',
            'Statut : Contrat actif et archive.',
          ]
        ),
    },
    {
      id: 'doc-02',
      name: 'Devis signé DEV-2026-001 — Maison Verrière',
      category: 'Devis',
      clientId: 'cli-01',
      linkedEntityType: 'quote',
      linkedEntityId: 'quo-01',
      originalFileName: 'DEV-2026-001-Signe.pdf',
      storedFileName: 'seed-doc-02-devis-mv.pdf',
      mimeType: 'application/pdf',
      tags: ['Signé', 'PACK 02'],
      notes: 'Version signée reçue avec mention « Bon pour accord ».',
      createdAt: '2026-11-29T15:10:00.000Z',
      buildBuffer: () =>
        buildStarterPdfBuffer(
          'DEVIS SIGNE DEV-2026-001',
          'Client : Maison Verriere — Bon pour accord',
          [
            'Date d emission : 28 novembre 2026',
            'Validite : 28 decembre 2026',
            'Prestations : PACK 02 (Web) + PACK 03 (SEO 3 mois)',
            'Remise commerciale : 5 %',
            'Conditions : Acompte 40 % a la commande, solde a la mise en ligne.',
          ]
        ),
    },
    {
      id: 'doc-03',
      name: 'Facture acquittée FAC-2026-001 — Maison Verrière',
      category: 'Facture',
      clientId: 'cli-01',
      linkedEntityType: 'invoice',
      linkedEntityId: 'inv-01',
      originalFileName: 'FAC-2026-001-Acquittee.pdf',
      storedFileName: 'seed-doc-03-facture-mv.pdf',
      mimeType: 'application/pdf',
      tags: ['Payée', 'Archivée'],
      notes: 'Double archivé après encaissement intégral (virement du 11/12/2026).',
      createdAt: '2026-12-11T16:45:00.000Z',
      buildBuffer: () =>
        buildStarterPdfBuffer(
          'FACTURE ACQUITTEE FAC-2026-001',
          'Client : Maison Verriere — TVA applicable 20 %',
          [
            'Date d emission : 30 novembre 2026',
            'Date de paiement complet : 11 decembre 2026',
            'Total TTC regle : 6 300,00 EUR',
            'Mode de reglement : Virement bancaire (2 echeances).',
          ]
        ),
    },
    {
      id: 'doc-04',
      name: 'Contrat campagnes SEA — Horizon Énergie',
      category: 'Contrat',
      clientId: 'cli-05',
      linkedEntityType: '',
      linkedEntityId: '',
      originalFileName: 'Contrat-Horizon-Energie-SEA.pdf',
      storedFileName: 'seed-doc-04-contrat-he.pdf',
      mimeType: 'application/pdf',
      tags: ['Signé', 'SEA', 'Google Ads'],
      notes: 'Mandat annuel de gestion Google Ads et suivi SEO.',
      createdAt: '2026-05-18T10:15:00.000Z',
      buildBuffer: () =>
        buildStarterPdfBuffer(
          'CONTRAT ACQUISITION DIGITALE',
          'Client : Horizon Energie — Ref. ED-CTR-2026-05',
          [
            'Objet : Acquisition de leads solaires via Google Ads & SEO.',
            'Periode : 18 mai 2026 au 17 mai 2027',
            'Montant annuel : 36 000,00 EUR HT',
            'Interlocuteur client : Benoit Carpentier.',
          ]
        ),
    },
    {
      id: 'doc-05',
      name: 'Charte éditoriale & brief créatif — Atelier Kenza',
      category: 'Fichier client',
      clientId: 'cli-04',
      linkedEntityType: '',
      linkedEntityId: '',
      originalFileName: 'Brief-Charte-Atelier-Kenza.txt',
      storedFileName: 'seed-doc-05-brief-ak.txt',
      mimeType: 'text/plain',
      tags: ['Brief', 'Social Media', '2027'],
      notes: 'Notes validées lors de l’atelier de lancement Instagram/TikTok.',
      createdAt: '2026-11-04T09:40:00.000Z',
      buildBuffer: () =>
        Buffer.from(
          [
            'BRIEF CREATIF & CHARTE EDITORIALE — ATELIER KENZA',
            '=================================================',
            '',
            'Positionnement : Mode contemporaine & artisanat responsable.',
            'Canaux prioritaires : Instagram Reels, TikTok, Pinterest.',
            'Ton editorial : Chaleureux, elegant, direct et authentique.',
            'Palette : Ivoire, noir encre, terracotta doux.',
            'Cadence cible : 4 publications + 2 videos courtes par semaine.',
          ].join('\n'),
          'utf8'
        ),
    },
    {
      id: 'doc-06',
      name: 'Facture export FAC-2026-003 — Atlas Mobilité',
      category: 'Facture',
      clientId: 'cli-02',
      linkedEntityType: 'invoice',
      linkedEntityId: 'inv-03',
      originalFileName: 'FAC-2026-003-Atlas-Mobilite.pdf',
      storedFileName: 'seed-doc-06-facture-am.pdf',
      mimeType: 'application/pdf',
      tags: ['Export', 'Exonéré TVA'],
      notes: 'Exemplaire archivé avec mention d’exonération TVA export hors UE.',
      createdAt: '2026-11-18T14:20:00.000Z',
      buildBuffer: () =>
        buildStarterPdfBuffer(
          'FACTURE EXPORT FAC-2026-003',
          'Client : Atlas Mobilite (Casablanca) — Exonere de TVA',
          [
            'Emission : 18 novembre 2026 — Echeance : 10 decembre 2026',
            'Regime TVA : Exonere (art. 259-1 du CGI).',
            'Total HT / TTC : 3 650,00 EUR',
            'Statut actuel : En attente de virement SWIFT.',
          ]
        ),
    },
  ];

  return starterSpecs.map((spec) => {
    const filePath = resolveSafeUploadPath(spec.storedFileName);
    let sizeBytes = 0;
    if (filePath) {
      if (!fs.existsSync(filePath)) {
        const buf = spec.buildBuffer();
        fs.writeFileSync(filePath, buf);
        sizeBytes = buf.length;
      } else {
        sizeBytes = fs.statSync(filePath).size;
      }
    }
    return {
      id: spec.id,
      name: spec.name,
      category: spec.category,
      clientId: spec.clientId,
      linkedEntityType: spec.linkedEntityType,
      linkedEntityId: spec.linkedEntityId,
      originalFileName: spec.originalFileName,
      storedFileName: spec.storedFileName,
      mimeType: spec.mimeType,
      sizeBytes,
      tags: spec.tags,
      notes: spec.notes,
      createdAt: spec.createdAt,
      updatedAt: now,
    };
  });
}

let cachedState: DatabaseState | null = null;

function ensureDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function loadDatabase(): DatabaseState {
  if (cachedState) return cachedState;

  ensureDir();
  if (fs.existsSync(DATA_FILE)) {
    try {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw) as DatabaseState;
      parsed.clientPacks = buildClientPacks(parsed.clients || []);
      let migrated = false;
      if (!Array.isArray(parsed.events)) {
        parsed.events = createInitialEvents(new Date().toISOString());
        migrated = true;
      }
      if (!Array.isArray(parsed.quotes)) {
        parsed.quotes = createInitialQuotes(new Date().toISOString());
        migrated = true;
      }
      if (!Array.isArray(parsed.invoices)) {
        parsed.invoices = createInitialInvoices(new Date().toISOString());
        migrated = true;
      }
      if (!Array.isArray(parsed.payments)) {
        parsed.payments = createInitialPayments(new Date().toISOString());
        migrated = true;
      }
      if (!Array.isArray(parsed.finances)) {
        parsed.finances = createInitialFinances(new Date().toISOString());
        migrated = true;
      }
      if (!Array.isArray(parsed.documents)) {
        parsed.documents = createInitialDocuments(new Date().toISOString());
        migrated = true;
      }
      if (!Array.isArray(parsed.aiConversations)) {
        parsed.aiConversations = [];
        migrated = true;
      }
      if (!Array.isArray(parsed.contentGenerations)) {
        parsed.contentGenerations = [];
        migrated = true;
      }
      if (!Array.isArray(parsed.users) || parsed.users.length === 0) {
        const adm = parsed.admin;
        const fallbackNow = new Date().toISOString();
        parsed.users = [
          {
            id: adm?.id || 'admin-01',
            name: adm?.name || 'Soufiane Asaad',
            email: (adm?.email || 'asaadsoufiane31@gmail.com').toLowerCase(),
            jobTitle: adm?.role || 'Directeur Général',
            role: 'admin',
            avatarUrl: adm?.avatarUrl || '',
            isActive: true,
            passwordHash: adm?.passwordHash || '',
            passwordSalt: adm?.passwordSalt || '',
            lastLoginAt: '',
            createdAt: adm?.createdAt || fallbackNow,
            updatedAt: adm?.updatedAt || fallbackNow,
          },
        ];
        migrated = true;
      }
      // Keep invoice paid amounts, remaining balances, and partial status consistent on load
      for (const inv of parsed.invoices) {
        const synced = syncInvoicePaymentStatus(parsed, inv.id);
        if (synced && synced.status !== inv.status) {
          migrated = true;
        }
      }
      cachedState = parsed;
      if (migrated) {
        saveDatabase(parsed);
      }
      return cachedState;
    } catch {
      // If file is corrupted, rebuild from clean initial seed
    }
  }

  const seed = createInitialSeed();
  saveDatabase(seed);
  return seed;
}

export function saveDatabase(state: DatabaseState): DatabaseState {
  ensureDir();
  state.clientPacks = buildClientPacks(state.clients);
  const tmpFile = `${DATA_FILE}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpFile, DATA_FILE);
  cachedState = state;
  return cachedState;
}

export function generateId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}
