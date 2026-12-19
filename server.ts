import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  AiServiceError,
  buildAiSnapshot,
  generateAiChatReply,
  generateAiDiagnostic,
} from './server/ai.ts';
import { generateMarketingContent } from './server/aiContent.ts';
import {
  buildDashboardPayload,
  buildFinancePayload,
  buildNotifications,
  buildReportsPayload,
} from './server/analytics.ts';
import type { FinancePeriod } from './server/analytics.ts';
import {
  getEnvAdminEmail,
  getEnvAdminPassword,
  hashPassword,
  requireAuth,
  requireRole,
  signJwt,
  toSafeUser,
  verifyEnvPassword,
  verifyPassword,
} from './server/auth.ts';
import type { AuthenticatedRequest } from './server/auth.ts';
import {
  buildDocumentsPayload,
  deleteStoredFile,
  isMimePreviewable,
  MAX_FILE_BYTES,
  resolveSafeUploadPath,
  sanitizeAsciiHeaderFileName,
  sanitizeDisplayFileName,
  storeUploadedFile,
  validateUploadedFileMeta,
  verifyFileMagicBytes,
} from './server/documents.ts';
import {
  computeInvoicePaidAmount,
  computeQuoteTotals,
  enrichInvoiceWithPayments,
  generateId,
  generateNextInvoiceNumber,
  generateNextQuoteNumber,
  generateNextReceiptNumber,
  getDefaultVatNote,
  loadDatabase,
  resolveInvoiceTotals,
  saveDatabase,
  syncInvoicePaymentStatus,
} from './server/store.ts';
import type { DashboardPeriod } from './server/types.ts';
import {
  aiAnalyzeSchema,
  aiChatSchema,
  authLoginSchema,
  authSetupSchema,
  calendarEventSchema,
  clientSchema,
  documentCreateSchema,
  documentMetaSchema,
  financeEntrySchema,
  invoiceSchema,
  marketingGenerateSchema,
  marketingUpdateSchema,
  packSchema,
  passwordChangeSchema,
  paymentSchema,
  personnelSchema,
  profileUpdateSchema,
  quoteSchema,
  settingsSchema,
  userCreateSchema,
  userResetPasswordSchema,
  userUpdateSchema,
} from './server/validation.ts';

const PORT = Number(process.env.PORT || 3000);
const app = express();

app.disable('x-powered-by');
const defaultJsonParser = express.json({ limit: '2mb' });
const uploadJsonParser = express.json({ limit: '16mb' });
app.use((req, res, next) => {
  if (req.method === 'POST' && req.path === '/api/documents') {
    next();
    return;
  }
  defaultJsonParser(req, res, next);
});

// Security headers (no X-Frame-Options so AI Studio preview iframe works seamlessly)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

function formatZodError(error: { issues: { message: string; path: (string | number)[] }[] }): string {
  const first = error.issues[0];
  return first ? first.message : 'Données invalides.';
}

function isSetupRequired(): boolean {
  const envPassword = getEnvAdminPassword();
  if (envPassword) return false;
  const db = loadDatabase();
  return !db.admin.passwordHash || !db.admin.passwordSalt;
}

// ---------- AUTHENTICATION ROUTES ----------

app.get('/api/auth/status', (_req, res) => {
  const db = loadDatabase();
  const configuredViaEnv = getEnvAdminPassword().length > 0;
  const envEmail = getEnvAdminEmail();
  const validEnvEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(envEmail) ? envEmail : '';
  res.json({
    setupRequired: isSetupRequired(),
    configuredViaEnv,
    defaultEmail: validEnvEmail || db.admin.email,
    companyName: db.settings.companyName,
  });
});

app.post('/api/auth/setup', (req, res) => {
  if (!isSetupRequired()) {
    res.status(409).json({
      error: 'Le compte administrateur est déjà configuré. Veuillez vous connecter.',
    });
    return;
  }

  const parsed = authSetupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  const { hash, salt } = hashPassword(parsed.data.password);
  const now = new Date().toISOString();
  const emailLower = parsed.data.email.toLowerCase();

  db.admin = {
    ...db.admin,
    name: parsed.data.name,
    email: emailLower,
    passwordHash: hash,
    passwordSalt: salt,
    updatedAt: now,
  };

  if (!Array.isArray(db.users)) db.users = [];
  const adminIdx = db.users.findIndex((u) => u.id === db.admin.id || u.role === 'admin');
  const primaryUser = {
    id: db.admin.id,
    name: parsed.data.name,
    email: emailLower,
    jobTitle: db.admin.role || 'Directeur Général',
    role: 'admin' as const,
    avatarUrl: db.admin.avatarUrl,
    isActive: true,
    passwordHash: hash,
    passwordSalt: salt,
    lastLoginAt: now,
    createdAt: db.admin.createdAt || now,
    updatedAt: now,
  };
  if (adminIdx >= 0) {
    db.users[adminIdx] = primaryUser;
  } else {
    db.users.unshift(primaryUser);
  }
  saveDatabase(db);

  const safeUser = toSafeUser(primaryUser);
  const token = signJwt(safeUser);
  res.status(201).json({ token, user: safeUser });
});

app.post('/api/auth/login', (req, res) => {
  const parsed = authLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  if (!Array.isArray(db.users)) db.users = [];
  const envPassword = getEnvAdminPassword();
  const envEmail = getEnvAdminEmail();
  const suppliedEmail = parsed.data.email.toLowerCase();
  const suppliedPassword = parsed.data.password;

  // Match user record by email
  let user = db.users.find((u) => u.email.toLowerCase() === suppliedEmail);

  // Also support env ADMIN_EMAIL override pointing to the primary admin
  if (!user && envEmail && suppliedEmail === envEmail) {
    user = db.users.find((u) => u.id === db.admin.id) || db.users.find((u) => u.role === 'admin');
  }

  if (!user) {
    res.status(401).json({ error: 'Identifiants incorrects.' });
    return;
  }

  const isPrimaryEnvAdmin =
    Boolean(envPassword) &&
    (user.id === db.admin.id || (envEmail && user.email.toLowerCase() === envEmail));

  if (isPrimaryEnvAdmin) {
    if (!verifyEnvPassword(suppliedPassword, envPassword)) {
      res.status(401).json({ error: 'Identifiants incorrects.' });
      return;
    }
  } else {
    if (!user.passwordHash || !user.passwordSalt) {
      if (user.id === db.admin.id) {
        res.status(409).json({
          error: 'Configuration initiale requise avant la première connexion.',
        });
        return;
      }
      res.status(401).json({ error: 'Identifiants incorrects.' });
      return;
    }
    if (!verifyPassword(suppliedPassword, user.passwordHash, user.passwordSalt)) {
      res.status(401).json({ error: 'Identifiants incorrects.' });
      return;
    }
  }

  if (!user.isActive) {
    res.status(403).json({
      error: 'Votre compte a été désactivé. Contactez un administrateur.',
    });
    return;
  }

  const now = new Date().toISOString();
  user.lastLoginAt = now;
  saveDatabase(db);

  const safeUser = toSafeUser(user);
  const token = signJwt(safeUser);
  res.json({ token, user: safeUser });
});

app.post('/api/auth/logout', requireAuth, (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = loadDatabase();
  const user = (db.users || []).find((u) => u.id === req.user?.sub);
  if (!user) {
    res.status(404).json({ error: 'Utilisateur introuvable.' });
    return;
  }
  res.json({ user: toSafeUser(user) });
});

app.put('/api/auth/profile', requireAuth, (req: AuthenticatedRequest, res) => {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  const idx = (db.users || []).findIndex((u) => u.id === req.user?.sub);
  if (idx === -1) {
    res.status(404).json({ error: 'Utilisateur introuvable.' });
    return;
  }

  const emailLower = parsed.data.email.toLowerCase();
  if (db.users.some((u) => u.id !== req.user?.sub && u.email.toLowerCase() === emailLower)) {
    res.status(409).json({ error: 'Cette adresse e-mail est déjà utilisée par un autre compte.' });
    return;
  }

  const now = new Date().toISOString();
  const updated = {
    ...db.users[idx],
    name: parsed.data.name,
    email: emailLower,
    avatarUrl: parsed.data.avatarUrl,
    updatedAt: now,
  };
  db.users[idx] = updated;

  if (updated.id === db.admin.id) {
    db.admin = {
      ...db.admin,
      name: updated.name,
      email: updated.email,
      avatarUrl: updated.avatarUrl,
      updatedAt: now,
    };
  }
  saveDatabase(db);
  res.json({ user: toSafeUser(updated) });
});

