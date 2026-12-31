// The wishlist (#4987): your own list, a friend's and the windows behind the
// buttons, on a phone, an iPad and a desktop, light and dark. Every test has
// demo players of its own, so all of them can run side by side. The book, the
// shops and the share picture are in wishlist-places.spec.ts.
import type { OwnWishlist, PlayerWishlist } from "@hype/contracts/wishlist";
import { expect, type Locator, type Page, test } from "@playwright/test";

import { me } from "../flows/helpers";
import { PHONE, shoot } from "../new-marks/kit";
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
	rowIds,
	rowOf,
	SEND,
	SETTINGS,
	savedIds,
	savedNote,
	showTo,
	showWindow,
	stock,
	stranger,
	WISHLIST,
	wish,
	writeNote,
} from "./wishlist-kit";

/** 80 letters, the most a note can have. */
const LONG_NOTE =
	"Any level is fine, with an effect if you can. It is for my Medic, not the Pyros!";

const LIST_TITLE = /wishlist$/;
const SPARE_CHIP = /^You have a spare/;
const SPARES_LINE = /to spare/;

/** Hearts from before the wishlist: nobody was asked who may see them. */
const OLD_HEARTS = `
	const ids = JSON.parse(process.env.ITEMS);
	await db.ProfileModel.updateOne(
		{ userId: user._id },
		{ $unset: { "settings.wishlist": 1, "settings.wishlistAsk": 1 } }
	);
	await db.StoreFavouriteModel.insertMany(
		ids.map((itemId) => ({ itemId, userId: user._id }))
	);
`;

test("wishlist (#4987): your own list, its order and Undo", async ({
	browser,
}) => {
	test.setTimeout(LONG);
	const own = await player(browser, "u14");
	const { api, page } = own;
	const ids = await wish(own, [
		"Lost Soul",
		"Wonder Trail",
		"Medic!",
		"Green Orb",
		"Kirby Trail",
		"REM Glitch",
		"Skull Charm",
		"Fire Trail",
		"Earbuds",
		"Sandvich",
		"Taunt Lightning",
		"Raid Pass",
	]);
	const [first, second, third, ...rest] = ids as [
		string,
		string,
		string,
		...string[],
	];
	await writeNote(own, first, "The one I dream of.");
	await writeNote(own, second, LONG_NOTE);

	await page.goto(own.list);
	await expect(rowOf(page, first)).toBeVisible(SLOW);
	expect(await rowIds(page)).toEqual(ids);
	await expect(page.getByText("12 of 200 items.")).toBeVisible();
	await expect(rowOf(page, second).getByText(LONG_NOTE)).toBeVisible();
	await picture(page, "own");
	await picture(page, "own-rows", rowOf(page, rest[1] as string));
	await expectFits(page);

	// The arrow keys move it, the grip keeps the focus, the order is saved.
	const grip = page.locator(`#wish-grip-${third}`);
	await grip.focus();
	for (const place of [2, 1]) {
		await page.keyboard.press("ArrowUp");
		await expect(grip).toHaveAttribute(
			"aria-label",
			`Move Medic!, now ${place} of 12`
		);
		await expect(grip).toBeFocused();
	}
	const moved = [third, first, second, ...rest];
	await expect.poll(() => rowIds(page)).toEqual(moved);
	await expect.poll(() => savedIds(api), SLOW).toEqual(moved);
	await page.reload();
	await expect.poll(() => rowIds(page), SLOW).toEqual(moved);

	// Taken off by mistake: Undo brings back the place and the note.
	await rowOf(page, second)
		.getByRole("button", { name: "Remove Wonder Trail" })
		.click();
	await expect(rowOf(page, second)).toHaveCount(0);
	await expect(page.getByText("Wonder Trail is off your wishlist")).toBeVisible(
		SLOW
	);
	expect(await savedIds(api)).not.toContain(second);
	await page.getByRole("button", { name: "Undo" }).click();
	await expect(rowOf(page, second).getByText(LONG_NOTE)).toBeVisible(SLOW);
	await expect.poll(() => savedIds(api), SLOW).toEqual(moved);
	expect(await savedNote(api, second)).toBe(LONG_NOTE);
	await page.reload();
	await expect(rowOf(page, second).getByText(LONG_NOTE)).toBeVisible(SLOW);
	expect(await rowIds(page)).toEqual(moved);
});

