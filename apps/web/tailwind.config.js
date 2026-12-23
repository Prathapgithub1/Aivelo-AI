/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        aivelo: {
          bg: '#F7F6F2',
          surface: '#FFFFFF',
          ink: '#202033',
          muted: '#777786',
          accent: '#7167F5',
          'accent-hover': '#5E53E5',
          primary: '#5144D3',
          lavender: '#EEECFF',
          hairline: '#EBEAE5',
          'active-border': '#E4E3DD',
          success: '#10B981',
          'success-bg': '#ECFDF5',
          warning: '#F59E0B',
          'warning-bg': '#FFFBEB',
          info: '#6366F1',
          'info-bg': '#EEF2FF',
        },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 3px rgba(32, 32, 51, 0.04)',
        'card-hover': '0 4px 12px rgba(32, 32, 51, 0.05)',
      },
    },
  },
  plugins: [],
};
