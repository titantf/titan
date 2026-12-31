import { describe, expect, test } from "bun:test";

import { createBatchTimes, createEventParts, watchStalls } from "./batch-times";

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

	test("the slowest event says where its time went", () => {
		let clock = 0;
		const now = () => clock;
		const times = createBatchTimes(now);
		const parts = createEventParts(now);
		parts.run();
		clock = 40;
		parts.add("xp", 0);
		clock = 43;
		parts.add("stat", 40);
		times.event("counters.delta", 0, parts);
		expect(times.view().slowest).toEqual({
			ms: 43,
			parts: { xp: 40 },
			type: "counters.delta",
		});
	});

	test("a transaction that ran twice adds its parts up and says so", () => {
		let clock = 0;
		const parts = createEventParts(() => clock);
		parts.run();
		clock = 30;
		parts.add("xp", 0);
		parts.run();
		clock = 50;
		parts.add("xp", 30);
		expect(parts.view()).toEqual({ runs: 2, xp: 50 });
	});

	test("work that held up the process shows as a stall", () => {
		let clock = 0;
		const watch = watchStalls(() => clock);
		clock = 260;
		expect(watch.stop()).toBe(250);
	});

	test("a process that kept running has no stall", () => {
		let clock = 0;
		const watch = watchStalls(() => clock);
		clock = 8;
		expect(watch.stop()).toBe(0);
	});

	test("a batch without events names none", () => {
		expect(createBatchTimes(() => 0).view()).toEqual({ steps: {} });
	});
});