app.put('/api/auth/password', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = loadDatabase();
  const idx = (db.users || []).findIndex((u) => u.id === req.user?.sub);
  if (idx === -1) {
    res.status(404).json({ error: 'Utilisateur introuvable.' });
    return;
  }
  const user = db.users[idx];

  if (getEnvAdminPassword() && user.id === db.admin.id) {
    res.status(400).json({
      error:
        'Le mot de passe administrateur principal est défini par variable d’environnement (ADMIN_PASSWORD). Modifiez-le dans les secrets du projet.',
    });
    return;
  }

  const parsed = passwordChangeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  if (!verifyPassword(parsed.data.currentPassword, user.passwordHash, user.passwordSalt)) {
    res.status(400).json({ error: 'Le mot de passe actuel est incorrect.' });
    return;
  }

  const { hash, salt } = hashPassword(parsed.data.newPassword);
  const now = new Date().toISOString();
  db.users[idx] = {
    ...user,
    passwordHash: hash,
    passwordSalt: salt,
    updatedAt: now,
  };
  if (user.id === db.admin.id) {
    db.admin = {
      ...db.admin,
      passwordHash: hash,
      passwordSalt: salt,
      updatedAt: now,
    };
  }
  saveDatabase(db);
  res.json({ ok: true });
});

// ---------- USERS & ROLES (ADMIN ONLY) ----------

app.get('/api/users', requireAuth, requireRole('admin'), (_req, res) => {
  const db = loadDatabase();
  const items = (db.users || [])
    .map(toSafeUser)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  res.json({ items });
});

app.post('/api/users', requireAuth, requireRole('admin'), (req, res) => {
  const parsed = userCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  if (!Array.isArray(db.users)) db.users = [];
  const emailLower = parsed.data.email.toLowerCase();
  if (db.users.some((u) => u.email.toLowerCase() === emailLower)) {
    res.status(409).json({ error: 'Un utilisateur avec cette adresse e-mail existe déjà.' });
    return;
  }

  const { hash, salt } = hashPassword(parsed.data.password);
  const now = new Date().toISOString();
  const defaultTitle =
    parsed.data.role === 'admin'
      ? 'Administrateur'
      : parsed.data.role === 'manager'
        ? 'Manager'
        : 'Collaborateur';

  const newUser = {
    id: generateId('usr'),
    name: parsed.data.name,
    email: emailLower,
    jobTitle: parsed.data.jobTitle || defaultTitle,
    role: parsed.data.role,
    avatarUrl: parsed.data.avatarUrl || '',
    isActive: parsed.data.isActive,
    passwordHash: hash,
    passwordSalt: salt,
    lastLoginAt: '',
    createdAt: now,
    updatedAt: now,
  };
  db.users.push(newUser);
  saveDatabase(db);
  res.status(201).json({ item: toSafeUser(newUser) });
});

app.put('/api/users/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const parsed = userUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  if (!Array.isArray(db.users)) db.users = [];
  const idx = db.users.findIndex((u) => u.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Utilisateur introuvable.' });
    return;
  }

  const existing = db.users[idx];
  const emailLower = parsed.data.email.toLowerCase();
  if (db.users.some((u) => u.id !== existing.id && u.email.toLowerCase() === emailLower)) {
    res.status(409).json({ error: 'Cette adresse e-mail est déjà utilisée par un autre compte.' });
    return;
  }

  // Self-protection guards
  if (existing.id === req.user?.sub) {
    if (!parsed.data.isActive) {
      res.status(400).json({ error: 'Vous ne pouvez pas désactiver votre propre compte.' });
      return;
    }
    if (parsed.data.role !== 'admin') {
      res.status(400).json({ error: 'Vous ne pouvez pas retirer vos propres droits administrateur.' });
      return;
    }
  }

  // Last active admin protection
  const activeAdminsCount = db.users.filter((u) => u.role === 'admin' && u.isActive).length;
  if (
    existing.role === 'admin' &&
    existing.isActive &&
    (parsed.data.role !== 'admin' || !parsed.data.isActive) &&
    activeAdminsCount <= 1
  ) {
    res.status(400).json({
      error: 'Impossible de modifier ce compte : au moins un administrateur actif est requis.',
    });
    return;
  }

  const now = new Date().toISOString();
  const updated = {
    ...existing,
    name: parsed.data.name,
    email: emailLower,
    jobTitle: parsed.data.jobTitle || existing.jobTitle,
    role: parsed.data.role,
    isActive: parsed.data.isActive,
    avatarUrl: parsed.data.avatarUrl,
    updatedAt: now,
  };
  db.users[idx] = updated;

  if (updated.id === db.admin.id) {
    db.admin = {
      ...db.admin,
      name: updated.name,
      email: updated.email,
      avatarUrl: updated.avatarUrl,
      updatedAt: now,
    };
  }
  saveDatabase(db);
  res.json({ item: toSafeUser(updated) });
});

app.put(
  '/api/users/:id/password',
  requireAuth,
  requireRole('admin'),
  (req, res) => {
    const parsed = userResetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }

    const db = loadDatabase();
    if (!Array.isArray(db.users)) db.users = [];
    const idx = db.users.findIndex((u) => u.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Utilisateur introuvable.' });
      return;
    }

    const target = db.users[idx];
    if (getEnvAdminPassword() && target.id === db.admin.id) {
      res.status(400).json({
        error: 'Ce mot de passe est géré par la variable d’environnement ADMIN_PASSWORD.',
      });
      return;
    }

    const { hash, salt } = hashPassword(parsed.data.newPassword);
    const now = new Date().toISOString();
    db.users[idx] = {
      ...target,
      passwordHash: hash,
      passwordSalt: salt,
      updatedAt: now,
    };
    if (target.id === db.admin.id) {
      db.admin = {
        ...db.admin,
        passwordHash: hash,
        passwordSalt: salt,
        updatedAt: now,
      };
    }
    saveDatabase(db);
    res.json({ ok: true });
  }
);

app.delete('/api/users/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const db = loadDatabase();
  if (!Array.isArray(db.users)) db.users = [];
  const idx = db.users.findIndex((u) => u.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Utilisateur introuvable.' });
    return;
  }

  const target = db.users[idx];
  if (target.id === req.user?.sub) {
    res.status(400).json({ error: 'Vous ne pouvez pas supprimer votre propre compte.' });
    return;
  }

  const activeAdminsCount = db.users.filter((u) => u.role === 'admin' && u.isActive).length;
  if (target.role === 'admin' && target.isActive && activeAdminsCount <= 1) {
    res.status(400).json({
      error: 'Impossible de supprimer le dernier administrateur actif.',
    });
    return;
  }

  db.users.splice(idx, 1);
  saveDatabase(db);
  res.json({ ok: true });
});

// ---------- DASHBOARD & NOTIFICATIONS ----------

app.get('/api/dashboard', requireAuth, (req, res) => {
  const rawPeriod = String(req.query.period || 'year');
  const allowedPeriods: DashboardPeriod[] = ['week', 'month', '3months', 'year', 'custom'];
  const period: DashboardPeriod = allowedPeriods.includes(rawPeriod as DashboardPeriod)
    ? (rawPeriod as DashboardPeriod)
    : 'year';

  const startDate = typeof req.query.startDate === 'string' ? req.query.startDate : undefined;
  const endDate = typeof req.query.endDate === 'string' ? req.query.endDate : undefined;

  const db = loadDatabase();
  res.json(buildDashboardPayload(db, period, startDate, endDate));
});

app.get('/api/notifications', requireAuth, (_req, res) => {
  const db = loadDatabase();
  res.json({ items: buildNotifications(db) });
});

// ---------- PERSONNELS CRUD ----------

app.get('/api/personnels', requireAuth, requireRole('admin', 'manager'), (_req, res) => {
  const db = loadDatabase();
  res.json({ items: db.personnels });
});

app.get('/api/personnels/:id', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const db = loadDatabase();
  const item = db.personnels.find((p) => p.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Collaborateur introuvable.' });
    return;
  }
  res.json({ item });
});

app.post('/api/personnels', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const parsed = personnelSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  const emailLower = parsed.data.email.toLowerCase();
  if (db.personnels.some((p) => p.email.toLowerCase() === emailLower)) {
    res.status(409).json({ error: 'Un collaborateur avec cette adresse e-mail existe déjà.' });
    return;
  }

  const now = new Date().toISOString();
  const newItem = {
    id: generateId('staff'),
    ...parsed.data,
    email: emailLower,
    createdAt: now,
    updatedAt: now,
  };
  db.personnels.unshift(newItem);
  saveDatabase(db);
  res.status(201).json({ item: newItem });
});

