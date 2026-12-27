// A narrow launcher window (issue #736), against the browser mock: the
// sidebar is a rail of icons that keep their names, Home's Quick connect is
// whole and the photo credit never covers a button, and the live server rows
// keep the server's name. The minimum window (tauri.conf.json minWidth, 900)
// and 1024 px keep the full sidebar and the wide header. PLAY_SHOTS saves
// screenshots for the issue.
import { expect, type Locator, type Page, test } from "@playwright/test";

import { open, seriousViolations, startTf2, watch } from "./helpers";

const shots = process.env.PLAY_SHOTS;
const THEMES = ["light", "dark"] as const;
const NARROW = { height: 860, width: 520 };
/** tauri.conf.json `minWidth` × `minHeight`. */
const MINIMUM = { height: 600, width: 900 };
const WIDE = { height: 760, width: 1024 };
const PAGE_NAMES = [
	"Home",
	"Chat",
	"Feed",
	"Downloads",
	"HUDs",
	"Installations",
	"Studio",
];
const SERVERS = [
	"Titan SEA #4 — Chill Zone",
	"Titan SEA #2 — Payload",
	"Titan SEA #1 — MvM",
];

const shot = async (page: Page, name: string) => {
	if (shots) {
		await expect(page.locator("#splash")).toHaveCount(0);
		await page.waitForLoadState("networkidle");
		await page.screenshot({ path: `${shots}/736-${name}.png` });
	}
};

const pickTheme = (page: Page, theme: string) =>
	page.addInitScript((value) => localStorage.setItem("theme", value), theme);

const sidebar = (page: Page) => page.locator("#app-sidebar");
const hero = (page: Page) =>
	page.getByRole("region", { exact: true, name: "Play" });
const quickConnect = (page: Page) =>
	hero(page).getByRole("button", { name: /^Quick connect / });
const credit = (page: Page) =>
	hero(page).getByRole("button", { name: /We Are Titan$/u });
const liveServers = (page: Page) =>
	page.getByRole("region", { name: "Live servers" });
/** The map picture of the first live server row. */
const firstArt = (page: Page) =>
	liveServers(page)
		.getByRole("listitem")
		.first()
		.locator(":scope > div")
		.first();

/** The whole element is on screen and it, not something over it, gets a click anywhere on it. */
function uncovered(target: Locator) {
	return target.evaluate((el) => {
		const r = el.getBoundingClientRect();
		const inView =
			r.width > 0 &&
			r.left >= 0 &&
			r.top >= 0 &&
			r.right <= window.innerWidth &&
			r.bottom <= window.innerHeight;
		const points = [
			[0.08, 0.5],
			[0.5, 0.5],
			[0.92, 0.5],
			[0.5, 0.2],
			[0.5, 0.8],
		];
		return (
			inView &&
			points.every(([x = 0, y = 0]) => {
				const hit = document.elementFromPoint(
					r.left + r.width * x,
					r.top + r.height * y
				);
				return hit !== null && el.contains(hit);
			})
		);
	});
}

async function boxOf(target: Locator) {
	const box = await target.boundingBox();
	if (!box) {
		throw new Error("element is not visible");
	}
	return box;
}

type Box = Awaited<ReturnType<typeof boxOf>>;
const overlaps = (a: Box, b: Box) =>
	a.x < b.x + b.width &&
	b.x < a.x + a.width &&
	a.y < b.y + b.height &&
	b.y < a.y + a.height;

/** Quick connect and every other button are whole and pressable; the credit is clear of them. */
async function expectHeroClear(page: Page) {
	await expect(quickConnect(page)).toBeVisible();
	await quickConnect(page).click({ trial: true });
	const chip = await boxOf(credit(page));
	const buttons = await hero(page)
		.getByRole("button")
		.filter({ hasNotText: "We Are Titan" })
		.all();
	expect(buttons.length).toBeGreaterThanOrEqual(2);
	for (const button of buttons) {
		expect(await uncovered(button)).toBe(true);
		expect(overlaps(chip, await boxOf(button))).toBe(false);
	}
	// Inside the header, not cut off at its edge.
	const frame = await boxOf(hero(page));
	const quick = await boxOf(quickConnect(page));
	expect(quick.x + quick.width).toBeLessThanOrEqual(frame.x + frame.width);
}

