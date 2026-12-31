/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { POLL_MAX_OPTIONS, POLL_MIN_OPTIONS } from "@hype/contracts/polls";

import {
	pollFields,
	pollProblem,
	shownOptions,
	wantedPoll,
} from "@/components/social/poll-draft";

const poll = (question: string, ...options: string[]) =>
	pollFields({ length: 60, options, question });

describe("the fields of a poll that is being written (#354)", () => {
	test("there is a field for every option, the filled ones first", () => {
		const { length, options, question } = poll("Which?", "red", "blue");
		expect(options).toHaveLength(POLL_MAX_OPTIONS);
		expect(options.slice(0, 3)).toEqual(["red", "blue", ""]);
		expect({ length, question }).toEqual({ length: 60, question: "Which?" });
		expect(pollFields(null).question).toBe("");
	});

	test("one empty field shows after the last one that is used", () => {
		expect(shownOptions([])).toBe(POLL_MIN_OPTIONS);
		expect(shownOptions(["red"])).toBe(2);
		expect(shownOptions(["red", "blue"])).toBe(3);
		expect(shownOptions(["", "blue"])).toBe(3);
		const all = Array.from({ length: POLL_MAX_OPTIONS }, () => "x");
		expect(shownOptions(all)).toBe(POLL_MAX_OPTIONS);
	});
});

describe("what a poll is sent with", () => {
	test("its words without the empty options", () => {
		expect(wantedPoll(poll(" Which? ", " red", "", "blue "))).toEqual({
			length: 60,
			options: ["red", "blue"],
			question: "Which?",
		});
	});

	test("no poll, or one that was left empty, sends none", () => {
		expect(wantedPoll(null)).toBeNull();
		expect(wantedPoll(poll(""))).toBeNull();
		expect(pollProblem(null)).toBeNull();
		expect(pollProblem(poll(" "))).toBeNull();
	});

	test("half a poll is never dropped without a word", () => {
		expect(pollProblem(poll("Which?", "red"))).toContain("at least 2 options");
		expect(pollProblem(poll("", "red", "blue"))).toContain("question");
		expect(pollProblem(poll("Which?", "red", "blue"))).toBeNull();
	});

	test("two options with the same words are told, not sent (#5195)", () => {
		expect(pollProblem(poll("Which?", "red", "blue", " red"))).toContain(
			"the same"
		);
		expect(pollProblem(poll("Which?", "red", "Red"))).toBeNull();
	});
});
