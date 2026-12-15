// The levels and currency docs pages quote the boosts and rates the server
// applies (services/game/economy, services/core/level, commerce constants).
// Pure: no database. Split from docs-parity.test.ts by subject.
import { describe, expect, test } from "bun:test";

import { SAFE_RULES } from "@hype/db";

import {
	BUY_GEMS_PER_REFINED,
	SELL_GEM_CREDIT_CENTS,
} from "./services/commerce/constants";
import { calculateLevel, LEVEL_CURVE } from "./services/core/level";
import {
	gemsPerDrop,
	luckyPerCoin,
	type ServerBoostState,
	SUPERCHARGE_TIERS,
	superchargePct,
	TIME_RATES,
	UNBOOSTED_REASONS,
	XP_BONUS_PCT,
	xpBonusPct,
} from "./services/game/economy/boosts";
import {
	isTwilight,
	type LocalTime,
	regionTimeZone,
} from "./services/game/economy/clock";
import { doc, usd } from "./testing/docs";

const idleState: ServerBoostState = {
	at: 0,
	gemsEvent: "",
	humans: 10,
	isMvM: false,
	raid: { active: false, gamemode: "" },
	sponsor: null,
	xpEvent: "",
};
const at = (weekday: LocalTime["weekday"], hour: number): LocalTime => ({
	hour,
	month: 6,
	timeZone: "UTC",
	weekday,
});

describe("levels docs quote the boosts the server applies", () => {
	const page = doc("getting-started/levels.mdx");

	test("every XP bonus is listed with its value", () => {
		const rows: [string, number][] = [
			["Twilight hours", XP_BONUS_PCT.twilight],
			["Double XP Friday", XP_BONUS_PCT.friday],
			["Friday name tag", XP_BONUS_PCT.fridayNameTag],
			["[Daily raid]", XP_BONUS_PCT.dailyRaid],
			["Event", XP_BONUS_PCT.event],
			["[Sponsored server]", XP_BONUS_PCT.sponsor],
			["Seeding", XP_BONUS_PCT.lowPlayers],
		];
		expect(rows.length).toBe(Object.keys(XP_BONUS_PCT).length);
		for (const [label, pct] of rows) {
			const row = page.split("\n").find((l) => l.startsWith(`| ${label}`));
			expect(row, label).toBeDefined();
			expect(row).toContain(`**+${pct}%**`);
		}
		expect(page).toContain(
			"fewer than 5 human players (fewer than 3 on Mann vs. Machine)"
		);
	});

	test("the supercharge table matches SUPERCHARGE_TIERS", () => {
		for (const { bonusPct, seconds } of SUPERCHARGE_TIERS) {
			const label =
				seconds < 3600
					? `${seconds / 60} minutes`
					: `${seconds / 3600} hour${seconds === 3600 ? "" : "s"}`;
			expect(page).toContain(`| ${label} | **+${bonusPct}%** |`);
			expect(superchargePct(seconds)).toBe(bonusPct);
			expect(superchargePct(seconds - 1)).toBeLessThan(bonusPct);
		}
	});

	test("twilight hours, region time zones and unboosted rewards", () => {
		expect(page).toContain(
			"| Twilight hours | 00:00 – 08:59, server local time |"
		);
		expect(isTwilight(at("Monday", 0))).toBe(true);
		expect(isTwilight(at("Monday", 8))).toBe(true);
		expect(isTwilight(at("Monday", 9))).toBe(false);
		for (const [region, city] of [
			["SEA", "Singapore"],
			["HK", "Hong_Kong"],
			["EU", "Berlin"],
			["UK", "London"],
			["US", "New_York"],
			["BR", "Sao_Paulo"],
			["AU", "Sydney"],
			["RU", "Moscow"],
		] as const) {
			expect(regionTimeZone(region)).toEndWith(city);
			expect(page).toContain(region);
		}
		expect([...UNBOOSTED_REASONS].sort()).toEqual([
			"loot:faucet",
			"loot:xpVial",
		]);
		expect(page).toContain(
			"XP vials and supply faucets from the supply drops are never boosted"
		);
	});

	test("bonuses add up: the worked example", () => {
		const pct = xpBonusPct({
			local: at("Friday", 22),
			name: "player",
			sessionSeconds: 2 * 3600,
			state: { ...idleState, raid: { active: true, gamemode: "mvm" } },
			userId: "u",
		});
		expect(pct).toBe(600);
		const xp = TIME_RATES.timeXpBase * (1 + pct / 100);
		expect(page).toContain("= **+600%**");
		expect(page).toContain(`85 × (1 + 6) = **${xp} XP**`);
		expect(page).toContain("**2X** means **+200%**");
	});

	test("time rates and the level formula", () => {
		expect(TIME_RATES).toEqual({
			gemSeconds: 180,
			luckySeconds: 60,
			timeXpBase: 85,
			timeXpSeconds: 300,
		});
		expect(page).toContain(
			`**${TIME_RATES.timeXpBase} XP every ${TIME_RATES.timeXpSeconds / 60} minutes**`
		);
		expect(LEVEL_CURVE).toEqual({
			linearPerLevel: 1000,
			linearUntil: 25_000,
			perLevelAfter: 20_000,
		});
		expect(page).toContain(
			"| 0 – 25,000 | `floor(XP / 1,000)` (minimum level 1) |"
		);
		expect(page).toContain(
			"| above 25,000 | `25 + floor((XP − 25,000) / 20,000)` |"
		);
		for (const [xp, level] of [
			[500, 1],
			[10_000, 10],
			[25_000, 25],
			[45_000, 26],
			[225_000, 35],
			[2_025_000, 125],
		] as const) {
			expect(calculateLevel(xp)).toBe(level);
			expect(page).toContain(`| ${xp.toLocaleString("en-US")} | ${level} |`);
		}
	});
});

