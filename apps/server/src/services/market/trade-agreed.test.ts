// A trade offer whose item changed after it was sent: one that lost its paint,
// its name, its kills or its durability ends the offer and nothing moves; one
// that gained something still goes through.
// Requires the local replica set: bun test apps/server/src/services/market
import { describe, expect, test } from "bun:test";
import {
	InventoryItemModel,
	NotificationModel,
	TradeItemModel,
	TradeOfferModel,
} from "@hype/db";

import { removePaint } from "../inventory/paint";
import type { Actor } from "./common";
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
import { acceptOffer, sendOffer } from "./trades";

setupMarketDatabase();

const at = new Date("2026-12-01T00:00:00Z");
const PAINT = { at, key: "custom", spec: "FF0000" };

async function traders() {
	const alice = await makeTrader("alice", { credits: 1000 });
	const bob = await makeTrader("bob", { credits: 1000 });
	const secret = await getOrCreateSecret(bob.userId);
	return { alice, bob, secret };
}

/** A copy of a new item with these fields. */
async function giveMarked(owner: Actor, fields: Record<string, unknown>) {
	const item = await makeItem(1000);
	const copy = await giveItem(owner, item._id);
	await InventoryItemModel.updateOne({ _id: copy._id }, { $set: fields });
	return copy;
}

const change = (id: unknown, update: Record<string, unknown>) =>
	InventoryItemModel.updateOne({ _id: id }, update);

const ownerOf = async (id: unknown) =>
	String((await InventoryItemModel.findById(id).lean())?.userId);

const statusOf = async (id: string) =>
	(await TradeOfferModel.findById(id).lean())?.status;

describe("an item that changed after the offer was sent", () => {
	test("the partner takes the paint off and accepts: nothing moves and the sender is told", async () => {
		const { alice, bob, secret } = await traders();
		const copy = await giveMarked(bob, { paint: PAINT });
		const offer = await sendOffer(
			alice,
			offerInput(bob, secret, {
				myCredits: 800,
				theirItems: [String(copy._id)],
			})
		);
		await removePaint({
			itemId: copy._id,
			steamId: bob.steamId,
			userId: bob.userId,
		});
		await expect(acceptOffer(bob, offer.id)).rejects.toMatchObject({
			code: "TRADE_INVALID",
		});
		expect(await statusOf(offer.id)).toBe("invalid");
		expect(await ownerOf(copy._id)).toBe(String(bob.userId));
		expect(await balanceOf(alice)).toMatchObject({ credits: 1000 });
		expect(await balanceOf(bob)).toMatchObject({ credits: 1000 });
		const told = await NotificationModel.findOne({
			recipientId: alice.userId,
			type: "trade.invalid",
		}).lean();
		expect(told?.message).toContain("changed after it was sent");
	});

	test("a name, a size, kills and a weapon's durability count, on the side that gives them", async () => {
		const { alice, bob, secret } = await traders();
		const weapon = await giveWeapon(
			bob,
			(await makeItem(0, "Giant Heavy's Minigun"))._id
		);
		const cases = [
			{
				copy: await giveMarked(bob, {
					customName: { at, text: "Old Faithful" },
				}),
				update: { $unset: { customName: 1 } },
			},
			{
				copy: await giveMarked(bob, { titleSize: { at, percent: 150 } }),
				update: { $unset: { titleSize: 1 } },
			},
			{
				copy: await giveMarked(bob, { strange: { at, kills: 900 } }),
				update: { $set: { "strange.kills": 0 } },
			},
			// No number yet is full durability.
			{ copy: weapon, update: { $set: { "weapon.durability": 1 } } },
		];
		for (const { copy, update } of cases) {
			// biome-ignore lint/performance/noAwaitInLoops: one offer after the other
			const offer = await sendOffer(
				alice,
				offerInput(bob, secret, {
					myCredits: 100,
					theirItems: [String(copy._id)],
				})
			);
			await change(copy._id, update);
			await expect(acceptOffer(bob, offer.id)).rejects.toMatchObject({
				code: "TRADE_INVALID",
			});
			expect(await ownerOf(copy._id)).toBe(String(bob.userId));
		}
		expect(await balanceOf(alice)).toMatchObject({ credits: 1000 });

		const mine = await giveMarked(alice, { paint: PAINT });
		const offer = await sendOffer(
			alice,
			offerInput(bob, secret, {
				myItems: [String(mine._id)],
				theirCredits: 100,
			})
		);
		await change(mine._id, { $unset: { paint: 1 } });
		await expect(acceptOffer(bob, offer.id)).rejects.toMatchObject({
			code: "TRADE_INVALID",
		});
		expect(await balanceOf(bob)).toMatchObject({ credits: 1000 });
	});

	test("more kills, new paint, a little wear and any wear on the sender's own weapon go through", async () => {
		const { alice, bob, secret } = await traders();
		const theirs = await giveMarked(bob, { strange: { at, kills: 10 } });
		const mine = await giveWeapon(
			alice,
			(await makeItem(0, "Giant Heavy's Minigun"))._id
		);
		const used = await giveWeapon(
			bob,
			(await makeItem(0, "Giant Soldier's Rocket Launcher"))._id
		);
		const offer = await sendOffer(
			alice,
			offerInput(bob, secret, {
				myItems: [String(mine._id)],
				theirItems: [String(theirs._id), String(used._id)],
			})
		);
		await change(theirs._id, { $set: { paint: PAINT, "strange.kills": 25 } });
		await change(mine._id, { $set: { "weapon.durability": 200 } });
		// A giant's weapon has 900: exactly a tenth is gone.
		await change(used._id, { $set: { "weapon.durability": 810 } });
		await acceptOffer(bob, offer.id);
		expect(await ownerOf(theirs._id)).toBe(String(alice.userId));
		expect(await ownerOf(used._id)).toBe(String(alice.userId));
		expect(await ownerOf(mine._id)).toBe(String(bob.userId));
	});

	test("an offer from before this check is accepted as before", async () => {
		const { alice, bob, secret } = await traders();
		const copy = await giveMarked(bob, { paint: PAINT });
		const offer = await sendOffer(
			alice,
			offerInput(bob, secret, {
				myCredits: 100,
				theirItems: [String(copy._id)],
			})
		);
		await TradeItemModel.updateMany(
			{ tradeId: offer.id },
			{ $unset: { agreed: 1 } }
		);
		await change(copy._id, { $unset: { paint: 1 } });
		await acceptOffer(bob, offer.id);
		expect(await ownerOf(copy._id)).toBe(String(alice.userId));
	});
});
