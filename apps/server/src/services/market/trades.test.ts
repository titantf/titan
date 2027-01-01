// Trade offers: the partner secret, self and empty offers, the swap on
// accept (once, even double-clicked), offers voided by moved items or
// missing funds, credits never swapped for gems, decline and cancel sides, expiry, and one offer per request.
// Requires the local replica set: bun test apps/server/src/services/market
import { describe, expect, test } from "bun:test";
import {
	BlockModel,
	InventoryItemModel,
	NotificationModel,
	ProfileModel,
	TradeOfferModel,
} from "@hype/db";

import { MarketError } from "./common";
import {
	balanceOf,
	giveItem,
	giveWeapon,
	makeItem,
	makeTrader,
	offerInput,
	setupMarketDatabase,
} from "./market.fixtures";
import { getOrCreateSecret } from "./trade-partner";
import { listOffers } from "./trade-views";
import {
	acceptOffer,
	cancelOffer,
	declineOffer,
	expireOffers,
	sendOffer,
} from "./trades";

setupMarketDatabase();

describe("retries of the caller's own completed action (chaos-01)", () => {
	test("a trade offer is sent once per request id", async () => {
		const alice = await makeTrader("alice", { credits: 1000 });
		const bob = await makeTrader("bob");
		const secret = await getOrCreateSecret(bob.userId);
		const input = offerInput(bob, secret, { myCredits: 100 });
		const requestId = crypto.randomUUID();
		const [a, b] = await Promise.all([
			sendOffer(alice, input, requestId),
			sendOffer(alice, input, requestId),
		]);
		const c = await sendOffer(alice, input, requestId);
		expect(b.id).toBe(a.id);
		expect(c.id).toBe(a.id);
		expect(
			await TradeOfferModel.countDocuments({ senderId: alice.userId })
		).toBe(1);
		await sendOffer(alice, input, crypto.randomUUID());
		expect(
			await TradeOfferModel.countDocuments({ senderId: alice.userId })
		).toBe(2);
	});
});

