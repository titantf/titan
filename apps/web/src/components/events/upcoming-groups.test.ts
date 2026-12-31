/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import type { EventItem } from "./types";
import { groupEvents } from "./upcoming-groups";
import { quarterRange } from "./utils";

const at = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const event = (start: string, end: string) =>
	({
		allDay: false,
		endAt: at(end).toISOString(),
		startAt: at(start).toISOString(),
	}) as EventItem;

const TODAY = at("2026-12-29");
const RUNNING = event("2026-11-25", "2027-02-28");
const LATER = event("2027-01-20", "2027-01-22");

const daysOf = (id: "Q1" | "Q4", events: EventItem[]) =>
	groupEvents(
		id,
		quarterRange(id, TODAY, "UTC").from,
		events,
		"UTC",
		TODAY.getTime()
	).map(({ day }) => day.toISOString().slice(0, 10));

describe("the days of a quarter", () => {
	test("an event that runs already is on the first day of the next quarter", () => {
		expect(daysOf("Q1", [LATER, RUNNING])).toEqual([
			"2027-01-01",
			"2027-01-20",
		]);
	});

	test("in the running quarter it is on today, not on the day it began", () => {
		expect(daysOf("Q4", [RUNNING])).toEqual(["2026-12-29"]);
	});
});
