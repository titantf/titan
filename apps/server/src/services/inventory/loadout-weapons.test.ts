// Weapons in the titan loadout (#1349): a custom weapon copy picked per
// preset and class slot, what the game server reads for the active preset,
// and the player's own TF2 weapon again once the copy is gone.
// Runs against the shared test database (src/testing/db.ts).
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/services/inventory/loadout-weapons.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import { weaponSlotId } from "@hype/contracts/weapon-loadout";
import {
	InventoryItemModel,
	LoadoutSlotModel,
	mongoose,
	StoreItemModel,
	UserModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
	SERVER_TEST_SCOPE,
	testDatabaseName,
} from "../../testing/db";
import type { Owner } from "./items";
import { clearPreset, pruneLoadout } from "./loadout";
import { gameWeapons, getWeaponLoadout, setWeapon } from "./loadout-weapons";
import { grantItems } from "./testing";

const HEAVY = 6;
const PRIMARY = 0;
const MELEE = 2;

let owner: Owner & { userId: mongoose.Types.ObjectId };
let seq = 0;

/** A kept weapon copy for the owner: Heavy primary unless told otherwise. */
async function keptWeapon(
	title: string,
	{
		classType = HEAVY,
		itemId,
		slot = PRIMARY,
		...rest
	}: {
		classType?: number;
		durability?: number;
		/** Another copy of this definition instead of a new one. */
		itemId?: string;
		scale?: number;
		slot?: number;
		source?: string;
	} = {}
): Promise<string> {
	seq += 1;
	const def =
		itemId ??
		(
			await StoreItemModel.create({
				legacyId: 95_000 + seq,
				name: title,
				price: 0,
				quality: "Epic",
				type: "Custom Weapon",
			})
		)._id;
	const [inventoryId] = await grantItems(owner, def);
	await InventoryItemModel.updateOne(
		{ _id: inventoryId },
		{
			$set: {
				weapon: {
					attrs: [{ id: 2, value: 1.5 }],
					classType,
					defindex: 15,
					entityClass: "tf_weapon_minigun",
					slot,
					source: "giant",
					title,
					...rest,
				},
			},
		}
	);
	return String(inventoryId);
}

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	if (mongoose.connection.name !== testDatabaseName(SERVER_TEST_SCOPE)) {
		throw new Error(`Refusing to run against ${mongoose.connection.name}`);
	}
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

beforeEach(async () => {
	await Promise.all([
		StoreItemModel.deleteMany({}),
		InventoryItemModel.deleteMany({}),
		LoadoutSlotModel.deleteMany({}),
		UserModel.deleteMany({}),
	]);
	seq += 1;
	const steamId = `7656119${String(8_200_000_000 + seq).padStart(10, "0")}`;
	const user = await UserModel.create({
		email: `${steamId}@steam.invalid`,
		name: "Brass Beast",
		steamId,
	});
	owner = { steamId, userId: user._id as mongoose.Types.ObjectId };
});

