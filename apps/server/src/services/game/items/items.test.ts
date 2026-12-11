// Items domain suite (ARCHITECTURE.md §14.1 "every domain"): every items.*
// event (applied, rejected paths, duplicate, concurrent and lost-response
// delivery), the inventory/loadout sections (schema, determinism, visibility)
// and the read endpoints.
//
// Run: TEST_DATABASE_URL=mongodb://127.0.0.1:27017/hype_test_game_items?replicaSet=rs0 \
//      bun test src/services/game/items
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import type { mongoose } from "@hype/db";
import {
	GameEventModel,
	GameLoadoutRollModel,
	InventoryItemModel,
	LedgerEntryModel,
	LoadoutSlotModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import type { EventResult } from "@hype/game-contract";
import {
	InventoryItemDetailSchema,
	InventoryPageSchema,
	InventorySectionSchema,
	ItemDefSchema,
	LOADOUT_SLOTS,
	LoadoutSectionSchema,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { LOADOUT_SLOT_BY_ID } from "../../inventory";
import { clearGameDb, setupGameTests } from "../testing/setup";
import type { SimServer } from "../testing/sim";
import { createSimServer } from "../testing/sim";

const A = "76561198000004321";
const B = "76561198000000001";
const C = "76561198000000002";

let app: App;

beforeAll(async () => {
	app = await setupGameTests(["GameLoadoutRoll", "LoadoutSlot"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

/* --------------------------------- helpers --------------------------------- */

type Oid = mongoose.Types.ObjectId;

const profileOf = (steamId: string) => ProfileModel.findOne({ steamId }).lean();

async function joined(sim: SimServer, ...steamIds: string[]) {
	for (const id of steamIds) {
		sim.connect(id);
	}
	await sim.flush();
}

let legacyCounter = 5000;

async function storeItem(fields: {
	function?: string;
	legacyId?: number;
	loadoutSlot?: number;
	name: string;
	price?: number;
	quality?: string;
	type: string;
}) {
	legacyCounter += 1;
	return await StoreItemModel.create({
		function: "",
		legacyId: legacyCounter,
		price: 0,
		quality: "Rare",
		...fields,
	});
}

async function give(
	steamId: string,
	itemId: Oid,
	opts: { favourite?: boolean } = {}
) {
	const p = await profileOf(steamId);
	const row = await InventoryItemModel.create({
		favourite: opts.favourite ?? false,
		itemId,
		steamId,
		userId: p?.userId,
	});
	return String(row._id);
}

/** Emit one event and flush; returns the event's result. */
async function run(
	sim: SimServer,
	type: string,
	steamId: string,
	payload: Record<string, unknown>,
	options: { immediate?: boolean; occurredAt?: number } = {}
): Promise<EventResult | undefined> {
	const row = sim.emit(type, steamId, payload, options);
	const { results } = await sim.flush();
	return results.get(sim.eventId(row.seq));
}

function resultsOf(
	sim: SimServer,
	responses: { body: { results: EventResult[] } | null }[],
	seq: number
) {
	const id = sim.eventId(seq);
	return responses.map((r) => r.body?.results.find((x) => x.id === id));
}

interface Snap {
	body: Record<string, unknown> | null;
}

const sectionOf = (snap: Snap, name: string): unknown =>
	(snap.body?.sections as Record<string, unknown> | undefined)?.[name];

const flatOf = (snap: Snap, name: string) =>
	(snap.body?.flat as Record<string, Record<string, string>> | undefined)?.[
		name
	];

async function get(sim: SimServer, path: string) {
	const res = await sim.request("GET", path);
	const text = await res.text();
	return {
		body: text ? (JSON.parse(text) as Record<string, unknown>) : null,
		status: res.status,
	};
}

/* --------------------------------- contract -------------------------------- */

describe("contract", () => {
	test("every LOADOUT_SLOTS entry maps onto an inventory loadout slot of the same category", () => {
		for (const spec of Object.values(LOADOUT_SLOTS)) {
			expect(LOADOUT_SLOT_BY_ID.get(spec.id)?.category).toBe(spec.category);
		}
		expect(Object.keys(LOADOUT_SLOTS)).toHaveLength(LOADOUT_SLOT_BY_ID.size);
	});
});

/* ----------------------------------- sell ---------------------------------- */

describe("items.sell", () => {
	test("pays 60 % through the reward kernel once under duplicate, concurrent and lost-response delivery", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A);
		const item = await storeItem({ name: "Hat", price: 1000, type: "Passive" });
		const inv = await give(A, item._id);

		const row = sim.emit(
			"items.sell",
			A,
			{ inventoryId: inv },
			{ immediate: true }
		);
		const lost = await sim.flush({ dropResponse: true });
		expect(resultsOf(sim, lost.responses, row.seq)[0]?.status).toBe("applied");
		const { responses } = await sim.flush({ concurrent: 3 });
		const statuses = resultsOf(sim, responses, row.seq).map((r) => r?.status);
		expect(statuses.every((s) => s === "duplicate")).toBe(true);
		const [first] = resultsOf(sim, lost.responses, row.seq);
		expect(first?.result).toMatchObject({
			balanceCents: 600,
			inventoryId: inv,
			name: "Hat",
			payoutCents: 600,
		});
		expect(lost.responses[0]?.body?.hot[A]).toMatchObject({
			"wallet.credits": "600",
		});

		const p = await profileOf(A);
		expect(p?.credits).toBe(600);
		const ledger = await LedgerEntryModel.find({ userId: p?.userId }).lean();
		expect(ledger).toHaveLength(1);
		expect(ledger[0]?.refType).toBe("GameEvent");
		expect(ledger[0]?.reason).toBe("game:items.sell");
		expect(await InventoryItemModel.countDocuments({ _id: inv })).toBe(0);
	});

	test("same row sold twice in one batch: the second is rejected and nothing is paid twice", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A);
		const item = await storeItem({ name: "Hat", price: 1000, type: "Passive" });
		const inv = await give(A, item._id);
		const one = sim.emit("items.sell", A, { inventoryId: inv });
		const two = sim.emit("items.sell", A, { inventoryId: inv });
		const { results } = await sim.flush();
		expect(results.get(sim.eventId(one.seq))?.status).toBe("applied");
		expect(results.get(sim.eventId(two.seq))).toMatchObject({
			code: "ITEM_NOT_FOUND",
			status: "rejected",
		});
		expect((await profileOf(A))?.credits).toBe(600);
	});

	test("a shop-bought row pays at most 60 % of what was paid and leaves the loadout", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A);
		const item = await storeItem({ name: "Hat", price: 1000, type: "Trail" });
		const inv = await give(A, item._id);
		await InventoryItemModel.updateOne(
			{ _id: inv },
			{ $set: { paidPrice: 500 } }
		);
		const userId = (await profileOf(A))?.userId;
		await LoadoutSlotModel.create({
			itemId: item._id,
			preset: 2,
			slot: 16,
			steamId: A,
			userId,
		});
		expect(await run(sim, "items.sell", A, { inventoryId: inv })).toMatchObject(
			{ result: { payoutCents: 300 }, status: "applied" }
		);
		expect((await profileOf(A))?.credits).toBe(300);
		expect(await LoadoutSlotModel.countDocuments({ userId })).toBe(0);
	});

	test("business rules come out as rejected codes and do not block the next event", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A, B);
		const hat = await storeItem({ name: "Hat", price: 1000, type: "Passive" });
		const pricey = await storeItem({
			name: "Gold",
			price: 600_000,
			type: "Passive",
		});
		const gift = await storeItem({
			function: "Item_Gift1",
			name: "Gift",
			price: 500,
			type: "Miscellaneous",
		});
		const fav = await give(A, hat._id, { favourite: true });
		const big = await give(A, pricey._id);
		const g = await give(A, gift._id);
		const other = await give(B, hat._id);
		const plain = await give(A, hat._id);

		expect(await run(sim, "items.sell", A, { inventoryId: fav })).toMatchObject(
			{
				code: "FAVOURITE",
				status: "rejected",
			}
		);
		expect(await run(sim, "items.sell", A, { inventoryId: big })).toMatchObject(
			{
				code: "NOT_SELLABLE",
			}
		);
		expect(await run(sim, "items.sell", A, { inventoryId: g })).toMatchObject({
			code: "NOT_SELLABLE",
		});
		expect(
			await run(sim, "items.sell", A, { inventoryId: other })
		).toMatchObject({
			code: "ITEM_NOT_FOUND",
		});
		expect(
			await run(sim, "items.sell", A, {
				expectedPayoutCents: 500,
				inventoryId: plain,
			})
		).toMatchObject({ code: "PRICE_CHANGED" });
		expect(
			await run(sim, "items.sell", A, {
				expectedPayoutCents: 900_000,
				inventoryId: plain,
			})
		).toMatchObject({ code: "IMPLAUSIBLE", status: "rejected" });
		expect(
			await run(sim, "items.sell", A, {
				expectedPayoutCents: 600,
				inventoryId: plain,
			})
		).toMatchObject({ status: "applied" });
		expect((await profileOf(A))?.credits).toBe(600);
		expect(await InventoryItemModel.countDocuments({ _id: other })).toBe(1);
	});

	test("community servers may not sell (value class)", async () => {
		const sim = await createSimServer(app, { trust: "community" });
		await joined(sim, A);
		const hat = await storeItem({ name: "Hat", price: 1000, type: "Passive" });
		const inv = await give(A, hat._id);
		expect(await run(sim, "items.sell", A, { inventoryId: inv })).toMatchObject(
			{
				code: "FORBIDDEN_TYPE",
				status: "rejected",
			}
		);
	});
});

