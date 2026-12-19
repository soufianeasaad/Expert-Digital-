interface BrandMarkProps {
  compact?: boolean;
  logoUrl?: string;
  companyName?: string;
  inverted?: boolean;
}

export function BrandMark({
  compact = false,
  logoUrl,
  companyName = 'Expert Digital',
  inverted = true,
}: BrandMarkProps) {
  return (
    <div className="flex items-center gap-3 overflow-hidden">
      {logoUrl ? (
        <img
          src={logoUrl}
          alt={companyName}
          referrerPolicy="no-referrer"
          className="h-9 w-9 shrink-0 rounded-lg object-cover ring-1 ring-white/15"
        />
      ) : (
        <svg
          width="36"
          height="36"
          viewBox="0 0 36 36"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect width="36" height="36" rx="9" fill="#2563EB" />
          <path
            d="M11 12.5H25M11 18H21M11 23.5H25"
            stroke="white"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <path
            d="M23.5 16L26 18L23.5 20"
            stroke="#93C5FD"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
      {!compact && (
        <span
          className={`truncate whitespace-nowrap text-[17px] font-bold tracking-tight ${
            inverted ? 'text-white' : 'text-slate-900 dark:text-white'
          }`}
        >
          {companyName}
        </span>
      )}
    </div>
  );
}
