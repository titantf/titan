import { describe, expect, test } from "bun:test";

import { bucketLabels, bucketOf } from "./profile-analysis";

describe("profile analysis buckets follow the viewer's zone", () => {
	// 20:30 on Monday in London, already Tuesday 04:30 in Singapore.
	const at = new Date("2026-12-21T20:30:00Z");

	test("hour, day and weekday of a moment", () => {
		expect(bucketOf("day", at)).toBe("20:00");
		expect(bucketOf("day", at, "Asia/Singapore")).toBe("04:00");
		expect(bucketOf("week", at)).toBe("2026-12-21");
		expect(bucketOf("week", at, "Asia/Singapore")).toBe("2026-12-22");
		expect(bucketOf("all", at)).toBe("Monday");
		expect(bucketOf("all", at, "Asia/Singapore")).toBe("Tuesday");
	});

	test("the week ends on the viewer's today", () => {
		expect(bucketLabels("week", at).at(-1)).toBe("2026-12-21");
		const days = bucketLabels("week", at, "Asia/Singapore");
		expect(days).toHaveLength(7);
		expect(days[0]).toBe("2026-12-16");
		expect(days.at(-1)).toBe("2026-12-22");
	});
});
