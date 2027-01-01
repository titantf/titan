// Store domain suite, consumables (`store.consume` and
// `store.consume.undelivered`): one unit removed once, loadout slots emptied,
// server-wide stack and basket grants, and the refund of an undelivered use.
// The rest of the store domain is in store.test.ts; shared fixtures in test-kit.ts.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import {
	GameEventModel,
	GameInstallModel,
	GameStoreRefundModel,
	InventoryItemModel,
	LoadoutSlotModel,
	type mongoose,
	ProfileModel,
	TradePostModel,
} from "@hype/db";
import {
	STACK_OF_CHESTS_TABLE,
	type StoreConsumeResult,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import {
	A,
	B,
	BASKET,
	CONSUMABLE,
	give,
	join,
	only,
	owned,
	profileOf,
	resetStore,
	SHOP_ITEM,
	STACK,
	STORE_MODELS,
	seedCatalog,
} from "./test-kit";

let app: App;

/** A copy's gift origin as the test reads it (#1106). */
interface OriginRow {
	origin?: { giverId?: unknown; kind: string; via?: string } | null;
}

const DAY_MS = 24 * 3_600_000;

// Cold runs build indexes and replica-set transactions; keep each test well clear of 5 s.
setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([...STORE_MODELS]);
}, 120_000);

beforeEach(resetStore);

/* ---------------------------------- consume -------------------------------- */

