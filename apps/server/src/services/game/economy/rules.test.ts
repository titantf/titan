// Pure rules of the economy domain (no database): legacy boost/drop tables.
import { describe, expect, test } from "bun:test";

import { FAUCET_TIERS } from "@hype/game-contract";
import type { ServerBoostState } from "./boosts";
import {
	gemsPerDrop,
	luckyPerCoin,
	raidMatches,
	superchargePct,
	xpBonusPct,
} from "./boosts";
import type { LocalTime } from "./clock";
import { hasNameTag, isTwilight, localTime } from "./clock";
import { chestRarity } from "./levelup";

const state = (over: Partial<ServerBoostState> = {}): ServerBoostState => ({
	at: 0,
	gemsEvent: "",
	humans: 10,
	isMvM: false,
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
		expect(
			xpBonusPct({ ...base, state: state({ humans: 4, isMvM: true }) })
		).toBe(0);
		expect(
			xpBonusPct({ ...base, state: state({ humans: 2, isMvM: true }) })
		).toBe(50);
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

describe("faucet tiers", () => {
	test("weights sum to 100 and specials are rare", () => {
		const total = FAUCET_TIERS.reduce((s, t) => s + t.weight, 0);
		expect(Math.round(total * 10) / 10).toBe(100);
		expect(FAUCET_TIERS[7].xp).toBe(120_000);
	});
});
