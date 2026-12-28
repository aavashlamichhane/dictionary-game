import React, { useRef, useState, useLayoutEffect, useEffect } from 'react';

export interface SlidingTabOption<T extends string> {
  id: T;
  label: string;
}

interface SlidingTabsProps<T extends string> {
  options: readonly SlidingTabOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  size?: 'xs' | 'sm' | 'md';
  fullWidth?: boolean;
  variant?: 'default' | 'accent';
}

/**
 * Liquid Glass segmented control with a spring-gliding frosted indicator thumb.
 */
export function SlidingTabs<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'sm',
  fullWidth = false,
  variant = 'default'
}: SlidingTabsProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [thumb, setThumb] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false
  });

  const measure = () => {
    const container = containerRef.current;
    const activeBtn = buttonRefs.current.get(value);
    if (!container || !activeBtn) return;
    setThumb({
      left: activeBtn.offsetLeft,
      width: activeBtn.offsetWidth,
      ready: true
    });
  };

  useLayoutEffect(() => {
    measure();
  }, [value, options.length]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(container);
    return () => ro.disconnect();
  }, [value]);

  const padClass =
    size === 'xs'
      ? 'px-2 py-1 text-xs'
      : size === 'md'
      ? 'px-3 py-2 text-sm'
      : 'px-2.5 py-1.5 text-xs';

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`relative overflow-hidden p-1 rounded-xl bg-tray/85 border border-line/85 shadow-[inset_0_1px_3px_rgba(0,0,0,0.12)] ${
        fullWidth ? 'grid' : 'inline-flex items-center'
      }`}
      style={fullWidth ? { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` } : undefined}
    >
      {/* Gliding Liquid Glass Indicator */}
      {thumb.ready && thumb.width > 0 && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute top-1 bottom-1 rounded-lg transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            variant === 'accent'
              ? 'bg-teal shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_3px_10px_rgba(10,58,67,0.35)]'
              : 'glass-thumb'
          }`}
          style={{
            left: `${thumb.left}px`,
            width: `${thumb.width}px`
          }}
        />
      )}

      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            ref={(el) => {
              if (el) buttonRefs.current.set(opt.id, el);
              else buttonRefs.current.delete(opt.id);
            }}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt.id)}
            className={`relative z-10 ${padClass} rounded-lg font-medium transition-colors duration-200 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal ${
              active
                ? variant === 'accent'
                  ? 'text-onaccent'
                  : 'text-ink'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
