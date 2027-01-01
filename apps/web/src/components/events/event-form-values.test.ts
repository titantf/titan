/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { ApiError } from "@/lib/api-client";

import {
	changedCoHosts,
	editEventValues,
	eventLength,
	eventRequestBody,
	guildEventValues,
	isAllDay,
	MAX_EVENT_TAGS,
	newEventValues,
	saveErrorMessage,
	withAllDay,
	withAudience,
	withDiscordEvent,
	withStart,
	withTag,
} from "./event-form-values";

// Local times throughout: the form edits `datetime-local` values, and without
// a zone the helpers use this machine's.
const NOW = new Date(2026, 0, 2, 10, 30, 45);

describe("newEventValues", () => {
	test("starts at a full hour, lasts two hours, everything else empty", () => {
		const values = newEventValues(NOW);
		expect(values.startAt).toBe("2026-01-02T12:00");
		expect(values.endAt).toBe("2026-01-02T14:00");
		expect(values).toMatchObject({
			banner: "",
			boosts: [],
			canRegister: false,
			challengeSetId: null,
			coHostIds: [],
			contractIds: [],
			hostId: null,
			repeatEnd: null,
			repeatInterval: "none",
			system: false,
			tags: [],
			title: "",
		});
	});

	test("late in the evening it starts the next day", () => {
		const values = newEventValues(new Date(2026, 0, 2, 22, 5));
		expect(values.startAt).toBe("2026-01-03T00:00");
		expect(values.endAt).toBe("2026-01-03T02:00");
	});

	test("does not change the date it is given", () => {
		const now = new Date(NOW);
		newEventValues(now);
		expect(now.getSeconds()).toBe(45);
	});
});

describe("an event for the guild alone", () => {
	test("takes answers and has one date", () => {
		const values = withAudience(newEventValues(NOW), true);
		expect(values).toMatchObject({ canRegister: true, guildOnly: true });
		expect(
			guildEventValues({
				...values,
				repeatEnd: "2026-06-01",
				repeatInterval: "week",
			})
		).toMatchObject({
			guildOnly: true,
			repeatEnd: null,
			repeatInterval: "none",
		});
	});

	test("goes back to one for everyone", () => {
		const values = withAudience(newEventValues(NOW), true);
		expect(withAudience(values, false).guildOnly).toBe(false);
	});
});

describe("editEventValues", () => {
	test("turns saved times into input values", () => {
		const saved = {
			...newEventValues(NOW),
			endAt: new Date(2026, 0, 3, 18, 0).toISOString(),
			repeatEnd: new Date(2026, 5, 1, 12, 0).toISOString(),
			startAt: new Date(2026, 0, 3, 16, 5).toISOString(),
			title: "Saxton Hale night",
		};
		expect(editEventValues(saved)).toMatchObject({
			endAt: "2026-01-03T18:00",
			repeatEnd: "2026-06-01",
			startAt: "2026-01-03T16:05",
			title: "Saxton Hale night",
		});
	});

	test("a hand-picked zone fills the inputs on its own clock and saves the same instants", () => {
		const zone = "Asia/Singapore";
		const saved = {
			...newEventValues(NOW),
			endAt: "2026-01-03T18:00:00.000Z",
			repeatEnd: "2026-06-01T15:59:59.000Z",
			repeatInterval: "week" as const,
			startAt: "2026-01-03T15:30:00.000Z",
		};
		const values = editEventValues(saved, zone);
		expect(values).toMatchObject({
			endAt: "2026-01-04T02:00",
			repeatEnd: "2026-06-01",
			startAt: "2026-01-03T23:30",
		});
		expect(eventRequestBody(values, zone)).toMatchObject({
			endAt: saved.endAt,
			repeatEnd: saved.repeatEnd,
			startAt: saved.startAt,
			timeZone: zone,
		});
	});

	describe("a series that repeats in another zone than the editor's", () => {
		const zone = "Asia/Singapore";
		const series = {
			...newEventValues(NOW),
			endAt: "2026-07-02T03:00:00.000Z",
			// The end of 31 July in Los Angeles: 1 August in Singapore.
			repeatEnd: "2026-08-01T06:59:59.000Z",
			repeatInterval: "week" as const,
			startAt: "2026-07-02T01:00:00.000Z",
			timeZone: "America/Los_Angeles",
		};
		const values = editEventValues(series, zone);
		const sent = (change: Partial<typeof values>) =>
			eventRequestBody({ ...values, ...change }, zone, series).repeatEnd;

		test("shows its last day there and sends it back as it was", () => {
			expect(values.repeatEnd).toBe("2026-07-31");
			expect(sent({ title: "New name" })).toBe(series.repeatEnd);
		});

		test("another last day ends there too", () => {
			expect(sent({ repeatEnd: "2026-08-07" })).toBe(
				"2026-08-08T06:59:59.000Z"
			);
		});

		test("a new start moves the series to the editor's zone, its last day too", () => {
			expect(sent({ startAt: "2026-07-02T10:00" })).toBe(
				"2026-07-31T15:59:59.000Z"
			);
		});

		test("an end that was not saved at the end of a day stays", () => {
			const odd = { ...series, repeatEnd: "2026-07-31T20:00:00.000Z" };
			expect(
				eventRequestBody(editEventValues(odd, zone), zone, odd).repeatEnd
			).toBe(odd.repeatEnd);
		});
	});

	test("keeps an empty repeat end empty", () => {
		expect(editEventValues(newEventValues(NOW)).repeatEnd).toBeNull();
	});
});

