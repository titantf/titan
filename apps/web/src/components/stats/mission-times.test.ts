// The MvM mission times page (#1443): its links, labels and extra columns.
import { describe, expect, test } from "bun:test";
import type { MissionTimeRow } from "@hype/contracts/mission-times";

import {
	joinedMidway,
	missionLabel,
	missionTimesHref,
	runColumns,
} from "./mission-times";

const row = (extra: Partial<MissionTimeRow> = {}): MissionTimeRow => ({
	completedAt: "2026-12-20T10:00:00.000Z",
	players: [],
	rank: 1,
	seconds: 252,
	...extra,
});

describe("mission picker", () => {
	test("each mission has its own address", () => {
		expect(String(missionTimesHref("ep12b1"))).toBe(
			"/leaderboards/missions?mission=ep12b1"
		);
		expect(String(missionTimesHref("ep2", true))).toBe(
			"/leaderboards/missions?mission=ep2&x1000=1"
		);
		expect(String(missionTimesHref("ep2", false))).toBe(
			"/leaderboards/missions?mission=ep2&x1000=0"
		);
	});

	test("the best time stands behind the name when there is one", () => {
		const mission = {
			bestSeconds: null,
			id: "ep2",
			name: "Escape",
			x1000BestSeconds: null,
		};
		expect(missionLabel({ ...mission, bestSeconds: 252 }, false)).toBe(
			"Escape (04:12)"
		);
		expect(missionLabel(mission, false)).toBe("Escape");
		expect(missionLabel(mission, true)).toBe("Escape");
	});

	test("the x1000 time says so, and stands on the board the mission opens", () => {
		const both = {
			bestSeconds: 252,
			id: "ep2",
			name: "Escape",
			x1000BestSeconds: 312,
		};
		expect(missionLabel(both, false)).toBe("Escape (04:12)");
		expect(missionLabel(both, true)).toBe("Escape (x1000, 05:12)");
		// No x1000 time: the normal board opens. No normal time: the x1000 one.
		expect(missionLabel({ ...both, x1000BestSeconds: null }, true)).toBe(
			"Escape (04:12)"
		);
		expect(missionLabel({ ...both, bestSeconds: null }, false)).toBe(
			"Escape (x1000, 05:12)"
		);
	});
});

describe("joined midway", () => {
	const player = { player: null, steamId: "76561198700000001" };

	test("a player of fewer waves than the run had", () => {
		expect(
			joinedMidway({ ...player, wavesPlayed: 7 }, row({ waves: 10 }))
		).toBe("Joined midway, 7 of 10 waves");
	});

	test("nothing for the whole run, or when the waves are unknown", () => {
		expect(
			joinedMidway({ ...player, wavesPlayed: 10 }, row({ waves: 10 }))
		).toBeNull();
		expect(joinedMidway(player, row({ waves: 10 }))).toBeNull();
		expect(joinedMidway({ ...player, wavesPlayed: 7 }, row())).toBeNull();
	});
});

describe("stars and credit grade", () => {
	test("no column until a run was saved with one", () => {
		expect(runColumns([])).toEqual({ creditGrade: false, stars: false });
		expect(runColumns([row()])).toEqual({ creditGrade: false, stars: false });
		expect(runColumns([row(), row({ stars: 0 })])).toEqual({
			creditGrade: false,
			stars: true,
		});
		expect(runColumns([row({ creditGrade: "A" })])).toEqual({
			creditGrade: true,
			stars: false,
		});
	});
});
