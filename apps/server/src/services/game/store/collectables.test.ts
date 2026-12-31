// Collectable tiers (#821): Titanium, Holy, Divine, Grand and crafted Sacred
// copies are kept, traded, shown and worn, never used. Pinned here: the game
// `store.consume` / `store.use` refuse them without taking the unit, a
// consumable slot refuses them, "Random Item" never rolls one, a Titanium
// grant refuses a usable base and a Chemistry Set never names one. The pure
// rule (`isCollectableTier`, `isUsableItem`) is pinned to `kindOfUse`.
//
// Run: bun test src/services/game/store/collectables.test.ts
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import { GameLoadoutRollModel, InventoryItemModel, mongoose } from "@hype/db";
import {
	CONSUMABLE_FUNCTIONS,
	FRAGMENT_ROLLS,
	InventorySectionSchema,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { isAllowedTarget } from "../../chemistry/targets";
import {
	equipItem,
	grantTitanium,
	isCollectableTier,
	isUsableItem,
	poolFor,
	SEASONAL_CHESTS,
} from "../../inventory";
import { randomizeAndRoll } from "../items/web-picks";
import { setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import {
	A,
	give,
	join,
	only,
	owned,
	resetStore,
	STORE_MODELS,
	seedItems,
} from "./test-kit";
import { kindOfUse } from "./use";

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([...STORE_MODELS, "GameLoadoutRoll"]);
}, 120_000);

beforeEach(resetStore);

const TITANIUM_NUKE = 5101;
const HOLY_CRATE = 5102;
const TITANIUM_TRAIL = 5103;
const RARE_TRAIL = 5104;
const RARE_NUKE = 5105;

/** Trail slot (legacy loadout id 16) and the first consumable slot (1). */
const TRAIL_SLOT = 16;
const CONSUMABLE_SLOT = 1;

async function seed() {
	return await seedItems([
		{
			function: "Item_Nuke",
			legacyId: TITANIUM_NUKE,
			name: "Nuke",
			quality: "Titanium",
			type: "Consumable",
		},
		{
			function: "Chest",
			legacyId: HOLY_CRATE,
			name: "Crate",
			quality: "Holy",
			type: "Chest",
		},
		{
			function: "materials/trail.vmt",
			legacyId: TITANIUM_TRAIL,
			name: "Fire Trail",
			quality: "Titanium",
			type: "Trail",
		},
		{
			function: "materials/trail2.vmt",
			legacyId: RARE_TRAIL,
			name: "Ice Trail",
			quality: "Rare",
			type: "Trail",
		},
		{
			function: "Item_Nuke",
			legacyId: RARE_NUKE,
			name: "Nuke Base",
			quality: "Rare",
			type: "Consumable",
		},
	]);
}

async function player(sim: SimServer) {
	const userId = await join(sim, A);
	if (!userId) {
		throw new Error("profile missing");
	}
	return { steamId: A, userId };
}

/** The error a promise rejects with (null when it resolves). */
const failure = (p: Promise<unknown>) =>
	p.then(
		() => null,
		(e: unknown) => e
	);
const codeOf = (error: unknown) => (error as { code?: string }).code;

const trailRoll = async () =>
	(await GameLoadoutRollModel.findOne({ slot: "0:trail" }).lean())?.itemRef;

describe("collectables are never used (game)", () => {
	test("store.consume refuses a Titanium consumable", async () => {
		const ids = await seed();
		const sim = await createSimServer(app);
		await player(sim);
		await give(A, ids.get(TITANIUM_NUKE), 1);
		const row = sim.emit(
			"store.consume",
			A,
			{ itemRef: String(TITANIUM_NUKE), slot: 2 },
			{ immediate: true }
		);
		const { results } = await sim.flush();
		expect(only(results, sim, row.seq).code).toBe("COLLECTABLE");
		expect(await owned(A, ids.get(TITANIUM_NUKE))).toBe(1);

		// The plugin is never offered it: the inventory section skips it.
		const snap = await sim.snapshot(A, { sections: ["inventory"] });
		const sections = snap.body?.sections as Record<string, unknown>;
		const inv = InventorySectionSchema.parse(sections.inventory);
		expect(inv.consumables).toEqual({});
	});

	test("store.use refuses a Holy chest and keeps it", async () => {
		const ids = await seed();
		const sim = await createSimServer(app);
		await player(sim);
		const [crate] = await give(A, ids.get(HOLY_CRATE), 1);
		const row = sim.emit(
			"store.use",
			A,
			{ inventoryId: crate },
			{ immediate: true }
		);
		const { results } = await sim.flush();
		expect(only(results, sim, row.seq).code).toBe("COLLECTABLE");
		expect(await owned(A, ids.get(HOLY_CRATE))).toBe(1);
	});
});

