/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        studio: {
          bg: '#101014',
          panel: '#19191F',
          surface: '#222229',
          elevated: '#262630',
          border: '#30303A',
          'border-strong': '#3D3D4A',
          hover: '#2B2B35',
          text: '#F4F4F5',
          secondary: '#A1A1AA',
          muted: '#71717A',
          accent: '#8B5CF6',
          'accent-soft': '#A78BFA',
          'accent-hover': '#7C3AED',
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
