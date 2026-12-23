import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { contributorLevelFor } from "./contributor-levels";
import { donorLevelFor } from "./donor-levels";
import { roleLevelBadge } from "./level-badges";
import {
	countedRoleLevel,
	isLevelRole,
	LEVEL_ROLES,
	ROLE_LEVEL_MAX,
	ROLE_LEVELS,
	roleLevelLabel,
	roleLevelName,
	roleLevelNeed,
	roleLevelOf,
	roleLevelStep,
} from "./role-levels";

const PUBLIC = join(import.meta.dir, "../../../apps/web/public");

describe("role levels (#1431)", () => {
	test("every role has five named levels, in order, with rising needs", () => {
		for (const role of LEVEL_ROLES) {
			const { steps } = ROLE_LEVELS[role];
			expect(steps.map((s) => s.level)).toEqual([1, 2, 3, 4, 5]);
			expect(new Set(steps.map((s) => s.name)).size).toBe(ROLE_LEVEL_MAX);
			const needs = steps.flatMap((s) => (s.need === null ? [] : [s.need]));
			expect(needs).toEqual([...new Set(needs)].sort((a, b) => a - b));
		}
	});

	test("contributor and donor levels are the ones the counts already use", () => {
		for (const points of [0, 1, 5, 14, 15, 40, 100, 900]) {
			expect(countedRoleLevel("contributor", points)).toBe(
				contributorLevelFor({ completedIssues: points })?.level ?? 0
			);
		}
		for (const cents of [0, 99, 100, 2500, 7499, 7500, 20_000, 50_000]) {
			expect(countedRoleLevel("donor", cents)).toBe(
				donorLevelFor(cents)?.level ?? 0
			);
		}
	});

	test("approved videos raise YouTube; Hero and Twitch stop at level 1", () => {
		expect(
			[0, 1, 2, 3, 8, 20, 40].map((n) => countedRoleLevel("youtube", n))
		).toEqual([0, 1, 1, 2, 3, 4, 5]);
		expect(countedRoleLevel("hero", 50)).toBe(1);
		expect(countedRoleLevel("twitch", 50)).toBe(1);
		expect(countedRoleLevel("youtube", null)).toBe(0);
	});

	test("a level set by hand is a minimum the count can raise", () => {
		expect(roleLevelOf(1, 3)).toBe(3);
		expect(roleLevelOf(4, 3)).toBe(4);
		expect(roleLevelOf(0, 2)).toBe(2);
		expect(roleLevelOf(2, null)).toBe(2);
		expect(roleLevelOf(null, undefined)).toBe(0);
	});

	test("levels are clamped to 1 to 5, and 0 is none", () => {
		expect([0, -1, Number.NaN, 2.9, 99].map(roleLevelStep)).toEqual([
			0, 0, 0, 2, 5,
		]);
		expect(roleLevelName("hero", 0)).toBeNull();
		expect(roleLevelLabel("hero", 0)).toBeNull();
	});

	test("labels and how a level is earned", () => {
		expect(roleLevelLabel("donor", 3)).toBe("Patron, Donor level 3");
		expect(roleLevelNeed("donor", 3)).toBe("US$75 given in total");
		expect(roleLevelNeed("contributor", 1)).toBe("1 point");
		expect(roleLevelNeed("youtube", 3)).toBe("8 approved videos");
		expect(roleLevelNeed("hero", 2)).toBe("Given by staff");
	});

	test("isLevelRole", () => {
		expect(isLevelRole("twitch")).toBe(true);
		expect(isLevelRole("admin")).toBe(false);
	});

	test("every level has its own badge file", () => {
		const files = LEVEL_ROLES.flatMap((role) =>
			ROLE_LEVELS[role].steps.map((s) => roleLevelBadge(role, s.level).src)
		);
		expect(new Set(files).size).toBe(LEVEL_ROLES.length * ROLE_LEVEL_MAX);
		expect(files.filter((src) => !existsSync(join(PUBLIC, src)))).toEqual([]);
	});
});
