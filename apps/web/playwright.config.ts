// Playwright: route crawl (every page × role × theme × viewport) + key user
// journeys. Run everything (fresh build, seeded DB, servers) with
// `bun run test:e2e` from the repo root; see docs/TESTING.md.
import { existsSync } from "node:fs";

import { defineConfig, devices } from "@playwright/test";

import { BASE_URL, storageStateFor } from "./e2e/env";

const ROLES = ["signed-out", "user", "admin"] as const;
const THEMES = ["light", "dark"] as const;
const VIEWPORTS = {
	"390": { height: 844, width: 390 },
	"1440": { height: 900, width: 1440 },
} as const;

// The image matching @playwright/test is preinstalled in /opt/pw-browsers;
// fall back to the bundled-path lookup elsewhere (CI installs it).
const executablePath =
	process.env.E2E_CHROMIUM ??
	(existsSync("/opt/pw-browsers/chromium")
		? "/opt/pw-browsers/chromium"
		: undefined);

const stateFor = (role: (typeof ROLES)[number]) =>
	role === "signed-out" ? { cookies: [], origins: [] } : storageStateFor(role);

const crawlProjects = ROLES.flatMap((role) =>
	THEMES.flatMap((theme) =>
		(Object.keys(VIEWPORTS) as (keyof typeof VIEWPORTS)[]).map((viewport) => ({
			metadata: { role, theme, viewport },
			name: `crawl-${role}-${theme}-${viewport}`,
			testMatch: /crawl\.spec\.ts/,
			use: {
				colorScheme: theme,
				// The crawl records its own screenshot + JSON per visit; traces of
				// ~2k visits would cost >1 GB.
				screenshot: "off" as const,
				trace: "off" as const,
				hasTouch: viewport === "390",
				isMobile: viewport === "390",
				storageState: stateFor(role),
				viewport: VIEWPORTS[viewport],
			},
		}))
	)
);

// Staff two-step sign-in (e2e/two-step) switches a rule on for the whole site,
// so it is no part of a full run: it only exists when asked for, alone.
const twoStepProjects = process.env.E2E_TWO_STEP
	? [
			{
				name: "two-step",
				testMatch: /e2e\/two-step\/[^/]+\.spec\.ts$/,
				use: { ...devices["Desktop Chrome"], viewport: VIEWPORTS["1440"] },
			},
		]
	: [];

// Titan+ by card (e2e/polar) talks to Polar's sandbox: only when asked for, in
// .github/workflows/polar-sandbox.yml.
const polarProjects = process.env.E2E_POLAR
	? [
			{
				name: "polar",
				testMatch: /e2e\/polar\/[^/]+\.spec\.ts$/,
				use: { ...devices["Desktop Chrome"], viewport: VIEWPORTS["1440"] },
			},
		]
	: [];

export default defineConfig({
	forbidOnly: Boolean(process.env.CI),
	fullyParallel: true,
	globalSetup: "./e2e/global-setup.ts",
	outputDir: "./e2e/.output",
	projects: [
		...crawlProjects,
		...twoStepProjects,
		...polarProjects,
		{
			// A player signed in from the game (e2e/in-game, #1561), at the
			// size of the game's own browser on a 1080p screen.
			name: "in-game",
			testMatch: /e2e\/in-game\/[^/]+\.spec\.ts$/,
			use: {
				...devices["Desktop Chrome"],
				viewport: { height: 968, width: 1440 },
			},
		},
		{
			// Web performance regressions (e2e/webperf): CLS at 4x CPU, the
			// phone drawer's interaction cost, API calls per render.
			name: "webperf",
			testMatch: /e2e\/webperf\/[^/]+\.spec\.ts$/,
			use: { ...devices["Desktop Chrome"], viewport: VIEWPORTS["1440"] },
		},
		{
			// Accessibility regressions of the a11y sweep (e2e/a11y): focus
			// rings and recovery, zoom/reflow, live announcements, landmarks.
			name: "a11y",
			testMatch: /e2e\/a11y\/[^/]+\.spec\.ts$/,
			use: { ...devices["Desktop Chrome"], viewport: VIEWPORTS["1440"] },
		},
		{
			name: "flows",
			testMatch: /flows\/.*\.spec\.ts/,
			use: { ...devices["Desktop Chrome"], viewport: VIEWPORTS["1440"] },
		},
	],
	reporter: process.env.CI
		? [["list"], ["html", { open: "never", outputFolder: "./e2e/.report" }]]
		: [["line"], ["html", { open: "never", outputFolder: "./e2e/.report" }]],
	retries: 0,
	testDir: "./e2e",
	timeout: 90_000,
	use: {
		baseURL: BASE_URL,
		launchOptions: executablePath ? { executablePath } : {},
		screenshot: "only-on-failure",
		trace: "retain-on-failure",
	},
	workers: process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : 3,
});
