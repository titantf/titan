import { describe, expect, test } from "bun:test";

import { joinLine } from "./how-it-works";

describe("the join line of Secret Santa", () => {
	test("says until when a player can join", () => {
		for (const stage of ["upcoming", "join"] as const) {
			expect(joinLine(stage, "24 Dec, 23:00 UTC")).toBe(
				"You can join any time until 24 Dec, 23:00 UTC."
			);
		}
	});

	test("does not invite anyone once joining has closed", () => {
		for (const stage of ["waiting", "open", "done", "cancelled"] as const) {
			expect(joinLine(stage, "24 Dec, 23:00 UTC")).toBe(
				"Joining closed on 24 Dec, 23:00 UTC."
			);
		}
	});
});
