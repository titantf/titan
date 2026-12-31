// The wishlist (#4987) outside its own page: the collection book, the gift
// shop, the shop's heart and the share picture, and a gift somebody else was
// faster with. The lists and their windows are in wishlist.spec.ts.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BookGaps } from "@hype/contracts/wishlist";
import { expect, type Page, test } from "@playwright/test";

import { collectionPageHref } from "../../src/config/collection-views";
import { BASE_URL, SCREENSHOT_DIR, WEB_DIR } from "../env";
import { me } from "../flows/helpers";
import { SLOW, write } from "../social-proof/kit";
import { inDatabase } from "../two-step/kit";
import { dialogWith } from "./kit";
import {
	befriend,
	closeWindow,
	expectFits,
	GIFT,
	HEART,
	itemIds,
	LONG,
	picture,
	player,
	rowOf,
	SEND,
	savedIds,
	showTo,
	showWindow,
	stock,
	stranger,
	WISHLIST,
	wish,
} from "./wishlist-kit";

const DAY = 86_400_000;
/** The longest name Steam allows. */
const LONG_NAME = "Sir Overheal von Medigun the 3rd";
const TRAILS = [
	"Kaleidoscope Trail",
	"Okami Trail",
	"Kirby Trail",
	"Battlefield Trail",
	"Forever Alone Trail",
	"Devil Smiley Trail",
	"Wonder Trail",
];

const TRAILS_SECTION = /^Trails/;
const ADD_MISSING = /^Add (\d+) missing to wishlist$/;
const FILTER_CHIP = /^On my wishlist/;
const FILL_LINE = /^You can fill \d+ gaps?$/;
const BIRTHDAY = /^Birthday (today|this week)$/;
const PLAYER_LIST = /\/u\/\d+\/wishlist$/;
const OWN_LIST = /\/u\/\d+\/wishlist#profile-tabs$/;
const SHOP_CHIP = /^Wishlist/;
const CART = /\/cart$/;

const RENAME = `
	await db.ProfileModel.updateOne(
		{ userId: user._id },
		{ $set: { name: process.env.NAME } }
	);
`;

test("wishlist (#4987): somebody was faster", async ({ browser }) => {
	test.setTimeout(LONG);
	const owner = await player(browser, "u17");
	// Not a friend: a friend may still give what the owner's book misses.
	const viewer = await player(browser, "u20");
	const [trail] = (await wish(owner, ["Okami Trail", "Spellbook"])) as [string];
	await showTo(owner, "everyone");
	stock(viewer.key, 5000);
	const { page } = viewer;
	await page.goto(owner.list);
	await rowOf(page, trail).getByRole("button", { name: GIFT }).click(SLOW);
	const gift = dialogWith(page, "Send a gift");
	await expect(gift).toBeVisible(SLOW);
	await write(owner.api, "DELETE", `${WISHLIST}/items/${trail}`);
	await gift.getByRole("button", { name: SEND }).click(SLOW);
	const gone = dialogWith(page, "no longer needs this");
	await expect(gone.getByText("You were not charged.")).toBeVisible(SLOW);
	expect((await me(viewer.api)).balances.credits).toBe(5000);
	await showWindow(page, "just-got", gone);
	await gone.getByRole("button", { name: "See the rest of the list" }).click();
	await expect(gone).toBeHidden(SLOW);
	await expect(rowOf(page, trail)).toHaveCount(0, SLOW);
});

test("wishlist (#4987): your own book, its hearts and filter", async ({
	browser,
}) => {
	test.setTimeout(LONG);
	const { api, page } = await player(browser, "u24");
	await page.goto("/collection");
	const heading = page.getByRole("button", { name: TRAILS_SECTION });
	const panel = heading.locator("xpath=..");
	const add = panel.getByRole("button", { name: ADD_MISSING });
	await expect(async () => {
		if ((await heading.getAttribute("aria-expanded")) !== "true") {
			await heading.click();
		}
		await expect(add).toBeVisible({ timeout: 5000 });
	}).toPass({ timeout: 45_000 });

	const off = panel.getByRole("button", { name: "Add to wishlist" });
	const on = panel.getByRole("button", { name: "Remove from wishlist" });
	await off.first().click();
	await expect(on).toHaveCount(1);
	await expect(panel.getByText("On your wishlist")).toHaveCount(1);
	await picture(page, "book", heading);
	await expectFits(page);

	const words = await add.innerText();
	const missing = Number(ADD_MISSING.exec(words.trim())?.[1]);
	expect(missing).toBeGreaterThan(0);
	await add.click();
	await expect(page.getByText(`Added ${missing} item`)).toBeVisible(SLOW);
	await expect(add).toHaveCount(0);
	await expect(on).toHaveCount(missing + 1);
	expect(await savedIds(api)).toHaveLength(missing + 1);

	const chip = page.getByRole("button", { name: FILTER_CHIP });
	await chip.click();
	await expect(chip).toHaveAttribute("aria-pressed", "true");
	await expect(on).toHaveCount(missing + 1);
	await expect(
		page.getByRole("button", { exact: true, name: "Add to wishlist" })
	).toHaveCount(0);
	await picture(page, "book-filter", chip);
	await expectFits(page);
});

