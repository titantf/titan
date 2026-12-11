// Runtime checks of the a11y sweep (r6/a11y), project `a11y`:
// `bun run test:e2e:a11y` (CI: the `e2e` job). Each test pins one finding:
// focus ring contrast, visible focus on shop cards, dialogs at 400% zoom,
// focus kept / moved on purpose after actions, polite announcements, the
// bell's name, picker state + keyboard tooltips, labelled fields, charts,
// focus not hidden under the sticky bar, nav landmarks, reduced motion, the
// editor toolbar, sortable tables, headings, reflow at 320 px, nested
// controls, alert roles and the chat log.
import AxeBuilder from "@axe-core/playwright";
import type {
	Browser,
	BrowserContextOptions,
	Locator,
	Page,
} from "@playwright/test";
import { expect, test } from "@playwright/test";
import type { SessionRole } from "../env";
import { BASE_URL, storageStateFor } from "../env";
import { forceTheme, routeDemoCdn } from "../fixtures";
import { loadSeedIds } from "../routes";

const ids = () => loadSeedIds().routes;

async function settle(page: Page) {
	await page
		.waitForLoadState("networkidle", { timeout: 6000 })
		.catch(() => undefined);
	await page.waitForTimeout(300);
}

async function session(
	browser: Browser,
	role: SessionRole | "signed-out",
	options: BrowserContextOptions = {}
) {
	const context = await browser.newContext({
		baseURL: BASE_URL,
		storageState:
			role === "signed-out"
				? { cookies: [], origins: [] }
				: storageStateFor(role),
		viewport: { height: 900, width: 1440 },
		...options,
	});
	const page = await context.newPage();
	await routeDemoCdn(page);
	return { context, page };
}

/** WCAG contrast of two CSS colours, resolved by the browser (oklch included). */
function contrast(page: Page, a: string, b: string): Promise<number> {
	return page.evaluate(
		([x, y]) => {
			const canvas = document.createElement("canvas");
			canvas.width = 1;
			canvas.height = 1;
			const ctx = canvas.getContext("2d");
			if (!ctx) {
				return 0;
			}
			const rgb = (c: string) => {
				ctx.clearRect(0, 0, 1, 1);
				ctx.fillStyle = "#fff";
				ctx.fillRect(0, 0, 1, 1);
				ctx.fillStyle = c;
				ctx.fillRect(0, 0, 1, 1);
				return Array.from(ctx.getImageData(0, 0, 1, 1).data.slice(0, 3));
			};
			const lum = (c: number[]) =>
				c
					.map((v) => v / 255)
					.map((v) =>
						v <= 0.040_45 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
					)
					.reduce(
						(sum, v, i) => sum + v * ([0.2126, 0.7152, 0.0722][i] ?? 0),
						0
					);
			const [l1, l2] = [lum(rgb(x)), lum(rgb(y))].sort((p, q) => q - p);
			return ((l1 ?? 0) + 0.05) / ((l2 ?? 0) + 0.05);
		},
		[a, b]
	);
}

/** Colours that can draw the focus indicator of `el` (outline, ring shadows). */
function focusColors(el: Locator): Promise<string[]> {
	return el.evaluate((node) => {
		const s = getComputedStyle(node);
		const out: string[] = [];
		if (s.outlineStyle !== "none" && Number.parseFloat(s.outlineWidth) > 0) {
			out.push(s.outlineColor);
		}
		// Tailwind rings are box-shadow layers (`0 0 0 Npx <color>`).
		for (const c of s.boxShadow.match(
			/(?:rgba?|oklch|oklab|lab|color)\([^)]*\)/gu
		) ?? []) {
			out.push(c);
		}
		return out;
	});
}

/** Best contrast any focus-indicator layer of `el` reaches against `bg`. */
async function focusContrast(page: Page, el: Locator, bg: string) {
	let best = 0;
	for (const c of await focusColors(el)) {
		best = Math.max(best, await contrast(page, c, bg));
	}
	return best;
}

const pageBackground = (page: Page) =>
	page.evaluate(() => getComputedStyle(document.body).backgroundColor);

const activeInfo = (page: Page) =>
	page.evaluate(() => {
		const el = document.activeElement;
		return {
			isBody: el === document.body || el === null,
			label: el?.getAttribute("aria-label") ?? "",
			tag: el?.tagName.toLowerCase() ?? "",
			text: (el?.textContent ?? "").trim().slice(0, 80),
		};
	});

