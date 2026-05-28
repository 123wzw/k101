/** @type {import('tailwindcss').Config} */

export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    container: {
      center: true,
    },
    extend: {
      colors: {
        "cyan-glow": "#00f0ff",
        "alert-red": "#ff3366",
        "dark-bg": "#0a0e17",
        "dark-card": "#111827",
        "dark-row": "#1a1f2e",
      },
      fontFamily: {
        mono: ['"JetBrains Mono"', "monospace"],
        sans: ['"DM Sans"', "sans-serif"],
      },
      animation: {
        "highlight-fade": "highlight-fade 2s ease-out forwards",
      },
    },
  },
  plugins: [],
};
