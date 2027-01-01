/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { ConfettiFall, SLIPS } from "@/lib/confetti-fall";
import type { Stage } from "@/lib/fireworks";

/** The same "random" numbers on every run. */
function seeded(start = 7) {
	let state = start;
	return () => {
		state = (state * 16_807) % 2_147_483_647;
		return state / 2_147_483_647;
	};
}

const DESKTOP: Stage = { height: 900, phone: false, width: 1440 };
const PHONE: Stage = { height: 800, phone: true, width: 390 };
const FRAME = 1000 / 30;

function run(fall: ConfettiFall, seconds: number) {
	for (let ms = 0; ms < seconds * 1000; ms += FRAME) {
		fall.step(FRAME);
	}
}

/** Slips in the top, middle and bottom third of the window. */
function thirds(fall: ConfettiFall): number[] {
	const counts = [0, 0, 0];
	for (const { y } of fall.places) {
		const third = Math.min(2, Math.max(0, Math.floor(y * 3)));
		counts[third] = (counts[third] ?? 0) + 1;
	}
	return counts;
}

describe("the falling confetti", () => {
	test("fills the whole window from the first picture and never runs out", () => {
		for (const stage of [DESKTOP, PHONE]) {
			const fall = new ConfettiFall(stage, seeded());
			const count = stage.phone ? SLIPS.phone : SLIPS.desktop;
			for (const seconds of [0, 15, 300]) {
				run(fall, seconds);
				expect(fall.places).toHaveLength(count);
				expect(Math.min(...thirds(fall))).toBeGreaterThan(0);
			}
		}
	});

	test("falls down, and comes in again at the top", () => {
		const fall = new ConfettiFall(DESKTOP, seeded());
		const before = fall.places;
		fall.step(FRAME);
		const lower = fall.places.filter(({ y }, i) => y > (before[i]?.y ?? 1));
		expect(lower.length).toBeGreaterThan(SLIPS.desktop - 3);
		run(fall, 60);
		for (const { x, y } of fall.places) {
			expect(x).toBeGreaterThanOrEqual(0);
			expect(x).toBeLessThanOrEqual(1);
			expect(y).toBeGreaterThan(-0.05);
			expect(y).toBeLessThan(1.05);
		}
	});

	test("a phone turned on its side gets more, and back again fewer", () => {
		const fall = new ConfettiFall(PHONE, seeded());
		fall.resize({ height: 390, phone: false, width: 800 });
		expect(fall.places).toHaveLength(SLIPS.desktop);
		fall.resize(PHONE);
		expect(fall.places).toHaveLength(SLIPS.phone);
	});

	test("a page opened in the background, without a size, starts spread out", () => {
		const fall = new ConfettiFall(
			{ height: 0, phone: false, width: 0 },
			seeded()
		);
		fall.resize(DESKTOP);
		expect(Math.min(...thirds(fall))).toBeGreaterThan(0);
	});
});