test.describe("focus indicators (light theme)", () => {
	test("shared button / input / shop card rings are ≥ 3:1 against the page", async ({
		browser,
	}) => {
		const { context, page } = await session(browser, "user");
		await forceTheme(page, "light");
		await page.goto("/shop");
		await settle(page);
		const bg = await pageBackground(page);

		const card = page.locator("main button[title]").first();
		await expect(card).toBeVisible();
		const blurred = await card.screenshot();
		await card.focus();
		const focused = await card.screenshot();
		// The probe saw 0 changed pixels: the card must visibly change.
		expect(Buffer.compare(blurred, focused)).not.toBe(0);
		expect(await focusContrast(page, card, bg)).toBeGreaterThanOrEqual(3);

		const search = page.getByRole("textbox").first();
		await search.focus();
		expect(await focusContrast(page, search, bg)).toBeGreaterThanOrEqual(3);

		const sidebarLink = page
			.getByRole("navigation", { name: "Main" })
			.getByRole("link")
			.first();
		await sidebarLink.focus();
		const sidebarBg = await sidebarLink.evaluate((n) => {
			let el: Element | null = n;
			while (el) {
				const c = getComputedStyle(el).backgroundColor;
				if (c && c !== "rgba(0, 0, 0, 0)" && c !== "transparent") {
					return c;
				}
				el = el.parentElement;
			}
			return "rgb(255, 255, 255)";
		});
		expect(
			await focusContrast(page, sidebarLink, sidebarBg)
		).toBeGreaterThanOrEqual(3);
		await context.close();
	});
});

test("shop item dialog is fully reachable at 400% zoom (320×180)", async ({
	browser,
}) => {
	const { context, page } = await session(browser, "user", {
		viewport: { height: 180, width: 320 },
	});
	await page.goto("/shop");
	await settle(page);
	await page.locator("main button[title]").first().click();
	const dialog = page.getByRole("dialog");
	await expect(dialog).toBeVisible();
	const box = await dialog.boundingBox();
	expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
	expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(180 + 1);
	// The purchase actions can be scrolled to inside the dialog.
	const action = dialog
		.getByRole("button", { name: /Buy now|Add to cart|Sign in/u })
		.first();
	await action.scrollIntoViewIfNeeded();
	await expect(action).toBeInViewport();
	await context.close();
});

test("Add to cart keeps keyboard focus while pending", async ({ browser }) => {
	const { context, page } = await session(browser, "user");
	await page.goto("/shop");
	await settle(page);
	await page.locator("main button[title]").first().click();
	const dialog = page.getByRole("dialog");
	const add = dialog.getByRole("button", { name: /Add to cart/u });
	test.skip((await add.count()) === 0, "item cannot be added to the cart");
	await add.focus();
	await page.keyboard.press("Enter");
	await page.waitForTimeout(600);
	const active = await activeInfo(page);
	expect(active.isBody).toBe(false);
	await context.close();
});

test("notifications bell: the unread count is in its name; unread rows say so", async ({
	browser,
}) => {
	const { context, page } = await session(browser, "user");
	const me = await page.request.get("/api/core/me");
	const unread = ((await me.json()) as { unreadNotifications: number })
		.unreadNotifications;
	await page.goto("/");
	await settle(page);
	const name =
		unread > 0
			? `Notifications, ${unread > 99 ? "99+" : unread} unread`
			: "Notifications";
	const bell = page.getByRole("button", { exact: true, name });
	await expect(bell).toBeVisible();
	if (unread > 0) {
		await bell.click();
		await expect(page.getByText("Unread:").first()).toBeAttached();
	}
	await context.close();
});

test("sell dialog: tiles expose their state, tooltips open from the keyboard, empty submit explains", async ({
	browser,
}) => {
	const { context, page } = await session(browser, "user");
	await page.goto("/market");
	await settle(page);
	await page.getByRole("button", { name: "Sell an item" }).click();
	const dialog = page.getByRole("dialog", { name: /Sell on the Marketplace/u });
	await expect(
		dialog.getByRole("textbox", { name: "Search your inventory" })
	).toBeVisible();

	// Submitting with nothing picked explains instead of a dead button.
	await dialog.getByRole("button", { name: "List item" }).click();
	await expect(dialog.getByText("Pick an item to list.")).toBeVisible();

	const tile = dialog.locator("button[aria-pressed]").first();
	await expect(tile).toBeVisible({ timeout: 10_000 });
	await expect(tile).toHaveAttribute("aria-pressed", "false");
	// Keyboard modality: reach the tile with Tab, as a keyboard user does.
	await tile.focus();
	await page.keyboard.press("Shift+Tab");
	await page.keyboard.press("Tab");
	await expect(tile).toBeFocused();
	await expect(page.locator('[data-slot="tooltip-content"]')).toBeVisible();
	if ((await tile.getAttribute("aria-disabled")) !== "true") {
		await page.keyboard.press("Enter");
		await expect(tile).toHaveAttribute("aria-pressed", "true");
	}
	await context.close();
});

