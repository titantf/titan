/// <reference types="bun" />

/** The Death Ragdoll shop items (#1485): every look on sale once, with its own picture. */
import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
	DEATH_RAGDOLL_LOOKS,
	DEATH_RAGDOLL_SLOT_ID,
	KILL_RAGDOLL_SLOT_ID,
} from "@hype/contracts/death-ragdolls";
import { itemKindOf } from "@hype/contracts/staff-item-kinds";

import { slotsForType } from "./loadout-slots";
import { RAGDOLL_ITEMS } from "./ragdoll-items";

const PUBLIC = join(
	import.meta.dir,
	"..",
	"..",
	"..",
	"..",
	"..",
	"apps",
	"web",
	"public"
);

describe("Death Ragdoll items", () => {
	test("one item per look", () => {
		expect(RAGDOLL_ITEMS.map((i) => i.function).sort()).toEqual(
			Object.keys(DEATH_RAGDOLL_LOOKS).sort()
		);
		for (const item of RAGDOLL_ITEMS) {
			expect(itemKindOf(item.type, item.function)).toBe("deathRagdoll");
		}
	});

	test("their own ids and names, across rarities and prices", () => {
		const count = (pick: (i: (typeof RAGDOLL_ITEMS)[number]) => unknown) =>
			new Set(RAGDOLL_ITEMS.map(pick)).size;
		expect(count((i) => i.legacyId)).toBe(RAGDOLL_ITEMS.length);
		expect(count((i) => i.name)).toBe(RAGDOLL_ITEMS.length);
		expect(count((i) => i.quality)).toBeGreaterThanOrEqual(4);
		expect(count((i) => i.price)).toBeGreaterThanOrEqual(4);
	});

	test("every item has its picture", () => {
		for (const item of RAGDOLL_ITEMS) {
			expect(existsSync(join(PUBLIC, item.image))).toBe(true);
		}
	});

	test("one item fits both slots", () => {
		expect(
			slotsForType(RAGDOLL_ITEMS[0]?.type ?? "").map((s) => s.slot)
		).toEqual([DEATH_RAGDOLL_SLOT_ID, KILL_RAGDOLL_SLOT_ID]);
	});
});
