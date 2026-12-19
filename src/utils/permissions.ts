import type { UserRole } from '../types';

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Administrateur',
  manager: 'Manager',
  employee: 'Employé',
};

export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  admin: 'Accès complet à tous les modules, aux paramètres de l’agence et à la gestion des utilisateurs.',
  manager: 'Pilotage opérationnel, équipes, clients, facturation, finances et rapports (sans gestion des comptes).',
  employee: 'Accès quotidien au tableau de bord, calendrier, devis, stockage et consultation clients/factures.',
};

export const ROLE_TEXT_COLORS: Record<UserRole, string> = {
  admin: 'text-blue-700 dark:text-blue-400',
  manager: 'text-emerald-700 dark:text-emerald-400',
  employee: 'text-slate-600 dark:text-slate-300',
};

export interface PermissionMatrixRow {
  module: string;
  admin: string;
  manager: string;
  employee: string;
}

export const PERMISSION_MATRIX: PermissionMatrixRow[] = [
  { module: 'Tableau de bord', admin: 'Complet', manager: 'Complet', employee: 'Lecture' },
  { module: 'Clients & Packs', admin: 'Complet', manager: 'Complet', employee: 'Lecture' },
  { module: 'Calendrier', admin: 'Complet', manager: 'Complet', employee: 'Complet' },
  { module: 'Devis', admin: 'Complet', manager: 'Complet', employee: 'Complet' },
  { module: 'Facturation & Paiements', admin: 'Complet', manager: 'Complet', employee: 'Lecture' },
  { module: 'Documents (Stockage)', admin: 'Complet', manager: 'Complet', employee: 'Ajout & lecture' },
  { module: 'Personnels', admin: 'Complet', manager: 'Complet', employee: 'Refusé' },
  { module: 'Finances & Rapports', admin: 'Complet', manager: 'Complet', employee: 'Refusé' },
  { module: 'Assistant IA', admin: 'Complet', manager: 'Complet', employee: 'Périmètre limité' },
  { module: 'Studio IA (Contenus & Ads)', admin: 'Complet', manager: 'Complet', employee: 'Création & ses contenus' },
  { module: 'Paramètres entreprise', admin: 'Complet', manager: 'Lecture', employee: 'Lecture' },
  { module: 'Utilisateurs & rôles', admin: 'Complet', manager: 'Refusé', employee: 'Refusé' },
];

export const ROUTE_ALLOWED_ROLES: Record<string, UserRole[]> = {
  '/': ['admin', 'manager', 'employee'],
  '/personnels': ['admin', 'manager'],
  '/clients': ['admin', 'manager', 'employee'],
  '/calendrier': ['admin', 'manager', 'employee'],
  '/devis': ['admin', 'manager', 'employee'],
  '/facturation': ['admin', 'manager', 'employee'],
  '/paiements': ['admin', 'manager', 'employee'],
  '/finances': ['admin', 'manager'],
  '/documents': ['admin', 'manager', 'employee'],
  '/packs': ['admin', 'manager', 'employee'],
  '/rapports': ['admin', 'manager'],
  '/assistant-ia': ['admin', 'manager', 'employee'],
  '/studio-ia': ['admin', 'manager', 'employee'],
  '/utilisateurs': ['admin'],
  '/parametres': ['admin', 'manager', 'employee'],
};

export function canAccessPath(role: UserRole | undefined, path: string): boolean {
  if (!role) return false;
  const allowed = ROUTE_ALLOWED_ROLES[path];
  if (!allowed) return true;
  return allowed.includes(role);
}

export function isManagerOrAdmin(role: UserRole | undefined): boolean {
  return role === 'admin' || role === 'manager';
}
