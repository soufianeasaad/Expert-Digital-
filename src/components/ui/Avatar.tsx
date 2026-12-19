import { useState } from 'react';
import { getInitials } from '../../utils/format';

interface AvatarProps {
  src?: string;
  name: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  sm: 'h-8 w-8 text-xs',
  md: 'h-9 w-9 text-xs',
  lg: 'h-12 w-12 text-sm',
  xl: 'h-16 w-16 text-lg',
};

const PALETTES = [
  'bg-blue-900 text-blue-100',
  'bg-slate-800 text-slate-100',
  'bg-sky-900 text-sky-100',
  'bg-indigo-900 text-indigo-100',
  'bg-slate-700 text-white',
];

function pickPalette(name: string): string {
  let sum = 0;
  for (let i = 0; i < name.length; i += 1) {
    sum += name.charCodeAt(i);
  }
  return PALETTES[sum % PALETTES.length];
}

export function Avatar({ src, name, size = 'md' }: AvatarProps) {
  const [failed, setFailed] = useState(false);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`${SIZE_CLASSES[size]} shrink-0 rounded-full object-cover ring-1 ring-slate-200 dark:ring-slate-700`}
      />
    );
  }

  return (
    <div
      aria-label={name}
      className={`${SIZE_CLASSES[size]} ${pickPalette(name)} flex shrink-0 items-center justify-center rounded-full font-semibold tracking-tight ring-1 ring-black/5 dark:ring-white/10`}
    >
      {getInitials(name)}
    </div>
  );
}
