import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseState, DocumentCategory, DocumentRecord } from './types.ts';

export const UPLOADS_DIR = path.resolve(process.cwd(), 'data', 'uploads');
export const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

interface AllowedFileSpec {
  ext: string;
  mimes: string[];
  previewable: boolean;
}

const ALLOWED_TYPES: AllowedFileSpec[] = [
  { ext: '.pdf', mimes: ['application/pdf'], previewable: true },
  { ext: '.png', mimes: ['image/png'], previewable: true },
  { ext: '.jpg', mimes: ['image/jpeg'], previewable: true },
  { ext: '.jpeg', mimes: ['image/jpeg'], previewable: true },
  { ext: '.webp', mimes: ['image/webp'], previewable: true },
  { ext: '.txt', mimes: ['text/plain'], previewable: true },
  { ext: '.csv', mimes: ['text/csv', 'application/csv', 'text/plain'], previewable: false },
  { ext: '.doc', mimes: ['application/msword'], previewable: false },
  {
    ext: '.docx',
    mimes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    previewable: false,
  },
  { ext: '.xls', mimes: ['application/vnd.ms-excel'], previewable: false },
  {
    ext: '.xlsx',
    mimes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    previewable: false,
  },
  {
    ext: '.pptx',
    mimes: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
    previewable: false,
  },
  {
    ext: '.zip',
    mimes: ['application/zip', 'application/x-zip-compressed'],
    previewable: false,
  },
];

