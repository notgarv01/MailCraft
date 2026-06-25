/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        background: '#0B0B0F',      // Primary Surface (Deep Obsidian)
        card: '#14141F',            // Component Card Base (Slightly lighter contrast)
        accent: '#00E5FF',          // Active High Neon (Cyber Cyan)
        critical: '#FF2A54',        // System Critical States (High warning)
      },
      fontFamily: {
        sans: ['Inter', 'Roboto', 'sans-serif'],
      }
    },
  },
  plugins: [],
}
