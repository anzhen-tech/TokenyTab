import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// MV3 multi-entry build: HTML pages (newtab, sidepanel, offscreen) plus the module service worker.
// The service worker must keep a fixed filename (manifest.json references background.js) and must
// never pull in pi-ai: service workers forbid dynamic import(), which pi-ai uses for lazy SDK chunks.
// All AI work runs in extension pages (newtab, sidepanel, offscreen document).
export default defineConfig(({ mode }) => ({
	plugins: [react()],
	base: "",
	build: {
		outDir: "dist",
		emptyOutDir: true,
		target: "chrome120",
		sourcemap: mode === "development",
		minify: mode !== "development",
		modulePreload: { polyfill: false },
		rollupOptions: {
			input: {
				newtab: resolve(import.meta.dirname, "newtab.html"),
				sidepanel: resolve(import.meta.dirname, "sidepanel.html"),
				offscreen: resolve(import.meta.dirname, "offscreen.html"),
				background: resolve(import.meta.dirname, "src/background/index.ts"),
			},
			output: {
				entryFileNames: (chunk) => (chunk.name === "background" ? "background.js" : "assets/[name]-[hash].js"),
			},
		},
	},
}));
