// The MvM records page (#1443): its links, labels and extra columns.
import { describe, expect, test } from "bun:test";
import {
	type MissionTimeMission,
	type MissionTimeRow,
	missionTimeGroup,
} from "@hype/contracts/mission-times";

import { missionMapHref } from "./mission-path";
import {
	afkText,
	bestTime,
	invalidText,
	isNamed,
	joinedMidway,
	missionChoices,
	missionDescription,
	missionTime,
	missionTimesHref,
	modsText,
	mostStars,
	runColumns,
	teamLabel,
	versionText,
} from "./mission-times";

const row = (extra: Partial<MissionTimeRow> = {}): MissionTimeRow => ({
	completedAt: "2026-12-20T10:00:00.000Z",
	id: "6769f0000000000000000001",
	lostTries: 0,
	players: [],
	rank: 1,
	seconds: 252,
	teamSize: 1,
	waveTimes: [],
	...extra,
});

describe("the most stars of a mission", () => {
	const normal = missionTimeGroup();
	const x1000 = missionTimeGroup(true);

	test("are of any difficulty, and a tie goes to the one shown", () => {
		const stars = { bestSeconds: 3, x1000BestSeconds: 4 };
		expect(mostStars(stars, normal)).toEqual({ group: x1000, stars: 4 });
		const same = { bestSeconds: 4, x1000BestSeconds: 4 };
		expect(mostStars(same, normal)).toEqual({ group: normal, stars: 4 });
		expect(mostStars(same, x1000)).toEqual({ group: x1000, stars: 4 });
	});

	test("are nothing without a run with stars", () => {
		expect(mostStars(undefined, normal)).toBeNull();
		expect(mostStars({}, normal)).toBeNull();
	});
});

describe("addresses", () => {
	test("the choices of a board, without the ones that cannot be", () => {
		const good = {
			extended: "1",
			invalid: "1",
			season: "2",
			team: "4",
			version: "x1000:2",
			x1000: "0",
		};
		expect(missionChoices({ ...good, page: "3" })).toEqual(good);
		expect(missionChoices({ version: "unknown" })).toEqual({
			version: "unknown",
		});
		expect(
			missionChoices({
				extended: "",
				invalid: "yes",
				season: "abc",
				team: "0",
				version: "nothing:1",
				x1000: "true",
			})
		).toEqual({});
		expect(missionChoices({ season: "1001", team: "101" })).toEqual({});
	});

	test("a map, in any case the game names it", () => {
		expect(String(missionMapHref("MVM_Coaltown"))).toBe(
			"/leaderboards/missions?map=mvm_coaltown"
		);
	});

	test("a mission, with only what was chosen", () => {
		expect(String(missionTimesHref("mvm_coaltown"))).toBe(
			"/leaderboards/missions/mvm_coaltown"
		);
		expect(
			String(
				missionTimesHref("mvm_coaltown", { season: 3, team: 1, x1000: true })
			)
		).toBe("/leaderboards/missions/mvm_coaltown?season=3&team=1&x1000=1");
		expect(
			String(missionTimesHref("mvm_coaltown", { team: null, x1000: false }))
		).toBe("/leaderboards/missions/mvm_coaltown?x1000=0");
		expect(
			String(missionTimesHref("mvm_coaltown", { extended: true, x1000: false }))
		).toBe("/leaderboards/missions/mvm_coaltown?extended=1");
		expect(
			String(missionTimesHref("mvm_coaltown", { extended: true, x1000: true }))
		).toBe("/leaderboards/missions/mvm_coaltown?x1000=1&extended=1");
		expect(
			String(
				missionTimesHref("mvm_coaltown", {
					invalid: true,
					version: "x1000:2",
					x1000: true,
				})
			)
		).toBe(
			"/leaderboards/missions/mvm_coaltown?x1000=1&invalid=1&version=x1000%3A2"
		);
		expect(
			String(
				missionTimesHref("mvm_coaltown", { invalid: false, version: null })
			)
		).toBe("/leaderboards/missions/mvm_coaltown");
	});
});

