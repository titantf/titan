// Pure rules of the economy domain (no database): legacy boost/drop tables.
import { describe, expect, test } from "bun:test";

import { LEVEL_UP_CENTS, rebirthPerks } from "@hype/contracts/rebirth-perks";
import { FAUCET_TIERS } from "@hype/game-contract";

import {
	gemsPerDrop,
	luckyPerCoin,
	raidMatches,
	type ServerBoostState,
	superchargePct,
	xpBonusPct,
} from "./boosts";
import {
	hasNameTag,
	isTwilight,
	type LocalTime,
	localTime,
	regionClock,
} from "./clock";
import { chestCounts, chestRarity, levelUpPays } from "./levelup";

const state = (over: Partial<ServerBoostState> = {}): ServerBoostState => ({
	at: 0,
	gemsEvent: "",
	humans: 10,
	isMvM: false,
	partyPack: null,
	raid: { active: false, gamemode: "" },
	sponsor: null,
	xpEvent: "",
	...over,
});

const at = (weekday: LocalTime["weekday"], hour: number): LocalTime => ({
	hour,
	month: 3,
	timeZone: "UTC",
	weekday,
});

test("the game gets the region's clock with its offset, also in summer (#4039)", () => {
	const winter = new Date("2026-12-28T20:00:00Z");
	expect(regionClock(winter, "HK")).toEqual({
		hour: 4,
		offsetSeconds: 8 * 3600,
		timeZone: "Asia/Hong_Kong",
		weekday: "Tuesday",
	});
	expect(regionClock(winter, "EU").offsetSeconds).toBe(3600);
	const summer = new Date("2026-07-01T12:00:00Z");
	expect(regionClock(summer, "EU").offsetSeconds).toBe(7200);
	expect(regionClock(summer, "US").offsetSeconds).toBe(-4 * 3600);
});

describe("XP boosts (legacy Client_AddXP, additive)", () => {
	test("no boost on a busy Tuesday afternoon", () => {
		expect(
			xpBonusPct({
				local: at("Tuesday", 14),
				name: "x",
				sessionSeconds: 0,
				state: state(),
				userId: "u",
			})
		).toBe(0);
	});

	test("every boost stacks additively", () => {
		const pct = xpBonusPct({
			local: at("Friday", 3),
			name: "Bob titan.tf",
			sessionSeconds: 7200,
			state: state({
				humans: 2,
				raid: { active: true, gamemode: "MvM" },
				sponsor: { steamId: "s", userId: "u" },
				xpEvent: "Summer",
			}),
			userId: "u",
		});
		// sponsor 500 + event 200 + raid 200 + twilight 400 + Friday 200 + tag 200 + low 50 + supercharge 200
		expect(pct).toBe(1950);
	});

	test("a Party Pack adds +20% for everyone on the server (#1065)", () => {
		const base = {
			local: at("Tuesday", 14),
			name: "x",
			sessionSeconds: 0,
			userId: "u",
		};
		const partyPack = { expiresAt: 1, name: "Bob", steamId: "s" };
		expect(xpBonusPct({ ...base, state: state({ partyPack }) })).toBe(20);
		expect(
			xpBonusPct({ ...base, state: state({ partyPack }), userId: "other" })
		).toBe(20);
		expect(
			xpBonusPct({
				...base,
				state: state({ partyPack, xpEvent: "Summer" }),
			})
		).toBe(220);
	});

	test("an event with a strength of its own adds that much (#335)", () => {
		const pctOf = (over: Partial<ServerBoostState>) =>
			xpBonusPct({
				local: at("Tuesday", 14),
				name: "x",
				sessionSeconds: 0,
				state: state(over),
				userId: "u",
			});
		expect(pctOf({ xpEvent: "Bonus", xpEventPct: 50 })).toBe(50);
		expect(pctOf({ xpEvent: "Summer" })).toBe(200);
		// The strength of no event counts for nothing.
		expect(pctOf({ xpEventPct: 50 })).toBe(0);
		const gems = (over: Partial<ServerBoostState>) =>
			gemsPerDrop({
				local: at("Tuesday", 14),
				name: "",
				plus: false,
				state: state(over),
			});
		expect(gems({ gemsEvent: "Bonus", gemsEventExtra: 3 })).toBe(4);
		expect(gems({ gemsEvent: "Party" })).toBe(2);
	});

	test("the Friday name tag needs titan.tf and not 'suck'", () => {
		expect(hasNameTag("[titan.tf] Bob")).toBe(true);
		expect(hasNameTag("titan.tf sucks")).toBe(false);
		expect(hasNameTag("Bob")).toBe(false);
	});

	test("low player bonus: < 5 players, < 3 in MvM", () => {
		const base = {
			local: at("Monday", 12),
			name: "",
			sessionSeconds: 0,
			userId: "u",
		};
		expect(xpBonusPct({ ...base, state: state({ humans: 4 }) })).toBe(50);
		// MvM adds its own +100 (#140, mvm-boost.test.ts).
		expect(
			xpBonusPct({ ...base, state: state({ humans: 4, isMvM: true }) })
		).toBe(100);
		expect(
			xpBonusPct({ ...base, state: state({ humans: 2, isMvM: true }) })
		).toBe(150);
	});

	test("supercharge tiers by session time", () => {
		expect(superchargePct(1799)).toBe(0);
		expect(superchargePct(1800)).toBe(125);
		expect(superchargePct(3600)).toBe(150);
		expect(superchargePct(7200)).toBe(200);
		expect(superchargePct(10_800)).toBe(400);
		expect(superchargePct(14_400)).toBe(600);
		expect(superchargePct(30_000)).toBe(800);
	});

	test("twilight is 00:00–08:59 local time", () => {
		expect(isTwilight(at("Monday", 0))).toBe(true);
		expect(isTwilight(at("Monday", 8))).toBe(true);
		expect(isTwilight(at("Monday", 9))).toBe(false);
	});

	test("local time follows the server region", () => {
		const d = new Date("2026-10-23T20:30:00Z"); // Friday 20:30 UTC
		expect(localTime(d, "SEA")).toMatchObject({ hour: 4, weekday: "Saturday" });
		expect(localTime(d, "XX")).toMatchObject({
			hour: 20,
			timeZone: "UTC",
			weekday: "Friday",
		});
	});
});

