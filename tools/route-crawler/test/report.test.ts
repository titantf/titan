import { describe, expect, test } from "bun:test";

import type { PageResult } from "../src/crawl";
import { pagesTable, perfTable } from "../src/report";
import { percentile } from "../src/stats";

describe("report", () => {
	test("percentiles and tables", () => {
		expect(percentile([5, 1, 4, 2, 3], 50)).toBe(3);
		expect(percentile([5, 1, 4, 2, 3], 95)).toBe(5);
		expect(Number.isNaN(percentile([], 50))).toBe(true);
		const perf = perfTable([
			{ p50: 10, p95: 20, statuses: [200], url: "/api/fast" },
			{ p50: 300, p95: 900, statuses: [200, 500], url: "/api/slow" },
		]);
		expect(perf.split("\n")[2]).toBe("| /api/slow | 300 | 900 | 2 | 200,500 |");
		const failing: PageResult = {
			apiFlags: [],
			apiMs: 30,
			apiStatus: 200,
			digests: [],
			evidence: { bodyHead: "", errorCode: "INTERNAL", requestId: "r1" },
			flags: ["5xx"],
			mainApi: "/api/a",
			route: "/a",
			status: 500,
			ttfbMs: 40,
			url: "/a",
		};
		expect(pagesTable([failing])).toContain(
			"| /a | FAIL | 500 | 40 | /api/a | 200 | 30 | 5xx | rid=r1 code=INTERNAL |"
		);
	});
});
