// The tracked list's items: a name for every kind and a link to the tab that
// lists the contract.
import { describe, expect, test } from "bun:test";

import type { HubContract } from "@hype/contracts/contracts-hub";

import { trackedCard, trackedTeam } from "./tracked-card";

const card = (over: Partial<HubContract>): HubContract => ({
	author: "Titan",
	claimedAt: null,
	completedAt: null,
	deadline: null,
	description: "",
	dropFeeCents: null,
	graceEndsAt: null,
	hard: false,
	id: "c",
	kind: "job",
	lastProgressAt: null,
	lateFeeCents: 0,
	level: 1,
	lockedReason: null,
	mode: "tasks",
	name: "Street Sweeper",
	offerEndsAt: null,
	pinned: true,
	playedSeconds: null,
	reportedByMe: false,
	reports: 0,
	rewards: [],
	score: 0,
	scoreGoal: 0,
	startedAt: null,
	status: "active",
	tasks: [],
	tier: null,
	timeLimitSeconds: null,
	...over,
});

const daily = (label: string | null) =>
	card({
		kind: "quest",
		name: "",
		tasks: [
			{
				goal: 25,
				id: "t",
				label,
				progress: 3,
				rule: {
					filter: null,
					module: "kill",
					moduleClass: "count",
					moduleDescription: "Kill a player",
				},
			},
		],
	});

describe("trackedCard", () => {
	test("a daily contract is named by its objective, on the Daily tab", () => {
		const ref = { id: "c", kind: "quest" as const };
		expect(trackedCard(ref, daily("Kill 25 medics"))).toMatchObject({
			goal: 25,
			href: "/contracts/daily?q=Kill%2025%20medics",
			name: "Kill 25 medics",
			progress: 3,
		});
		expect(trackedCard(ref, daily(null)).name).not.toBe("");
	});

	test("a contract links to the tab that lists it", () => {
		const href = (over: Partial<HubContract>) =>
			trackedCard({ id: "c", kind: "contract" }, card(over)).href;
		expect(href({ kind: "job" })).toBe("/contracts/market?q=Street%20Sweeper");
		expect(href({ kind: "side" })).toBe("/contracts/side?q=Street%20Sweeper");
		expect(href({ kind: "class" })).toBe("/contracts/elite?q=Street%20Sweeper");
		expect(href({ guildContractId: "g" })).toBe("/contracts/guild");
		expect(trackedTeam({ id: "c", kind: "team" }).href).toBe("/contracts/team");
	});
});