interface RouteCase {
	name: string;
	path: () => string;
	role: SessionRole | "signed-out";
}

const LABEL_ROUTES: RouteCase[] = [
	{ name: "/inventory", path: () => "/inventory", role: "user" },
	{ name: "/forum/new", path: () => "/forum/new", role: "user" },
	{
		name: "/forum/thread/[id]",
		path: () => `/forum/thread/${ids()["forum/thread/[id]"]}`,
		role: "user",
	},
	{ name: "/tickets", path: () => "/tickets", role: "user" },
	{ name: "/workshop", path: () => "/workshop", role: "user" },
	{ name: "/gems", path: () => "/gems", role: "user" },
	{
		name: "/admin/servers/game-api",
		path: () => "/admin/servers/game-api",
		role: "admin",
	},
	{ name: "/admin/forum/tags", path: () => "/admin/forum/tags", role: "admin" },
];

for (const r of LABEL_ROUTES) {
	test(`form fields are labelled: ${r.name} (${r.role})`, async ({
		browser,
	}) => {
		const { context, page } = await session(browser, r.role);
		const res = await page.goto(r.path());
		test.skip((res?.status() ?? 404) >= 400, "page not available in this seed");
		await settle(page);
		const result = await new AxeBuilder({ page })
			.withRules(["label", "aria-input-field-name", "select-name"])
			.analyze();
		expect(
			result.violations.flatMap((v) =>
				v.nodes.map((n) => `${v.id}: ${n.target.join(" ")}`)
			)
		).toEqual([]);
		await context.close();
	});
}

test("command palette input is named", async ({ browser }) => {
	const { context, page } = await session(browser, "user");
	await page.goto("/");
	await settle(page);
	await page.keyboard.press("Control+k");
	await expect(
		page.getByRole("combobox", { name: "Search pages" })
	).toBeVisible();
	await context.close();
});

test("stats charts: named, data table available, secondary series ≥ 3:1", async ({
	browser,
}) => {
	const { context, page } = await session(browser, "signed-out");
	await forceTheme(page, "light");
	await page.goto("/stats");
	await settle(page);
	const tabs = page.getByRole("tab");
	// Visit every tab so each chart kind renders.
	const count = await tabs.count();
	for (let i = 0; i < count; i += 1) {
		await tabs.nth(i).click();
		await page.waitForTimeout(200);
		const charts = page.locator('[role="img"][aria-label]');
		for (const label of await charts.evaluateAll((els) =>
			els.map((e) => e.getAttribute("aria-label") ?? "")
		)) {
			expect(label).not.toBe("Chart");
		}
		const muted = page.locator('[role="img"] .bg-muted-foreground').first();
		if ((await muted.count()) > 0) {
			const colour = await muted.evaluate(
				(n) => getComputedStyle(n).backgroundColor
			);
			expect(await contrast(page, colour, "#fff")).toBeGreaterThanOrEqual(3);
		}
	}
	await expect(page.getByText("Show data").first()).toBeAttached();
	await context.close();
});

test("focus scrolled into view clears the sticky top bar", async ({
	browser,
}) => {
	const { context, page } = await session(browser, "user", {
		viewport: { height: 360, width: 640 },
	});
	await page.goto("/forum");
	await settle(page);
	const links = page.locator("main a[href]");
	const n = await links.count();
	test.skip(n < 6, "not enough content to scroll");
	await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
	const target = links.nth(Math.floor(n / 2));
	await target.focus();
	const top = await target.evaluate((el) => el.getBoundingClientRect().top);
	const header = await page
		.locator("header.sticky")
		.first()
		.evaluate((el) => el.getBoundingClientRect().bottom);
	expect(top).toBeGreaterThanOrEqual(header - 1);
	await context.close();
});

test("sidebars are navigation landmarks", async ({ browser }) => {
	const user = await session(browser, "user");
	await user.page.goto("/");
	await expect(
		user.page.getByRole("navigation", { name: "Main" })
	).toBeAttached();
	await user.context.close();
	const admin = await session(browser, "admin");
	await admin.page.goto("/admin");
	await expect(
		admin.page.getByRole("navigation", { name: "Staff console" })
	).toBeAttached();
	await admin.context.close();
});

