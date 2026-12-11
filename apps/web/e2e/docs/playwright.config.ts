// Playwright: runtime checks of the docs site (apps/fumadocs) against a
// production build. Run with `bun run test:e2e:docs` from the repo root
// (scripts/e2e-docs.ts builds, serves and stops it); see docs/TESTING.md.
import { existsSync } from "node:fs";

import { defineConfig } from "@playwright/test";

const executablePath =
	process.env.E2E_CHROMIUM ??
	(existsSync("/opt/pw-browsers/chromium")
		? "/opt/pw-browsers/chromium"
		: undefined);

export default defineConfig({
	forbidOnly: Boolean(process.env.CI),
	fullyParallel: true,
	outputDir: "../.output-docs",
	projects: [
		{ name: "docs-light", use: { colorScheme: "light" } },
		{ name: "docs-dark", use: { colorScheme: "dark" } },
	],
	reporter: process.env.CI
		? [["list"], ["html", { open: "never", outputFolder: "../.report-docs" }]]
		: "list",
	retries: process.env.CI ? 1 : 0,
	testDir: ".",
	testMatch: /docs\.spec\.ts/u,
	timeout: 60_000,
	use: {
		baseURL: process.env.DOCS_E2E_BASE_URL ?? "http://localhost:4105",
		launchOptions: executablePath ? { executablePath } : {},
		trace: process.env.CI ? "retain-on-failure" : "off",
		viewport: { height: 900, width: 1280 },
	},
	workers: process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : 4,
});
