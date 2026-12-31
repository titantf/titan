/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	cardAt,
	distanceAt,
	FIRST_STRIP,
	nextStrip,
	positionOf,
	seeded,
} from "./slide-strip";

const ROUND = { id: 41, result: 537 };

describe("nextStrip", () => {
	const strip = nextStrip(FIRST_STRIP, FIRST_STRIP.rest, ROUND);

	test("stops on the card of the server's result", () => {
		expect(strip.cards[strip.landed]?.multiplier).toBe(537);
		expect(cardAt(strip.rest, strip.cards.length)).toBe(strip.landed);
		expect(cardAt(strip.to, strip.cards.length)).toBe(strip.landed);
		expect(distanceAt(strip.rest, strip.landed)).toBeCloseTo(0);
	});

	test("starts with the same card in the same place", () => {
		const before = FIRST_STRIP.cards[cardAt(FIRST_STRIP.rest, 99)];
		expect(strip.cards[cardAt(strip.from, 99)]?.id).toBe(before?.id ?? "");
		const later = nextStrip(strip, strip.rest, { id: 42, result: 100 });
		const here = cardAt(later.from, later.cards.length);
		expect(later.cards[here]?.id).toBe("41-result");
		expect(distanceAt(later.from, here)).toBeCloseTo(0);
	});

	test("does not grow from round to round, and no card is there twice", () => {
		let now = strip;
		for (let id = 42; id < 52; id += 1) {
			now = nextStrip(now, now.rest, { id, result: 100 + id });
		}
		expect(now.cards.length).toBe(strip.cards.length);
		expect(new Set(now.cards.map((card) => card.id)).size).toBe(
			now.cards.length
		);
	});

	test("draws the same cards for the same round", () => {
		expect(nextStrip(FIRST_STRIP, FIRST_STRIP.rest, ROUND)).toEqual(strip);
	});
});

test("the other cards stay between 1.00x and 100.00x", () => {
	const strip = nextStrip(FIRST_STRIP, positionOf(3), ROUND);
	for (const { multiplier } of strip.cards) {
		expect(multiplier).toBeGreaterThanOrEqual(100);
		expect(multiplier).toBeLessThanOrEqual(10_000);
	}
	const draw = seeded("");
	expect(draw()).toBeLessThan(1);
});