describe("trade offers", () => {
	async function setupTrade() {
		const alice = await makeTrader("alice", { credits: 1000, gems: 10 });
		const bob = await makeTrader("bob", { credits: 500, gems: 5 });
		const item = await makeItem(1000);
		const a1 = await giveItem(alice, item._id);
		const b1 = await giveItem(bob, item._id);
		const secret = await getOrCreateSecret(bob.userId);
		return { a1, alice, b1, bob, secret };
	}

	test("requires the partner's secret and refuses self trades", async () => {
		const { alice, bob, secret } = await setupTrade();
		await expect(
			sendOffer(alice, offerInput(bob, "nope", { myCredits: 100 }))
		).rejects.toMatchObject({ code: "SECRET_MISMATCH" });
		const aliceSecret = await getOrCreateSecret(alice.userId);
		await expect(
			sendOffer(alice, offerInput(alice, aliceSecret, { myCredits: 100 }))
		).rejects.toMatchObject({ code: "SELF" });
		await expect(
			sendOffer(alice, offerInput(bob, secret, { myCredits: 0 }))
		).rejects.toMatchObject({ code: "EMPTY" });
		await expect(
			sendOffer(alice, offerInput(bob, secret, { myCredits: 5000 }))
		).rejects.toMatchObject({ code: "INSUFFICIENT" });
	});

	test("a custom weapon goes as a gift, a broken one is refused from either side (#1718)", async () => {
		const { alice, bob, secret } = await setupTrade();
		const item = await makeItem(0, "Giant Heavy's Minigun");
		const mine = await giveWeapon(alice, item._id, { broken: true });
		const theirs = await giveWeapon(bob, item._id, { broken: true });
		for (const items of [
			{ myItems: [String(mine._id)] },
			{ theirItems: [String(theirs._id)] },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one side after the other
			await expect(
				sendOffer(alice, offerInput(bob, secret, items))
			).rejects.toMatchObject({ code: "ITEM_BROKEN" });
		}
		const weapon = await giveWeapon(alice, item._id);
		const offer = await sendOffer(
			alice,
			offerInput(bob, secret, { gift: true, myItems: [String(weapon._id)] })
		);
		await acceptOffer(bob, offer.id);
		const given = await InventoryItemModel.findById(weapon._id).lean();
		expect(String(given?.userId)).toBe(String(bob.userId));
		expect(given?.weapon?.title).toBe("Giant Heavy's Minigun");
	});

	test("an old stack is never traded as one item (#6582)", async () => {
		const { a1, alice, b1, bob, secret } = await setupTrade();
		const offer = await sendOffer(
			alice,
			offerInput(bob, secret, { myItems: [String(a1._id)] })
		);
		// Offers from before the check can still hold one.
		await InventoryItemModel.updateMany({}, { $set: { quantity: 3 } });
		await expect(acceptOffer(bob, offer.id)).rejects.toMatchObject({
			code: "TRADE_INVALID",
		});
		expect((await TradeOfferModel.findById(offer.id).lean())?.status).toBe(
			"invalid"
		);
		const kept = await InventoryItemModel.findById(a1._id).lean();
		expect(String(kept?.userId)).toBe(String(alice.userId));
		for (const items of [
			{ myItems: [String(a1._id)] },
			{ theirItems: [String(b1._id)] },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one side after the other
			await expect(
				sendOffer(alice, offerInput(bob, secret, items))
			).rejects.toMatchObject({ code: "ITEM_STACK" });
		}
	});

	test("accept swaps items and currencies once, even when double-clicked", async () => {
		const { a1, alice, b1, bob, secret } = await setupTrade();
		const offer = await sendOffer(
			alice,
			offerInput(bob, secret, {
				message: "hi",
				myCredits: 300,
				myItems: [String(a1._id)],
				theirCredits: 100,
				theirItems: [String(b1._id)],
			})
		);
		const results = await Promise.allSettled([
			acceptOffer(bob, offer.id),
			acceptOffer(bob, offer.id),
			acceptOffer(bob, offer.id),
		]);
		// Every click reports the accepted trade (the repeats replay the
		// caller's own transition); the swap itself ran once.
		for (const result of results) {
			expect(result).toMatchObject({
				status: "fulfilled",
				value: { id: offer.id, status: "accepted" },
			});
		}
		expect(await balanceOf(alice)).toEqual({ credits: 800, gems: 10 });
		expect(await balanceOf(bob)).toEqual({ credits: 700, gems: 5 });
		expect(
			String((await InventoryItemModel.findById(a1._id).lean())?.userId)
		).toBe(String(bob.userId));
		expect(
			String((await InventoryItemModel.findById(b1._id).lean())?.userId)
		).toBe(String(alice.userId));
		// Only the partner can accept/decline; sender cannot accept own offer.
		await expect(acceptOffer(alice, offer.id)).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
	});

	test("an offer whose items moved becomes invalid and nothing changes", async () => {
		const { a1, alice, bob, secret } = await setupTrade();
		const offer = await sendOffer(
			alice,
			offerInput(bob, secret, {
				myItems: [String(a1._id)],
				theirCredits: 200,
			})
		);
		await InventoryItemModel.deleteOne({ _id: a1._id });
		await expect(acceptOffer(bob, offer.id)).rejects.toMatchObject({
			code: "TRADE_INVALID",
		});
		expect((await TradeOfferModel.findById(offer.id).lean())?.status).toBe(
			"invalid"
		);
		expect(await balanceOf(bob)).toEqual({ credits: 500, gems: 5 });
	});

	test("insufficient funds at accept time voids the offer", async () => {
		const { alice, bob, secret } = await setupTrade();
		const offer = await sendOffer(
			alice,
			offerInput(bob, secret, { myCredits: 1000 })
		);
		await ProfileModel.updateOne({ userId: alice.userId }, { credits: 10 });
		await expect(acceptOffer(bob, offer.id)).rejects.toMatchObject({
			code: "TRADE_INVALID",
		});
		expect(await balanceOf(alice)).toEqual({ credits: 10, gems: 10 });
		expect(await balanceOf(bob)).toEqual({ credits: 500, gems: 5 });
	});

	test("the player who accepts is short: the offer stays, and works once they can pay (#2217)", async () => {
		const { alice, bob, secret } = await setupTrade();
		const offer = await sendOffer(
			alice,
			offerInput(bob, secret, { theirCredits: 500 })
		);
		await ProfileModel.updateOne({ userId: bob.userId }, { credits: 10 });
		await expect(acceptOffer(bob, offer.id)).rejects.toMatchObject({
			code: "INSUFFICIENT_FUNDS",
			details: { currency: "credits", required: 500 },
		});
		expect((await TradeOfferModel.findById(offer.id).lean())?.status).toBe(
			"pending"
		);
		expect(await balanceOf(alice)).toEqual({ credits: 1000, gems: 10 });
		expect(await balanceOf(bob)).toEqual({ credits: 10, gems: 5 });

		await ProfileModel.updateOne({ userId: bob.userId }, { credits: 500 });
		await acceptOffer(bob, offer.id);
		expect(await balanceOf(alice)).toEqual({ credits: 1500, gems: 10 });
		expect(await balanceOf(bob)).toEqual({ credits: 0, gems: 5 });
	});

	test("a block by either player stops a pending offer until it is taken away (#4309)", async () => {
		const { a1, alice, bob, secret } = await setupTrade();
		const offer = await sendOffer(
			alice,
			offerInput(bob, secret, {
				myItems: [String(a1._id)],
				theirCredits: 200,
			})
		);
		for (const [blocker, blocked] of [
			[alice, bob],
			[bob, alice],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one direction after the other
			const { _id } = await BlockModel.create({
				blockedId: blocked.userId,
				blockerId: blocker.userId,
			});
			await expect(acceptOffer(bob, offer.id)).rejects.toMatchObject({
				code: "BLOCKED",
			});
			expect((await TradeOfferModel.findById(offer.id).lean())?.status).toBe(
				"pending"
			);
			await BlockModel.deleteOne({ _id });
		}
		expect(await balanceOf(bob)).toEqual({ credits: 500, gems: 5 });
		expect(
			String((await InventoryItemModel.findById(a1._id).lean())?.userId)
		).toBe(String(alice.userId));

		await acceptOffer(bob, offer.id);
		expect(await balanceOf(bob)).toEqual({ credits: 300, gems: 5 });
	});

	test("credits never buy gems: such an offer is refused, gems still trade for gems and items", async () => {
		const { a1, alice, b1, bob, secret } = await setupTrade();
		const refused = [
			{ myCredits: 300, theirGems: 5 },
			{ myGems: 2, theirCredits: 100 },
			{ myCredits: 300, myGems: 2, theirGems: 5 },
			{
				myCredits: 300,
				myItems: [String(a1._id)],
				theirGems: 5,
				theirItems: [String(b1._id)],
			},
		];
		for (const fields of refused) {
			// biome-ignore lint/performance/noAwaitInLoops: four small cases
			await expect(
				sendOffer(alice, offerInput(bob, secret, fields))
			).rejects.toMatchObject({ code: "CREDITS_FOR_GEMS" });
		}
		expect(
			await TradeOfferModel.countDocuments({ senderId: alice.userId })
		).toBe(0);
		const offer = await sendOffer(
			alice,
			offerInput(bob, secret, {
				myGems: 2,
				myItems: [String(a1._id)],
				theirGems: 5,
				theirItems: [String(b1._id)],
			})
		);
		await acceptOffer(bob, offer.id);
		expect(await balanceOf(alice)).toEqual({ credits: 1000, gems: 13 });
		expect(await balanceOf(bob)).toEqual({ credits: 500, gems: 2 });
	});

	test("a pending offer that swaps credits for gems is voided at accept", async () => {
		const { alice, bob, secret } = await setupTrade();
		const offer = await sendOffer(
			alice,
			offerInput(bob, secret, { myCredits: 300 })
		);
		// As if it was sent before the rule: Bob's side gives gems.
		await TradeOfferModel.updateOne({ _id: offer.id }, { partnerGems: 5 });
		await expect(acceptOffer(bob, offer.id)).rejects.toMatchObject({
			code: "TRADE_INVALID",
		});
		expect((await TradeOfferModel.findById(offer.id).lean())?.status).toBe(
			"invalid"
		);
		expect(await balanceOf(alice)).toEqual({ credits: 1000, gems: 10 });
		expect(await balanceOf(bob)).toEqual({ credits: 500, gems: 5 });
	});

	test("decline/cancel are restricted to the right side", async () => {
		const { alice, bob, secret } = await setupTrade();
		const mk = () =>
			sendOffer(alice, offerInput(bob, secret, { myCredits: 1 }));
		const o1 = await mk();
		await expect(declineOffer(alice, o1.id)).rejects.toBeInstanceOf(
			MarketError
		);
		await expect(declineOffer(bob, o1.id)).resolves.toMatchObject({
			status: "declined",
		});
		const o2 = await mk();
		await expect(cancelOffer(bob, o2.id)).rejects.toBeInstanceOf(MarketError);
		await expect(cancelOffer(alice, o2.id)).resolves.toMatchObject({
			status: "cancelled",
		});
	});

	test("the next history page has the trades without an end date", async () => {
		const { userId: senderId } = await makeTrader("alice");
		const { userId: partnerId } = await makeTrader("bob");
		const row = {
			createdAt: new Date("2020-01-01T00:00:00.000Z"),
			gems: 0,
			money: 100,
			partnerGems: 0,
			partnerId,
			partnerMoney: 0,
			senderId,
			status: "declined",
		};
		// Straight into the collection, as the import wrote an old trade with no end.
		const { insertedIds } = await TradeOfferModel.collection.insertMany([
			{ ...row, endedAt: new Date("2026-01-02T00:00:00.000Z") },
			{ ...row, endedAt: new Date("2026-01-01T00:00:00.000Z") },
			{ ...row },
			{ ...row },
			{ ...row },
		]);
		const ids = Object.values(insertedIds).map(String);
		// Last ended first, then the others from the last to the first.
		const inOrder = [ids[0], ids[1], ids[4], ids[3], ids[2]];
		for (const limit of [1, 2, 3]) {
			const seen: string[] = [];
			let cursor: string | undefined;
			do {
				// biome-ignore lint/performance/noAwaitInLoops: one page after the other
				const page = await listOffers(senderId, "history", cursor, limit);
				seen.push(...page.items.map(({ id }) => id));
				cursor = page.nextCursor ?? undefined;
			} while (cursor && seen.length < 10);
			expect(seen).toEqual(inOrder.map(String));
		}
	});

	test("expiry job is idempotent and notifies both sides", async () => {
		const { alice, bob, secret } = await setupTrade();
		const offer = await sendOffer(
			alice,
			offerInput(bob, secret, { myCredits: 1 })
		);
		const later = new Date(Date.now() + 15 * 24 * 3600 * 1000);
		expect(await expireOffers(new Date())).toEqual({ expired: 0 });
		expect(await expireOffers(later)).toEqual({ expired: 1 });
		expect(await expireOffers(later)).toEqual({ expired: 0 });
		expect((await TradeOfferModel.findById(offer.id).lean())?.status).toBe(
			"expired"
		);
		expect(
			await NotificationModel.countDocuments({ type: "trade.expired" })
		).toBe(2);
	});
});
