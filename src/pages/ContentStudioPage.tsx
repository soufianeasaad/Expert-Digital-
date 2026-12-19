import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AlertTriangle,
  Check,
  Copy,
  Eye,
  FileDown,
  Globe,
  Library,
  Loader2,
  Megaphone,
  Search,
  Share2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { AiMarkdown } from '../components/AiMarkdown';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../services/api';
import type {
  AdsContentOutput,
  Client,
  ContentGenerationItem,
  MarketingContentStatus,
  MarketingContentType,
  SeoContentOutput,
  SocialContentOutput,
} from '../types';
import { formatDateFr } from '../utils/format';
import { isManagerOrAdmin } from '../utils/permissions';

const TYPE_META: Record<
  MarketingContentType,
  { label: string; short: string; description: string; icon: typeof Share2; color: string }
> = {
  social: {
    label: 'Publications sociales',
    short: 'Social',
    description: 'Accroches, légendes, CTA, hashtags et idées visuelles.',
    icon: Share2,
    color: 'text-blue-600 dark:text-blue-400',
  },
  seo: {
    label: 'Contenus SEO',
    short: 'SEO',
    description: 'Articles structurés, balises Title/Meta, mots-clés et FAQ.',
    icon: Globe,
    color: 'text-emerald-600 dark:text-emerald-400',
  },
  ads: {
    label: 'Campagnes publicitaires',
    short: 'Ads',
    description: 'Annonces, ciblage, répartition du budget et KPI cibles.',
    icon: Megaphone,
    color: 'text-amber-600 dark:text-amber-400',
  },
};

const CHANNELS_BY_TYPE: Record<MarketingContentType, string[]> = {
  social: ['Instagram', 'LinkedIn', 'Facebook', 'TikTok'],
  seo: ['Article de blog', 'Page service', 'Fiche produit', 'Page locale', 'Meta & balises'],
  ads: ['Google Ads Search', 'Meta Ads (FB/IG)', 'LinkedIn Ads', 'TikTok Ads'],
};

const OBJECTIVES_BY_TYPE: Record<MarketingContentType, string[]> = {
  social: ['Notoriété', 'Engagement', 'Trafic vers le site', 'Conversion', 'Lancement produit'],
  seo: ['Trafic organique', 'Acquisition de leads', 'Autorité éditoriale', 'Conversion locale'],
  ads: ['Acquisition de leads', 'Ventes e-commerce', 'Trafic qualifié', 'Notoriété', 'Remarketing'],
};

const TONES = ['Professionnel', 'Dynamique', 'Inspirant', 'Pédagogique', 'Audacieux'];

function formatStatusTextColor(status: MarketingContentStatus): string {
  if (status === 'Publié') return 'text-emerald-700 dark:text-emerald-400';
  if (status === 'Validé') return 'text-blue-700 dark:text-blue-400';
  return 'text-slate-500 dark:text-slate-400';
}

function buildPlainTextForCopy(item: ContentGenerationItem): string {
  const header = `${item.title}\n${TYPE_META[item.type].label} · ${item.channel}${item.clientName ? ` · Client : ${item.clientName}` : ''}\n`;
  if (item.output.kind === 'social') {
    return (
      header +
      '\n' +
      item.output.variants
        .map(
          (v, idx) =>
            `--- Variante ${idx + 1} ---\nAccroche : ${v.hook}\n\n${v.caption}\n\nCTA : ${v.cta}\n${v.hashtags.join(' ')}\nIdée visuel : ${v.visualIdea}\nMeilleur horaire : ${v.bestPostingTime}`
        )
        .join('\n\n')
    );
  }
  if (item.output.kind === 'seo') {
    return (
      header +
      `\nTitle : ${item.output.seoTitle}\nMeta : ${item.output.metaDescription}\nSlug : /${item.output.slug}\nMots-clés : ${item.output.targetKeywords.join(', ')}\n\n${item.output.articleMarkdown}\n\nFAQ :\n` +
      item.output.faqItems.map((f) => `Q : ${f.question}\nR : ${f.answer}`).join('\n\n')
    );
  }
  return (
    header +
    `\nCampagne : ${item.output.campaignName}\nStratégie : ${item.output.strategySummary}\n\nAudiences :\n- ${item.output.audiences.join('\n- ')}\n\nAnnonces :\n` +
    item.output.adCopies
      .map((a, i) => `${i + 1}. ${a.headline} | ${a.headline2}\n${a.description}\nCTA : ${a.cta}`)
      .join('\n\n') +
    `\n\nMots-clés : ${item.output.keywords.join(', ')}`
  );
}

