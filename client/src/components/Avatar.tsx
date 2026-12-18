import { getAvatarPreset } from '../data/avatars';
import { cn } from '../utils/cn';

interface AvatarProps {
  avatarId: string;
  name?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  sm: 'w-8 h-8',
  md: 'w-10 h-10',
  lg: 'w-14 h-14',
  xl: 'w-20 h-20',
};

function renderAvatarGlyph(id: string, accent: string) {
  switch (id) {
    case 'apricot':
      return (
        <g fill={accent}>
          <circle cx="24" cy="14" r="5" />
          <circle cx="34" cy="21" r="5" />
          <circle cx="30" cy="33" r="5" />
          <circle cx="18" cy="33" r="5" />
          <circle cx="14" cy="21" r="5" />
          <circle cx="24" cy="24" r="4" fill="#991B1B" />
        </g>
      );
    case 'peach':
      return (
        <g fill={accent}>
          <ellipse cx="24" cy="14" rx="4.5" ry="6" />
          <ellipse cx="33" cy="22" rx="6" ry="4.5" />
          <ellipse cx="29" cy="32" rx="4.5" ry="6" />
          <ellipse cx="19" cy="32" rx="4.5" ry="6" />
          <ellipse cx="15" cy="22" rx="6" ry="4.5" />
          <circle cx="24" cy="24" r="4" fill="#FDE047" />
        </g>
      );
    case 'jade':
      return (
        <g>
          <polygon points="24,10 36,24 24,38 12,24" fill={accent} />
          <polygon points="24,16 30,24 24,32 18,24" fill="#A7F3D0" />
        </g>
      );
    case 'drum':
      return (
        <g>
          <ellipse cx="24" cy="24" rx="13" ry="10" fill={accent} />
          <ellipse cx="24" cy="19" rx="11" ry="5" fill="#FEF3C7" stroke="#78350F" strokeWidth="2" />
          <path d="M13 24 Q24 30 35 24" stroke="#FEF3C7" strokeWidth="2" fill="none" />
        </g>
      );
    case 'lion':
      return (
        <g>
          <circle cx="24" cy="25" r="12" fill={accent} />
          <circle cx="19" cy="23" r="3" fill="#FFFBEB" />
          <circle cx="29" cy="23" r="3" fill="#FFFBEB" />
          <circle cx="19" cy="23" r="1.4" fill="#1F2937" />
          <circle cx="29" cy="23" r="1.4" fill="#1F2937" />
          <path d="M18 30 Q24 35 30 30" stroke="#FDE047" strokeWidth="2.5" strokeLinecap="round" fill="none" />
          <polygon points="24,9 28,15 20,15" fill="#F59E0B" />
        </g>
      );
    case 'carp':
      return (
        <g>
          <ellipse cx="23" cy="24" rx="11" ry="7" fill={accent} />
          <polygon points="33,24 40,17 40,31" fill={accent} />
          <circle cx="17" cy="22" r="2" fill="#FFFFFF" />
        </g>
      );
    case 'fan':
      return (
        <g>
          <path d="M10 29 A16 16 0 0 1 38 29 L24 35 Z" fill={accent} />
          <line x1="24" y1="35" x2="17" y2="17" stroke="#FEF9C3" strokeWidth="1.5" />
          <line x1="24" y1="35" x2="24" y2="14" stroke="#FEF9C3" strokeWidth="1.5" />
          <line x1="24" y1="35" x2="31" y2="17" stroke="#FEF9C3" strokeWidth="1.5" />
        </g>
      );
    case 'hat':
      return (
        <g>
          <polygon points="24,12 40,31 8,31" fill={accent} />
          <line x1="16" y1="22" x2="32" y2="22" stroke="#FEFCE8" strokeWidth="1.5" />
          <line x1="12" y1="27" x2="36" y2="27" stroke="#FEFCE8" strokeWidth="1.5" />
        </g>
      );
    case 'moon':
      return (
        <g>
          <circle cx="24" cy="24" r="11" fill={accent} />
          <circle cx="29" cy="21" r="9" fill="#FEF9C3" />
        </g>
      );
    case 'lantern':
    default:
      return (
        <g>
          <rect x="19" y="10" width="10" height="3" rx="1.5" fill="#78350F" />
          <rect x="13" y="13" width="22" height="20" rx="10" fill={accent} />
          <line x1="24" y1="13" x2="24" y2="33" stroke="#FEF3C7" strokeWidth="1.5" />
          <rect x="19" y="33" width="10" height="3" rx="1.5" fill="#78350F" />
          <line x1="24" y1="36" x2="24" y2="41" stroke={accent} strokeWidth="2" />
        </g>
      );
  }
}

export function Avatar({ avatarId, name, size = 'md', className }: AvatarProps) {
  const preset = getAvatarPreset(avatarId);

  return (
    <div
      className={cn(
        'relative inline-flex items-center justify-center rounded-full shrink-0 border border-black/10 dark:border-white/10 overflow-hidden',
        SIZE_CLASSES[size],
        className
      )}
      style={{ backgroundColor: preset.bgLight }}
      title={name ?? preset.label}
      aria-label={name ? `Ảnh đại diện của ${name}` : preset.label}
    >
      <svg viewBox="0 0 48 48" className="w-full h-full">
        {renderAvatarGlyph(preset.id, preset.accent)}
      </svg>
    </div>
  );
}
