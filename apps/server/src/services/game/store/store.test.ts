// Store domain suite (ARCHITECTURE.md §14.1 "every domain"): purchase, cart
// and use events (applied, rejected paths, duplicate / lost-response /
// concurrent delivery), the `chest` reward kind, the `catalog` server section
// and the read endpoints. Consumables are in consume.test.ts, cheat codes in
// cheat-codes.test.ts; shared fixtures in test-kit.ts.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_store?replicaSet=rs0 //      bun test src/services/game/store
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import {
	CartItemModel,
	GameEventModel,
	InventoryItemModel,
	LedgerEntryModel,
	mongoose,
	ShopPurchaseModel,
	StoreItemModel,
} from "@hype/db";
import {
	type CatalogPage,
	defineEvent,
	STACK_OF_CHESTS_TABLE,
	type StorePurchaseResult,
	type StoreUseResult,
} from "@hype/game-contract";
import { z } from "zod";

import type { App } from "../../../app";
import { profiledReads } from "../../../testing/plan-checks";
import { shopCatalogFilter } from "../../commerce/items";
import { registerEvent } from "../core/registry";
import { setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { clearCatalogCache } from "./catalog";
import { rollTable } from "./grants";
import {
	A,
	CHEST,
	CONSUMABLE,
	EXP_PACK,
	EXPANDER,
	FRAGMENT,
	GIFT_CARD,
	give,
	join,
	only,
	owned,
	PLUS_GIFT,
	profileOf,
	QUEST_ALTER,
	questReplacedAt,
	REFUND,
	resetStore,
	SHOP_ITEM,
	STORE_MODELS,
	seedCatalog,
} from "./test-kit";
import { kindOfUse } from "./use";

let app: App;

/** Test-only event: grant a chest of a tier through the kernel (`chest` reward kind). */
const testChestReward = defineEvent({
	class: "value",
	description: "TEST: grant a chest reward.",
	domain: "foundation",
	emitters: ["tests"],
	payload: z.object({ tier: z.string().optional() }),
	result: z.object({ extra: z.array(z.unknown()) }),
	type: "debug.storeChest",
});

// Cold runs build indexes and replica-set transactions; keep each test well clear of 5 s.
setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([...STORE_MODELS]);
	registerEvent(testChestReward, async (ctx, payload) => {
		const summary = await ctx.rewards.grant(
			ctx.userId as NonNullable<typeof ctx.userId>,
			[{ kind: "chest", tier: payload.tier }],
			{ reason: "test" }
		);
		return { extra: summary.extra };
	});
}, 120_000);

beforeEach(resetStore);

/* --------------------------------- purchase -------------------------------- */

