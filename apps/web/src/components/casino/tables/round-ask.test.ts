/// <reference types="bun" />
// When a casino table asks for the next answer, and that a tab in the
// background does not (#1459).
import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";

import { ASK_AGAIN_MS, askWhenOver, RESULT_AFTER_MS } from "./round-ask";

/** A page and a clock that only change when told. */
function table({ hidden = false, left }: { hidden?: boolean; left: number }) {
	const listeners = new Set<() => void>();
	const asked: ({ cancelRefetch: boolean } | undefined)[] = [];
	const at = { left };
	const page = {
		addEventListener: (_type: "visibilitychange", run: () => void) => {
			listeners.add(run);
		},
		hidden,
		removeEventListener: (_type: "visibilitychange", run: () => void) => {
			listeners.delete(run);
		},
	};
	const stop = askWhenOver({
		ask: (options) => asked.push(options),
		left: () => at.left,
		page,
	});
	return {
		asked,
		listeners,
		pass: (ms: number) => {
			at.left -= ms;
			jest.advanceTimersByTime(ms);
		},
		show: (shown: boolean) => {
			page.hidden = !shown;
			for (const run of listeners) {
				run();
			}
		},
		stop,
	};
}

beforeEach(() => {
	jest.useFakeTimers();
});
afterEach(() => {
	jest.useRealTimers();
});

describe("a table on screen", () => {
	test("asks once, a moment after the time is up", () => {
		const t = table({ left: 4000 });
		t.pass(4000 + RESULT_AFTER_MS - 1);
		expect(t.asked).toHaveLength(0);
		t.pass(1);
		expect(t.asked).toHaveLength(1);
		t.pass(60_000);
		expect(t.asked).toHaveLength(1);
	});

	test("asks again soon when the answer still has the time that ran out", () => {
		const t = table({ left: -200 });
		t.pass(ASK_AGAIN_MS - 1);
		expect(t.asked).toHaveLength(0);
		t.pass(1);
		expect(t.asked).toHaveLength(1);
	});
});

describe("a table in a hidden tab", () => {
	test("opened there, it asks for nothing", () => {
		const t = table({ hidden: true, left: 4000 });
		t.pass(600_000);
		expect(t.asked).toHaveLength(0);
	});

	test("hidden before the time is up, it asks once on the return", () => {
		const t = table({ left: 4000 });
		t.pass(1000);
		t.show(false);
		t.pass(600_000);
		expect(t.asked).toHaveLength(0);
		t.show(true);
		t.pass(1);
		// It joins what the live layer asks for at the same moment.
		expect(t.asked).toEqual([{ cancelRefetch: false }]);
		t.pass(60_000);
		expect(t.asked).toHaveLength(1);
	});

	test("back before the time is up, it waits for the rest", () => {
		const t = table({ left: 30_000 });
		t.show(false);
		t.pass(10_000);
		t.show(true);
		t.pass(20_000 + RESULT_AFTER_MS - 1);
		expect(t.asked).toHaveLength(0);
		t.pass(1);
		expect(t.asked).toHaveLength(1);
	});

	test("stopped, it no longer listens or asks", () => {
		const t = table({ left: 4000 });
		t.stop();
		t.pass(60_000);
		expect(t.asked).toHaveLength(0);
		expect(t.listeners.size).toBe(0);
	});
});
