import { describe, expect, test } from "bun:test";

import { chatTime } from "./chat-time";

const now = new Date(2026, 11, 1, 15, 30); // Tue 1 Dec 2026, 15:30 local
const at = (y: number, m: number, d: number, h = 12, min = 0) =>
	new Date(y, m, d, h, min);

describe("chatTime", () => {
	test("under a minute is now", () => {
		expect(chatTime(new Date(now.getTime() - 20_000), now)).toBe("now");
	});
	test("minutes, then hours on the same day", () => {
		expect(chatTime(at(2026, 11, 1, 15, 5), now)).toBe("25m");
		expect(chatTime(at(2026, 11, 1, 9, 0), now)).toBe("6h");
	});
	test("the last 24 hours count in hours, across midnight too", () => {
		const early = new Date(2026, 11, 2, 0, 30);
		expect(chatTime(at(2026, 11, 1, 23, 0), early)).toBe("1h");
		expect(chatTime(at(2026, 11, 1, 22, 0), new Date(2026, 11, 2, 1, 0))).toBe(
			"3h"
		);
		expect(chatTime(at(2026, 10, 30, 23, 0), now)).toBe("16h");
		expect(chatTime(at(2026, 10, 30, 9, 0), now)).toBe("Yesterday");
	});
	test("this week by weekday, older by date", () => {
		expect(chatTime(at(2026, 10, 27), now)).toBe("Fri");
		expect(chatTime(at(2026, 10, 9), now)).toBe("Nov 9");
		expect(chatTime(at(2025, 10, 9), now)).toBe("Nov 9, 2025");
	});
	test("a bad date is empty", () => {
		expect(chatTime("nope", now)).toBe("");
	});
});
