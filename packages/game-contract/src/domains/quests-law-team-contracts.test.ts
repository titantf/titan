import { describe, expect, test } from "bun:test";

import { MISSIONS } from "./quests-law";
import { SIDEQUEST_KINDS } from "./quests-law-sidequests";
import {
	TEAM_CONTRACT_DIFFICULTIES,
	TEAM_CONTRACT_DIFFICULTY,
	TEAM_CONTRACT_ENTRIES,
	TEAM_CONTRACT_REWARDS,
	TeamContractCompletePayload,
	TeamContractStartPayload,
	teamContractReward,
	teamContractRewardsTuning,
} from "./quests-law-team-contracts";

const A = "76561198000004321";

const won = {
	contributors: [A],
	entry: "escort",
	outcome: "won",
	runKey: "tc-1766300000-ab12",
	startedAt: 1_766_300_000,
	team: "red",
} as const;

const objectives = {
	goals: [50],
	mode: "single",
	objectives: ["kills"],
	peakHumans: 12,
} as const;

const ok = (payload: unknown) =>
	TeamContractCompletePayload.safeParse(payload).success;

describe("team contract pool (#1251)", () => {
	test("holds the goal contract and every former side quest once", () => {
		expect([...TEAM_CONTRACT_ENTRIES]).toEqual(["goal", ...SIDEQUEST_KINDS]);
		expect(Object.keys(TEAM_CONTRACT_DIFFICULTY).sort()).toEqual(
			[...TEAM_CONTRACT_ENTRIES].sort()
		);
	});

	test("pays more XP and a better item chance the harder it is", () => {
		const rows = TEAM_CONTRACT_DIFFICULTIES.map((d) => ({
			item: TEAM_CONTRACT_REWARDS[`${d}ItemPercent` as const],
			xp: TEAM_CONTRACT_REWARDS[`${d}Xp` as const],
		}));
		for (let i = 1; i < rows.length; i += 1) {
			expect(rows[i]?.xp ?? 0).toBeGreaterThan(rows[i - 1]?.xp ?? 0);
			expect(rows[i]?.item ?? 0).toBeGreaterThan(rows[i - 1]?.item ?? 0);
		}
	});

	test("a goal contract keeps the team mission's reward", () => {
		expect(teamContractReward("goal")).toEqual({
			difficulty: "epic",
			itemPercent: 100,
			xp: MISSIONS.rewardXp,
		});
	});

	test("the plugin stocks list every entry that is not easy", () => {
		for (const entry of TEAM_CONTRACT_ENTRIES) {
			if (TEAM_CONTRACT_DIFFICULTY[entry] !== "easy") {
				expect(teamContractRewardsTuning.sourcepawn).toMatch(
					new RegExp(`[,"]${entry},`)
				);
			}
		}
	});
});

describe("team contract payloads (#1251)", () => {
	test("a goal contract starts for both teams, a one-team run for its team", () => {
		const start = {
			endsAt: 1_766_300_060,
			entry: "escort",
			goal: "Walk the Civilian to the marker",
			runKey: won.runKey,
			startedAt: won.startedAt,
			team: "red",
		};
		expect(TeamContractStartPayload.safeParse(start).success).toBe(true);
		expect(
			TeamContractStartPayload.safeParse({ ...start, entry: "goal" }).success
		).toBe(false);
		expect(
			TeamContractStartPayload.safeParse({
				...start,
				entry: "goal",
				team: "both",
			}).success
		).toBe(true);
	});

	test("a won contract names the winning team, a failed one may not", () => {
		expect(ok(won)).toBe(true);
		expect(ok({ ...won, team: "both" })).toBe(false);
		expect(ok({ ...won, outcome: "failed", team: "both" })).toBe(true);
	});

	test("a boss both teams beat together is won by both (#1274)", () => {
		expect(ok({ ...won, entry: "tank", team: "both" })).toBe(true);
	});

	test("only a won goal contract carries objectives", () => {
		expect(ok({ ...won, entry: "goal", objectives })).toBe(true);
		expect(ok({ ...won, entry: "goal" })).toBe(false);
		expect(ok({ ...won, objectives })).toBe(false);
		expect(
			ok({ ...won, entry: "goal", objectives, outcome: "failed", team: "both" })
		).toBe(false);
	});

	test("takes as many objectives as a team mission has", () => {
		const many = (count: number) => ({
			...won,
			entry: "goal",
			objectives: {
				...objectives,
				goals: Array.from({ length: count }, () => 5),
				objectives: Array.from({ length: count }, (_, i) => `k${i}`),
			},
		});
		expect(ok(many(MISSIONS.maxObjectives))).toBe(true);
		expect(ok(many(MISSIONS.maxObjectives + 1))).toBe(false);
	});
});
