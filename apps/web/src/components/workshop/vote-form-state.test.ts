/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import type { VoteDetail } from "./types";
import { initialVoteForm, keptVoteForm, voteVersion } from "./vote-form-state";

const ZONE = "UTC";

const saved = (endsAt: string | null, title = "Next map?") =>
	({
		options: [{ text: "Dustbowl" }, { text: "Upward" }],
		vote: {
			allowMultiple: false,
			allowVotingTickets: false,
			banner: "",
			category: "none",
			description: "Pick one.",
			endsAt,
			id: "a",
			maxReward: 0,
			minReward: 0,
			official: false,
			tags: [],
			title,
		},
	}) as unknown as VoteDetail;

describe("a kept draft of a vote", () => {
	const start = initialVoteForm(ZONE, saved(null));

	test("brings back what was typed", () => {
		const kept = keptVoteForm(
			{ options: ["Badlands", "Upward"], title: "Next cup map?" },
			start,
			false
		);
		expect(kept.title).toBe("Next cup map?");
		expect(kept.options).toEqual(["Badlands", "Upward"]);
		expect(kept.description).toBe("Pick one.");
	});

	test("keeps the saved options once players voted", () => {
		const kept = keptVoteForm(
			{
				options: ["Badlands", "Upward"],
				quiz: { correct: 0, on: true, reward: "" },
				title: "Next cup map?",
			},
			start,
			true
		);
		expect(kept.title).toBe("Next cup map?");
		expect(kept.options).toEqual(["Dustbowl", "Upward"]);
		expect(kept.quiz.on).toBe(false);
	});
});

describe("voteVersion", () => {
	test("does not follow the clock for a vote without an end", () => {
		const vote = saved(null);
		const form = initialVoteForm(ZONE, vote);
		expect(voteVersion({ ...form, endsAt: "2027-01-01T10:00" }, vote)).toBe(
			voteVersion({ ...form, endsAt: "2027-01-01T10:01" }, vote)
		);
	});

	test("is another one after the vote was changed", () => {
		const [before, after] = [saved(null), saved(null, "Next mode?")];
		expect(voteVersion(initialVoteForm(ZONE, before), before)).not.toBe(
			voteVersion(initialVoteForm(ZONE, after), after)
		);
	});
});
