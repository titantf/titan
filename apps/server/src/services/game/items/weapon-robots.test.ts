// Mythic and Exotic weapons with random stats from before #2929 get a robot,
// once, wherever they are.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { RANDOM_WEAPON_DEFAULTS } from "@hype/contracts/random-weapons";
import {
	BankItemModel,
	InventoryItemModel,
	MarketListingModel,
	mongoose,
	SecretSantaParcelModel,
} from "@hype/db";
import type { KeptWeapon } from "@hype/game-contract";

import { robotsFor } from "../../inventory/random-weapons/robots";
import { rollRandomWeapon } from "../../inventory/random-weapons/roll";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { giveWeaponRobots, tieredWeapons, withoutRobot } from "./weapon-robots";

beforeAll(async () => {
	await setupGameTests(["StoreItem"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

const id = () => new mongoose.Types.ObjectId();

/** A weapon as it was rolled before: with no robot. */
function old(tier: "base" | "exotic" | "mythic"): KeptWeapon {
	const { robot: _, ...weapon } = rollRandomWeapon({
		settings: RANDOM_WEAPON_DEFAULTS,
		source: "find",
		tiers: { base: 0, exotic: 0, mythic: 0, [tier]: 1 },
	});
	return weapon;
}

const copy = (weapon: KeptWeapon) =>
	InventoryItemModel.create({ itemId: id(), userId: id(), weapon });

/** A weapon in every place it can be in: how many rows. */
async function everywhere(): Promise<number> {
	await copy(old("mythic"));
	await copy(old("exotic"));
	await BankItemModel.create({
		itemId: id(),
		userId: id(),
		weapon: old("exotic"),
	});
	await MarketListingModel.collection.insertOne({
		itemId: id(),
		price: 100,
		sellerId: id(),
		snapshot: { weapon: old("exotic") },
		status: "active",
	});
	await SecretSantaParcelModel.collection.insertOne({
		items: [{ itemId: id() }, { itemId: id(), weapon: old("mythic") }],
		state: "wrapped",
	});
	return 5;
}

describe("giveWeaponRobots", () => {
	test("finds each weapon that needs one, and looking changes nothing", async () => {
		const count = await everywhere();
		await copy(old("base"));
		expect(withoutRobot(await tieredWeapons())).toHaveLength(count);
		expect(withoutRobot(await tieredWeapons())).toHaveLength(count);
	});

	test("gives a robot that fits, and changes nothing else", async () => {
		const count = await everywhere();
		const before = await tieredWeapons();
		expect(await giveWeaponRobots(withoutRobot(before))).toBe(count);
		const after = await tieredWeapons();
		expect(withoutRobot(after)).toHaveLength(0);
		for (const [i, { weapon, ...row }] of after.entries()) {
			const { robot, ...rest } = weapon;
			const was = before[i];
			expect({ ...row, weapon: rest }).toEqual(was as never);
			const names = robotsFor(weapon, weapon.tier ?? "base").map(
				({ name }) => name
			);
			expect(names).toContain(robot?.name ?? "none");
		}
	});

	test("a second run changes nothing, also with the list of the first", async () => {
		await everywhere();
		const first = withoutRobot(await tieredWeapons());
		await giveWeaponRobots(first);
		const after = await tieredWeapons();
		expect(await giveWeaponRobots(first)).toBe(0);
		expect(await giveWeaponRobots(withoutRobot(after))).toBe(0);
		expect(await tieredWeapons()).toEqual(after);
	});

	test("a Base weapon and one from MvM stay as they are", async () => {
		await copy(old("base"));
		await copy({ ...old("exotic"), source: "giant" });
		expect(await tieredWeapons()).toHaveLength(0);
	});
});
