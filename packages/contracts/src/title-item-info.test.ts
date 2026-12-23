import { describe, expect, test } from "bun:test";
import { ADMIN_RANKS } from "./admin-xp";
import { normalizeItemDescription } from "./item-description";
import { ITEM_QUALITIES } from "./items";
import { PLAYER_REGIONS } from "./player-regions";
import {
	DAILY_TITLE_QUALITY,
	qualityByHolders,
	STAFF_TITLE_QUALITY,
	titleItemDescription,
	titleItemQuality,
} from "./title-item-info";
import { FIXED_TITLE_KEYS } from "./title-keys";
import { DAILY_TITLE_IDS } from "./titles-catalog";

const dailyKeys = DAILY_TITLE_IDS.map((id) => `leaderboard.daily.${id}`);
const regionKeys = PLAYER_REGIONS.map((r) => `leaderboard.region.${r.id}`);
const rankKeys = ADMIN_RANKS.map((rank) => `role.rank.${rank}`);

describe("title item quality (#1281)", () => {
	test("titles of the day are Mythic", () => {
		expect(DAILY_TITLE_QUALITY).toBe("Mythic");
		for (const key of dailyKeys) {
			expect(titleItemQuality(key)).toBe("Mythic");
		}
	});

	test("staff titles (roles and admin ranks) are Corrupted", () => {
		expect(STAFF_TITLE_QUALITY).toBe("Corrupted");
		for (const key of ["role.admin", "role.mod", ...rankKeys]) {
			expect(titleItemQuality(key)).toBe("Corrupted");
		}
	});

	test("other titles go by how hard they are to get", () => {
		for (const key of regionKeys) {
			expect(titleItemQuality(key)).toBe("Legendary");
		}
		expect(titleItemQuality("event.legend-of-titan")).toBe("Legendary");
		expect(titleItemQuality("event.legend-slayer")).toBe("Epic");
		expect(titleItemQuality("sponsor")).toBe("Epic");
		expect(titleItemQuality("contributor")).toBe("Rare");
		expect(titleItemQuality("contributor.3")).toBe("Rare");
		expect(titleItemQuality("donor.3")).toBe("Rare");
		expect(titleItemQuality("plus")).toBe("Uncommon");
		expect(titleItemQuality("season.2026-s1.top1")).toBe("Legendary");
		expect(titleItemQuality("season.2026-s1.top10")).toBe("Epic");
	});

	test("no fixed key is left Common and every quality is on the list", () => {
		for (const key of [...FIXED_TITLE_KEYS, ...dailyKeys, ...regionKeys]) {
			const quality = titleItemQuality(key);
			expect(quality).not.toBe("Common");
			expect(ITEM_QUALITIES).toContain(quality);
		}
	});

	test("titles without a key go by how many players hold one", () => {
		expect(qualityByHolders(0)).toBe("Common");
		expect(qualityByHolders(1)).toBe("Legendary");
		expect(qualityByHolders(5)).toBe("Legendary");
		expect(qualityByHolders(6)).toBe("Epic");
		expect(qualityByHolders(25)).toBe("Epic");
		expect(qualityByHolders(100)).toBe("Rare");
		expect(qualityByHolders(500)).toBe("Uncommon");
		expect(qualityByHolders(501)).toBe("Common");
		expect(titleItemQuality(null, 3)).toBe("Legendary");
		expect(titleItemQuality("not a key", 1000)).toBe("Common");
	});
});

describe("title item description (#1281)", () => {
	const all = [
		...FIXED_TITLE_KEYS,
		...dailyKeys,
		...regionKeys,
		"contributor.2",
		"contributor.5",
		"donor.3",
		"season.2026-s1.top1",
		"leaderboard.weekly.top1",
		null,
	];

	test("every title says what it is and how you get it, stored form", () => {
		for (const key of all) {
			const text = titleItemDescription(key);
			const [what, how, ...rest] = text.split("\n");
			expect(what?.length).toBeGreaterThan(10);
			expect(how?.startsWith("How to get it: ")).toBe(true);
			expect(rest).toEqual([]);
			expect(normalizeItemDescription(text)).toBe(text);
		}
	});

	test("titles of the day say how they are won and that they move daily", () => {
		const text = titleItemDescription("leaderboard.daily.gift-giver");
		expect(text).toContain("Title of the day");
		expect(text).toContain("Gift Titan Plus");
		expect(text).toContain("At least 3 players.");
	});

	test("staff and region titles name what brings them", () => {
		expect(titleItemDescription("role.admin")).toContain("Admin role");
		expect(titleItemDescription("role.rank.warden")).toContain("Warden");
		expect(titleItemDescription("contributor.3")).toContain("Builder");
		expect(titleItemDescription("leaderboard.region.sea")).toContain(
			"Southeast Asia"
		);
	});

	test("season titles name the season and the place", () => {
		expect(titleItemDescription("season.2.top1")).toBe(
			"Title of the champion of Season 2.\nHow to get it: finish Season 2 in first place by season XP; it is handed out once, when the season ends."
		);
		expect(titleItemDescription("season.2.top100")).toContain(
			"places 11 to 100"
		);
		expect(titleItemDescription("season.2.level5")).toContain("Season title");
	});

	test("titles without a key: sold or handed out", () => {
		expect(titleItemDescription(null, { forSale: true })).toContain(
			"buy it in the store"
		);
		expect(titleItemDescription(undefined)).toContain("staff hand it out");
	});
});