describe("store.purchase", () => {
	test("prices with sale and bulk discount, debits once, grants, logs", async () => {
		const ids = await seedCatalog();
		const sim = await createSimServer(app);
		await join(sim, A, 100_000);
		const row = sim.emit(
			"store.purchase",
			A,
			{ expectedUnitPriceCents: 800, itemRef: String(SHOP_ITEM), quantity: 5 },
			{ immediate: true }
		);
		const { results, responses } = await sim.flush({ duplicate: true });
		const r = only(results, sim, row.seq);
		expect(responses.map((x) => x.body?.results[0]?.status)).toEqual([
			"applied",
			"duplicate",
		]);
		expect(r.status).toBe("duplicate");
		const result = r.result as StorePurchaseResult;
		// 800 × 5 × 0.95
		expect(result.totalCents).toBe(3800);
		expect(result.unitPriceCents).toBe(800);
		expect(result.inventoryIds).toHaveLength(5);
		expect(result.equippable).toBe(true);
		expect((await profileOf(A))?.credits).toBe(100_000 - 3800);
		expect(await owned(A, ids.get(SHOP_ITEM))).toBe(5);
		expect(
			(await StoreItemModel.findById(ids.get(SHOP_ITEM)).lean())?.sold
		).toBe(5);
		const purchases = await ShopPurchaseModel.find({}).lean();
		expect(purchases).toHaveLength(1);
		expect(purchases[0]?.requestId).toBe(`game:${sim.eventId(row.seq)}`);
		// The website purchase path: one line per unit summing to the total, and
		// each granted row records what was paid (caps the 60 % buy-back).
		expect(purchases[0]?.total).toBe(3800);
		expect(purchases[0]?.items.map((i) => i.price)).toEqual([
			760, 760, 760, 760, 760,
		]);
		const rows = await InventoryItemModel.find({
			_id: { $in: result.inventoryIds },
		}).lean();
		expect(rows.map((x) => x.paidPrice)).toEqual([760, 760, 760, 760, 760]);
		const ledger = await LedgerEntryModel.find({
			reason: "game:store.purchase",
		}).lean();
		expect(ledger).toHaveLength(1);
		expect(ledger[0]?.refType).toBe("ShopPurchase");
		expect(ledger[0]?.refId).toBe(String(purchases[0]?._id));
		expect(responses[0]?.body?.hot?.[A]?.["wallet.credits"]).toBe(
			String(100_000 - 3800)
		);
	});

	test("concurrent and lost-response delivery charge exactly once", async () => {
		const ids = await seedCatalog();
		const sim = await createSimServer(app);
		await join(sim, A, 100_000);
		const row = sim.emit(
			"store.purchase",
			A,
			{ itemRef: String(SHOP_ITEM), quantity: 10 },
			{ immediate: true }
		);
		await sim.flush({ dropResponse: true });
		const { responses } = await sim.flush({ concurrent: 3 });
		const statuses = responses.map(
			(x) => x.body?.results.find((y) => y.id === sim.eventId(row.seq))?.status
		);
		expect(statuses.every((s) => s === "duplicate")).toBe(true);
		// 800 × 10 × 0.85
		expect((await profileOf(A))?.credits).toBe(100_000 - 6800);
		expect(await owned(A, ids.get(SHOP_ITEM))).toBe(10);
		expect(await ShopPurchaseModel.countDocuments()).toBe(1);
	});

	test("insufficient funds, price change, not purchasable: rejected, nothing charged", async () => {
		const ids = await seedCatalog();
		const sim = await createSimServer(app);
		await join(sim, A, 500);
		const poor = sim.emit(
			"store.purchase",
			A,
			{ itemRef: String(SHOP_ITEM), quantity: 1 },
			{ immediate: true }
		);
		const price = sim.emit(
			"store.purchase",
			A,
			{ expectedUnitPriceCents: 1000, itemRef: String(SHOP_ITEM), quantity: 1 },
			{ immediate: true }
		);
		const exp = sim.emit(
			"store.purchase",
			A,
			{ itemRef: String(EXP_PACK), quantity: 1 },
			{ immediate: true }
		);
		const bad = sim.emit(
			"store.purchase",
			A,
			{ itemRef: String(SHOP_ITEM), quantity: 3 },
			{ immediate: true }
		);
		const { results } = await sim.flush();
		expect(only(results, sim, poor.seq).code).toBe("INSUFFICIENT_FUNDS");
		expect(only(results, sim, price.seq).code).toBe("PRICE_CHANGED");
		expect(only(results, sim, exp.seq).code).toBe("NOT_PURCHASABLE");
		expect(only(results, sim, bad.seq).code).toBe("INVALID_PAYLOAD");
		expect((await profileOf(A))?.credits).toBe(500);
		expect(await owned(A, ids.get(SHOP_ITEM))).toBe(0);
	});

	test("an immediate purchase past its deadline expires without charging", async () => {
		await seedCatalog();
		const sim = await createSimServer(app);
		await join(sim, A, 100_000);
		const row = sim.emit(
			"store.purchase",
			A,
			{ itemRef: String(SHOP_ITEM), quantity: 1 },
			{ immediate: true, occurredAt: sim.now() - 61 }
		);
		const { results } = await sim.flush();
		expect(only(results, sim, row.seq).status).toBe("expired");
		expect((await profileOf(A))?.credits).toBe(100_000);
	});
});

/* ----------------------------------- cart ---------------------------------- */

describe("store.cart.add", () => {
	test("adds one unit once and rejects non-shop items", async () => {
		await seedCatalog();
		const sim = await createSimServer(app);
		await join(sim, A);
		const ok = sim.emit("store.cart.add", A, { itemRef: String(SHOP_ITEM) });
		const no = sim.emit("store.cart.add", A, { itemRef: String(GIFT_CARD) });
		const { results } = await sim.flush({ concurrent: 2 });
		expect(only(results, sim, ok.seq).result).toEqual({
			cartCount: 1,
			name: expect.any(String),
		});
		expect(only(results, sim, no.seq).code).toBe("NOT_PURCHASABLE");
		expect(await CartItemModel.countDocuments()).toBe(1);
	});
});

/* ------------------------------------ use ---------------------------------- */

