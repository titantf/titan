// Player docs parity for team missions (apps/fumadocs progression/quests.mdx):
// the goal scaling table and rules the page quotes are computed with the same
// `MISSION_SCALE` formula the server checks and the plugin runs, and the
// mission limits match `MISSIONS`. Pure: no database. (docs-parity.test.ts
// holds the other pages; this file keeps it under the size limit.)
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	MISSION_SCALE,
	MISSIONS,
	missionGoalFactor,
	missionObjectiveGoal,
	missionPlayingTo,
} from "@hype/game-contract";

const PAGE = join(
	import.meta.dir,
	"../../fumadocs/content/docs/progression/quests.mdx"
);
const page = readFileSync(PAGE, "utf8");
const section = page.slice(page.indexOf("## Team missions"));

const ROW =
	/^\| (?<from>\d+)(?: to (?<to>\d+)| or more)? \| (?<factor>[\d.]+)× \| (?<goal>\d+) \| (?<playingTo>\d+) \|\r?$/gmu;
const TABLE_POINTS = 50;

describe("team missions docs (progression/quests.mdx)", () => {
	test("the section exists", () => {
		expect(page).toContain("## Team missions");
	});

	test("the goal table is the formula's", () => {
		const rows = [...section.matchAll(ROW)];
		expect(rows.length).toBe(4);
		for (const [
			,
			from = "",
			to,
			factor = "",
			goal = "",
			playingTo = "",
		] of rows) {
			// "1 to 6" and "24 or more": every count of the row gives the same goal.
			const counts = [Number(from), Number(to ?? from)];
			if (from === String(MISSION_SCALE.maxHumans)) {
				counts.push(32);
			}
			for (const humans of counts) {
				expect(missionGoalFactor(humans)).toBe(Number(factor));
				expect(missionObjectiveGoal(TABLE_POINTS, humans)).toBe(Number(goal));
				expect(missionPlayingTo(humans)).toBe(Number(playingTo));
			}
		}
		expect(section).toContain(`Objective of ${TABLE_POINTS} points`);
	});

	test("the rules quote the tuning", () => {
		expect(section).toContain(
			`tuned for **${MISSION_SCALE.referenceHumans} players**`
		);
		expect(section).toContain(`× players ÷ ${MISSION_SCALE.referenceHumans}`);
		expect(section).toContain(`**${MISSION_SCALE.scorePerHuman} × players**`);
		expect(section).toContain(
			`from **${MISSION_SCALE.minHumans}** up to **${MISSION_SCALE.maxHumans}**`
		);
		expect(section).toContain(
			`Every **${MISSION_SCALE.raiseIntervalSeconds} seconds**`
		);
		expect(section).toContain(
			`goal raised to ${missionObjectiveGoal(TABLE_POINTS, 18)}`
		);
		expect(section).toContain(
			`"Goal ${missionObjectiveGoal(TABLE_POINTS, 18)} (18 players)"`
		);
	});

	test("the mission limits match MISSIONS", () => {
		expect(section).toContain(`at least **${MISSIONS.minPlayers} players**`);
		expect(section).toContain(`last **${MISSIONS.maxSeconds / 60} minutes**`);
		expect(section).toContain(
			`**${MISSIONS.rewardXp.toLocaleString("en-US")} XP**`
		);
		expect(section).toContain(
			`every **${MISSIONS.minIntervalSeconds / 60} minutes**`
		);
	});
});