/* ------------------------------ delete / favourite ------------------------- */

describe("items.delete and items.favourite", () => {
	test("delete removes an unfavourited row once; favourites are protected", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A);
		const hat = await storeItem({ name: "Hat", type: "Passive" });
		const inv = await give(A, hat._id);
		const fav = await give(A, hat._id, { favourite: true });

		const row = sim.emit("items.delete", A, { inventoryId: inv });
		const { responses } = await sim.flush({ duplicate: true });
		const [first, second] = resultsOf(sim, responses, row.seq);
		expect(first?.status).toBe("applied");
		expect(second?.status).toBe("duplicate");
		expect(second?.result).toEqual(first?.result as never);
		expect(first?.result).toMatchObject({ inventoryId: inv, name: "Hat" });
		expect(await InventoryItemModel.countDocuments({ _id: inv })).toBe(0);
		expect(
			await run(sim, "items.delete", A, { inventoryId: fav })
		).toMatchObject({
			code: "FAVOURITE",
			status: "rejected",
		});
		expect(
			await run(sim, "items.delete", A, { inventoryId: inv })
		).toMatchObject({
			code: "ITEM_NOT_FOUND",
		});
	});

	test("favourite one row or every copy; concurrent delivery applies once", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A);
		const hat = await storeItem({ name: "Hat", type: "Passive" });
		const one = await give(A, hat._id);
		await give(A, hat._id);
		await give(A, hat._id);

		const row = sim.emit("items.favourite", A, {
			favourite: true,
			inventoryId: one,
		});
		const { responses } = await sim.flush({ concurrent: 3 });
		const statuses = resultsOf(sim, responses, row.seq).map((r) => r?.status);
		expect(statuses.filter((s) => s === "applied")).toHaveLength(1);
		expect(
			await InventoryItemModel.countDocuments({
				favourite: true,
				itemId: hat._id,
			})
		).toBe(1);

		expect(
			await run(sim, "items.favourite", A, {
				allCopies: true,
				favourite: true,
				inventoryId: one,
			})
		).toMatchObject({ result: { favourite: true }, status: "applied" });
		expect(
			await InventoryItemModel.countDocuments({
				favourite: true,
				itemId: hat._id,
			})
		).toBe(3);
		expect(
			await run(sim, "items.favourite", A, {
				favourite: false,
				inventoryId: "0123456789abcdef01234567",
			})
		).toMatchObject({ code: "ITEM_NOT_FOUND", status: "rejected" });
	});
});