/** Every live server row shows a readable name. */
async function expectServerNames(page: Page) {
	const card = liveServers(page);
	await expect(card.getByRole("listitem")).toHaveCount(SERVERS.length);
	for (const name of SERVERS) {
		const label = card.getByText(name, { exact: true });
		await expect(label).toBeVisible();
		// At least the first words, not a sliver with an ellipsis.
		expect((await boxOf(label)).width).toBeGreaterThan(90);
	}
}

test.describe("narrow window, 520 px", () => {
	test.use({ viewport: NARROW });

	test("the sidebar is a rail of named icons with tooltips", async ({
		page,
	}) => {
		const problems = watch(page);
		await open(page, "home", ["no-auto-update", "signed-in"]);
		const rail = sidebar(page);
		await expect(rail).toHaveAttribute("data-rail", "true");
		expect((await boxOf(rail)).width).toBeLessThanOrEqual(80);
		await expect(
			page.getByRole("separator", { name: "Resize sidebar" })
		).toHaveCount(0);
		const nav = page.getByRole("navigation", { name: "Pages" });
		for (const name of PAGE_NAMES) {
			const item = nav.getByRole("button", { exact: true, name });
			await expect(item).toBeVisible();
			await expect(item).toHaveAttribute("title", name);
			// Icons only: the name is for screen readers and the tooltip.
			expect((await boxOf(item)).width).toBeLessThanOrEqual(48);
		}
		// No arrow beside an icon (#1545).
		await expect(nav.locator(".rail-chevron")).toHaveCount(0);
		await expect(
			rail.getByRole("button", { name: "Play Team Fortress 2" })
		).toBeVisible();
		// Servers is in PLAY's menu (#1505), not a second square under it.
		await expect(
			rail.getByRole("button", { exact: true, name: "Servers" })
		).toHaveCount(0);
		await expect(
			rail.getByRole("button", { name: /^Account menu for / })
		).toBeVisible();
		await expect(
			rail.getByRole("button", { name: /^Notifications/u })
		).toBeVisible();

		// The tooltip opens beside the icon, not over the one above.
		const downloads = nav.getByRole("button", { name: "Downloads" });
		await downloads.hover();
		const tip = page.getByRole("tooltip");
		await expect(tip).toHaveText("Downloads");
		const icon = await boxOf(downloads);
		expect((await boxOf(tip)).x).toBeGreaterThan(icon.x + icon.width);

		// The page gets the window but the rail.
		const body = await boxOf(page.locator("[data-slot='page-body']"));
		expect(body.width).toBeGreaterThanOrEqual(NARROW.width - 80);

		await downloads.click();
		await expect(page.getByRole("heading", { level: 1 })).toHaveText(
			"Downloads"
		);
		expect(problems).toEqual([]);
	});

	test("Quick connect is whole and pressable, server names stay", async ({
		page,
	}) => {
		const problems = watch(page);
		await open(page, "home", ["no-auto-update"]);
		await expectHeroClear(page);
		await expectServerNames(page);
		// Players move under the name when their column has no room.
		await expect(
			liveServers(page).getByText("· 21/32", { exact: true })
		).toBeVisible();
		// No room for the map picture: the name keeps it.
		await expect(firstArt(page)).toBeHidden();
		await quickConnect(page).click();
		expect(problems).toEqual([]);
	});

	test("signed out and in, light and dark: no serious axe violations", async ({
		page,
	}) => {
		for (const theme of THEMES) {
			await pickTheme(page, theme);
			for (const mocks of [
				["no-auto-update"],
				["no-auto-update", "signed-in"],
			]) {
				await open(page, "home", mocks);
				await page.waitForLoadState("networkidle");
				expect(await seriousViolations(page)).toEqual([]);
			}
		}
	});

	test("PLAY in the rail: PLAYING with Stop, then PLAY again", async ({
		page,
	}) => {
		await open(page, "home", ["no-auto-update", "signed-in"]);
		const rail = sidebar(page);
		await startTf2(page);
		await expect(rail.getByRole("status")).toHaveText("Playing");
		await expect(rail.getByRole("button", { name: "Stop" })).toBeVisible();
		await expectHeroClear(page);
		await rail.getByRole("button", { name: "Stop" }).click();
		await expect(
			rail.getByRole("button", { name: "Play Team Fortress 2" })
		).toBeVisible();
	});
});

