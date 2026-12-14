import brandPreset from '@lily/brand/tailwind-preset'

/** @type {import('tailwindcss').Config} */
export default {
  presets: [brandPreset],
  // packages/ui va aqui porque CandadoDeEstacion (el PIN) vive ahi: sin esta
  // linea Tailwind no genera sus clases y el teclado sale en una columna.
  content: ['./index.html', './src/**/*.{ts,tsx}', './mirar/**/*.{html,tsx}', '../../packages/ui/src/**/*.{ts,tsx}'],
  plugins: [],
}
