/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', "system-ui", "-apple-system", "sans-serif"],
        display: ['"Fraunces"', "Georgia", "serif"],
      },
      colors: {
        spark: {
          canvas: "#FFFFFF",
          rail: "#F8FAFC",
          ink: "#0F172A",
          muted: "#475569",
          border: "#E2E8F0",
          accent: "#1D4ED8",
          healthy: "#047857",
          caution: "#B45309",
          friction: "#BE123C",
        },
      },
    },
  },
  plugins: [],
};