describe("store.consume", () => {
	test("removes one unit once, unequips the emptied slot", async () => {
		const ids = await seedCatalog();
		const sim = await createSimServer(app);
		const userId = await join(sim, A);
		await give(A, ids.get(CONSUMABLE), 2);
		await LoadoutSlotModel.create({
			itemId: ids.get(CONSUMABLE),
			preset: 0,
			slot: 17,
			steamId: A,
			userId,
		});
		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { "gameSettings.reloadConsumable": true } }
		);
		const first = sim.emit(
			"store.consume",
			A,
			{ itemRef: String(CONSUMABLE), slot: 2 },
			{ immediate: true }
		);
		const r1 = await sim.flush({ concurrent: 3 });
		const res1 = only(r1.results, sim, first.seq).result as StoreConsumeResult;
		expect(res1.remaining).toBe(1);
		expect(res1.unequipped).toBe(false);
		expect(res1.serverSide).toBe(false);
		expect(await LoadoutSlotModel.countDocuments()).toBe(1);

		const second = sim.emit(
			"store.consume",
			A,
			{ itemRef: String(CONSUMABLE), slot: 2 },
			{ immediate: true }
		);
		const third = sim.emit(
			"store.consume",
			A,
			{ itemRef: String(CONSUMABLE), slot: 2 },
			{ immediate: true }
		);
		const r2 = await sim.flush();
		const res2 = only(r2.results, sim, second.seq).result as StoreConsumeResult;
		expect(res2.remaining).toBe(0);
		expect(res2.unequipped).toBe(true);
		expect(only(r2.results, sim, third.seq).code).toBe("NOT_OWNED");
		expect(await LoadoutSlotModel.countDocuments()).toBe(0);
	});

	test("a use queued during a 28 minute API outage is still spent (#1403)", async () => {
		const ids = await seedCatalog();
		const sim = await createSimServer(app);
		const now = Math.floor(Date.now() / 1000);
		// The install has been known for an hour (a fresh install may not backdate).
		await GameInstallModel.create({
			bootHistory: [
				{
					bootId: sim.state.bootId,
					firstSeenAt: new Date(),
					lastSeenAt: new Date(),
				},
			],
			firstSeenAt: new Date(Date.now() - 3_600_000),
			installId: sim.installId,
			lastBootId: sim.state.bootId,
			serverId: sim.serverId,
		});
		await join(sim, A, 0, now - 30 * 60);
		await give(A, ids.get(CONSUMABLE), 1);
		const row = sim.emit(
			"store.consume",
			A,
			{ itemRef: String(CONSUMABLE), slot: 2 },
			{ occurredAt: now - 28 * 60 }
		);
		const { results } = await sim.flush();
		expect(only(results, sim, row.seq).status).toBe("applied");
		expect(await owned(A, ids.get(CONSUMABLE))).toBe(0);
	});

	test("the last unit also leaves every other preset (inventory pruneLoadout)", async () => {
		const ids = await seedCatalog();
		const sim = await createSimServer(app);
		const userId = await join(sim, A);
		await give(A, ids.get(CONSUMABLE), 1);
		await LoadoutSlotModel.insertMany(
			[0, 3].map((preset) => ({
				itemId: ids.get(CONSUMABLE),
				preset,
				slot: 17,
				steamId: A,
				userId,
			}))
		);
		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { "gameSettings.reloadConsumable": true } }
		);
		const row = sim.emit(
			"store.consume",
			A,
			{ itemRef: String(CONSUMABLE), slot: 2 },
			{ immediate: true }
		);
		const { results } = await sim.flush();
		const res = only(results, sim, row.seq).result as StoreConsumeResult;
		expect(res.remaining).toBe(0);
		expect(res.unequipped).toBe(true);
		expect(await LoadoutSlotModel.countDocuments()).toBe(0);
	});

	test("a present with the same item is no unit left (#1351)", async () => {
		const ids = await seedCatalog();
		const itemId = ids.get(CONSUMABLE);
		const sim = await createSimServer(app);
		const userId = await join(sim, A);
		const [present] = await give(A, itemId, 2);
		const by = (await join(sim, B)) ?? null;
		const wrap = { at: new Date(), by };
		await InventoryItemModel.updateOne({ _id: present }, { $set: { wrap } });
		const slot = { itemId, preset: 0, slot: 17, steamId: A, userId };
		await LoadoutSlotModel.create(slot);
		await ProfileModel.updateOne(
			{ steamId: A },
			{ $set: { "gameSettings.reloadConsumable": true } }
		);
		const use = async () => {
			const payload = { itemRef: String(CONSUMABLE), slot: 2 };
			const row = sim.emit("store.consume", A, payload, { immediate: true });
			return only((await sim.flush()).results, sim, row.seq);
		};
		expect((await use()).result).toMatchObject({
			remaining: 0,
			unequipped: true,
		});
		expect(await LoadoutSlotModel.countDocuments()).toBe(0);
		// Nor does a late use tell what is inside.
		expect((await use()).code).toBe("NOT_OWNED");
		expect(await owned(A, itemId)).toBe(1);
	});

	test("without reloadConsumable the slot is emptied after every use", async () => {
		const ids = await seedCatalog();
		const sim = await createSimServer(app);
		const userId = await join(sim, A);
		await give(A, ids.get(CONSUMABLE), 3);
		await LoadoutSlotModel.create({
			itemId: ids.get(CONSUMABLE),
			preset: 0,
			slot: 1,
			steamId: A,
			userId,
		});
		const row = sim.emit(
			"store.consume",
			A,
			{ itemRef: String(CONSUMABLE), slot: 1 },
			{ immediate: true }
		);
		const { results } = await sim.flush();
		const res = only(results, sim, row.seq).result as StoreConsumeResult;
		expect(res.remaining).toBe(2);
		expect(res.unequipped).toBe(true);
	});

	test("stack of chests and basket of eggs grant every present player once", async () => {
		const ids = await seedCatalog();
		const sim = await createSimServer(app);
		await join(sim, A);
		await join(sim, B);
		await give(A, ids.get(STACK));
		await give(A, ids.get(BASKET));
		const stack = sim.emit(
			"store.consume",
			A,
			{ itemRef: String(STACK), slot: 1 },
			{ immediate: true }
		);
		const basket = sim.emit(
			"store.consume",
			A,
			{ itemRef: String(BASKET), slot: 2 },
			{ immediate: true }
		);
		const { results, responses } = await sim.flush({ duplicate: true });
		const s = only(results, sim, stack.seq).result as StoreConsumeResult;
		const b = only(results, sim, basket.seq).result as StoreConsumeResult;
		expect(s.serverSide).toBe(true);
		expect(s.grants.map((g) => g.steamId).sort()).toEqual([A, B].sort());
		expect(b.grants).toHaveLength(2);
		const chestIds = new Set(
			STACK_OF_CHESTS_TABLE.map((r) => String(ids.get(r.legacyId)))
		);
		expect(s.grants.every((g) => chestIds.has(g.itemId))).toBe(true);
		const pb = await profileOf(B);
		expect(
			await InventoryItemModel.countDocuments({ userId: pb?.userId })
		).toBe(2);
		// What B got is A's gift (#1106); what A got is A's own drop.
		const pa = await profileOf(A);
		const giver = String(pa?.userId);
		const origins = async (
			userId: mongoose.Types.ObjectId | null | undefined
		) => {
			const rows = await InventoryItemModel.find({ userId }).lean<
				OriginRow[]
			>();
			return rows.map(({ origin: o }) =>
				o ? [o.kind, o.via, String(o.giverId)].join(":") : null
			);
		};
		expect((await origins(pb?.userId)).sort()).toEqual([
			`gift:basket-of-eggs:${giver}`,
			`gift:stack-of-chests:${giver}`,
		]);
		expect(await origins(pa?.userId)).toEqual([null, null]);
		expect(
			responses[0]?.body?.notices?.filter(
				(n) => n.kind === "store.gift" && n.steamId === B
			)
		).toHaveLength(2);
	});

	test("a copy in an open trade is used only when no other plain one is left (#4878)", async () => {
		const ids = await seedCatalog();
		const itemId = ids.get(CONSUMABLE);
		const sim = await createSimServer(app);
		const userId = await join(sim, A);
		const [posted, , liked] = await give(A, itemId, 3);
		await InventoryItemModel.updateOne(
			{ _id: liked },
			{ $set: { favourite: true } }
		);
		await TradePostModel.create({
			code: "usedcopy",
			expiresAt: new Date(Date.now() + DAY_MS),
			has: [{ inventoryItemId: posted, itemId }],
			slot: 0,
			status: "open",
			steamId: A,
			userId,
		});
		const left = async () => {
			sim.emit(
				"store.consume",
				A,
				{ itemRef: String(CONSUMABLE), slot: 2 },
				{ immediate: true }
			);
			await sim.flush();
			const rows = await InventoryItemModel.find({ itemId }).lean();
			return rows.map(({ _id }) => String(_id)).sort();
		};
		expect(await left()).toEqual([posted, liked].map(String).sort());
		expect(await left()).toEqual([String(liked)]);
		expect(await left()).toEqual([]);
	});

	test("not a consumable / unknown item are rejected", async () => {
		const ids = await seedCatalog();
		const sim = await createSimServer(app);
		await join(sim, A);
		await give(A, ids.get(SHOP_ITEM));
		const a = sim.emit(
			"store.consume",
			A,
			{ itemRef: String(SHOP_ITEM), slot: 1 },
			{ immediate: true }
		);
		const b = sim.emit(
			"store.consume",
			A,
			{ itemRef: "999999", slot: 1 },
			{ immediate: true }
		);
		const { results } = await sim.flush();
		expect(only(results, sim, a.seq).code).toBe("NOT_CONSUMABLE");
		expect(only(results, sim, b.seq).code).toBe("ITEM_NOT_FOUND");
		expect(await owned(A, ids.get(SHOP_ITEM))).toBe(1);
	});
});