test("wishlist (#4987): a friend's list and its buttons", async ({
	browser,
}) => {
	test.setTimeout(LONG);
	const owner = await player(browser, "u15");
	const viewer = await player(browser, "u16");
	await befriend(owner, viewer);
	const [sandvich, orb, , , , bundle] = await wish(owner, [
		"Sandvich",
		"Purple Orb",
		"Medic!",
		"REM Glitch",
		"Lost Soul",
		"Festive Mystery Bundle",
		"Meat Chunk",
	]);
	await writeNote(owner, sandvich as string, "Always hungry.");
	await write(owner.api, "PATCH", SETTINGS, { tradeOffersTitan: "friends" });
	// The orb can be traded and not given: "Trade yours".
	stock(viewer.key, 5000, [
		["Sandvich", 3],
		["Purple Orb", 1],
	]);

	const { body } = await viewer.api.get<PlayerWishlist>(
		`${WISHLIST}/players/${owner.steamId}`
	);
	const wishOf = (id?: string) => body.items.find(({ item }) => item.id === id);
	expect(wishOf(sandvich)?.mine).toMatchObject({
		canGive: true,
		canTrade: true,
	});
	expect(wishOf(orb)?.mine).toMatchObject({ canGive: false, canTrade: true });
	expect(wishOf(bundle)).toMatchObject({ mine: null, shop: null });
	expect(body.items.some(({ mine, shop }) => shop && !mine)).toBe(true);

	const { page } = viewer;
	await page.goto(owner.list);
	await expect(
		page.getByRole("heading", { level: 2, name: LIST_TITLE })
	).toBeVisible(SLOW);
	for (const { fillsBook, item, mine, shop } of body.items) {
		const row = rowOf(page, item.id);
		const button = (name: RegExp | string) =>
			row.getByRole("button", { exact: typeof name === "string", name });
		await expect(button("Give yours")).toHaveCount(mine?.canGive ? 1 : 0);
		await expect(button("Trade yours")).toHaveCount(
			mine && !mine.canGive ? 1 : 0
		);
		await expect(button(GIFT)).toHaveCount(shop ? 1 : 0);
		await expect(row.getByText("How to get it")).toHaveCount(
			mine || shop ? 0 : 1
		);
		await expect(row.getByText("For the collection book")).toHaveCount(
			fillsBook ? 1 : 0
		);
	}
	await expect(page.getByText("-25%").first()).toBeVisible();
	await picture(page, "friend");
	await picture(page, "friend-rows", rowOf(page, bundle as string));
	await expectFits(page);

	const chip = page.getByRole("button", { name: SPARE_CHIP });
	await chip.click();
	await expect(chip).toHaveAttribute("aria-pressed", "true");
	const spares = body.items.filter(({ mine }) => mine);
	await expect
		.poll(() => rowIds(page))
		.toEqual(spares.map(({ item }) => item.id));
	await picture(page, "friend-spares", chip);
});

/** Holds a finger on the picture until the item's window is open. */
async function holdUntilOpen(page: Page, image: Locator, card: Locator) {
	await image.evaluate((el) => el.scrollIntoView({ block: "center" }));
	const box = await image.boundingBox();
	if (!box) {
		throw new Error("the picture has no place on the page");
	}
	const finger = await page.context().newCDPSession(page);
	await finger.send("Input.dispatchTouchEvent", {
		touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
		type: "touchStart",
	});
	try {
		await expect(card).toBeVisible({ timeout: 5000 });
	} finally {
		await finger.send("Input.dispatchTouchEvent", {
			touchPoints: [],
			type: "touchEnd",
		});
		await finger.detach();
	}
}

