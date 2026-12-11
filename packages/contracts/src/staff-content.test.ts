import { describe, expect, test } from "bun:test";

import {
	STAFF_CONTENT_KINDS,
	STAFF_CONTENT_SORTS,
	STAFF_CONTENT_STATES,
	staffContentSorts,
} from "./staff-content";

describe("staffContentSorts", () => {
	test("newest first is the default everywhere, and every answer is a known order", () => {
		for (const kind of STAFF_CONTENT_KINDS) {
			for (const state of STAFF_CONTENT_STATES) {
				const sorts = staffContentSorts(kind, state);
				expect(sorts[0]).toBe("newest");
				expect(sorts.every((s) => STAFF_CONTENT_SORTS.includes(s))).toBe(true);
				expect(new Set(sorts).size).toBe(sorts.length);
			}
		}
	});

	test("likes for posts and comments, comment counts for posts, removal time for the removed state", () => {
		expect(staffContentSorts("post", "visible")).toEqual([
			"newest",
			"oldest",
			"liked",
			"comments",
		]);
		expect(staffContentSorts("comment", "all")).toEqual([
			"newest",
			"oldest",
			"liked",
		]);
		expect(staffContentSorts("wall", "visible")).toEqual(["newest", "oldest"]);
		expect(staffContentSorts("wall", "removed")).toEqual([
			"newest",
			"oldest",
			"removed",
		]);
		expect(staffContentSorts("post", "removed")).toContain("removed");
		expect(staffContentSorts("post", "all")).not.toContain("removed");
	});
});
