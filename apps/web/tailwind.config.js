/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        studio: {
          bg: '#0c0d10',
          panel: '#13151a',
          surface: '#1a1d24',
          border: '#262a34',
          hover: '#222630',
          text: '#e6e8ef',
          muted: '#8b92a5',
          accent: '#6366f1',
          'accent-hover': '#5558e6',
          success: '#10b981',
          warning: '#f59e0b',
          danger: '#ef4444',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
    },
  },
  plugins: [],
};
