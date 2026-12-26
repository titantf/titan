import { describe, expect, test } from "bun:test";
import type {
	ChallengeState,
	ChallengeTargets,
} from "@hype/contracts/challenge-now";
import { INTERESTED_NEEDED, MVM_TEAM } from "@hype/contracts/interested-limits";

import type { PingReading } from "@/lib/ping/use-pings";

import {
	canChallenge,
	challengeNews,
	contractNeeds,
	contractTarget,
	endedWords,
	isAskedFor,
	pingPoints,
	pingsOf,
	waitingWords,
} from "./challenge-model";

const DECOY = {
	kind: "mission",
	map: "mvm_decoy",
	mission: "mvm_decoy_advanced",
} as const;

const targets: ChallengeTargets = {
	missions: { mvm_decoy: ["mvm_decoy", "mvm_decoy_advanced"] },
	on: true,
	places: [{ maps: ["mvm_decoy"], modes: ["MvM"] }],
	servers: [
		{ id: "a", pingUrl: "https://ping-a.titan.tf/", region: "" },
		{ id: "b", pingUrl: "https://ping-b.titan.tf/", region: "" },
		{ id: "c", pingUrl: "https://ping-a.titan.tf/", region: "" },
	],
};

const state = (over: Partial<ChallengeState> = {}): ChallengeState => ({
	joinedAt: "2026-12-24T10:00:00.000Z",
	line: 1,
	map: "",
	match: null,
	server: "",
	state: "waiting",
	target: DECOY,
	title: "Disk Deletion",
	...over,
});
const ready = (id: string, server: string) =>
	state({
		match: {
			connectUrl: "steam://connect/203.0.113.7:27015",
			id,
			map: "Decoy",
			reservedUntil: "2026-12-24T10:04:00.000Z",
			server,
		},
		server,
		state: "ready",
	});

describe("the button", () => {
	test("shows only for what a server can run", () => {
		expect(canChallenge(targets, DECOY)).toBe(true);
		expect(canChallenge(targets, { ...DECOY, mission: "mvm_x" })).toBe(false);
		expect(canChallenge({ ...targets, on: false }, DECOY)).toBe(false);
		expect(canChallenge(undefined, DECOY)).toBe(false);
	});

	test("knows its own request, also written in another case", () => {
		expect(isAskedFor(state(), { ...DECOY, map: "MVM_Decoy" })).toBe(true);
		expect(isAskedFor(state(), { ...DECOY, mission: "mvm_decoy" })).toBe(false);
		expect(isAskedFor(state({ state: "expired" }), DECOY)).toBe(false);
	});
});

describe("contractTarget", () => {
	const task = (pattern: string, progress = 0) => ({
		goal: 5,
		progress,
		rule: { filter: { maps: { any: [{ match: "exact" as const, pattern }] } } },
	});
	const anywhere = { goal: 5, progress: 0, rule: { filter: null } };

	test("is the first open task that asks for a place we have", () => {
		const tasks = [anywhere, task("mvm_mars"), task("mvm_decoy")];
		expect(contractTarget({ mode: "all", tasks }, targets)).toMatchObject({
			kind: "rule",
			maps: { any: [{ pattern: "mvm_decoy" }] },
		});
	});

	test("is nothing for a finished task or one that counts anywhere", () => {
		const done = { mode: "all", tasks: [task("mvm_decoy", 5)] };
		expect(contractTarget(done, targets)).toBeNull();
		expect(contractTarget({ ...done, mode: "score" }, targets)).not.toBeNull();
		expect(
			contractTarget({ mode: "all", tasks: [anywhere] }, targets)
		).toBeNull();
	});

	test("wants a full team for MvM, and nobody when it cannot be played", () => {
		const needs = (...tasks: Parameters<typeof contractNeeds>[0]["tasks"]) =>
			contractNeeds({ mode: "all", tasks }, targets);
		expect(needs(task("mvm_decoy"))).toBe(MVM_TEAM);
		expect(needs(anywhere)).toBe(INTERESTED_NEEDED);
		expect(needs(task("mvm_mars"), anywhere)).toBe(INTERESTED_NEEDED);
		expect(needs(task("mvm_mars"))).toBeNull();
		expect(needs(task("mvm_decoy", 5))).toBeNull();
		expect(needs()).toBeNull();
		const more = {
			...targets,
			places: [...targets.places, { maps: ["pl_upward"], modes: ["Payload"] }],
		};
		const upward = { mode: "all", tasks: [task("pl_upward")] };
		expect(contractNeeds(upward, more)).toBe(INTERESTED_NEEDED);
		expect(contractNeeds(upward, undefined)).toBeNull();
	});
});

describe("pings", () => {
	test("every point is measured once and counts for all its servers", () => {
		const [a = "", b = ""] = pingPoints(targets);
		expect(pingPoints(targets)).toHaveLength(2);
		const good = { at: 1, jitter: 1, ms: 41.6, samples: 3 };
		const readings = new Map<string, PingReading>([
			[a, { ...good, status: "ok" }],
			[b, { at: 1, status: "failed" }],
		]);
		expect(pingsOf(targets, readings)).toEqual({ a: 42, c: 42 });
		readings.set(b, { last: good, status: "measuring" });
		expect(pingsOf(targets, readings)).toEqual({ a: 42, b: 42, c: 42 });
	});
});

describe("the bar", () => {
	test("says the place in line, then the server that changes", () => {
		expect(waitingWords(state({ line: 3 }), 65_000)).toEqual({
			line: "No free server. You are number 3 in line · 1:05",
			title: "In line for Disk Deletion",
		});
		expect(waitingWords(state(), 5000).line).toBe(
			"No free server. You get the next one · 0:05"
		);
		const changing = state({
			map: "Decoy",
			server: "EU #1",
			state: "changing",
		});
		expect(waitingWords(changing, 5000)).toEqual({
			line: "Loading Decoy · about a minute · 0:05",
			title: "EU #1 gets ready for Disk Deletion",
		});
	});

	test("says how it ended, and nothing for an arrival", () => {
		expect(endedWords(state({ state: "failed" }))?.title).toBe(
			"Disk Deletion did not start"
		);
		expect(
			endedWords({ ...ready("1", "EU #1"), state: "expired" })?.title
		).toBe("EU #1 is free again");
		expect(endedWords({ ...ready("1", "EU #1"), state: "arrived" })).toBeNull();
	});
});

describe("challengeNews", () => {
	test("tells when the kept server is gone", () => {
		const before = ready("1", "EU #1");
		expect(challengeNews(before, state())).toEqual({
			description: "You get the next free one.",
			title: "EU #1 is not free any more",
		});
		expect(challengeNews(before, ready("2", "EU #2"))?.description).toBe(
			"You go to EU #2 instead."
		);
		expect(challengeNews(before, before)).toBeNull();
	});

	test("tells who plays it already, but not who just arrived", () => {
		const arrived = { ...ready("1", "EU #1"), state: "arrived" as const };
		expect(challengeNews(undefined, arrived)?.title).toBe(
			"You are on EU #1 already"
		);
		expect(challengeNews(ready("1", "EU #1"), arrived)).toBeNull();
	});
});
