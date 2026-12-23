// Launcher 0.1.3 layout: the resizable sidebar (drag, keys, double-click,
// limits, saved width), pages that use the full window width, the account
// row without a chevron and the startup splash. Browser mock, as in
// desktop.spec.ts.
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

const PAGES = [
	"home",
	"downloads",
	"huds",
	"custom",
	"chat",
	"account",
	"settings",
] as const;

async function open(page: Page, hash: string, mocks: string[] = []) {
	const query = mocks.length > 0 ? `?mock=${mocks.join(",")}` : "";
	await page.goto(`/${query}#${hash}`);
	await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
	// The splash has faded out: the shell is what the player sees.
	await expect(page.locator("#splash")).toHaveCount(0);
}

const sidebar = (page: Page) => page.locator("#app-sidebar");
const handle = (page: Page) =>
	page.getByRole("separator", { name: "Resize sidebar" });

async function width(locator: Locator): Promise<number> {
	const box = await locator.boundingBox();
	if (!box) {
		throw new Error("element is not visible");
	}
	return Math.round(box.width);
}

/** Drags the handle by `dx` pixels with the mouse. */
async function drag(page: Page, dx: number) {
	const box = await handle(page).boundingBox();
	if (!box) {
		throw new Error("resize handle is not visible");
	}
	const x = box.x + box.width / 2;
	const y = box.y + box.height / 2;
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x + dx / 2, y, { steps: 4 });
	await page.mouse.move(x + dx, y, { steps: 4 });
	await page.mouse.up();
}

const savedWidth = (page: Page) =>
	page.evaluate(() => localStorage.getItem("sidebar-width"));

