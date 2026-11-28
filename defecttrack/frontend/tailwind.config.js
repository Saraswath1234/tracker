/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Public Sans"', "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
      },
      colors: {
        navy: { 950: "#0F1A30", 900: "#15233F", 800: "#1D2F52", 700: "#2A3F68", 300: "#9FB0CE", 200: "#C7D2E6" },
        brand: {
          700: "rgb(var(--color-brand-700) / <alpha-value>)",
          600: "rgb(var(--color-brand-600) / <alpha-value>)",
          100: "rgb(var(--color-brand-100) / <alpha-value>)",
          50: "rgb(var(--color-brand-50) / <alpha-value>)",
        },
        canvas: "rgb(var(--color-canvas) / <alpha-value>)",
        line: "rgb(var(--color-line) / <alpha-value>)",
        ink: "rgb(var(--color-ink) / <alpha-value>)",
        muted: "rgb(var(--color-muted) / <alpha-value>)",
        danger: {
          600: "rgb(var(--color-danger-600) / <alpha-value>)",
          50: "rgb(var(--color-danger-50) / <alpha-value>)",
        },
        success: {
          600: "rgb(var(--color-success-600) / <alpha-value>)",
          50: "rgb(var(--color-success-50) / <alpha-value>)",
        },
      },
      fontSize: { "2xs": ["0.6875rem", "1rem"] },
    },
  },
  plugins: [],
};