app.put('/api/personnels/:id', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const parsed = personnelSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  const idx = db.personnels.findIndex((p) => p.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Collaborateur introuvable.' });
    return;
  }

  const emailLower = parsed.data.email.toLowerCase();
  if (db.personnels.some((p) => p.id !== req.params.id && p.email.toLowerCase() === emailLower)) {
    res.status(409).json({ error: 'Cette adresse e-mail est déjà attribuée à un autre collaborateur.' });
    return;
  }

  const existing = db.personnels[idx];
  const updated = {
    ...existing,
    ...parsed.data,
    email: emailLower,
    updatedAt: new Date().toISOString(),
  };
  db.personnels[idx] = updated;
  saveDatabase(db);
  res.json({ item: updated });
});

app.delete('/api/personnels/:id', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const db = loadDatabase();
  const idx = db.personnels.findIndex((p) => p.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Collaborateur introuvable.' });
    return;
  }
  db.personnels.splice(idx, 1);
  saveDatabase(db);
  res.json({ ok: true });
});

// ---------- PACKS CRUD ----------

app.get('/api/packs', requireAuth, (_req, res) => {
  const db = loadDatabase();
  const items = db.packs.map((pack) => ({
    ...pack,
    clientsCount: new Set(
      db.clientPacks.filter((cp) => cp.packId === pack.id).map((cp) => cp.clientId)
    ).size,
  }));
  res.json({ items });
});

app.get('/api/packs/:id', requireAuth, (req, res) => {
  const db = loadDatabase();
  const pack = db.packs.find((p) => p.id === req.params.id);
  if (!pack) {
    res.status(404).json({ error: 'Pack introuvable.' });
    return;
  }
  const clientsCount = new Set(
    db.clientPacks.filter((cp) => cp.packId === pack.id).map((cp) => cp.clientId)
  ).size;
  res.json({ item: { ...pack, clientsCount } });
});

app.post('/api/packs', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const parsed = packSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  const now = new Date().toISOString();
  const newItem = {
    id: generateId('pack'),
    ...parsed.data,
    createdAt: now,
    updatedAt: now,
  };
  db.packs.push(newItem);
  saveDatabase(db);
  res.status(201).json({ item: { ...newItem, clientsCount: 0 } });
});

app.put('/api/packs/:id', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const parsed = packSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  const idx = db.packs.findIndex((p) => p.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Pack introuvable.' });
    return;
  }

  const existing = db.packs[idx];
  const updated = {
    ...existing,
    ...parsed.data,
    updatedAt: new Date().toISOString(),
  };
  db.packs[idx] = updated;
  saveDatabase(db);
  const clientsCount = new Set(
    db.clientPacks.filter((cp) => cp.packId === updated.id).map((cp) => cp.clientId)
  ).size;
  res.json({ item: { ...updated, clientsCount } });
});

app.delete('/api/packs/:id', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const db = loadDatabase();
  const idx = db.packs.findIndex((p) => p.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Pack introuvable.' });
    return;
  }

  const isPrimaryUsed = db.clients.some((c) => c.packId === req.params.id);
  if (isPrimaryUsed) {
    res.status(409).json({
      error:
        'Impossible de supprimer ce pack tant que des clients y sont rattachés comme offre principale. Réassignez d’abord ces clients.',
    });
    return;
  }

  db.packs.splice(idx, 1);
  // Remove optional secondary references
  db.clients = db.clients.map((c) => ({
    ...c,
    additionalPackIds: c.additionalPackIds.filter((pid) => pid !== req.params.id),
  }));
  saveDatabase(db);
  res.json({ ok: true });
});

// ---------- CLIENTS CRUD ----------

app.get('/api/clients', requireAuth, (_req, res) => {
  const db = loadDatabase();
  res.json({ items: db.clients, clientPacks: db.clientPacks });
});

app.get('/api/clients/:id', requireAuth, (req, res) => {
  const db = loadDatabase();
  const item = db.clients.find((c) => c.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Client introuvable.' });
    return;
  }
  res.json({ item });
});

app.post('/api/clients', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const parsed = clientSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  const packExists = db.packs.some((p) => p.id === parsed.data.packId);
  if (!packExists) {
    res.status(400).json({ error: 'Le pack sélectionné est introuvable.' });
    return;
  }

  const validExtras = Array.from(new Set(parsed.data.additionalPackIds)).filter(
    (id) => id !== parsed.data.packId && db.packs.some((p) => p.id === id)
  );

  const now = new Date().toISOString();
  const newItem = {
    id: generateId('cli'),
    ...parsed.data,
    email: parsed.data.email.toLowerCase(),
    additionalPackIds: validExtras,
    createdAt: now,
    updatedAt: now,
  };
  db.clients.unshift(newItem);
  saveDatabase(db);
  res.status(201).json({ item: newItem });
});

app.put('/api/clients/:id', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const parsed = clientSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  const idx = db.clients.findIndex((c) => c.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Client introuvable.' });
    return;
  }

  if (!db.packs.some((p) => p.id === parsed.data.packId)) {
    res.status(400).json({ error: 'Le pack sélectionné est introuvable.' });
    return;
  }

  const validExtras = Array.from(new Set(parsed.data.additionalPackIds)).filter(
    (id) => id !== parsed.data.packId && db.packs.some((p) => p.id === id)
  );

  const existing = db.clients[idx];
  const updated = {
    ...existing,
    ...parsed.data,
    email: parsed.data.email.toLowerCase(),
    additionalPackIds: validExtras,
    updatedAt: new Date().toISOString(),
  };
  db.clients[idx] = updated;
  saveDatabase(db);
  res.json({ item: updated });
});

app.delete('/api/clients/:id', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const db = loadDatabase();
  const idx = db.clients.findIndex((c) => c.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Client introuvable.' });
    return;
  }
  db.clients.splice(idx, 1);
  saveDatabase(db);
  res.json({ ok: true });
});

// ---------- REPORTS ----------

app.get('/api/reports', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const startDate =
    typeof req.query.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.startDate)
      ? req.query.startDate
      : undefined;
  const endDate =
    typeof req.query.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.endDate)
      ? req.query.endDate
      : undefined;

  const db = loadDatabase();
  res.json(buildReportsPayload(db, startDate, endDate));
});

// ---------- CALENDAR EVENTS CRUD ----------

app.get('/api/events', requireAuth, (_req, res) => {
  const db = loadDatabase();
  const events = [...(db.events || [])].sort((a, b) => {
    const cmp = a.date.localeCompare(b.date);
    return cmp !== 0 ? cmp : a.startTime.localeCompare(b.startTime);
  });
  const clientDeadlines = db.clients
    .filter((c) => c.status !== 'Inactif')
    .map((c) => ({
      id: `deadline-${c.id}`,
      clientId: c.id,
      title: `Échéance contrat · ${c.companyName}`,
      date: c.endDate,
      contactName: c.contactName,
      contractAmount: c.contractAmount,
      status: c.status,
    }));
  res.json({ items: events, clientDeadlines });
});

app.post('/api/events', requireAuth, (req, res) => {
  const parsed = calendarEventSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  const clientId = parsed.data.clientId || '';
  if (clientId && !db.clients.some((c) => c.id === clientId)) {
    res.status(400).json({ error: 'Le client sélectionné est introuvable.' });
    return;
  }
  const validPersonnelIds = Array.from(new Set(parsed.data.personnelIds)).filter((id) =>
    db.personnels.some((p) => p.id === id)
  );

  const now = new Date().toISOString();
  const newItem = {
    id: generateId('evt'),
    ...parsed.data,
    clientId,
    personnelIds: validPersonnelIds,
    createdAt: now,
    updatedAt: now,
  };
  if (!Array.isArray(db.events)) db.events = [];
  db.events.push(newItem);
  saveDatabase(db);
  res.status(201).json({ item: newItem });
});

app.put('/api/events/:id', requireAuth, (req, res) => {
  const parsed = calendarEventSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  if (!Array.isArray(db.events)) db.events = [];
  const idx = db.events.findIndex((e) => e.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Événement introuvable.' });
    return;
  }

  const clientId = parsed.data.clientId || '';
  if (clientId && !db.clients.some((c) => c.id === clientId)) {
    res.status(400).json({ error: 'Le client sélectionné est introuvable.' });
    return;
  }
  const validPersonnelIds = Array.from(new Set(parsed.data.personnelIds)).filter((id) =>
    db.personnels.some((p) => p.id === id)
  );

  const existing = db.events[idx];
  const updated = {
    ...existing,
    ...parsed.data,
    clientId,
    personnelIds: validPersonnelIds,
    updatedAt: new Date().toISOString(),
  };
  db.events[idx] = updated;
  saveDatabase(db);
  res.json({ item: updated });
});

