import { CheckCircle2, Clock, MinusCircle } from 'lucide-react';
import type { ClientStatus, StaffStatus } from '../../types';

interface StatusLabelProps {
  status: StaffStatus | ClientStatus;
}

export function StatusLabel({ status }: StatusLabelProps) {
  if (status === 'Actif') {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        <span>Actif</span>
      </span>
    );
  }
  if (status === 'En attente') {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-amber-700 dark:text-amber-400">
        <Clock className="h-3.5 w-3.5 shrink-0" />
        <span>En attente</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-slate-500 dark:text-slate-400">
      <MinusCircle className="h-3.5 w-3.5 shrink-0" />
      <span>Inactif</span>
    </span>
  );
}
