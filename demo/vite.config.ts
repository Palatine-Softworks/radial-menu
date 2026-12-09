import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Relative base, so the built demo works from any path (GitHub Pages included).
export default defineConfig({ base: "./", plugins: [react()], build: { outDir: "dist" } });