app.delete('/api/events/:id', requireAuth, (req, res) => {
  const db = loadDatabase();
  if (!Array.isArray(db.events)) db.events = [];
  const idx = db.events.findIndex((e) => e.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Événement introuvable.' });
    return;
  }
  db.events.splice(idx, 1);
  saveDatabase(db);
  res.json({ ok: true });
});

// ---------- QUOTES (DEVIS) CRUD ----------

app.get('/api/quotes', requireAuth, (_req, res) => {
  const db = loadDatabase();
  const items = [...(db.quotes || [])].sort((a, b) => b.issueDate.localeCompare(a.issueDate) || b.quoteNumber.localeCompare(a.quoteNumber));
  res.json({ items });
});

app.post('/api/quotes', requireAuth, (req, res) => {
  const parsed = quoteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  if (!Array.isArray(db.quotes)) db.quotes = [];

  const normalizedItems = parsed.data.items.map((item) => ({
    id: item.id && item.id.length > 0 ? item.id : generateId('qi'),
    packId: item.packId || undefined,
    description: item.description,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
  }));

  const totals = computeQuoteTotals(
    normalizedItems,
    parsed.data.discountRate,
    parsed.data.taxRate
  );
  const now = new Date().toISOString();
  const newItem = {
    id: generateId('quo'),
    quoteNumber: generateNextQuoteNumber(db.quotes, parsed.data.issueDate),
    clientId: parsed.data.clientId || '',
    clientName: parsed.data.clientName,
    clientContact: parsed.data.clientContact || '',
    clientEmail: parsed.data.clientEmail || '',
    clientAddress: parsed.data.clientAddress || '',
    issueDate: parsed.data.issueDate,
    validUntil: parsed.data.validUntil,
    status: parsed.data.status,
    items: normalizedItems,
    discountRate: parsed.data.discountRate,
    taxRate: parsed.data.taxRate,
    ...totals,
    paymentTerms: parsed.data.paymentTerms || '',
    notes: parsed.data.notes || '',
    createdAt: now,
    updatedAt: now,
  };

  db.quotes.unshift(newItem);
  saveDatabase(db);
  res.status(201).json({ item: newItem });
});

app.put('/api/quotes/:id', requireAuth, (req, res) => {
  const parsed = quoteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  if (!Array.isArray(db.quotes)) db.quotes = [];
  const idx = db.quotes.findIndex((q) => q.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Devis introuvable.' });
    return;
  }

  const normalizedItems = parsed.data.items.map((item) => ({
    id: item.id && item.id.length > 0 ? item.id : generateId('qi'),
    packId: item.packId || undefined,
    description: item.description,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
  }));

  const totals = computeQuoteTotals(
    normalizedItems,
    parsed.data.discountRate,
    parsed.data.taxRate
  );
  const existing = db.quotes[idx];
  const updated = {
    ...existing,
    clientId: parsed.data.clientId || '',
    clientName: parsed.data.clientName,
    clientContact: parsed.data.clientContact || '',
    clientEmail: parsed.data.clientEmail || '',
    clientAddress: parsed.data.clientAddress || '',
    issueDate: parsed.data.issueDate,
    validUntil: parsed.data.validUntil,
    status: parsed.data.status,
    items: normalizedItems,
    discountRate: parsed.data.discountRate,
    taxRate: parsed.data.taxRate,
    ...totals,
    paymentTerms: parsed.data.paymentTerms || '',
    notes: parsed.data.notes || '',
    updatedAt: new Date().toISOString(),
  };

  db.quotes[idx] = updated;
  saveDatabase(db);
  res.json({ item: updated });
});

app.delete('/api/quotes/:id', requireAuth, (req, res) => {
  const db = loadDatabase();
  if (!Array.isArray(db.quotes)) db.quotes = [];
  const idx = db.quotes.findIndex((q) => q.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Devis introuvable.' });
    return;
  }
  db.quotes.splice(idx, 1);
  saveDatabase(db);
  res.json({ ok: true });
});

// ---------- INVOICES (FACTURATION) CRUD ----------

app.get('/api/invoices', requireAuth, (_req, res) => {
  const db = loadDatabase();
  const payments = db.payments || [];
  const items = [...(db.invoices || [])]
    .sort(
      (a, b) =>
        b.issueDate.localeCompare(a.issueDate) || b.invoiceNumber.localeCompare(a.invoiceNumber)
    )
    .map((inv) => enrichInvoiceWithPayments(inv, payments));
  res.json({ items });
});

app.post('/api/invoices', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const parsed = invoiceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  if (!Array.isArray(db.invoices)) db.invoices = [];
  if (!Array.isArray(db.payments)) db.payments = [];

  const normalizedItems = parsed.data.items.map((item) => ({
    id: item.id && item.id.length > 0 ? item.id : generateId('ii'),
    packId: item.packId || undefined,
    description: item.description,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
  }));

  const { effectiveTaxRate, subtotalHT, discountAmount, taxAmount, totalTTC } = resolveInvoiceTotals(
    normalizedItems,
    parsed.data.discountRate,
    parsed.data.vatStatus,
    parsed.data.taxRate
  );

  const now = new Date().toISOString();
  const todayStr = now.slice(0, 10);
  const vatExemptionNote =
    parsed.data.vatStatus === 'TVA applicable'
      ? ''
      : parsed.data.vatExemptionNote || getDefaultVatNote(parsed.data.vatStatus);
  const paidDate =
    parsed.data.status === 'Payée' ? parsed.data.paidDate || todayStr : parsed.data.paidDate || '';

  const newId = generateId('inv');
  const invoiceNumber = generateNextInvoiceNumber(db.invoices, parsed.data.issueDate);
  const newItem = {
    id: newId,
    invoiceNumber,
    sourceQuoteId: parsed.data.sourceQuoteId || '',
    sourceQuoteNumber: parsed.data.sourceQuoteNumber || '',
    clientId: parsed.data.clientId || '',
    clientName: parsed.data.clientName,
    clientContact: parsed.data.clientContact || '',
    clientEmail: parsed.data.clientEmail || '',
    clientAddress: parsed.data.clientAddress || '',
    clientVatNumber: parsed.data.clientVatNumber || '',
    issueDate: parsed.data.issueDate,
    dueDate: parsed.data.dueDate,
    paidDate,
    status: parsed.data.status,
    vatStatus: parsed.data.vatStatus,
    vatExemptionNote,
    paymentMethod: parsed.data.paymentMethod,
    items: normalizedItems,
    discountRate: parsed.data.discountRate,
    taxRate: effectiveTaxRate,
    subtotalHT,
    discountAmount,
    taxAmount,
    totalTTC,
    amountPaid: 0,
    remainingBalance: totalTTC,
    paymentTerms: parsed.data.paymentTerms || '',
    notes: parsed.data.notes || '',
    createdAt: now,
    updatedAt: now,
  };

  db.invoices.unshift(newItem);

  // If created directly as Payée, create matching settlement payment for full ledger consistency
  if (parsed.data.status === 'Payée' && totalTTC > 0) {
    db.payments.unshift({
      id: generateId('pay'),
      receiptNumber: generateNextReceiptNumber(db.payments, paidDate || todayStr),
      invoiceId: newId,
      invoiceNumber,
      clientId: newItem.clientId,
      clientName: newItem.clientName,
      amount: totalTTC,
      date: paidDate || todayStr,
      method: newItem.paymentMethod,
      reference: 'Règlement intégral',
      notes: 'Enregistré automatiquement à la création de la facture payée.',
      createdAt: now,
      updatedAt: now,
    });
  }

  const synced = syncInvoicePaymentStatus(db, newId) || enrichInvoiceWithPayments(newItem, db.payments);
  saveDatabase(db);
  res.status(201).json({ item: synced });
});

