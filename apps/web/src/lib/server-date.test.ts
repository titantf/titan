/// <reference types="bun" />
import { afterEach, expect, setSystemTime, test } from "bun:test";
import { dailyNumber } from "@hype/contracts/climb-engine";
import { sleighDay } from "@hype/contracts/sleigh-season";

import { learnServerClock } from "@/lib/server-clock";

import { serverDate } from "./server-date";

const SERVER = new Date("2026-12-30T23:30:00Z");
const HOUR = 60 * 60_000;

/** A device whose clock is `off` ms ahead of titan.tf's, after one answer. */
const deviceOff = (off: number) => {
	setSystemTime(new Date(SERVER.getTime() + off));
	learnServerClock(new Headers({ date: SERVER.toUTCString() }), true);
};

afterEach(() => {
	deviceOff(0);
	setSystemTime();
});

test("a device past midnight still gets titan.tf's day", () => {
	deviceOff(HOUR);
	expect(dailyNumber(serverDate())).toBe(dailyNumber(SERVER));
	expect(sleighDay(serverDate())).toBe(sleighDay(SERVER));
	expect(sleighDay(new Date())).toBe(sleighDay(SERVER) + 1);
});

test("a device a day behind gets it too", () => {
	deviceOff(-24 * HOUR);
	expect(serverDate()).toEqual(SERVER);
});