test("wishlist (#4987): the gaps in a friend's book", async ({ browser }) => {
	test.setTimeout(LONG);
	const owner = await player(browser, "u25");
	const viewer = await player(browser, "u26");
	await befriend(owner, viewer);
	const gapsOf = async () =>
		(
			await viewer.api.get<BookGaps>(
				`${WISHLIST}/players/${owner.steamId}/gaps`
			)
		).body.gaps;
	const missing = new Set((await gapsOf()).map(({ itemId }) => itemId));
	const trails = itemIds(viewer.key, TRAILS);
	const at = trails.findIndex((id) => missing.has(id));
	expect(at, "the owner misses a trail").toBeGreaterThanOrEqual(0);
	stock(viewer.key, 5000, [[TRAILS[at] as string, 2]]);
	await expect
		.poll(
			async () =>
				(await gapsOf()).find(({ itemId }) => itemId === trails[at])?.mine
					?.canGive,
			{ timeout: 90_000 }
		)
		.toBe(true);

	const { page } = viewer;
	await page.goto(collectionPageHref("book", owner.steamId));
	const heading = page.getByRole("button", { name: TRAILS_SECTION });
	const panel = heading.locator("xpath=..");
	const line = panel.getByText(FILL_LINE);
	await expect(async () => {
		if ((await heading.getAttribute("aria-expanded")) !== "true") {
			await heading.click();
		}
		await expect(line).toBeVisible({ timeout: 5000 });
	}).toPass({ timeout: 45_000 });
	// What the viewer has to spare comes first, with one button.
	const card = panel.locator("li").first();
	await expect(card.getByRole("button")).toHaveText(["Give yours"]);
	// No hearts in somebody else's book.
	await expect(panel.getByRole("button", { name: HEART })).toHaveCount(0);
	await picture(page, "friend-book", line);
	await expectFits(page);
});

test("wishlist (#4987): friends' wishlists in the gift shop", async ({
	browser,
}) => {
	test.setTimeout(LONG);
	const viewer = await player(browser, "u27");
	const birthday = await player(browser, "u28");
	const friend = await player(browser, "u29");
	await befriend(viewer, birthday);
	await befriend(viewer, friend);
	await wish(birthday, ["Earbuds", "Okami Trail", "Skull Charm", "REM Glitch"]);
	await wish(birthday, ["Spellbook"]);
	await wish(friend, ["Sandvich", "Wonder Trail"]);
	stock(viewer.key, 5000, [["Sandvich", 2]]);
	// Yesterday: it has begun in every time zone, and the window is still open.
	const day = new Date(Date.now() - DAY);
	await write(birthday.api, "PUT", "/api/core/settings/birthday", {
		day: day.getUTCDate(),
		month: day.getUTCMonth() + 1,
	});

	const { page } = viewer;
	await page.goto("/gifts");
	const title = page.getByRole("heading", { name: "Friends' wishlists" });
	await expect(title).toBeVisible(SLOW);
	const section = title.locator("xpath=..");
	await expect(section.getByText(BIRTHDAY)).toHaveCount(1);
	await expect(section.getByText("Pick a gift")).toHaveCount(1);
	await expect(section.getByText("5 wishes")).toHaveCount(1);
	await expect(section.getByText("2 wishes")).toHaveCount(1);
	const see = section.getByLabel("See the wishlist of");
	await expect(see).toHaveCount(1);
	await picture(page, "gift-shop", title);
	await picture(page, "gift-shop-friend", see);
	await expectFits(page);
	await see.click();
	await expect(page).toHaveURL(PLAYER_LIST, SLOW);
	await expect(page.locator("[data-row]")).toHaveCount(2, SLOW);
});

