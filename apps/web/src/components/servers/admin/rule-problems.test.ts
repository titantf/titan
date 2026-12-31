/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
	AUTO_SEED_DEFAULT_RULES,
	autoSeedRulesSchema,
} from "@hype/contracts/auto-seed";

import { ruleProblems } from "./rule-problems";

const problemsOf = (rules: Record<string, unknown>) =>
	ruleProblems(
		autoSeedRulesSchema.safeParse({ ...AUTO_SEED_DEFAULT_RULES, ...rules })
			.error
	);

describe("problems of a rules form", () => {
	test("the limit is named", () => {
		const problems = problemsOf({ busyPercent: 5, maxMovesPerHour: 21 });
		expect(problems.get("busyPercent")).toBe("Enter 10 or more.");
		expect(problems.get("maxMovesPerHour")).toBe("Enter 20 or less.");
		expect(problems.size).toBe(2);
	});

	test("an empty box and a part of a number", () => {
		const problems = problemsOf({ busyPercent: Number.NaN, maxPingMs: 50.5 });
		expect(problems.get("busyPercent")).toBe("Enter a whole number.");
		expect(problems.get("maxPingMs")).toBe("Enter a whole number.");
	});

	test("rules that are fine", () => {
		expect(problemsOf({}).size).toBe(0);
	});
});
