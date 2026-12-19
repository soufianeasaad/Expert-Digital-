import { useCallback, useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  MinusCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { Avatar } from '../components/ui/Avatar';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { SkeletonBlock } from '../components/ui/Skeleton';
import { useToast } from '../context/ToastContext';
import { api } from '../services/api';
import type {
  CalendarEvent,
  Client,
  ClientDeadline,
  EventStatus,
  EventType,
  Personnel,
} from '../types';
import { formatCurrency, formatDateFr } from '../utils/format';

type CalendarView = 'month' | 'week' | 'list';
type TypeFilter = 'all' | EventType;

const WEEKDAYS_FR = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const MONTHS_FR = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
];

const eventFormSchema = z
  .object({
    title: z.string().trim().min(2, 'Le titre est requis.').max(140),
    type: z.enum(['Rendez-vous', 'Réunion', 'Échéance']),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date requise.'),
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure invalide.'),
    endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Heure invalide.'),
    clientId: z.string().optional().default(''),
    location: z.string().trim().max(200).optional().default(''),
    notes: z.string().trim().max(1500).optional().default(''),
    status: z.enum(['Planifié', 'Terminé', 'Annulé']),
  })
  .refine((data) => data.endTime >= data.startTime, {
    message: "L'heure de fin doit être postérieure ou égale à l'heure de début.",
    path: ['endTime'],
  });

type EventFormValues = z.infer<typeof eventFormSchema>;

function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseLocalDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return new Date(y || 2026, (m || 1) - 1, d || 1);
}

function getMonday(date: Date): Date {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = result.getDay(); // 0 = Sun
  const diff = day === 0 ? -6 : 1 - day;
  result.setDate(result.getDate() + diff);
  return result;
}

function getMonthGridDays(anchor: Date): { date: Date; iso: string; inMonth: boolean }[] {
  const firstOfMonth = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const start = getMonday(firstOfMonth);
  const days: { date: Date; iso: string; inMonth: boolean }[] = [];
  for (let i = 0; i < 42; i += 1) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    days.push({
      date: d,
      iso: toIsoDate(d),
      inMonth: d.getMonth() === anchor.getMonth(),
    });
  }
  return days;
}

function getWeekDays(anchor: Date): { date: Date; iso: string }[] {
  const monday = getMonday(anchor);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    return { date: d, iso: toIsoDate(d) };
  });
}

function getEventStyles(type: EventType, status: EventStatus): string {
  if (status === 'Annulé') {
    return 'border-slate-200 bg-slate-100 text-slate-400 line-through dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-500';
  }
  if (type === 'Rendez-vous') {
    return 'border-blue-200 bg-blue-50 text-blue-900 hover:bg-blue-100 dark:border-blue-900/70 dark:bg-blue-950/60 dark:text-blue-200 dark:hover:bg-blue-900/60';
  }
  if (type === 'Réunion') {
    return 'border-slate-300 bg-slate-100 text-slate-900 hover:bg-slate-200/80 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700';
  }
  return 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-900/70 dark:bg-amber-950/50 dark:text-amber-200 dark:hover:bg-amber-900/50';
}

function EventStatusText({ status }: { status: EventStatus }) {
  if (status === 'Terminé') {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        <span>Terminé</span>
      </span>
    );
  }
  if (status === 'Annulé') {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-slate-500 dark:text-slate-400">
        <MinusCircle className="h-3.5 w-3.5 shrink-0" />
        <span>Annulé</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-blue-700 dark:text-blue-400">
      <Clock className="h-3.5 w-3.5 shrink-0" />
      <span>Planifié</span>
    </span>
  );
}

