import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const demo = !!process.env.VITE_DEMO;

/** The demo is hosted as a standalone page: name it and describe it. */
const demoPage: Plugin = {
  name: "demo-page",
  transformIndexHtml: (html) =>
    html.replace(
      /<title>.*<\/title>/,
      `<title>My Family Tree — demo</title>\n    <meta name="claude:search" content="A working demo of My Family Tree, a shared family-tree website, using invented sample families. Visitors switch between sample accounts to browse a family tree, a family web and a list of relatives, see photos, ages, occupations and places, see which details stay private, walk through paying to unlock a relative's emergency contact (no money is taken), review a possible duplicate profile and look at the moderation console. The tree is a gold-on-black art piece in the style of the FamilyTree logo. Nothing is saved.">`
    ),
};

export default defineConfig({
  plugins: [react(), ...(demo ? [demoPage] : [])],
  // The demo is served from wherever its files are put, so link them relatively.
  // Set DEMO_BASE (e.g. /family-tree/) when it lives in a folder of another site.
  base: demo ? process.env.DEMO_BASE ?? "./" : "/",
  build: demo ? { outDir: "dist-demo", emptyOutDir: true } : {},
  server: {
    port: 5173,
    proxy: { "/api": { target: "http://localhost:4000", changeOrigin: true } },
  },
});
