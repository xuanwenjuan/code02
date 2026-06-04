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
        base: {
          950: "#0D0F12",
          900: "#15181E",
          850: "#1A1E26",
          800: "#222831",
          700: "#393E46",
          600: "#4B5563",
        },
        accent: {
          cyan: "#00E5CC",
          orange: "#FF6B35",
          gold: "#FFB800",
          purple: "#8B5CF6",
        },
        frame: {
          key: "#00E5CC",
          p: "#FFB800",
          b: "#8B5CF6",
        },
      },
      fontFamily: {
        mono: ["JetBrains Mono", "Consolas", "monospace"],
        sans: ["Noto Sans SC", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};
