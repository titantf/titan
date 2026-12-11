// Loads the built extension (Chromium MV3) against a stub titan.tf API and
// checks the popup and background worker at runtime. Run from the repo root
// with `bun run test:e2e:extension`; see docs/TESTING.md.
import { defineConfig } from "@playwright/test";

export default defineConfig({
	forbidOnly: Boolean(process.env.CI),
	// One persistent browser profile with the extension per worker.
	fullyParallel: false,
	outputDir: "../test-results",
	reporter: "list",
	retries: process.env.CI ? 1 : 0,
	testDir: ".",
	timeout: 90_000,
	workers: 1,
});