/* -------------------------------- undelivered ------------------------------ */

describe("store.consume.undelivered", () => {
	test("refunds once (duplicate, concurrent and a second undelivered event)", async () => {
		const ids = await seedCatalog();
		const sim = await createSimServer(app);
		await join(sim, A);
		await give(A, ids.get(CONSUMABLE));
		const consume = sim.emit(
			"store.consume",
			A,
			{ itemRef: String(CONSUMABLE), slot: 1 },
			{ immediate: true }
		);
		await sim.flush();
		expect(await owned(A, ids.get(CONSUMABLE))).toBe(0);
		const consumeEventId = sim.eventId(consume.seq);
		const u1 = sim.emit("store.consume.undelivered", A, {
			consumeEventId,
			reason: "left",
		});
		const u2 = sim.emit("store.consume.undelivered", A, { consumeEventId });
		const { results } = await sim.flush({ concurrent: 3 });
		expect(["applied", "duplicate"]).toContain(
			only(results, sim, u1.seq).status
		);
		expect(only(results, sim, u2.seq).code).toBe("ALREADY_REFUNDED");
		expect(await owned(A, ids.get(CONSUMABLE))).toBe(1);
		expect(await GameStoreRefundModel.countDocuments()).toBe(1);
	});

	test("the refunded unit has the hold of the used one (#483)", async () => {
		const ids = await seedCatalog();
		const sim = await createSimServer(app);
		await join(sim, A);
		const heldUntil = new Date(Date.now() + 3_600_000);
		const refunded: unknown[] = [];
		for (const end of [heldUntil, null]) {
			// biome-ignore-start lint/performance/noAwaitInLoops: one use after the other
			const [unit] = await give(A, ids.get(CONSUMABLE));
			if (end) {
				await InventoryItemModel.updateOne({ _id: unit }, { heldUntil: end });
			}
			const used = sim.emit(
				"store.consume",
				A,
				{ itemRef: String(CONSUMABLE), slot: 1 },
				{ immediate: true }
			);
			await sim.flush();
			sim.emit("store.consume.undelivered", A, {
				consumeEventId: sim.eventId(used.seq),
			});
			await sim.flush();
			const back = await InventoryItemModel.findOneAndDelete({
				itemId: ids.get(CONSUMABLE),
			}).lean();
			refunded.push(back && (back.heldUntil ?? null));
			// biome-ignore-end lint/performance/noAwaitInLoops: one use after the other
		}
		expect(refunded).toEqual([heldUntil, null]);
	});

	test("the refunded unit has the shop rule of the used one (#2038)", async () => {
		const ids = await seedCatalog();
		const sim = await createSimServer(app);
		await join(sim, A);
		const [unit] = await give(A, ids.get(CONSUMABLE));
		await InventoryItemModel.updateOne({ _id: unit }, { noResale: true });
		const used = sim.emit(
			"store.consume",
			A,
			{ itemRef: String(CONSUMABLE), slot: 1 },
			{ immediate: true }
		);
		await sim.flush();
		sim.emit("store.consume.undelivered", A, {
			consumeEventId: sim.eventId(used.seq),
		});
		await sim.flush();
		expect(
			await InventoryItemModel.findOne({ itemId: ids.get(CONSUMABLE) }).lean()
		).toMatchObject({ noResale: true, paidPrice: 0 });
	});

	test("server-side consumables, foreign consumes and late refunds are refused", async () => {
		const ids = await seedCatalog();
		const sim = await createSimServer(app);
		await join(sim, A);
		await join(sim, B);
		await give(A, ids.get(STACK));
		await give(A, ids.get(CONSUMABLE));
		const stack = sim.emit(
			"store.consume",
			A,
			{ itemRef: String(STACK), slot: 1 },
			{ immediate: true }
		);
		const nuke = sim.emit(
			"store.consume",
			A,
			{ itemRef: String(CONSUMABLE), slot: 2 },
			{ immediate: true }
		);
		await sim.flush();
		const a = sim.emit("store.consume.undelivered", A, {
			consumeEventId: sim.eventId(stack.seq),
		});
		const b = sim.emit("store.consume.undelivered", B, {
			consumeEventId: sim.eventId(nuke.seq),
		});
		const c = sim.emit("store.consume.undelivered", A, {
			consumeEventId: "00000000-0000-4000-8000-000000000000:5",
		});
		const { results } = await sim.flush();
		expect(only(results, sim, a.seq).code).toBe("NOT_REFUNDABLE");
		expect(only(results, sim, b.seq).code).toBe("CONSUME_NOT_FOUND");
		expect(only(results, sim, c.seq).code).toBe("CONSUME_NOT_FOUND");

		await GameEventModel.updateOne(
			{ installId: sim.installId, seq: nuke.seq },
			{ $set: { appliedAt: new Date(Date.now() - DAY_MS - 1000) } }
		);
		const late = sim.emit("store.consume.undelivered", A, {
			consumeEventId: sim.eventId(nuke.seq),
		});
		const r2 = await sim.flush();
		expect(only(r2.results, sim, late.seq).code).toBe("REFUND_WINDOW_EXPIRED");
		expect(await owned(A, ids.get(CONSUMABLE))).toBe(0);

		// The game server learned hours later that the use counted (an outage, a crash): it is still refunded.
		await GameEventModel.updateOne(
			{ installId: sim.installId, seq: nuke.seq },
			{ $set: { appliedAt: new Date(Date.now() - DAY_MS / 2) } }
		);
		const waited = sim.emit("store.consume.undelivered", A, {
			consumeEventId: sim.eventId(nuke.seq),
		});
		const r3 = await sim.flush();
		expect(only(r3.results, sim, waited.seq).status).toBe("applied");
		expect(await owned(A, ids.get(CONSUMABLE))).toBe(1);
	});
});
