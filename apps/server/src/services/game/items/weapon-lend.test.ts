// `items.weapon.lend` (#7016): a weapon its owner dropped in game stays theirs.
// While it is out on the server it cannot leave the inventory, and it can again
// once it is back or the server has not reported for 10 minutes.
//
// Run: bun test src/services/game/items/weapon-lend.test.ts (test env, see BRIEF)
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { InventoryItemModel, mongoose, UserModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import type { App } from "../../../app";
import { craftCopies } from "../../blueprints/inventory";
import { handOver, moveToMarket } from "../../inventory/item-gateway";
import { holdFromInventory } from "../../inventory/item-gateway-hold";
import { wrapInParcel } from "../../inventory/item-gateway-parcel";
import { deleteItem, sellItem } from "../../inventory/items";
import { ITEM_LENT, LEND_LEASE_MS } from "../../inventory/lent";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

const OWNER = "76561198000004321";
const MATE = "76561198000000001";
const MINIGUN = {
	attrs: [{ id: 2, value: 1.5 }],
	classType: 6,
	defindex: 15,
	entityClass: "tf_weapon_minigun",
	slot: 0,
	source: "giant",
	title: "Giant Heavy's Minigun",
};

let app: App;
let sim: SimServer;

beforeAll(async () => {
	app = await setupGameTests(["StoreItem"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	sim = await createSimServer(app);
	sim.connect(OWNER);
	sim.connect(MATE);
	await sim.flush();
});

async function run(
	type: string,
	steamId: string,
	payload: Record<string, unknown>
) {
	const row = sim.emit(type, steamId, payload);
	const { results } = await sim.flush();
	return results.get(sim.eventId(row.seq));
}

const copyOf = (id: string) => InventoryItemModel.findById(id).orFail().lean();

/** A weapon the owner kept in game, without the hold of a new account (#483); its inventory id. */
async function kept(): Promise<string> {
	const res = await run("items.weapon.keep", OWNER, MINIGUN);
	expect(res?.status).toBe("applied");
	const { inventoryId } = (res?.result ?? {}) as { inventoryId: string };
	const { userId } = await copyOf(inventoryId);
	await UserModel.updateOne(
		{ _id: userId },
		{ $set: { createdAt: new Date("2020-01-01") } }
	);
	return inventoryId;
}

const lend = (inventoryId: string, lent: boolean, steamId = OWNER) =>
	run("items.weapon.lend", steamId, { inventoryId, lent });

const refused = { code: ITEM_LENT, status: 409 };

/** Every way a copy leaves its owner. Each throws before it changes anything. */
const WAYS: Record<string, (id: string) => Promise<unknown>> = {
	deleted: async (id) => {
		const { userId } = await copyOf(id);
		return deleteItem({ steamId: OWNER, userId }, id);
	},
	"held by a game": async (id) => {
		const { userId } = await copyOf(id);
		const ref = { refId: new mongoose.Types.ObjectId(), refType: "Coinflip" };
		return withTransaction((session) =>
			holdFromInventory(userId, [id], ref, session)
		);
	},
	"put up for sale": (id) =>
		withTransaction((session) =>
			moveToMarket(
				{ _id: id },
				{ id: new mongoose.Types.ObjectId(), price: 500 },
				session
			)
		),
	"sent as a gift": async (id) => {
		const { userId } = await copyOf(id);
		const ref = { id: new mongoose.Types.ObjectId(), type: "GiftParcel" };
		return withTransaction((session) =>
			wrapInParcel(userId, [id], ref, session)
		);
	},
	"sold to the shop": async (id) => {
		const { userId } = await copyOf(id);
		await InventoryItemModel.updateOne({ _id: id }, { paidPrice: 1000 });
		return sellItem({ steamId: OWNER, userId }, id);
	},
	traded: async (id) => {
		const { userId } = await copyOf(id);
		const to = { steamId: MATE, userId: new mongoose.Types.ObjectId() };
		const ref = { id: new mongoose.Types.ObjectId(), type: "TradeOffer" };
		return withTransaction((session) =>
			handOver(
				id,
				userId,
				to,
				{ actorId: userId, event: "traded", ref },
				session
			)
		);
	},
};

describe("items.weapon.lend", () => {
	test("out on the server: a lease of 10 minutes; back: none", async () => {
		const id = await kept();
		const before = Date.now();
		expect(await lend(id, true)).toMatchObject({
			result: { lent: true },
			status: "applied",
		});
		const until = (await copyOf(id)).weapon?.lentUntil?.getTime() ?? 0;
		expect(until).toBeGreaterThanOrEqual(before + LEND_LEASE_MS);
		expect(until).toBeLessThanOrEqual(Date.now() + LEND_LEASE_MS);

		expect((await lend(id, false))?.result).toEqual({ lent: false });
		expect((await copyOf(id)).weapon?.lentUntil).toBeUndefined();
	});

	test("only the owner's copy: the borrower's word changes nothing", async () => {
		const id = await kept();
		expect((await lend(id, true, MATE))?.result).toEqual({ lent: false });
		expect((await copyOf(id)).weapon?.lentUntil).toBeUndefined();
		await lend(id, true);
		await lend(id, false, MATE);
		expect((await copyOf(id)).weapon?.lentUntil).toBeInstanceOf(Date);
		const gone = String(new mongoose.Types.ObjectId());
		expect((await lend(gone, true))?.result).toEqual({ lent: false });
	});

	test("wear is saved on the owner's copy while it is out", async () => {
		const id = await kept();
		await lend(id, true);
		const wear = { broken: false, durability: 400, inventoryId: id };
		expect((await run("items.weapon.wear", OWNER, wear))?.status).toBe(
			"applied"
		);
		expect((await copyOf(id)).weapon?.durability).toBe(400);
	});

	test.each(Object.keys(WAYS))(
		"out on the server it is not %s",
		async (way) => {
			const id = await kept();
			const { userId } = await copyOf(id);
			await lend(id, true);
			await expect(WAYS[way]?.(id)).rejects.toMatchObject(refused);
			expect(String((await copyOf(id)).userId)).toBe(String(userId));
		}
	);

	test("a blueprint does not take it until it is back", async () => {
		const id = await kept();
		const { userId } = await copyOf(id);
		await lend(id, true);
		expect(await craftCopies(userId)).toHaveLength(0);
		await lend(id, false);
		expect(await craftCopies(userId)).toHaveLength(1);
	});

	test("back, or after a server that stopped, it can go again", async () => {
		const back = await kept();
		await lend(back, true);
		await lend(back, false);
		const late = await kept();
		await lend(late, true);
		await InventoryItemModel.updateOne(
			{ _id: late },
			{ $set: { "weapon.lentUntil": new Date(Date.now() - 1) } }
		);
		for (const id of [back, late]) {
			// biome-ignore lint/performance/noAwaitInLoops: one copy after the other
			expect(await WAYS["put up for sale"]?.(id)).not.toBeNull();
			expect(await InventoryItemModel.countDocuments({ _id: id })).toBe(0);
		}
	});
});
