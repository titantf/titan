// Buying, selling, slotting and granting while the page shows an older state:
// a window closed before the answer, an item sold in another tab, a new shop
// price, a refused grant. Demo data only.
import { expect, type Page, test } from "@playwright/test";

import { type Api, me } from "../flows/helpers";
import { SLOW } from "../social-proof/kit";
import { enter } from "./kit";
import {
	answerTo,
	changeItem,
	copiesOf,
	grant,
	hold,
	keepWaiting,
	keyOf,
	named,
	picture,
	tile,
	titaniumCopies,
} from "./late-answers-kit";

const BUY = /Buy.*now/;
const BUY_PATH = /\/shop\/buy$/;
const SELL = /Hold to sell for/;
const SELL_PATH = /\/sell$/;
const SLOT_PATH = /\/slot$/;
const TITANIUM_PATH = /\/admin\/titanium$/;
const CHEMISTRY_PATH = /\/admin\/grants$/;
/** 60% of 1055 is 633: no other price of the demo shop gives it. */
const LOWER_PRICE = 1055;
const LOWER_PAYOUT = 633;

test.setTimeout(240_000);

test("late answers: buying again after closing the window gives a second copy (#3807)", async ({
	browser,
}) => {
	const { api, page } = await enter(browser, "modNew");
	const name = "Death Rattle";
	const { body } = await api.get<{
		items: { id: string; name: string; salePrice: number }[];
	}>(`/api/commerce/shop/items?search=${encodeURIComponent(name)}`);
	const item = body.items.find((found) => found.name === name);
	if (!item) {
		throw new Error(`${name} is not in the shop`);
	}
	const copies = await copiesOf(api, item.id);
	const { credits } = (await me(api)).balances;

	await page.goto("/shop");
	await page.getByRole("searchbox", { name: "Search items" }).fill(name);
	const open = tile(page.getByRole("main"), item).first();
	const buy = page.getByRole("dialog").getByRole("button", { name: BUY });
	const late = await keepWaiting(page, "**/api/commerce/shop/buy");
	const bought = page.getByText("It is in your inventory.");

	await open.click(SLOW);
	await buy.click(SLOW);
	await expect.poll(() => late.sent.length, SLOW).toBe(1);
	await page.keyboard.press("Escape");
	await expect(buy).toHaveCount(0);
	const first = answerTo(page, BUY_PATH);
	late.release();
	expect((await first).status()).toBe(200);
	await expect(bought).toBeVisible(SLOW);
	await page.keyboard.press("Escape");
	await expect(bought).toHaveCount(0, SLOW);

	await open.click(SLOW);
	const second = answerTo(page, BUY_PATH);
	await buy.click(SLOW);
	expect((await second).status()).toBe(200);
	await expect(bought).toBeVisible(SLOW);
	await picture(page, "3807-second-copy");

	expect(late.sent).toHaveLength(2);
	expect(keyOf(late.sent[0])).toBeTruthy();
	expect(keyOf(late.sent[1])).not.toBe(keyOf(late.sent[0]));
	expect(await copiesOf(api, item.id)).toBe(copies + 2);
	expect((await me(api)).balances.credits).toBe(credits - 2 * item.salePrice);
});

test("late answers: quicksell keeps the first item locked while the second sells (#3810)", async ({
	browser,
}) => {
	const { api, page } = await enter(browser, "user2");
	const [a, b] = grant(
		"user2",
		[
			"Kirby Trail",
			"Okami Trail",
			"Battlefield Trail",
			"Devil Smiley Trail",
			"Kaleidoscope Trail",
			"Wonder Trail",
			"Forever Alone Trail",
		],
		2
	);
	if (!(a && b)) {
		throw new Error("two items are needed");
	}
	await page.goto("/inventory/quicksell?q=Trail");
	const list = page.getByRole("main");
	const late = await keepWaiting(page, `**/api/inventory/items/${a.id}/sell`);
	await tile(list, a).click(SLOW);
	await expect(tile(list, a)).toBeDisabled(SLOW);
	const second = answerTo(page, SELL_PATH);
	await tile(list, b).click();
	const answer = await second;
	expect(answer.url()).toContain(b.id);
	expect(answer.status()).toBe(200);
	await expect(tile(list, b)).toHaveCount(0, SLOW);
	// The first one is still on its way: it cannot be pressed again.
	await expect(tile(list, a)).toBeDisabled();
	await picture(page, "3810-first-still-locked");

	const first = answerTo(page, SELL_PATH);
	late.release();
	expect((await first).status()).toBe(200);
	await expect(tile(list, a)).toHaveCount(0, SLOW);
	expect(late.sent).toHaveLength(1);
	expect(await copiesOf(api, a.itemId)).toBe(0);
	expect(await copiesOf(api, b.itemId)).toBe(0);
});

