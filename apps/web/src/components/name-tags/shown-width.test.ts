import { describe, expect, test } from "bun:test";

import {
	isFar,
	isNewWidth,
	shownWidth,
	waitsForSight,
} from "@/components/name-tags/shown-width";

interface Box {
	left?: number;
	top?: number;
	width: number;
}

const rect = ({ left = 0, top = 0, width }: Box) => ({
	left,
	right: left + width,
	top,
	width,
});

/** A TaggedName box: the name and its tags, each with its own place. */
const box = (
	whole: Box,
	name: Box | null,
	tags: Box[] = [],
	inner: HTMLElement | null = null
) =>
	({
		contains: () => false,
		getBoundingClientRect: () => rect(whole),
		querySelector: () =>
			name
				? {
						getBoundingClientRect: () => rect(name),
						querySelector: () => inner,
					}
				: null,
		querySelectorAll: () =>
			tags.map((tag) => ({ getBoundingClientRect: () => rect(tag) })),
	}) as unknown as HTMLElement;

describe("isNewWidth: only a real change is measured again (#1459)", () => {
	test("a row held to its own width is left alone, rounding too", () => {
		expect(isNewWidth(121, 121)).toBe(false);
		expect(isNewWidth(121, 120.4)).toBe(false);
	});

	test("a row that grew, or was never measured, is not", () => {
		expect(isNewWidth(121, 180)).toBe(true);
		expect(isNewWidth(undefined, 121)).toBe(true);
	});
});

describe("isFar: rows out of sight wait their turn (#1459)", () => {
	const row = (top: number) => ({ bottom: top + 20, top });

	test("on the screen, or less than one screen away, is near", () => {
		for (const top of [-800, 0, 400, 1200]) {
			expect(isFar(row(top), 844)).toBe(false);
		}
	});

	test("the rest of a long board is far, above and below", () => {
		expect(isFar(row(1700), 844)).toBe(true);
		expect(isFar(row(-900), 844)).toBe(true);
	});
});

describe("waitsForSight: an undrawn row is not measured (#1459)", () => {
	const inRow = (late: boolean) => ({
		closest: (selector: string) =>
			late && selector === "[data-late-row]" ? {} : null,
	});

	test("a name in a late row waits until it is near the screen", () => {
		const row = inRow(true) as unknown as Element;
		expect(waitsForSight(row, false)).toBe(true);
		expect(waitsForSight(row, true)).toBe(false);
	});

	test("every other name is measured before the next frame", () => {
		const row = inRow(false) as unknown as Element;
		expect(waitsForSight(row, false)).toBe(false);
	});
});

describe("shownWidth: a nameplate ends at the name (#698)", () => {
	test("a tag that wrapped out of sight no longer counts", () => {
		const wrapped = { left: 10, top: 20, width: 80 };
		expect(
			shownWidth(
				box({ left: 10, width: 200 }, { left: 10, width: 120.4 }, [wrapped])
			)
		).toBe(121);
	});

	test("a tag on the name's line counts", () => {
		const front = { left: 10, width: 50 };
		const back = { left: 140, top: 20, width: 60 };
		expect(
			shownWidth(
				box({ left: 10, width: 200 }, { left: 60, width: 70 }, [front, back])
			)
		).toBe(120);
	});

	test("a tag hidden on phones has no size and does not count", () => {
		expect(
			shownWidth(box({ width: 200 }, { width: 90 }, [{ left: 0, width: 0 }]))
		).toBe(90);
	});

	test("everything shows: the box keeps its width", () => {
		expect(
			shownWidth(
				box({ width: 150 }, { width: 100 }, [{ left: 100, width: 50 }])
			)
		).toBeNull();
	});

	describe("a name with a title after it, its own tag wrapped away", () => {
		const row = { left: 10, width: 200 };
		const name = box(row, { left: 10, width: 120 }, [
			{ left: 10, top: 20, width: 90 },
		]);

		test("a title that does not fit leaves no gap after the name", () => {
			const title = { left: 10, top: 20, width: 110 };
			expect(shownWidth(box(row, row, [title], name))).toBe(120);
		});

		test("a title that fits once the name is held still counts", () => {
			const title = { left: 10, top: 20, width: 50 };
			expect(shownWidth(box(row, row, [title], name))).toBe(170);
		});
	});

	test("no name, or a box not laid out: nothing to hold", () => {
		expect(shownWidth(box({ width: 150 }, null))).toBeNull();
		expect(shownWidth(box({ width: 0 }, { width: 0 }))).toBeNull();
	});
});
