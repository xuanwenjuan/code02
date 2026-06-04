/** @type {import('tailwindcss').Config} */

export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        primary: {
          50: '#e6f7ff',
          100: '#b3e7ff',
          200: '#80d7ff',
          300: '#4dc7ff',
          400: '#1ab7ff',
          500: '#00d4ff',
          600: '#00a8cc',
          700: '#007c99',
          800: '#005066',
          900: '#002433',
        },
        accent: {
          50: '#fff1eb',
          100: '#ffd4c2',
          200: '#ffb799',
          300: '#ff9970',
          400: '#ff7c47',
          500: '#ff6b35',
          600: '#cc552a',
          700: '#994020',
          800: '#662a15',
          900: '#33150b',
        },
        dark: {
          50: '#e8e8ec',
          100: '#c4c4d0',
          200: '#9fa0b4',
          300: '#7b7c98',
          400: '#57587c',
          500: '#1a1a2e',
          600: '#151525',
          700: '#10101c',
          800: '#0a0a13',
          900: '#050509',
        }
      },
      fontFamily: {
        display: ['Space Grotesk', 'sans-serif'],
        body: ['Inter', 'sans-serif'],
      },
      animation: {
        'pulse-glow': 'pulse-glow 2s ease-in-out infinite',
        'float': 'float 3s ease-in-out infinite',
      },
      backdropBlur: {
        xs: '2px',
      },
    },
  },
  plugins: [],
};