app.post('/api/invoices/from-quote/:quoteId', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const db = loadDatabase();
  if (!Array.isArray(db.quotes)) db.quotes = [];
  if (!Array.isArray(db.invoices)) db.invoices = [];
  if (!Array.isArray(db.payments)) db.payments = [];

  const quote = db.quotes.find((q) => q.id === req.params.quoteId);
  if (!quote) {
    res.status(404).json({ error: 'Devis introuvable.' });
    return;
  }

  const now = new Date().toISOString();
  const issueDate = now.slice(0, 10);
  const dueDateObj = new Date(`${issueDate}T00:00:00Z`);
  dueDateObj.setUTCDate(dueDateObj.getUTCDate() + 30);
  const dueDate = dueDateObj.toISOString().slice(0, 10);

  const vatStatus = quote.taxRate > 0 ? 'TVA applicable' : 'Exonéré de TVA';
  const normalizedItems = quote.items.map((item) => ({
    id: generateId('ii'),
    packId: item.packId || undefined,
    description: item.description,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
  }));

  const { effectiveTaxRate, subtotalHT, discountAmount, taxAmount, totalTTC } = resolveInvoiceTotals(
    normalizedItems,
    quote.discountRate,
    vatStatus,
    quote.taxRate
  );

  const newInvoice = {
    id: generateId('inv'),
    invoiceNumber: generateNextInvoiceNumber(db.invoices, issueDate),
    sourceQuoteId: quote.id,
    sourceQuoteNumber: quote.quoteNumber,
    clientId: quote.clientId || '',
    clientName: quote.clientName,
    clientContact: quote.clientContact || '',
    clientEmail: quote.clientEmail || '',
    clientAddress: quote.clientAddress || '',
    clientVatNumber: '',
    issueDate,
    dueDate,
    paidDate: '',
    status: 'Brouillon' as const,
    vatStatus: vatStatus as 'TVA applicable' | 'Exonéré de TVA',
    vatExemptionNote: getDefaultVatNote(vatStatus),
    paymentMethod: 'Virement bancaire' as const,
    items: normalizedItems,
    discountRate: quote.discountRate,
    taxRate: effectiveTaxRate,
    subtotalHT,
    discountAmount,
    taxAmount,
    totalTTC,
    amountPaid: 0,
    remainingBalance: totalTTC,
    paymentTerms: quote.paymentTerms || 'Virement bancaire à 30 jours.',
    notes: quote.notes
      ? `${quote.notes}\nRéférence devis : ${quote.quoteNumber}.`
      : `Facture générée depuis le devis ${quote.quoteNumber}.`,
    createdAt: now,
    updatedAt: now,
  };

  if (quote.status === 'Brouillon' || quote.status === 'Envoyé') {
    quote.status = 'Accepté';
    quote.updatedAt = now;
  }

  db.invoices.unshift(newInvoice);
  saveDatabase(db);
  res.status(201).json({ item: enrichInvoiceWithPayments(newInvoice, db.payments), quote });
});