describe("store.use", () => {
	test("chest: consumed once, one item granted, 5 s cooldown", async () => {
		const ids = await seedCatalog();
		const sim = await createSimServer(app);
		await join(sim, A);
		const [c1, c2] = await give(A, ids.get(CHEST), 2);
		const first = sim.emit(
			"store.use",
			A,
			{ inventoryId: c1 },
			{ immediate: true }
		);
		const second = sim.emit(
			"store.use",
			A,
			{ inventoryId: c2 },
			{ immediate: true }
		);
		const { results } = await sim.flush({ duplicate: true });
		const r = only(results, sim, first.seq);
		expect(r.status).toBe("duplicate");
		const result = r.result as StoreUseResult;
		expect(result.kind).toBe("chest");
		expect(result.items).toHaveLength(1);
		expect(only(results, sim, second.seq).code).toBe("COOLDOWN");
		expect(await InventoryItemModel.exists({ _id: c1 })).toBeNull();
		expect(await InventoryItemModel.exists({ _id: c2 })).not.toBeNull();
		const p = await profileOf(A);
		expect(await InventoryItemModel.countDocuments({ userId: p?.userId })).toBe(
			2
		);
	});

	test("the cooldown check reads the last minutes, not the player's history (#1467)", async () => {
		const ids = await seedCatalog();
		const sim = await createSimServer(app);
		await join(sim, A);
		const [chest] = await give(A, ids.get(CHEST), 1);
		const hourAgo = new Date(Date.now() - 3_600_000);
		await GameEventModel.collection.insertMany(
			Array.from({ length: 300 }, (_, seq) => ({
				class: "progress",
				eventId: `history:${seq}`,
				expiresAt: new Date(Date.now() + 86_400_000),
				installId: "history",
				occurredAt: hourAgo,
				payloadHash: "0",
				receivedAt: hourAgo,
				seq,
				serverId: new mongoose.Types.ObjectId(),
				status: "applied",
				steamId: A,
				type: "store.use",
			}))
		);
		const use = sim.emit(
			"store.use",
			A,
			{ inventoryId: chest },
			{ immediate: true }
		);
		const ops = await profiledReads(async () => {
			const { results } = await sim.flush();
			expect(only(results, sim, use.seq).status).toBe("applied");
		});
		const checks = ops.filter(
			(op) =>
				(op.command?.filter as { type?: unknown } | undefined)?.type ===
				"store.use"
		);
		expect(checks).toHaveLength(1);
		expect(checks[0]?.docsExamined ?? 0).toBeLessThan(20);
	});

	test("gift card, refund, EXP pack, expander, Titan+ gift", async () => {
		const ids = await seedCatalog();
		const sim = await createSimServer(app);
		await join(sim, A, 0, sim.now() - 60);
		// The server drops a player's action after 20 s; the rest is inside the clock skew.
		const t0 = sim.now() - 10;
		const uses = [GIFT_CARD, REFUND, EXP_PACK, EXPANDER, PLUS_GIFT];
		const rows: ReturnType<SimServer["emit"]>[] = [];
		for (const [i, id] of uses.entries()) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential setup
			const [inv] = await give(A, ids.get(id));
			rows.push(
				sim.emit(
					"store.use",
					A,
					{ inventoryId: inv },
					{ immediate: true, occurredAt: t0 + i * 6 }
				)
			);
		}
		const { results, responses } = await sim.flush();
		const out = rows.map((row) => only(results, sim, row.seq));
		expect(out.map((o) => o.status)).toEqual(new Array(5).fill("applied"));
		const [gift, refund, exp, expander, plus] = out.map(
			(o) => o.result as StoreUseResult
		);
		expect(gift?.creditsCents).toBe(2500);
		expect(refund?.creditsCents).toBe(1500);
		expect(exp?.xp).toBe(500);
		expect(expander?.maxSlots).toBeGreaterThan(0);
		expect(plus?.plusUntil).toBeGreaterThan(Date.now() / 1000);
		const p = await profileOf(A);
		expect(p?.credits).toBe(4000);
		expect(p?.score).toBeGreaterThanOrEqual(500);
		expect(responses[0]?.body?.hot?.[A]?.["wallet.credits"]).toBe("4000");
		expect(await InventoryItemModel.countDocuments({ userId: p?.userId })).toBe(
			0
		);
	});

	test("fragment rolls items; quest alter consumed; not usable / not owned keep the unit", async () => {
		const ids = await seedCatalog();
		const sim = await createSimServer(app);
		await join(sim, A, 0, sim.now() - 60);
		const t0 = sim.now() - 10;
		const [frag] = await give(A, ids.get(FRAGMENT));
		const [hat] = await give(A, ids.get(6001));
		const [alter] = await give(A, ids.get(QUEST_ALTER));
		await questReplacedAt(A, t0 - 3600); // a wait that still runs, to reset
		const f = sim.emit(
			"store.use",
			A,
			{ inventoryId: frag },
			{ immediate: true, occurredAt: t0 }
		);
		const n = sim.emit(
			"store.use",
			A,
			{ inventoryId: hat },
			{ immediate: true, occurredAt: t0 + 6 }
		);
		const q = sim.emit(
			"store.use",
			A,
			{ inventoryId: alter },
			{ immediate: true, occurredAt: t0 + 12 }
		);
		const g = sim.emit(
			"store.use",
			A,
			{ inventoryId: "0123456789abcdef01234567" },
			{ immediate: true, occurredAt: t0 + 18 }
		);
		const { results } = await sim.flush();
		const fr = only(results, sim, f.seq);
		expect(fr.status).toBe("applied");
		// the supply-drop exclusive roll (1–2) always finds item 3400
		expect((fr.result as StoreUseResult).items.length).toBeGreaterThanOrEqual(
			1
		);
		expect(only(results, sim, n.seq).code).toBe("NOT_USABLE");
		expect(only(results, sim, q.seq).status).toBe("applied");
		expect(only(results, sim, g.seq).code).toBe("NOT_OWNED");
		expect(await owned(A, ids.get(6001))).toBe(1);
		expect(await owned(A, ids.get(QUEST_ALTER))).toBe(0);
		expect(await owned(A, ids.get(FRAGMENT))).toBe(0);
	});

	test("use kinds", () => {
		expect(kindOfUse("Chest")).toBe("chest");
		expect(kindOfUse("Chest_Winter2018_Nice")).toBe("chest");
		expect(kindOfUse("Chest_TimeCapsule")).toBe("chest");
		expect(kindOfUse("Chest_SupplyChest_Fragment")).toBe("fragment");
		expect(kindOfUse("Item_Gift10")).toBe("giftCard");
		expect(kindOfUse("Item_GiftPlus")).toBe("plusGift");
		expect(kindOfUse("Item_EXPPack1000")).toBe("expPack");
		expect(kindOfUse("Item_CheatCode_helium")).toBe("cheatCode");
		expect(kindOfUse("item_cheatcode_MOONWALK")).toBe("cheatCode");
		expect(kindOfUse("Item_Nuke")).toBeNull();
	});
});

