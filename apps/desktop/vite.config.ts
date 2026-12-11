import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import { licenseNotices } from "../../scripts/supply/notices";

const host = process.env.TAURI_DEV_HOST;
const uiSrc = fileURLToPath(new URL("../../packages/ui/src", import.meta.url));
const contractsSrc = fileURLToPath(
	new URL("../../packages/contracts/src", import.meta.url)
);

// https://v2.tauri.app/start/frontend/vite/
export default defineConfig({
	build: {
		// Tauri uses Chromium on Windows and WebKit on macOS / Linux.
		minify: process.env.TAURI_ENV_DEBUG ? false : "oxc",
		sourcemap: Boolean(process.env.TAURI_ENV_DEBUG),
		target:
			process.env.TAURI_ENV_PLATFORM === "windows" ? "chrome105" : "safari15",
	},
	clearScreen: false,
	envPrefix: ["VITE_", "TAURI_ENV_"],
	plugins: [
		react(),
		tailwindcss(),
		// dist/THIRD_PARTY_NOTICES.txt (Settings → Open-source licenses).
		licenseNotices({ product: "titan.tf desktop" }),
	],
	resolve: {
		alias: [
			{
				find: /^@hype\/ui\/components\/(?<subpath>.*)$/u,
				replacement: `${uiSrc}/components/$1.tsx`,
			},
			{
				find: /^@hype\/ui\/hooks\/(?<subpath>.*)$/u,
				replacement: `${uiSrc}/hooks/$1.ts`,
			},
			{
				find: /^@hype\/ui\/lib\/(?<subpath>.*)$/u,
				replacement: `${uiSrc}/lib/$1.ts`,
			},
			// Shared, dependency-free client modules (live stream); source only.
			{
				find: /^@hype\/contracts\/(?<subpath>.*)$/u,
				replacement: `${contractsSrc}/$1.ts`,
			},
			{
				find: "@",
				replacement: fileURLToPath(new URL("./src", import.meta.url)),
			},
		],
	},
	server: {
		hmr: host ? { host, port: 1421, protocol: "ws" } : undefined,
		host: host || false,
		port: 1420,
		strictPort: true,
		watch: { ignored: ["**/src-tauri/**"] },
	},
});