app.put('/api/invoices/:id', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const parsed = invoiceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  if (!Array.isArray(db.invoices)) db.invoices = [];
  if (!Array.isArray(db.payments)) db.payments = [];
  const idx = db.invoices.findIndex((inv) => inv.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Facture introuvable.' });
    return;
  }

  const normalizedItems = parsed.data.items.map((item) => ({
    id: item.id && item.id.length > 0 ? item.id : generateId('ii'),
    packId: item.packId || undefined,
    description: item.description,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
  }));

  const { effectiveTaxRate, subtotalHT, discountAmount, taxAmount, totalTTC } = resolveInvoiceTotals(
    normalizedItems,
    parsed.data.discountRate,
    parsed.data.vatStatus,
    parsed.data.taxRate
  );

  const existing = db.invoices[idx];
  const alreadyPaid = computeInvoicePaidAmount(db.payments, existing.id);
  if (totalTTC + 0.009 < alreadyPaid) {
    res.status(400).json({
      error: `Le nouveau total TTC (${totalTTC.toFixed(2)} €) est inférieur aux paiements déjà enregistrés (${alreadyPaid.toFixed(2)} €).`,
    });
    return;
  }

  const now = new Date().toISOString();
  const todayStr = now.slice(0, 10);
  const vatExemptionNote =
    parsed.data.vatStatus === 'TVA applicable'
      ? ''
      : parsed.data.vatExemptionNote || getDefaultVatNote(parsed.data.vatStatus);

  const updated = {
    ...existing,
    sourceQuoteId: parsed.data.sourceQuoteId || existing.sourceQuoteId || '',
    sourceQuoteNumber: parsed.data.sourceQuoteNumber || existing.sourceQuoteNumber || '',
    clientId: parsed.data.clientId || '',
    clientName: parsed.data.clientName,
    clientContact: parsed.data.clientContact || '',
    clientEmail: parsed.data.clientEmail || '',
    clientAddress: parsed.data.clientAddress || '',
    clientVatNumber: parsed.data.clientVatNumber || '',
    issueDate: parsed.data.issueDate,
    dueDate: parsed.data.dueDate,
    paidDate: parsed.data.paidDate || existing.paidDate || '',
    status: parsed.data.status,
    vatStatus: parsed.data.vatStatus,
    vatExemptionNote,
    paymentMethod: parsed.data.paymentMethod,
    items: normalizedItems,
    discountRate: parsed.data.discountRate,
    taxRate: effectiveTaxRate,
    subtotalHT,
    discountAmount,
    taxAmount,
    totalTTC,
    paymentTerms: parsed.data.paymentTerms || '',
    notes: parsed.data.notes || '',
    updatedAt: now,
  };

  db.invoices[idx] = updated;

  // If marked Payée directly and balance remains, auto-record the settlement payment
  if (parsed.data.status === 'Payée') {
    const remaining = Math.round((totalTTC - alreadyPaid) * 100) / 100;
    if (remaining > 0.009) {
      const settlementDate = parsed.data.paidDate || todayStr;
      db.payments.unshift({
        id: generateId('pay'),
        receiptNumber: generateNextReceiptNumber(db.payments, settlementDate),
        invoiceId: updated.id,
        invoiceNumber: updated.invoiceNumber,
        clientId: updated.clientId,
        clientName: updated.clientName,
        amount: remaining,
        date: settlementDate,
        method: updated.paymentMethod,
        reference: 'Règlement solde',
        notes: 'Solde enregistré lors du passage de la facture au statut Payée.',
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  // Keep denormalized clientName updated on linked payments
  for (const p of db.payments) {
    if (p.invoiceId === updated.id) {
      p.clientId = updated.clientId;
      p.clientName = updated.clientName;
    }
  }

  const synced = syncInvoicePaymentStatus(db, updated.id) || enrichInvoiceWithPayments(updated, db.payments);
  saveDatabase(db);
  res.json({ item: synced });
});

app.delete('/api/invoices/:id', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const db = loadDatabase();
  if (!Array.isArray(db.invoices)) db.invoices = [];
  if (!Array.isArray(db.payments)) db.payments = [];
  const idx = db.invoices.findIndex((inv) => inv.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Facture introuvable.' });
    return;
  }
  const hasPayments = db.payments.some((p) => p.invoiceId === req.params.id);
  if (hasPayments) {
    res.status(409).json({
      error:
        'Impossible de supprimer cette facture car des paiements y sont associés. Supprimez d’abord les règlements correspondants.',
    });
    return;
  }
  db.invoices.splice(idx, 1);
  saveDatabase(db);
  res.json({ ok: true });
});

// ---------- PAYMENTS (SUIVI DES PAIEMENTS) CRUD ----------

app.get('/api/payments', requireAuth, (_req, res) => {
  const db = loadDatabase();
  const payments = [...(db.payments || [])].sort(
    (a, b) => b.date.localeCompare(a.date) || b.receiptNumber.localeCompare(a.receiptNumber)
  );
  const invoices = (db.invoices || []).map((inv) => enrichInvoiceWithPayments(inv, payments));

  const activeInvoices = invoices.filter(
    (inv) => inv.status !== 'Brouillon' && inv.status !== 'Annulée'
  );
  const totalCollected =
    Math.round(payments.reduce((sum, p) => sum + p.amount, 0) * 100) / 100;
  const totalInvoicedActive =
    Math.round(activeInvoices.reduce((sum, inv) => sum + inv.totalTTC, 0) * 100) / 100;
  const totalRemaining =
    Math.round(activeInvoices.reduce((sum, inv) => sum + (inv.remainingBalance || 0), 0) * 100) / 100;
  const partialInvoices = activeInvoices.filter((inv) => inv.status === 'Partiellement payée');
  const overdueRemaining =
    Math.round(
      activeInvoices
        .filter((inv) => inv.status === 'En retard')
        .reduce((sum, inv) => sum + (inv.remainingBalance || 0), 0) * 100
    ) / 100;

  // Group balances per client across active invoices
  const balanceMap = new Map<
    string,
    {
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
  >();

  for (const inv of activeInvoices) {
    const key = inv.clientId || inv.clientName.toLowerCase();
    const existing = balanceMap.get(key) || {
      clientKey: key,
      clientId: inv.clientId,
      clientName: inv.clientName,
      invoicesCount: 0,
      paidInvoicesCount: 0,
      partialInvoicesCount: 0,
      overdueCount: 0,
      totalInvoiced: 0,
      totalPaid: 0,
      remainingBalance: 0,
      lastPaymentDate: '',
    };
    existing.invoicesCount += 1;
    if (inv.status === 'Payée') existing.paidInvoicesCount += 1;
    if (inv.status === 'Partiellement payée') existing.partialInvoicesCount += 1;
    if (inv.status === 'En retard') existing.overdueCount += 1;
    existing.totalInvoiced = Math.round((existing.totalInvoiced + inv.totalTTC) * 100) / 100;
    existing.totalPaid = Math.round((existing.totalPaid + (inv.amountPaid || 0)) * 100) / 100;
    existing.remainingBalance =
      Math.round((existing.remainingBalance + (inv.remainingBalance || 0)) * 100) / 100;
    balanceMap.set(key, existing);
  }

  for (const p of payments) {
    const key = p.clientId || p.clientName.toLowerCase();
    const entry = balanceMap.get(key);
    if (entry && (!entry.lastPaymentDate || p.date > entry.lastPaymentDate)) {
      entry.lastPaymentDate = p.date;
    }
  }

  const clientBalances = Array.from(balanceMap.values()).sort(
    (a, b) => b.remainingBalance - a.remainingBalance || a.clientName.localeCompare(b.clientName)
  );

  res.json({
    items: payments,
    summary: {
      totalCollected,
      totalInvoicedActive,
      totalRemaining,
      partialInvoicesCount: partialInvoices.length,
      overdueRemaining,
      paymentsCount: payments.length,
    },
    clientBalances,
  });
});

app.post('/api/payments', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const parsed = paymentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  if (!Array.isArray(db.invoices)) db.invoices = [];
  if (!Array.isArray(db.payments)) db.payments = [];

  const invoice = db.invoices.find((inv) => inv.id === parsed.data.invoiceId);
  if (!invoice) {
    res.status(404).json({ error: 'Facture introuvable.' });
    return;
  }
  if (invoice.status === 'Annulée') {
    res.status(400).json({ error: "Impossible d'enregistrer un paiement sur une facture annulée." });
    return;
  }

  const alreadyPaid = computeInvoicePaidAmount(db.payments, invoice.id);
  const remaining = Math.round((invoice.totalTTC - alreadyPaid) * 100) / 100;
  const amount = Math.round(parsed.data.amount * 100) / 100;

  if (remaining <= 0.009) {
    res.status(400).json({ error: 'Cette facture est déjà intégralement soldée.' });
    return;
  }
  if (amount > remaining + 0.009) {
    res.status(400).json({
      error: `Le montant saisi (${amount.toFixed(2)} €) dépasse le solde restant (${remaining.toFixed(2)} €).`,
    });
    return;
  }

  const now = new Date().toISOString();
  const newPayment = {
    id: generateId('pay'),
    receiptNumber: generateNextReceiptNumber(db.payments, parsed.data.date),
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    clientId: invoice.clientId || '',
    clientName: invoice.clientName,
    amount,
    date: parsed.data.date,
    method: parsed.data.method,
    reference: parsed.data.reference || '',
    notes: parsed.data.notes || '',
    createdAt: now,
    updatedAt: now,
  };

  db.payments.unshift(newPayment);
  const syncedInvoice = syncInvoicePaymentStatus(db, invoice.id);
  saveDatabase(db);
  res.status(201).json({ item: newPayment, invoice: syncedInvoice });
});

app.put('/api/payments/:id', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const parsed = paymentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  if (!Array.isArray(db.invoices)) db.invoices = [];
  if (!Array.isArray(db.payments)) db.payments = [];

  const idx = db.payments.findIndex((p) => p.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Paiement introuvable.' });
    return;
  }

  const existing = db.payments[idx];
  const targetInvoice = db.invoices.find((inv) => inv.id === parsed.data.invoiceId);
  if (!targetInvoice) {
    res.status(404).json({ error: 'Facture introuvable.' });
    return;
  }
  if (targetInvoice.status === 'Annulée') {
    res.status(400).json({ error: "Impossible d'associer un paiement à une facture annulée." });
    return;
  }

  const otherPayments = db.payments.filter(
    (p) => p.invoiceId === targetInvoice.id && p.id !== existing.id
  );
  const paidByOthers =
    Math.round(otherPayments.reduce((sum, p) => sum + p.amount, 0) * 100) / 100;
  const maxAllowed = Math.round((targetInvoice.totalTTC - paidByOthers) * 100) / 100;
  const amount = Math.round(parsed.data.amount * 100) / 100;

  if (amount > maxAllowed + 0.009) {
    res.status(400).json({
      error: `Le montant saisi (${amount.toFixed(2)} €) dépasse le solde disponible sur cette facture (${Math.max(0, maxAllowed).toFixed(2)} €).`,
    });
    return;
  }

  const updated = {
    ...existing,
    invoiceId: targetInvoice.id,
    invoiceNumber: targetInvoice.invoiceNumber,
    clientId: targetInvoice.clientId || '',
    clientName: targetInvoice.clientName,
    amount,
    date: parsed.data.date,
    method: parsed.data.method,
    reference: parsed.data.reference || '',
    notes: parsed.data.notes || '',
    updatedAt: new Date().toISOString(),
  };

  db.payments[idx] = updated;
  if (existing.invoiceId !== targetInvoice.id) {
    syncInvoicePaymentStatus(db, existing.invoiceId);
  }
  const syncedInvoice = syncInvoicePaymentStatus(db, targetInvoice.id);
  saveDatabase(db);
  res.json({ item: updated, invoice: syncedInvoice });
});

app.delete('/api/payments/:id', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const db = loadDatabase();
  if (!Array.isArray(db.payments)) db.payments = [];
  const idx = db.payments.findIndex((p) => p.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Paiement introuvable.' });
    return;
  }
  const [removed] = db.payments.splice(idx, 1);
  const syncedInvoice = syncInvoicePaymentStatus(db, removed.invoiceId);
  saveDatabase(db);
  res.json({ ok: true, invoice: syncedInvoice });
});

// ---------- FINANCES (REVENUS, DÉPENSES & BÉNÉFICES) ----------

app.get('/api/finances', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const rawPeriod = String(req.query.period || 'year');
  const allowed: FinancePeriod[] = ['month', '3months', '6months', 'year', 'custom'];
  const period: FinancePeriod = allowed.includes(rawPeriod as FinancePeriod)
    ? (rawPeriod as FinancePeriod)
    : 'year';
  const startDate =
    typeof req.query.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.startDate)
      ? req.query.startDate
      : undefined;
  const endDate =
    typeof req.query.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.endDate)
      ? req.query.endDate
      : undefined;

  const db = loadDatabase();
  res.json(buildFinancePayload(db, period, startDate, endDate));
});

app.post('/api/finances', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const parsed = financeEntrySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  if (!Array.isArray(db.finances)) db.finances = [];

  const now = new Date().toISOString();
  const newItem = {
    id: generateId('fin'),
    type: parsed.data.type,
    title: parsed.data.title,
    category: parsed.data.category,
    amount: Math.round(parsed.data.amount * 100) / 100,
    date: parsed.data.date,
    status: parsed.data.status,
    method: parsed.data.method,
    counterparty: parsed.data.counterparty || '',
    reference: parsed.data.reference || '',
    recurring: parsed.data.recurring,
    notes: parsed.data.notes || '',
    createdAt: now,
    updatedAt: now,
  };

  db.finances.unshift(newItem);
  saveDatabase(db);
  res.status(201).json({ item: newItem });
});

app.put('/api/finances/:id', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const parsed = financeEntrySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  if (!Array.isArray(db.finances)) db.finances = [];
  const idx = db.finances.findIndex((f) => f.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Opération financière introuvable.' });
    return;
  }

  const existing = db.finances[idx];
  const updated = {
    ...existing,
    type: parsed.data.type,
    title: parsed.data.title,
    category: parsed.data.category,
    amount: Math.round(parsed.data.amount * 100) / 100,
    date: parsed.data.date,
    status: parsed.data.status,
    method: parsed.data.method,
    counterparty: parsed.data.counterparty || '',
    reference: parsed.data.reference || '',
    recurring: parsed.data.recurring,
    notes: parsed.data.notes || '',
    updatedAt: new Date().toISOString(),
  };

  db.finances[idx] = updated;
  saveDatabase(db);
  res.json({ item: updated });
});

