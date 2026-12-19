import { z } from 'zod';

const SAFE_IMAGE_URL = z
  .string()
  .trim()
  .max(600000)
  .refine(
    (value) => {
      if (value === '') return true;
      if (value.startsWith('/src/assets/')) return true;
      if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value)) return true;
      try {
        const parsed = new URL(value);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
      } catch {
        return false;
      }
    },
    { message: 'URL ou image invalide (formats acceptés : http/https, PNG, JPG, WebP).' }
  );

const ISO_DATE = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Format de date invalide (AAAA-MM-JJ).');

export const authSetupSchema = z.object({
  name: z.string().trim().min(2, 'Le nom complet doit contenir au moins 2 caractères.').max(100),
  email: z.string().trim().email('Adresse e-mail invalide.').max(150),
  password: z
    .string()
    .min(8, 'Le mot de passe doit contenir au moins 8 caractères.')
    .max(128),
});

export const authLoginSchema = z.object({
  email: z.string().trim().email('Adresse e-mail invalide.').max(150),
  password: z.string().min(1, 'Veuillez saisir votre mot de passe.').max(128),
});

export const profileUpdateSchema = z.object({
  name: z.string().trim().min(2, 'Le nom doit contenir au moins 2 caractères.').max(100),
  email: z.string().trim().email('Adresse e-mail invalide.').max(150),
  avatarUrl: SAFE_IMAGE_URL.optional().default(''),
});

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1, 'Le mot de passe actuel est requis.').max(128),
  newPassword: z
    .string()
    .min(8, 'Le nouveau mot de passe doit contenir au moins 8 caractères.')
    .max(128),
});

export const personnelSchema = z.object({
  fullName: z.string().trim().min(2, 'Le nom et prénom sont requis.').max(120),
  photoUrl: SAFE_IMAGE_URL.optional().default(''),
  email: z.string().trim().email('Adresse e-mail invalide.').max(150),
  phone: z.string().trim().min(6, 'Numéro de téléphone invalide.').max(40),
  position: z.string().trim().min(2, 'Le poste occupé est requis.').max(100),
  department: z.string().trim().min(2, 'Le département est requis.').max(100),
  hireDate: ISO_DATE,
  contractType: z.enum(['CDI', 'CDD', 'Freelance', 'Stage']),
  salary: z.coerce.number().min(0, 'Le salaire doit être positif.').max(500000),
  status: z.enum(['Actif', 'Inactif']),
});

export const packSchema = z.object({
  code: z.string().trim().min(2, 'Le numéro/code du pack est requis.').max(30),
  name: z.string().trim().min(3, 'Le nom du service est requis.').max(120),
  icon: z.enum(['share', 'code', 'search', 'target', 'layers', 'megaphone']),
  description: z.string().trim().min(10, 'Veuillez fournir une description claire.').max(600),
  features: z
    .array(z.string().trim().min(2).max(160))
    .min(1, 'Ajoutez au moins une prestation.')
    .max(20),
  monthlyPrice: z.coerce.number().min(0, 'Le tarif doit être positif.').max(200000),
  isActive: z.boolean().optional().default(true),
});

export const clientSchema = z
  .object({
    companyName: z.string().trim().min(2, "Le nom de l'entreprise est requis.").max(140),
    contactName: z.string().trim().min(2, 'Le nom du responsable est requis.').max(120),
    email: z.string().trim().email('Adresse e-mail invalide.').max(150),
    phone: z.string().trim().min(6, 'Numéro de téléphone invalide.').max(40),
    address: z.string().trim().min(3, "L'adresse est requise.").max(260),
    industry: z.string().trim().min(2, "Le secteur d'activité est requis.").max(100),
    packId: z.string().trim().min(1, 'Veuillez sélectionner un pack principal.'),
    additionalPackIds: z.array(z.string().trim().min(1)).optional().default([]),
    startDate: ISO_DATE,
    endDate: ISO_DATE,
    contractAmount: z.coerce.number().min(0, 'Le montant doit être positif.').max(5000000),
    status: z.enum(['Actif', 'En attente', 'Inactif']),
    notes: z.string().trim().max(1500).optional().default(''),
  })
  .refine((data) => data.endDate >= data.startDate, {
    message: 'La date de fin doit être postérieure ou égale à la date de début.',
    path: ['endDate'],
  });

