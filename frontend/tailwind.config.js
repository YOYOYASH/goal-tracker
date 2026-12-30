/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter"', "system-ui", "-apple-system", "sans-serif"],
        display: ['"Instrument Sans"', '"Inter"', "system-ui", "sans-serif"],
      },
      colors: {
        spark: {
          canvas: "rgb(var(--spark-canvas) / <alpha-value>)",
          rail: "rgb(var(--spark-rail) / <alpha-value>)",
          subtle: "rgb(var(--spark-subtle) / <alpha-value>)",
          ink: "rgb(var(--spark-ink) / <alpha-value>)",
          muted: "rgb(var(--spark-muted) / <alpha-value>)",
          border: "rgb(var(--spark-border) / <alpha-value>)",
          accent: "rgb(var(--spark-accent) / <alpha-value>)",
          healthy: "rgb(var(--spark-healthy) / <alpha-value>)",
          caution: "rgb(var(--spark-caution) / <alpha-value>)",
          friction: "rgb(var(--spark-friction) / <alpha-value>)",
        },
      },
    },
  },
  plugins: [],
};
