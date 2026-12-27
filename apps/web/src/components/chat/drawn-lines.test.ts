/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { ChatMapChange } from "@hype/contracts/chat";
import type { Entry } from "@/components/chat/message-groups";
import {
	ABOVE_DIVIDER,
	DRAW_STEP,
	drawMore,
	drawnLines,
	firstDraw,
	linesThatFit,
	NONE_WAITING,
	newestOnly,
	type Waiting,
} from "./drawn-lines";

const FIT = 13;

const line = (id: string): Entry => ({
	change: { id } as ChatMapChange,
	id,
	kind: "map",
});

/** `count` lines, with the divider above line `divider` when given. */
function lines(count: number, divider?: number): Entry[] {
	const out = Array.from({ length: count }, (_, i) => line(`l${i}`));
	if (divider !== undefined) {
		out.splice(divider, 0, { id: "divider", kind: "marker" });
	}
	return out;
}

/** Every draw until all lines are on the page. */
function draws(all: Entry[]): Waiting[] {
	let last = firstDraw(all, FIT);
	const out = [last];
	while (last.above + last.below > 0) {
		last = drawMore(last);
		out.push(last);
	}
	return out;
}

describe("the first draw", () => {
	test("is about one screen of a phone, never less than a step", () => {
		expect(linesThatFit(844)).toBe(FIT);
		expect(linesThatFit(0)).toBe(DRAW_STEP);
	});

	test("is the newest lines", () => {
		const all = lines(100);
		const shown = drawnLines(all, firstDraw(all, FIT));
		expect(shown).toEqual(all.slice(-FIT));
	});

	test("is every line of a short channel", () => {
		const all = lines(FIT);
		expect(firstDraw(all, FIT)).toEqual(NONE_WAITING);
		expect(drawnLines(all, NONE_WAITING)).toBe(all);
	});

	test("ends at the newest line when the new ones fit", () => {
		const all = lines(100, 95);
		expect(firstDraw(all, FIT)).toEqual(newestOnly(101, FIT));
	});

	test("starts at the divider when more is new than fits", () => {
		const all = lines(100, 40);
		const shown = drawnLines(all, firstDraw(all, FIT));
		expect(shown).toHaveLength(FIT);
		expect(shown[ABOVE_DIVIDER]?.id).toBe("divider");
	});

	test("starts at the top when every line is new", () => {
		const all = lines(100, 0);
		expect(firstDraw(all, FIT)).toEqual({ above: 0, below: 101 - FIT });
	});
});

describe("the steps after it", () => {
	test("add at most a step each and end with every line", () => {
		for (const divider of [undefined, 0, 40, 95]) {
			const all = lines(100, divider);
			const counts = draws(all).map((w) => drawnLines(all, w).length);
			expect(counts.at(-1)).toBe(all.length);
			for (const [i, count] of counts.entries()) {
				const more = count - (counts[i - 1] ?? count);
				expect(more).toBeLessThanOrEqual(DRAW_STEP);
			}
		}
	});

	test("fill up below the reader before the older lines", () => {
		const steps = draws(lines(100, 40));
		const [{ above } = NONE_WAITING] = steps;
		expect(above).toBeGreaterThan(0);
		for (const step of steps) {
			expect(step.below === 0 || step.above === above).toBe(true);
		}
	});

	test("a line that arrives meanwhile is drawn", () => {
		const all = lines(100);
		const waiting = firstDraw(all, FIT);
		expect(drawnLines([...all, line("new")], waiting).at(-1)?.id).toBe("new");
	});
});