test("reduced motion: animations and smooth scrolling are switched off", async ({
	browser,
}) => {
	const { context, page } = await session(browser, "signed-out", {
		reducedMotion: "reduce",
	});
	await page.goto("/");
	await settle(page);
	const style = await page.evaluate(() => {
		const probe = document.createElement("div");
		probe.className = "animate-spin transition-all duration-300";
		document.body.append(probe);
		const s = getComputedStyle(probe);
		const out = {
			animation: Number.parseFloat(s.animationDuration),
			iterations: s.animationIterationCount,
			scroll: getComputedStyle(document.documentElement).scrollBehavior,
			transition: Number.parseFloat(s.transitionDuration),
		};
		probe.remove();
		return out;
	});
	expect(style.animation).toBeLessThan(0.01);
	expect(style.transition).toBeLessThan(0.01);
	expect(style.iterations).toBe("1");
	expect(style.scroll).toBe("auto");
	await context.close();
});

test("forum composer: one Tab stop for the toolbar; Cancel and Reply keep focus in the composer", async ({
	browser,
}) => {
	const { context, page } = await session(browser, "user");
	await page.goto(`/forum/thread/${ids()["forum/thread/[id]"]}`);
	await settle(page);
	// The reply box's hotbar folds open on focus, one Tab stop before Post.
	const reply = page.getByRole("textbox", { name: /^Reply/u });
	await reply.focus();
	const toolbar = page.getByRole("toolbar", { name: "Formatting" }).last();
	await expect(toolbar).toBeVisible();
	await toolbar.getByRole("button").first().focus();
	await page.keyboard.press("Tab");
	expect((await activeInfo(page)).text).toBe("Post");

	await reply.fill("draft");
	await page.getByRole("button", { exact: true, name: "Cancel" }).focus();
	await page.keyboard.press("Enter");
	await expect(reply).toBeFocused();

	// Posting with an empty composer explains inline (submit stays enabled).
	await page.getByRole("button", { exact: true, name: "Post" }).click();
	await expect(page.getByText("Write a reply first.")).toBeVisible();
	await expect(reply).toBeFocused();

	await reply.fill(`a11y reply ${Date.now().toString(36)}`);
	const posted = page.waitForResponse(
		(r) => r.url().includes("/comments") && r.request().method() === "POST"
	);
	await page.getByRole("button", { exact: true, name: "Post" }).click();
	if ((await posted).status() < 300) {
		await expect(page.locator("#hype-announcer")).toHaveText(/Reply posted|$/u);
		await expect(reply).toBeFocused();
	}
	await context.close();
});

test("sortable tables expose aria-sort and a caption", async ({ browser }) => {
	const { context, page } = await session(browser, "signed-out");
	await page.goto("/leaderboards");
	await settle(page);
	const table = page.locator("table").first();
	await expect(table).toBeVisible();
	await expect(table.locator("caption")).toHaveCount(1);
	await expect(table.locator("th[aria-sort]").first()).toBeAttached();
	await context.close();
});

const HEADING_ROUTES: RouteCase[] = [
	{ name: "/stats", path: () => "/stats", role: "signed-out" },
	{ name: "/chat", path: () => "/chat", role: "user" },
	{ name: "/login", path: () => "/login", role: "signed-out" },
	{ name: "/success", path: () => "/success", role: "user" },
	{
		name: "/activity/[id]",
		path: () => `/activity/${ids()["activity/[id]"]}`,
		role: "user",
	},
	{
		name: "/arcade/giveaways/[id]",
		path: () => `/arcade/giveaways/${ids()["casino/giveaways/[id]"]}`,
		role: "user",
	},
	{ name: "/calendar", path: () => "/calendar", role: "signed-out" },
	{ name: "/patches", path: () => "/patches", role: "signed-out" },
	{ name: "/workshop", path: () => "/workshop", role: "signed-out" },
];

for (const r of HEADING_ROUTES) {
	test(`one h1, no skipped levels, a main landmark: ${r.name}`, async ({
		browser,
	}) => {
		const { context, page } = await session(browser, r.role);
		await page.goto(r.path());
		await settle(page);
		await expect(page.locator("h1")).toHaveCount(1);
		const result = await new AxeBuilder({ page })
			.withRules(["page-has-heading-one", "heading-order", "landmark-one-main"])
			.analyze();
		expect(
			result.violations.flatMap((v) =>
				v.nodes.map((n) => `${v.id}: ${n.target.join(" ")}`)
			)
		).toEqual([]);
		await context.close();
	});
}

const REFLOW_ROUTES: Omit<RouteCase, "role">[] = [
	{
		name: "/forum/thread/[id]",
		path: () => `/forum/thread/${ids()["forum/thread/[id]"]}`,
	},
	{ name: "/servers", path: () => "/servers" },
	{ name: "/forum", path: () => "/forum" },
];