/* ---------------------------------- loadout -------------------------------- */

describe("loadout events", () => {
	test("equip uses the item's own slot, an explicit slot, and rejects a wrong slot", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A);
		const trail = await storeItem({
			function: "materials/trail.vmt",
			loadoutSlot: 16,
			name: "Fire Trail",
			type: "Trail",
		});
		const emote = await storeItem({
			function: "smile",
			name: "Smile",
			type: "Emote",
		});
		const t = await give(A, trail._id);
		const e = await give(A, emote._id);

		expect(await run(sim, "items.equip", A, { inventoryId: t })).toMatchObject({
			result: {
				function: "materials/trail.vmt",
				preset: 0,
				random: false,
				slot: "trail",
			},
			status: "applied",
		});
		expect(
			await run(sim, "items.equip", A, { inventoryId: e, slot: "spray3" })
		).toMatchObject({ result: { slot: "spray3" }, status: "applied" });
		expect(await run(sim, "items.equip", A, { inventoryId: e })).toMatchObject({
			result: { slot: "emote1" },
		});
		expect(
			await run(sim, "items.equip", A, { inventoryId: t, slot: "emote2" })
		).toMatchObject({ code: "WRONG_SLOT", status: "rejected" });
		expect(
			await run(sim, "items.equip", A, { inventoryId: e, slot: "nope" })
		).toMatchObject({ code: "INVALID_PAYLOAD", status: "rejected" });

		const snap = await sim.snapshot(A, { sections: ["loadout"] });
		const loadout = LoadoutSectionSchema.parse(sectionOf(snap, "loadout"));
		expect(Object.keys(loadout.slots)).toEqual(["trail", "emote1", "spray3"]);
		expect(flatOf(snap, "loadout")?.["loadout.slots.trail.function"]).toBe(
			"materials/trail.vmt"
		);
	});

	test("random slots are rolled from favourites, persisted, deterministic and re-rolled only by events", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A);
		const items = await Promise.all(
			["One", "Two", "Three", "Four"].map((name) =>
				storeItem({ function: name.toLowerCase(), name, type: "Emote" })
			)
		);
		for (const item of items) {
			// biome-ignore lint/performance/noAwaitInLoops: fixture order matters
			await give(A, item._id, { favourite: true });
		}
		await give(A, (await storeItem({ name: "Other", type: "Trail" }))._id, {
			favourite: true,
		});

		const equip = await run(sim, "items.equip", A, {
			random: true,
			slot: "emote4",
		});
		expect(equip?.status).toBe("applied");
		const rolled =
			(equip?.result as { itemRef: string } | undefined)?.itemRef ?? "";
		expect(items.map((i) => String(i.legacyId))).toContain(rolled);

		const first = await sim.snapshot(A, { sections: ["loadout"] });
		const again = await sim.snapshot(A, { sections: ["loadout"] });
		expect(first.etag).toBeTruthy();
		expect(again.etag).toBe(first.etag);
		const section = LoadoutSectionSchema.parse(sectionOf(first, "loadout"));
		expect(section.slots.emote4).toMatchObject({
			itemRef: rolled,
			random: true,
		});

		const reroll = sim.emit("items.loadout.reroll", A, {});
		const { responses } = await sim.flush({ duplicate: true });
		const [r1, r2] = resultsOf(sim, responses, reroll.seq);
		expect(r1?.status).toBe("applied");
		expect(r2?.status).toBe("duplicate");
		const roll = await GameLoadoutRollModel.findOne({
			slot: "0:emote4",
		}).lean();
		expect(roll?.eventId).toBe(sim.eventId(reroll.seq));
		expect(
			(r1?.result as { rolled: Record<string, string> } | undefined)?.rolled
				.emote4
		).toBe(roll?.itemRef);

		// The rolled row is unfavourited: the section shows an unresolved random slot
		// (no stale item) until the next roll.
		await InventoryItemModel.updateMany({}, { $set: { favourite: false } });
		const stale = await sim.snapshot(A, { sections: ["loadout"] });
		expect(
			LoadoutSectionSchema.parse(sectionOf(stale, "loadout")).slots.emote4
		).toMatchObject({ itemRef: "", random: true });
		expect(await run(sim, "items.loadout.reroll", A, {})).toMatchObject({
			result: { rolled: { emote4: "" } },
		});
	});

	test("unequip, unequip all and preset switch (last write wins)", async () => {
		const sim = await createSimServer(app);
		sim.connect(A, "Player", sim.now() - 120);
		await sim.flush();
		const dye = await storeItem({
			function: "FF0000",
			name: "Red",
			type: "Chat Dye",
		});
		const d = await give(A, dye._id);
		await run(sim, "items.equip", A, { inventoryId: d });
		await run(sim, "items.equip", A, { inventoryId: d, preset: 2 });
		expect(await LoadoutSlotModel.countDocuments({})).toBe(2);

		expect(
			await run(sim, "items.unequip", A, { slot: "chatdye" })
		).toMatchObject({
			result: { preset: 0, slot: "chatdye" },
			status: "applied",
		});
		expect(await LoadoutSlotModel.countDocuments({ preset: 0 })).toBe(0);
		expect(await run(sim, "items.unequipAll", A, { preset: 2 })).toMatchObject({
			result: { cleared: 1, preset: 2 },
		});

		const now = sim.now();
		expect(
			await run(sim, "items.preset.set", A, { preset: 3 }, { occurredAt: now })
		).toMatchObject({ result: { applied: true, preset: 3 } });
		// An older replayed switch does not override the newer one.
		expect(
			await run(
				sim,
				"items.preset.set",
				A,
				{ preset: 5 },
				{ occurredAt: now - 30 }
			)
		).toMatchObject({ result: { applied: false, preset: 5 } });
		const p = await profileOf(A);
		expect(p?.gameSettings?.loadoutPreset).toBe(3);
		const snap = await sim.snapshot(A, { sections: ["loadout", "settings"] });
		expect(
			(sectionOf(snap, "loadout") as { preset: number } | undefined)?.preset
		).toBe(3);
		// Events now default to the active preset.
		await run(sim, "items.equip", A, { inventoryId: d });
		expect(await LoadoutSlotModel.countDocuments({ preset: 3 })).toBe(1);
	});
});