describe("loadout weapons", () => {
	test("a picked copy is the preset's weapon in that class slot only", async () => {
		const minigun = await keptWeapon("Giant Heavy's Minigun");
		await setWeapon(owner, 2, HEAVY, PRIMARY, minigun);

		const loadout = await getWeaponLoadout(owner.userId);
		expect(loadout.copies.map((c) => c.inventoryId)).toEqual([minigun]);
		expect(loadout.copies[0]).toMatchObject({
			attrs: [{ id: 2, value: 1.5 }],
			source: "giant",
			wear: { left: 900, max: 900, name: "Factory New", percent: 100 },
		});
		expect(loadout.presets[2]?.picks).toEqual([
			{ classType: HEAVY, inventoryId: minigun, slot: PRIMARY },
		]);
		expect(loadout.presets[0]?.picks).toEqual([]);

		const row = await LoadoutSlotModel.findOne({ preset: 2 }).lean();
		expect(row?.slot).toBe(weaponSlotId(HEAVY, PRIMARY));

		const game = await gameWeapons(owner.userId, 2);
		expect(game).toEqual([
			{
				attrs: [{ id: 2, value: 1.5 }],
				classType: HEAVY,
				defindex: 15,
				durability: 900,
				entityClass: "tf_weapon_minigun",
				inventoryId: minigun,
				maxDurability: 900,
				quality: "Epic",
				scale: 1,
				slot: PRIMARY,
				source: "giant",
				title: "Giant Heavy's Minigun",
			},
		]);
		expect(await gameWeapons(owner.userId, 0)).toEqual([]);
	});

	test("null goes back to the player's own TF2 weapon", async () => {
		const minigun = await keptWeapon("Giant Heavy's Minigun");
		await setWeapon(owner, 0, HEAVY, PRIMARY, minigun);
		expect(await setWeapon(owner, 0, HEAVY, PRIMARY, null)).toEqual({
			pick: null,
		});
		expect(await gameWeapons(owner.userId, 0)).toEqual([]);
	});

	test("a weapon only goes in its own class and slot", async () => {
		const minigun = await keptWeapon("Giant Heavy's Minigun");
		await expect(setWeapon(owner, 0, HEAVY, MELEE, minigun)).rejects.toThrow(
			"Heavy Primary"
		);
		await expect(setWeapon(owner, 0, 3, PRIMARY, minigun)).rejects.toThrow(
			"Heavy Primary"
		);
	});

	test("another player's copy cannot be picked", async () => {
		const minigun = await keptWeapon("Giant Heavy's Minigun");
		const other = {
			steamId: "76561198000000001",
			userId: new mongoose.Types.ObjectId(),
		};
		await expect(setWeapon(other, 0, HEAVY, PRIMARY, minigun)).rejects.toThrow(
			"You do not own this item"
		);
	});

	test("the game reads a copy's wear and size", async () => {
		const worn = await keptWeapon("Giant Heavy's Minigun", {
			durability: 90,
			scale: 1.75,
		});
		await setWeapon(owner, 0, HEAVY, PRIMARY, worn);
		expect(await gameWeapons(owner.userId, 0)).toMatchObject([
			{ durability: 90, maxDurability: 900, scale: 1.75 },
		]);
	});

	test("a Legend's weapon never wears: no wear, 0 of 0 in game", async () => {
		const legend = await keptWeapon("The Larper's Minigun", {
			source: "legend",
		});
		await setWeapon(owner, 0, HEAVY, PRIMARY, legend);
		expect((await getWeaponLoadout(owner.userId)).copies[0]?.wear).toBeNull();
		expect(await gameWeapons(owner.userId, 0)).toMatchObject([
			{ durability: 0, maxDurability: 0, source: "legend" },
		]);
	});

	test("a wrapped copy cannot be picked and is not given in game", async () => {
		const minigun = await keptWeapon("Giant Heavy's Minigun");
		await setWeapon(owner, 0, HEAVY, PRIMARY, minigun);
		await InventoryItemModel.updateOne(
			{ _id: minigun },
			{ $set: { wrap: { at: new Date(), by: owner.userId } } }
		);
		expect(await gameWeapons(owner.userId, 0)).toEqual([]);
		await expect(
			setWeapon(owner, 1, HEAVY, PRIMARY, minigun)
		).rejects.toMatchObject({ code: "ITEM_WRAPPED" });
	});

	test("clearing a preset takes its weapon picks away, no other preset's", async () => {
		const minigun = await keptWeapon("Giant Heavy's Minigun");
		await setWeapon(owner, 0, HEAVY, PRIMARY, minigun);
		await setWeapon(owner, 1, HEAVY, PRIMARY, minigun);
		expect(await clearPreset(owner, 0)).toEqual({ cleared: 1 });
		const { presets } = await getWeaponLoadout(owner.userId);
		expect(presets[0]?.picks).toEqual([]);
		expect(presets[1]?.picks).toHaveLength(1);
	});

	test("a gone copy is the TF2 weapon again, not another copy of the same name", async () => {
		const first = await keptWeapon("Giant Heavy's Minigun");
		const itemId = String(
			(await InventoryItemModel.findById(first).lean())?.itemId
		);
		const second = await keptWeapon("Giant Heavy's Minigun", { itemId });
		await setWeapon(owner, 0, HEAVY, PRIMARY, first);

		// Traded or sold: the copy is another player's now.
		await InventoryItemModel.updateOne(
			{ _id: first },
			{ $set: { userId: new mongoose.Types.ObjectId() } }
		);
		expect(await gameWeapons(owner.userId, 0)).toEqual([]);
		const loadout = await getWeaponLoadout(owner.userId);
		expect(loadout.copies.map((c) => c.inventoryId)).toEqual([second]);
		expect(loadout.presets[0]?.picks).toEqual([]);

		await InventoryItemModel.deleteOne({ _id: second });
		await pruneLoadout(owner.userId);
		expect(await LoadoutSlotModel.countDocuments({})).toBe(0);
	});
});