test("late answers: an item sold in another tab leaves the page after a refused Sell (#3811)", async ({
	browser,
}) => {
	const { api, page } = await enter(browser, "user");
	const [item] = grant("user", ["Strangifier", "Raid Pass"]);
	if (!item) {
		throw new Error("an item is needed");
	}
	await page.goto(
		`/inventory?q=${encodeURIComponent(item.name)}&inspect=${item.id}`
	);
	const sell = page.getByRole("dialog").getByRole("button", { name: SELL });
	await expect(sell).toBeVisible(SLOW);
	const sold = await api.send(
		"POST",
		`/api/inventory/items/${item.id}/sell`,
		{}
	);
	expect(sold.status).toBe(200);
	const { credits } = (await me(api)).balances;

	// This page has not heard of it.
	const refused = answerTo(page, SELL_PATH);
	await hold(sell);
	expect([400, 404, 409]).toContain((await refused).status());
	await expect(sell).toHaveCount(0, SLOW);
	await picture(page, "3811-window-after-refusal");
	await page.keyboard.press("Escape");
	await expect(page.getByRole("dialog")).toHaveCount(0, SLOW);
	await expect(tile(page.getByRole("main"), item)).toHaveCount(0, SLOW);
	await picture(page, "3811-list-after-refusal");
	expect(await copiesOf(api, item.itemId)).toBe(0);
	expect((await me(api)).balances.credits).toBe(credits);
});

test("late answers: a slotted item is named after its window closed (#3813)", async ({
	browser,
}) => {
	const { api, page } = await enter(browser, "user");
	const [item] = grant("user", [
		"Taunt Confetti",
		"Respawn Halo",
		"Dispenser Jukebox",
		"Battle Cry",
		"Medic!",
	]);
	if (!item) {
		throw new Error("an item is needed");
	}
	await page.goto(`/collection?item=${item.itemId}`);
	await tile(page.getByRole("main"), item).first().click(SLOW);
	const dialog = page
		.getByRole("dialog")
		.filter({ hasText: "Select item to slot" });
	const late = await keepWaiting(page, "**/api/inventory/items/*/slot");
	await tile(dialog, item).first().click(SLOW);
	await expect.poll(() => late.sent.length, SLOW).toBe(1);
	await page.keyboard.press("Escape");
	await expect(dialog).toHaveCount(0, SLOW);
	const answer = answerTo(page, SLOT_PATH);
	late.release();
	expect((await answer).status()).toBe(200);
	const said = page.getByText(
		`${item.quality} ${item.name} was slotted into your collection book`
	);
	await expect(said).toBeVisible(SLOW);
	await expect(page.getByText("undefined")).toHaveCount(0);
	await picture(page, "3813-item-is-named", { keep: said });

	const book = await api.get<{
		sections: { items: { itemId: string; owned: boolean }[] }[];
	}>("/api/inventory/collection/me?view=book");
	const slotted = book.body.sections
		.flatMap(({ items }) => items)
		.find(({ itemId }) => itemId === item.itemId);
	expect(slotted?.owned).toBe(true);
	expect(await copiesOf(api, item.itemId)).toBe(0);
});