app.delete('/api/finances/:id', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const db = loadDatabase();
  if (!Array.isArray(db.finances)) db.finances = [];
  const idx = db.finances.findIndex((f) => f.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Opération financière introuvable.' });
    return;
  }
  db.finances.splice(idx, 1);
  saveDatabase(db);
  res.json({ ok: true });
});

// ---------- DOCUMENTS (ESPACE DE STOCKAGE) ----------

app.get('/api/documents', requireAuth, (_req, res) => {
  const db = loadDatabase();
  res.json(buildDocumentsPayload(db));
});

app.post('/api/documents', requireAuth, uploadJsonParser, (req, res) => {
  const parsed = documentCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  if (!Array.isArray(db.documents)) db.documents = [];

  const fileMeta = validateUploadedFileMeta(parsed.data.fileName, parsed.data.mimeType);
  if (!fileMeta.ok) {
    res.status(400).json({ error: fileMeta.error });
    return;
  }

  const rawBase64 = parsed.data.contentBase64.includes(',')
    ? parsed.data.contentBase64.split(',').pop() || ''
    : parsed.data.contentBase64;
  const cleanedBase64 = rawBase64.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/=]+$/.test(cleanedBase64)) {
    res.status(400).json({ error: 'Le contenu du fichier est invalide.' });
    return;
  }

  const buffer = Buffer.from(cleanedBase64, 'base64');
  if (buffer.length === 0) {
    res.status(400).json({ error: 'Le fichier envoyé est vide.' });
    return;
  }
  if (buffer.length > MAX_FILE_BYTES) {
    res.status(400).json({ error: 'La taille du fichier dépasse la limite autorisée (10 Mo).' });
    return;
  }
  if (!verifyFileMagicBytes(buffer, fileMeta.ext)) {
    res.status(400).json({
      error: 'Le contenu réel du fichier ne correspond pas à son extension.',
    });
    return;
  }

  const clientId = parsed.data.clientId || '';
  if (clientId && !db.clients.some((c) => c.id === clientId)) {
    res.status(400).json({ error: 'Le client sélectionné est introuvable.' });
    return;
  }

  let linkedEntityType: '' | 'quote' | 'invoice' = parsed.data.linkedEntityType || '';
  let linkedEntityId = parsed.data.linkedEntityId || '';
  if (linkedEntityType === 'quote' && linkedEntityId) {
    if (!(db.quotes || []).some((q) => q.id === linkedEntityId)) {
      res.status(400).json({ error: 'Le devis lié est introuvable.' });
      return;
    }
  } else if (linkedEntityType === 'invoice' && linkedEntityId) {
    if (!(db.invoices || []).some((inv) => inv.id === linkedEntityId)) {
      res.status(400).json({ error: 'La facture liée est introuvable.' });
      return;
    }
  } else {
    linkedEntityType = '';
    linkedEntityId = '';
  }

  const storedFileName = storeUploadedFile(buffer, fileMeta.ext);
  const now = new Date().toISOString();
  const normalizedTags = Array.from(
    new Set(parsed.data.tags.map((t) => t.trim()).filter(Boolean))
  ).slice(0, 8);

  const newDoc = {
    id: generateId('doc'),
    name: parsed.data.name,
    category: parsed.data.category,
    clientId,
    linkedEntityType,
    linkedEntityId,
    originalFileName: sanitizeDisplayFileName(parsed.data.fileName),
    storedFileName,
    mimeType: fileMeta.canonicalMime,
    sizeBytes: buffer.length,
    tags: normalizedTags,
    notes: parsed.data.notes || '',
    createdAt: now,
    updatedAt: now,
  };

  db.documents.unshift(newDoc);
  saveDatabase(db);

  const payload = buildDocumentsPayload(db);
  const dto = payload.items.find((item) => item.id === newDoc.id);
  res.status(201).json({ item: dto });
});

app.put('/api/documents/:id', requireAuth, (req, res) => {
  const parsed = documentMetaSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  if (!Array.isArray(db.documents)) db.documents = [];
  const idx = db.documents.findIndex((d) => d.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Document introuvable.' });
    return;
  }

  const clientId = parsed.data.clientId || '';
  if (clientId && !db.clients.some((c) => c.id === clientId)) {
    res.status(400).json({ error: 'Le client sélectionné est introuvable.' });
    return;
  }

  let linkedEntityType: '' | 'quote' | 'invoice' = parsed.data.linkedEntityType || '';
  let linkedEntityId = parsed.data.linkedEntityId || '';
  if (linkedEntityType === 'quote' && linkedEntityId) {
    if (!(db.quotes || []).some((q) => q.id === linkedEntityId)) {
      res.status(400).json({ error: 'Le devis lié est introuvable.' });
      return;
    }
  } else if (linkedEntityType === 'invoice' && linkedEntityId) {
    if (!(db.invoices || []).some((inv) => inv.id === linkedEntityId)) {
      res.status(400).json({ error: 'La facture liée est introuvable.' });
      return;
    }
  } else {
    linkedEntityType = '';
    linkedEntityId = '';
  }

  const normalizedTags = Array.from(
    new Set(parsed.data.tags.map((t) => t.trim()).filter(Boolean))
  ).slice(0, 8);

  const existing = db.documents[idx];
  db.documents[idx] = {
    ...existing,
    name: parsed.data.name,
    category: parsed.data.category,
    clientId,
    linkedEntityType,
    linkedEntityId,
    tags: normalizedTags,
    notes: parsed.data.notes || '',
    updatedAt: new Date().toISOString(),
  };
  saveDatabase(db);

  const payload = buildDocumentsPayload(db);
  const dto = payload.items.find((item) => item.id === existing.id);
  res.json({ item: dto });
});

app.get('/api/documents/:id/download', requireAuth, (req, res) => {
  const db = loadDatabase();
  const doc = (db.documents || []).find((d) => d.id === req.params.id);
  if (!doc) {
    res.status(404).json({ error: 'Document introuvable.' });
    return;
  }

  const filePath = resolveSafeUploadPath(doc.storedFileName);
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Fichier physique introuvable sur le serveur.' });
    return;
  }

  const wantsInline = req.query.inline === '1' && isMimePreviewable(doc.mimeType);
  const disposition = wantsInline ? 'inline' : 'attachment';
  const asciiName = sanitizeAsciiHeaderFileName(doc.originalFileName);
  const utf8Name = encodeURIComponent(doc.originalFileName);

  res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Disposition',
    `${disposition}; filename="${asciiName}"; filename*=UTF-8''${utf8Name}`
  );
  res.setHeader('Cache-Control', 'private, no-store');
  fs.createReadStream(filePath).pipe(res);
});

app.delete('/api/documents/:id', requireAuth, requireRole('admin', 'manager'), (req, res) => {
  const db = loadDatabase();
  if (!Array.isArray(db.documents)) db.documents = [];
  const idx = db.documents.findIndex((d) => d.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Document introuvable.' });
    return;
  }
  const [removed] = db.documents.splice(idx, 1);
  saveDatabase(db);
  deleteStoredFile(removed.storedFileName);
  res.json({ ok: true });
});

// ---------- ASSISTANT IA (GEMINI ANALYTICS) ----------

app.get('/api/ai/overview', requireAuth, (req: AuthenticatedRequest, res) => {
  const periodParam = String(req.query.period || 'year');
  const period: FinancePeriod =
    periodParam === 'month' || periodParam === '3months' ? periodParam : 'year';
  const db = loadDatabase();
  const role = req.user?.role || 'employee';
  const { overview } = buildAiSnapshot(db, role, period);
  res.json(overview);
});

app.get('/api/ai/conversations', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = loadDatabase();
  if (!Array.isArray(db.aiConversations)) db.aiConversations = [];
  const items = db.aiConversations
    .filter((c) => c.userId === req.user?.sub)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((c) => ({
      id: c.id,
      title: c.title,
      messageCount: c.messages.length,
      lastMessagePreview:
        c.messages.length > 0
          ? c.messages[c.messages.length - 1].content.slice(0, 90)
          : '',
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    }));
  res.json({ items });
});

app.get('/api/ai/conversations/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = loadDatabase();
  if (!Array.isArray(db.aiConversations)) db.aiConversations = [];
  const conv = db.aiConversations.find(
    (c) => c.id === req.params.id && c.userId === req.user?.sub
  );
  if (!conv) {
    res.status(404).json({ error: 'Conversation introuvable.' });
    return;
  }
  res.json({ conversation: conv });
});

