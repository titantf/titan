/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { EventItem } from "@hype/contracts/events";

import {
	applyRsvp,
	connectUrlFor,
	eventPerks,
	eventPhase,
	eventPlace,
	eventTimes,
	eventWhen,
	mergeUpcoming,
	shownTags,
	upcomingWindow,
} from "./events";

const event = (over: Partial<EventItem>): EventItem =>
	({
		allDay: false,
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

describe("eventPhase", () => {
	const christmas = event({
		endAt: "2026-12-26T12:00:00.000Z",
		// What the server said while it ran: the clock decides, not this.
		live: true,
		startAt: "2026-12-24T10:00:00.000Z",
	});

	test("starts, runs and ends by the clock", () => {
		const at = (iso: string) => eventPhase(christmas, Date.parse(iso));
		expect(at("2026-12-24T09:59:59.000Z")).toBe("upcoming");
		expect(at("2026-12-24T10:00:00.000Z")).toBe("live");
		expect(at("2026-12-26T12:00:00.000Z")).toBe("live");
		expect(at("2026-12-26T12:00:01.000Z")).toBe("ended");
		expect(at("2027-01-05T12:00:00.000Z")).toBe("ended");
	});

	test("an all-day event runs for 24 hours, one without an end is over once it began", () => {
		const start = "2026-12-25T12:00:00.000Z";
		const allDay = event({ allDay: true, endAt: start, startAt: start });
		expect(eventPhase(allDay, Date.parse("2026-12-26T11:00:00.000Z"))).toBe(
			"live"
		);
		expect(eventPhase(allDay, Date.parse("2026-12-26T12:01:00.000Z"))).toBe(
			"ended"
		);
		expect(
			eventPhase(
				event({ endAt: null, startAt: start }),
				Date.parse("2026-12-25T12:01:00.000Z")
			)
		).toBe("ended");
	});
});

describe("event times", () => {
	// Noon UTC: the same date in every zone a test runs in.
	const start = "2026-12-25T12:00:00.000Z";

	test("an all-day event has the date its maker picked and no hours", () => {
		// Midnight on 25 December in Singapore and in New York.
		for (const midnight of [
			"2026-12-24T16:00:00.000Z",
			"2026-12-25T05:00:00.000Z",
		]) {
			const allDay = event({
				allDay: true,
				endAt: midnight,
				startAt: midnight,
			});
			expect(eventTimes(allDay, Date.parse(start))).toEqual([
				{ label: "All day", value: "Fri, Dec 25" },
			]);
			expect(eventTimes(allDay, Date.parse("2027-01-05T12:00:00Z"))).toEqual([
				{ label: "All day", value: "Fri, Dec 25, 2026" },
			]);
			expect(eventWhen(allDay, Date.parse(midnight) - 86_400_000)).toBe(
				"Fri, Dec 25, all day · in 1d"
			);
		}
	});

	test("other events have a start, and an end when they have one", () => {
		const rows = (endAt: string | null) =>
			eventTimes(event({ endAt, startAt: start })).map((r) => r.label);
		expect(rows("2026-12-25T14:00:00.000Z")).toEqual(["Starts", "Ends"]);
		expect(rows(null)).toEqual(["Starts"]);
	});

	test("the list says live or ended by the clock", () => {
		const e = event({ endAt: "2026-12-25T14:00:00.000Z", startAt: start });
		expect(eventWhen(e, Date.parse("2026-12-25T13:00:00.000Z"))).toBe(
			"Live now"
		);
		expect(eventWhen(e, Date.parse("2026-12-25T15:00:00.000Z"))).toBe("Ended");
	});
});

describe("what an event brings", () => {
	const tags = ["Community", "boss-fight", "supply-x3", "agent-tags"];

	test("codes are not shown as tags", () => {
		expect(shownTags(tags)).toEqual(["Community"]);
	});

	test("they are lines that say what players get, before the boosts", () => {
		expect(
			eventPerks({
				agentTags: { left: 40, total: 100 },
				boosts: [{ id: "b", text: "Double XP" }],
				event: { tags },
			}).map((p) => p.text)
		).toEqual([
			"3x supply drops, supply chests and item boxes",
			"Bosses attack Orange servers",
			"A numbered name tag for the first 100 players, 40 of 100 left",
			"Double XP",
		]);
		expect(eventPerks({ boosts: [], event: { tags: [] } })).toEqual([]);
	});
});

describe("eventPlace", () => {
	const place = (link: string, serverIp = "") => eventPlace({ link, serverIp });

	test("an event at a link says where it is", () => {
		expect(place("https://discord.gg/abc")?.label).toBe(
			"On Discord · discord.gg"
		);
		expect(place("https://www.twitch.tv/titan")).toEqual({
			label: "Online · twitch.tv",
			url: "https://www.twitch.tv/titan",
		});
	});

	test("a server comes first, and only web links open", () => {
		expect(place("https://discord.gg/abc", "1.2.3.4:27015")).toBeNull();
		expect(place("")).toBeNull();
		expect(place("javascript:alert(1)")).toBeNull();
		expect(place("https://titan.tf@evil.example/")).toBeNull();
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