export const settingsSchema = z.object({
  companyName: z.string().trim().min(2, "Le nom de l'entreprise est requis.").max(120),
  logoUrl: SAFE_IMAGE_URL.optional().default(''),
  address: z.string().trim().min(3, "L'adresse est requise.").max(260),
  email: z.string().trim().email('Adresse e-mail professionnelle invalide.').max(150),
  phone: z.string().trim().min(6, 'Numéro de téléphone invalide.').max(40),
  description: z.string().trim().min(5, 'Veuillez saisir une description.').max(800),
  language: z.enum(['fr', 'en']),
  theme: z.enum(['light', 'dark']),
  density: z.enum(['comfortable', 'compact']),
  notificationsEnabled: z.boolean(),
  emailReportsEnabled: z.boolean(),
  renewalAlertsEnabled: z.boolean(),
});

const TIME_HH_MM = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Format d’heure invalide (HH:MM).');

export const calendarEventSchema = z
  .object({
    title: z.string().trim().min(2, 'Le titre est requis.').max(140),
    type: z.enum(['Rendez-vous', 'Réunion', 'Échéance']),
    date: ISO_DATE,
    startTime: TIME_HH_MM,
    endTime: TIME_HH_MM,
    clientId: z.string().trim().max(80).optional().default(''),
    personnelIds: z.array(z.string().trim().min(1).max(80)).max(25).optional().default([]),
    location: z.string().trim().max(200).optional().default(''),
    notes: z.string().trim().max(1500).optional().default(''),
    status: z.enum(['Planifié', 'Terminé', 'Annulé']).optional().default('Planifié'),
  })
  .refine((data) => data.endTime >= data.startTime, {
    message: "L'heure de fin doit être postérieure ou égale à l'heure de début.",
    path: ['endTime'],
  });

export const quoteItemSchema = z.object({
  id: z.string().trim().max(80).optional(),
  packId: z.string().trim().max(80).optional(),
  description: z.string().trim().min(2, 'La description de la ligne est requise.').max(260),
  quantity: z.coerce.number().min(0.01, 'La quantité doit être supérieure à 0.').max(10000),
  unitPrice: z.coerce.number().min(0, 'Le prix unitaire doit être positif.').max(1000000),
});

export const quoteSchema = z
  .object({
    clientId: z.string().trim().max(80).optional().default(''),
    clientName: z.string().trim().min(2, "Le nom du client ou de l'entreprise est requis.").max(140),
    clientContact: z.string().trim().max(120).optional().default(''),
    clientEmail: z
      .string()
      .trim()
      .refine((v) => v === '' || z.string().email().safeParse(v).success, {
        message: 'Adresse e-mail client invalide.',
      })
      .optional()
      .default(''),
    clientAddress: z.string().trim().max(260).optional().default(''),
    issueDate: ISO_DATE,
    validUntil: ISO_DATE,
    status: z.enum(['Brouillon', 'Envoyé', 'Accepté', 'Refusé', 'Expiré']).optional().default('Brouillon'),
    items: z.array(quoteItemSchema).min(1, 'Ajoutez au moins une ligne de prestation.').max(40),
    discountRate: z.coerce.number().min(0, 'La remise doit être >= 0%.').max(100, 'La remise ne peut dépasser 100%.').default(0),
    taxRate: z.coerce.number().min(0, 'La TVA doit être >= 0%.').max(100, 'TVA invalide.').default(20),
    paymentTerms: z.string().trim().max(300).optional().default(''),
    notes: z.string().trim().max(1500).optional().default(''),
  })
  .refine((data) => data.validUntil >= data.issueDate, {
    message: "La date de validité doit être postérieure ou égale à la date d'émission.",
    path: ['validUntil'],
  });