test("wishlist (#4987): the heart in an item's window on a phone", async ({
	browser,
}) => {
	test.setTimeout(LONG);
	const own = await player(browser, "u09", { touch: true });
	const { api, page } = own;
	const [trail, sandvich] = (await wish(own, ["Okami Trail", "Sandvich"])) as [
		string,
		string,
	];
	await page.setViewportSize(PHONE);
	await page.goto(own.list);
	const image = rowOf(page, trail).locator("[data-item-hover]");
	await expect(image).toBeVisible(SLOW);
	const card = page.locator("#item-preview-card");
	// Again when the page was not ready for the first press.
	await expect(() => holdUntilOpen(page, image, card)).toPass({
		timeout: 60_000,
	});
	const heart = card.getByRole("button", { name: HEART });
	const close = card.getByRole("button", { exact: true, name: "Close" });
	await expect(heart).toHaveAttribute("aria-pressed", "true", SLOW);
	await expect(close).toBeVisible();
	await shoot(page, "wishlist-item-window", [PHONE], { suite: "design-proof" });

	// A finger must not close the window when it wants the heart.
	const [a, b] = [await heart.boundingBox(), await close.boundingBox()];
	if (!(a && b)) {
		throw new Error("the heart or the close button is not on the screen");
	}
	const apart =
		a.x + a.width <= b.x ||
		b.x + b.width <= a.x ||
		a.y + a.height <= b.y ||
		b.y + b.height <= a.y;
	expect(apart, `heart ${JSON.stringify(a)}, close ${JSON.stringify(b)}`).toBe(
		true
	);
	await heart.tap();
	await expect.poll(() => savedIds(api), SLOW).toEqual([sandvich]);
});

test("wishlist (#4987): the gift, give and trade windows", async ({
	browser,
}) => {
	test.setTimeout(LONG);
	const owner = await player(browser, "u10");
	const viewer = await player(browser, "u11");
	await befriend(owner, viewer);
	const [sandvich, medic, soul] = (await wish(owner, [
		"Sandvich",
		"Medic!",
		"Lost Soul",
	])) as [string, string, string];
	await write(owner.api, "PATCH", SETTINGS, { tradeOffersTitan: "friends" });
	// Enough for Medic!, too little for Lost Soul.
	stock(viewer.key, 1000, [["Sandvich", 2]]);
	const { page } = viewer;
	await page.goto(owner.list);

	const gift = dialogWith(page, "Send a gift");
	await rowOf(page, soul).getByRole("button", { name: GIFT }).click(SLOW);
	await expect(gift).toBeVisible(SLOW);
	await expect(gift.getByRole("button", { name: SEND })).toHaveCount(0);
	await showWindow(page, "gift-short", gift);
	await closeWindow(page, gift);

	await rowOf(page, sandvich)
		.getByRole("button", { name: "Give yours" })
		.click();
	const give = dialogWith(page, SPARES_LINE);
	await showWindow(page, "give", give);
	await give.getByRole("button", { name: "Trade it instead" }).click();
	const trade = dialogWith(page, "Trading with");
	await expect(
		trade.getByRole("button", { name: "Send trade offer" })
	).toBeVisible(SLOW);
	await showWindow(page, "trade", trade);

	// A gift that is paid leaves the list.
	await page.goto(owner.list);
	await rowOf(page, medic).getByRole("button", { name: GIFT }).click(SLOW);
	await expect(gift.getByRole("button", { name: SEND })).toBeVisible(SLOW);
	await showWindow(page, "gift", gift);
	await gift.getByRole("button", { name: SEND }).click();
	await expect(gift).toBeHidden(SLOW);
	await expect(rowOf(page, medic)).toHaveCount(0, SLOW);
	expect(await savedIds(owner.api)).toEqual([sandvich, soul]);
	expect((await me(viewer.api)).balances.credits).toBeLessThan(1000);
});

test("wishlist (#4987): a friend's private list shows no items", async ({
	browser,
}) => {
	test.setTimeout(LONG);
	const owner = await player(browser, "u21");
	const viewer = await player(browser, "u22");
	await befriend(owner, viewer);
	await wish(owner, ["Glitched Orb", "Spellbook"]);
	await showTo(owner, "private");
	const answer = await viewer.api.get(`${WISHLIST}/players/${owner.steamId}`);
	expect(answer.status).toBe(403);
	expect(JSON.stringify(answer.body)).not.toContain("Glitched Orb");
	const { page } = viewer;
	await page.goto(owner.list);
	await expect(page.getByText("This wishlist is private.")).toBeVisible(SLOW);
	await expect(page.locator("[data-row]")).toHaveCount(0);
	// Not in what the server sent either.
	expect(await page.content()).not.toContain("Glitched Orb");
	await picture(page, "friend-private");
	await expectFits(page);
});