describe("equip", () => {
	test("consumable slot refuses it, cosmetic slot wears it", async () => {
		const ids = await seed();
		const sim = await createSimServer(app);
		const owner = await player(sim);
		const [nuke] = await give(A, ids.get(TITANIUM_NUKE), 1);
		const [trail] = await give(A, ids.get(TITANIUM_TRAIL), 1);
		const err = await failure(equipItem(owner, nuke ?? "", 0, CONSUMABLE_SLOT));
		expect(codeOf(err)).toBe("COLLECTABLE");
		const worn = await equipItem(owner, trail ?? "", 0, TRAIL_SLOT);
		expect(worn.item.quality).toBe("Titanium");
	});
});

describe("Random Item never rolls a collectable", () => {
	test("only ordinary favourites are rolled", async () => {
		const ids = await seed();
		const sim = await createSimServer(app);
		const owner = await player(sim);
		const favourites = () =>
			InventoryItemModel.updateMany(
				{ userId: owner.userId },
				{ $set: { favourite: true } }
			);
		await give(A, ids.get(TITANIUM_TRAIL), 1);
		await favourites();
		await randomizeAndRoll(owner, 0, TRAIL_SLOT);
		expect(await trailRoll()).toBe("");

		await give(A, ids.get(RARE_TRAIL), 1);
		await favourites();
		await randomizeAndRoll(owner, 0, TRAIL_SLOT);
		expect(await trailRoll()).toBe(String(RARE_TRAIL));
	});

	test("the website pool size counts the same rows", () => {
		const row = (quality: string, parentId: unknown = null) => ({
			inventoryId: new mongoose.Types.ObjectId(),
			item: {
				_id: new mongoose.Types.ObjectId(),
				name: "Trail",
				parentId,
				quality,
				type: "Trail",
			},
		});
		const crafted = row("Sacred", new mongoose.Types.ObjectId());
		const pool = [row("Rare"), row("Titanium"), row("Holy"), crafted];
		const kept = poolFor(pool, "Trail").map((r) => r.item.quality);
		expect(kept).toEqual(["Rare"]);
		// A standalone Sacred item is an ordinary one.
		expect(poolFor([row("Sacred")], "Trail")).toHaveLength(1);
	});
});

describe("collectable copies of usable items are never made", () => {
	test("a Titanium grant refuses a consumable base", async () => {
		const ids = await seed();
		const sim = await createSimServer(app);
		const owner = await player(sim);
		const staff = {
			name: "Staff",
			steamId: "76561198000000009",
			userId: new mongoose.Types.ObjectId(),
		};
		const base = String(ids.get(RARE_NUKE));
		const err = await failure(grantTitanium(staff, owner, base));
		expect(codeOf(err)).toBe("USABLE_ITEM");
	});

	test("a Chemistry Set never names a usable item", () => {
		const base = { function: "", name: "Charm", quality: "Rare" };
		const misc = { ...base, function: "Item_QuestAlter", type: "Misc" };
		expect(isAllowedTarget({ ...base, type: "Badge" })).toBe(true);
		expect(isAllowedTarget({ ...base, type: "Consumable" })).toBe(false);
		expect(isAllowedTarget(misc)).toBe(false);
	});
});

describe("the rule", () => {
	test("collectable tiers", () => {
		for (const quality of ["Titanium", "Holy", "Divine", "Grand"]) {
			expect(isCollectableTier({ quality })).toBe(true);
		}
		const crafted = { parentId: "x", quality: "Sacred" };
		expect(isCollectableTier(crafted)).toBe(true);
		expect(isCollectableTier({ quality: "Sacred" })).toBe(false);
		for (const quality of ["Common", "Mythic", "Corrupted", "Lost", "Iconic"]) {
			expect(isCollectableTier({ quality })).toBe(false);
		}
	});

	test("every function a use path accepts is a usable item", () => {
		const used = [
			"Chest",
			...Object.keys(SEASONAL_CHESTS),
			"Chest_TimeCapsule",
			...Object.keys(FRAGMENT_ROLLS),
			"Item_BackpackExpander",
			"Item_Refund",
			"Item_Mystery",
			"Item_QuestAlter",
			"Item_Gift25",
			"Item_GiftPlus",
			"Item_EXPPack500",
			"Item_CheatCode_god",
		];
		for (const fn of used) {
			expect(kindOfUse(fn)).not.toBeNull();
			expect(isUsableItem({ function: fn })).toBe(true);
		}
		for (const fn of CONSUMABLE_FUNCTIONS) {
			expect(isUsableItem({ function: fn })).toBe(true);
		}
		const trail = { function: "materials/trail.vmt", type: "Trail" };
		expect(isUsableItem({ type: "Consumable" })).toBe(true);
		expect(isUsableItem(trail)).toBe(false);
	});
});