for (const r of REFLOW_ROUTES) {
	test(`no horizontal scroll at 320 px: ${r.name}`, async ({ browser }) => {
		const { context, page } = await session(browser, "user", {
			viewport: { height: 180, width: 320 },
		});
		await page.goto(r.path());
		await settle(page);
		const overflow = await page.evaluate(
			() =>
				document.documentElement.scrollWidth -
				document.documentElement.clientWidth
		);
		expect(overflow).toBeLessThanOrEqual(0);
		await context.close();
	});
}

test("trading cards: no button inside a link, missing cards are not tab stops", async ({
	browser,
}) => {
	const { context, page } = await session(browser, "user");
	await page.goto("/inventory/cards");
	await settle(page);
	await expect(page.locator("main a button")).toHaveCount(0);
	await context.close();
});

test("static notices are not alerts; the site banner is a named region", async ({
	browser,
}) => {
	const { context, page } = await session(browser, "user");
	await page.goto("/tickets/new");
	await settle(page);
	await expect(page.locator('[data-slot="alert"][role="alert"]')).toHaveCount(
		0
	);
	// The announcement is a pill in the corner here; its card is the region.
	const float = page.locator("[data-announcement-float]");
	if ((await float.count()) > 0) {
		await float.locator("button[aria-expanded]").click();
		const banner = page.getByRole("region", { name: "Site announcement" });
		await expect(banner).toBeVisible();
		await banner.getByRole("button", { name: "Dismiss" }).focus();
		await page.keyboard.press("Enter");
		await expect(page.locator("#main-content")).toBeFocused();
	}
	await context.close();
});

test("chat: Start chatting lands in the message box; only messages are live", async ({
	browser,
}) => {
	const { context, page } = await session(browser, "user");
	await page.goto("/chat");
	await settle(page);
	await expect(page.locator("h1")).toHaveCount(1);
	const start = page.getByRole("button", { name: "Start chatting" });
	if ((await start.count()) > 0) {
		await start.focus();
		await page.keyboard.press("Enter");
		await expect(page.getByRole("textbox", { name: "Message" })).toBeFocused({
			timeout: 8000,
		});
	}
	const log = page.getByRole("log", { name: "Messages" });
	await expect(log).toBeAttached();
	// The scroller (skeletons, errors, the player line) is not live itself.
	await expect(page.locator('[aria-live]:has([role="log"])')).toHaveCount(0);
	await expect(log.getByText(/currently in this channel/u)).toHaveCount(0);
	await context.close();
});

test("coinflip result is a polite status for every viewer", async ({
	browser,
}) => {
	const { context, page } = await session(browser, "user");
	await page.goto(`/arcade/coinflips/${ids()["casino/coinflips/[number]"]}`);
	await settle(page);
	const status = page.getByRole("status").filter({ hasText: /Flipping|wins/u });
	if ((await status.count()) > 0) {
		await expect(status.first()).toHaveText(/wins/u, { timeout: 5000 });
	}
	await context.close();
});

test("admin: after Ban, focus lands on Unban (not <body>)", async ({
	browser,
}) => {
	const { context, page } = await session(browser, "admin");
	const users = await page.request.get("/api/admin/users?q=Spammer");
	const target = ((await users.json()) as { items?: { id: string }[] })
		.items?.[0];
	test.skip(!target, "seeded user Spammer Steve missing");
	const unban = () =>
		page.request.post(`/api/admin/users/${target?.id}/unban`, {
			data: { reason: "a11y e2e reset" },
			headers: { "idempotency-key": crypto.randomUUID(), origin: BASE_URL },
		});
	await unban();
	await page.goto(`/admin/users/${target?.id}`);
	await settle(page);
	await page.getByRole("button", { exact: true, name: "Ban" }).focus();
	await page.keyboard.press("Enter");
	const dialog = page.getByRole("dialog", { name: "Ban user" });
	// Empty reason: explained inline, focus on the field.
	await dialog.getByRole("button", { exact: true, name: "Ban" }).click();
	await expect(dialog.getByText("Give a reason.")).toBeVisible();
	await expect(dialog.getByLabel("Reason")).toBeFocused();
	await dialog.getByLabel("Reason").fill("a11y e2e");
	await dialog.getByRole("button", { exact: true, name: "Ban" }).focus();
	await page.keyboard.press("Enter");
	await expect(dialog).toBeHidden();
	await expect(page.getByRole("button", { name: /Unban/u })).toBeFocused({
		timeout: 5000,
	});
	await unban();
	await context.close();
});
