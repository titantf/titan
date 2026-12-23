import { describe, expect, test } from "bun:test";
import { ADMIN_RANK_NAMES, ADMIN_RANKS } from "./admin-xp";
import {
	contributorTitleKey,
	donorTitleKey,
	earnedTitleKey,
	FIXED_TITLE_KEYS,
	isRoleMarkTitleKey,
	isRoleTitleKey,
	isTitleKey,
	PLUS_TITLE_KEY,
	ROLE_TITLE_KEYS,
	TITLE_KEY_FAMILIES,
	TITLE_KEY_MAX_LENGTH,
	titleKeyFamily,
	titleKeyLabel,
	titleShimmerOf,
} from "./title-keys";

describe("title key registry", () => {
	test("fixed keys are unique and valid", () => {
		expect(new Set(FIXED_TITLE_KEYS).size).toBe(FIXED_TITLE_KEYS.length);
		for (const key of FIXED_TITLE_KEYS) {
			expect(isTitleKey(key)).toBe(true);
			expect(titleKeyLabel(key)).not.toBeNull();
		}
	});

	test("families are unique and cover every fixed key", () => {
		expect(new Set(TITLE_KEY_FAMILIES).size).toBe(TITLE_KEY_FAMILIES.length);
		for (const key of FIXED_TITLE_KEYS) {
			expect(titleKeyFamily(key)).not.toBeNull();
		}
	});

	test("role keys are the staff roles", () => {
		expect([...ROLE_TITLE_KEYS]).toEqual(["role.admin", "role.mod"]);
		expect(isRoleTitleKey("role.admin")).toBe(true);
		expect(isRoleTitleKey("plus")).toBe(false);
		expect(isRoleTitleKey("role.rank.warden")).toBe(false);
	});

	test("only the titles that repeat a role symbol give way to it (#1502)", () => {
		for (const key of ["role.admin", "role.mod", "plus", "contributor"]) {
			expect(isRoleMarkTitleKey(key)).toBe(true);
		}
		for (const key of ["contributor.3", "role.rank.warden", "donor.1", null]) {
			expect(isRoleMarkTitleKey(key)).toBe(false);
		}
	});

	test("each admin rank has a title key", () => {
		for (const rank of ADMIN_RANKS) {
			expect(isTitleKey(`role.rank.${rank}`)).toBe(true);
			expect(titleKeyLabel(`role.rank.${rank}`)).toBe(
				`Admin rank ${ADMIN_RANK_NAMES[rank]}`
			);
		}
		expect(isTitleKey("role.rank.legend")).toBe(false);
	});

	test.each([
		"donor.3",
		"donor.gold",
		"contributor.2",
		"season.2026-s1",
		"season.2026-s1.top1",
		"leaderboard.region-owner:eu",
		"leaderboard.kills.2026-12.top10",
	])("accepts %s", (key) => {
		expect(isTitleKey(key)).toBe(true);
	});

	test.each([
		"",
		"role.owner",
		"role",
		"donor",
		"donor.",
		"donor.Gold",
		"donor.3.4",
		"contributor.",
		"contributor.3.4",
		"season",
		"season..top1",
		"season.a.b.c.d",
		"season.top1-",
		"Plus",
		"plus.1",
		"custom.title",
		`season.${"a".repeat(TITLE_KEY_MAX_LENGTH)}`,
	])("refuses %p", (key) => {
		expect(isTitleKey(key)).toBe(false);
		expect(titleKeyFamily(key)).toBeNull();
		expect(titleKeyLabel(key)).toBeNull();
	});

	test("builds donor and earned keys", () => {
		expect(donorTitleKey(3)).toBe("donor.3");
		expect(donorTitleKey(" Gold ")).toBe("donor.gold");
		expect(earnedTitleKey("season", "2026-S1", "top1")).toBe(
			"season.2026-s1.top1"
		);
		expect(titleKeyFamily("season.2026-s1.top1")).toBe("season");
		expect(contributorTitleKey(3)).toBe("contributor.3");
		expect(titleKeyFamily("contributor.3")).toBe("contributor");
		expect(() => donorTitleKey("")).toThrow();
		expect(() => earnedTitleKey("leaderboard")).toThrow();
	});

	test("labels say what brings the title", () => {
		expect(titleKeyLabel("role.admin")).toBe("Admin role");
		expect(titleKeyLabel("donor.3")).toBe("Donor 3");
		expect(titleKeyLabel("contributor.3")).toBe("Contributor level 3");
		expect(titleKeyLabel("season.2026-s1.top1")).toBe("Season 2026-s1 top1");
	});

	test("only the Titan+ title shimmers", () => {
		expect(isTitleKey(PLUS_TITLE_KEY)).toBe(true);
		expect(titleShimmerOf("plus")).toBe("plus");
		for (const key of ["role.admin", "donor.3", "plus.gold", "Plus", ""]) {
			expect(titleShimmerOf(key)).toBeNull();
		}
		expect(titleShimmerOf(null)).toBeNull();
		expect(titleShimmerOf(undefined)).toBeNull();
	});
});
