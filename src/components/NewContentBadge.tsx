import React from 'react';

interface NewContentBadgeProps {
  /**
   * 'floating': Sits cleanly on the top-right card border edge (for unclipped padded cards).
   * 'inset': Sits inside the top-right corner of media/banner headers (for overflow-hidden cards).
   */
  variant?: 'floating' | 'inset';
  className?: string;
}

export const NewContentBadge: React.FC<NewContentBadgeProps> = ({
  variant = 'floating',
  className = '',
}) => {
  const positionClass =
    variant === 'inset'
      ? 'top-2.5 right-2.5 sm:top-3 sm:right-3'
      : '-top-4 right-3 sm:-top-4.5 sm:right-3.5';

  return (
    <span
      aria-label="Nội dung mới thêm"
      className={`new-content-badge pointer-events-none select-none absolute ${positionClass} z-20 overflow-hidden inline-flex items-center gap-2 px-4 py-1.5 sm:px-5 sm:py-2 rounded-2xl border-2 border-white/95 ring-2 ring-amber-200/45 text-white font-display font-black text-base sm:text-lg leading-none tracking-[0.14em] uppercase whitespace-nowrap ${className}`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="currentColor"
        className="new-content-badge-star relative z-10 w-4 h-4 sm:w-4.5 sm:h-4.5 shrink-0 text-amber-100"
      >
        <path d="M12 1.5l2.65 6.85L21.5 11l-6.85 2.65L12 20.5l-2.65-6.85L2.5 11l6.85-2.65L12 1.5z" />
      </svg>
      <span className="new-content-badge-label relative z-10">MỚI</span>
    </span>
  );
};