test("late answers: a lower shop price is shown before anything is sold (#3885)", async ({
	browser,
}) => {
	const { api, page } = await enter(browser, "admin");
	const [item] = grant("admin", ["Earbuds", "Glitched Orb"]);
	if (!item) {
		throw new Error("an item is needed");
	}
	const path = `/api/inventory/items/${item.id}/sell`;
	await page.goto(`/inventory?inspect=${item.id}`);
	const sell = page.getByRole("dialog").getByRole("button", { name: SELL });
	await expect(sell).toBeVisible(SLOW);
	const { credits } = (await me(api)).balances;
	changeItem(item.name, { price: LOWER_PRICE, sale: 0 });

	const refused = answerTo(page, SELL_PATH);
	await hold(sell);
	const answer = await refused;
	expect(new URL(answer.url()).pathname).toBe(path);
	expect(answer.status()).toBe(409);
	expect(await answer.text()).toContain("PRICE_CHANGED");
	const said = page.getByText("The shop now pays");
	await expect(said).toBeVisible(SLOW);
	await expect(sell).toContainText("6.33", SLOW);
	await picture(page, "3885-new-price", { keep: said });
	expect(await copiesOf(api, item.itemId)).toBe(1);
	expect((await me(api)).balances.credits).toBe(credits);

	const sold = answerTo(page, SELL_PATH);
	await hold(sell);
	expect((await sold).status()).toBe(200);
	expect(await copiesOf(api, item.itemId)).toBe(0);
	expect((await me(api)).balances.credits).toBe(credits + LOWER_PAYOUT);
});

/** Picks the player and the item of a staff grant. */
async function fillGrant(
	page: Page,
	player: { name: string; steamId: string },
	field: string,
	name: string
): Promise<void> {
	await page
		.getByRole("button", { name: "Name, SteamID or profile link" })
		.click(SLOW);
	const players = page
		.getByRole("dialog")
		.filter({ hasText: "Choose a player" });
	await players.getByRole("searchbox").fill(player.steamId);
	await players
		.getByRole("button", { name: named(player.name) })
		.first()
		.click(SLOW);
	await expect(players).toHaveCount(0, SLOW);
	await page.locator(field).click();
	const items = page.getByRole("dialog");
	await items.getByRole("searchbox").fill(name);
	await tile(items, { name }).first().click(SLOW);
	await expect(items).toHaveCount(0, SLOW);
}

/** Presses Grant, says yes, and gives the answer. */
async function pressGrant(page: Page, path: RegExp) {
	const answer = answerTo(page, path);
	await page.getByRole("button", { exact: true, name: "Grant" }).click(SLOW);
	await page
		.getByRole("alertdialog")
		.or(page.getByRole("dialog"))
		.getByRole("button", { exact: true, name: "Grant" })
		.click(SLOW);
	return answer;
}

const playerOf = async (api: Api) => {
	const { profile, user } = await me(api);
	return { name: user.name, steamId: profile.steamId };
};

for (const { field, name, path, role, says, url } of [
	{
		field: "#titanium-item",
		name: "Ubercharge Storm",
		path: TITANIUM_PATH,
		role: "admin",
		says: "a Titanium Ubercharge Storm.",
		url: "/admin/titanium",
	},
	{
		field: "#chem-grant-item",
		name: "Spellbook",
		path: CHEMISTRY_PATH,
		role: "root",
		says: "Chemistry Set",
		url: "/admin/chemistry",
	},
] as const) {
	test(`late answers: a refused grant does not block the next one, ${url} (#3814)`, async ({
		browser,
	}) => {
		const receiver = await playerOf((await enter(browser, "user2")).api);
		const { page } = await enter(browser, role);
		await page.goto(url);
		await fillGrant(page, receiver, field, name);
		if (role === "root") {
			await page.locator("#chem-grant-reason").fill("Demo of a refused grant");
		}
		const before = titaniumCopies("user2", name);

		// Not allowed for an item that is used up: then staff correct the item.
		const type = role === "root" ? "Passive" : "Ubercharge Reaction";
		changeItem(name, { type: "Consumable" });
		let refused: Awaited<ReturnType<typeof pressGrant>>;
		try {
			refused = await pressGrant(page, path);
		} finally {
			changeItem(name, { type });
		}
		expect([400, 409]).toContain(refused.status());

		const granted = await pressGrant(page, path);
		expect(granted.ok(), await granted.text()).toBe(true);
		expect(keyOf(granted.request())).not.toBe(keyOf(refused.request()));
		const said = page
			.getByText(`Granted ${receiver.name} a`)
			.filter({ hasText: says });
		await expect(said).toBeVisible(SLOW);
		await picture(page, `3814-granted-${role}`, { keep: said });
		if (role === "admin") {
			expect(titaniumCopies("user2", name)).toBe(before + 1);
		}
	});
}
