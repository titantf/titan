// Trading, listing and bundling while the page shows an older state: an item
// that is gone from an offer, a buyer who waits for another item, a list that
// did not load, an item favourited in a second tab. Demo data only.
import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { clickUntil } from "../flows/helpers";
import { DESKTOP, PHONE } from "../new-marks/kit";
import { SLOW } from "../social-proof/kit";
import { enter } from "./kit";
import { answerTo, copiesOf, grant, picture, tile } from "./late-answers-kit";

const OFFER_PATH = /\/api\/market\/(trades|posts)/;
const LISTINGS_PATH = /\/market\/listings$/;
const BUNDLES_PATH = /\/market\/mysteryboxes$/;
const RETRY = /Retry|Try again/;
const NOBODY = /Nobody who takes offers from you is online/;
const PLAYERS = "**/api/market/live-trades/players*";
const ALL_SIZES = [PHONE, DESKTOP];

test.setTimeout(240_000);

test("late answers: an offer says which item is gone and sends without it (#3824)", async ({
	browser,
}) => {
	const poster = await enter(browser, "user2");
	const post = await poster.api.send<{ id: string }>(
		"POST",
		"/api/market/posts",
		{
			hasCredits: 0.5,
			notes: "Fifty cents for an offer",
			shareToFeed: false,
			wants: [{ kind: "offers" }],
		}
	);
	expect(post.status).toBe(201);
	const { api, page } = await enter(browser, "user");
	const [gone, kept] = grant(
		"user",
		["Skull Charm", "Lost Soul", "Kirby Trail", "Okami Trail"],
		2
	);
	if (!(gone && kept)) {
		throw new Error("two items are needed");
	}
	await page.goto(`/trading/new?post=${post.body.id}`);
	const main = page.getByRole("main");
	const search = main.getByRole("searchbox").first();
	for (const item of [gone, kept]) {
		await search.fill(item.name, SLOW);
		await clickUntil(
			main.locator("button[aria-pressed=false]", { hasText: item.name }),
			main.getByRole("button", { name: `Remove ${item.name}` })
		);
	}
	const sold = await api.send(
		"POST",
		`/api/inventory/items/${gone.id}/sell`,
		{}
	);
	expect(sold.status).toBe(200);

	const send = main.getByRole("button", { name: "Send trade offer" });
	const refused = answerTo(page, OFFER_PATH);
	await send.click();
	expect([400, 404, 409]).toContain((await refused).status());
	const note = main
		.getByRole("status")
		.filter({ hasText: "Not in the item list: 1." });
	await expect(note).toBeVisible(SLOW);
	await picture(page, "3824-item-is-gone", { sizes: ALL_SIZES });
	await note.getByRole("button", { exact: true, name: "Remove" }).click();
	await expect(note).toHaveCount(0);

	const answer = answerTo(page, OFFER_PATH);
	await send.click();
	const sent = await answer;
	expect(sent.status()).toBe(201);
	const asked = sent.request().postData() ?? "";
	expect(asked).toContain(kept.id);
	expect(asked).not.toContain(gone.id);
	await expect(page).toHaveURL((url) => url.pathname === "/trading/sent", SLOW);
});

