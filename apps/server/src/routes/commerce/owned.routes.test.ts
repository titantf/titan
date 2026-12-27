// GET /owned: the counts behind "You own 3" (#1425) in the shop, the gift
// shop and the Supply Store. Only ever the signed-in player's own copies.
import { describe, expect, test } from "bun:test";

import type { OwnedItems } from "@hype/contracts/commerce";
import { InventoryItemModel } from "@hype/db";

import {
	type Actor,
	player,
	send,
} from "../../services/commerce/supply/supply-http-harness";
import {
	makeItem,
	makeUser,
	setupTestDb,
} from "../../services/commerce/test-helpers";

setupTestDb("owned-routes");

const give = (actor: Actor, itemId: string, copies: number, extra = {}) =>
	InventoryItemModel.insertMany(
		Array.from({ length: copies }, () => ({
			...extra,
			itemId,
			userId: actor.id,
		}))
	);

const countsOf = async (actor: Actor, query = "") => {
	const res = await send("GET", `/owned${query}`, actor);
	expect(res.status).toBe(200);
	return ((await res.json()) as OwnedItems).counts;
};

describe("GET /owned", () => {
	test("signed out: no counts at all", async () => {
		const res = await send("GET", "/owned", null);
		expect(res.status).toBe(401);
		expect(await res.json()).not.toHaveProperty("counts");
	});

	test("a player with nothing has no counts", async () => {
		expect(await countsOf(await player())).toEqual({});
	});

	test("counts every copy; an item at 0 is not listed", async () => {
		const me = await player();
		const [one, several, none] = await Promise.all([
			makeItem({ name: "One" }),
			makeItem({ name: "Several" }),
			makeItem({ name: "None" }),
		]);
		await give(me, one, 1);
		await give(me, several, 3);
		const counts = await countsOf(me);
		expect(counts).toEqual({ [one]: 1, [several]: 3 });
		expect(counts).not.toHaveProperty(none);
	});

	test("another player's items are never counted, also when asked for", async () => {
		const me = await player();
		const receiver = await player();
		const shared = await makeItem({ name: "Shared" });
		const theirs = await makeItem({ name: "Theirs" });
		await give(me, shared, 1);
		await give(receiver, shared, 4);
		await give(receiver, theirs, 2);
		expect(await countsOf(me)).toEqual({ [shared]: 1 });
		const asked = `?userId=${receiver.id}&recipientId=${receiver.id}`;
		expect(await countsOf(me, asked)).toEqual({ [shared]: 1 });
	});

	test("a present from someone else does not give away what is inside", async () => {
		const me = await player();
		const giver = await makeUser();
		const surprise = await makeItem({ name: "Surprise" });
		const own = await makeItem({ name: "Own" });
		const at = new Date();
		await give(me, surprise, 1, { wrap: { at, by: giver } });
		await give(me, own, 1, { wrap: { at, by: me.id } });
		expect(await countsOf(me)).toEqual({ [own]: 1 });

		// With a copy of their own, only that one counts.
		await give(me, surprise, 2);
		expect(await countsOf(me)).toEqual({ [own]: 1, [surprise]: 2 });
	});

	test("goes up right after buying", async () => {
		const me = await player(1000);
		const itemId = await makeItem({ price: 400 });
		expect((await send("POST", "/shop/buy", me, { itemId })).status).toBe(200);
		expect(await countsOf(me)).toEqual({ [itemId]: 1 });
	});
});
