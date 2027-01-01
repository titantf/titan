// The plus button in the corner of every page (#1552): it opens the post
// composer, saves a closed one to Drafts (#240), and leaves the phone bar and
// chat alone.
import { cardDesignerApplicationsOpen } from "@hype/contracts/card-designers";
import { expect, type Locator, type Page, test } from "@playwright/test";

import { type Api, me, openSession, runId } from "./helpers";

const PLUS = { name: "Write a post" } as const;

interface Draft {
	guestbook: { name: string } | null;
	id: string;
	text: string;
}

const draftsOf = async (api: Api) => {
	const res = await api.get<{ items: Draft[] }>("/api/social/drafts");
	expect(res.status).toBe(200);
	return res.body.items;
};
const textsOf = async (api: Api) =>
	(await draftsOf(api)).map(({ text }) => text);

/** Opens the window with the plus button and writes in it. */
async function write(page: Page, dialog: Locator, words: string) {
	await page.getByRole("button", PLUS).click();
	await dialog.getByRole("textbox").first().click();
	await page.keyboard.type(words);
}

/** Presses Post; about once a week the posting rules come first. */
async function publish(page: Page, dialog: Locator) {
	await dialog.getByRole("button", { exact: true, name: "Post" }).click();
	const agree = page.getByRole("button", { name: "Agree and post" });
	await expect(
		agree.or(page.getByText("Posted", { exact: true }))
	).toBeVisible();
	if (await agree.isVisible()) {
		await agree.click();
	}
	await expect(dialog).toBeHidden();
}

test("the plus button opens the composer, with everything in one row", async ({
	browser,
}) => {
	const { page } = await openSession(browser, "user");
	await page.goto("/forum");
	await page.getByRole("button", PLUS).click();
	const dialog = page.getByRole("dialog", { name: "New post" });
	const box = dialog.getByRole("textbox").first();
	await expect(box).toBeVisible();
	await box.click();
	await page.keyboard.type("Draft from the forum");
	const post = dialog.getByRole("button", { exact: true, name: "Post" });
	await expect(post).toBeEnabled();
	// The tools stand in one row with Post, the cross on the left.
	const bold = await dialog.getByRole("button", { name: "Bold" }).boundingBox();
	const send = await post.boundingBox();
	expect(bold && send).toBeTruthy();
	expect(bold?.y ?? 0).toBeGreaterThanOrEqual(send?.y ?? 0);
	expect(bold?.y ?? 0).toBeLessThan((send?.y ?? 0) + (send?.height ?? 0));
	const cross = await dialog
		.getByRole("button", { name: "Close" })
		.boundingBox();
	const frame = await dialog.boundingBox();
	expect((cross?.x ?? 0) - (frame?.x ?? 0)).toBeLessThan(24);
	// Drafts stands at the other end of the header.
	const drafts = await dialog
		.getByRole("button", { name: "Drafts" })
		.boundingBox();
	expect(
		(frame?.x ?? 0) +
			(frame?.width ?? 0) -
			(drafts?.x ?? 0) -
			(drafts?.width ?? 0)
	).toBeLessThan(24);
});

// The box is a plain one until the editor has loaded (#2532): what is written
// in between is all there afterwards, and the writer goes on typing.
test("writing starts at once, also while the editor is on its way", async ({
	browser,
}) => {
	const { page } = await openSession(browser, "user");
	// Holds back all code that is asked for once `holding` is on.
	const held: (() => void)[] = [];
	let holding = false;
	await page.route("**/_next/static/**/*.js*", async (route) => {
		if (holding) {
			await new Promise<void>((resolve) => {
				held.push(resolve);
			});
		}
		await route.continue();
	});
	await page.goto("/activity");
	const box = page.locator("#compose [data-slot=rich-editor]");
	await expect(box).toHaveJSProperty("tagName", "TEXTAREA");
	holding = true;
	await box.click();
	await page.keyboard.type("Pushing with ");
	await expect(box).toHaveJSProperty("tagName", "TEXTAREA");
	await expect(box).toHaveValue("Pushing with ");
	holding = false;
	for (const go of held) {
		go();
	}
	await expect(box).toHaveJSProperty("tagName", "DIV");
	await expect(box).toBeFocused();
	await page.keyboard.type("the cart");
	await expect(box).toHaveText("Pushing with the cart");
});

