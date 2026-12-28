/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import {
	MISSION_LIST_SORTS,
	MISSION_OWN_SORTS,
	MISSION_STATES,
} from "@hype/contracts/mission-list";

import {
	DEFAULT_MISSION_LIST,
	MISSION_SEARCH_MAX,
	missionListApi,
	missionListHref,
	missionListQuery,
	parseMissionList,
} from "./url-state";

/** A choice of every filter. */
const EVERY = {
	group: "none",
	live: "1",
	map: "mvm_decoy",
	mode: "x1000",
	page: "3",
	q: "doom",
	records: "without",
	sort: "newest",
	tier: "expert",
	waves: "7",
	yours: "chests",
};

describe("the address of the missions", () => {
	test("every filter is read and written the same", () => {
		const state = parseMissionList(EVERY, true);
		expect(state).toEqual({
			...DEFAULT_MISSION_LIST,
			...(EVERY as object),
			page: 3,
		});
		expect(missionListQuery(state)).toEqual(EVERY);
	});

	test("the defaults are not in the address", () => {
		const state = parseMissionList({}, true);
		expect(state).toEqual(DEFAULT_MISSION_LIST);
		expect(missionListHref("/missions", state)).toBe("/missions");
	});

	test("what cannot be is left out", () => {
		const bad = Object.fromEntries(
			Object.keys(EVERY).map((key) => [key, "a b/<c>"])
		);
		expect(parseMissionList({ ...bad, q: "" }, true)).toEqual(
			DEFAULT_MISSION_LIST
		);
		for (const waves of ["0", "-1", "1001", "7.5"]) {
			expect(parseMissionList({ waves }, true).waves, waves).toBe("");
		}
		expect(parseMissionList({ q: "a".repeat(500) }, true).q).toHaveLength(
			MISSION_SEARCH_MAX
		);
		expect(parseMissionList({ map: "MVM_Decoy" }, true).map).toBe("mvm_decoy");
	});

	test("every order", () => {
		for (const sort of MISSION_LIST_SORTS) {
			expect(parseMissionList({ sort }, true).sort).toBe(sort);
			expect(parseMissionList({ sort }, false).sort).toBe(sort);
		}
	});

	test("a shared link with own choices still opens signed out", () => {
		for (const sort of MISSION_OWN_SORTS) {
			expect(parseMissionList({ sort }, true).sort).toBe(sort);
			expect(parseMissionList({ sort }, false).sort).toBe("runs");
		}
		for (const yours of MISSION_STATES) {
			expect(parseMissionList({ yours }, true).yours).toBe(yours);
			expect(parseMissionList({ yours }, false).yours).toBe("");
		}
		const shared = { map: "mvm_decoy", sort: "rank", yours: "stars" };
		expect(missionListQuery(parseMissionList(shared, false))).toEqual({
			map: "mvm_decoy",
		});
	});

	test("a new choice starts at the first page", () => {
		const state = parseMissionList({ page: "3", q: "doom" }, false);
		expect(missionListHref("/missions", state, { tier: "expert" })).toBe(
			"/missions?q=doom&tier=expert"
		);
		expect(missionListHref("/missions", state, { page: 4 })).toBe(
			"/missions?page=4&q=doom"
		);
	});
});

test("the list of a player, and the one of everybody", () => {
	expect(missionListApi("76561198000000001")).toBe(
		"/api/social/profiles/76561198000000001/missions/list"
	);
	expect(missionListApi(null)).toBe("/api/stats/leaderboards/missions/list");
});
