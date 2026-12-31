/// <reference types="bun" />
// A countdown to a time of the server is right on a device whose clock is not.
import { afterEach, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { Until } from "@/components/arcade/hub/status-parts";
import { learnServerClock } from "@/lib/server-clock";
import { Countdown } from "./countdown";

const MINUTE = 60_000;

/** The server's clock is `ms` ahead of this device's. */
const serverAheadBy = (ms: number) =>
	learnServerClock(
		new Headers({ date: new Date(Date.now() + ms).toUTCString() }),
		true
	);
const inMs = (ms: number) => new Date(Date.now() + ms).toISOString();

afterEach(() => serverAheadBy(0));

test("a device that is 10 minutes fast does not end the time early", () => {
	serverAheadBy(-10 * MINUTE);
	const to = inMs(-5 * MINUTE);
	expect(renderToStaticMarkup(<Countdown to={to} />)).not.toContain("Ending");
	expect(renderToStaticMarkup(<Until ended="drawing" to={to} />)).not.toContain(
		"drawing"
	);
});

test("a device that is 10 minutes slow sees that the time is up", () => {
	serverAheadBy(10 * MINUTE);
	const to = inMs(5 * MINUTE);
	expect(renderToStaticMarkup(<Countdown to={to} />)).toContain("Ending");
	expect(renderToStaticMarkup(<Until ended="drawing" to={to} />)).toContain(
		"drawing"
	);
});
