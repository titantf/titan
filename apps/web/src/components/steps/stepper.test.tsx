/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { CountStepper, DoneStepper, Stepper } from "./stepper";
import { partSegments } from "./stepper-model";

const TICK = /lucide-check/g;
const DONE = /bg-success/g;
/** The tint and the edge of the segment that counts now. */
const CURRENT = /color-mix|box-shadow/;

const segments = partSegments([
	{ count: null, done: true, id: "a" },
	{ count: { have: 2, need: 8 }, done: false, id: "b" },
	{ count: null, done: false, id: "c" },
]);

describe("Stepper", () => {
	test("done has a tick, what counts now fills with its own progress", () => {
		const html = renderToStaticMarkup(
			<Stepper label="1 of 3 done" segments={segments} />
		);
		expect(html).toContain('role="img"');
		expect(html).toContain('aria-label="1 of 3 done"');
		expect(html.match(TICK)).toHaveLength(1);
		expect(html).toContain("width:25%");
		expect(html).toContain("motion-reduce:transition-none");
	});

	test("of several segments, the one that counts now stands out", () => {
		expect(renderToStaticMarkup(<Stepper segments={segments} />)).toMatch(
			CURRENT
		);
	});

	test("the words next to it are read out, not the bar", () => {
		const html = renderToStaticMarkup(<DoneStepper segments={segments} />);
		expect(html).toContain('aria-hidden="true"');
		expect(html).toContain("of 3 done");
	});
});

describe("CountStepper", () => {
	const html = (value: number, max: number) =>
		renderToStaticMarkup(<CountStepper label="Jobs" max={max} value={value} />);

	test("a small count is cut in its units", () => {
		expect(html(3, 10).match(DONE)).toHaveLength(3);
		expect(html(3, 10)).toContain('aria-valuenow="3"');
	});

	test("one bar has a plain track, so it does not look full at 0", () => {
		for (const max of [1, 1381]) {
			expect(html(0, max)).not.toMatch(CURRENT);
			expect(html(0, max)).toContain("bg-tint-strong");
			expect(html(0, max)).toContain("width:0%");
		}
		expect(html(0, 3)).toMatch(CURRENT);
	});

	test("a large one is one bar, green with a tick when it is full", () => {
		expect(html(15, 60)).toContain("width:25%");
		expect(html(15, 60)).not.toContain("bg-success");
		expect(html(80, 60).match(TICK)).toHaveLength(1);
		expect(html(80, 60)).toContain('aria-valuenow="60"');
	});
});
