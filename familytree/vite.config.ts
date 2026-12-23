import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Relative paths, so the built site works from any folder (such as GitHub Pages' /kinweb/).
export default defineConfig({ base: "./", plugins: [react()] });
