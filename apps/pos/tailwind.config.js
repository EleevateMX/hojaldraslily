import brandPreset from '@lily/brand/tailwind-preset'

/** @type {import('tailwindcss').Config} */
export default {
  presets: [brandPreset],
  content: ['./index.html', './src/**/*.{ts,tsx}', '../../packages/ui/src/**/*.{ts,tsx}'],
  plugins: [],
}