describe("gem and coin drops (legacy titan/currency)", () => {
	test("base drop is one gem; bonuses add", () => {
		const local = at("Tuesday", 14);
		expect(gemsPerDrop({ local, name: "", plus: false, state: state() })).toBe(
			1
		);
		expect(
			gemsPerDrop({
				local: at("Saturday", 2),
				name: "titan.tf",
				plus: true,
				state: state({
					gemsEvent: "X",
					raid: { active: true, gamemode: "MvM" },
				}),
			})
		).toBe(1 + 1 + 1 + 3 + 1 + 1);
	});

	test("lucky Monday doubles coins", () => {
		expect(luckyPerCoin(at("Monday", 1))).toBe(2);
		expect(luckyPerCoin(at("Sunday", 1))).toBe(1);
	});
});

describe("daily raid hostname match (legacy T_DailyRaid)", () => {
	test("whole word, case-insensitive, region prefix stripped", () => {
		expect(raidMatches("MvM", "[SEA] Titan.TF | MvM")).toBe(true);
		expect(raidMatches("Dodgeball", "titan dodgeball #2")).toBe(true);
		expect(raidMatches("MvM x1000", "SEA | MvM x1000")).toBe(true);
		expect(raidMatches("MvM", "MvMx")).toBe(false);
		expect(raidMatches("", "anything")).toBe(false);
	});
});

describe("level-up chests (legacy Client_LevelUp)", () => {
	test("rarity by level", () => {
		expect(chestRarity(2)).toBe("Uncommon");
		expect(chestRarity(3)).toBe("Common");
		expect(chestRarity(10)).toBe("Rare");
		expect(chestRarity(50)).toBe("Epic");
		expect(chestRarity(100)).toBe("Uncommon"); // 100 is not > 100, 100 % 2 = 0
		expect(chestRarity(200)).toBe("Legendary");
		expect(chestRarity(1150)).toBe("Epic");
	});
});

describe("every level of a jump pays (#1701)", () => {
	const chestsOf = (from: number, to: number) =>
		levelUpPays(from, to, rebirthPerks(0)).map((p) => [p.level, p.chest]);

	test("a jump of one level pays that level", () => {
		expect(chestsOf(4, 5)).toEqual([[5, "Common"]]);
	});

	test("a jump of three levels pays all three, each with its own credits", () => {
		const pays = levelUpPays(4, 7, rebirthPerks(0));
		expect(pays.map((p) => p.level)).toEqual([5, 6, 7]);
		for (const { cents } of pays) {
			expect(cents).toBeGreaterThanOrEqual(LEVEL_UP_CENTS.min);
			expect(cents).toBeLessThanOrEqual(LEVEL_UP_CENTS.max);
		}
	});

	test("a jump across a milestone keeps the milestone's chest", () => {
		expect(chestsOf(48, 52)).toEqual([
			[49, "Common"],
			[50, "Epic"],
			[51, "Common"],
			[52, "Uncommon"],
		]);
		expect(chestsOf(9, 11)).toContainEqual([10, "Rare"]);
		expect(chestsOf(198, 201)).toContainEqual([200, "Legendary"]);
	});

	test("level 1 pays nothing, and neither does no level", () => {
		expect(chestsOf(0, 1)).toEqual([]);
		expect(chestsOf(0, 2)).toEqual([[2, "Uncommon"]]);
		expect(chestsOf(7, 7)).toEqual([]);
	});

	test("rebirth perks count for every level", () => {
		const perks = rebirthPerks(50);
		for (const pay of levelUpPays(1, 40, perks)) {
			expect(pay.cents).toBeGreaterThanOrEqual(perks.levelUpMinCents);
			expect(pay.chest).not.toBe("Common");
		}
	});

	test("chests are counted per rarity, best first, at most five groups", () => {
		const pays = levelUpPays(1, 1201, rebirthPerks(0));
		const counts = chestCounts(pays);
		expect(counts.map((c) => c.rarity)).toEqual([
			"Legendary",
			"Epic",
			"Rare",
			"Uncommon",
			"Common",
		]);
		expect(counts.reduce((sum, c) => sum + c.qty, 0)).toBe(1200);
	});
});

describe("faucet tiers", () => {
	test("weights sum to 100 and specials are rare", () => {
		const total = FAUCET_TIERS.reduce((s, t) => s + t.weight, 0);
		expect(Math.round(total * 10) / 10).toBe(100);
		expect(FAUCET_TIERS[7].xp).toBe(120_000);
	});
});