test.describe("resizable sidebar", () => {
	test("starts at 240 px and is a named, focusable separator", async ({
		page,
	}) => {
		await open(page, "downloads", ["no-auto-update"]);
		expect(await width(sidebar(page))).toBe(240);
		const separator = handle(page);
		await expect(separator).toHaveAttribute("aria-orientation", "vertical");
		await expect(separator).toHaveAttribute("aria-valuenow", "240");
		await expect(separator).toHaveAttribute("aria-valuemin", "200");
		// 40% of the 900 px test window.
		await expect(separator).toHaveAttribute("aria-valuemax", "360");
		await expect(separator).toHaveCSS("cursor", "col-resize");
	});

	test("dragging resizes, is saved and comes back after a reload with no jump", async ({
		page,
	}) => {
		await open(page, "downloads", ["no-auto-update"]);
		await drag(page, 80);
		expect(await width(sidebar(page))).toBe(320);
		expect(await savedWidth(page)).toBe("320");
		await page.waitForLoadState("networkidle");
		await page.reload();
		// The very first frame of the sidebar already has the saved width.
		await expect(sidebar(page)).toBeVisible();
		expect(await width(sidebar(page))).toBe(320);
		await expect(handle(page)).toHaveAttribute("aria-valuenow", "320");
	});

	test("dragging stops at 200 px and at 40% of the window", async ({
		page,
	}) => {
		await open(page, "downloads", ["no-auto-update"]);
		await drag(page, -300);
		expect(await width(sidebar(page))).toBe(200);
		await drag(page, 600);
		expect(await width(sidebar(page))).toBe(360);
	});

	test("never wider than 420 px on a big window", async ({ page }) => {
		await page.setViewportSize({ height: 1080, width: 1920 });
		await open(page, "downloads", ["no-auto-update"]);
		await expect(handle(page)).toHaveAttribute("aria-valuemax", "420");
		await drag(page, 600);
		expect(await width(sidebar(page))).toBe(420);
	});

	test("a saved width narrows with the window and keeps the choice", async ({
		page,
	}) => {
		await page.setViewportSize({ height: 800, width: 1280 });
		await open(page, "downloads", ["no-auto-update"]);
		await drag(page, 180);
		expect(await width(sidebar(page))).toBe(420);
		await page.setViewportSize({ height: 600, width: 900 });
		await expect(handle(page)).toHaveAttribute("aria-valuenow", "360");
		await page.setViewportSize({ height: 800, width: 1280 });
		await expect(handle(page)).toHaveAttribute("aria-valuenow", "420");
	});

	test("arrow keys, Home, End and Enter resize from the keyboard", async ({
		page,
	}) => {
		await open(page, "downloads", ["no-auto-update"]);
		const separator = handle(page);
		await separator.focus();
		await page.keyboard.press("ArrowRight");
		await expect(separator).toHaveAttribute("aria-valuenow", "256");
		await page.keyboard.press("Shift+ArrowRight");
		await expect(separator).toHaveAttribute("aria-valuenow", "320");
		await page.keyboard.press("ArrowLeft");
		await expect(separator).toHaveAttribute("aria-valuenow", "304");
		expect(await width(sidebar(page))).toBe(304);
		expect(await savedWidth(page)).toBe("304");
		await page.keyboard.press("Home");
		await expect(separator).toHaveAttribute("aria-valuenow", "200");
		await page.keyboard.press("End");
		await expect(separator).toHaveAttribute("aria-valuenow", "360");
		await page.keyboard.press("Enter");
		await expect(separator).toHaveAttribute("aria-valuenow", "240");
		expect(await savedWidth(page)).toBeNull();
	});

	test("the handle is reachable with Tab and shows a focus line", async ({
		page,
	}) => {
		await open(page, "downloads", ["no-auto-update"]);
		const separator = handle(page);
		for (let i = 0; i < 30; i += 1) {
			await page.keyboard.press("Tab");
			if (await separator.evaluate((el) => el === document.activeElement)) {
				break;
			}
		}
		await expect(separator).toBeFocused();
		const line = await separator.evaluate(
			(el) => getComputedStyle(el, "::after").width
		);
		expect(line).toBe("4px");
	});

	test("a double-click resets the default width", async ({ page }) => {
		await open(page, "downloads", ["no-auto-update"]);
		await drag(page, 100);
		expect(await width(sidebar(page))).toBe(340);
		await handle(page).dblclick();
		expect(await width(sidebar(page))).toBe(240);
		expect(await savedWidth(page)).toBeNull();
	});

	for (const [label, dx] of [
		["narrowest", -300],
		["widest", 600],
	] as const) {
		test(`${label}: every sidebar item fits inside the sidebar`, async ({
			page,
		}) => {
			await open(page, "downloads", ["no-auto-update", "signed-in"]);
			await drag(page, dx);
			const aside = await sidebar(page).boundingBox();
			if (!aside) {
				throw new Error("no sidebar");
			}
			const items = [
				...(await sidebar(page)
					.getByRole("navigation")
					.getByRole("button")
					.all()),
				sidebar(page).getByRole("button", { name: /^Play/u }),
				sidebar(page).getByRole("button", { name: /^Account menu for /u }),
			];
			for (const item of items) {
				const box = await item.boundingBox();
				expect(box).not.toBeNull();
				if (box) {
					expect(box.x).toBeGreaterThanOrEqual(aside.x);
					expect(box.x + box.width).toBeLessThanOrEqual(
						aside.x + aside.width + 0.5
					);
				}
			}
			// Labels are whole: nothing is cut off inside the buttons. Text only for
			// screen readers is one pixel wide on purpose, so it doesn't count.
			const clipped = await sidebar(page).evaluate((root) =>
				[...root.querySelectorAll("nav button span, .ln-play span")]
					.filter(
						(el) => el.clientWidth > 1 && el.scrollWidth > el.clientWidth + 1
					)
					.map((el) => el.textContent)
			);
			expect(clipped).toEqual([]);
		});
	}
});

