import { afterEach, describe, expect, spyOn, test } from "bun:test";

import { runInSlices } from "../src/idle";

type IdleRun = (deadline: { timeRemaining: () => number }) => void;

/** The idle callbacks the browser has been asked for, run by the test. */
let waiting: IdleRun[] = [];
let restoreClock: (() => void) | undefined;
const idle = globalThis as { requestIdleCallback?: (run: IdleRun) => number };

function fakeIdle() {
	waiting = [];
	idle.requestIdleCallback = (run) => waiting.push(run);
}

/** Time stands still: a busy machine cannot use up the budget of a slice. */
function stopClock() {
	const clock = spyOn(performance, "now").mockReturnValue(0);
	restoreClock = () => clock.mockRestore();
}

/** Runs the next idle slice with plenty of time left in it. */
function nextSlice() {
	const run = waiting.shift();
	run?.({ timeRemaining: () => 50 });
}

afterEach(() => {
	restoreClock?.();
	restoreClock = undefined;
	idle.requestIdleCallback = undefined;
});

describe("runInSlices", () => {
	test("runs cheap jobs together in one slice, in order", async () => {
		fakeIdle();
		stopClock();
		const ran: number[] = [];
		const done = runInSlices([0, 1, 2].map((n) => () => ran.push(n)));
		nextSlice();
		await done;
		expect(ran).toEqual([0, 1, 2]);
		expect(waiting).toHaveLength(0);
	});

	test("runs at most `most` jobs a slice", async () => {
		fakeIdle();
		const ran: number[] = [];
		const done = runInSlices(
			[0, 1, 2].map((n) => () => ran.push(n)),
			1
		);
		nextSlice();
		expect(ran).toEqual([0]);
		nextSlice();
		expect(ran).toEqual([0, 1]);
		nextSlice();
		await done;
		expect(ran).toEqual([0, 1, 2]);
		expect(waiting).toHaveLength(0);
	});

	test("a longer budget is kept when the page has no idle time left", async () => {
		fakeIdle();
		const ran: number[] = [];
		const job = (n: number) => () => {
			ran.push(n);
			const end = performance.now() + 3;
			while (performance.now() < end) {
				// A job that costs about 3 ms.
			}
		};
		const done = runInSlices([0, 1, 2].map(job), undefined, 1000);
		waiting.shift()?.({ timeRemaining: () => 0 });
		await done;
		expect(ran).toEqual([0, 1, 2]);
	});

	test("a failing job leaves the rest to run", async () => {
		fakeIdle();
		stopClock();
		const ran: number[] = [];
		const done = runInSlices([
			() => {
				throw new Error("gone");
			},
			() => ran.push(1),
		]);
		nextSlice();
		await done;
		expect(ran).toEqual([1]);
	});
});
