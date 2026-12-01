import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";

// Workshop-only Vite configuration: no app PWA, server or vendor chunks.
export default defineConfig({ plugins: [tailwindcss()] });
