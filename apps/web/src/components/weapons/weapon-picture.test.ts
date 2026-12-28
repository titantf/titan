import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	type WeaponRows,
	weaponsOfRows,
} from "@hype/contracts/mvm/robot-weapon-rows";

import { weaponPicture } from "@/lib/balance/weapon-picture";

const FILE = join(
	import.meta.dir,
	"../../../../server/src/services/weapondex/tf2-weapons.json"
);

test("every weapon of the Weapondex has a picture (`bun run balance:pictures`)", () => {
	const { weapons } = JSON.parse(readFileSync(FILE, "utf8")) as {
		weapons: WeaponRows;
	};
	const cards = [...weaponsOfRows(weapons).values()].filter(
		({ lookOf }) => lookOf === undefined
	);
	expect(cards.length).toBeGreaterThan(0);
	const without = cards
		.filter(({ id }) => weaponPicture(String(id)) === null)
		.map(({ id, name }) => `${name} (${id})`);
	expect(without).toEqual([]);
});

test("a weapon has its own picture, not that of its class", () => {
	// 28 is the Engineer's PDA to build with, which TF2 lists as a builder, as
	// it does the Spy's Sapper.
	expect(weaponPicture("28")).toEqual({
		icon: "backpack/weapons/w_models/w_pda_engineer",
	});
});