test.describe("the minimum window keeps the full sidebar", () => {
	test.use({ viewport: MINIMUM });

	test("900 px: full sidebar, Quick connect clear, server names", async ({
		page,
	}) => {
		await open(page, "home", ["no-auto-update", "signed-in"]);
		await expect(sidebar(page)).not.toHaveAttribute("data-rail");
		expect((await boxOf(sidebar(page))).width).toBe(240);
		await expect(
			page.getByRole("navigation", { name: "Pages" }).getByText("Downloads")
		).toBeVisible();
		await expectHeroClear(page);
		await expectServerNames(page);
	});

	test("900 px: the Installations title stays one line", async ({ page }) => {
		await open(page, "custom", ["no-auto-update"]);
		const title = page.getByRole("heading", { level: 1 });
		const lines = await title.evaluate((el) => {
			const text = document.createRange();
			text.selectNodeContents(el);
			return new Set(
				Array.from(text.getClientRects(), (r) => Math.round(r.top))
			).size;
		});
		expect(lines).toBe(1);
	});

	for (const hash of ["account", "chat"]) {
		test(`900 px, offline: the whole sign-in card can be read on ${hash}`, async ({
			page,
		}) => {
			await open(page, hash, ["no-auto-update", "offline"]);
			const card = page.locator("main");
			for (const part of [
				card.getByRole("heading", { name: "Sign in to Titan" }),
				card.getByText("You finish in your browser and come straight back."),
			]) {
				await part.scrollIntoViewIfNeeded();
				await expect(part).toBeInViewport({ ratio: 1 });
			}
		});
	}
});

test.describe("wide window, 1024 px", () => {
	test.use({ viewport: WIDE });

	test("unchanged: credit in the corner, pictures and players in the rows", async ({
		page,
	}) => {
		await open(page, "home", ["no-auto-update", "signed-in"]);
		expect((await boxOf(sidebar(page))).width).toBe(240);
		await expectHeroClear(page);
		const frame = await boxOf(hero(page));
		const chip = await boxOf(credit(page));
		expect(Math.round(frame.x + frame.width - (chip.x + chip.width))).toBe(16);
		expect(Math.round(frame.y + frame.height - (chip.y + chip.height))).toBe(
			16
		);
		await expectServerNames(page);
		const card = liveServers(page);
		await expect(
			card.getByText("21 / 32 players", { exact: true })
		).toBeVisible();
		await expect(card.getByText("· 21/32", { exact: true })).toBeHidden();
		await expect(firstArt(page)).toBeVisible();
	});
});

for (const theme of THEMES) {
	test(`${theme}: screenshots at 520 px, the minimum and 1024 px`, async ({
		page,
	}) => {
		test.skip(!shots, "PLAY_SHOTS is not set");
		await pickTheme(page, theme);
		for (const [size, viewport] of [
			["520", NARROW],
			["900", MINIMUM],
			["1024", WIDE],
		] as const) {
			await page.setViewportSize(viewport);
			await open(page, "home", ["no-auto-update"]);
			await expect(quickConnect(page)).toBeVisible();
			await page.waitForLoadState("networkidle");
			await shot(page, `${theme}-${size}`);
		}
		await page.setViewportSize(NARROW);
		await open(page, "home", ["no-auto-update", "signed-in"]);
		await shot(page, `${theme}-520-signed-in`);
		const rail = sidebar(page);
		await startTf2(page);
		await expect(rail.getByRole("status")).toHaveText("Playing");
		await shot(page, `${theme}-520-playing`);
		await rail.getByRole("button", { name: /^Playing/u }).hover();
		await expect(page.getByRole("tooltip")).toHaveText(/^TF2 · patch/u);
		await shot(page, `${theme}-520-tooltip`);
	});
}
