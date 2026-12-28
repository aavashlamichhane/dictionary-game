/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Figtree"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        board: 'rgb(var(--color-board) / <alpha-value>)',
        surface: 'rgb(var(--color-surface) / <alpha-value>)',
        tray: 'rgb(var(--color-tray) / <alpha-value>)',
        line: 'rgb(var(--color-line) / <alpha-value>)',
        ink: {
          DEFAULT: 'rgb(var(--color-ink) / <alpha-value>)',
          strong: 'rgb(var(--color-ink-strong) / <alpha-value>)',
          muted: 'rgb(var(--color-ink-muted) / <alpha-value>)',
        },
        teal: {
          DEFAULT: 'rgb(var(--color-teal) / <alpha-value>)',
          hover: 'rgb(var(--color-teal-hover) / <alpha-value>)',
          dark: 'rgb(var(--color-teal-dark) / <alpha-value>)',
          text: 'rgb(var(--color-teal-text) / <alpha-value>)',
          tint: 'rgb(var(--color-teal-tint) / <alpha-value>)',
        },
        felt: {
          DEFAULT: 'rgb(var(--color-felt) / <alpha-value>)',
          dark: 'rgb(var(--color-felt-dark) / <alpha-value>)',
          tint: 'rgb(var(--color-felt-tint) / <alpha-value>)',
        },
        vermilion: {
          DEFAULT: 'rgb(var(--color-vermilion) / <alpha-value>)',
          dark: 'rgb(var(--color-vermilion-dark) / <alpha-value>)',
          tint: 'rgb(var(--color-vermilion-tint) / <alpha-value>)',
        },
        ochre: {
          DEFAULT: 'rgb(var(--color-ochre) / <alpha-value>)',
          dark: 'rgb(var(--color-ochre-dark) / <alpha-value>)',
          tint: 'rgb(var(--color-ochre-tint) / <alpha-value>)',
        },
        onaccent: 'rgb(var(--color-on-accent) / <alpha-value>)',
      },
      boxShadow: {
        'board-xs': '0 1px 2px var(--shadow-xs)',
        'board-sm': '0 2px 8px var(--shadow-sm), 0 1px 2px var(--shadow-xs)',
        'board-md': '0 8px 24px var(--shadow-md), 0 2px 6px var(--shadow-xs)',
        'board-lg': '0 18px 40px var(--shadow-lg), 0 4px 12px var(--shadow-sm)',
      },
      keyframes: {
        shake: {
          '0%, 100%': { transform: 'translateX(0)' },
          '20%, 60%': { transform: 'translateX(-5px)' },
          '40%, 80%': { transform: 'translateX(5px)' },
        },
        fadeIn: {
          '0%': { opacity: '0', transform: 'translateY(6px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        tilePop: {
          '0%': { opacity: '0', transform: 'scale(0.84) translateY(5px)' },
          '65%': { opacity: '1', transform: 'scale(1.04) translateY(-1px)' },
          '100%': { opacity: '1', transform: 'scale(1) translateY(0)' },
        },
        tileFlip: {
          '0%': { opacity: '0.4', transform: 'perspective(320px) rotateX(-55deg) scale(0.88)' },
          '65%': { opacity: '1', transform: 'perspective(320px) rotateX(10deg) scale(1.05)' },
          '100%': { opacity: '1', transform: 'perspective(320px) rotateX(0deg) scale(1)' },
        },
        scoreBurst: {
          '0%': { opacity: '0', transform: 'scale(0.7) translateY(6px)' },
          '60%': { opacity: '1', transform: 'scale(1.12) translateY(-2px)' },
          '100%': { opacity: '1', transform: 'scale(1) translateY(0)' },
        },
        spinDice: {
          '0%': { transform: 'rotate(0deg) scale(1)' },
          '50%': { transform: 'rotate(200deg) scale(1.18)' },
          '100%': { transform: 'rotate(360deg) scale(1)' },
        },
        twinkle: {
          '0%, 100%': { opacity: '0.4', transform: 'scale(0.85)' },
          '50%': { opacity: '1', transform: 'scale(1.15)' },
        },
        podiumRise: {
          '0%': { opacity: '0', transform: 'translateY(18px) scale(0.95)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        hudDrop: {
          '0%': { opacity: '0', transform: 'translateY(-12px) scale(0.97)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
      },
      animation: {
        shake: 'shake 0.36s ease-in-out',
        'fade-in': 'fadeIn 0.28s cubic-bezier(0.22, 1, 0.36, 1)',
        'tile-pop': 'tilePop 0.32s cubic-bezier(0.22, 1, 0.36, 1)',
        'tile-flip': 'tileFlip 0.42s cubic-bezier(0.22, 1, 0.36, 1)',
        'score-burst': 'scoreBurst 0.38s cubic-bezier(0.34, 1.56, 0.64, 1)',
        'spin-dice': 'spinDice 0.45s cubic-bezier(0.22, 1, 0.36, 1)',
        twinkle: 'twinkle 2.4s ease-in-out infinite',
        'podium-rise': 'podiumRise 0.5s cubic-bezier(0.22, 1, 0.36, 1) both',
        'hud-drop': 'hudDrop 0.24s cubic-bezier(0.22, 1, 0.36, 1) both',
      },
    },
  },
  plugins: [],
}