test("a closed post is a draft: go on with it, post it, and it is gone", async ({
	browser,
}) => {
	const { api, page } = await openSession(browser, "user");
	const words = `Draft from the forum ${runId()}`;
	await page.goto("/forum");
	const dialog = page.getByRole("dialog", { name: "New post" });
	const list = page.getByRole("dialog", { name: "Drafts" });
	await write(page, dialog, words);
	await page.keyboard.press("Escape");
	await expect(dialog).toBeHidden();
	await expect(page.getByText("Saved to Drafts")).toBeVisible();

	// The window opens empty again, and the draft is in the list.
	await page.getByRole("button", PLUS).click();
	const box = dialog.getByRole("textbox").first();
	await expect(box).toBeVisible();
	await expect(box).not.toContainText(words);
	await dialog.getByRole("button", { name: "Drafts" }).click();
	await list.getByRole("button", { name: words }).click();
	await expect(box).toContainText(words);

	await publish(page, dialog);
	await expect.poll(() => textsOf(api)).not.toContain(words);
});

test("a draft survives a reload, and can be deleted", async ({ browser }) => {
	const { api, page } = await openSession(browser, "user");
	const words = `Half a thought ${runId()}`;
	await page.goto("/forum");
	const dialog = page.getByRole("dialog", { name: "New post" });
	const list = page.getByRole("dialog", { name: "Drafts" });
	await write(page, dialog, words);
	// At once, before it saves by itself.
	await page.reload();
	await expect.poll(() => textsOf(api)).toContain(words);

	await page.setViewportSize({ height: 844, width: 390 });
	await page.getByRole("button", PLUS).click();
	await dialog.getByRole("button", { name: "Drafts" }).click();
	const row = list.getByRole("listitem").filter({ hasText: words });
	await expect(row).toBeVisible();
	// On a phone the list is a drawer at the bottom of the screen.
	const drawer = await list.boundingBox();
	expect((drawer?.y ?? 0) + (drawer?.height ?? 0)).toBeGreaterThan(820);
	await row.getByRole("button", { name: "Delete draft" }).click();
	await page
		.getByRole("alertdialog")
		.getByRole("button", { name: "Delete" })
		.click();
	await expect(row).toHaveCount(0);
	await expect.poll(() => textsOf(api)).not.toContain(words);
});

test("it stands 16 px from the corner at every desktop width", async ({
	browser,
}) => {
	const { page } = await openSession(browser, "user");
	for (const width of [1280, 1440, 1920]) {
		await page.setViewportSize({ height: 900, width });
		await page.goto("/forum");
		const plus = page.getByRole("button", PLUS);
		await expect(plus).toBeVisible();
		const gap = await plus.evaluate((button) => {
			const box = button.getBoundingClientRect();
			// The page's corner: its edge keeps room for the scrollbar, which
			// `clientWidth` leaves out while none shows.
			const area = document.createElement("div");
			area.style.cssText = "position:fixed;inset:0;visibility:hidden";
			document.body.append(area);
			const corner = area.getBoundingClientRect();
			area.remove();
			return {
				bottom: corner.bottom - box.bottom,
				right: corner.right - box.right,
			};
		});
		expect(gap).toEqual({ bottom: 16, right: 16 });
	}
});

test("on a phone a hat on the picture shows whole, and long text hides under the header", async ({
	browser,
}) => {
	const { page } = await openSession(browser, "user");
	await page.setViewportSize({ height: 844, width: 390 });
	await page.goto("/forum");
	await page.getByRole("button", PLUS).click();
	const dialog = page.getByRole("dialog", { name: "New post" });
	const box = dialog.getByRole("textbox").first();
	await expect(box).toBeVisible();
	await box.click();
	const measure = () =>
		dialog.evaluate((drawer) => {
			const rect = (selector: string) => {
				const part = drawer.querySelector(selector);
				if (!part) {
					throw new Error(`No ${selector} in the drawer`);
				}
				return part.getBoundingClientRect();
			};
			const picture = rect('[data-slot="avatar"]');
			const header = rect('[data-slot="dialog-header"]');
			const text = rect('[data-slot="rich-editor"]');
			return {
				header: header.bottom,
				picture: picture.height,
				room: picture.top - header.bottom,
				text: text.top,
				textFromPicture: text.top - picture.top,
			};
		});
	// A hat or a glow is up to 37% of the picture's height above it and stays
	// clear of the header. A streak's flame is higher: the header has no colour
	// until the text is under it (#2005).
	await expect
		.poll(async () => {
			const { picture, room } = await measure();
			return room / picture;
		})
		.toBeGreaterThanOrEqual(0.375);
	expect(Math.abs((await measure()).textFromPicture)).toBeLessThanOrEqual(1);
	const header = dialog.locator('[data-slot="dialog-header"]').first();
	const clear = "rgba(0, 0, 0, 0)";
	await expect(header).toHaveCSS("background-color", clear);

	for (let line = 0; line < 24; line += 1) {
		await page.keyboard.type(`Line ${line}`);
		await page.keyboard.press("Enter");
	}
	await dialog.evaluate((drawer) => {
		drawer.scrollTop = drawer.scrollHeight;
	});
	await expect(header).not.toHaveCSS("background-color", clear);
	const scrolled = await measure();
	expect(scrolled.text).toBeLessThan(scrolled.header);
	// What shows in the middle of the header is the header, not the text.
	const onTop = await dialog.evaluate((drawer) => {
		const bar = drawer.querySelector('[data-slot="dialog-header"]');
		const area = bar?.getBoundingClientRect();
		const hit =
			area &&
			document.elementFromPoint(area.left + area.width / 2, area.bottom - 2);
		return Boolean(hit && bar?.contains(hit));
	});
	expect(onTop).toBe(true);
});

