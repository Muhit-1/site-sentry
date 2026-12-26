import { TONE_STROKE, TONE_TEXT, type Shape, type StatusLook } from '@/lib/monitor-ui';

export function StatusMark({ shape, color, size = 12 }: { shape: Shape; color: string; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 12 12', 'aria-hidden': true } as const;
  switch (shape) {
    case 'square':
      return (
        <svg {...common}>
          <rect x="1" y="1" width="10" height="10" fill={color} />
        </svg>
      );
    case 'triangle':
      return (
        <svg {...common}>
          <path d="M6 1 L11.5 11 L0.5 11 Z" fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" />
        </svg>
      );
    case 'pause':
      return (
        <svg {...common}>
          <rect x="2" y="1.5" width="2.8" height="9" fill={color} />
          <rect x="7.2" y="1.5" width="2.8" height="9" fill={color} />
        </svg>
      );
    case 'ring':
      return (
        <svg {...common}>
          <circle cx="6" cy="6" r="4.4" fill="none" stroke={color} strokeWidth="1.6" strokeDasharray="2.4 2" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="6" cy="6" r="5" fill={color} />
        </svg>
      );
  }
}

export function StatusBadge({ look, className = '' }: { look: StatusLook; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-medium ${TONE_TEXT[look.tone]} ${className}`}>
      <StatusMark shape={look.shape} color={TONE_STROKE[look.tone]} />
      {look.label}
    </span>
  );
}
