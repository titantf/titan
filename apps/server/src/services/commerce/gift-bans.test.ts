// Bans and shop gifts: paying for somebody else is a move between two
// accounts, so it is refused while the buyer or the recipient is banned, and
// the refusal charges nothing. Buying for yourself is not a gift. The same for
// the first days of a new account with starting credits (#1716).
import { describe, expect, test } from "bun:test";

import { BanModel, InventoryItemModel, WelcomeBoostModel } from "@hype/db";

import { addToCart, checkoutCart } from "./cart";
import { buyGiftCard, buyItem } from "./shop";
import { makeItem, makeUser, profileOf, setupTestDb } from "./test-helpers";

setupTestDb("gift-bans");

const key = () => crypto.randomUUID();
const DAY = 86_400_000;

async function banRow(userId: Awaited<ReturnType<typeof makeUser>>) {
	const profile = await profileOf(userId);
	return BanModel.create({
		lengthSeconds: 0,
		permanent: true,
		reason: "Cheating",
		steamId: profile?.steamId ?? "",
	});
}

describe("gifts and bans", () => {
	test("no gift reaches a banned player and the buyer keeps the credits", async () => {
		const buyer = await makeUser({ credits: 3000 });
		const friend = await makeUser();
		const card = await makeItem({ function: "Item_Gift10", price: 1000 });
		const hat = await makeItem({ price: 500 });
		await banRow(friend);
		await expect(
			buyGiftCard(buyer, card, String(friend), key())
		).rejects.toMatchObject({ code: "PARTNER_BANNED", status: 409 });
		await addToCart(buyer, hat);
		await expect(
			checkoutCart(buyer, key(), String(friend))
		).rejects.toMatchObject({ code: "PARTNER_BANNED" });
		expect((await profileOf(buyer))?.credits).toBe(3000);
		expect(await InventoryItemModel.countDocuments({ userId: friend })).toBe(0);
	});

	test("a banned buyer gifts nothing; a purchase for oneself is not a gift", async () => {
		const buyer = await makeUser({ credits: 3000 });
		const friend = await makeUser();
		const card = await makeItem({ function: "Item_Gift10", price: 1000 });
		const hat = await makeItem({ price: 500 });
		await banRow(buyer);
		await expect(
			buyGiftCard(buyer, card, String(friend), key())
		).rejects.toMatchObject({ code: "BANNED", status: 403 });
		expect((await profileOf(buyer))?.credits).toBe(3000);
		// The shop itself is not a move between two accounts.
		await buyItem(buyer, hat, key());
		expect((await profileOf(buyer))?.credits).toBe(2500);
	});

	test("a new account gifts nothing for credits yet, and can buy for itself", async () => {
		const buyer = await makeUser({ credits: 3000 });
		const friend = await makeUser();
		const card = await makeItem({ function: "Item_Gift10", price: 1000 });
		const hat = await makeItem({ price: 500 });
		await WelcomeBoostModel.create({
			endsAt: new Date(Date.now() + 3 * DAY),
			kind: "new",
			pct: 50,
			startCents: 100_000,
			startsAt: new Date(Date.now() - 4 * DAY),
			steamId: (await profileOf(buyer))?.steamId ?? "",
			userId: buyer,
		});
		await expect(
			buyGiftCard(buyer, card, String(friend), key())
		).rejects.toMatchObject({ code: "NEW_ACCOUNT_HOLD", status: 403 });
		await addToCart(buyer, hat);
		await expect(
			checkoutCart(buyer, key(), String(friend))
		).rejects.toMatchObject({ code: "NEW_ACCOUNT_HOLD" });
		expect((await profileOf(buyer))?.credits).toBe(3000);
		expect(await InventoryItemModel.countDocuments({ userId: friend })).toBe(0);
		await buyItem(buyer, hat, key());
		expect((await profileOf(buyer))?.credits).toBe(2500);
	});
});
