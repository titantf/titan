/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { apiRecheck } from "./api-recheck";

function screen() {
	const page = { hidden: false };
	const answers: (() => void)[] = [];
	const said: number[] = [];
	let asks = 0;
	const recheck = apiRecheck({
		ask: () => {
			asks += 1;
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
});
