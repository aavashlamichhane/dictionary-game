import { useState, useEffect, useCallback } from 'react';
import type React from 'react';

export type Theme = 'light' | 'dark';

type DocumentWithTransition = Document & {
  startViewTransition?: (callback: () => void) => {
    ready: Promise<void>;
  };
};

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => {
    if (typeof window === 'undefined') return 'light';
    const saved = localStorage.getItem('wordchain_theme');
    if (saved === 'light' || saved === 'dark') return saved;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('wordchain_theme', theme);
  }, [theme]);

  const toggleTheme = useCallback(
    (event?: React.MouseEvent) => {
      const next: Theme = theme === 'dark' ? 'light' : 'dark';
      const doc = document as DocumentWithTransition;
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

      if (!doc.startViewTransition || reducedMotion) {
        setTheme(next);
        return;
      }

      const x = event?.clientX ?? window.innerWidth - 72;
      const y = event?.clientY ?? 28;
      const endRadius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      );

      const transition = doc.startViewTransition(() => {
        document.documentElement.classList.toggle('dark', next === 'dark');
        localStorage.setItem('wordchain_theme', next);
        setTheme(next);
      });

      transition.ready
        .then(() => {
          document.documentElement.animate(
            {
              clipPath: [
                `circle(0px at ${x}px ${y}px)`,
                `circle(${endRadius}px at ${x}px ${y}px)`
              ]
            },
            {
              duration: 520,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              pseudoElement: '::view-transition-new(root)'
            }
          );
        })
        .catch(() => {
          // Ignore if view transition was aborted
        });
    },
    [theme]
  );

  return { theme, setTheme, toggleTheme };
}
