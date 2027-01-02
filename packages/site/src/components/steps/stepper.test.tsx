/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { partSegments } from "@hype/contracts/steps";
import { renderToStaticMarkup } from "react-dom/server";

import { CountStepper, DoneStepper, Stepper } from "./stepper";

const TICK = /lucide-check/g;
const DONE = /data-state="done"/g;
const LINE = /tl-line/g;
const CURRENT = /data-state="current"/g;

const segments = partSegments([
	{ count: null, done: true, id: "a" },
	{ count: { have: 2, need: 8 }, done: false, id: "b" },
	{ count: null, done: false, id: "c" },
]);

describe("Stepper", () => {
	test("a node for each, and the line after the current one fills", () => {
		const html = renderToStaticMarkup(
			<Stepper label="1 of 3 done" segments={segments} />
		);
		expect(html).toContain('role="img"');
		expect(html).toContain('aria-label="1 of 3 done"');
		expect(html.match(DONE)).toHaveLength(1);
		expect(html.match(CURRENT)).toHaveLength(1);
		expect(html.match(LINE)).toHaveLength(2);
		expect(html).toContain("--tl-f:0.25");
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

	test("one bar has a plain track and no nodes", () => {
		for (const max of [1, 1381]) {
			expect(html(0, max)).not.toContain("tl-node");
			expect(html(0, max)).toContain("bg-tint-strong");
			expect(html(0, max)).toContain("width:0%");
		}
		expect(html(0, 3).match(CURRENT)).toHaveLength(1);
	});

	test("a large one is one bar, green with a tick when it is full", () => {
		expect(html(15, 60)).toContain("width:25%");
		expect(html(15, 60)).not.toContain("bg-success");
		expect(html(80, 60).match(TICK)).toHaveLength(1);
		expect(html(80, 60)).toContain('aria-valuenow="60"');
	});
});