export function CalendarPage() {
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const todayIso = useMemo(() => toIsoDate(new Date()), []);
  const initialDateParam = searchParams.get('date');

  const [anchorDate, setAnchorDate] = useState<Date>(() =>
    initialDateParam && /^\d{4}-\d{2}-\d{2}$/.test(initialDateParam)
      ? parseLocalDate(initialDateParam)
      : new Date()
  );
  const [view, setView] = useState<CalendarView>('month');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [showDeadlines, setShowDeadlines] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | EventStatus>('all');

  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [clientDeadlines, setClientDeadlines] = useState<ClientDeadline[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [personnels, setPersonnels] = useState<Personnel[]>([]);
  const [loading, setLoading] = useState(true);

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [selectedPersonnelIds, setSelectedPersonnelIds] = useState<string[]>([]);
  const [viewingEvent, setViewingEvent] = useState<CalendarEvent | null>(null);
  const [viewingDeadline, setViewingDeadline] = useState<ClientDeadline | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CalendarEvent | null>(null);
  const [deleting, setDeleting] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<EventFormValues>({
    resolver: zodResolver(eventFormSchema),
    defaultValues: {
      title: '',
      type: 'Rendez-vous',
      date: todayIso,
      startTime: '10:00',
      endTime: '11:00',
      clientId: '',
      location: 'Visio Google Meet',
      notes: '',
      status: 'Planifié',
    },
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [eventsRes, clientsRes, staffRes] = await Promise.all([
        api.getEvents(),
        api.getClients(),
        api.getPersonnels(),
      ]);
      setEvents(eventsRes.items);
      setClientDeadlines(eventsRes.clientDeadlines);
      setClients(clientsRes.items);
      setPersonnels(staffRes.items);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Erreur lors du chargement du calendrier.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const param = searchParams.get('date');
    if (param && /^\d{4}-\d{2}-\d{2}$/.test(param)) {
      setAnchorDate(parseLocalDate(param));
    }
  }, [searchParams]);

  const clientById = useMemo(() => {
    const map = new Map<string, Client>();
    for (const c of clients) map.set(c.id, c);
    return map;
  }, [clients]);

  const personnelById = useMemo(() => {
    const map = new Map<string, Personnel>();
    for (const p of personnels) map.set(p.id, p);
    return map;
  }, [personnels]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events
      .filter((e) => {
        if (typeFilter !== 'all' && e.type !== typeFilter) return false;
        if (statusFilter !== 'all' && e.status !== statusFilter) return false;
        if (q) {
          const clientName = e.clientId ? clientById.get(e.clientId)?.companyName || '' : '';
          const match =
            e.title.toLowerCase().includes(q) ||
            e.location.toLowerCase().includes(q) ||
            e.notes.toLowerCase().includes(q) ||
            clientName.toLowerCase().includes(q);
          if (!match) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const cmp = a.date.localeCompare(b.date);
        return cmp !== 0 ? cmp : a.startTime.localeCompare(b.startTime);
      });
  }, [events, typeFilter, statusFilter, searchQuery, clientById]);

  const visibleDeadlines = useMemo(() => {
    if (!showDeadlines) return [];
    if (typeFilter !== 'all' && typeFilter !== 'Échéance') return [];
    const q = searchQuery.trim().toLowerCase();
    return clientDeadlines.filter((d) => {
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.contactName.toLowerCase().includes(q)
      );
    });
  }, [showDeadlines, typeFilter, clientDeadlines, searchQuery]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const ev of filteredEvents) {
      const list = map.get(ev.date) || [];
      list.push(ev);
      map.set(ev.date, list);
    }
    return map;
  }, [filteredEvents]);

  const deadlinesByDate = useMemo(() => {
    const map = new Map<string, ClientDeadline[]>();
    for (const dl of visibleDeadlines) {
      const list = map.get(dl.date) || [];
      list.push(dl);
      map.set(dl.date, list);
    }
    return map;
  }, [visibleDeadlines]);

  // Summary counts for the active month
  const activeMonthKey = `${anchorDate.getFullYear()}-${String(anchorDate.getMonth() + 1).padStart(2, '0')}`;
  const monthEvents = useMemo(
    () => events.filter((e) => e.date.startsWith(activeMonthKey)),
    [events, activeMonthKey]
  );
  const monthRdvCount = monthEvents.filter((e) => e.type === 'Rendez-vous').length;
  const monthMeetingCount = monthEvents.filter((e) => e.type === 'Réunion').length;
  const monthDeadlineCount =
    monthEvents.filter((e) => e.type === 'Échéance').length +
    clientDeadlines.filter((d) => d.date.startsWith(activeMonthKey)).length;

  const monthDays = useMemo(() => getMonthGridDays(anchorDate), [anchorDate]);
  const weekDays = useMemo(() => getWeekDays(anchorDate), [anchorDate]);

  const headingLabel = useMemo(() => {
    if (view === 'week') {
      const first = weekDays[0]?.date;
      const last = weekDays[6]?.date;
      if (first && last) {
        if (first.getMonth() === last.getMonth()) {
          return `${first.getDate()}–${last.getDate()} ${MONTHS_FR[first.getMonth()]} ${first.getFullYear()}`;
        }
        return `${first.getDate()} ${MONTHS_FR[first.getMonth()].slice(0, 4)}. – ${last.getDate()} ${MONTHS_FR[last.getMonth()].slice(0, 4)}. ${last.getFullYear()}`;
      }
    }
    return `${MONTHS_FR[anchorDate.getMonth()]} ${anchorDate.getFullYear()}`;
  }, [anchorDate, view, weekDays]);

  const handleStep = (direction: -1 | 1) => {
    setAnchorDate((prev) => {
      if (view === 'week') {
        return new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + direction * 7);
      }
      return new Date(prev.getFullYear(), prev.getMonth() + direction, 1);
    });
  };

  const openCreateModal = (dateIso?: string) => {
    setEditingEvent(null);
    setSelectedPersonnelIds([]);
    reset({
      title: '',
      type: 'Rendez-vous',
      date: dateIso || todayIso,
      startTime: '10:00',
      endTime: '11:00',
      clientId: '',
      location: 'Visio Google Meet',
      notes: '',
      status: 'Planifié',
    });
    setFormModalOpen(true);
  };

  const openEditModal = (ev: CalendarEvent) => {
    setEditingEvent(ev);
    setSelectedPersonnelIds(ev.personnelIds || []);
    reset({
      title: ev.title,
      type: ev.type,
      date: ev.date,
      startTime: ev.startTime,
      endTime: ev.endTime,
      clientId: ev.clientId || '',
      location: ev.location || '',
      notes: ev.notes || '',
      status: ev.status,
    });
    setFormModalOpen(true);
  };

  const toggleParticipant = (staffId: string) => {
    setSelectedPersonnelIds((prev) =>
      prev.includes(staffId) ? prev.filter((id) => id !== staffId) : [...prev, staffId]
    );
  };

  const onSubmit = async (values: EventFormValues) => {
    try {
      const payload = {
        ...values,
        clientId: values.clientId || '',
        location: values.location || '',
        notes: values.notes || '',
        personnelIds: selectedPersonnelIds,
      };
      if (editingEvent) {
        const res = await api.updateEvent(editingEvent.id, payload);
        setEvents((prev) => prev.map((e) => (e.id === editingEvent.id ? res.item : e)));
        if (viewingEvent?.id === editingEvent.id) setViewingEvent(res.item);
        showToast('Événement mis à jour.', 'success');
      } else {
        const res = await api.createEvent(payload);
        setEvents((prev) => [...prev, res.item]);
        showToast('Événement ajouté au calendrier.', 'success');
      }
      setFormModalOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.', 'error');
    }
  };

  const handleQuickStatus = async (ev: CalendarEvent, nextStatus: EventStatus) => {
    try {
      const res = await api.updateEvent(ev.id, {
        title: ev.title,
        type: ev.type,
        date: ev.date,
        startTime: ev.startTime,
        endTime: ev.endTime,
        clientId: ev.clientId,
        personnelIds: ev.personnelIds,
        location: ev.location,
        notes: ev.notes,
        status: nextStatus,
      });
      setEvents((prev) => prev.map((item) => (item.id === ev.id ? res.item : item)));
      if (viewingEvent?.id === ev.id) setViewingEvent(res.item);
      showToast(`Statut mis à jour : ${nextStatus}.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Mise à jour impossible.', 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteEvent(deleteTarget.id);
      setEvents((prev) => prev.filter((e) => e.id !== deleteTarget.id));
      if (viewingEvent?.id === deleteTarget.id) setViewingEvent(null);
      showToast('Événement supprimé du calendrier.', 'success');
      setDeleteTarget(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Suppression impossible.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Compact Summary KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Événements du mois
          </p>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {monthEvents.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Rendez-vous</p>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-[#2563EB] dark:text-blue-400">
            {monthRdvCount}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Réunions</p>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {monthMeetingCount}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Échéances & contrats
          </p>
          <p className="mt-1.5 text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
            {monthDeadlineCount}
          </p>
        </div>
      </div>

      {/* Main Calendar Toolbar */}
      <section className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 xl:flex-row xl:items-center xl:justify-between dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => handleStep(-1)}
              aria-label="Période précédente"
              className="rounded-md p-1.5 text-slate-600 transition-colors hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setAnchorDate(new Date())}
              className="whitespace-nowrap rounded-md px-3 py-1 text-xs font-semibold text-slate-700 transition-colors hover:bg-white hover:text-slate-900 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Aujourd'hui
            </button>
            <button
              type="button"
              onClick={() => handleStep(1)}
              aria-label="Période suivante"
              className="rounded-md p-1.5 text-slate-600 transition-colors hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
            {headingLabel}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Type filter */}
          <select
            aria-label="Filtrer par type d'événement"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="all">Tous les types</option>
            <option value="Rendez-vous">Rendez-vous</option>
            <option value="Réunion">Réunions</option>
            <option value="Échéance">Échéances</option>
          </select>

          {/* Contract deadlines toggle */}
          <label className="inline-flex h-9 cursor-pointer items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <input
              type="checkbox"
              checked={showDeadlines}
              onChange={(e) => setShowDeadlines(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#2563EB]"
            />
            <span>Fins de contrats</span>
          </label>

          {/* View Switcher */}
          <div
            role="group"
            aria-label="Mode d'affichage du calendrier"
            className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-800"
          >
            {[
              { id: 'month', label: 'Mois' },
              { id: 'week', label: 'Semaine' },
              { id: 'list', label: 'Liste' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id as CalendarView)}
                className={`whitespace-nowrap rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                  view === item.id
                    ? 'bg-[#0B1221] text-white dark:bg-[#2563EB]'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => openCreateModal()}
            className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg bg-[#2563EB] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#1D4ED8]"
          >
            <Plus className="h-4 w-4" />
            <span>Nouvel événement</span>
          </button>
        </div>
      </section>

      {/* Legend strip */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-1 text-xs text-slate-600 dark:text-slate-400">
        <span className="inline-flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-sm bg-[#2563EB]" aria-hidden="true" />
          <span>Rendez-vous</span>
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-sm bg-slate-600 dark:bg-slate-400" aria-hidden="true" />
          <span>Réunion</span>
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" aria-hidden="true" />
          <span>Échéance</span>
        </span>
        {showDeadlines && (
          <span className="inline-flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" aria-hidden="true" />
            <span>Fin de contrat client (auto)</span>
          </span>
        )}
      </div>

      {/* Calendar Views */}
      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <SkeletonBlock className="h-[460px] w-full" />
        </div>
      ) : view === 'month' ? (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <div className="min-w-[800px]">
              {/* Weekday headers */}
              <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-800/40">
                {WEEKDAYS_FR.map((day) => (
                  <div
                    key={day}
                    className="px-3 py-2.5 text-center text-xs font-semibold text-slate-600 dark:text-slate-400"
                  >
                    {day}
                  </div>
                ))}
              </div>

              {/* 6-row month grid */}
              <div className="grid grid-cols-7 divide-x divide-y divide-slate-200/80 dark:divide-slate-800">
                {monthDays.map(({ date, iso, inMonth }) => {
                  const isToday = iso === todayIso;
                  const dayEvents = eventsByDate.get(iso) || [];
                  const dayDeadlines = deadlinesByDate.get(iso) || [];
                  const totalCount = dayEvents.length + dayDeadlines.length;
                  const combined = [
                    ...dayEvents.map((e) => ({ kind: 'event' as const, data: e })),
                    ...dayDeadlines.map((d) => ({ kind: 'deadline' as const, data: d })),
                  ];
                  const visibleItems = combined.slice(0, 3);
                  const hiddenCount = totalCount - visibleItems.length;

                  return (
                    <div
                      key={iso}
                      onClick={() => openCreateModal(iso)}
                      className={`group flex min-h-[122px] cursor-pointer flex-col p-2 transition-colors ${
                        inMonth
                          ? 'bg-white hover:bg-slate-50/80 dark:bg-slate-900 dark:hover:bg-slate-800/40'
                          : 'bg-slate-50/60 text-slate-400 hover:bg-slate-100/70 dark:bg-slate-950/50 dark:text-slate-600 dark:hover:bg-slate-900'
                      }`}
                    >
                      <div className="mb-1.5 flex items-center justify-between">
                        <span
                          className={`inline-flex h-6 min-w-6 items-center justify-center rounded-md px-1.5 text-xs font-semibold tabular-nums ${
                            isToday
                              ? 'bg-[#2563EB] text-white'
                              : inMonth
                                ? 'text-slate-800 dark:text-slate-200'
                                : 'text-slate-400 dark:text-slate-600'
                          }`}
                        >
                          {date.getDate()}
                        </span>
                        <span className="opacity-0 transition-opacity group-hover:opacity-100 text-[11px] font-medium text-slate-400">
                          +
                        </span>
                      </div>

                      <div className="space-y-1">
                        {visibleItems.map((entry) =>
                          entry.kind === 'event' ? (
                            <button
                              key={entry.data.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setViewingEvent(entry.data);
                              }}
                              className={`block w-full truncate rounded-md border px-1.5 py-1 text-left text-[11px] font-medium transition-colors ${getEventStyles(
                                entry.data.type,
                                entry.data.status
                              )}`}
                            >
                              <span className="tabular-nums opacity-75">
                                {entry.data.startTime}
                              </span>{' '}
                              {entry.data.title}
                            </button>
                          ) : (
                            <button
                              key={entry.data.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setViewingDeadline(entry.data);
                              }}
                              className="block w-full truncate rounded-md border border-rose-200 bg-rose-50 px-1.5 py-1 text-left text-[11px] font-medium text-rose-800 transition-colors hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
                            >
                              {entry.data.title}
                            </button>
                          )
                        )}
                        {hiddenCount > 0 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setAnchorDate(date);
                              setView('week');
                            }}
                            className="w-full px-1 text-left text-[11px] font-semibold text-slate-500 hover:text-[#2563EB] dark:text-slate-400"
                          >
                            +{hiddenCount} autre{hiddenCount > 1 ? 's' : ''}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      ) : view === 'week' ? (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <div className="grid min-w-[900px] grid-cols-7 divide-x divide-slate-200 dark:divide-slate-800">
              {weekDays.map(({ date, iso }, idx) => {
                const isToday = iso === todayIso;
                const dayEvents = eventsByDate.get(iso) || [];
                const dayDeadlines = deadlinesByDate.get(iso) || [];

                return (
                  <div key={iso} className="flex min-h-[380px] flex-col">
                    <div
                      className={`flex items-center justify-between border-b border-slate-200 px-3 py-3 dark:border-slate-800 ${
                        isToday ? 'bg-blue-50/70 dark:bg-blue-950/40' : 'bg-slate-50/60 dark:bg-slate-800/30'
                      }`}
                    >
                      <div>
                        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          {WEEKDAYS_FR[idx]}
                        </p>
                        <p
                          className={`mt-0.5 text-base font-bold tabular-nums ${
                            isToday ? 'text-[#2563EB] dark:text-blue-400' : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {date.getDate()}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => openCreateModal(iso)}
                        aria-label={`Ajouter un événement le ${iso}`}
                        className="rounded-md p-1 text-slate-400 transition-colors hover:bg-white hover:text-slate-800 dark:hover:bg-slate-700 dark:hover:text-white"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="flex-1 space-y-2 p-2.5">
                      {dayEvents.length === 0 && dayDeadlines.length === 0 ? (
                        <p className="pt-4 text-center text-[11px] text-slate-400 dark:text-slate-600">
                          Libre
                        </p>
                      ) : (
                        <>
                          {dayEvents.map((ev) => (
                            <button
                              key={ev.id}
                              type="button"
                              onClick={() => setViewingEvent(ev)}
                              className={`block w-full rounded-lg border p-2.5 text-left transition-colors ${getEventStyles(
                                ev.type,
                                ev.status
                              )}`}
                            >
                              <p className="text-[11px] font-semibold tabular-nums opacity-80">
                                {ev.startTime} – {ev.endTime}
                              </p>
                              <p className="mt-1 text-xs font-semibold leading-snug">
                                {ev.title}
                              </p>
                              {ev.location && (
                                <p className="mt-1 truncate text-[11px] opacity-75">
                                  {ev.location}
                                </p>
                              )}
                            </button>
                          ))}
                          {dayDeadlines.map((dl) => (
                            <button
                              key={dl.id}
                              type="button"
                              onClick={() => setViewingDeadline(dl)}
                              className="block w-full rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-left text-rose-800 transition-colors hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-300"
                            >
                              <p className="text-[11px] font-semibold">Contrat</p>
                              <p className="mt-0.5 text-xs font-semibold leading-snug">
                                {dl.title}
                              </p>
                            </button>
                          ))}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      ) : (
        /* List / Agenda View */
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5 dark:border-slate-800">
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher un événement, client..."
                className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pr-3 pl-9 text-sm text-slate-900 placeholder-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <select
              aria-label="Filtrer par statut"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | EventStatus)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">Tous les statuts</option>
              <option value="Planifié">Planifié</option>
              <option value="Terminé">Terminé</option>
              <option value="Annulé">Annulé</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400">
                  <th className="px-5 py-3">Date & Horaire</th>
                  <th className="px-4 py-3">Événement</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Client / Lieu</th>
                  <th className="px-4 py-3">Participants</th>
                  <th className="px-4 py-3">Statut</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredEvents.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-12 text-center text-sm text-slate-500">
                      Aucun événement ne correspond aux filtres actifs.
                    </td>
                  </tr>
                ) : (
                  filteredEvents.map((ev) => {
                    const linkedClient = ev.clientId ? clientById.get(ev.clientId) : null;
                    return (
                      <tr
                        key={ev.id}
                        className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                      >
                        <td className="px-5 py-3 whitespace-nowrap">
                          <p className="font-semibold tabular-nums text-slate-900 dark:text-white">
                            {formatDateFr(ev.date)}
                          </p>
                          <p className="text-xs tabular-nums text-slate-500">
                            {ev.startTime} – {ev.endTime}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => setViewingEvent(ev)}
                            className="text-left font-semibold text-slate-900 hover:text-[#2563EB] dark:text-white dark:hover:text-blue-400"
                          >
                            {ev.title}
                          </button>
                        </td>
                        <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{ev.type}</td>
                        <td className="px-4 py-3">
                          <p className="text-slate-800 dark:text-slate-200">
                            {linkedClient ? linkedClient.companyName : 'Interne agence'}
                          </p>
                          {ev.location && (
                            <p className="text-xs text-slate-500">{ev.location}</p>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex -space-x-2">
                            {ev.personnelIds.length === 0 ? (
                              <span className="text-xs text-slate-400">—</span>
                            ) : (
                              ev.personnelIds.slice(0, 3).map((pid) => {
                                const member = personnelById.get(pid);
                                if (!member) return null;
                                return (
                                  <Avatar
                                    key={pid}
                                    src={member.photoUrl}
                                    name={member.fullName}
                                    size="sm"
                                  />
                                );
                              })
                            )}
                            {ev.personnelIds.length > 3 && (
                              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-700 ring-2 ring-white dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-900">
                                +{ev.personnelIds.length - 3}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <EventStatusText status={ev.status} />
                        </td>
                        <td className="px-5 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            {ev.status === 'Planifié' && (
                              <button
                                type="button"
                                onClick={() => void handleQuickStatus(ev, 'Terminé')}
                                title="Marquer comme terminé"
                                aria-label={`Marquer ${ev.title} comme terminé`}
                                className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-emerald-50 hover:text-emerald-600 dark:hover:bg-emerald-950/60 dark:hover:text-emerald-400"
                              >
                                <CheckCircle2 className="h-4 w-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditModal(ev)}
                              title="Modifier"
                              aria-label={`Modifier ${ev.title}`}
                              className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-950/60 dark:hover:text-blue-400"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(ev)}
                              title="Supprimer"
                              aria-label={`Supprimer ${ev.title}`}
                              className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Create / Edit Event Modal */}
      {formModalOpen && (
        <div
          className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setFormModalOpen(false)}
        >
          <div
            className="animate-scale-in max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                {editingEvent ? "Modifier l'événement" : 'Nouvel événement'}
              </h3>
              <button
                type="button"
                onClick={() => setFormModalOpen(false)}
                aria-label="Fermer"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Titre
                </label>
                <input
                  type="text"
                  placeholder="Ex : Point mensuel SEO & stratégie"
                  {...register('title')}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                {errors.title && (
                  <p className="mt-1 text-xs text-rose-600">{errors.title.message}</p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Type
                  </label>
                  <select
                    {...register('type')}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="Rendez-vous">Rendez-vous</option>
                    <option value="Réunion">Réunion</option>
                    <option value="Échéance">Échéance</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Statut
                  </label>
                  <select
                    {...register('status')}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="Planifié">Planifié</option>
                    <option value="Terminé">Terminé</option>
                    <option value="Annulé">Annulé</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Date
                  </label>
                  <input
                    type="date"
                    {...register('date')}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  {errors.date && (
                    <p className="mt-1 text-xs text-rose-600">{errors.date.message}</p>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Début
                  </label>
                  <input
                    type="time"
                    {...register('startTime')}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Fin
                  </label>
                  <input
                    type="time"
                    {...register('endTime')}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  {errors.endTime && (
                    <p className="mt-1 text-xs text-rose-600">{errors.endTime.message}</p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Client associé (optionnel)
                  </label>
                  <select
                    {...register('clientId')}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="">Interne agence</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.companyName}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Lieu / lien visio
                  </label>
                  <input
                    type="text"
                    placeholder="Ex : Visio Google Meet"
                    {...register('location')}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Collaborateurs participants
                </p>
                <div className="grid max-h-36 grid-cols-1 gap-2 overflow-y-auto rounded-lg border border-slate-200 p-3 sm:grid-cols-2 dark:border-slate-700">
                  {personnels.map((person) => {
                    const checked = selectedPersonnelIds.includes(person.id);
                    return (
                      <label
                        key={person.id}
                        className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleParticipant(person.id)}
                          className="h-3.5 w-3.5 accent-[#2563EB]"
                        />
                        <span className="truncate">{person.fullName}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Notes / ordre du jour
                </label>
                <textarea
                  rows={3}
                  placeholder="Points à aborder, livrables attendus..."
                  {...register('notes')}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setFormModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded-lg bg-[#2563EB] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
                >
                  {isSubmitting
                    ? 'Enregistrement...'
                    : editingEvent
                      ? 'Mettre à jour'
                      : 'Ajouter au calendrier'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Event Detail Modal */}
      {viewingEvent && (
        <div
          className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setViewingEvent(null)}
        >
          <div
            className="animate-scale-in w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
              <div>
                <p className="text-xs font-semibold text-[#2563EB] dark:text-blue-400">
                  {viewingEvent.type}
                </p>
                <h3 className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                  {viewingEvent.title}
                </h3>
                <div className="mt-2">
                  <EventStatusText status={viewingEvent.status} />
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewingEvent(null)}
                aria-label="Fermer"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-3 text-sm text-slate-700 dark:text-slate-300">
              <div className="flex items-center gap-2.5">
                <CalendarClock className="h-4 w-4 shrink-0 text-slate-400" />
                <span className="tabular-nums font-medium">
                  {formatDateFr(viewingEvent.date)} · {viewingEvent.startTime} –{' '}
                  {viewingEvent.endTime}
                </span>
              </div>
              {viewingEvent.location && (
                <div className="flex items-center gap-2.5">
                  <MapPin className="h-4 w-4 shrink-0 text-slate-400" />
                  <span>{viewingEvent.location}</span>
                </div>
              )}
              <div className="flex items-center gap-2.5">
                <Building2 className="h-4 w-4 shrink-0 text-slate-400" />
                <span>
                  {viewingEvent.clientId
                    ? clientById.get(viewingEvent.clientId)?.companyName || 'Client'
                    : 'Événement interne agence'}
                </span>
              </div>
              {viewingEvent.personnelIds.length > 0 && (
                <div className="flex items-start gap-2.5 pt-1">
                  <Users className="mt-1 h-4 w-4 shrink-0 text-slate-400" />
                  <div className="flex flex-wrap gap-2">
                    {viewingEvent.personnelIds.map((pid) => {
                      const member = personnelById.get(pid);
                      if (!member) return null;
                      return (
                        <div key={pid} className="inline-flex items-center gap-1.5 text-xs">
                          <Avatar src={member.photoUrl} name={member.fullName} size="sm" />
                          <span>{member.fullName}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              {viewingEvent.notes && (
                <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm leading-relaxed text-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                  {viewingEvent.notes}
                </p>
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                {viewingEvent.status !== 'Terminé' && (
                  <button
                    type="button"
                    onClick={() => void handleQuickStatus(viewingEvent, 'Terminé')}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    Marquer terminé
                  </button>
                )}
                {viewingEvent.status === 'Terminé' && (
                  <button
                    type="button"
                    onClick={() => void handleQuickStatus(viewingEvent, 'Planifié')}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Replanifier
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = viewingEvent;
                    setViewingEvent(null);
                    openEditModal(target);
                  }}
                  className="rounded-lg bg-[#2563EB] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                >
                  Modifier
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(viewingEvent)}
                  className="rounded-lg border border-rose-200 px-3.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                >
                  Supprimer
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Auto Contract Deadline Detail Modal */}
      {viewingDeadline && (
        <div
          className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          onClick={() => setViewingDeadline(null)}
        >
          <div
            className="animate-scale-in w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
              <div>
                <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                  Échéance de contrat client
                </p>
                <h3 className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                  {viewingDeadline.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setViewingDeadline(null)}
                aria-label="Fermer"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="mt-4 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500">Date de fin</dt>
                <dd className="font-semibold tabular-nums text-slate-900 dark:text-white">
                  {formatDateFr(viewingDeadline.date)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Responsable</dt>
                <dd className="font-medium text-slate-900 dark:text-white">
                  {viewingDeadline.contactName}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Montant du contrat</dt>
                <dd className="font-semibold tabular-nums text-slate-900 dark:text-white">
                  {formatCurrency(viewingDeadline.contractAmount)}
                </dd>
              </div>
            </dl>
            <div className="mt-6 flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  const company = viewingDeadline.title.replace(/^Échéance contrat · /, '');
                  setViewingDeadline(null);
                  navigate(`/clients?q=${encodeURIComponent(company)}`);
                }}
                className="rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
              >
                Ouvrir la fiche client
              </button>
              <button
                type="button"
                onClick={() => setViewingDeadline(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Supprimer cet événement ?"
        description={`Voulez-vous vraiment supprimer « ${deleteTarget?.title || ''} » du calendrier ? Cette action est irréversible.`}
        loading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