test("late answers: a waiting buyer is offered for their own item only (#3825)", async ({
	browser,
}) => {
	const buyer = await enter(browser, "user2");
	const { api, page } = await enter(browser, "user");
	const [wanted, other] = grant(
		"user",
		[
			"Devil Smiley Trail",
			"Wonder Trail",
			"Kaleidoscope Trail",
			"Forever Alone Trail",
		],
		2
	);
	if (!(wanted && other)) {
		throw new Error("two items are needed");
	}
	const order = await buyer.api.send(
		"POST",
		"/api/market/orders",
		{
			allowAboveListing: true,
			itemId: wanted.itemId,
			price: 2,
			quantity: 1,
		},
		{ idempotencyKey: randomUUID() }
	);
	expect(order.status).toBe(201);

	await page.goto(`/market?sell=${wanted.id}`);
	const dialog = page
		.getByRole("dialog")
		.filter({ hasText: "Sell on the Market" });
	await expect(dialog.getByText("to a waiting buyer").first()).toBeVisible(
		SLOW
	);
	const price = dialog.locator("#listing-price");
	const list = dialog.locator("form button[type=submit]");
	const waiting = dialog.getByText("A buyer is waiting at");
	await price.fill("1.50");
	await list.click();
	await expect(waiting).toBeVisible(SLOW);
	await waiting.scrollIntoViewIfNeeded();
	await picture(page, "3825-buyer-waits");

	await dialog.getByRole("searchbox").first().fill(other.name);
	await tile(dialog, other).first().click(SLOW);
	await expect(waiting).toHaveCount(0, SLOW);
	await expect(price).toHaveValue("1.50");
	await list.scrollIntoViewIfNeeded();
	await picture(page, "3825-other-item");
	const answer = answerTo(page, LISTINGS_PATH);
	await list.click();
	const listed = await answer;
	expect(listed.status()).toBe(201);
	expect(listed.request().postData()).toContain(other.id);

	// The buyer still waits, and their item is still the seller's.
	const quote = await api.get<{ sellNow: number | null }>(
		`/api/market/items/${wanted.itemId}/me`
	);
	expect(quote.body.sellNow).toBe(200);
	expect(await copiesOf(api, wanted.itemId)).toBe(1);
	expect(await copiesOf(api, other.itemId)).toBe(0);
});

test("late answers: a live trade says that the players did not load (#3902)", async ({
	browser,
}) => {
	const { page } = await enter(browser, "user");
	await page.route(PLAYERS, (route) =>
		route.fulfill({
			json: { error: { code: "INTERNAL", message: "Something went wrong" } },
			status: 500,
		})
	);
	await page.goto("/trading/live");
	const failed = page.getByText("Couldn't load who is online");
	await expect(failed).toBeVisible(SLOW);
	await expect(page.getByText(NOBODY)).toHaveCount(0);
	await picture(page, "3902-players-did-not-load", { sizes: ALL_SIZES });

	await page.unroute(PLAYERS);
	const loaded = page.waitForResponse(
		(r) => r.url().includes("/live-trades/players") && r.status() === 200,
		SLOW
	);
	await page.getByRole("main").getByRole("button", { name: RETRY }).click();
	await loaded;
	await expect(failed).toHaveCount(0, SLOW);
});

test("late answers: a bundle says to unfavourite an item favourited in another tab (#3904)", async ({
	browser,
}) => {
	const { api, page } = await enter(browser, "user");
	const [item] = grant("user", ["Taunt Lightning", "Ubercharge Sparks"]);
	if (!item) {
		throw new Error("an item is needed");
	}
	const favourite = async (on: boolean) => {
		const { status } = await api.send(
			"POST",
			`/api/inventory/items/${item.id}/favourite`,
			{ favourite: on }
		);
		expect(status).toBe(200);
	};
	await page.goto("/market/bundles");
	const dialog = page.getByRole("dialog");
	await clickUntil(
		page
			.getByRole("main")
			.getByRole("button", { name: "Create a bundle" })
			.first(),
		dialog
	);
	await dialog.locator("#box-name").fill("Demo bundle");
	await dialog.locator("#box-price").fill("5");
	await dialog.getByRole("searchbox").first().fill(item.name);
	await tile(dialog, item).first().click(SLOW);
	await favourite(true);

	const create = dialog.getByRole("button", {
		exact: true,
		name: "Create bundle",
	});
	const refused = answerTo(page, BUNDLES_PATH);
	await create.click(SLOW);
	const answer = await refused;
	expect(answer.status()).toBe(409);
	expect(await answer.text()).toContain("FAVOURITE");
	const said = page.getByText(
		"Favourited items cannot be put in a bundle. Unfavourite them first."
	);
	await expect(said).toBeVisible(SLOW);
	await picture(page, "3904-unfavourite-first", { keep: said });
	expect(await copiesOf(api, item.itemId)).toBe(1);

	await favourite(false);
	const created = answerTo(page, BUNDLES_PATH);
	await create.click(SLOW);
	expect((await created).status()).toBe(201);
	await expect.poll(() => copiesOf(api, item.itemId), SLOW).toBe(0);
});
