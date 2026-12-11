import { describe, expect, test } from "bun:test";

import { climbClassSchema } from "@hype/contracts/climb";

import { CLIMB_CLIP_FAMILIES, climbClips } from "./class-clips";
import index from "./class-clips.fixture.json";

const CLASSES = climbClassSchema.options;

describe("the climber's clips", () => {
	test("the fixture lists all nine classes", () => {
		expect(Object.keys(index.classes).sort()).toEqual([...CLASSES].sort());
	});

	for (const cls of CLASSES) {
		test(`${cls} has every clip the climber plays`, () => {
			const known = new Set<string>(index.classes[cls]);
			const clips = climbClips(cls);
			for (const role of Object.keys(CLIMB_CLIP_FAMILIES)) {
				const name = clips[role as keyof typeof clips];
				expect({ cls, name, ok: known.has(name) }).toEqual({
					cls,
					name,
					ok: true,
				});
			}
		});
	}

	test("each role plays its own clip family, all from one weapon slot", () => {
		for (const cls of CLASSES) {
			const clips = climbClips(cls);
			const slots = new Set<string>();
			for (const [role, family] of Object.entries(CLIMB_CLIP_FAMILIES)) {
				const name = clips[role as keyof typeof clips];
				expect(name.startsWith(`${family}_`)).toBe(true);
				slots.add(name.slice(family.length + 1));
			}
			expect(slots.size).toBe(1);
		}
	});

	test("Spy, with no primary, climbs with his revolver out", () => {
		expect(index.classes.spy).not.toContain("stand_primary");
		expect(climbClips("spy").stand).toBe("stand_secondary");
		expect(climbClips("heavy").stand).toBe("stand_primary");
	});
});