function exportContentToPdf(item: ContentGenerationItem, companyName: string): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.setFillColor(11, 18, 33);
  doc.rect(0, 0, 210, 30, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text(`${companyName} — ${TYPE_META[item.type].label}`, 14, 13);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(203, 213, 225);
  doc.text(
    `${item.channel}${item.clientName ? ` · Client : ${item.clientName}` : ''} · Statut : ${item.status} · ${formatDateFr(item.createdAt)}`,
    14,
    22
  );

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  const titleLines = doc.splitTextToSize(item.title, 182);
  doc.text(titleLines, 14, 41);
  let y = 44 + titleLines.length * 5.2;

  if (item.output.kind === 'social') {
    autoTable(doc, {
      startY: y,
      head: [['#', 'Accroche & Texte', 'CTA & Hashtags', 'Visuel & Horaire']],
      body: item.output.variants.map((v, idx) => [
        String(idx + 1),
        `${v.hook}\n\n${v.caption}`,
        `${v.cta}\n\n${v.hashtags.join(' ')}`,
        `${v.visualIdea}\n\n${v.bestPostingTime}`,
      ]),
      theme: 'grid',
      headStyles: { fillColor: [37, 99, 235], textColor: 255, fontSize: 8.5 },
      bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
      columnStyles: { 0: { cellWidth: 8 }, 1: { cellWidth: 82 }, 2: { cellWidth: 46 }, 3: { cellWidth: 46 } },
      margin: { left: 14, right: 14 },
    });
  } else if (item.output.kind === 'seo') {
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    const metaLines = doc.splitTextToSize(
      `Title : ${item.output.seoTitle}\nMeta : ${item.output.metaDescription}\nSlug : /${item.output.slug}\nMots-clés : ${item.output.targetKeywords.join(', ')}`,
      182
    );
    doc.text(metaLines, 14, y);
    y += metaLines.length * 4.5 + 4;

    const cleanBody = item.output.articleMarkdown.replace(/[#*`]/g, '');
    autoTable(doc, {
      startY: y,
      head: [['Contenu SEO']],
      body: [[cleanBody]],
      theme: 'plain',
      headStyles: { fillColor: [16, 185, 129], textColor: 255, fontSize: 9 },
      bodyStyles: { fontSize: 8.4, textColor: [30, 41, 59] },
      margin: { left: 14, right: 14 },
    });

    if (item.output.faqItems.length > 0) {
      const nextY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5;
      autoTable(doc, {
        startY: nextY,
        head: [['Question FAQ', 'Réponse']],
        body: item.output.faqItems.map((f) => [f.question, f.answer]),
        theme: 'grid',
        headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5 },
        bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
        margin: { left: 14, right: 14 },
      });
    }
  } else {
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    const stratLines = doc.splitTextToSize(item.output.strategySummary, 182);
    doc.text(stratLines, 14, y);
    y += stratLines.length * 4.5 + 4;

    autoTable(doc, {
      startY: y,
      head: [['Titre 1', 'Titre 2', 'Description', 'CTA']],
      body: item.output.adCopies.map((a) => [a.headline, a.headline2, a.description, a.cta]),
      theme: 'grid',
      headStyles: { fillColor: [37, 99, 235], textColor: 255, fontSize: 8.5 },
      bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
      margin: { left: 14, right: 14 },
    });

    const nextY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5;
    autoTable(doc, {
      startY: nextY,
      head: [['Segment budget', '%', 'Justification']],
      body: item.output.budgetSplit.map((b) => [b.segment, `${b.percentage}%`, b.rationale]),
      theme: 'striped',
      headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5 },
      bodyStyles: { fontSize: 8, textColor: [30, 41, 59] },
      margin: { left: 14, right: 14 },
    });
  }

  doc.save(`studio-ia-${item.type}-${new Date().toISOString().slice(0, 10)}.pdf`);
}

