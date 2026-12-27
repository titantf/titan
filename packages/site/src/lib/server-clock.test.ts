import { beforeEach, describe, expect, test } from "bun:test";

import { learnServerClock, serverAhead } from "./server-clock";

const SERVER = "Sun, 27 Dec 2026 06:40:00 GMT";
const NOW = Date.parse(SERVER);
const MINUTE = 60_000;
const answer = (cacheControl: string, date = SERVER) =>
	new Headers({ "cache-control": cacheControl, date });

describe("titan.tf's time on a PC with a wrong clock", () => {
	beforeEach(() => learnServerClock(answer("no-store"), false, NOW));

	test("a clock that is behind or ahead is made up for", () => {
		learnServerClock(answer("private, no-store"), false, NOW - 10 * MINUTE);
		expect(serverAhead()).toBe(10 * MINUTE);
		learnServerClock(answer("private, no-store"), false, NOW + 3 * MINUTE);
		expect(serverAhead()).toBe(-3 * MINUTE);
	});

	test("a clock that is right again needs nothing", () => {
		learnServerClock(answer("no-store"), false, NOW - MINUTE);
		learnServerClock(answer("no-store"), false, NOW + 1800);
		expect(serverAhead()).toBe(0);
	});

	test("an answer a cache may have kept says nothing about now", () => {
		learnServerClock(answer("public, max-age=60"), false, NOW + MINUTE);
		learnServerClock(new Headers({ date: SERVER }), false, NOW + MINUTE);
		expect(serverAhead()).toBe(0);
		learnServerClock(new Headers({ date: SERVER }), true, NOW + MINUTE);
		expect(serverAhead()).toBe(-MINUTE);
	});

	test("an answer without a time changes nothing", () => {
		learnServerClock(answer("no-store"), false, NOW - MINUTE);
		learnServerClock(new Headers(), true, NOW);
		learnServerClock(answer("no-store", "soon"), true, NOW);
		expect(serverAhead()).toBe(MINUTE);
	});
});
