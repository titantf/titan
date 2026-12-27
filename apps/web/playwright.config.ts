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

// Trade ratings, reports and trade bans (e2e/trade-trust, #1695) leaves a demo
// player with a trade ban: only when asked for, alone.
const tradeTrustProjects = process.env.E2E_TRADE_TRUST
	? [
			{
				name: "trade-trust",
				testMatch: /e2e\/trade-trust\/[^/]+\.spec\.ts$/,
				use: { ...devices["Desktop Chrome"], viewport: VIEWPORTS["1440"] },
			},
		]
	: [];

// The collection book's Auto slot (e2e/auto-slot, #1772) uses up copies of two
// demo players: only when asked for, alone.
const autoSlotProjects = process.env.E2E_AUTO_SLOT
	? [
			{
				name: "auto-slot",
				testMatch: /e2e\/auto-slot\/[^/]+\.spec\.ts$/,
				use: { ...devices["Desktop Chrome"], viewport: VIEWPORTS["1440"] },
			},
		]
	: [];

// The ban lockout (e2e/ban, #835) bans two demo players and lifts it again:
// only when asked for, alone.
const banProjects = process.env.E2E_BAN
	? [
			{
				name: "ban",
				testMatch: /e2e\/ban\/[^/]+\.spec\.ts$/,
				use: { ...devices["Desktop Chrome"], viewport: VIEWPORTS["1440"] },
			},
		]
	: [];

// The server queue (e2e/queue, #510) registers its own demo game server: only
// when asked for, alone.
const queueProjects = process.env.E2E_QUEUE
	? [
			{
				name: "queue",
				testMatch: /e2e\/queue\/[^/]+\.spec\.ts$/,
				use: { ...devices["Desktop Chrome"], viewport: VIEWPORTS["1440"] },
			},
		]
	: [];

// "Challenge now" (e2e/challenge, #1894) registers its own demo game server
// too: only when asked for, alone.
const challengeProjects = process.env.E2E_CHALLENGE
	? [
			{
				name: "challenge",
				testMatch: /e2e\/challenge\/[^/]+\.spec\.ts$/,
				use: { ...devices["Desktop Chrome"], viewport: VIEWPORTS["1440"] },
			},
		]
	: [];

// Pictures of edit history, party invites and nested forum replies
// (e2e/social-proof, #908, #494, #224): only when asked for, alone.
const socialProofProjects = process.env.E2E_SOCIAL_PROOF
	? [
			{
				name: "social-proof",
				testMatch: /e2e\/social-proof\/[^/]+\.spec\.ts$/,
				use: { ...devices["Desktop Chrome"], viewport: VIEWPORTS["1440"] },
			},
		]
	: [];

// The "!" marks of every section (e2e/new-marks, #1869): only when asked for,
// alone.
const newMarksProjects = process.env.E2E_NEW_MARKS
	? [
			{
				name: "new-marks",
				testMatch: /e2e\/new-marks\/[^/]+\.spec\.ts$/,
				use: { ...devices["Desktop Chrome"], viewport: VIEWPORTS["1440"] },
			},
		]
	: [];

// Every page and every review page of the staff console as each staff role
// (e2e/design-proof/staff-*, #1956, #2002), light and dark at three widths:
// only when asked for, in .github/workflows/e2e-one.yml, a machine per role.
const STAFF_WALKS = /e2e\/design-proof\/staff-[^/]+\.spec\.ts$/;
const staffProjects = process.env.E2E_STAFF
	? [
			{
				name: "staff",
				testMatch: STAFF_WALKS,
				use: { ...devices["Desktop Chrome"], viewport: VIEWPORTS["1440"] },
			},
		]
	: [];

// New features with pictures (e2e/design-proof): only when asked for, in
// .github/workflows/e2e-one.yml.
const designProofProjects = process.env.E2E_DESIGN_PROOF
	? [
			{
				name: "design-proof",
				testIgnore: STAFF_WALKS,
				testMatch: /e2e\/design-proof\/[^/]+\.spec\.ts$/,
				use: { ...devices["Desktop Chrome"], viewport: VIEWPORTS["1440"] },
			},
		]
	: [];

// Pets from the egg to a sale (e2e/pets, #1608) switches staff two-step sign-in
// on for the whole site: only when asked for, alone.
const petsProjects = process.env.E2E_PETS
	? [
			{
				name: "pets",
				testMatch: /e2e\/pets\/[^/]+\.spec\.ts$/,
				use: { ...devices["Desktop Chrome"], viewport: VIEWPORTS["1440"] },
			},
		]
	: [];

// Windows on an iPad (e2e/touch, #2888) needs WebKit next to Chromium: only
// when asked for, in .github/workflows/e2e-one.yml and one part of ci-full.yml.
const touchProjects = process.env.E2E_TOUCH
	? [
			{
				name: "touch",
				// WebKit without a graphics card draws 2 to 4 pictures a second.
				expect: { timeout: 20_000 },
				testMatch: /e2e\/touch\/[^/]+\.spec\.ts$/,
				timeout: 180_000,
				use: { browserName: "webkit" as const },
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
	// Playwright says why a test failed at the very end. A job that GitHub stops
	// at its own limit (45 min, about 10 to build) says nothing, so stop before it.
	globalTimeout: process.env.CI ? 32 * 60_000 : 0,
	outputDir: "./e2e/.output",
	projects: [
		...crawlProjects,
		...twoStepProjects,
		...tradeTrustProjects,
		...autoSlotProjects,
		...banProjects,
		...queueProjects,
		...challengeProjects,
		...socialProofProjects,
		...newMarksProjects,
		...designProofProjects,
		...staffProjects,
		...petsProjects,
		...touchProjects,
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
