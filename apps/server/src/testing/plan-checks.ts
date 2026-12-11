// Query-plan assertions over profiled operations (testing/profiler.ts) and
// explained finds, for the suites that guard docs/CONVENTIONS.md: no
// COLLSCAN, no blocking sort, bounded docsExamined.
import { expect } from "bun:test";
import type { mongoose } from "@hype/db";
import type { ProfiledOp } from "./profiler";
import { profileOps } from "./profiler";

/** Profile filter of the operations the plan checks read. */
const READ_AND_UPDATE_OPS = {
	op: { $in: ["query", "command", "update"] },
};

/** The query, command and update operations `fn` runs. */
export async function profiledReads(
	fn: () => Promise<unknown>
): Promise<ProfiledOp[]> {
	return (await profileOps(fn, READ_AND_UPDATE_OPS)).ops;
}

/** Reads (find / aggregate / count) and updates on one collection. */
export const readsOn = (ops: ProfiledOp[], collection: string) =>
	ops.filter(
		(op) =>
			String(op.ns).endsWith(`.${collection}`) &&
			(op.op === "update" ||
				op.command?.find ||
				op.command?.aggregate ||
				op.command?.count)
	);

/**
 * At least `min` reads on `collection`, each from an index (no COLLSCAN, no
 * blocking sort) examining at most `maxDocs` documents.
 */
export function expectIndexed(
	ops: ProfiledOp[],
	collection: string,
	maxDocs: number,
	min = 1
): void {
	const found = readsOn(ops, collection);
	expect(found.length).toBeGreaterThanOrEqual(min);
	for (const op of found) {
		expect(op.planSummary ?? "").not.toContain("COLLSCAN");
		expect(op.hasSortStage ?? false).toBe(false);
		expect(op.docsExamined ?? 0).toBeLessThanOrEqual(maxDocs);
	}
}

/** Explain a find: the winning plan's stages and docs examined. */
export async function explainFind(query: mongoose.Query<unknown, unknown>) {
	const plan = (await query.explain("executionStats")) as unknown as {
		executionStats: { totalDocsExamined: number };
		queryPlanner: { winningPlan: unknown };
	};
	return {
		docs: plan.executionStats.totalDocsExamined,
		plan: JSON.stringify(plan.queryPlanner.winningPlan),
	};
}
