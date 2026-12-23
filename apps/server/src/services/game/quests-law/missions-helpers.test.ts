// Team mission helpers without a database: the reward item's rarity roll and
// which pool entries fit a server's mode and map.
import { expect, test } from "bun:test";

import { missionMatches } from "./catalog";
import { rarityFor } from "./missions";

test("mission rarity and pool matching", () => {
	expect(rarityFor(100)).toBe("Legendary");
	expect(rarityFor(85)).toBe("Epic");
	expect(rarityFor(70)).toBe("Rare");
	expect(rarityFor(45)).toBe("Uncommon");
	expect(rarityFor(1)).toBe("Common");
	expect(
		missionMatches(
			{ gamemode: "Co-Op", map: "mvm_" },
			{ categories: ["Co-Op"], gamemode: "", map: "mvm_decoy" }
		)
	).toBe(false);
	expect(
		missionMatches(
			{ gamemode: "Co-Op", map: "mvm_decoy" },
			{ categories: ["Co-Op"], gamemode: "", map: "mvm_decoy" }
		)
	).toBe(true);
});
