interface MayaAvatarProps {
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_CLASSES: Record<NonNullable<MayaAvatarProps['size']>, string> = {
  sm: 'w-7 h-7 text-xs',
  md: 'w-9 h-9 text-sm',
  lg: 'w-12 h-12 text-base',
};

export function MayaAvatar({ size = 'md' }: MayaAvatarProps) {
  return (
    <div
      role="img"
      aria-label="Maya"
      className={`${SIZE_CLASSES[size]} shrink-0 rounded-full bg-maya-500 text-white font-display font-bold flex items-center justify-center shadow-sm select-none`}
    >
      M
    </div>
  );
}
