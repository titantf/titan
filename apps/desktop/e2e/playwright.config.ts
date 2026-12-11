// Runtime checks of the desktop UI in a browser against the in-memory mock
// backend (src/lib/mock.ts, selected when not inside Tauri). Run from the repo
// root with `bun run test:e2e:desktop`; see docs/TESTING.md.
import { existsSync } from "node:fs";

import { defineConfig } from "@playwright/test";

const PORT = Number(process.env.DESKTOP_E2E_PORT ?? 1430);

const executablePath =
	process.env.E2E_CHROMIUM ??
	(existsSync("/opt/pw-browsers/chromium")
		? "/opt/pw-browsers/chromium"
		: undefined);

export default defineConfig({
	forbidOnly: Boolean(process.env.CI),
	fullyParallel: true,
	outputDir: "../test-results",
	reporter: process.env.CI
		? [
				["list"],
				["html", { open: "never", outputFolder: "../playwright-report" }],
			]
		: "list",
	retries: process.env.CI ? 1 : 0,
	testDir: ".",
	timeout: 60_000,
	use: {
		baseURL: `http://localhost:${PORT}`,
		launchOptions: executablePath ? { executablePath } : {},
		// tauri.conf.json `minWidth` × `minHeight`: the tightest layout.
		viewport: { height: 600, width: 900 },
	},
	webServer: {
		command: `bun x vite --port ${PORT} --strictPort`,
		cwd: "..",
		reuseExistingServer: !process.env.CI,
		timeout: 120_000,
		url: `http://localhost:${PORT}`,
	},
});
