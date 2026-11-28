/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        'avax-red': '#E84142',
        'avax-dark': '#1A1A2E',
        'avax-darker': '#0F0F1A',
        'avax-card': '#16213E',
        'avax-border': '#1E3A5F',
      },
    },
  },
  plugins: [],
}
