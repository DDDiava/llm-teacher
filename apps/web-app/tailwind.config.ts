import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./hooks/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
    "./providers/**/*.{ts,tsx}",
    "./types/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "#050816",
        foreground: "#e5eef8",
        panel: "#0f172a",
        "panel-border": "rgba(148, 163, 184, 0.18)",
        accent: "#22d3ee",
        "accent-strong": "#60a5fa",
        muted: "#94a3b8",
      },
      boxShadow: {
        glow: "0 0 0 1px rgba(34, 211, 238, 0.18), 0 12px 32px rgba(2, 8, 23, 0.5)",
      },
      backgroundImage: {
        "grid-radial": "radial-gradient(circle at top, rgba(96, 165, 250, 0.18), transparent 38%), linear-gradient(rgba(15, 23, 42, 0.8), rgba(15, 23, 42, 0.96))",
      },
    },
  },
  plugins: [],
};

export default config;