export function ensureUploadsDir(): void {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

export function resolveSafeUploadPath(storedFileName: string): string | null {
  if (!storedFileName || storedFileName.includes('/') || storedFileName.includes('\\')) {
    return null;
  }
  const baseName = path.basename(storedFileName);
  if (baseName !== storedFileName) return null;
  const resolved = path.resolve(UPLOADS_DIR, baseName);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

export function sanitizeDisplayFileName(rawName: string): string {
  const base = path.basename(rawName.trim());
  const cleaned = base.replace(/[\r\n\0<>:"/\\|?*]+/g, '_').replace(/\s+/g, ' ').trim();
  return cleaned.slice(0, 160) || 'document';
}

export function sanitizeAsciiHeaderFileName(fileName: string): string {
  return fileName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 120) || 'document';
}

export function validateUploadedFileMeta(
  originalFileName: string,
  mimeType: string
): { ok: true; ext: string; canonicalMime: string; previewable: boolean } | { ok: false; error: string } {
  const lowerName = originalFileName.trim().toLowerCase();
  const ext = path.extname(lowerName);
  const normalizedMime = mimeType.trim().toLowerCase().split(';')[0];

  const matchByExt = ALLOWED_TYPES.find((spec) => spec.ext === ext);
  if (!matchByExt) {
    return {
      ok: false,
      error:
        'Format de fichier non autorisé. Formats acceptés : PDF, PNG, JPG, WebP, DOCX, XLSX, PPTX, TXT, CSV, ZIP.',
    };
  }

  // Some browsers send empty or octet-stream MIME for Office/CSV files; allow only if extension is explicitly allowlisted
  if (
    normalizedMime &&
    normalizedMime !== 'application/octet-stream' &&
    !matchByExt.mimes.includes(normalizedMime)
  ) {
    return {
      ok: false,
      error: 'Le type MIME ne correspond pas à l’extension du fichier.',
    };
  }

  return {
    ok: true,
    ext: matchByExt.ext,
    canonicalMime: matchByExt.mimes[0],
    previewable: matchByExt.previewable,
  };
}

export function verifyFileMagicBytes(buffer: Buffer, ext: string): boolean {
  if (buffer.length === 0) return false;
  if (ext === '.pdf') {
    return buffer.length >= 4 && buffer.subarray(0, 4).toString('ascii') === '%PDF';
  }
  if (ext === '.png') {
    return (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (ext === '.webp') {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (ext === '.zip' || ext === '.docx' || ext === '.xlsx' || ext === '.pptx') {
    return buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;
  }
  return true;
}

export function isMimePreviewable(mimeType: string): boolean {
  const normalized = mimeType.toLowerCase();
  return (
    normalized === 'application/pdf' ||
    normalized === 'image/png' ||
    normalized === 'image/jpeg' ||
    normalized === 'image/webp' ||
    normalized === 'text/plain'
  );
}

export function storeUploadedFile(buffer: Buffer, ext: string): string {
  ensureUploadsDir();
  const safeExt = ALLOWED_TYPES.some((s) => s.ext === ext) ? ext : '.bin';
  const storedFileName = `doc-${crypto.randomUUID()}${safeExt}`;
  const targetPath = resolveSafeUploadPath(storedFileName);
  if (!targetPath) {
    throw new Error('Chemin de stockage invalide.');
  }
  fs.writeFileSync(targetPath, buffer);
  return storedFileName;
}

export function deleteStoredFile(storedFileName: string): void {
  const targetPath = resolveSafeUploadPath(storedFileName);
  if (!targetPath) return;
  try {
    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
  } catch {
    // Non-fatal cleanup error
  }
}

function escapePdfText(text: string): string {
  // Convert accented characters cleanly to Latin-1 safe bytes/ASCII fallback for Helvetica Type1
  const ascii = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ');
  return ascii.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export function buildStarterPdfBuffer(title: string, subtitle: string, lines: string[]): Buffer {
  const contentOps: string[] = [];
  // Midnight Navy header rectangle
  contentOps.push('0.043 0.071 0.129 rg 0 742 595 100 re f');
  // Electric Blue accent stripe
  contentOps.push('0.145 0.388 0.922 rg 0 738 595 4 re f');
  // Brand text
  contentOps.push('1 1 1 rg BT /F2 20 Tf 42 798 Td (EXPERT DIGITAL) Tj ET');
  contentOps.push(`0.8 0.85 0.92 rg BT /F1 10 Tf 42 778 Td (${escapePdfText(subtitle)}) Tj ET`);
  // Document title
  contentOps.push(`0.06 0.09 0.16 rg BT /F2 16 Tf 42 695 Td (${escapePdfText(title)}) Tj ET`);
  contentOps.push('0.88 0.91 0.94 RG 1 w 42 683 m 553 683 l S');

  let y = 656;
  contentOps.push('0.2 0.25 0.33 rg');
  for (const line of lines) {
    if (y < 72) break;
    contentOps.push(`BT /F1 11 Tf 42 ${y} Td (${escapePdfText(line)}) Tj ET`);
    y -= 20;
  }

  contentOps.push('0.88 0.91 0.94 RG 0.8 w 42 58 m 553 58 l S');
  contentOps.push(
    '0.45 0.5 0.58 rg BT /F1 8.5 Tf 42 42 Td (Document archive dans l espace de stockage Expert Digital - Paris) Tj ET'
  );

  const streamData = contentOps.join('\n');
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >> endobj\n',
    `4 0 obj << /Length ${Buffer.byteLength(streamData, 'utf8')} >> stream\n${streamData}\nendstream endobj\n`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
    '6 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

export function buildDocumentsPayload(state: DatabaseState) {
  const docs = [...(state.documents || [])].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
  const clientsMap = new Map(state.clients.map((c) => [c.id, c]));
  const quotesMap = new Map((state.quotes || []).map((q) => [q.id, q]));
  const invoicesMap = new Map((state.invoices || []).map((i) => [i.id, i]));

  const items = docs.map((doc) => {
    const client = doc.clientId ? clientsMap.get(doc.clientId) : undefined;
    let linkedEntityLabel = '';
    if (doc.linkedEntityType === 'quote' && doc.linkedEntityId) {
      const q = quotesMap.get(doc.linkedEntityId);
      if (q) linkedEntityLabel = q.quoteNumber;
    } else if (doc.linkedEntityType === 'invoice' && doc.linkedEntityId) {
      const inv = invoicesMap.get(doc.linkedEntityId);
      if (inv) linkedEntityLabel = inv.invoiceNumber;
    }

    return {
      id: doc.id,
      name: doc.name,
      category: doc.category,
      clientId: doc.clientId,
      clientName: client?.companyName || '',
      linkedEntityType: doc.linkedEntityType,
      linkedEntityId: doc.linkedEntityId,
      linkedEntityLabel,
      originalFileName: doc.originalFileName,
      mimeType: doc.mimeType,
      sizeBytes: doc.sizeBytes,
      previewable: isMimePreviewable(doc.mimeType),
      tags: doc.tags,
      notes: doc.notes,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  });

  const categories: Record<DocumentCategory, number> = {
    Contrat: 0,
    Devis: 0,
    Facture: 0,
    'Fichier client': 0,
  };
  let totalBytes = 0;
  for (const item of items) {
    categories[item.category] = (categories[item.category] || 0) + 1;
    totalBytes += item.sizeBytes;
  }

  const clientFolders = state.clients.map((client) => {
    const clientDocs = items.filter((d) => d.clientId === client.id);
    const clientQuotes = (state.quotes || []).filter((q) => q.clientId === client.id);
    const clientInvoices = (state.invoices || []).filter((inv) => inv.clientId === client.id);
    return {
      clientId: client.id,
      companyName: client.companyName,
      contactName: client.contactName,
      status: client.status,
      filesCount: clientDocs.length,
      totalBytes: clientDocs.reduce((sum, d) => sum + d.sizeBytes, 0),
      quotesCount: clientQuotes.length,
      invoicesCount: clientInvoices.length,
      lastUpdated:
        clientDocs[0]?.updatedAt ||
        clientInvoices[0]?.updatedAt ||
        clientQuotes[0]?.updatedAt ||
        client.updatedAt,
    };
  }).sort((a, b) => b.filesCount - a.filesCount || a.companyName.localeCompare(b.companyName));

  return {
    items,
    summary: {
      totalFiles: items.length,
      totalBytes,
      quotaBytes: 250 * 1024 * 1024, // 250 MB agency storage indicator
      categories,
    },
    clientFolders,
  };
}