describe("currency docs quote the server's rates", () => {
	const page = doc("economy/index.mdx");

	test("gem drops: base and every bonus", () => {
		const base = {
			local: at("Wednesday", 12),
			name: "",
			plus: false,
			state: idleState,
		};
		expect(gemsPerDrop(base)).toBe(1);
		const bonus = (c: Partial<typeof base>) =>
			gemsPerDrop({ ...base, ...c }) - 1;
		const rows: [string, number][] = [
			["Twilight hours", bonus({ local: at("Wednesday", 3) })],
			["[Titan+]", bonus({ plus: true })],
			[
				"[Daily raid]",
				bonus({
					state: { ...idleState, raid: { active: true, gamemode: "x" } },
				}),
			],
			["Event", bonus({ state: { ...idleState, gemsEvent: "Party" } })],
			[
				"Weekend name tag",
				bonus({ local: at("Saturday", 12), name: "x titan.tf" }),
			],
		];
		for (const [label, extra] of rows) {
			const row = page.split("\n").find((l) => l.startsWith(`| ${label}`));
			expect(row, label).toBeDefined();
			expect(row).toContain(`**+${extra}**`);
		}
		expect(bonus({ local: at("Wednesday", 12), name: "x titan.tf" })).toBe(0);
		const example = gemsPerDrop({
			local: at("Tuesday", 2),
			name: "",
			plus: true,
			state: { ...idleState, raid: { active: true, gamemode: "x" } },
		});
		expect(page).toContain(
			`1 + 3 + 1 + 1 = **${example} gems** every ${TIME_RATES.gemSeconds / 60} minutes`
		);
		expect(page).toContain(
			`**A gem drop comes every ${TIME_RATES.gemSeconds / 60}\nminutes**`
		);
	});

	test("lucky coins: one a minute, two on Mondays; safe attempts", () => {
		expect(TIME_RATES.luckySeconds).toBe(60);
		expect(luckyPerCoin(at("Monday", 12))).toBe(2);
		expect(luckyPerCoin(at("Tuesday", 12))).toBe(1);
		expect(page).toContain(
			"**one every minute**, and **two** per\nminute on Mondays"
		);
		expect(page).toContain(`(**${SAFE_RULES.attemptCost} coins per attempt**)`);
		expect(doc("casino/index.mdx")).toContain(
			`Lucky coins (${SAFE_RULES.attemptCost} per try)`
		);
	});

	test("gem exchange rates", () => {
		const gems = doc("economy/gems.mdx");
		expect(gems).toContain(`**1 gem = ${usd(SELL_GEM_CREDIT_CENTS)}** credits`);
		expect(usd(SELL_GEM_CREDIT_CENTS)).toBe("$0.30");
		// Gems cannot be withdrawn: the page quotes the Terms, not a withdraw rate.
		expect(gems).toContain(
			"Gems have no cash value and cannot be withdrawn or exchanged for TF2 items or money."
		);
		expect(gems).not.toContain("gems = 1 Refined**");
		expect(gems).not.toContain("Withdraw metal");
		expect(gems).toContain(`**1 Refined = ${BUY_GEMS_PER_REFINED} gems**`);
	});

	test("raid, event and sponsor wording states the additive bonus", () => {
		const events = doc("community/events.mdx");
		expect(events).toContain(
			`**+${XP_BONUS_PCT.dailyRaid}% XP** (shown in-game as "2X XP")`
		);
		expect(events).not.toContain("2X gems and 2X experience points");
		expect(doc("servers/sponsored.mdx")).toContain(
			`**+${XP_BONUS_PCT.sponsor}% XP** bonus`
		);
		expect(doc("getting-started/levels.mdx")).not.toContain(
			"Doubled gems and XP"
		);
	});
});
