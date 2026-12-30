export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      lineHeight: { snug: '1.45' },
      colors: {
        brand: {
          50: 'rgb(var(--brand-50) / <alpha-value>)', 100: 'rgb(var(--brand-100) / <alpha-value>)', 200: 'rgb(var(--brand-200) / <alpha-value>)', 300: 'rgb(var(--brand-300) / <alpha-value>)',
          400: 'rgb(var(--brand-400) / <alpha-value>)', 500: 'rgb(var(--brand-500) / <alpha-value>)', 600: 'rgb(var(--brand-600) / <alpha-value>)', 700: 'rgb(var(--brand-700) / <alpha-value>)',
          800: 'rgb(var(--brand-800) / <alpha-value>)', 900: 'rgb(var(--brand-900) / <alpha-value>)', 950: 'rgb(var(--brand-950) / <alpha-value>)',
        },
        plum: {
          50: 'rgb(var(--plum-50) / <alpha-value>)', 100: 'rgb(var(--plum-100) / <alpha-value>)', 200: 'rgb(var(--plum-200) / <alpha-value>)', 300: 'rgb(var(--plum-300) / <alpha-value>)',
          400: 'rgb(var(--plum-400) / <alpha-value>)', 500: 'rgb(var(--plum-500) / <alpha-value>)', 600: 'rgb(var(--plum-600) / <alpha-value>)', 700: 'rgb(var(--plum-700) / <alpha-value>)',
          800: 'rgb(var(--plum-800) / <alpha-value>)', 900: 'rgb(var(--plum-900) / <alpha-value>)', 950: 'rgb(var(--plum-950) / <alpha-value>)',
        },
        ink: {
          50: '#f6f7f9', 100: '#eceef2', 200: '#d5d9e2', 300: '#b0b8c9',
          400: '#8590a8', 500: '#66708b', 600: '#515a72', 700: '#42495d',
          800: '#393f4f', 900: '#1f2330', 950: '#14161f',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'Segoe UI', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(16,24,40,.04), 0 1px 3px rgba(16,24,40,.06)',
        pop: '0 12px 32px -8px rgba(16,24,40,.18)',
      },
    },
  },
  plugins: [],
};
