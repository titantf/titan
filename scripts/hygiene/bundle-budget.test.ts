import { describe, expect, test } from "bun:test";

import { evaluateBudget } from "../webperf/bundle-budget";

describe("bundle budget (scripts/webperf/bundle-budget.ts)", () => {
	const sizes: Record<string, number> = { a: 100_000, b: 50_000, c: 200_000 };
	const sizeOf = (chunk: string) => sizes[chunk] ?? 0;

	test("shared = chunks every route loads; per-route = its unique chunks", () => {
		const report = evaluateBudget(
			[
				{ firstLoadChunkPaths: ["a", "b"], route: "/terms" },
				{ firstLoadChunkPaths: ["a", "c", "c"], route: "/forum" },
				{ firstLoadChunkPaths: [], route: "/robots.txt" },
			],
			sizeOf,
			{ routeKb: 250, sharedKb: 120, shellKb: 160, shellRoutes: ["/terms"] }
		);
		expect(report.sharedKb).toBe(100);
		expect(report.routes).toEqual([
			{ gzipKb: 300, route: "/forum" },
			{ gzipKb: 150, route: "/terms" },
		]);
		expect(report.failures).toEqual(["/forum: 300 KB gz > 250 KB"]);
	});

	test("fails on the shared and shell budgets too", () => {
		const report = evaluateBudget(
			[{ firstLoadChunkPaths: ["a", "b"], route: "/terms" }],
			sizeOf,
			{ routeKb: 999, sharedKb: 100, shellKb: 140, shellRoutes: ["/terms"] }
		);
		expect(report.failures).toEqual([
			"shared first-load JS 150 KB gz > 100 KB (2 chunks)",
			"/terms (static shell page): 150 KB gz > 140 KB",
		]);
	});
});