/* -------------------------------- trade link -------------------------------- */

describe("items.tradeLink", () => {
	test("returns the partner's links once; needs an official server and a present partner", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A, B);
		await ProfileModel.updateOne(
			{ steamId: B },
			{
				$set: {
					tradeUrl:
						"https://steamcommunity.com/tradeoffer/new/?partner=123&token=abcDEF12",
				},
			}
		);
		const row = sim.emit(
			"items.tradeLink",
			A,
			{ partnerSteamId: B },
			{ immediate: true }
		);
		const { responses } = await sim.flush({ concurrent: 2 });
		const results = resultsOf(sim, responses, row.seq);
		const applied = results.find((r) => r?.status === "applied");
		expect(results.filter((r) => r?.status === "applied")).toHaveLength(1);
		const link = applied?.result as { steamUrl: string; titanUrl: string };
		const pb = await ProfileModel.findOne({ steamId: B })
			.select("+secretKey")
			.lean<{
				secretKey: string;
				userId: Oid;
			}>();
		expect(link.titanUrl).toBe(
			`http://localhost:3001/trading/new?partner=${pb?.userId}&secret=${pb?.secretKey}`
		);
		expect(link.steamUrl).toContain("token=abcDEF12");

		expect(
			await run(sim, "items.tradeLink", A, { partnerSteamId: A })
		).toMatchObject({
			code: "SELF",
			status: "rejected",
		});
		// A partner who is not on this server is refused (presence of referenced players).
		const away = await run(sim, "items.tradeLink", A, { partnerSteamId: C });
		expect(["rejected", "retry"]).toContain(away?.status as string);
		expect(away?.code).toBe("NOT_PRESENT");

		// The players left the official server (a community server may not
		// supersede a live official session).
		sim.disconnect(A);
		sim.disconnect(B);
		await sim.flush();
		const community = await createSimServer(app, { trust: "community" });
		await joined(community, A, B);
		expect(
			await run(community, "items.tradeLink", A, { partnerSteamId: B })
		).toMatchObject({ code: "FORBIDDEN_TYPE", status: "rejected" });
	});
});