describe("eventRequestBody", () => {
	const values = {
		...newEventValues(NOW),
		repeatEnd: "2026-03-01",
		repeatInterval: "week" as const,
	};

	test("sends ISO times and ends the repeat at the last second of its day", () => {
		const body = eventRequestBody(values);
		expect(body.startAt).toBe(new Date("2026-01-02T12:00").toISOString());
		expect(body.endAt).toBe(new Date("2026-01-02T14:00").toISOString());
		expect(body.repeatEnd).toBe(new Date("2026-03-01T23:59:59").toISOString());
	});

	test("sends a time that is no date empty, for the API to refuse", () => {
		expect(eventRequestBody({ ...values, startAt: "" }).startAt).toBe("");
	});

	test("drops the repeat end when the event does not repeat", () => {
		expect(
			eventRequestBody({ ...values, repeatInterval: "none" }).repeatEnd
		).toBeNull();
	});
});

describe("all-day", () => {
	const values = newEventValues(NOW);

	test("an event is all-day when start and end are the same", () => {
		expect(isAllDay(values)).toBe(false);
		const midnight = "2026-01-02T00:00";
		expect(isAllDay({ endAt: midnight, startAt: midnight })).toBe(true);
	});

	test("on pins both ends to midnight of the start day", () => {
		const on = withAllDay(values, true);
		expect(on.startAt).toBe("2026-01-02T00:00");
		expect(on.endAt).toBe("2026-01-02T00:00");
		expect(isAllDay(on)).toBe(true);
	});

	test("off ends the event at 23:59 of that day", () => {
		const off = withAllDay(withAllDay(values, true), false);
		expect(off.startAt).toBe("2026-01-02T00:00");
		expect(off.endAt).toBe("2026-01-02T23:59");
	});
});

describe("moving the start", () => {
	const values = newEventValues(NOW);

	test("keeps the event's length", () => {
		const moved = withStart(values, "2026-01-05T23:00", eventLength(values));
		expect(moved.startAt).toBe("2026-01-05T23:00");
		expect(moved.endAt).toBe("2026-01-06T01:00");
	});

	test("keeps an all-day event all-day", () => {
		const day = withAllDay(values, true);
		const moved = withStart(day, "2026-01-05T18:30", eventLength(day));
		expect(moved.startAt).toBe("2026-01-05T00:00");
		expect(isAllDay(moved)).toBe(true);
	});

	test("leaves the end alone while the start is empty or half-typed", () => {
		for (const startAt of ["", "0002-01-05T18:30"]) {
			const moved = withStart(values, startAt, eventLength(values));
			expect(moved.startAt).toBe(startAt);
			expect(moved.endAt).toBe(values.endAt);
		}
	});

	test("an end before the start has no length to keep", () => {
		const wrong = { ...values, endAt: "2026-01-01T10:00" };
		expect(eventLength(wrong)).toBeNull();
		expect(eventLength({ ...values, endAt: "" })).toBeNull();
		expect(withStart(wrong, "2026-01-05T18:30", null).endAt).toBe(wrong.endAt);
	});
});