export const invoiceSchema = z
  .object({
    sourceQuoteId: z.string().trim().max(80).optional().default(''),
    sourceQuoteNumber: z.string().trim().max(40).optional().default(''),
    clientId: z.string().trim().max(80).optional().default(''),
    clientName: z.string().trim().min(2, "Le nom du client ou de l'entreprise est requis.").max(140),
    clientContact: z.string().trim().max(120).optional().default(''),
    clientEmail: z
      .string()
      .trim()
      .refine((v) => v === '' || z.string().email().safeParse(v).success, {
        message: 'Adresse e-mail client invalide.',
      })
      .optional()
      .default(''),
    clientAddress: z.string().trim().max(260).optional().default(''),
    clientVatNumber: z.string().trim().max(40).optional().default(''),
    issueDate: ISO_DATE,
    dueDate: ISO_DATE,
    paidDate: z
      .string()
      .trim()
      .refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), {
        message: 'Format de date de paiement invalide (AAAA-MM-JJ).',
      })
      .optional()
      .default(''),
    status: z
      .enum(['Brouillon', 'Émise', 'Partiellement payée', 'Payée', 'En retard', 'Annulée'])
      .optional()
      .default('Brouillon'),
    vatStatus: z
      .enum(['TVA applicable', 'Exonéré de TVA', 'Autoliquidation'])
      .optional()
      .default('TVA applicable'),
    vatExemptionNote: z.string().trim().max(260).optional().default(''),
    paymentMethod: z
      .enum(['Virement bancaire', 'Carte bancaire', 'Chèque', 'Prélèvement', 'Espèces'])
      .optional()
      .default('Virement bancaire'),
    items: z.array(quoteItemSchema).min(1, 'Ajoutez au moins une ligne de facturation.').max(40),
    discountRate: z.coerce
      .number()
      .min(0, 'La remise doit être >= 0%.')
      .max(100, 'La remise ne peut dépasser 100%.')
      .default(0),
    taxRate: z.coerce.number().min(0, 'La TVA doit être >= 0%.').max(100, 'TVA invalide.').default(20),
    paymentTerms: z.string().trim().max(300).optional().default(''),
    notes: z.string().trim().max(1500).optional().default(''),
  })
  .refine((data) => data.dueDate >= data.issueDate, {
    message: "La date d'échéance doit être postérieure ou égale à la date d'émission.",
    path: ['dueDate'],
  });

export const paymentSchema = z.object({
  invoiceId: z.string().trim().min(1, 'Veuillez sélectionner une facture.'),
  amount: z.coerce
    .number()
    .positive('Le montant du paiement doit être supérieur à 0 €.')
    .max(5000000, 'Montant invalide.'),
  date: ISO_DATE,
  method: z
    .enum(['Virement bancaire', 'Carte bancaire', 'Chèque', 'Prélèvement', 'Espèces'])
    .default('Virement bancaire'),
  reference: z.string().trim().max(120).optional().default(''),
  notes: z.string().trim().max(1000).optional().default(''),
});

export const financeEntrySchema = z.object({
  type: z.enum(['Revenu', 'Dépense']),
  title: z.string().trim().min(2, 'Le libellé doit contenir au moins 2 caractères.').max(140),
  category: z.string().trim().min(2, 'La catégorie est requise.').max(80),
  amount: z.coerce
    .number()
    .positive('Le montant doit être supérieur à 0 €.')
    .max(5000000, 'Montant invalide.'),
  date: ISO_DATE,
  status: z.enum(['Validé', 'En attente']).optional().default('Validé'),
  method: z
    .enum(['Virement bancaire', 'Carte bancaire', 'Chèque', 'Prélèvement', 'Espèces'])
    .optional()
    .default('Virement bancaire'),
  counterparty: z.string().trim().max(140).optional().default(''),
  reference: z.string().trim().max(120).optional().default(''),
  recurring: z.boolean().optional().default(false),
  notes: z.string().trim().max(1000).optional().default(''),
});

