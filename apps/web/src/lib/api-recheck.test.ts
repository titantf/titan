/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { API_DOWN_ANSWER_S, apiRecheck } from "./api-recheck";

function screen() {
	const page = { hidden: false };
	const answers: (() => void)[] = [];
	const said: number[] = [];
	const signals: AbortSignal[] = [];
	let asks = 0;
	const recheck = apiRecheck({
		ask: (signal) => {
			asks += 1;
			signals.push(signal);
			return new Promise<void>((resolve) => {
				answers.push(resolve);
			});
		},
		every: 30,
		onLeft: (seconds) => said.push(seconds),
		rests: () => page.hidden,
	});
	return {
		answer: async () => {
			answers.shift()?.();
			await new Promise((resolve) => setTimeout(resolve, 0));
		},
		asks: () => asks,
		said,
		show: (shown: boolean) => {
			page.hidden = !shown;
			recheck.seen();
		},
		signals,
		tick: (times: number) => {
			for (let i = 0; i < times; i += 1) {
				recheck.tick();
			}
		},
	};
}

describe("the API-down screen's countdown", () => {
	test("counts down, asks at 0 and starts again after the answer", async () => {
		const s = screen();
		s.tick(29);
		expect(s.said.at(-1)).toBe(1);
		expect(s.asks()).toBe(0);
		s.tick(1);
		expect(s.said.at(-1)).toBe(0);
		s.tick(5); // no second ask while one is out
		expect(s.asks()).toBe(1);
		await s.answer();
		expect(s.said.at(-1)).toBe(30);
	});

	test("a hidden tab asks for nothing, and once at once when shown (#1459)", async () => {
		const s = screen();
		s.tick(10);
		s.show(false);
		s.tick(600);
		expect(s.asks()).toBe(0);
		s.show(true);
		expect(s.asks()).toBe(1);
		// Hidden and shown again while the answer is out: still one.
		s.show(false);
		s.show(true);
		expect(s.asks()).toBe(1);
		await s.answer();
		s.tick(29);
		expect(s.asks()).toBe(1);
		s.tick(1);
		expect(s.asks()).toBe(2);
	});

	test("an ask without an answer is given up on, and the next one follows", async () => {
		const s = screen();
		s.tick(30);
		s.tick(API_DOWN_ANSWER_S - 1);
		expect(s.said.at(-1)).toBe(0);
		expect(s.signals[0]?.aborted).toBe(false);
		s.tick(1);
		expect(s.signals[0]?.aborted).toBe(true);
		expect(s.said.at(-1)).toBe(30);
		s.tick(30);
		expect(s.asks()).toBe(2);
		// The first one ends now: the second is still out.
		await s.answer();
		expect(s.said.at(-1)).toBe(0);
		await s.answer();
		expect(s.said.at(-1)).toBe(30);
	});
});
