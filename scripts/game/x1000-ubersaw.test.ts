// A hit with the Übersaw on x1000 fills the charge (titantf/titan#5090): the value is a share of a full charge, and a
// charge stops at 1, so a higher one only makes the game show a number that is not true. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readWeapons } from "./balance-base";

const CONFIGS = join(import.meta.dir, "../../game/tf/addons/sourcemod/configs");
const ON_HIT = "add uber charge on hit";
const UBERSAWS = ["37", "1003"];

describe("x1000 Übersaw", () => {
	for (const name of ["default", "pvp", "mvm"]) {
		test(`x1000.${name}.txt: one hit is 100% ÜberCharge, not more`, () => {
			const weapons = readWeapons(
				readFileSync(join(CONFIGS, `x1000.${name}.txt`), "utf8")
			);
			for (const id of UBERSAWS) {
				const weapon = weapons.find(({ key }) => key === id);
				expect(new Map(weapon?.attributes).get(ON_HIT), id).toBe("1");
			}
		});
	}
});
