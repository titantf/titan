// Ways to cheat at a live trade table (#535), against the database: an item
// made worse after the other player confirmed or shown better than it is, a
// blocked player who goes on,
// and a seat kept by a table nobody sits at.
// Requires the local replica set: bun test apps/server/src/services/market
import { describe, expect, test } from "bun:test";
import { PET_ITEM_TYPE } from "@hype/contracts/pets";
import { BlockModel, InventoryItemModel, LiveTradeModel } from "@hype/db";

import { testPet } from "../inventory/pets/testing";
import type { Actor } from "./common";
import {
	copiesOf,
	giveItem,
	makeItem,
	rejectedCodes,
	setupMarketDb,
} from "./exchange-test-helpers";
import {
	invite,
	onlineUser,
	openTable,
	press,
	tableOf,
	toReview,
} from "./live-trade-test-helpers";
import { readTable } from "./live-trade-views";
import { actAtTable, sayAtTable } from "./live-trades";

setupMarketDb();

const codeOf = async (work: Promise<unknown>) =>
	rejectedCodes(await Promise.allSettled([work]))[0];

/** BLU's hat, with a name on its tag, lies on the table. */
async function namedHat() {
	const red = await onlineUser("red", 1000);
	const blu = await onlineUser("blu");
	const hat = await makeItem();
	const row = await giveItem(blu, hat._id);
	// One moment for every name: a name put back is the very same.
	const at = new Date();
	const named = (text: string | null) =>
		InventoryItemModel.updateOne(
			{ _id: row._id },
			text
				? { $set: { customName: { at, text } } }
				: { $unset: { customName: 1 } }
		);
	await named("The good one");
	const id = await openTable(red, blu);
	await press(blu, id, { itemId: String(row._id), type: "add_item" });
	return { blu, hat, id, named, red, row };
}

/** The item goes to a third player, outside the table. */
async function giveTo(itemId: unknown) {
	const third = await onlineUser("third");
	await InventoryItemModel.updateOne(
		{ _id: itemId },
		{ $set: { userId: third.userId } }
	);
}

const block = (blocker: Actor, blocked: Actor) =>
	BlockModel.create({
		blockedId: blocked.userId,
		blockerId: blocker.userId,
	});

describe("an item its owner changes on the table", () => {
	test("putting it down is not a change, and looking again finds none", async () => {
		const { id, red } = await namedHat();
		const { version } = (await tableOf(id)).state;
		await press(red, id, "ready");
		expect((await tableOf(id)).state.version).toBe(version);
	});

	test("after the other player confirmed: nothing moves, both look again", async () => {
		const { blu, hat, id, named, red } = await namedHat();
		await press(red, id, { amount: 300, type: "set_credits" });
		await toReview(red, blu, id);
		await press(red, id, "confirm");
		await named(null);
		expect(await codeOf(press(blu, id, "confirm"))).toBe("LIVE_TRADE_REFUSED");
		expect(await copiesOf(red, hat._id)).toBe(0);
		const { state } = await tableOf(id);
		expect(state.phase).toBe("open");
		expect(state.sides.red.confirmed).toBe(false);
		expect(state.sides.red.ready).toBe(false);
		// Both agree to the item as it is now.
		await toReview(red, blu, id);
		await press(red, id, "confirm");
		await press(blu, id, "confirm");
		expect(await copiesOf(red, hat._id)).toBe(1);
	});

	test("shown changed and changed back: Ready under the old version is refused", async () => {
		const { blu, id, named, red } = await namedHat();
		const { version } = (await tableOf(id)).state;
		await named("An even better one");
		// RED's page loads the table while the hat has the other name.
		const seen = await readTable(id, red.userId);
		expect(seen?.items[0]?.item.customName).toBe("An even better one");
		expect(seen?.trade.version).toBeGreaterThan(version);
		await named("The good one");
		for (const old of [version, seen?.trade.version ?? 0]) {
			// biome-ignore lint/performance/noAwaitInLoops: one press after the other, like a player
			const pressed = await codeOf(
				actAtTable(red, id, { type: "ready", version: old })
			);
			expect(pressed).toBe("LIVE_TRADE_REFUSED");
		}
		expect((await tableOf(id)).state.sides.red.ready).toBe(false);
		// What RED sees now is what RED can agree to.
		const now = await readTable(id, red.userId);
		expect(now?.items[0]?.item.customName).toBe("The good one");
		await actAtTable(red, id, {
			type: "ready",
			version: now?.trade.version ?? 0,
		});
		expect((await tableOf(id)).state.sides.red.ready).toBe(true);
		expect((await readTable(id, blu.userId))?.trade.version).toBe(
			now?.trade.version
		);
	});

	test("a page that only looks again changes nothing", async () => {
		const { blu, id, red } = await namedHat();
		const { rev } = await tableOf(id);
		await readTable(id, red.userId);
		await readTable(id, blu.userId);
		expect((await tableOf(id)).rev).toBe(rev);
	});

	test("an item somebody else has by now leaves the table before it is shown", async () => {
		const { id, red, row } = await namedHat();
		await giveTo(row._id);
		const seen = await readTable(id, red.userId);
		expect(seen?.items).toEqual([]);
		expect(seen?.trade.sides.blu.items).toEqual([]);
	});
});

/** BLU's item with these fields for RED's credits, and RED confirmed. */
async function atReview(copy: Record<string, unknown>, type = "Hat") {
	const red = await onlineUser("red", 1000);
	const blu = await onlineUser("blu");
	const def = await makeItem(0, { type });
	const row = await giveItem(blu, def._id, copy);
	const id = await openTable(red, blu);
	await press(blu, id, { itemId: String(row._id), type: "add_item" });
	await press(red, id, { amount: 300, type: "set_credits" });
	await toReview(red, blu, id);
	await press(red, id, "confirm");
	const change = (update: Record<string, unknown>) =>
		InventoryItemModel.updateOne({ _id: row._id }, update);
	return { blu, change, def, id, red, row };
}

