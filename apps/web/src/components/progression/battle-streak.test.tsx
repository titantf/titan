/// <reference types="bun" />
// The days of the battle streak on one timeline (#7003).
import { describe, expect, test } from "bun:test";
import type { BattleStreak } from "@hype/contracts/progression";
import { renderToStaticMarkup } from "react-dom/server";

import { BattleStreakCard } from "./battle-streak";

const render = (streak: Partial<BattleStreak>) =>
	renderToStaticMarkup(
		<BattleStreakCard
			streak={{
				activeMinutes: 10,
				days: 2,
				doneToday: false,
				gems: 15,
				kills: 0,
				maxGems: 35,
				minKills: 10,
				minMinutes: 20,
				...streak,
			}}
		/>
	);

describe("BattleStreakCard", () => {
	test("today is the day after the last one that counts", () => {
		const html = render({});
		expect(html).toContain("Day 2 of 7, done.");
		expect(html).toContain("Day 3 of 7, in progress.");
		expect(html).toContain("Day 4 of 7, not started.");
		expect(html).toContain("10 / 20 min");
	});

	test("a finished day is done, and the next one has not started", () => {
		const html = render({ days: 3, doneToday: true });
		expect(html).toContain("Day 3 of 7, done.");
		expect(html).toContain("Day 4 of 7, not started.");
		expect(html).toContain("Today is done.");
		expect(html).not.toContain('aria-current="step"');
	});

	test("a long streak stays on the last day", () => {
		expect(render({ days: 30 })).toContain("Day 7 of 7, in progress.");
		expect(render({ days: 30, doneToday: true })).toContain(
			"Day 7 of 7, done."
		);
	});
});
