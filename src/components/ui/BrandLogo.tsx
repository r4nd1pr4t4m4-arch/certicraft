import { useId } from 'react';

interface BrandLogoProps {
  variant?: 'full' | 'mark';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  sm: { icon: 28, text: 'text-base' },
  md: { icon: 34, text: 'text-lg' },
  lg: { icon: 42, text: 'text-xl' },
} as const;

export function BrandLogo({
  variant = 'full',
  size = 'md',
  className = '',
}: BrandLogoProps) {
  const uid = useId().replace(/:/g, '');
  const { icon, text } = SIZE_MAP[size];

  const bgId = `cc-bg-${uid}`;
  const goldId = `cc-gold-${uid}`;
  const ribbonId = `cc-ribbon-${uid}`;

  return (
    <span className={`inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0 ${className}`}>
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 48 48"
        width={icon}
        height={icon}
        fill="none"
        aria-hidden={variant === 'full'}
        role={variant === 'mark' ? 'img' : undefined}
        aria-label={variant === 'mark' ? 'myCertiCraft' : undefined}
        className="shrink-0 drop-shadow-[0_1px_2px_rgba(79,70,229,0.22)]"
      >
        <defs>
          <linearGradient id={bgId} x1="4" y1="2" x2="44" y2="46" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#312E81" />
            <stop offset="52%" stopColor="#4F46E5" />
            <stop offset="100%" stopColor="#6366F1" />
          </linearGradient>
          <linearGradient id={goldId} x1="26" y1="22" x2="38" y2="36" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FDE047" />
            <stop offset="48%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#D97706" />
          </linearGradient>
          <linearGradient id={ribbonId} x1="27" y1="33" x2="37" y2="40" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#B45309" />
          </linearGradient>
        </defs>

        <rect x="2" y="2" width="44" height="44" rx="12" fill={`url(#${bgId})`} />
        <rect
          x="2.75"
          y="2.75"
          width="42.5"
          height="42.5"
          rx="11.25"
          stroke="#FFFFFF"
          strokeOpacity="0.18"
          strokeWidth="1.2"
        />

        <path
          d="M13 9.5 H33 C34.933 9.5 36.5 11.067 36.5 13 V21.2 A9 9 0 0 0 23.75 32.6 H13 C11.067 32.6 9.5 31.033 9.5 29.1 V13 C9.5 11.067 11.067 9.5 13 9.5 Z"
          fill="#FFFFFF"
        />

        <rect x="13.8" y="14.2" width="14.4" height="2.6" rx="1.3" fill="#4F46E5" />
        <rect x="13.8" y="19.2" width="9.6" height="2.2" rx="1.1" fill="#A5B4FC" />
        <rect x="13.8" y="25.2" width="6.4" height="2.2" rx="1.1" fill="#C7D2FE" />

        <path
          d="M28.2 32.8 L26.5 39.8 L29.7 38.0 L31.3 39.6 L31.7 33.8 Z"
          fill={`url(#${ribbonId})`}
        />
        <path
          d="M35.8 32.8 L37.5 39.8 L34.3 38.0 L32.7 39.6 L32.3 33.8 Z"
          fill={`url(#${ribbonId})`}
        />

        <circle cx="32" cy="29" r="6.8" fill={`url(#${goldId})`} />
        <circle
          cx="32"
          cy="29"
          r="4.9"
          stroke="#FFFBEB"
          strokeOpacity="0.55"
          strokeWidth="0.9"
        />
        <path
          d="M29.4 29.1 L31.2 30.9 L34.9 27.1"
          stroke="#FFFFFF"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {variant === 'full' && (
        <span className={`${text} font-bold tracking-tight leading-none`}>
          <span className="font-semibold text-indigo-600 dark:text-indigo-400">my</span>
          <span className="text-zinc-900 dark:text-zinc-50">Certi</span>
          <span className="text-indigo-600 dark:text-indigo-400">Craft</span>
        </span>
      )}
    </span>
  );
}
