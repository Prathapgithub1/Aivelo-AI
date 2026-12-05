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
          accent: '#7167F5',
          lavender: '#EEECFF',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
