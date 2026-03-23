/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'sans-serif'],
        display: ['Outfit', 'sans-serif'],
      },
      colors: {
        background: '#f8fafc', // Slate 50 (very light gray/white)
        surface: {
          light: 'rgba(255, 255, 255, 0.9)',
          DEFAULT: 'rgba(255, 255, 255, 0.7)',
          dark: 'rgba(255, 255, 255, 0.5)',
        },
        brand: {
          light: '#60a5fa', // blue-400
          DEFAULT: '#3b82f6', // blue-500
          dark: '#2563eb', // blue-600
        },
        neon: {
          cyan: '#06b6d4', // cyan-500 (more visible on white)
          pink: '#ec4899', // pink-500
          purple: '#a855f7', // purple-500
        }
      },
      backdropBlur: {
        xs: '2px',
        md: '12px',
        lg: '16px',
        xl: '24px',
        '2xl': '40px',
      },
      boxShadow: {
        'glass-sm': '0 2px 10px rgba(0, 0, 0, 0.05)',
        'glass': '0 8px 32px 0 rgba(0, 0, 0, 0.08)',
        'glass-lg': '0 12px 40px 0 rgba(0, 0, 0, 0.12)',
        'neon-cyan': '0 0 15px rgba(6, 182, 212, 0.4)',
        'neon-pink': '0 0 15px rgba(236, 72, 153, 0.4)',
      },
      animation: {
        'ken-burns': 'ken-burns 20s ease-out infinite alternate',
        'float': 'float 6s ease-in-out infinite',
        'pulse-slow': 'pulse 4s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
      keyframes: {
        'ken-burns': {
          '0%': { transform: 'scale(1) translate(0, 0)' },
          '100%': { transform: 'scale(1.05) translate(-1%, -1%)' },
        },
        'float': {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-10px)' },
        }
      }
    },
  },
  plugins: [],
}
