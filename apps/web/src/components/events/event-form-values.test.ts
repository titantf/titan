/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { ApiError } from "@/lib/api-client";

import {
	editEventValues,
	eventRequestBody,
	isAllDay,
	MAX_EVENT_TAGS,
	newEventValues,
	saveErrorMessage,
	withAllDay,
	withTag,
} from "./event-form-values";

// Local times throughout: the form edits `datetime-local` values.
const NOW = new Date(2026, 0, 2, 10, 30, 45);

describe("newEventValues", () => {
	test("starts this minute and lasts an hour, everything else empty", () => {
		const values = newEventValues(NOW);
		expect(values.startAt).toBe("2026-01-02T10:30");
		expect(values.endAt).toBe("2026-01-02T11:30");
		expect(values).toMatchObject({
			banner: "",
			boosts: [],
			canRegister: false,
			challengeSetId: null,
			repeatEnd: null,
			repeatInterval: "none",
			system: false,
			tags: [],
			title: "",
		});
	});

	test("does not change the date it is given", () => {
		const now = new Date(NOW);
		newEventValues(now);
		expect(now.getSeconds()).toBe(45);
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
		expect(body.startAt).toBe(new Date("2026-01-02T10:30").toISOString());
		expect(body.endAt).toBe(new Date("2026-01-02T11:30").toISOString());
		expect(body.repeatEnd).toBe(new Date("2026-03-01T23:59:59").toISOString());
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

	test("then the first field error with its field", () => {
		expect(
			saveErrorMessage(apiError({ fieldErrors: { banner: ["Invalid url"] } }))
		).toBe("banner: Invalid url");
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