/* --------------------------- sections and reads ----------------------------- */

describe("sections and read endpoints", () => {
	test("inventory section: counts, consumables, perks and private visibility", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A);
		const spoiler = await storeItem({
			legacyId: 142,
			name: "Spoiler",
			type: "Passive",
		});
		const pot = await storeItem({ name: "Potion", type: "Consumable" });
		await give(A, spoiler._id);
		await give(A, pot._id);
		await give(A, pot._id);
		await ProfileModel.updateOne({ steamId: A }, { $set: { maxSlots: 50 } });

		const snap = await sim.snapshot(A, { sections: ["inventory"] });
		const inv = InventorySectionSchema.parse(sectionOf(snap, "inventory"));
		expect(inv).toEqual({
			byType: { Consumable: 2, Passive: 1 },
			consumables: { [String(pot.legacyId)]: 2 },
			maxSlots: 50,
			perks: { spoiler: true },
			hasSteamTradeUrl: false,
			used: 3,
		});
		const again = await sim.snapshot(A, { sections: ["inventory"] });
		expect(again.etag).toBe(snap.etag);

		const elsewhere = await createSimServer(app);
		const hidden = await elsewhere.snapshot(A);
		const hiddenSections = hidden.body?.sections as Record<string, unknown>;
		expect(Object.keys(hiddenSections)).toContain("loadout");
		expect(hiddenSections.inventory).toEqual({ error: "NOT_PRESENT" });
		expect((await get(elsewhere, `/players/${A}/inventory`)).status).toBe(403);
	});

	test("GET inventory: grouped, filtered, paged, equipped flag; detail and item definition", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A);
		const dye = await storeItem({
			function: "00FF00",
			name: "#00FF00Green Dye",
			type: "Chat Dye",
		});
		const chest = await storeItem({
			function: "Chest",
			name: "Box",
			price: 200,
			quality: "Common",
			type: "Miscellaneous",
		});
		const d1 = await give(A, dye._id);
		await give(A, dye._id);
		await give(A, chest._id);
		await run(sim, "items.equip", A, { inventoryId: d1 });

		const all = await get(sim, `/players/${A}/inventory`);
		expect(all.status).toBe(200);
		const page = InventoryPageSchema.parse(all.body);
		expect(page.total).toBe(2);
		expect(page.items.map((i) => [i.type, i.count, i.equipped])).toEqual([
			["Chat Dye", 2, true],
			["Miscellaneous", 1, false],
		]);
		expect(page.items[0]?.inventoryId).toBe(d1);

		const chests = InventoryPageSchema.parse(
			(await get(sim, `/players/${A}/inventory?kind=chest`)).body
		);
		expect(chests.items.map((i) => i.name)).toEqual(["Box"]);
		const search = InventoryPageSchema.parse(
			(await get(sim, `/players/${A}/inventory?q=green`)).body
		);
		expect(search.items.map((i) => i.type)).toEqual(["Chat Dye"]);
		const injection = InventoryPageSchema.parse(
			(await get(sim, `/players/${A}/inventory?q=${encodeURIComponent(".*")}`))
				.body
		);
		expect(injection.total).toBe(0);
		const rarity = InventoryPageSchema.parse(
			(await get(sim, `/players/${A}/inventory?rarity=Common`)).body
		);
		expect(rarity.items.map((i) => i.name)).toEqual(["Box"]);
		const byRef = InventoryPageSchema.parse(
			(await get(sim, `/players/${A}/inventory?itemId=${chest.legacyId}`)).body
		);
		expect(byRef.items).toHaveLength(1);
		const paged = InventoryPageSchema.parse(
			(await get(sim, `/players/${A}/inventory?limit=1&page=2`)).body
		);
		expect(paged).toMatchObject({ page: 2, pages: 2, total: 2 });

		const detail = InventoryItemDetailSchema.parse(
			(await get(sim, `/players/${A}/inventory/${d1}`)).body
		);
		expect(detail).toMatchObject({
			count: 2,
			equipSlots: ["chatdye"],
			equippedSlots: ["chatdye"],
			sellable: false,
		});
		expect(
			(await get(sim, `/players/${A}/inventory/0123456789abcdef01234567`))
				.status
		).toBe(404);

		const def = ItemDefSchema.parse(
			(await get(sim, `/items/${chest.legacyId}`)).body
		);
		expect(def).toMatchObject({
			name: "Box",
			priceCents: 200,
			type: "Miscellaneous",
		});
		expect((await get(sim, "/items/99999999")).status).toBe(404);
	});

	test("no GameEvent is left behind by a rejected sell (exactly-once audit)", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A);
		const hat = await storeItem({ name: "Hat", price: 1000, type: "Passive" });
		const fav = await give(A, hat._id, { favourite: true });
		const row = sim.emit("items.sell", A, { inventoryId: fav });
		await sim.flush({ duplicate: true });
		const stored = await GameEventModel.find({ seq: row.seq }).lean();
		expect(stored).toHaveLength(1);
		expect(stored[0]?.status).toBe("rejected");
		expect(await LedgerEntryModel.countDocuments({})).toBe(0);
	});
});
