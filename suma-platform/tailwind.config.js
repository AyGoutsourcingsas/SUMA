/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Color de marca SUMA. Azul corporativo sobrio (menos saturado que el
        // índigo anterior): profesional y serio, no "chillón".
        suma: {
          50:  '#eef4fb',
          100: '#d8e6f5',
          200: '#b6cfeb',
          300: '#86afdb',
          400: '#5287c6',
          500: '#2f68ac',
          600: '#255391',   // acento principal
          700: '#204376',
          800: '#1e3a63',
          900: '#1d3253',
          950: '#132037',
        },
        // Acentos de apoyo (chips de estado, gráficos).
        accent2: '#7c8aa5',   // slate
        accent3: '#0e9f8f',   // teal sobrio
        // Superficies: slate frío, no negro puro (más profesional en oscuro).
        ink: {
          DEFAULT: '#0f141b',  // fondo oscuro
          800: '#161c24',      // superficie oscura
          700: '#1e2630',      // superficie oscura 2
          border: '#2a3340',   // borde oscuro
        },
      },
      fontFamily: {
        // Cuerpo: Inter (legible, profesional, neutro).
        sans: ['Inter', 'system-ui', 'sans-serif'],
        // Títulos: Plus Jakarta Sans (moderna, sobria; no se ve "estirada").
        heading: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        xl: '0.875rem',   // 14px — tarjetas
        '2xl': '1.125rem', // 18px — modales/paneles
      },
      boxShadow: {
        // Sombras suaves y sutiles (minimalismo): poca difusión, baja opacidad.
        card: '0 1px 2px rgba(16, 24, 40, 0.04), 0 1px 3px rgba(16, 24, 40, 0.06)',
        'card-hover': '0 4px 12px rgba(16, 24, 40, 0.08)',
        pop: '0 8px 32px rgba(16, 24, 40, 0.16)',
      },
    },
  },
  plugins: [],
}
