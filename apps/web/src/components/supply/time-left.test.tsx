/// <reference types="bun" />
// A countdown calls `onDone` once. When its moment moves on (an offer that
// opened now counts to its end, the next order is on its way), React has to
// start a new countdown, or the second end never refreshes the page.
import { expect, test } from "bun:test";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { TimeLeft } from "./time-left";

const NOW = "2026-12-01T12:00:00.000Z";
const OPENS = "2026-12-01T13:00:00.000Z";
const ENDS = "2026-12-03T12:00:00.000Z";

const keyFor = (to: string, serverNow = NOW) => TimeLeft({ serverNow, to }).key;

test("a new moment is a new countdown", () => {
	expect(keyFor(OPENS)).not.toBe(keyFor(ENDS));
});

test("a refresh with the same moment keeps the countdown", () => {
	expect(keyFor(ENDS, OPENS)).toBe(keyFor(ENDS));
});

test("shows the time left, and the done label once it has passed", () => {
	const html = (to: string) =>
		renderWithSwitches(
			<TimeLeft doneLabel="a moment" serverNow={OPENS} to={to} />,
			null
		);
	expect(html(ENDS)).toContain(">1 d 23 h</time>");
	expect(html(NOW)).toContain(">a moment</time>");
});
