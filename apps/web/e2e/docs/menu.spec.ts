// The docs menu on the API reference pages (#5974): the open page is marked in
// its open folder, folders open, the menu keeps its place while moving between
// pages, no route is loaded ahead of time, and the links are in the page
// without JavaScript. Desktop and phone.
import { expect, type Locator, type Page, test } from "@playwright/test";

const LOC = /<loc>([^<]+)<\/loc>/g;
/** A page's HTML was 1.08 MB while it carried the menu as nodes, 0.55 MB since. */
const MAX_PAGE_BYTES = 650_000;

/** The reference folder with the most routes, and the addresses in it. */
async function largestFolder(page: Page): Promise<string[]> {
	const xml = await (await page.request.get("/sitemap.xml")).text();
	const folders = new Map<string, string[]>();
	for (const [, loc = "/"] of xml.matchAll(LOC)) {
		const path = new URL(loc).pathname;
		const [, , section, folder, route] = path.split("/");
		if (section === "api" && folder && route) {
			folders.set(folder, [...(folders.get(folder) ?? []), path]);
		}
	}
	const [largest = []] = [...folders.values()].sort(
		(a, b) => b.length - a.length
	);
	expect(largest.length).toBeGreaterThan(50);
	return largest;
}

const row = (menu: Locator, path: string) => menu.locator(`a[href="${path}"]`);

/** How far the menu is scrolled. */
const scrolled = (link: Locator) =>
	link.evaluate((element) => {
		let box: Element | null = element.parentElement;
		while (box && box.scrollTop === 0) {
			box = box.parentElement;
		}
		return box?.scrollTop ?? 0;
	});

test("a reference page is small and has its links without JavaScript", async ({
	browser,
	page,
}) => {
	const paths = await largestFolder(page);
	const [first = ""] = paths;
	const answer = await page.request.get(first);
	expect((await answer.body()).byteLength).toBeLessThan(MAX_PAGE_BYTES);

	const context = await browser.newContext({ javaScriptEnabled: false });
	const plain = await context.newPage();
	await plain.goto(answer.url());
	const menu = plain.locator("#nd-sidebar");
	await expect(row(menu, first)).toHaveAttribute("aria-current", "page");
	const links = await menu
		.locator('a[href^="/docs/api/"]')
		.evaluateAll((all) => all.map((link) => link.getAttribute("href")));
	expect(links).toEqual(expect.arrayContaining(paths));
	await context.close();
});

test("the menu marks the page, keeps its place and loads nothing ahead", async ({
	page,
}) => {
	const paths = await largestFolder(page);
	const [first = ""] = paths;
	const middle = paths[Math.floor(paths.length / 2)] ?? "";
	const asked: string[] = [];
	page.on("request", (request) => {
		const { pathname } = new URL(request.url());
		if (pathname.startsWith("/docs/api/")) {
			asked.push(pathname);
		}
	});
	await page.goto(first);
	await page.waitForLoadState("networkidle");
	expect(new Set(asked)).toEqual(new Set([first]));

	const menu = page.locator("#nd-sidebar");
	await expect(row(menu, first)).toHaveAttribute("aria-current", "page");
	await expect(row(menu, first)).toContainText(
		/\b(GET|POST|PUT|PATCH|DELETE)$/
	);

	// The site rail opens over the menu while the pointer is on it, and the
	// pointer starts in the corner of the page, on the rail.
	await page.mouse.move(900, 450);
	await row(menu, middle).scrollIntoViewIfNeeded();
	const before = await scrolled(row(menu, middle));
	expect(before).toBeGreaterThan(0);
	await row(menu, middle).click();
	await page.waitForURL(`**${middle}`);
	await expect(row(menu, middle)).toHaveAttribute("aria-current", "page");
	await expect(row(menu, first)).not.toHaveAttribute("aria-current", "page");
	expect(await scrolled(row(menu, middle))).toBe(before);

	// A closed folder opens with its routes, and closes again.
	const market = menu.getByRole("button", { exact: true, name: "Market" });
	const routes = menu.locator('a[href^="/docs/api/market/"]');
	await expect(routes).toHaveCount(0);
	await market.click();
	await expect(routes.first()).toBeVisible();
	await market.click();
	await expect(routes).toHaveCount(0);
});

test.describe("on a phone", () => {
	test.use({ hasTouch: true, viewport: { height: 780, width: 390 } });

	test("the menu opens at the page and goes to another", async ({ page }) => {
		const paths = await largestFolder(page);
		const middle = paths[Math.floor(paths.length / 2)] ?? "";
		const next = paths[Math.floor(paths.length / 2) + 1] ?? "";
		await page.goto(middle);
		await page.getByRole("button", { name: "Open Sidebar" }).click();
		const menu = page.locator("#nd-sidebar-mobile");
		await expect(row(menu, middle)).toBeInViewport();
		await expect(row(menu, middle)).toHaveAttribute("aria-current", "page");
		await row(menu, next).click();
		await page.waitForURL(`**${next}`);
		await expect(page.locator("#nd-page h1")).toBeVisible();
	});
});