function ContentPreview({
  item,
  canEdit,
  onStatusChange,
  onCopy,
  onExportPdf,
  copiedKey,
}: {
  item: ContentGenerationItem;
  canEdit: boolean;
  onStatusChange: (status: MarketingContentStatus) => void;
  onCopy: (text: string, key: string) => void;
  onExportPdf: () => void;
  copiedKey: string | null;
}) {
  const Icon = TYPE_META[item.type].icon;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-start sm:justify-between dark:border-slate-800">
        <div className="min-w-0">
          <div className={`flex items-center gap-1.5 text-xs font-semibold ${TYPE_META[item.type].color}`}>
            <Icon className="h-3.5 w-3.5" />
            <span>
              {TYPE_META[item.type].label} · {item.channel}
            </span>
          </div>
          <h3 className="mt-1 text-base font-bold text-slate-900 dark:text-white">
            {item.title}
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {item.clientName ? `${item.clientName} · ` : 'Expert Digital · '}
            {item.objective} · {formatDateFr(item.createdAt)}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <select
            value={item.status}
            disabled={!canEdit}
            onChange={(e) => onStatusChange(e.target.value as MarketingContentStatus)}
            aria-label="Statut de la création"
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="Brouillon">Brouillon</option>
            <option value="Validé">Validé</option>
            <option value="Publié">Publié</option>
          </select>
          <button
            type="button"
            onClick={() => onCopy(buildPlainTextForCopy(item), `full-${item.id}`)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {copiedKey === `full-${item.id}` ? (
              <Check className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copiedKey === `full-${item.id}` ? 'Copié' : 'Tout copier'}</span>
          </button>
          <button
            type="button"
            onClick={onExportPdf}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0B1221] px-3 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8]"
          >
            <FileDown className="h-3.5 w-3.5" />
            <span>PDF</span>
          </button>
        </div>
      </div>

      {/* Body */}
      {item.output.kind === 'social' && (
        <SocialOutputView
          output={item.output}
          copiedKey={copiedKey}
          onCopy={onCopy}
        />
      )}
      {item.output.kind === 'seo' && (
        <SeoOutputView
          output={item.output}
          copiedKey={copiedKey}
          onCopy={onCopy}
        />
      )}
      {item.output.kind === 'ads' && <AdsOutputView output={item.output} />}
    </div>
  );
}

