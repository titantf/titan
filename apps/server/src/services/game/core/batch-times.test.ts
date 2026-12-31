import { describe, expect, test } from "bun:test";

import { createBatchTimes } from "./batch-times";

describe("the times of an event batch", () => {
	test("each step has its own time, and the slowest event is named", () => {
		let clock = 100;
		const times = createBatchTimes(() => clock);
		clock = 112;
		times.step("bind");
		clock = 120.4;
		times.step("read");
		const first = clock;
		clock = 150;
		times.event("session.start", first);
		const second = clock;
		clock = 160;
		times.event("player.kill", second);
		times.step("events");
		expect(times.view()).toEqual({
			slowest: { ms: 30, type: "session.start" },
			steps: { bind: 12, events: 40, read: 8 },
		});
	});

	test("a batch without events names none", () => {
		expect(createBatchTimes(() => 0).view()).toEqual({ steps: {} });
	});
});