export const documentMetaSchema = z.object({
  name: z.string().trim().min(2, 'Le nom du document doit contenir au moins 2 caractères.').max(140),
  category: z.enum(['Contrat', 'Devis', 'Facture', 'Fichier client']),
  clientId: z.string().trim().max(80).optional().default(''),
  linkedEntityType: z.enum(['', 'quote', 'invoice']).optional().default(''),
  linkedEntityId: z.string().trim().max(80).optional().default(''),
  tags: z
    .array(z.string().trim().min(1).max(32))
    .max(8, 'Maximum 8 étiquettes par fichier.')
    .optional()
    .default([]),
  notes: z.string().trim().max(1000).optional().default(''),
});

export const documentCreateSchema = documentMetaSchema.extend({
  fileName: z.string().trim().min(1, 'Nom de fichier manquant.').max(200),
  mimeType: z.string().trim().max(150).optional().default(''),
  contentBase64: z.string().min(1, 'Contenu du fichier manquant.').max(15_000_000),
});

export const userCreateSchema = z.object({
  name: z.string().trim().min(2, 'Le nom complet doit contenir au moins 2 caractères.').max(100),
  email: z.string().trim().email('Adresse e-mail invalide.').max(150),
  jobTitle: z.string().trim().max(100).optional().default(''),
  role: z.enum(['admin', 'manager', 'employee']),
  password: z.string().min(8, 'Le mot de passe doit contenir au moins 8 caractères.').max(128),
  isActive: z.boolean().optional().default(true),
  avatarUrl: SAFE_IMAGE_URL.optional().default(''),
});

export const userUpdateSchema = z.object({
  name: z.string().trim().min(2, 'Le nom complet doit contenir au moins 2 caractères.').max(100),
  email: z.string().trim().email('Adresse e-mail invalide.').max(150),
  jobTitle: z.string().trim().max(100).optional().default(''),
  role: z.enum(['admin', 'manager', 'employee']),
  isActive: z.boolean(),
  avatarUrl: SAFE_IMAGE_URL.optional().default(''),
});

export const userResetPasswordSchema = z.object({
  newPassword: z
    .string()
    .min(8, 'Le nouveau mot de passe doit contenir au moins 8 caractères.')
    .max(128),
});

export const aiChatSchema = z.object({
  conversationId: z.string().trim().max(80).optional().default(''),
  message: z
    .string()
    .trim()
    .min(2, 'Veuillez saisir une question (au moins 2 caractères).')
    .max(2000, 'La question ne doit pas dépasser 2 000 caractères.'),
  period: z.enum(['month', '3months', 'year']).optional().default('year'),
});

export const aiAnalyzeSchema = z.object({
  period: z.enum(['month', '3months', 'year']).optional().default('year'),
});

export const marketingGenerateSchema = z.object({
  type: z.enum(['social', 'seo', 'ads']),
  clientId: z.string().trim().max(80).optional().default(''),
  channel: z.string().trim().min(2, 'Veuillez choisir un canal ou format.').max(80),
  objective: z.string().trim().min(2, 'Veuillez préciser l’objectif.').max(120),
  tone: z.string().trim().min(2, 'Veuillez choisir un ton.').max(80),
  brief: z
    .string()
    .trim()
    .min(5, 'Décrivez votre sujet ou brief en quelques mots (min. 5 caractères).')
    .max(2000),
  primaryKeyword: z.string().trim().max(120).optional().default(''),
  secondaryKeywords: z.string().trim().max(300).optional().default(''),
  targetAudience: z.string().trim().max(260).optional().default(''),
  wordCount: z.enum(['court', 'standard', 'complet']).optional().default('standard'),
  variantsCount: z.coerce.number().int().min(1).max(3).optional().default(3),
  monthlyBudget: z.coerce.number().min(0).max(1_000_000).optional().default(0),
  offer: z.string().trim().max(300).optional().default(''),
});

export const marketingUpdateSchema = z.object({
  title: z.string().trim().min(2, 'Titre trop court.').max(160).optional(),
  status: z.enum(['Brouillon', 'Validé', 'Publié']).optional(),
});