test("wishlist (#4987): your own empty list", async ({ browser }) => {
	test.setTimeout(LONG);
	const { api, list, page } = await player(browser, "u39");
	expect(await savedIds(api)).toEqual([]);
	await page.goto(list);
	await expect(page.getByText("Nothing on your wishlist yet")).toBeVisible(
		SLOW
	);
	await expect(page.getByText("See what your book is missing")).toBeVisible();
	await picture(page, "own-empty");
	await expectFits(page);
});

test("wishlist (#4987): old hearts ask who may see them", async ({
	browser,
}) => {
	test.setTimeout(LONG);
	const { api, key, list, page } = await player(browser, "u38");
	const ids = itemIds(key, ["Okami Trail", "Earbuds", "Sandvich"]);
	inDatabase("add old hearts", OLD_HEARTS, {
		ITEMS: JSON.stringify(ids),
		KEY: key,
	});
	const before = (await api.get<OwnWishlist>(WISHLIST)).body;
	expect([before.ask, before.audience]).toEqual([true, "private"]);
	await page.goto(list);
	const question = page.getByText("Your favourites are now your wishlist");
	await expect(question).toBeVisible(SLOW);
	await picture(page, "own-ask", question);
	await expectFits(page);
	await page.getByRole("button", { exact: true, name: "Friends" }).click();
	await expect(question).toHaveCount(0);
	await expect
		.poll(
			async () => (await api.get<OwnWishlist>(WISHLIST)).body.audience,
			SLOW
		)
		.toBe("friends");
});

test("wishlist (#4987): the note window", async ({ browser }) => {
	test.setTimeout(LONG);
	const own = await player(browser, "u37");
	const { api, page } = own;
	const [, second] = (await wish(own, [
		"Earbuds",
		"Forever Alone Trail",
		"Spellbook",
	])) as [string, string, string];
	await writeNote(own, second, LONG_NOTE);
	await page.goto(own.list);
	await rowOf(page, second)
		.getByRole("button", { name: "Note on Forever Alone Trail" })
		.click(SLOW);
	const dialog = dialogWith(page, "Forever Alone Trail");
	const field = dialog.getByLabel("Note", { exact: true });
	await expect(field).toHaveValue(LONG_NOTE, SLOW);
	await expect(
		dialog.getByRole("button", { name: "Move to top" })
	).toBeVisible();
	await showWindow(page, "note", dialog);
	// One word as long as a note can be must not push the page wider.
	const word = "W".repeat(80);
	await field.fill(word);
	await dialog.getByRole("button", { name: "Save note" }).click();
	await expect(dialog).toBeHidden(SLOW);
	await expect(rowOf(page, second).getByText(word)).toBeVisible();
	await expect.poll(() => savedNote(api, second), SLOW).toBe(word);
	await expectFits(page);
});

test("wishlist (#4987): a list for everyone, signed out", async ({
	browser,
}) => {
	test.setTimeout(LONG);
	const owner = await player(browser, "u23");
	const [trail] = (await wish(owner, [
		"Wonder Trail",
		"Kirby Trail",
		"Green Orb",
		"Earbuds",
	])) as [string];
	await writeNote(owner, trail, "For my birthday, maybe?");
	await showTo(owner, "everyone");
	const { context, page } = await stranger(browser);
	await page.goto(owner.list);
	await expect(rowOf(page, trail)).toBeVisible(SLOW);
	await expect(page.locator("[data-row]")).toHaveCount(4);
	await picture(page, "signed-out");
	await expectFits(page);
	await rowOf(page, trail).getByRole("button", { name: GIFT }).click();
	const gift = dialogWith(page, "Send a gift");
	await expect(gift.getByText("Sign in to send it")).toBeVisible(SLOW);
	await showWindow(page, "signed-out-gift", gift);
	await context.close();
});