test.describe("pages use the full width", () => {
	for (const viewport of [
		{ height: 600, width: 900 },
		{ height: 800, width: 1280 },
		{ height: 1080, width: 1920 },
	]) {
		for (const id of PAGES) {
			test(`${id} at ${viewport.width} px: no width cap`, async ({ page }) => {
				await page.setViewportSize(viewport);
				await open(page, id, ["no-auto-update", "signed-in"]);
				const body = page.locator("[data-slot='page-body']");
				await expect(body).toHaveCSS("max-width", "none");
				const box = await body.boundingBox();
				const aside = await sidebar(page).boundingBox();
				expect(box && aside).toBeTruthy();
				if (box && aside) {
					// From the sidebar's edge to the window's right edge.
					expect(Math.round(box.x)).toBe(Math.round(aside.x + aside.width));
					expect(Math.round(box.x + box.width)).toBe(viewport.width);
				}
			});
		}
	}

	test("settings: two columns on a wide window, one on the minimum", async ({
		page,
	}) => {
		const sections = (p: Page) =>
			p.locator("[data-slot='page-body'] > section");
		await page.setViewportSize({ height: 1080, width: 1920 });
		await open(page, "settings", ["no-auto-update"]);
		const [game, app] = await sections(page).all();
		const left = await game?.boundingBox();
		const right = await app?.boundingBox();
		expect(left && right).toBeTruthy();
		if (left && right) {
			expect(right.x).toBeGreaterThan(left.x + left.width);
			expect(Math.round(right.y)).toBe(Math.round(left.y));
		}
		await page.setViewportSize({ height: 600, width: 900 });
		const narrowLeft = await game?.boundingBox();
		const narrowRight = await app?.boundingBox();
		if (narrowLeft && narrowRight) {
			expect(Math.round(narrowRight.x)).toBe(Math.round(narrowLeft.x));
			expect(narrowRight.y).toBeGreaterThan(narrowLeft.y);
		}
	});

	test("content: packs share the row on a wide window", async ({ page }) => {
		await page.setViewportSize({ height: 1080, width: 1920 });
		await open(page, "downloads", ["no-auto-update"]);
		// Each section is its own grid; a card takes one of its columns.
		const section = page.getByRole("region", { name: "Titan" });
		const pack = section.locator(".ln-pack").first();
		await expect(pack).toBeVisible();
		const row = await section.boundingBox();
		const box = await pack.boundingBox();
		if (row && box) {
			expect(box.width).toBeLessThan(row.width / 2);
		}
	});
});

test.describe("sidebar account row", () => {
	test("no chevron; the whole row opens the menu by mouse and keyboard", async ({
		page,
	}) => {
		await open(page, "downloads", ["no-auto-update", "signed-in"]);
		const row = page.getByRole("button", { name: /^Account menu for /u });
		// The symbol beside the name of staff and Titan+ is a lucide icon too.
		await expect(row.locator('svg[class*="lucide-chevron"]')).toHaveCount(0);
		const box = await row.boundingBox();
		const aside = await sidebar(page).boundingBox();
		if (box && aside) {
			// Clicking near the right end, where the chevron was, opens it.
			await page.mouse.click(box.x + box.width - 8, box.y + box.height / 2);
			// All of the footer's width but the bell beside it.
			expect(box.width).toBeGreaterThan(aside.width - 80);
		}
		await expect(
			page.getByRole("menuitem", { name: "Settings" })
		).toBeVisible();
		await page.keyboard.press("Escape");
		await expect(page.getByRole("menuitem", { name: "Settings" })).toHaveCount(
			0
		);
		await row.focus();
		await page.keyboard.press("Enter");
		await expect(
			page.getByRole("menuitem", { name: "Settings" })
		).toBeVisible();
	});
});

test.describe("startup splash", () => {
	for (const theme of ["dark", "light"] as const) {
		test(`${theme}: the mark on the theme background until the app is up`, async ({
			page,
		}) => {
			await page.addInitScript((value) => {
				localStorage.setItem("theme", value);
			}, theme);
			// Hold the bundle back: what shows is the first frame alone.
			await page.route("**/src/main.tsx", (route) => route.abort());
			await page.goto("/");
			const splash = page.locator("#splash");
			await expect(splash).toBeVisible();
			await expect(splash.locator("svg")).toBeVisible();
			const background =
				theme === "dark" ? "rgb(0, 0, 0)" : "rgb(255, 255, 255)";
			await expect(splash).toHaveCSS("background-color", background);
			await expect(page.locator("html")).toHaveCSS(
				"background-color",
				background
			);
			await page.unroute("**/src/main.tsx");
			await page.goto("/?mock=no-auto-update#content");
			await expect(page.locator("#splash")).toHaveCount(0);
			await expect(page.locator("html")).toHaveAttribute("data-app-ready", "");
		});
	}
});