function SocialOutputView({
  output,
  copiedKey,
  onCopy,
}: {
  output: SocialContentOutput;
  copiedKey: string | null;
  onCopy: (text: string, key: string) => void;
}) {
  return (
    <div className="space-y-4">
      {output.variants.map((v, idx) => {
        const textToCopy = `${v.hook}\n\n${v.caption}\n\n${v.cta}\n\n${v.hashtags.join(' ')}`;
        const key = `var-${idx}`;
        return (
          <div
            key={idx}
            className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-800/40"
          >
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                Variante {idx + 1} · {output.platform}
              </span>
              <button
                type="button"
                onClick={() => onCopy(textToCopy, key)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
              >
                {copiedKey === key ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-500" />
                    <span>Copié</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>Copier le post</span>
                  </>
                )}
              </button>
            </div>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">{v.hook}</p>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-700 dark:text-slate-200">
              {v.caption}
            </p>
            <p className="mt-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
              CTA : {v.cta}
            </p>
            <p className="mt-2 text-xs text-blue-600 dark:text-blue-400">
              {v.hashtags.join(' ')}
            </p>
            <div className="mt-3 grid grid-cols-1 gap-2 border-t border-slate-200/70 pt-3 text-xs text-slate-600 sm:grid-cols-2 dark:border-slate-700/70 dark:text-slate-400">
              <p>
                <span className="font-semibold text-slate-700 dark:text-slate-300">Idée visuel : </span>
                {v.visualIdea}
              </p>
              <p>
                <span className="font-semibold text-slate-700 dark:text-slate-300">Horaire conseillé : </span>
                {v.bestPostingTime}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function SeoOutputView({
  output,
  copiedKey,
  onCopy,
}: {
  output: SeoContentOutput;
  copiedKey: string | null;
  onCopy: (text: string, key: string) => void;
}) {
  return (
    <div className="space-y-5">
      {/* SERP Preview */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
          Aperçu résultat Google (SERP)
        </p>
        <p className="text-xs text-emerald-700 dark:text-emerald-400">
          /{output.slug}
        </p>
        <p className="mt-0.5 text-base font-semibold text-blue-700 dark:text-blue-400">
          {output.seoTitle}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          {output.metaDescription}
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] tabular-nums text-slate-400">
          <span>Title : {output.seoTitle.length} car.</span>
          <span>Meta : {output.metaDescription.length} car.</span>
        </div>
      </div>

      {/* Target keywords */}
      <div>
        <p className="mb-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
          Mots-clés ciblés
        </p>
        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
          {output.targetKeywords.join(' · ')}
        </p>
      </div>

      {/* Article */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2 dark:border-slate-800">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Contenu structuré
          </span>
          <button
            type="button"
            onClick={() => onCopy(output.articleMarkdown, 'seo-md')}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
          >
            {copiedKey === 'seo-md' ? (
              <Check className="h-3 w-3 text-emerald-500" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            <span>{copiedKey === 'seo-md' ? 'Copié' : 'Copier Markdown'}</span>
          </button>
        </div>
        <AiMarkdown content={output.articleMarkdown} />
      </div>

      {/* FAQ & Internal links */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-800/40">
          <h4 className="mb-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
            FAQ optimisée (Snippets)
          </h4>
          <div className="space-y-3">
            {output.faqItems.map((f, idx) => (
              <div key={idx}>
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  {f.question}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {f.answer}
                </p>
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-800/40">
          <h4 className="mb-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
            Idées de maillage interne
          </h4>
          <ul className="space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            {output.internalLinkIdeas.map((idea, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                <span>{idea}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function AdsOutputView({ output }: { output: AdsContentOutput }) {
  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
        <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
          {output.campaignName}
        </p>
        <p className="mt-1.5 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
          {output.strategySummary}
        </p>
      </div>

      {/* KPI targets */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {output.targetKpis.map((kpi, idx) => (
          <div
            key={idx}
            className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
          >
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {kpi.metric}
            </p>
            <p className="mt-1 text-sm font-bold tabular-nums text-slate-900 dark:text-white">
              {kpi.target}
            </p>
          </div>
        ))}
      </div>

      {/* Ad copies */}
      <div>
        <h4 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          Variantes d’annonces
        </h4>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {output.adCopies.map((ad, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
            >
              <p className="text-[11px] font-medium text-slate-400">Annonce {idx + 1}</p>
              <p className="mt-1 text-sm font-bold text-blue-700 dark:text-blue-400">
                {ad.headline}
              </p>
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {ad.headline2}
              </p>
              <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {ad.description}
              </p>
              <p className="mt-2.5 text-xs font-semibold text-slate-900 dark:text-white">
                CTA : {ad.cta}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Budget split + Audiences */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-800/40">
          <h4 className="mb-3 text-xs font-semibold text-slate-800 dark:text-slate-100">
            Répartition du budget
          </h4>
          <div className="space-y-3">
            {output.budgetSplit.map((seg, idx) => (
              <div key={idx}>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                    {seg.segment}
                  </span>
                  <span className="tabular-nums font-bold text-blue-600 dark:text-blue-400">
                    {seg.percentage}%
                  </span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                  <div
                    className="h-full rounded-full bg-[#2563EB]"
                    style={{ width: `${Math.max(0, Math.min(100, seg.percentage))}%` }}
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {seg.rationale}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-800/40">
          <div>
            <h4 className="mb-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
              Audiences recommandées
            </h4>
            <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
              {output.audiences.map((aud, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                  <span>{aud}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="border-t border-slate-200/70 pt-3 dark:border-slate-700/70">
            <h4 className="mb-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
              Mots-clés / signaux cibles
            </h4>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {output.keywords.join(' · ')}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ContentStudioPage() {
  const { user, settings } = useAuth();
  const { showToast } = useToast();
  const isManager = isManagerOrAdmin(user?.role);

  const [tab, setTab] = useState<'create' | 'library'>('create');
  const [clients, setClients] = useState<Client[]>([]);
  const [library, setLibrary] = useState<ContentGenerationItem[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(true);

  // Generator form state
  const [type, setType] = useState<MarketingContentType>('social');
  const [clientId, setClientId] = useState('');
  const [channel, setChannel] = useState(CHANNELS_BY_TYPE.social[0]);
  const [objective, setObjective] = useState(OBJECTIVES_BY_TYPE.social[0]);
  const [tone, setTone] = useState(TONES[0]);
  const [brief, setBrief] = useState('');
  const [primaryKeyword, setPrimaryKeyword] = useState('');
  const [secondaryKeywords, setSecondaryKeywords] = useState('');
  const [targetAudience, setTargetAudience] = useState('');
  const [wordCount, setWordCount] = useState<'court' | 'standard' | 'complet'>('standard');
  const [variantsCount, setVariantsCount] = useState(3);
  const [monthlyBudget, setMonthlyBudget] = useState('');
  const [offer, setOffer] = useState('');

  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [activeItem, setActiveItem] = useState<ContentGenerationItem | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Library filters
  const [libSearch, setLibSearch] = useState('');
  const [libType, setLibType] = useState<'all' | MarketingContentType>('all');
  const [libStatus, setLibStatus] = useState<'all' | MarketingContentStatus>('all');
  const [libClient, setLibClient] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ContentGenerationItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoadingLibrary(true);
    try {
      const [clientsRes, contentRes] = await Promise.all([
        api.getClients(),
        api.getMarketingContents(),
      ]);
      setClients(clientsRes.items);
      setLibrary(contentRes.items);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erreur de chargement du studio IA.',
        'error'
      );
    } finally {
      setLoadingLibrary(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleTypeChange = (nextType: MarketingContentType) => {
    setType(nextType);
    setChannel(CHANNELS_BY_TYPE[nextType][0]);
    setObjective(OBJECTIVES_BY_TYPE[nextType][0]);
    setGenError(null);
  };

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    if (brief.trim().length < 5) {
      setGenError('Décrivez votre sujet ou brief en quelques mots (min. 5 caractères).');
      return;
    }
    setGenError(null);
    setGenerating(true);
    try {
      const res = await api.generateMarketingContent({
        type,
        clientId,
        channel,
        objective,
        tone,
        brief: brief.trim(),
        primaryKeyword: primaryKeyword.trim(),
        secondaryKeywords: secondaryKeywords.trim(),
        targetAudience: targetAudience.trim(),
        wordCount,
        variantsCount,
        monthlyBudget: monthlyBudget ? Number(monthlyBudget) : 0,
        offer: offer.trim(),
      });
      setActiveItem(res.item);
      setLibrary((prev) => [res.item, ...prev]);
      showToast('Contenu généré et enregistré dans la bibliothèque.', 'success');
    } catch (err) {
      setGenError(
        err instanceof Error ? err.message : 'Impossible de générer le contenu IA.'
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      showToast('Copie impossible.', 'error');
    }
  };

  const handleStatusChange = async (item: ContentGenerationItem, nextStatus: MarketingContentStatus) => {
    try {
      const res = await api.updateMarketingContent(item.id, { status: nextStatus });
      setLibrary((prev) => prev.map((it) => (it.id === res.item.id ? res.item : it)));
      if (activeItem?.id === res.item.id) {
        setActiveItem(res.item);
      }
      showToast(`Statut mis à jour : ${nextStatus}.`, 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Impossible de modifier le statut.',
        'error'
      );
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteMarketingContent(deleteTarget.id);
      setLibrary((prev) => prev.filter((it) => it.id !== deleteTarget.id));
      if (activeItem?.id === deleteTarget.id) {
        setActiveItem(null);
      }
      showToast('Création supprimée.', 'success');
      setDeleteTarget(null);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Impossible de supprimer cette création.',
        'error'
      );
    } finally {
      setDeleting(false);
    }
  };

  const filteredLibrary = useMemo(() => {
    const q = libSearch.trim().toLowerCase();
    return library.filter((item) => {
      if (libType !== 'all' && item.type !== libType) return false;
      if (libStatus !== 'all' && item.status !== libStatus) return false;
      if (libClient && item.clientId !== libClient) return false;
      if (q) {
        return (
          item.title.toLowerCase().includes(q) ||
          item.clientName.toLowerCase().includes(q) ||
          item.channel.toLowerCase().includes(q) ||
          item.brief.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [library, libSearch, libType, libStatus, libClient]);

  const canModify = (item: ContentGenerationItem) => isManager || item.userId === user?.id;

  return (
    <div className="space-y-5">
      {/* Top Tabs */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900">
        <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setTab('create')}
            className={`inline-flex items-center gap-2 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
              tab === 'create'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Créer avec l’IA</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('library')}
            className={`inline-flex items-center gap-2 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
              tab === 'library'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Library className="h-3.5 w-3.5" />
            <span>Bibliothèque ({library.length})</span>
          </button>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          Toutes vos créations sont sauvegardées et associables à vos clients.
        </p>
      </div>

      {tab === 'create' ? (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          {/* Left: Form */}
          <form
            onSubmit={(e) => void handleGenerate(e)}
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 xl:col-span-5 dark:border-slate-800 dark:bg-slate-900"
          >
            {/* Mode cards */}
            <div className="grid grid-cols-3 gap-2">
              {(['social', 'seo', 'ads'] as MarketingContentType[]).map((t) => {
                const meta = TYPE_META[t];
                const Icon = meta.icon;
                const active = type === t;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => handleTypeChange(t)}
                    className={`flex flex-col items-start gap-1.5 rounded-lg border p-3 text-left transition-colors ${
                      active
                        ? 'border-[#2563EB] bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/40'
                        : 'border-slate-200 bg-slate-50/60 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className={`h-4 w-4 ${active ? 'text-[#2563EB] dark:text-blue-400' : 'text-slate-500'}`} />
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      {meta.short}
                    </span>
                  </button>
                );
              })}
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              {TYPE_META[type].description}
            </p>

            {genError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{genError}</span>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Client associé (optionnel)
              </label>
              <select
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="">{settings?.companyName || 'Expert Digital'} (communication interne)</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.companyName} — {c.industry}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {type === 'seo' ? 'Format SEO' : 'Canal'}
                </label>
                <select
                  value={channel}
                  onChange={(e) => setChannel(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  {CHANNELS_BY_TYPE[type].map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Objectif
                </label>
                <select
                  value={objective}
                  onChange={(e) => setObjective(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  {OBJECTIVES_BY_TYPE[type].map((obj) => (
                    <option key={obj} value={obj}>
                      {obj}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Ton rédactionnel
                </label>
                <select
                  value={tone}
                  onChange={(e) => setTone(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  {TONES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              {type === 'social' && (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Nombre de variantes
                  </label>
                  <select
                    value={variantsCount}
                    onChange={(e) => setVariantsCount(Number(e.target.value))}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value={1}>1 publication</option>
                    <option value={2}>2 variantes</option>
                    <option value={3}>3 variantes</option>
                  </select>
                </div>
              )}

              {type === 'seo' && (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Longueur visée
                  </label>
                  <select
                    value={wordCount}
                    onChange={(e) => setWordCount(e.target.value as 'court' | 'standard' | 'complet')}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="court">Court (~450 mots)</option>
                    <option value="standard">Standard (~800 mots)</option>
                    <option value="complet">Complet (~1 200 mots)</option>
                  </select>
                </div>
              )}

              {type === 'ads' && (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Budget mensuel (€)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="50"
                    value={monthlyBudget}
                    onChange={(e) => setMonthlyBudget(e.target.value)}
                    placeholder="Ex : 2500"
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
              )}
            </div>

            {type === 'seo' && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Mot-clé principal
                  </label>
                  <input
                    type="text"
                    value={primaryKeyword}
                    onChange={(e) => setPrimaryKeyword(e.target.value)}
                    placeholder="Ex : agence SEO Paris"
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Mots-clés secondaires
                  </label>
                  <input
                    type="text"
                    value={secondaryKeywords}
                    onChange={(e) => setSecondaryKeywords(e.target.value)}
                    placeholder="audit SEO, netlinking..."
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Audience cible
              </label>
              <input
                type="text"
                value={targetAudience}
                onChange={(e) => setTargetAudience(e.target.value)}
                placeholder="Ex : Dirigeants PME, responsables marketing e-commerce..."
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            {type !== 'seo' && (
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Offre / message clé
                </label>
                <input
                  type="text"
                  value={offer}
                  onChange={(e) => setOffer(e.target.value)}
                  placeholder="Ex : Audit gratuit de 30 min, -20% lancement..."
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Brief / sujet à développer *
              </label>
              <textarea
                rows={4}
                required
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                placeholder={
                  type === 'social'
                    ? 'Ex : Annoncer la refonte e-commerce réalisée pour notre client et les résultats de conversion.'
                    : type === 'seo'
                      ? 'Ex : Expliquer comment améliorer le référencement naturel local en 5 étapes concrètes.'
                      : 'Ex : Lancer une campagne de génération de leads B2B pour notre pack SEO/SEA.'
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <button
              type="submit"
              disabled={generating}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-60"
            >
              {generating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Génération en cours...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>Générer {type === 'social' ? 'les publications' : type === 'seo' ? 'le contenu SEO' : 'la campagne'}</span>
                </>
              )}
            </button>
          </form>

          {/* Right: Output Preview */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 xl:col-span-7 dark:border-slate-800 dark:bg-slate-900">
            {generating ? (
              <div className="flex h-full min-h-[420px] flex-col items-center justify-center text-center">
                <Loader2 className="h-8 w-8 animate-spin text-[#2563EB]" />
                <p className="mt-3 text-sm font-semibold text-slate-800 dark:text-white">
                  Rédaction IA en cours...
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Le livrable est adapté au client sélectionné et enregistré automatiquement.
                </p>
              </div>
            ) : activeItem ? (
              <ContentPreview
                item={activeItem}
                canEdit={canModify(activeItem)}
                onStatusChange={(nextStatus) => void handleStatusChange(activeItem, nextStatus)}
                onCopy={(text, key) => void handleCopy(text, key)}
                onExportPdf={() => {
                  exportContentToPdf(activeItem, settings?.companyName || 'Expert Digital');
                  showToast('Export PDF téléchargé.', 'success');
                }}
                copiedKey={copiedKey}
              />
            ) : (
              <div className="flex h-full min-h-[420px] flex-col items-center justify-center text-center">
                <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-[#2563EB] dark:bg-blue-950/60 dark:text-blue-400">
                  <Sparkles className="h-6 w-6" />
                </div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Votre espace de création IA
                </h2>
                <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  Choisissez un type de contenu (Réseaux sociaux, SEO ou Publicité), associez
                  éventuellement un client existant et lancez la génération pour obtenir un
                  livrable prêt à publier.
                </p>
              </div>
            )}
          </section>
        </div>
      ) : (
        /* Library View */
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-100 p-4 sm:p-5 dark:border-slate-800">
            <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={libSearch}
                onChange={(e) => setLibSearch(e.target.value)}
                placeholder="Rechercher titre, client, canal..."
                className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pr-3 pl-9 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <select
              value={libType}
              onChange={(e) => setLibType(e.target.value as 'all' | MarketingContentType)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">Tous les formats</option>
              <option value="social">Social</option>
              <option value="seo">SEO</option>
              <option value="ads">Ads</option>
            </select>

            <select
              value={libStatus}
              onChange={(e) => setLibStatus(e.target.value as 'all' | MarketingContentStatus)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">Tous les statuts</option>
              <option value="Brouillon">Brouillon</option>
              <option value="Validé">Validé</option>
              <option value="Publié">Publié</option>
            </select>

            <select
              value={libClient}
              onChange={(e) => setLibClient(e.target.value)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="">Tous les clients</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.companyName}
                </option>
              ))}
            </select>
          </div>

          {loadingLibrary ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="h-6 w-6 animate-spin text-[#2563EB]" />
            </div>
          ) : filteredLibrary.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                Aucune création enregistrée.
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Lancez une première génération dans l’onglet « Créer avec l’IA ».
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                    <th className="px-5 py-3">Création</th>
                    <th className="px-4 py-3">Format</th>
                    <th className="px-4 py-3">Client</th>
                    <th className="px-4 py-3">Statut</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredLibrary.map((item) => {
                    const meta = TYPE_META[item.type];
                    const Icon = meta.icon;
                    const editable = canModify(item);
                    return (
                      <tr
                        key={item.id}
                        className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                      >
                        <td className="px-5 py-3.5">
                          <p className="max-w-xs truncate font-semibold text-slate-900 dark:text-white">
                            {item.title}
                          </p>
                          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                            {item.channel} · par {item.authorName}
                          </p>
                        </td>
                        <td className="px-4 py-3.5">
                          <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${meta.color}`}>
                            <Icon className="h-3.5 w-3.5" />
                            <span>{meta.short}</span>
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                          {item.clientName || 'Expert Digital'}
                        </td>
                        <td className="px-4 py-3.5">
                          {editable ? (
                            <select
                              value={item.status}
                              onChange={(e) =>
                                void handleStatusChange(item, e.target.value as MarketingContentStatus)
                              }
                              aria-label={`Statut de ${item.title}`}
                              className={`rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800 ${formatStatusTextColor(item.status)}`}
                            >
                              <option value="Brouillon">Brouillon</option>
                              <option value="Validé">Validé</option>
                              <option value="Publié">Publié</option>
                            </select>
                          ) : (
                            <span className={`text-xs font-semibold ${formatStatusTextColor(item.status)}`}>
                              {item.status}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-xs tabular-nums text-slate-500 dark:text-slate-400">
                          {formatDateFr(item.createdAt)}
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setActiveItem(item);
                                setTab('create');
                              }}
                              title="Ouvrir"
                              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                            >
                              <Eye className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                exportContentToPdf(item, settings?.companyName || 'Expert Digital');
                                showToast('Export PDF téléchargé.', 'success');
                              }}
                              title="Exporter en PDF"
                              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-blue-400"
                            >
                              <FileDown className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              disabled={!editable}
                              onClick={() => setDeleteTarget(item)}
                              title={
                                editable
                                  ? 'Supprimer'
                                  : 'Seul l’auteur ou un manager peut supprimer'
                              }
                              className="rounded-md p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-35 dark:text-slate-400 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Supprimer cette création ?"
        description={
          deleteTarget
            ? `« ${deleteTarget.title} » sera définitivement supprimé de la bibliothèque.`
            : ''
        }
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
