/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        studio: {
          bg: '#0C0D10',
          panel: '#131419',
          surface: '#191B22',
          elevated: '#20222B',
          border: '#292C36',
          'border-strong': '#363A47',
          hover: '#20222B',
          text: '#F4F4F5',
          secondary: '#A1A1AA',
          muted: '#71717A',
          accent: '#8B5CF6',
          'accent-soft': '#A78BFA',
          'accent-hover': '#A78BFA',
          success: '#22C55E',
          warning: '#F59E0B',
          danger: '#EF4444',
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
