// The tournament form (#108): the two-week plan it starts with, a repeat on
// the same weekdays, and what it refuses before the server sees it.
import { describe, expect, test } from "bun:test";
import type { StaffTournament } from "@hype/contracts/tournaments-schemas";

import {
	keptTournamentDraft,
	newTournamentDraft,
	repeatedTournamentDraft,
	rewardsProblem,
	roundProblem,
	savedTournamentDraft,
	type TournamentDraft,
	tournamentInputOf,
	withRound,
	withTier,
} from "./draft";

/** A Wednesday. */
const NOW = new Date("2026-07-01T10:00:00.000Z");
const fresh = () => newTournamentDraft("UTC", NOW);

const saved = (draft: TournamentDraft): StaffTournament => {
	const input = tournamentInputOf(draft);
	if (!input) {
		throw new Error("the draft is not complete");
	}
	return {
		description: "",
		id: "a".repeat(24),
		name: input.name,
		paid: 0,
		players: 0,
		rewards: [],
		rewardsPaid: false,
		rounds: input.rounds.map((round) => ({
			advanced: null,
			endsAt: String(round.endsAt),
			entered: null,
			goal: round.task.goal,
			input: round.task as StaffTournament["rounds"][number]["input"],
			keep: round.keep,
			name: round.name,
			startsAt: String(round.startsAt),
			state: "done" as const,
			task: "",
		})),
		skipped: 0,
		status: "ended",
		version: "a".repeat(64),
		winner: null,
	};
};

describe("a new tournament", () => {
	test("has six rounds in two weeks from next Monday, without a problem", () => {
		const draft = fresh();
		expect(draft.rounds.map((round) => round.name)).toEqual([
			"Qualifier",
			"1st division",
			"2nd division",
			"Quarter finals",
			"Semi finals",
			"Final",
		]);
		expect(draft.rounds[0]?.startsAt).toBe("2026-07-06T00:00");
		expect(draft.rounds.at(-1)?.endsAt).toBe("2026-07-20T00:00");
		expect(draft.rounds.map((_, i) => roundProblem(draft, i))).toEqual(
			draft.rounds.map(() => null)
		);
		expect(tournamentInputOf(draft)?.rounds.map((round) => round.keep)).toEqual(
			[0, 0, 500, 100, 50, 1]
		);
	});

	test("a round that starts too early or has no date is refused", () => {
		const draft = fresh();
		const early = {
			...draft,
			rounds: draft.rounds.map((round, i) =>
				i === 1 ? { ...round, startsAt: "2026-07-08T12:00" } : round
			),
		};
		expect(roundProblem(early, 1)).toContain("after the one before it");
		const empty = {
			...draft,
			rounds: draft.rounds.map((round) => ({ ...round, endsAt: "" })),
		};
		expect(roundProblem(empty, 0)).toContain("starts and ends");
		expect(tournamentInputOf(empty)).toBeNull();
	});

	test("one more round makes a new final and opens the old one", () => {
		const rounds = withRound(fresh().rounds);
		expect(rounds).toHaveLength(7);
		expect(rounds.at(-2)?.keep).toBe("0");
		expect(rounds.at(-1)?.startsAt).toBe("2026-07-20T00:00");
	});
});

describe("running one again", () => {
	test("keeps the weekdays and starts after now and after the old one", () => {
		const old = saved(fresh());
		const soon = repeatedTournamentDraft(old, "UTC", NOW);
		expect(soon.rounds[0]?.startsAt).toBe("2026-07-27T00:00");
		expect(soon.rounds.some((round) => round.opened)).toBe(false);
		const later = repeatedTournamentDraft(
			old,
			"UTC",
			new Date("2026-08-05T10:00:00.000Z")
		);
		expect(later.rounds[0]?.startsAt).toBe("2026-08-10T00:00");
	});

	test("a round that opened is shown as fixed", () => {
		const draft = savedTournamentDraft(saved(fresh()), "UTC");
		expect(draft.rounds.every((round) => round.opened)).toBe(true);
	});
});

describe("a draft the tab kept", () => {
	test("is the same tournament, and a round added to it has its own key", () => {
		const typed = { ...fresh(), name: "Winter cup" };
		// After a refresh the keys are counted from the start again.
		const stored: TournamentDraft = JSON.parse(JSON.stringify(typed));
		const kept = keptTournamentDraft(stored);
		expect(tournamentInputOf(kept)).toEqual(tournamentInputOf(typed));
		const keys = [...typed.rounds, ...withRound(kept.rounds)].map(
			(round) => round.key
		);
		expect(new Set(keys).size).toBe(keys.length);
	});
});

describe("rewards", () => {
	test("need places in order and an item each", () => {
		const draft = { ...fresh(), rewards: withTier(withTier([])) };
		expect(draft.rewards.map((tier) => tier.from)).toEqual(["1", "2"]);
		expect(rewardsProblem(draft)).toContain("Add an item");
		const twice = {
			...draft,
			rewards: draft.rewards.map((tier) => ({ ...tier, from: "1", to: "1" })),
		};
		expect(rewardsProblem(twice)).toContain("one row only");
		expect(rewardsProblem(fresh())).toBeNull();
	});
});
