/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { EventItem } from "@hype/contracts/events";

import {
	applyRsvp,
	connectUrlFor,
	mergeUpcoming,
	upcomingWindow,
} from "./events";

const event = (over: Partial<EventItem>): EventItem =>
	({
		counts: { maybe: 0, no: 0, yes: 0 },
		deleted: false,
		endAt: null,
		id: "e",
		myRsvp: null,
		startAt: "2026-10-24T18:00:00.000Z",
		...over,
	}) as EventItem;

describe("applyRsvp", () => {
	test("moves the vote between counters", () => {
		const a = applyRsvp(
			event({ counts: { maybe: 1, no: 0, yes: 2 }, myRsvp: "maybe" }),
			"yes"
		);
		expect(a.counts).toEqual({ maybe: 0, no: 0, yes: 3 });
		expect(a.myRsvp).toBe("yes");
		const cleared = applyRsvp(a, null);
		expect(cleared.counts.yes).toBe(2);
		expect(cleared.myRsvp).toBeNull();
	});

	test("never goes negative", () => {
		expect(applyRsvp(event({ myRsvp: "no" }), null).counts.no).toBe(0);
	});
});

describe("upcomingWindow", () => {
	test("is day aligned and stable during the day", () => {
		const a = upcomingWindow(Date.UTC(2026, 9, 23, 1, 0), 30);
		const b = upcomingWindow(Date.UTC(2026, 9, 23, 23, 0), 30);
		expect(a).toEqual(b);
		expect(a.from).toBe("2026-10-23T00:00:00.000Z");
		expect(a.to).toBe("2026-11-22T00:00:00.000Z");
	});
});

describe("mergeUpcoming", () => {
	test("drops shown, deleted and past events and sorts", () => {
		const now = Date.UTC(2026, 9, 23, 12);
		const items = [
			event({ id: "b", startAt: "2026-10-26T00:00:00.000Z" }),
			event({ id: "a", startAt: "2026-10-25T00:00:00.000Z" }),
			event({ id: "live", startAt: "2026-10-23T11:00:00.000Z" }),
			event({ deleted: true, id: "gone" }),
			event({ id: "past", startAt: "2026-10-22T00:00:00.000Z" }),
		];
		expect(
			mergeUpcoming([{ id: "live" }], items, now).map((e) => e.id)
		).toEqual(["a", "b"]);
	});
});

describe("connectUrlFor", () => {
	test("accepts host:port only", () => {
		expect(connectUrlFor("1.2.3.4:27015")).toBe(
			"steam://connect/1.2.3.4:27015"
		);
		expect(connectUrlFor("eu.titan.tf")).toBe("steam://connect/eu.titan.tf");
		expect(connectUrlFor("javascript:alert(1)")).toBeNull();
		expect(connectUrlFor("")).toBeNull();
	});
});