describe("changedCoHosts", () => {
	test("sends the list only when it is not the saved one", () => {
		expect(changedCoHosts([])).toBeUndefined();
		expect(changedCoHosts(["a", "b"], ["b", "a"])).toBeUndefined();
		expect(changedCoHosts(["a"])).toEqual(["a"]);
		expect(changedCoHosts([], ["a"])).toEqual([]);
		expect(changedCoHosts(["a", "c"], ["a", "b"])).toEqual(["a", "c"]);
	});
});

describe("withTag", () => {
	test("adds the trimmed tag without a trailing comma", () => {
		expect(withTag(["mge"], "  jump, ")).toEqual(["mge", "jump"]);
	});

	test("ignores empty and duplicate tags", () => {
		const tags = ["mge"];
		expect(withTag(tags, " , ")).toBe(tags);
		expect(withTag(tags, "mge")).toBe(tags);
	});

	test("stops at the tag limit", () => {
		const full = Array.from({ length: MAX_EVENT_TAGS }, (_, i) => `t${i}`);
		expect(withTag(full, "one-more")).toBe(full);
	});
});

describe("withDiscordEvent", () => {
	const typed = {
		...newEventValues(NOW),
		banner: "https://example.org/old.png",
		description: "Old details",
		serverIp: "192.0.2.1:27015",
		tags: ["mge"],
		title: "Old",
	};
	const fromDiscord = {
		banner: "https://example.org/new.png",
		description: "New details",
		endAt: new Date(2026, 0, 5, 21, 30).toISOString(),
		link: "https://discord.gg/example?event=200000000000000002",
		serverIp: "",
		startAt: new Date(2026, 0, 5, 19, 0).toISOString(),
		title: "Example Night",
	};

	test("fills in what Discord has and keeps the rest", () => {
		expect(withDiscordEvent(typed, fromDiscord)).toEqual({
			...typed,
			banner: "https://example.org/new.png",
			description: "New details",
			endAt: "2026-01-05T21:30",
			link: fromDiscord.link,
			startAt: "2026-01-05T19:00",
			title: "Example Night",
		});
		const bare = { ...fromDiscord, banner: "", description: "" };
		expect(withDiscordEvent(typed, bare)).toMatchObject({
			banner: typed.banner,
			description: "Old details",
		});
	});

	test("without an end it keeps the length, and is never all-day", () => {
		const open = { ...fromDiscord, endAt: null };
		const long = { ...typed, endAt: "2026-01-02T15:00" };
		expect(withDiscordEvent(long, open).endAt).toBe("2026-01-05T22:00");
		expect(withDiscordEvent(withAllDay(typed, true), open)).toMatchObject({
			endAt: "2026-01-05T21:00",
			startAt: "2026-01-05T19:00",
		});
	});
});

describe("saveErrorMessage", () => {
	const apiError = (details?: unknown) =>
		new ApiError(400, "VALIDATION_ERROR", "Invalid input", details);

	test("prefers the first form error", () => {
		expect(
			saveErrorMessage(
				apiError({
					fieldErrors: { title: ["Too long"] },
					formErrors: ["End must be after start"],
				})
			)
		).toBe("End must be after start");
	});

	test("then the first refused field, by its name on the form", () => {
		const refused = (field: string) =>
			saveErrorMessage(apiError({ fieldErrors: { [field]: ["Invalid"] } }));
		expect(refused("banner")).toBe(
			"Banner: use a full link that starts with https://"
		);
		expect(refused("serverIp")).toStartWith("Server IP: ");
		expect(refused("boosts")).toStartWith("Bonuses: ");
		expect(refused("repeatEnd")).toStartWith("End repeat: ");
	});

	test("a field the form does not know keeps its API name to itself", () => {
		for (const field of ["gems", "toString"]) {
			expect(
				saveErrorMessage(apiError({ fieldErrors: { [field]: ["Invalid"] } }))
			).toBe("Something on the form is not right. Check it and save it again.");
		}
	});

	test("then the API message", () => {
		expect(saveErrorMessage(apiError())).toBe("Invalid input");
	});

	test("a non-API failure gets the generic message", () => {
		expect(saveErrorMessage(new Error("offline"))).toBe(
			"Failed to save the event"
		);
	});
});