test("on a phone it stands clear of the bar, and chat has none", async ({
	browser,
}) => {
	const { page } = await openSession(browser, "user");
	await page.setViewportSize({ height: 844, width: 390 });
	await page.goto("/forum");
	const plus = page.getByRole("button", PLUS);
	await expect(plus).toBeVisible();
	const button = await plus.boundingBox();
	const bar = await page.locator('[data-navbar-surface="bar"]').boundingBox();
	expect(button && bar).toBeTruthy();
	expect((button?.y ?? 0) + (button?.height ?? 0)).toBeLessThanOrEqual(
		bar?.y ?? 0
	);

	await page.goto("/chat");
	await expect(page.locator("main")).toBeVisible();
	await expect(plus).toHaveCount(0);
});

test("on another player's profile it writes in their guestbook", async ({
	browser,
}) => {
	const host = await me((await openSession(browser, "user2")).api);
	const { api, page } = await openSession(browser, "user");
	const writer = await me(api);
	const where = `Write in ${host.user.name}'s guestbook`;
	const words = `Nice pipes ${runId()}`;
	await page.goto(`/u/${host.profile.steamId}/comments`);
	await page.getByRole("button", { exact: true, name: where }).click();
	const dialog = page.getByRole("dialog", { name: where });
	await dialog.getByRole("textbox").first().click();
	await page.keyboard.type(words);
	// Closed and opened from another page, it is still for this guestbook.
	await page.keyboard.press("Escape");
	await expect(page.getByText("Saved to Drafts")).toBeVisible();
	await page.goto("/forum");
	await page.getByRole("button", PLUS).click();
	await page
		.getByRole("dialog", { name: "New post" })
		.getByRole("button", { name: "Drafts" })
		.click();
	await page
		.getByRole("dialog", { name: "Drafts" })
		.getByRole("button", { name: words })
		.click();
	await expect(
		dialog.getByText(`${host.user.name}'s guestbook`, { exact: true })
	).toBeVisible();
	await publish(page, dialog);
	await page.goto(`/u/${host.profile.steamId}/comments`);
	const entry = page.locator("#profile-tabs article", { hasText: words });
	await expect(entry).toBeVisible();

	// It is a post of the writer's as well, and says whose guestbook it is in.
	await page.goto(`/u/${writer.profile.steamId}`);
	const own = page.locator("article", { hasText: words });
	await expect(own).toBeVisible();
	await expect(
		page.getByRole("link", { name: `In @${host.user.name}'s guestbook` })
	).toBeVisible();
	// The home feed does not have it.
	const feed = await api.get<{ items: { message: string }[] }>(
		"/api/social/feed?scope=users"
	);
	expect(feed.status).toBe(200);
	expect(feed.body.items.some((post) => post.message === words)).toBe(false);
});

for (const [path, role, name, width, height] of [
	["/apply/card-designer", "button", "Submit application", 820, 1180],
	["/arcade", "link", "All leaderboards", 390, 844],
	["/maps", "button", "Request", 1440, 900],
] as const) {
	test(`the last button of a page is not under the plus button: ${path} at ${width}`, async ({
		browser,
	}) => {
		test.skip(
			path === "/apply/card-designer" &&
				!cardDesignerApplicationsOpen(new Date()),
			"card designer applications are closed"
		);
		const { context, page } = await openSession(browser, "user");
		await page.setViewportSize({ height, width });
		await page.goto(path);
		const last = page.locator("main").getByRole(role, { exact: true, name });
		await expect(last).toBeVisible();
		const plus = page.getByRole("button", PLUS);
		await expect(plus).toBeVisible();
		await expect
			.poll(async () => {
				await page.evaluate(() =>
					scrollTo(0, document.documentElement.scrollHeight)
				);
				const box = await last.boundingBox();
				const above = await plus.boundingBox();
				return (above?.y ?? 0) - (box?.y ?? 0) - (box?.height ?? 0);
			})
			.toBeGreaterThanOrEqual(0);
		await context.close();
	});
}