app.delete('/api/ai/conversations/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = loadDatabase();
  if (!Array.isArray(db.aiConversations)) db.aiConversations = [];
  const idx = db.aiConversations.findIndex(
    (c) => c.id === req.params.id && c.userId === req.user?.sub
  );
  if (idx === -1) {
    res.status(404).json({ error: 'Conversation introuvable.' });
    return;
  }
  db.aiConversations.splice(idx, 1);
  saveDatabase(db);
  res.json({ ok: true });
});

app.post('/api/ai/chat', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = aiChatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const userId = req.user?.sub;
  const role = req.user?.role || 'employee';
  if (!userId) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }

  const db = loadDatabase();
  if (!Array.isArray(db.aiConversations)) db.aiConversations = [];

  let conv = parsed.data.conversationId
    ? db.aiConversations.find((c) => c.id === parsed.data.conversationId && c.userId === userId)
    : undefined;

  if (parsed.data.conversationId && !conv) {
    res.status(404).json({ error: 'Conversation introuvable.' });
    return;
  }

  const priorHistory = conv ? [...conv.messages] : [];

  try {
    const replyText = await generateAiChatReply(
      db,
      role,
      parsed.data.period,
      priorHistory,
      parsed.data.message
    );

    const now = new Date().toISOString();
    const userMsg = {
      id: generateId('msg'),
      role: 'user' as const,
      content: parsed.data.message,
      createdAt: now,
    };
    const assistantMsg = {
      id: generateId('msg'),
      role: 'assistant' as const,
      content: replyText,
      createdAt: new Date(Date.now() + 1).toISOString(),
    };

    if (!conv) {
      const cleanTitle = parsed.data.message.replace(/\s+/g, ' ').trim();
      conv = {
        id: generateId('aic'),
        userId,
        title: cleanTitle.length > 56 ? `${cleanTitle.slice(0, 56)}…` : cleanTitle,
        messages: [userMsg, assistantMsg],
        createdAt: now,
        updatedAt: now,
      };
      db.aiConversations.unshift(conv);
    } else {
      conv.messages.push(userMsg, assistantMsg);
      conv.updatedAt = now;
    }

    saveDatabase(db);
    res.json({ conversation: conv, reply: assistantMsg });
  } catch (err) {
    if (err instanceof AiServiceError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error('AI chat error:', err);
    res.status(502).json({
      error: "Impossible de générer une réponse IA pour le moment. Veuillez réessayer.",
    });
  }
});

app.post('/api/ai/analyze', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = aiAnalyzeSchema.safeParse(req.body || {});
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  const role = req.user?.role || 'employee';

  try {
    const report = await generateAiDiagnostic(db, role, parsed.data.period);
    res.json({ report });
  } catch (err) {
    if (err instanceof AiServiceError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error('AI analyze error:', err);
    res.status(502).json({
      error: "Impossible de générer le diagnostic IA pour le moment. Veuillez réessayer.",
    });
  }
});

// ---------- STUDIO IA MARKETING (PUBLICATIONS, SEO, CAMPAGNES ADS) ----------

app.get('/api/ai/content', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = loadDatabase();
  if (!Array.isArray(db.contentGenerations)) db.contentGenerations = [];
  const typeFilter = String(req.query.type || '').trim();
  const statusFilter = String(req.query.status || '').trim();
  const clientFilter = String(req.query.clientId || '').trim();
  const q = String(req.query.q || '').trim().toLowerCase();

  let items = [...db.contentGenerations].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  if (typeFilter === 'social' || typeFilter === 'seo' || typeFilter === 'ads') {
    items = items.filter((item) => item.type === typeFilter);
  }
  if (statusFilter === 'Brouillon' || statusFilter === 'Validé' || statusFilter === 'Publié') {
    items = items.filter((item) => item.status === statusFilter);
  }
  if (clientFilter) {
    items = items.filter((item) => item.clientId === clientFilter);
  }
  if (q) {
    items = items.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.clientName.toLowerCase().includes(q) ||
        item.channel.toLowerCase().includes(q) ||
        item.objective.toLowerCase().includes(q) ||
        item.brief.toLowerCase().includes(q)
    );
  }

  res.json({ items });
});

app.get('/api/ai/content/:id', requireAuth, (req, res) => {
  const db = loadDatabase();
  if (!Array.isArray(db.contentGenerations)) db.contentGenerations = [];
  const item = db.contentGenerations.find((c) => c.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Création introuvable.' });
    return;
  }
  res.json({ item });
});

app.post('/api/ai/content/generate', requireAuth, async (req: AuthenticatedRequest, res) => {
  const parsed = marketingGenerateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const userId = req.user?.sub;
  const authorName = req.user?.name || 'Utilisateur';
  if (!userId) {
    res.status(401).json({ error: 'Authentification requise.' });
    return;
  }

  const db = loadDatabase();
  if (!Array.isArray(db.contentGenerations)) db.contentGenerations = [];

  if (parsed.data.clientId && !db.clients.some((c) => c.id === parsed.data.clientId)) {
    res.status(400).json({ error: 'Le client sélectionné est introuvable.' });
    return;
  }

  try {
    const generated = await generateMarketingContent(db, parsed.data);
    const now = new Date().toISOString();
    const record = {
      id: generateId('cnt'),
      userId,
      authorName,
      type: parsed.data.type,
      title: generated.title,
      clientId: parsed.data.clientId,
      clientName: generated.clientName,
      channel: parsed.data.channel,
      objective: parsed.data.objective,
      tone: parsed.data.tone,
      brief: parsed.data.brief,
      status: 'Brouillon' as const,
      output: generated.output,
      createdAt: now,
      updatedAt: now,
    };
    db.contentGenerations.unshift(record);
    saveDatabase(db);
    res.status(201).json({ item: record });
  } catch (err) {
    if (err instanceof AiServiceError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error('AI content generate error:', err);
    res.status(502).json({
      error: 'Impossible de générer le contenu IA pour le moment. Veuillez réessayer.',
    });
  }
});

app.put('/api/ai/content/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const parsed = marketingUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }
  const db = loadDatabase();
  if (!Array.isArray(db.contentGenerations)) db.contentGenerations = [];
  const item = db.contentGenerations.find((c) => c.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Création introuvable.' });
    return;
  }

  const isManager = req.user?.role === 'admin' || req.user?.role === 'manager';
  if (!isManager && item.userId !== req.user?.sub) {
    res.status(403).json({
      error: 'Seul l’auteur, un manager ou un administrateur peut modifier cette création.',
    });
    return;
  }

  if (parsed.data.title !== undefined) item.title = parsed.data.title;
  if (parsed.data.status !== undefined) item.status = parsed.data.status;
  item.updatedAt = new Date().toISOString();
  saveDatabase(db);
  res.json({ item });
});

app.delete('/api/ai/content/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = loadDatabase();
  if (!Array.isArray(db.contentGenerations)) db.contentGenerations = [];
  const idx = db.contentGenerations.findIndex((c) => c.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Création introuvable.' });
    return;
  }

  const target = db.contentGenerations[idx];
  const isManager = req.user?.role === 'admin' || req.user?.role === 'manager';
  if (!isManager && target.userId !== req.user?.sub) {
    res.status(403).json({
      error: 'Seul l’auteur, un manager ou un administrateur peut supprimer cette création.',
    });
    return;
  }

  db.contentGenerations.splice(idx, 1);
  saveDatabase(db);
  res.json({ ok: true });
});

// ---------- SETTINGS ----------

app.get('/api/settings', requireAuth, (_req, res) => {
  const db = loadDatabase();
  res.json({ settings: db.settings });
});

app.put('/api/settings', requireAuth, requireRole('admin'), (req, res) => {
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: formatZodError(parsed.error) });
    return;
  }

  const db = loadDatabase();
  db.settings = {
    ...parsed.data,
    updatedAt: new Date().toISOString(),
  };
  saveDatabase(db);
  res.json({ settings: db.settings });
});

// Unknown API route handler
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Point de terminaison API introuvable.' });
});

// Global error handler (never leaks stack traces or internals)
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    console.error('Server error:', err);
    res.status(500).json({ error: 'Une erreur interne est survenue.' });
  }
);

async function start(): Promise<void> {
  const isProd = process.env.NODE_ENV === 'production';

  if (isProd) {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Expert Digital server listening on http://localhost:${PORT}`);
  });
}

start().catch((error) => {
  console.error('Failed to start server:', error);
  process.exit(1);
});
