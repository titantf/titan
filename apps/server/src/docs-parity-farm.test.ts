// The Titan Farm docs page quotes the farm's rules: every number on it is
// compared with the catalogue the server enforces (docs/CONVENTIONS.md
// "Runtime testing"). Pure: no database. Kept apart from docs-parity.test.ts,
// which is at its line budget.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	FARM_CROPS,
	FARM_RULES,
	FARM_STAGE_AT,
	FARM_STAGES,
	FARM_WATER_AMOUNTS,
} from "@hype/contracts/farm-catalog";

import { STARTER_SEEDS } from "./services/farm/plot";

const page = readFileSync(
	join(import.meta.dir, "../../fumadocs/content/docs/casino/titan-farm.mdx"),
	"utf8"
);
const usd = (cents: number) =>
	`$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
const pct = (permille: number) => `${permille / 10}%`;

describe("Titan Farm docs quote the farm's rules", () => {
	test("drips: 1 every 4 minutes up to 50, bonus up to 150", () => {
		expect(FARM_RULES.regenMs).toBe(4 * 60_000);
		expect(page).toContain("**1 drip every 4 minutes**, up to\n**50 drips**");
		expect(page).toContain(`up to\n**${FARM_RULES.bonusCap} drips**`);
		expect(FARM_RULES.regenCap).toBe(50);
	});

	test("stages and watering choices", () => {
		FARM_STAGES.forEach((name, i) => {
			expect(page).toContain(
				`| ${name} | ${Math.round((FARM_STAGE_AT[i] ?? 0) * 100)}% |`
			);
		});
		expect(FARM_WATER_AMOUNTS).toEqual([1, 10, "all"]);
		expect(page).toContain("with **1**, **10** or **all**");
	});

	test("the crop table", () => {
		for (const c of FARM_CROPS) {
			expect(page).toContain(
				`| ${c.name} | ${c.water} | ${usd(c.creditsCents)} | ${c.xp} | ${usd(c.priceCents)} | ${pct(c.itemPermille)} |`
			);
		}
		expect(page).toContain(`**${FARM_RULES.seedBackPercent}%** chance`);
	});

	test("seeds: starter, play-time finds, check-in, shop", () => {
		expect(STARTER_SEEDS).toEqual({ squash: 1 });
		expect(page).toContain("starts with one Sentry Squash seed");
		expect<number>(FARM_RULES.playRollSeconds).toBe(30 * 60);
		expect(page).toContain("every **30 minutes** of play");
		expect(FARM_RULES.playFindOdds).toBe(2);
		expect(page).toContain("**1 in 2**");
		expect(page).toContain(
			`up to **${FARM_RULES.playFindsPerDay} found seeds a day**`
		);
		expect(page).toContain(
			`**${FARM_RULES.checkInDrips} bonus drips** and **${FARM_RULES.checkInSeeds} seed**`
		);
	});

	test("the weekly limit", () => {
		expect(page).toContain(
			`at most **$${FARM_RULES.weeklyCapCents / 100}** in farm credits per week`
		);
		expect(page).toContain("Monday at\n00:00 UTC");
	});

	test("friends", () => {
		expect(page).toContain(
			`followed each other for **${FARM_RULES.friendMinAgeDays} days**`
		);
		expect(page).toContain(
			`**up to ${FARM_RULES.friendWaterMax}** of your own drips`
		);
		expect(page).toContain(
			`**${FARM_RULES.friendThanksDrips} bonus drips** back`
		);
		expect(page).toContain(`at most **${FARM_RULES.friendsPerDay} friends**`);
	});

	test("no em dashes on the page", () => {
		expect(page).not.toContain("—");
	});
});
