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
        // Color de marca SUMA (acento principal). Índigo moderno y sobrio.
        suma: {
          50:  '#f0f4ff',
          100: '#e0e9ff',
          200: '#c7d7fe',
          300: '#a5bbfc',
          400: '#8196f8',
          500: '#6272f1',
          600: '#4f56e5',
          700: '#4044ca',
          800: '#3538a3',
          900: '#303481',
          950: '#1e1f4b',
        },
        // Acentos de apoyo (chips de estado, gráficos) — estilo minimalista pro.
        accent2: '#a259ff',   // púrpura
        accent3: '#00c9a7',   // verde menta
        // Superficies: neutros fríos para un look limpio en claro y oscuro.
        ink: {
          DEFAULT: '#0a0c10',  // fondo oscuro profundo
          800: '#111318',      // superficie oscura
          700: '#181c24',      // superficie oscura 2
          border: '#232733',   // borde oscuro
        },
      },
      fontFamily: {
        // Cuerpo: DM Sans (legible, profesional). Inter de respaldo.
        sans: ['"DM Sans"', 'Inter', 'system-ui', 'sans-serif'],
        // Títulos: Syne (carácter, moderno).
        heading: ['Syne', '"DM Sans"', 'system-ui', 'sans-serif'],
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
