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
	GameStoreRefundModel,
	InventoryItemModel,
	LoadoutSlotModel,
	ProfileModel,
} from "@hype/db";
import type { StoreConsumeResult } from "@hype/game-contract";
import { STACK_OF_CHESTS_TABLE } from "@hype/game-contract";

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
		expect(
			responses[0]?.body?.notices?.filter(
				(n) => n.kind === "store.gift" && n.steamId === B
			)
		).toHaveLength(2);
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
			{ $set: { appliedAt: new Date(Date.now() - 121_000) } }
		);
		const late = sim.emit("store.consume.undelivered", A, {
			consumeEventId: sim.eventId(nuke.seq),
		});
		const r2 = await sim.flush();
		expect(only(r2.results, sim, late.seq).code).toBe("REFUND_WINDOW_EXPIRED");
		expect(await owned(A, ids.get(CONSUMABLE))).toBe(0);
	});
});
