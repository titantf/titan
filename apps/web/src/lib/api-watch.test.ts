/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { API_WATCH_DEFAULTS, createApiWatch } from "./api-watch";

const OPTIONS = {
	failuresToDown: 3,
	slowToDown: 6,
	suspectEveryMs: 5000,
	upEveryMs: 15_000,
};

/** A watch on a scripted probe ("slow" ran out of time) and a hand-moved clock. */
function setup(answers: (boolean | "slow")[]) {
	let clock = 0;
	let probes = 0;
	const lines: string[] = [];
	const watch = createApiWatch(
		() => {
			probes += 1;
			const ready = answers.shift();
			return ready === undefined
				? Promise.reject(new Error("no answer scripted"))
				: Promise.resolve({
						detail: ready === "slow" ? "timeout" : "refused",
						ready: ready === true,
						slow: ready === "slow",
					});
		},
		() => clock,
		OPTIONS,
		(line) => lines.push(line)
	);
	return {
		advance: (ms: number) => {
			clock += ms;
		},
		lines,
		probes: () => probes,
		/** isDown(), then let a background probe settle. */
		ask: async () => {
			const down = await watch.isDown();
			await new Promise((resolve) => setTimeout(resolve, 0));
			return down;
		},
		watch,
	};
}

describe("createApiWatch", () => {
	test("up: one background probe per 15 s, never a wait", async () => {
		const w = setup([true, true]);
		expect(await w.ask()).toBe(false);
		expect(w.probes()).toBe(1);
		w.advance(14_000);
		expect(await w.ask()).toBe(false);
		expect(w.probes()).toBe(1);
		w.advance(1000);
		expect(await w.ask()).toBe(false);
		expect(w.probes()).toBe(2);
	});

	test("one slow or failed probe does not take the site down", async () => {
		const w = setup([false, true]);
		expect(await w.ask()).toBe(false);
		w.advance(5000);
		expect(await w.ask()).toBe(false);
		w.advance(15_000);
		expect(await w.ask()).toBe(false);
	});

	test("three failures in a row: down; back on the first good probe", async () => {
		const w = setup([false, false, false, true]);
		expect(await w.ask()).toBe(false); // probe 1 fails
		w.advance(5000);
		expect(await w.ask()).toBe(false); // probe 2 fails
		w.advance(5000);
		await w.ask(); // probe 3 fails: down from now on
		expect(await w.watch.isDown()).toBe(true);
		expect(w.probes()).toBe(3);
		w.advance(5000);
		// While down, the request waits for the probe: served normally at once.
		expect(await w.watch.isDown()).toBe(false);
		expect(w.probes()).toBe(4);
		expect(w.lines).toEqual([
			"[api-watch] the API counts as down after 3 failed checks: refused",
			"[api-watch] the API answers again after 5 s",
		]);
	});

	test("a busy API that pauses for five checks is not down (#5382)", async () => {
		const w = setup(["slow", "slow", "slow", "slow", "slow", true]);
		for (let probe = 1; probe <= 6; probe += 1) {
			// Sequential on purpose: each check follows the one before.
			// biome-ignore lint/performance/noAwaitInLoops: the clock steps between probes
			expect(await w.ask()).toBe(false);
			w.advance(5000);
		}
		expect(w.probes()).toBe(6);
		expect(w.lines).toEqual([]);
	});

	test("an API that never answers in time is down after six checks", async () => {
		const w = setup(["slow", "slow", "slow", "slow", "slow", "slow"]);
		for (let probe = 1; probe <= 5; probe += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: the clock steps between probes
			expect(await w.ask()).toBe(false);
			w.advance(5000);
		}
		expect(await w.watch.isDown()).toBe(true);
		expect(w.lines).toHaveLength(1);
	});

	test("a probe that throws counts as a failure", async () => {
		const w = setup([]);
		await w.ask();
		w.advance(5000);
		await w.ask();
		w.advance(5000);
		await w.ask();
		expect(await w.watch.isDown()).toBe(true);
	});

	test("concurrent requests share one probe", async () => {
		const w = setup([true]);
		await Promise.all([w.watch.isDown(), w.watch.isDown(), w.watch.isDown()]);
		expect(w.probes()).toBe(1);
	});

	test("defaults: a page request answers 503 within about 10 s of the API stopping", async () => {
		let clock = 0;
		let apiUp = true;
		const watch = createApiWatch(
			() => Promise.resolve({ detail: "refused", ready: apiUp }),
			() => clock,
			API_WATCH_DEFAULTS
		);
		expect(await watch.isDown()).toBe(false); // a probe while up
		await new Promise((resolve) => setTimeout(resolve, 0));
		// The API stops right after that probe; a request every second.
		apiUp = false;
		let downAt: number | null = null;
		for (let second = 1; second <= 30 && downAt === null; second += 1) {
			clock = second * 1000;
			// Sequential on purpose: one request per simulated second.
			// biome-ignore lint/performance/noAwaitInLoops: the clock steps between probes
			if (await watch.isDown()) {
				downAt = second;
			}
			await new Promise((resolve) => setTimeout(resolve, 0));
		}
		expect(downAt).not.toBeNull();
		expect(downAt ?? 99).toBeLessThanOrEqual(10);
		expect(API_WATCH_DEFAULTS.upEveryMs).toBe(5000);
		expect(API_WATCH_DEFAULTS.suspectEveryMs).toBe(2000);
	});
});
