// Kept weapons without a picture get one from the job (#1598): robot, giant
// and Legend weapons alike, again and again until the item data answers.
//
// Run: bun test src/services/game/items/weapon-pictures.test.ts (test env, see BRIEF)
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { StoreItemModel } from "@hype/db";
import { KEPT_WEAPON_ITEM_TYPE } from "@hype/game-contract";

import { clearGameDb, setupGameTests } from "../testing/setup";
import type { keptWeaponPicture } from "./weapon-picture";
import { fillKeptWeaponPictures } from "./weapon-pictures";

const SOLDIER = 3;
const ROCKET_LAUNCHER = 18;
const ICON = "/assets/tf/icons/backpack/weapons/w_models/w_rocketlauncher.webp";

const picture: typeof keptWeaponPicture = ({ classType, defindex }) =>
	Promise.resolve(
		classType === SOLDIER && defindex === ROCKET_LAUNCHER ? ICON : ""
	);
const noData: typeof keptWeaponPicture = () => Promise.resolve("");

beforeAll(async () => {
	await setupGameTests(["StoreItem"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

const define = (weaponKey: string, image = "") =>
	StoreItemModel.create({
		image,
		name: weaponKey.split(":").at(-1),
		quality: "Epic",
		type: KEPT_WEAPON_ITEM_TYPE,
		weaponKey,
	});

const imageOf = async (weaponKey: string) =>
	(
		await StoreItemModel.findOne({
			weaponKey: { $eq: weaponKey, $type: "string" },
		}).lean()
	)?.image;

describe("fillKeptWeaponPictures", () => {
	test("gives robot, giant and Legend weapons their icon", async () => {
		const keys = ["robot", "giant", "legend"].map(
			(source) => `${source}:${ROCKET_LAUNCHER}:A ${source}'s Rocket Launcher`
		);
		await Promise.all(keys.map((key) => define(key)));
		expect(await fillKeptWeaponPictures(picture)).toEqual({
			filled: 3,
			missing: 3,
		});
		expect(await Promise.all(keys.map(imageOf))).toEqual([ICON, ICON, ICON]);
		expect(await fillKeptWeaponPictures(picture)).toEqual({
			filled: 0,
			missing: 0,
		});
	});

	test("tries again after the item data had no answer", async () => {
		const key = `giant:${ROCKET_LAUNCHER}:Giant Soldier's Rocket Launcher`;
		await define(key);
		expect(await fillKeptWeaponPictures(noData)).toEqual({
			filled: 0,
			missing: 1,
		});
		expect(await fillKeptWeaponPictures(picture)).toEqual({
			filled: 1,
			missing: 1,
		});
		expect(await imageOf(key)).toBe(ICON);
	});

	test("leaves pictures and other items alone", async () => {
		const key = `giant:${ROCKET_LAUNCHER}:Drawn by hand`;
		await define(key, "items/own.png");
		await StoreItemModel.create({ image: "", name: "Hat", type: "Weapon" });
		expect(await fillKeptWeaponPictures(picture)).toEqual({
			filled: 0,
			missing: 0,
		});
		expect(await imageOf(key)).toBe("items/own.png");
	});
});
