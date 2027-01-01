/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { createRepeatCheck, createSerialQueue, debounce } from "./serial";

const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

describe("repeat check", () => {
	test("only the same thing twice in a moment is a double tap", () => {
		const isRepeat = createRepeatCheck(500);
		expect(isRepeat("/trades/1", 1000)).toBe(false);
		expect(isRepeat("/trades/1", 1150)).toBe(true);
		expect(isRepeat("/trades/2", 1200)).toBe(false);
		expect(isRepeat("/trades/2", 1700)).toBe(false);
		// The phone's clock was set back meanwhile.
		expect(isRepeat("/trades/2", 0)).toBe(false);
	});
});

describe("serial queue", () => {
	test("a double tap schedules one reminder, not two with one orphaned", async () => {
		const run = createSerialQueue();
		const scheduled: string[] = [];
		const state: { recorded: string | null } = { recorded: null };
		// Same shape as scheduleEventReminder: read, cancel, schedule, record.
		const schedule = (id: string) =>
			run(async () => {
				const existing = state.recorded;
				await tick(2);
				if (existing) {
					scheduled.splice(scheduled.indexOf(existing), 1);
				}
				scheduled.push(id);
				state.recorded = id;
			});
		await Promise.all([schedule("first"), schedule("second")]);
		expect(scheduled).toEqual(["second"]);
		expect(state.recorded).toBe("second");
	});

	test("a failing task does not block the next", async () => {
		const run = createSerialQueue();
		await expect(run(() => Promise.reject(new Error("x")))).rejects.toThrow(
			"x"
		);
		expect(await run(() => Promise.resolve(2))).toBe(2);
	});
});

describe("debounce", () => {
	test("a burst of stepper taps sends one change with the last value", async () => {
		const sent: number[] = [];
		const send = debounce((value: number) => sent.push(value), 10);
		send(1290);
		send(1320);
		send(1350);
		await tick(30);
		expect(sent).toEqual([1350]);
	});

	test("flush sends the pending value now (leaving the screen)", () => {
		const sent: number[] = [];
		const send = debounce((value: number) => sent.push(value), 1000);
		send(60);
		send.flush();
		send.flush();
		expect(sent).toEqual([60]);
	});
});