test("wishlist (#4987): the heart in the shop, also after Back", async ({
	browser,
}) => {
	test.setTimeout(LONG);
	const { api, page } = await player(browser, "u30");
	const [trail] = itemIds("u30", ["Okami Trail"]);
	await page.goto("/shop?q=Okami%20Trail");
	const card = page
		.locator("main .item-frame")
		.filter({ hasText: "Okami Trail" })
		.first();
	const heart = card.getByRole("button", { name: HEART });
	await expect(heart).toHaveAttribute("aria-pressed", "false", SLOW);
	await picture(page, "shop-card-off", card);
	await heart.click();
	await expect(heart).toHaveAttribute("aria-pressed", "true");
	await picture(page, "shop-card", card);
	await expectFits(page);

	await page.locator('main a[href="/cart"]').first().click();
	await expect(page).toHaveURL(CART, SLOW);
	await page.goBack();
	await expect(heart).toHaveAttribute("aria-pressed", "true", SLOW);
	expect(await savedIds(api)).toEqual([trail]);

	await card.locator(":scope > button").click();
	const dialog = dialogWith(page, "Okami Trail");
	const wide = dialog.getByRole("button", { name: HEART });
	await expect(wide).toHaveText("On your wishlist", SLOW);
	await showWindow(page, "shop-window", dialog);
	// Off in the window is off on the card too.
	await wide.click();
	await expect(wide).toHaveText("Wishlist");
	await closeWindow(page, dialog);
	await expect(heart).toHaveAttribute("aria-pressed", "false");
	await expect.poll(() => savedIds(api), SLOW).toEqual([]);

	// Every way to your own list ends on the one page of it.
	await heart.click();
	await page.getByRole("button", { name: "View wishlist" }).click(SLOW);
	await expect(page).toHaveURL(OWN_LIST, SLOW);
	await expect(rowOf(page, trail)).toBeVisible(SLOW);
	await page.goto("/collection");
	await page
		.getByRole("navigation", { name: "Inventory pages" })
		.getByRole("link", { name: "Wishlist" })
		.click(SLOW);
	await expect(page).toHaveURL(OWN_LIST, SLOW);
	await page.goto("/shop");
	await page.getByRole("button", { name: SHOP_CHIP }).first().click(SLOW);
	const whole = page.getByRole("link", { name: "See your whole wishlist (1)" });
	await expect(whole).toBeVisible(SLOW);
	await picture(page, "shop-chip", whole);
	await expectFits(page);
	await whole.click();
	await expect(page).toHaveURL(OWN_LIST, SLOW);
});

test("wishlist (#4987): /wishlist asks a stranger to sign in", async ({
	browser,
}) => {
	const { context, page } = await stranger(browser);
	await page.goto("/wishlist");
	await expect(page.getByText("Sign in to see your wishlist.")).toBeVisible(
		SLOW
	);
	await context.close();
});

/** Saves the picture a link to this page shows in a chat; its bytes and alt. */
async function sharePicture(page: Page, address: string, name: string) {
	await page.goto(address);
	const meta = (property: string) =>
		page
			.locator(`meta[property="${property}"]`)
			.first()
			.getAttribute("content", SLOW);
	// The address on the page can name the live site: ask the local one.
	const { pathname, search } = new URL(
		(await meta("og:image")) ?? "",
		BASE_URL
	);
	const alt = await meta("og:image:alt");
	const answer = await page.request.get(`${BASE_URL}${pathname}${search}`);
	expect(answer.status()).toBe(200);
	expect(answer.headers()["content-type"]).toBe("image/png");
	const bytes = await answer.body();
	const shots = join(SCREENSHOT_DIR, "design-proof");
	mkdirSync(shots, { recursive: true });
	writeFileSync(join(shots, `wishlist-share-${name}.png`), bytes);
	return { alt, bytes };
}

test("wishlist (#4987): the share picture", async ({ browser }) => {
	test.setTimeout(LONG);
	const long = await player(browser, "u31");
	const empty = await player(browser, "u32");
	const hidden = await player(browser, "u36");
	inDatabase("set a long name", RENAME, { KEY: long.key, NAME: LONG_NAME });
	await wish(long, ["Forever Alone Trail", "Earbuds", "Lost Soul", "Medic!"]);
	await wish(hidden, ["Glitched Orb"]);
	await showTo(long, "everyone");
	await showTo(empty, "everyone");
	await showTo(hidden, "private");
	const { context, page } = await stranger(browser);
	// The site's own card, for a list there is nothing to show of.
	const site = readFileSync(join(WEB_DIR, "public", "og", "titan.png"));

	const card = await sharePicture(page, long.list, "long-name");
	expect(card.bytes.equals(site)).toBe(false);
	expect(card.alt).toContain(`${LONG_NAME}'s wishlist on titan.tf: 4 items`);
	await expect(page.locator("[data-row]")).toHaveCount(4, SLOW);
	await picture(page, "long-name");
	await expectFits(page);

	const nothing = await sharePicture(page, empty.list, "empty");
	expect(nothing.bytes.equals(site)).toBe(true);
	const secret = await sharePicture(page, hidden.list, "private");
	expect(secret.bytes.equals(site)).toBe(true);
	expect(secret.alt ?? "").not.toContain("Glitched Orb");
	await context.close();
});
