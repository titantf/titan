/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import {
	APPLICATION_REQUIREMENTS,
	questionsOf,
} from "@hype/contracts/staff-application-questions";
import type { StaffPosition } from "@hype/contracts/staff-applications";

import { applicationProblems } from "./application-checks";

/** Every line ticked and every question answered. */
const full = (position: StaffPosition): Record<string, string> => ({
	pitch: "I play every evening.",
	...Object.fromEntries(
		questionsOf(position).map((q) => [
			q.key,
			q.kind === "email" ? "scout@example.com" : "answer",
		])
	),
	...Object.fromEntries(
		APPLICATION_REQUIREMENTS[position].map(([key]) => [`req:${key}`, "yes"])
	),
});

const POSITIONS: StaffPosition[] = [
	"admin",
	"card-designer",
	"hero",
	"moderator",
];

describe("what is missing from a staff application", () => {
	test.each(POSITIONS)("nothing on a full %s form", (position) => {
		expect(applicationProblems(position, full(position))).toEqual({});
	});

	test.each(POSITIONS)("an empty %s form names every line", (position) => {
		const problems = applicationProblems(position, {});
		for (const [key] of APPLICATION_REQUIREMENTS[position]) {
			expect(problems[`req-${key}`]).toBe("Tick this to apply.");
		}
		for (const { key, optional } of questionsOf(position)) {
			expect(problems[`app-${key}`] ?? "").toBe(
				optional ? "" : "This field is required."
			);
		}
	});

	test("a tick that was taken back counts as missing", () => {
		const values = { ...full("card-designer"), "req:artTerms": "no" };
		expect(applicationProblems("card-designer", values)).toEqual({
			"req-artTerms": "Tick this to apply.",
		});
	});

	test("only spaces is no answer", () => {
		const values = { ...full("card-designer"), concept: "  \n" };
		expect(applicationProblems("card-designer", values)).toEqual({
			"app-concept": "This field is required.",
		});
	});

	test("an email address that the server turns down is named", () => {
		const problem = (email: string) =>
			applicationProblems("moderator", { ...full("moderator"), email })[
				"app-email"
			];
		expect(problem("scout@example")).toBe(
			"Enter a full email address (name@example.com)."
		);
		expect(problem(`${"s".repeat(190)}@example.com`)).toBe(
			"Use at most 200 characters."
		);
		expect(problem("scout.main+titan@mail.example.co")).toBeUndefined();
	});

	test("the pitch is needed only when it goes on the board", () => {
		const values = { ...full("moderator"), pitch: " " };
		expect(applicationProblems("moderator", values)).toEqual({
			"app-pitch": "This field is required.",
		});
		expect(
			applicationProblems("moderator", { ...values, listed: "no" })
		).toEqual({});
		// Card designers have no pitch on their form.
		expect(
			applicationProblems("card-designer", {
				...full("card-designer"),
				pitch: "",
			})
		).toEqual({});
	});
});
