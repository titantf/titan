// Runtime probe of the Expo app's web target (apps/native) — see README.md.
import { existsSync } from "node:fs";

import { defineConfig } from "@playwright/test";

const chromium =
	process.env.E2E_CHROMIUM ??
	[
		"/opt/pw-browsers/chromium-1194/chrome-linux/chrome",
		"/opt/pw-browsers/chromium",
	].find((p) => existsSync(p));

export default defineConfig({
	forbidOnly: true,
	fullyParallel: false,
	outputDir: process.env.NATIVE_PROBE_OUT ?? "/tmp/native-probe-results",
	reporter: [["list"]],
	retries: 0,
	testDir: ".",
	testMatch: "*.spec.ts",
	timeout: 90_000,
	use: {
		baseURL: process.env.NATIVE_WEB_URL ?? "http://localhost:3302",
		launchOptions: chromium ? { executablePath: chromium } : {},
		screenshot: "only-on-failure",
		trace: "off",
		viewport: { height: 844, width: 390 },
	},
	workers: 1,
});