describe("labels", () => {
	test("one player is solo", () => {
		expect(teamLabel(1)).toBe("Solo");
		expect(teamLabel(4)).toBe("4 players");
	});

	test("a time just under a minute rounds up to the next one", () => {
		expect(missionTime(599.852)).toBe("10:00");
		expect(missionTime(3599.7)).toBe("1:00:00");
		expect(missionTime(528.931)).toBe("8:49");
	});

	test("a time saved in milliseconds shows them, like in the game", () => {
		expect(missionTime(1294.567, true)).toBe("21:34.567");
		expect(missionTime(3723.004, true)).toBe("1:02:03.004");
		expect(missionTime(45, true)).toBe("0:45.000");
		expect(missionTime(59.9996, true)).toBe("1:00.000");
		// An older one next to it has no made-up milliseconds.
		expect(missionTime(1294)).toBe("21:34");
	});

	test("why a run does not count, and since when", () => {
		expect(invalidText({ reason: "cash", wave: 3 })).toBe(
			"Cash set by command, wave 3"
		);
		expect(invalidText({ reason: "cheats", wave: 0 })).toBe(
			"Cheats were on, before wave 1"
		);
		expect(invalidText({ reason: "staff" })).toBe("Marked by staff");
	});

	test("the weapon lists of a run, and an x1000 run that never said", () => {
		const lists = [
			{ list: "x1000", version: 2 },
			{ list: "x1000-mvm", version: 0 },
		] as const;
		expect(versionText({ versions: { lists: [...lists] } }, true)).toBe(
			"x1000 base v2, x1000 MvM v0"
		);
		expect(versionText({}, true)).toBe("Version unknown");
		expect(versionText({}, false)).toBeNull();
		expect(versionText({ versions: { lists: [] } }, false)).toBeNull();
	});

	test("the run modifiers by their names", () => {
		expect(modsText({ mods: ["fast", "chaos"] })).toBe("Fast mode, Chaos");
		expect(modsText({ mods: ["new_one"] })).toBe("new_one");
		expect(modsText({})).toBeNull();
	});

	test("a Steam ID with its last digit cut off names nobody", () => {
		expect(isNamed({ player: null, steamId: "76561190000000001" })).toBe(true);
		expect(isNamed({ player: null, steamId: "7656119000000000" })).toBe(false);
	});

	test("the best time says when it is not a normal one", () => {
		const none = {
			bestSeconds: null,
			exact: [],
			extendedBestSeconds: null,
			extendedX1000BestSeconds: null,
			x1000BestSeconds: null,
		};
		expect(bestTime(none)).toBeNull();
		expect(bestTime({ ...none, extendedX1000BestSeconds: 312 })).toBe(
			"5:12 (x1000, extended upgrades)"
		);
		expect(bestTime({ ...none, extendedBestSeconds: 312 })).toBe(
			"5:12 (extended upgrades)"
		);
		expect(
			bestTime({ ...none, extendedBestSeconds: 200, x1000BestSeconds: 312 })
		).toBe("5:12 (x1000)");
		expect(bestTime({ ...none, bestSeconds: 252, x1000BestSeconds: 200 })).toBe(
			"4:12"
		);
		expect(
			bestTime({
				...none,
				bestSeconds: 252.5,
				exact: ["bestSeconds"],
				x1000BestSeconds: 200,
			})
		).toBe("4:12.500");
	});
});

describe("the words under a link to a mission", () => {
	const mission: MissionTimeMission = {
		bestSeconds: 252,
		exact: [],
		extendedBestSeconds: null,
		extendedX1000BestSeconds: null,
		id: "mvm_coaltown",
		map: "mvm_coaltown",
		name: "Crash Course",
		runs: 2,
		tier: "normal",
		waves: 6,
		x1000BestSeconds: null,
	};

	test("have the best time", () => {
		expect(missionDescription(mission)).toBe(
			"Best time on Crash Course (Coal Town) on Titan: 4:12. See the fastest teams and the best time of each wave."
		);
	});

	test("name no fastest team when there is none", () => {
		expect(missionDescription({ ...mission, bestSeconds: null, runs: 0 })).toBe(
			"Crash Course (Coal Town) on Titan: nobody has a ranked time yet. See the rewards and where to play it."
		);
	});
});

describe("time away (#1985)", () => {
	const afk = { counts: true, of: 660, seconds: 240 };

	test("says how long, and what does not count", () => {
		expect(afkText(afk)).toBe("4 min of 11 min");
		expect(afkText({ ...afk, waves: 1 })).toBe(
			"4 min of 11 min, 1 wave does not count for them"
		);
		expect(afkText({ ...afk, waves: 3 })).toBe(
			"4 min of 11 min, 3 waves do not count for them"
		);
		expect(afkText({ counts: false, of: 90, seconds: 50, waves: 3 })).toBe(
			"50 s of 2 min, does not count for them"
		);
	});

	test("a wave they were AFK in is not one they missed", () => {
		const player = {
			afk: { ...afk, waves: 3 },
			player: null,
			steamId: "76561198000000001",
		};
		expect(joinedMidway({ ...player, wavesPlayed: 7 }, 10)).toBeNull();
		expect(joinedMidway({ ...player, wavesPlayed: 5 }, 10)).toBe(
			"Joined midway, 8 of 10 waves"
		);
	});
});

describe("joined midway", () => {
	const player = { player: null, steamId: "76561198700000001" };

	test("a player of fewer waves than the run had", () => {
		expect(joinedMidway({ ...player, wavesPlayed: 7 }, 10)).toBe(
			"Joined midway, 7 of 10 waves"
		);
	});

	test("nothing for the whole run, or when the waves are unknown", () => {
		expect(joinedMidway({ ...player, wavesPlayed: 10 }, 10)).toBeNull();
		expect(joinedMidway(player, 10)).toBeNull();
		expect(joinedMidway({ ...player, wavesPlayed: 7 }, undefined)).toBeNull();
	});
});

describe("extra columns", () => {
	test("none until a run was saved with it", () => {
		const none = { creditGrade: false, lostTries: false, stars: false };
		expect(runColumns([])).toEqual(none);
		expect(runColumns([row()])).toEqual(none);
		expect(runColumns([row(), row({ stars: 1 })])).toEqual({
			...none,
			stars: true,
		});
		expect(runColumns([row({ creditGrade: "A", lostTries: 2 })])).toEqual({
			creditGrade: true,
			lostTries: true,
			stars: false,
		});
	});
});
