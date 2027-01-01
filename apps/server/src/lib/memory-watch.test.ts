// What ran while the memory jumped (#5724): one note per jump, with names.
import { describe, expect, test } from "bun:test";

import { createMemoryWatch, type MemoryJump } from "./memory-watch";

const MB = 1024 * 1024;

function setup() {
	const jumps: MemoryJump[] = [];
	const state = { at: 1_000_000, mb: 500 };
	const watch = createMemoryWatch({
		now: () => state.at,
		onJump: (jump) => jumps.push(jump),
		rss: () => state.mb * MB,
	});
	/** Seconds pass, the memory ends at `mb`, and the watch looks. */
	const step = (seconds: number, mb: number) => {
		state.at += seconds * 1000;
		state.mb = mb;
		watch.sample();
	};
	return { jumps, step, watch };
}

describe("memory watch", () => {
	test("names the jobs, reads and requests of a jump, once", () => {
		const { jumps, step, watch } = setup();
		const early = watch.track("request", () => "GET /early");
		step(1, 500);
		early();
		step(2, 500);
		const job = watch.track("job", () => "prices");
		const read = watch.track("read", () => "stats:rank-table");
		const first = watch.track("request", () => "GET /items/:ref");
		const second = watch.track("request", () => "GET /items/:ref");
		step(1, 580);
		first();
		read();
		step(1, 660);
		expect(jumps).toEqual([
			{
				fromMb: 500,
				jobs: ["prices x1, 2000 ms"],
				reads: ["stats:rank-table x1, 1000 ms"],
				requests: ["GET /items/:ref x2, 3000 ms"],
				seconds: 2,
				toMb: 660,
			},
		]);
		second();
		job();
		step(1, 670);
		step(1, 680);
		expect(jumps).toHaveLength(1);
	});

	test("a slow rise is not a jump", () => {
		const { jumps, step } = setup();
		for (let mb = 500; mb <= 1000; mb += 10) {
			step(1, mb);
		}
		expect(jumps).toEqual([]);
	});

	test("two jumps after each other are two notes", () => {
		const { jumps, step } = setup();
		step(1, 500);
		step(1, 700);
		step(1, 900);
		expect(jumps.map((j) => [j.fromMb, j.toMb])).toEqual([
			[500, 700],
			[700, 900],
		]);
	});
});
