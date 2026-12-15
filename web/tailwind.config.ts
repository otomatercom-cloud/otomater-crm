import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: { DEFAULT: "#081C2D", 700: "#0d2a42", 600: "#123a59" },
        emerald: { DEFAULT: "#1F7A63", dark: "#175f4d", soft: "#e4f2ee" },
        soft: "#F5F7FA",
        cool: { DEFAULT: "#9AA3A8", light: "#e3e7ea" },
      },
      boxShadow: { card: "0 1px 2px rgba(8,28,45,.06), 0 1px 3px rgba(8,28,45,.05)" },
      borderRadius: { xl: "0.9rem" },
    },
  },
  plugins: [],
};
export default config;
