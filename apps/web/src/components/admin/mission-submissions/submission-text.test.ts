/// <reference types="bun" />

// The words and sums of /admin/mission-submissions (#1490).
import { describe, expect, test } from "bun:test";
import {
	MISSION_SUBMISSION_RESULTS,
	type MissionSubmissionServer,
} from "@hype/contracts/mission-submissions";
import {
	type MissionTargetRow,
	missionTargetKey,
} from "@hype/contracts/staff-mission-pools";

import {
	mapState,
	poolNote,
	readStatus,
	resultLines,
	STATUS_CHIPS,
	serversByMap,
	serversReached,
	submissionHref,
	targetGroups,
	warningsOn,
	waveText,
	waveTotals,
} from "./submission-text";

const server = (
	id: string,
	hasMap: boolean | null,
	warnings: string[] = []
): MissionSubmissionServer => ({
	hasMap,
	id,
	name: `Server ${id}`,
	warnings: warnings.map((text) => ({
		kind: "nav" as const,
		map: "mvm_decoy",
		text,
	})),
});

const EVERYWHERE: MissionTargetRow = {
	name: "All servers",
	poolId: null,
	poolName: null,
	serverIds: ["a", "b", "c"],
	target: { scope: "global" },
};
const TEMPLATE: MissionTargetRow = {
	name: "MvM template",
	poolId: "p1",
	poolName: "MvM nights",
	serverIds: ["a", "b"],
	target: { scope: "template", templateId: "t1" },
};
const ONE: MissionTargetRow = {
	name: "Server a",
	poolId: null,
	poolName: null,
	serverIds: ["a"],
	target: { scope: "server", serverId: "a" },
};
const ROWS = [EVERYWHERE, TEMPLATE, ONE];
const keys = (...rows: MissionTargetRow[]) =>
	new Set(rows.map((row) => missionTargetKey(row.target)));

describe("status filter", () => {
	test("every status has a chip, and an unknown one shows pending", () => {
		expect(STATUS_CHIPS.map(({ value }) => value)).toEqual([
			...MISSION_SUBMISSION_RESULTS,
		]);
		expect(readStatus("closed_mod")).toBe("closed_mod");
		expect(readStatus("approved")).toBe("pending");
		expect(readStatus("")).toBe("pending");
	});

	test("a row opens its own page", () => {
		expect(String(submissionHref("65f0"))).toBe(
			"/admin/mission-submissions/65f0"
		);
	});
});

describe("waves", () => {
	const waves = [
		{ credits: 600, robots: 12, tanks: 1 },
		{ credits: 400, robots: 1, tanks: 0 },
	];

	test("tanks are named only when there are any", () => {
		expect(waves.map(waveText)).toEqual([
			"12 robots, 1 tank, 600 credits",
			"1 robot, 400 credits",
		]);
	});

	test("the totals add every wave", () => {
		expect(waveTotals(waves)).toEqual({ credits: 1000, robots: 13, tanks: 1 });
	});
});

describe("servers", () => {
	test("those with the map come first, those without it last", () => {
		const servers = [server("a", false), server("b", null), server("c", true)];
		expect(serversByMap(servers).map(({ id }) => id)).toEqual(["c", "b", "a"]);
	});

	test("no map pool is not the same as a missing map", () => {
		const labels = [true, false, null].map((has) => mapState(has).label);
		expect(new Set(labels).size).toBe(3);
	});

	test("a server reached twice counts once", () => {
		expect([...serversReached(ROWS, keys(TEMPLATE, ONE))]).toEqual(["a", "b"]);
		expect(serversReached(ROWS, new Set()).size).toBe(0);
	});

	test("warnings are of the picked servers, each one once", () => {
		const servers = [
			server("a", true, ["No nav file"]),
			server("b", true, ["No nav file", "No rafmod"]),
			server("c", true, ["Something else"]),
		];
		expect(warningsOn(servers, new Set(["a", "b"]))).toEqual([
			"No nav file",
			"No rafmod",
		]);
	});
});

describe("places", () => {
	test("empty groups are left out", () => {
		expect(targetGroups([EVERYWHERE, ONE]).map(({ label }) => label)).toEqual([
			"Everywhere",
			"Servers",
		]);
	});

	test("says which pool a place has", () => {
		expect(poolNote(TEMPLATE)).toContain("MvM nights");
		expect(poolNote(ONE)).toBe("Gets a new mission pool");
	});

	test("the result names new places, old places and the reach", () => {
		const result = { added: [TEMPLATE.target], alreadyThere: [ONE.target] };
		expect(resultLines(result, ROWS)).toEqual([
			"Added to the mission pool of: MvM template",
			"Already in the mission pool of: Server a",
			"2 servers play it from their next map change",
		]);
	});

	test("a place that did not load still has a name", () => {
		const result = { added: [ONE.target], alreadyThere: [] };
		expect(resultLines(result, [])).toEqual([
			"Added to the mission pool of: One server",
		]);
	});
});
