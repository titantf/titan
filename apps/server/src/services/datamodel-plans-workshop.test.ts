// Query-plan guards for the datamodel review (r5), workshop: every list sort
// pages from an index, visible counts include legacy rows, search is a
// phrase $text match and the Voting Board sorts from an index.
import { describe, expect, test } from "bun:test";
import { WorkshopSubmissionModel } from "@hype/db";

import { profiledReads, readsOn } from "../testing/plan-checks";
import { oid, setupPlanDatabase } from "./datamodel-plans.fixtures";
import { listSubmissions } from "./workshop/submission-queries";
import { listVotes } from "./workshop/vote-queries";

setupPlanDatabase("workshop", ["workshopSubmissions", "votes"]);

describe("workshop lists and search", () => {
	const mod = { id: String(oid()), role: "mod", steamId: null };

	test("every sort pages from an index, for visitors and staff", async () => {
		const sorts = [
			"A-Z",
			"Z-A",
			"best",
			"worst",
			"top",
			"favourites",
			"new",
			"old",
			"popular",
			"unpopular",
		] as const;
		const ops = await profiledReads(async () => {
			for (const sort of sorts) {
				// biome-ignore lint/performance/noAwaitInLoops: profiled one at a time
				const pub = await listSubmissions(null, { page: 2, sort });
				expect(pub.items.length).toBeGreaterThan(0);
				expect(pub.items.every((s) => !s.deleted)).toBe(true);
				await listSubmissions(mod, { page: 2, sort });
			}
		});
		const finds = readsOn(ops, "workshop_submissions").filter(
			(op) => op.command?.find
		);
		expect(finds).toHaveLength(sorts.length * 2);
		for (const op of finds) {
			expect(op.planSummary ?? "").not.toContain("COLLSCAN");
			expect(op.hasSortStage ?? false).toBe(false);
			// (page × size) per merged `deleted` value at most.
			expect(op.docsExamined ?? 0).toBeLessThanOrEqual(200);
		}
	});

	test("visible counts treat a missing `deleted` as visible", async () => {
		const page = await listSubmissions(null, { page: 1, sort: "new" });
		const visible = await WorkshopSubmissionModel.countDocuments({
			deleted: { $ne: true },
		});
		expect(page.total).toBe(visible);
	});

	test("search is a phrase $text match, never a regex scan", async () => {
		const ops = await profiledReads(async () => {
			const hit = await listSubmissions(null, {
				page: 1,
				search: "frosty badwater",
				sort: "popular",
			});
			expect(hit.items.map((s) => s.title)).toEqual([
				"Frosty Badwater Overhaul",
			]);
			const board = await listVotes(null, "Frosty Badwater");
			expect(JSON.stringify(board)).toContain("Bring back Frosty Badwater");
		});
		for (const op of [
			...readsOn(ops, "workshop_submissions"),
			...readsOn(ops, "votes"),
		]) {
			expect(op.planSummary ?? "").toContain("_fts");
			expect(op.docsExamined ?? 0).toBeLessThanOrEqual(5);
		}
	});

	test("the Voting Board sorts from {deleted, views, _id}", async () => {
		const ops = await profiledReads(async () => {
			await listVotes(null);
			await listVotes(mod);
		});
		const finds = readsOn(ops, "votes").filter((op) => op.command?.find);
		expect(finds).toHaveLength(2);
		for (const op of finds) {
			expect(op.planSummary ?? "").not.toContain("COLLSCAN");
			expect(op.hasSortStage ?? false).toBe(false);
		}
	});
});
