// The finished MvM runs (#1893): addresses, choices, words and steps.
import { describe, expect, test } from "bun:test";
import type { MissionRunTry } from "@hype/contracts/mission-runs";
import type { MissionTimeMission } from "@hype/contracts/mission-times";

import {
	missionRunHref,
	missionRunsHref,
	missionRunsQuery,
	missionRunsView,
	missionSteps,
	modeLabel,
	playedWaves,
	runSortOptions,
	unrankedText,
} from "./mission-runs";

const SERVER = "6769f0000000000000000abc";

describe("the choices of the list", () => {
	test("come from the address and go back into it", () => {
		const params = {
			class: "medic",
			invalid: "1",
			map: "MVM_Coaltown",
			mission: "MVM_Coaltown_Advanced",
			mode: "x1000",
			page: "3",
			q: " silence ",
			server: SERVER.toUpperCase(),
			sort: "fastest",
			team: "6",
			tier: "expert",
		};
		const view = missionRunsView(params);
		expect(view).toEqual({
			class: "medic",
			invalid: true,
			map: "mvm_coaltown",
			mission: "mvm_coaltown_advanced",
			mode: "x1000",
			page: 3,
			q: "silence",
			server: SERVER,
			sort: "fastest",
			team: "6",
			tier: "expert",
		});
		expect(missionRunsView(missionRunsQuery(view))).toEqual(view);
	});

	test("one that cannot be is left out", () => {
		const view = missionRunsView({
			class: "civilian",
			map: "a b/c",
			mission: "../x",
			mode: "fast",
			page: "-4",
			server: "hk",
			sort: "slowest",
			team: "11",
			tier: "easy-peasy",
		});
		expect(missionRunsQuery(view)).toEqual({});
		expect(String(missionRunsHref(view))).toBe("/missions/runs");
		expect(missionRunsView({ page: "99999" }).page).toBe(1000);
	});

	test("the fastest first only within one mission", () => {
		expect(missionRunsView({ sort: "fastest" }).sort).toBe("newest");
		expect(missionRunsView({ sort: "stars" }).sort).toBe("stars");
		const labels = (mission: string) =>
			runSortOptions(mission).map(({ value }) => value);
		expect(labels("")).toEqual(["newest", "stars"]);
		expect(labels("mvm_coaltown")).toEqual(["newest", "fastest", "stars"]);
	});

	test("a link to the runs of a map, and to one run", () => {
		expect(String(missionRunsHref({ map: "mvm_coaltown" }))).toBe(
			"/missions/runs?map=mvm_coaltown"
		);
		expect(String(missionRunHref(SERVER))).toBe(`/missions/run/${SERVER}`);
	});
});

describe("words", () => {
	test("why a run has no rank", () => {
		expect(unrankedText({ status: "ranked" })).toBeNull();
		expect(unrankedText({ status: "older" })).toBe(
			"From before the ranked rules"
		);
		expect(unrankedText({ status: "unranked", unranked: "late" })).toBe(
			"Not ranked: Started after wave 1"
		);
		expect(unrankedText({ status: "unranked" })).toBe("Not ranked");
		expect(unrankedText({ status: "invalid" })).toBe("Invalid");
	});

	test("every mode has the name of its board", () => {
		expect(modeLabel("x1000")).not.toBe("");
		expect(modeLabel("normal")).not.toBe("normal");
	});
});

describe("waves of a run", () => {
	const one = (wave: number, won: boolean): MissionRunTry => ({
		playedAt: `2026-12-24T10:0${wave}:00.000Z`,
		players: [],
		seconds: 60,
		wave,
		won,
	});

	test("lost tries stand with the wave they were lost on", () => {
		const waves = playedWaves({
			tries: [one(1, true), one(2, false), one(2, false), one(2, true)],
		});
		expect(waves.map(({ lost, wave }) => [wave, lost])).toEqual([
			[1, 0],
			[2, 2],
		]);
		expect(waves[1]?.tries).toHaveLength(3);
		expect(waves[1]?.won?.won).toBe(true);
	});

	test("a wave nobody won has no winning try", () => {
		expect(playedWaves({ tries: [one(1, false)] })[0]?.won).toBeUndefined();
		expect(playedWaves({ tries: [] })).toEqual([]);
	});
});

describe("the missions before and after", () => {
	const mission = (id: string, map: string) =>
		({ id, map, name: id }) as MissionTimeMission;
	const coal = mission("coal_a", "mvm_coaltown");
	const coalToo = mission("coal_b", "mvm_coaltown");
	const big = mission("big", "mvm_bigrock");
	const rot = mission("rot", "mvm_rottenburg");

	test("go by map, and the map's own missions are there once", () => {
		const steps = missionSteps(coalToo, [coal, coalToo], [rot, coal, big]);
		expect(steps.list.map(({ id }) => id)).toEqual([
			"big",
			"coal_a",
			"coal_b",
			"rot",
		]);
		expect(steps.previous?.id).toBe("coal_a");
		expect(steps.next?.id).toBe("rot");
	});

	test("end at the first and the last", () => {
		expect(missionSteps(big, [big], [rot]).previous).toBeNull();
		expect(missionSteps(rot, [], [big]).next).toBeNull();
		expect(missionSteps(rot, [], [big]).list).toHaveLength(2);
	});
});
