import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ADMIN_RANKS } from "@hype/contracts/admin-xp";

import {
	adminBadgeKey,
	badgeModelName,
	communityLevelBadgeKey,
	contributorLevelBadgeKey,
} from "@/components/badges-3d/badge-keys";
import {
	adminLevelLook,
	contributorStep,
} from "@/components/progression/level-badge-model";
import {
	STAFF_BADGE_ART,
	staffBadgeArt,
} from "@/components/progression/staff-badge-art";

describe("admin level badges (#1240)", () => {
	test("every level has its own key", () => {
		const keys = Array.from({ length: 80 }, (_, i) =>
			adminBadgeKey("recruit", i + 1)
		);
		expect(new Set(keys).size).toBe(80);
		expect(adminBadgeKey("recruit", 500)).toBe("admin:paragon:470");
	});

	test("the level picks the rank, a step per level within it", () => {
		expect(adminBadgeKey("recruit", 1)).toBe("admin:recruit:0");
		expect(adminBadgeKey("recruit", 4)).toBe("admin:recruit:3");
		expect(adminBadgeKey("recruit", 5)).toBe("admin:warden:0");
		expect(adminBadgeKey("paragon", 9)).toBe("admin:warden:4");
		expect(adminBadgeKey("recruit", 29)).toBe("admin:overseer:9");
		expect(adminBadgeKey("recruit", 30)).toBe("admin:paragon:0");
	});

	test("without a level the rank alone", () => {
		expect(adminBadgeKey("marshal")).toBe("admin:marshal");
		expect(adminLevelLook("marshal")).toEqual({ rank: "marshal", step: null });
	});

	test("no 3D model claims the keys yet", () => {
		expect(badgeModelName("admin:warden:2")).toBeNull();
		expect(badgeModelName("contributor-level:3")).toBeNull();
	});
});

describe("contributor level badges (#1240)", () => {
	test("five keys, apart from the #769 contributor medals", () => {
		const keys = [1, 2, 3, 4, 5].map(contributorLevelBadgeKey);
		expect(keys).toEqual([
			"contributor-level:1",
			"contributor-level:2",
			"contributor-level:3",
			"contributor-level:4",
			"contributor-level:5",
		]);
		expect(contributorStep(0)).toBe(1);
		expect(contributorStep(9)).toBe(5);
	});
});

describe("Designer 2's art by key", () => {
	test("every rank and contributor level has art, any level finds it", () => {
		for (const rank of ADMIN_RANKS) {
			expect(STAFF_BADGE_ART[`admin:${rank}`]).toBe(
				`/level-badges/admin-${rank}.svg`
			);
		}
		for (const level of [1, 7, 20, 29, 30, 99]) {
			expect(staffBadgeArt(adminBadgeKey("recruit", level))).not.toBeNull();
		}
		for (const level of [1, 2, 3, 4, 5]) {
			expect(staffBadgeArt(contributorLevelBadgeKey(level))).toBe(
				`/level-badges/contributor-${level}.svg`
			);
			for (const role of ["hero", "twitch", "youtube"] as const) {
				expect(staffBadgeArt(communityLevelBadgeKey(role, level))).toBe(
					`/level-badges/${role}-${level}.svg`
				);
			}
		}
	});

	const art = {
		"admin:warden": "/w.svg",
		"admin:warden:3": "/w8.svg",
		"contributor-level:5": "/a.svg",
	};
	test("every file is in apps/web/public", () => {
		const pub = join(import.meta.dir, "../../../public");
		for (const src of Object.values(STAFF_BADGE_ART)) {
			expect(existsSync(join(pub, src))).toBe(true);
		}
	});

	test("a level's own key wins over its rank's", () => {
		expect(staffBadgeArt("admin:warden:3", art)).toBe("/w8.svg");
		expect(staffBadgeArt("admin:warden:1", art)).toBe("/w.svg");
		expect(staffBadgeArt("admin:warden", art)).toBe("/w.svg");
		expect(staffBadgeArt("admin:recruit:1", art)).toBeNull();
		expect(staffBadgeArt("contributor-level:5", art)).toBe("/a.svg");
		expect(staffBadgeArt("contributor-level:4", art)).toBeNull();
	});
});
