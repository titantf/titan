import { describe, expect, test } from "bun:test";

import { expectIndexed, readsOn } from "./plan-checks";
import type { ProfiledOp } from "./profiler";

const ops: ProfiledOp[] = [
	{ command: { find: "profiles" }, docsExamined: 3, ns: "db.profiles" },
	{ command: { aggregate: "profiles" }, ns: "db.profiles", op: "command" },
	{ command: { count: "profiles" }, ns: "db.profiles" },
	{ ns: "db.profiles", op: "update" },
	{ command: { insert: "profiles" }, ns: "db.profiles", op: "insert" },
	{ command: { find: "user_profiles" }, ns: "db.user_profiles" },
	{ command: { find: "profiles" }, ns: "db.other_profiles" },
];

describe("readsOn", () => {
	test("keeps finds, aggregates, counts and updates of one collection", () => {
		expect(readsOn(ops, "profiles")).toEqual(ops.slice(0, 4));
		expect(readsOn(ops, "user_profiles")).toEqual(ops.slice(5, 6));
		expect(readsOn(ops, "missing")).toEqual([]);
	});
});

describe("expectIndexed", () => {
	test("passes for indexed, bounded reads", () => {
		expectIndexed(
			[{ command: { find: "a" }, docsExamined: 5, ns: "db.a" }],
			"a",
			5
		);
	});

	test("fails on a scan, a blocking sort, too many docs or too few reads", () => {
		const read = { command: { find: "a" }, ns: "db.a" };
		expect(() =>
			expectIndexed([{ ...read, planSummary: "COLLSCAN" }], "a", 9)
		).toThrow();
		expect(() =>
			expectIndexed([{ ...read, hasSortStage: true }], "a", 9)
		).toThrow();
		expect(() =>
			expectIndexed([{ ...read, docsExamined: 10 }], "a", 9)
		).toThrow();
		expect(() => expectIndexed([read], "a", 9, 2)).toThrow();
	});
});