/* ------------------------------ chest reward kind -------------------------- */

describe("kernel chest rewards", () => {
	test("a chest tier grants that chest once", async () => {
		const ids = await seedCatalog();
		const sim = await createSimServer(app);
		await join(sim, A);
		const row = sim.emit("debug.storeChest", A, { tier: "Epic" });
		await sim.flush({ duplicate: true });
		expect(await owned(A, ids.get(2517))).toBe(1);
		const bad = sim.emit("debug.storeChest", A, { tier: "Nope" });
		const { results } = await sim.flush();
		expect(only(results, sim, bad.seq).code).toBe("INVALID_REWARD");
		expect(row.seq).toBeGreaterThan(0);
	});

	test("roll tables pick by threshold", () => {
		expect(rollTable(STACK_OF_CHESTS_TABLE, 100).quality).toBe("Common");
		expect(rollTable(STACK_OF_CHESTS_TABLE, 85).quality).toBe("Uncommon");
		expect(rollTable(STACK_OF_CHESTS_TABLE, 44).quality).toBe("Legendary");
	});
});

/* ---------------------------------- catalog -------------------------------- */

describe("catalog", () => {
	test("pages, since deltas, ETag and item detail; bootstrap section", async () => {
		const ids = await seedCatalog();
		const sim = await createSimServer(app);
		const res = await sim.request("GET", "/catalog?limit=5");
		expect(res.status).toBe(200);
		const page = (await res.json()) as CatalogPage;
		const shopCount = await StoreItemModel.countDocuments(shopCatalogFilter);
		expect(page.total).toBe(shopCount);
		expect(page.items).toHaveLength(5);
		expect(page.pages).toBe(Math.ceil(shopCount / 5));
		const etag = res.headers.get("etag") ?? "";
		const again = await sim.request("GET", "/catalog?limit=5", undefined, {
			"if-none-match": etag,
		});
		expect(again.status).toBe(304);

		const later = page.rev + 2;
		await StoreItemModel.updateOne(
			{ _id: ids.get(SHOP_ITEM) },
			{ $set: { price: 0, updatedAt: new Date(later * 1000) } },
			{ timestamps: false }
		);
		const delta = (await (
			await sim.request("GET", `/catalog?since=${later}`)
		).json()) as CatalogPage;
		// With the items no shop sells (#1770), for servers that still list them.
		expect(delta.items.map((i) => i.id)).toContain(String(SHOP_ITEM));
		expect(delta.items.every((i) => i.gone)).toBe(true);

		const detail = await sim.request("GET", `/catalog/items/${CONSUMABLE}`);
		expect(((await detail.json()) as { item: { n: string } }).item.n).toBe(
			"Nuke"
		);
		expect((await sim.request("GET", "/catalog/items/424242")).status).toBe(
			404
		);

		clearCatalogCache();
		const boot = (await (await sim.request("GET", "/bootstrap")).json()) as {
			sections: { catalog: { count: number; rev: number } };
		};
		expect(boot.sections.catalog.count).toBe(shopCount - 1);
		expect(boot.sections.catalog.rev).toBe(later);
	});
});
