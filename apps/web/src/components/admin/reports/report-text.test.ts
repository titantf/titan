import { describe, expect, test } from "bun:test";

import {
	aboutWords,
	banReasonOf,
	emptyReports,
	REPORT_FILTER_DEFAULTS,
	readReportFilters,
} from "./report-text";

describe("an empty list says what is hidden", () => {
	const empty = (patch: Partial<typeof REPORT_FILTER_DEFAULTS>) =>
		emptyReports(readReportFilters({ ...REPORT_FILTER_DEFAULTS, ...patch }));

	test("the usual view only knows that none is open", () => {
		const { action, title } = empty({});
		expect(title).toBe("No open reports");
		expect(action?.patch.status).toBe("all");
	});

	test("a search goes on in the other statuses and keeps its words", () => {
		expect(empty({ q: "#12" }).action?.patch).toEqual({ status: "all" });
	});

	test("a search of every status, or a filter, is cleared", () => {
		const cleared = { category: "", q: "", reporter: "", status: "all" };
		expect(empty({ q: "#12", status: "all" }).action?.patch).toEqual(cleared);
		expect(empty({ category: "Cheating" }).action?.patch).toEqual(cleared);
	});

	test("with everything shown there is nothing to clear", () => {
		expect(empty({ status: "all" }).action).toBeUndefined();
	});
});

describe("the reason a ban from a report starts with (#2066)", () => {
	test("says what the report is about", () => {
		const about = { id: "some name", type: "player" };
		expect(banReasonOf({ about, category: "Cheating" })).toBe("Cheating");
		expect(banReasonOf({ about: null, category: "Harrassment" })).toBe(
			"Harassment"
		);
		expect(
			banReasonOf({
				about: { id: "1", type: "forum_comment" },
				category: "Report Comment",
			})
		).toBe("Broke the rules with a forum reply");
	});

	test("never holds the typed name", () => {
		const about = { id: "some name", type: "player" };
		expect(aboutWords(about)).toBe("some name");
		expect(banReasonOf({ about, category: "Player Report" })).toBe(
			"Broke the rules"
		);
	});
});