describe("a pet on the table", () => {
	const petAtReview = () =>
		atReview({ pet: testPet({ food: 42 }) }, PET_ITEM_TYPE);

	test("that its owner plays with meanwhile is still the pet they confirmed", async () => {
		const { blu, change, def, id, red, row } = await petAtReview();
		// What a minute of play does (../game/economy/pet-playtime.ts).
		await change({ $inc: { "pet.xp": 1 }, $set: { "pet.food": 41 } });
		const seen = await readTable(id, red.userId);
		expect(seen?.trade.sides.red.confirmed).toBe(true);
		await press(blu, id, "confirm");
		expect(await copiesOf(red, def._id)).toBe(1);
		const pet = (await InventoryItemModel.findById(row._id).lean())?.pet;
		expect(pet).toMatchObject({ food: 41, xp: testPet().xp + 1 });
	});

	test("that had a litter meanwhile is not: both look again", async () => {
		const { blu, change, def, id, red } = await petAtReview();
		await change({
			$set: {
				"pet.litters": 1,
				"pet.restsUntil": new Date(Date.now() + 4 * 86_400_000),
			},
		});
		expect(await codeOf(press(blu, id, "confirm"))).toBe("LIVE_TRADE_REFUSED");
		expect(await copiesOf(red, def._id)).toBe(0);
		expect((await tableOf(id)).state.sides.red.ready).toBe(false);
	});
});

describe("an item its owner plays with meanwhile (#4747)", () => {
	const strange = { at: new Date(), kills: 0 };
	const weapon = {
		classType: 6,
		defindex: 15,
		durability: 900,
		entityClass: "tf_weapon_minigun",
		slot: 0,
		source: "giant",
		title: "Giant Heavy's Minigun",
	};
	const kills = { $inc: { "strange.kills": 40 } };
	const wear = (durability: number) => ({
		$set: { "weapon.durability": durability },
	});

	test("new kills and a little wear: Confirm holds and the trade goes through", async () => {
		const { blu, change, def, id, red } = await atReview({ strange, weapon });
		await change({ ...kills, ...wear(870) });
		const seen = await readTable(id, red.userId);
		expect(seen?.trade.sides.red.confirmed).toBe(true);
		await change({ ...kills, ...wear(850) });
		await press(blu, id, "confirm");
		expect(await copiesOf(red, def._id)).toBe(1);
	});

	test("kills the other player saw and that moved away: both look again", async () => {
		const { blu, change, def, id, red } = await atReview({ strange });
		await change(kills);
		await readTable(id, red.userId);
		await change({ $set: { "strange.kills": 0 } });
		expect(await codeOf(press(blu, id, "confirm"))).toBe("LIVE_TRADE_REFUSED");
		expect(await copiesOf(red, def._id)).toBe(0);
		expect((await tableOf(id)).state.sides.red.ready).toBe(false);
	});

	test("a weapon far more worn: both look again", async () => {
		const { blu, change, def, id, red } = await atReview({ weapon });
		await change(wear(750));
		expect(await codeOf(press(blu, id, "confirm"))).toBe("LIVE_TRADE_REFUSED");
		expect(await copiesOf(red, def._id)).toBe(0);
		expect((await tableOf(id)).state.sides.red.ready).toBe(false);
	});
});

describe("a table that is closed", () => {
	test("shows an item only while one of its two players has it", async () => {
		const { blu, id, red, row } = await namedHat();
		await toReview(red, blu, id);
		await press(red, id, "confirm");
		await press(blu, id, "confirm");
		const shown = async () => (await readTable(id, blu.userId))?.items.length;
		expect((await tableOf(id)).state.phase).toBe("completed");
		expect(await shown()).toBe(1);
		await giveTo(row._id);
		expect(await shown()).toBe(0);
	});
});

describe("a player the other one blocked", () => {
	test("cannot write or press Ready, and can still leave", async () => {
		const { blu, id, red } = await namedHat();
		await block(red, blu);
		expect(await codeOf(sayAtTable(blu, id, "hello?"))).toBe("BLOCKED");
		expect(await codeOf(press(blu, id, "ready"))).toBe("BLOCKED");
		await actAtTable(blu, id, { type: "cancel" });
		expect((await tableOf(id)).open).toBe(false);
	});
});

describe("a seat", () => {
	test("at a table both players left is free for the next invite", async () => {
		const [red, blu, third] = [
			await onlineUser("red"),
			await onlineUser("blu"),
			await onlineUser("third"),
		];
		const next = await invite(third, blu);
		const old = await openTable(red, blu);
		const long = new Date(Date.now() - 60 * 60_000);
		await LiveTradeModel.updateOne(
			{ _id: old },
			{ $set: { "seen.blu": long, "seen.red": long } }
		);
		await actAtTable(blu, next, { type: "accept" });
		expect((await tableOf(old)).open).toBe(false);
		expect((await tableOf(next)).state.phase).toBe("open");
	});
});

describe("an item taken off the table", () => {
	test("is not shown any more once somebody else has it", async () => {
		const { blu, id, red, row } = await namedHat();
		const itemId = String(row._id);
		await press(blu, id, { itemId, type: "remove_item" });
		const shown = async () => (await readTable(id, red.userId))?.items.length;
		expect(await shown()).toBe(1);
		await giveTo(row._id);
		expect(await shown()).toBe(0);
	});
});
