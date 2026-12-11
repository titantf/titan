// Query-plan guards for the datamodel review (r5), admin user search
// (datamodel-admin-user-filter-full-join): broad filters page from the
// profile index, narrow ones read only the matching users.
import { describe, expect, test } from "bun:test";

import { profiledReads, readsOn } from "../testing/plan-checks";
import type { ProfiledOp } from "../testing/profiler";
import { searchUsers } from "./admin/users";
import { N, setupPlanDatabase } from "./datamodel-plans.fixtures";

setupPlanDatabase("admin_search", ["profiles"]);

describe("admin user search filters (datamodel-admin-user-filter-full-join)", () => {
	const pageFinds = (ops: ProfiledOp[]) =>
		readsOn(ops, "profiles").filter((op) => op.command?.find);

	test("broad filters (role user, not banned) page from the profile index", async () => {
		for (const filter of [
			{ role: "user" },
			{ banned: false },
			{ banned: false, role: "user" },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one profile per filter
			const ops = await profiledReads(async () => {
				const page = await searchUsers({ ...filter, limit: 50, page: 2 });
				expect(page.items).toHaveLength(50);
				expect(
					page.items.every((r) => !r.banned || filter.banned !== false)
				).toBe(true);
			});
			const finds = pageFinds(ops);
			expect(finds).toHaveLength(1);
			for (const op of finds) {
				expect(op.planSummary ?? "").not.toContain("COLLSCAN");
				expect(op.hasSortStage ?? false).toBe(false);
				expect(op.docsExamined ?? 0).toBeLessThanOrEqual(110);
			}
			expect(
				readsOn(ops, "user").filter((op) => op.command?.aggregate)
			).toHaveLength(0);
		}
	});

	test("narrow filters (staff role, banned) read only the matching users", async () => {
		const ops = await profiledReads(async () => {
			const page = await searchUsers({ banned: true, limit: 50, page: 1 });
			expect(page.total).toBe(N / 100);
			expect(page.items.every((r) => r.banned)).toBe(true);
			const mods = await searchUsers({ limit: 50, page: 1, role: "mod" });
			expect(mods.total).toBe(N / 100);
		});
		for (const op of readsOn(ops, "profiles")) {
			expect(op.planSummary ?? "").not.toContain("COLLSCAN");
			expect(op.docsExamined ?? 0).toBeLessThanOrEqual(N / 100);
		}
		for (const op of readsOn(ops, "user")) {
			expect(op.planSummary ?? "").not.toContain("COLLSCAN");
		}
	});
});
