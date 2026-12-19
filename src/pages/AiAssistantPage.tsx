import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AlertTriangle,
  ArrowUp,
  Check,
  CheckCircle2,
  Copy,
  Database,
  FileDown,
  Loader2,
  MessageSquare,
  Plus,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { AiMarkdown } from '../components/AiMarkdown';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api } from '../services/api';
import type {
  AiConversationSummary,
  AiDiagnosticReport,
  AiMessage,
  AiOverviewResponse,
  AiPeriod,
} from '../types';
import { formatCurrency, formatDateFr } from '../utils/format';
import { isManagerOrAdmin } from '../utils/permissions';

const PERIOD_OPTIONS: { value: AiPeriod; label: string }[] = [
  { value: 'month', label: 'Ce mois' },
  { value: '3months', label: '3 derniers mois' },
  { value: 'year', label: 'Cette année' },
];

const ADMIN_PROMPTS = [
  'Analyse la rentabilité et les marges de l’agence sur la période.',
  'Quelles factures sont en retard ou partiellement payées ?',
  'Compare la performance commerciale des 4 packs de services.',
  'Quels contrats clients arrivent à échéance prochainement ?',
  'Propose un plan prioritaire pour augmenter le chiffre d’affaires.',
];

const EMPLOYEE_PROMPTS = [
  'Quels devis sont encore ouverts ou en attente de validation ?',
  'Résume les rendez-vous et échéances des 30 prochains jours.',
  'Quelles factures clients présentent un solde restant à suivre ?',
  'Compare le nombre de clients actifs sur chacun des 4 packs.',
];

function healthColorClasses(label: AiDiagnosticReport['healthLabel']): string {
  if (label === 'Excellente') return 'text-emerald-600 dark:text-emerald-400';
  if (label === 'Solide') return 'text-blue-600 dark:text-blue-400';
  if (label === 'À surveiller') return 'text-amber-600 dark:text-amber-400';
  return 'text-rose-600 dark:text-rose-400';
}

function healthStrokeColor(label: AiDiagnosticReport['healthLabel']): string {
  if (label === 'Excellente') return '#10B981';
  if (label === 'Solide') return '#2563EB';
  if (label === 'À surveiller') return '#F59E0B';
  return '#E11D48';
}

function priorityTextColor(priority: 'Haute' | 'Moyenne' | 'Basse'): string {
  if (priority === 'Haute') return 'text-rose-600 dark:text-rose-400';
  if (priority === 'Moyenne') return 'text-amber-600 dark:text-amber-400';
  return 'text-slate-500 dark:text-slate-400';
}

