// Two players look at one offer at different times: the looks of its items, an
// item that left its owner, and an offer that ended in another tab.
// Requires the local replica set: bun test apps/server/src/services/market
import { describe, expect, test } from "bun:test";
import { InventoryItemModel, TradeOfferModel } from "@hype/db";

import {
	giveItem,
	makeItem,
	makeTrader,
	offerInput,
	setupMarketDatabase,
} from "./market.fixtures";
import { getOrCreateSecret } from "./trade-partner";
import { keepShownLooks } from "./trade-seen";
import { getOffer } from "./trade-views";
import { acceptOffer, cancelOffer, declineOffer, sendOffer } from "./trades";

setupMarketDatabase();

const at = new Date("2026-12-01T00:00:00Z");
const PAINT = { at, key: "custom", spec: "FF0000" };

/** Alice offers bob one plain item for 100 credits. */
async function offered() {
	const alice = await makeTrader("alice", { credits: 1000 });
	const bob = await makeTrader("bob", { credits: 1000 });
	const secret = await getOrCreateSecret(bob.userId);
	const copy = await giveItem(alice, (await makeItem(1000))._id);
	const { id } = await sendOffer(
		alice,
		offerInput(bob, secret, {
			myItems: [String(copy._id)],
			theirCredits: 100,
		})
	);
	const change = (update: Record<string, unknown>) =>
		InventoryItemModel.updateOne({ _id: copy._id }, update);
	const status = async () =>
		(await TradeOfferModel.findById(id).lean())?.status;
	return { alice, bob, change, copy, id, status };
}

describe("the looks of an offer", () => {
	test("another look is refused, the look of now goes through", async () => {
		const { bob, change, id, status } = await offered();
		await change({ $set: { paint: PAINT } });
		const seen = await getOffer(bob.userId, id);
		await change({ $unset: { paint: 1 } });
		await expect(acceptOffer(bob, id, 0, seen.looks)).rejects.toMatchObject({
			code: "OFFER_CHANGED",
		});
		expect(await status()).toBe("pending");
		// After another look it goes through.
		const again = await getOffer(bob.userId, id);
		await acceptOffer(bob, id, 0, again.looks);
		expect(await status()).toBe("accepted");
	});

	test("without looks the offer as it was last read counts", async () => {
		const { bob, change, id, status } = await offered();
		const read = async () => keepShownLooks([await getOffer(bob.userId, id)]);
		await change({ $set: { paint: PAINT } });
		await read();
		await change({ $unset: { paint: 1 } });
		await expect(acceptOffer(bob, id)).rejects.toMatchObject({
			code: "OFFER_CHANGED",
		});
		expect(await status()).toBe("pending");
		// After another look it goes through.
		await read();
		await acceptOffer(bob, id);
		expect(await status()).toBe("accepted");
	});

	test("an offer that was never read goes through without looks", async () => {
		const { alice, bob, change, id, status } = await offered();
		// The sender sees no looks: their own look at it is not kept.
		await keepShownLooks([await getOffer(alice.userId, id)]);
		await change({ $set: { paint: PAINT } });
		await acceptOffer(bob, id);
		expect(await status()).toBe("accepted");
	});

	test("new kills are no change", async () => {
		const first = await offered();
		await first.change({ $set: { strange: { at, kills: 5 } } });
		const seen = await getOffer(first.bob.userId, first.id);
		await first.change({ $set: { "strange.kills": 9 } });
		await acceptOffer(first.bob, first.id, 0, seen.looks);
		expect(await first.status()).toBe("accepted");
	});

	test("the look of a present does not depend on what is in it", async () => {
		const { alice, bob, change, id } = await offered();
		await change({ $set: { wrap: { at, by: alice.userId } } });
		const plain = (await getOffer(bob.userId, id)).looks;
		await change({ $set: { paint: PAINT } });
		expect((await getOffer(bob.userId, id)).looks).toEqual(plain);
		await change({ $unset: { wrap: 1 } });
		expect((await getOffer(bob.userId, id)).looks).not.toEqual(plain);
	});
});

test("an item its owner no longer has is marked for both players", async () => {
	const { alice, bob, copy, id } = await offered();
	expect(
		(await getOffer(bob.userId, id)).sender.items[0]?.gone
	).toBeUndefined();
	await InventoryItemModel.deleteOne({ _id: copy._id });
	for (const player of [alice, bob]) {
		// biome-ignore lint/performance/noAwaitInLoops: one player after the other
		const view = await getOffer(player.userId, id);
		expect(view.sender.items[0]?.gone).toBe(true);
	}
});

describe("an offer that ended in another tab says how", () => {
	test("accepted, then declined or cancelled", async () => {
		const { alice, bob, id } = await offered();
		await acceptOffer(bob, id);
		const told = { code: "NOT_FOUND", message: "already accepted" };
		await expect(declineOffer(bob, id)).rejects.toMatchObject({
			code: told.code,
			message: expect.stringContaining(told.message),
		});
		await expect(cancelOffer(alice, id)).rejects.toMatchObject({
			message: expect.stringContaining(told.message),
		});
	});

	test("cancelled or expired, then accepted; a stranger is told nothing", async () => {
		const { alice, bob, id } = await offered();
		await cancelOffer(alice, id);
		await expect(acceptOffer(bob, id)).rejects.toMatchObject({
			message: expect.stringContaining("cancelled by its sender"),
		});
		await TradeOfferModel.updateOne(
			{ _id: id },
			{ $set: { expiresAt: at, status: "pending" } }
		);
		await expect(acceptOffer(bob, id)).rejects.toMatchObject({
			message: expect.stringContaining("has expired"),
		});
		const eve = await makeTrader("eve", { credits: 0 });
		await expect(declineOffer(eve, id)).rejects.toMatchObject({
			message: expect.stringContaining("does not exist"),
		});
	});
});
