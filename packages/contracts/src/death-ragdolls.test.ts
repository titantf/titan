import { describe, expect, test } from "bun:test";

import {
	DEATH_RAGDOLL_FUNCTION_FORMAT,
	DEATH_RAGDOLL_ITEM_TYPE,
	DEATH_RAGDOLL_LOOKS,
	DEATH_RAGDOLL_SLOT_ID,
	isDeathRagdollItemType,
	KILL_RAGDOLL_SLOT_ID,
} from "./death-ragdolls";

describe("death ragdolls (#1485)", () => {
	test("its own type and two slots", () => {
		expect(isDeathRagdollItemType(DEATH_RAGDOLL_ITEM_TYPE)).toBe(true);
		expect(isDeathRagdollItemType("Limited Death Ragdoll")).toBe(true);
		expect(isDeathRagdollItemType("Death Cry")).toBe(false);
		expect(isDeathRagdollItemType("Death Card")).toBe(false);
		expect(isDeathRagdollItemType(null)).toBe(false);
		expect(DEATH_RAGDOLL_SLOT_ID).not.toBe(KILL_RAGDOLL_SLOT_ID);
	});

	test("its function is one whole look", () => {
		for (const look of Object.keys(DEATH_RAGDOLL_LOOKS)) {
			expect(DEATH_RAGDOLL_FUNCTION_FORMAT.test(look)).toBe(true);
		}
		for (const wrong of ["", "gold", "Gold Ice", "Confetti"]) {
			expect(DEATH_RAGDOLL_FUNCTION_FORMAT.test(wrong)).toBe(false);
		}
	});
});