export function AiAssistantPage() {
  const { user, settings } = useAuth();
  const { showToast } = useToast();
  const canSeeConfidential = isManagerOrAdmin(user?.role);

  const [mode, setMode] = useState<'chat' | 'diagnostic'>('chat');
  const [period, setPeriod] = useState<AiPeriod>('year');
  const [overview, setOverview] = useState<AiOverviewResponse | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);

  // Conversations & chat state
  const [conversations, setConversations] = useState<AiConversationSummary[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string>('');
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Delete conversation confirmation
  const [deleteTarget, setDeleteTarget] = useState<AiConversationSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Executive diagnostic state
  const [diagnostic, setDiagnostic] = useState<AiDiagnosticReport | null>(null);
  const [runningDiagnostic, setRunningDiagnostic] = useState(false);
  const [diagnosticError, setDiagnosticError] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  const loadOverview = useCallback(async (targetPeriod: AiPeriod) => {
    setLoadingOverview(true);
    try {
      const data = await api.getAiOverview(targetPeriod);
      setOverview(data);
    } catch {
      // non-blocking
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  const loadConversations = useCallback(async () => {
    try {
      const res = await api.getAiConversations();
      setConversations(res.items);
    } catch {
      // non-blocking
    }
  }, []);

  useEffect(() => {
    void loadOverview(period);
  }, [period, loadOverview]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (mode === 'chat') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, sending, mode]);

  const handleSelectConversation = async (id: string) => {
    setMode('chat');
    setActiveConversationId(id);
    setChatError(null);
    setLoadingMessages(true);
    try {
      const res = await api.getAiConversation(id);
      setMessages(res.conversation.messages);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Impossible d’ouvrir la conversation.',
        'error'
      );
      setActiveConversationId('');
      setMessages([]);
    } finally {
      setLoadingMessages(false);
    }
  };

  const handleNewConversation = () => {
    setMode('chat');
    setActiveConversationId('');
    setMessages([]);
    setChatError(null);
    setDraft('');
  };

  const sendMessage = async (rawText: string) => {
    const message = rawText.trim();
    if (!message || sending) return;

    setChatError(null);
    setDraft('');
    setSending(true);

    const optimisticUser: AiMessage = {
      id: `tmp-${Date.now()}`,
      role: 'user',
      content: message,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUser]);

    try {
      const res = await api.sendAiChat({
        conversationId: activeConversationId || undefined,
        message,
        period,
      });
      setActiveConversationId(res.conversation.id);
      setMessages(res.conversation.messages);
      await loadConversations();
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUser.id));
      setDraft(message);
      setChatError(
        err instanceof Error
          ? err.message
          : 'Impossible d’obtenir une réponse IA pour le moment.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleSubmitChat = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(draft);
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(draft);
    }
  };

  const handleCopyMessage = async (msg: AiMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === msg.id ? null : prev)), 1800);
    } catch {
      showToast('Copie impossible dans le presse-papiers.', 'error');
    }
  };

  const handleDeleteConversation = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteAiConversation(deleteTarget.id);
      setConversations((prev) => prev.filter((c) => c.id !== deleteTarget.id));
      if (activeConversationId === deleteTarget.id) {
        setActiveConversationId('');
        setMessages([]);
      }
      showToast('Conversation supprimée.', 'success');
      setDeleteTarget(null);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erreur lors de la suppression.',
        'error'
      );
    } finally {
      setDeleting(false);
    }
  };

  const handleRunDiagnostic = async () => {
    setRunningDiagnostic(true);
    setDiagnosticError(null);
    try {
      const res = await api.runAiDiagnostic(period);
      setDiagnostic(res.report);
      showToast('Diagnostic exécutif généré.', 'success');
    } catch (err) {
      setDiagnosticError(
        err instanceof Error ? err.message : 'Impossible de générer le diagnostic.'
      );
    } finally {
      setRunningDiagnostic(false);
    }
  };

  const handleExportDiagnosticPdf = () => {
    if (!diagnostic) return;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const companyName = settings?.companyName || 'Expert Digital';

    // Header band
    doc.setFillColor(11, 18, 33);
    doc.rect(0, 0, 210, 32, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(16);
    doc.setFont('helvetica', 'bold');
    doc.text(`${companyName} — Diagnostic IA`, 14, 15);
    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(203, 213, 225);
    doc.text(
      `Période : ${diagnostic.periodLabel} · Généré le ${formatDateFr(diagnostic.generatedAt)}`,
      14,
      23
    );

    // Score summary
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(13);
    doc.setFont('helvetica', 'bold');
    doc.text(`Score de santé globale : ${diagnostic.score}/100 (${diagnostic.healthLabel})`, 14, 44);

    doc.setFontSize(9.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    const summaryLines = doc.splitTextToSize(diagnostic.executiveSummary, 182);
    doc.text(summaryLines, 14, 52);

    let y = 56 + summaryLines.length * 4.8;

    autoTable(doc, {
      startY: y,
      head: [['Points forts identifiés']],
      body: diagnostic.strengths.map((s) => [s]),
      theme: 'grid',
      headStyles: { fillColor: [16, 185, 129], textColor: 255, fontSize: 9.5 },
      bodyStyles: { fontSize: 8.8, textColor: [30, 41, 59] },
      margin: { left: 14, right: 14 },
    });

    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;

    autoTable(doc, {
      startY: y,
      head: [['Points de vigilance et risques']],
      body: diagnostic.risks.map((r) => [r]),
      theme: 'grid',
      headStyles: { fillColor: [245, 158, 11], textColor: 255, fontSize: 9.5 },
      bodyStyles: { fontSize: 8.8, textColor: [30, 41, 59] },
      margin: { left: 14, right: 14 },
    });

    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;

    autoTable(doc, {
      startY: y,
      head: [['Action prioritaire', 'Priorité', 'Impact attendu', 'Mise en œuvre']],
      body: diagnostic.recommendations.map((rec) => [
        rec.title,
        rec.priority,
        rec.impact,
        rec.action,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [37, 99, 235], textColor: 255, fontSize: 9 },
      bodyStyles: { fontSize: 8.3, textColor: [30, 41, 59] },
      columnStyles: {
        0: { cellWidth: 42 },
        1: { cellWidth: 20 },
        2: { cellWidth: 48 },
        3: { cellWidth: 72 },
      },
      margin: { left: 14, right: 14 },
    });

    doc.save(`diagnostic-ia-${period}-${new Date().toISOString().slice(0, 10)}.pdf`);
    showToast('Diagnostic exporté en PDF.', 'success');
  };

  const quickPrompts = canSeeConfidential ? ADMIN_PROMPTS : EMPLOYEE_PROMPTS;
  const scoreRadius = 42;
  const scoreCircumference = 2 * Math.PI * scoreRadius;
  const scoreOffset = diagnostic
    ? scoreCircumference - (diagnostic.score / 100) * scoreCircumference
    : scoreCircumference;

  return (
    <div className="space-y-5">
      {/* Top Bar: Mode Switcher + Period Selector */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900">
        <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setMode('chat')}
            className={`inline-flex items-center gap-2 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
              mode === 'chat'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>Conversation IA</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('diagnostic')}
            className={`inline-flex items-center gap-2 whitespace-nowrap rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
              mode === 'diagnostic'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <TrendingUp className="h-3.5 w-3.5" />
            <span>Diagnostic exécutif</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Période analysée
          </span>
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value as AiPeriod)}
            aria-label="Période d'analyse IA"
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {PERIOD_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Layout */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Left column: Saved Conversations */}
        {mode === 'chat' && (
          <aside className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white xl:col-span-3 xl:h-[660px] dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 p-4 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Historique
              </h2>
              <button
                type="button"
                onClick={handleNewConversation}
                className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#2563EB] px-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#1D4ED8]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Nouveau</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-2">
              {conversations.length === 0 ? (
                <div className="px-3 py-10 text-center">
                  <MessageSquare className="mx-auto mb-2 h-6 w-6 text-slate-300 dark:text-slate-600" />
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Aucune analyse sauvegardée.
                  </p>
                  <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                    Vos échanges sont enregistrés dans votre espace personnel.
                  </p>
                </div>
              ) : (
                <ul className="space-y-1">
                  {conversations.map((conv) => {
                    const active = conv.id === activeConversationId;
                    return (
                      <li
                        key={conv.id}
                        className={`group flex items-start gap-2 rounded-lg p-2.5 transition-colors ${
                          active
                            ? 'bg-blue-50 text-blue-900 dark:bg-blue-950/50 dark:text-blue-100'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => void handleSelectConversation(conv.id)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                            {conv.title}
                          </p>
                          <p className="mt-0.5 text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                            {formatDateFr(conv.updatedAt)} · {conv.messageCount} msg
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(conv)}
                          title="Supprimer la conversation"
                          aria-label={`Supprimer ${conv.title}`}
                          className="shrink-0 rounded p-1 text-slate-400 opacity-0 transition-opacity hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100 focus:opacity-100 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>
        )}

        {/* Center Pane: Chat OR Executive Diagnostic */}
        <section
          className={`flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 ${
            mode === 'chat' ? 'h-[620px] xl:col-span-6 xl:h-[660px]' : 'xl:col-span-9'
          }`}
        >
          {mode === 'chat' ? (
            <>
              {/* Messages Viewport */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                {loadingMessages ? (
                  <div className="flex h-full items-center justify-center">
                    <Loader2 className="h-6 w-6 animate-spin text-[#2563EB]" />
                  </div>
                ) : messages.length === 0 ? (
                  <div className="mx-auto flex h-full max-w-xl flex-col items-center justify-center text-center">
                    <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-[#2563EB] dark:bg-blue-950/60 dark:text-blue-400">
                      <Sparkles className="h-6 w-6" />
                    </div>
                    <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                      Assistant analytique {settings?.companyName || 'Expert Digital'}
                    </h2>
                    <p className="mt-2 max-w-md text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                      Posez vos questions sur vos clients, factures, devis, packs ou performances.
                      Chaque réponse s’appuie directement sur les données en temps réel de votre
                      base.
                    </p>

                    <div className="mt-6 grid w-full grid-cols-1 gap-2 text-left sm:grid-cols-2">
                      {quickPrompts.map((promptText) => (
                        <button
                          key={promptText}
                          type="button"
                          onClick={() => void sendMessage(promptText)}
                          disabled={sending}
                          className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs font-medium leading-relaxed text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-900 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200 dark:hover:border-blue-600 dark:hover:bg-blue-950/30"
                        >
                          {promptText}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-5">
                    {messages.map((msg) => {
                      const isUser = msg.role === 'user';
                      return (
                        <div
                          key={msg.id}
                          className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                        >
                          {!isUser && (
                            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0B1221] text-white dark:bg-[#2563EB]">
                              <Sparkles className="h-4 w-4" />
                            </div>
                          )}

                          <div
                            className={`max-w-[88%] rounded-xl px-4 py-3 ${
                              isUser
                                ? 'bg-[#2563EB] text-sm leading-relaxed text-white'
                                : 'border border-slate-200 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-800/60'
                            }`}
                          >
                            {isUser ? (
                              <p className="whitespace-pre-wrap">{msg.content}</p>
                            ) : (
                              <>
                                <AiMarkdown content={msg.content} />
                                <div className="mt-2 flex items-center justify-end border-t border-slate-200/70 pt-2 dark:border-slate-700/70">
                                  <button
                                    type="button"
                                    onClick={() => void handleCopyMessage(msg)}
                                    className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
                                  >
                                    {copiedId === msg.id ? (
                                      <>
                                        <Check className="h-3 w-3 text-emerald-500" />
                                        <span>Copié</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="h-3 w-3" />
                                        <span>Copier</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {sending && (
                      <div className="flex items-start gap-3">
                        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0B1221] text-white dark:bg-[#2563EB]">
                          <Loader2 className="h-4 w-4 animate-spin" />
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 text-xs font-medium text-slate-500 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-400">
                          Analyse de vos données en cours...
                        </div>
                      </div>
                    )}

                    <div ref={messagesEndRef} />
                  </div>
                )}
              </div>

              {/* Error Banner */}
              {chatError && (
                <div
                  role="alert"
                  className="mx-4 mb-2 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 sm:mx-6 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{chatError}</span>
                </div>
              )}

              {/* Composer */}
              <form
                onSubmit={handleSubmitChat}
                className="border-t border-slate-100 bg-white p-3.5 sm:p-4 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-end gap-2.5">
                  <textarea
                    rows={1}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={handleComposerKeyDown}
                    disabled={sending}
                    placeholder="Posez une question sur vos chiffres, clients, factures ou performances..."
                    className="max-h-32 min-h-[42px] flex-1 resize-none rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder-slate-500"
                  />
                  <button
                    type="submit"
                    disabled={sending || !draft.trim()}
                    aria-label="Envoyer la question"
                    className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-lg bg-[#2563EB] text-white transition-colors hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {sending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ArrowUp className="h-4 w-4" />
                    )}
                  </button>
                </div>
                <p className="mt-2 text-[11px] text-slate-400 dark:text-slate-500">
                  Entrée pour envoyer · Maj + Entrée pour un retour à la ligne.
                  {!canSeeConfidential &&
                    ' · Les données RH et marges nettes sont masquées pour le rôle Employé.'}
                </p>
              </form>
            </>
          ) : (
            /* Executive Diagnostic Mode */
            <div className="p-5 sm:p-6">
              <div className="flex flex-col gap-3 border-b border-slate-100 pb-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Diagnostic exécutif des performances
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Audit structuré généré à partir de vos indicateurs réels (
                    {overview?.periodLabel || 'Cette année'}).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {diagnostic && (
                    <button
                      type="button"
                      onClick={handleExportDiagnosticPdf}
                      className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      <span>Exporter PDF</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleRunDiagnostic()}
                    disabled={runningDiagnostic}
                    className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-lg bg-[#2563EB] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-60"
                  >
                    {runningDiagnostic ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Analyse en cours...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>{diagnostic ? 'Relancer le diagnostic' : 'Lancer le diagnostic IA'}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {diagnosticError && (
                <div
                  role="alert"
                  className="mt-5 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{diagnosticError}</span>
                </div>
              )}

              {!diagnostic && !runningDiagnostic ? (
                <div className="mx-auto max-w-md py-16 text-center">
                  <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 text-[#2563EB] dark:bg-blue-950/60 dark:text-blue-400">
                    <Target className="h-6 w-6" />
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Prêt pour l’audit de votre agence
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    Obtenez un score de santé sur 100, une synthèse dirigeante, vos points forts,
                    vos alertes prioritaires et un plan d’action exportable en PDF.
                  </p>
                </div>
              ) : runningDiagnostic && !diagnostic ? (
                <div className="flex flex-col items-center justify-center py-20 text-center">
                  <Loader2 className="h-8 w-8 animate-spin text-[#2563EB]" />
                  <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-200">
                    Analyse des clients, factures, devis et indicateurs...
                  </p>
                </div>
              ) : diagnostic ? (
                <div className="mt-6 space-y-6">
                  {/* Score + Summary */}
                  <div className="flex flex-col gap-5 rounded-xl border border-slate-200 bg-slate-50/60 p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-800/40">
                    <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
                      <svg className="h-28 w-28 -rotate-90" viewBox="0 0 100 100">
                        <circle
                          cx="50"
                          cy="50"
                          r={scoreRadius}
                          fill="none"
                          strokeWidth="8"
                          className="stroke-slate-200 dark:stroke-slate-700"
                        />
                        <circle
                          cx="50"
                          cy="50"
                          r={scoreRadius}
                          fill="none"
                          strokeWidth="8"
                          strokeLinecap="round"
                          stroke={healthStrokeColor(diagnostic.healthLabel)}
                          strokeDasharray={scoreCircumference}
                          strokeDashoffset={scoreOffset}
                        />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                          {diagnostic.score}
                        </span>
                        <span className="text-[10px] font-medium text-slate-500">/ 100</span>
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-2.5">
                        <span
                          className={`text-sm font-bold ${healthColorClasses(diagnostic.healthLabel)}`}
                        >
                          Santé {diagnostic.healthLabel}
                        </span>
                        <span className="text-xs text-slate-400">
                          · {diagnostic.periodLabel} · {formatDateFr(diagnostic.generatedAt)}
                        </span>
                      </div>
                      <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                        {diagnostic.executiveSummary}
                      </p>
                    </div>
                  </div>

                  {/* Strengths & Risks */}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-4 w-4" />
                        <span>Points forts</span>
                      </h3>
                      <ul className="space-y-2.5">
                        {diagnostic.strengths.map((item, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-2.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300"
                          >
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-amber-700 dark:text-amber-400">
                        <AlertTriangle className="h-4 w-4" />
                        <span>Points de vigilance</span>
                      </h3>
                      <ul className="space-y-2.5">
                        {diagnostic.risks.map((item, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-2.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300"
                          >
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {/* Recommendations */}
                  <div>
                    <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
                      Plan d’action priorisé
                    </h3>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {diagnostic.recommendations.map((rec, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-800/40"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                              {rec.title}
                            </h4>
                            <span
                              className={`shrink-0 text-[11px] font-semibold ${priorityTextColor(rec.priority)}`}
                            >
                              Priorité {rec.priority.toLowerCase()}
                            </span>
                          </div>
                          <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                            {rec.action}
                          </p>
                          <p className="mt-2 border-t border-slate-200/70 pt-2 text-[11px] font-medium text-blue-700 dark:border-slate-700/70 dark:text-blue-400">
                            Impact : {rec.impact}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </section>

        {/* Right column: Live Data Grounding Card */}
        <aside className="rounded-xl border border-slate-200 bg-white p-5 xl:col-span-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center gap-2.5 border-b border-slate-100 pb-3 dark:border-slate-800">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <Database className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                Données analysées
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {overview?.periodLabel || 'Chargement...'}
              </p>
            </div>
          </div>

          {loadingOverview || !overview ? (
            <div className="space-y-3 py-4">
              {[1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className="h-10 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800"
                />
              ))}
            </div>
          ) : (
            <dl className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-500 dark:text-slate-400">Clients actifs</dt>
                <dd className="font-semibold tabular-nums text-slate-900 dark:text-white">
                  {overview.metrics.activeClients} / {overview.metrics.totalClients}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-500 dark:text-slate-400">MRR estimé</dt>
                <dd className="font-semibold tabular-nums text-slate-900 dark:text-white">
                  {formatCurrency(overview.metrics.monthlyRecurringRevenue)}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-500 dark:text-slate-400">Devis ouverts</dt>
                <dd className="text-right font-semibold tabular-nums text-slate-900 dark:text-white">
                  {overview.metrics.openQuotesCount}{' '}
                  <span className="font-normal text-slate-400">
                    ({formatCurrency(overview.metrics.openQuotesValue)})
                  </span>
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-500 dark:text-slate-400">Soldes à encaisser</dt>
                <dd className="font-semibold tabular-nums text-amber-600 dark:text-amber-400">
                  {formatCurrency(overview.metrics.unpaidInvoicesBalance)}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-500 dark:text-slate-400">Factures en retard</dt>
                <dd
                  className={`font-semibold tabular-nums ${
                    overview.metrics.overdueInvoicesCount > 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {overview.metrics.overdueInvoicesCount}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-500 dark:text-slate-400">Échéances (30 j)</dt>
                <dd className="font-semibold tabular-nums text-slate-900 dark:text-white">
                  {overview.metrics.upcomingEventsCount}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-500 dark:text-slate-400">Fichiers archivés</dt>
                <dd className="font-semibold tabular-nums text-slate-900 dark:text-white">
                  {overview.metrics.documentsCount}
                </dd>
              </div>

              {overview.includeConfidentialFinance && (
                <>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-slate-500 dark:text-slate-400">Revenus validés</dt>
                    <dd className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {formatCurrency(overview.metrics.periodRevenues || 0)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-slate-500 dark:text-slate-400">Dépenses validées</dt>
                    <dd className="font-semibold tabular-nums text-slate-900 dark:text-white">
                      {formatCurrency(overview.metrics.periodExpenses || 0)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-slate-500 dark:text-slate-400">Bénéfice net</dt>
                    <dd
                      className={`font-semibold tabular-nums ${
                        (overview.metrics.periodNetProfit || 0) >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {formatCurrency(overview.metrics.periodNetProfit || 0)}
                      <span className="ml-1 font-normal text-slate-400">
                        ({overview.metrics.profitMargin ?? 0}%)
                      </span>
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2.5">
                    <dt className="text-slate-500 dark:text-slate-400">Équipe active</dt>
                    <dd className="font-semibold tabular-nums text-slate-900 dark:text-white">
                      {overview.metrics.activeStaffCount ?? 0} collaborateur(s)
                    </dd>
                  </div>
                </>
              )}
            </dl>
          )}

          {!canSeeConfidential && (
            <p className="mt-4 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
              Périmètre Employé : les marges, dépenses et salaires sont exclus automatiquement de
              l’analyse.
            </p>
          )}
        </aside>
      </div>

      {/* Delete Conversation Confirm Dialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Supprimer cette conversation ?"
        description={
          deleteTarget
            ? `L’échange « ${deleteTarget.title} » sera définitivement supprimé de votre historique.`
            : ''
        }
        loading={deleting}
        onConfirm={() => void handleDeleteConversation()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
