import { describe, expect, test } from "bun:test";

import {
	BUG_FILTER_DEFAULTS,
	emptyBugReports,
	readBugFilters,
} from "./bug-report-text";

describe("an empty list says what is hidden", () => {
	const empty = (patch: Partial<typeof BUG_FILTER_DEFAULTS>) =>
		emptyBugReports(readBugFilters({ ...BUG_FILTER_DEFAULTS, ...patch }));

	test("the usual view only knows that none is open", () => {
		const { action, title } = empty({});
		expect(title).toBe("No open bug reports");
		expect(action?.patch.status).toBe("all");
	});

	test("a search goes on in the other statuses and keeps its words", () => {
		expect(empty({ q: "#12" }).action?.patch).toEqual({ status: "all" });
	});

	test("a search of every status is cleared", () => {
		const { action } = empty({ q: "#12", status: "all" });
		expect(action?.patch).toMatchObject({ q: "", status: "all" });
	});

	test("with everything shown there is nothing to clear", () => {
		expect(empty({ status: "all" }).action).toBeUndefined();
	});
});
