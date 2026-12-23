/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { StaffNewsRow } from "@hype/contracts/staff-events-news";

import {
	blankNews,
	moveStart,
	NEWS_FIELD,
	newsFormErrors,
	newsFromRow,
	newsInput,
	newsRunAgain,
} from "./news-form";

// 1 Dec 2026 07:59 in Singapore is still 30 Nov, 23:59 in UTC.
const NOW = new Date("2026-12-01T07:59:30+08:00");

const row = (over: Partial<StaffNewsRow> = {}): StaffNewsRow => ({
	body: "Double XP all weekend.",
	createdAt: null,
	createdBy: null,
	endsAt: "2026-11-20T18:30:15.000Z",
	id: "a".repeat(24),
	link: "https://titan.tf/blog/1",
	startsAt: "2026-11-13T18:30:00.000Z",
	state: "ended",
	title: "Double XP",
	...over,
});

const SINGAPORE = "Asia/Singapore";
const NEW_YORK = "America/New_York";

const errorsOf = (values: ReturnType<typeof blankNews>) =>
	Object.fromEntries(
		Object.entries(newsFormErrors(values)).filter(([, message]) => message)
	);

describe("in-game news form", () => {
	test("a new entry starts now and runs a week", () => {
		expect(blankNews(NOW, "UTC")).toEqual({
			body: "",
			endsAt: "2026-12-07T23:59",
			link: "",
			startsAt: "2026-11-30T23:59",
			title: "",
			zone: "UTC",
		});
		expect(blankNews(NOW, SINGAPORE)).toMatchObject({
			endsAt: "2026-12-08T07:59",
			startsAt: "2026-12-01T07:59",
			zone: SINGAPORE,
		});
	});

	test("editing shows the stored times in the form's zone", () => {
		expect(newsFromRow(row(), "UTC")).toMatchObject({
			endsAt: "2026-11-20T18:30",
			startsAt: "2026-11-13T18:30",
			title: "Double XP",
		});
		expect(newsFromRow(row(), SINGAPORE)).toMatchObject({
			endsAt: "2026-11-21T02:30",
			startsAt: "2026-11-14T02:30",
		});
	});

	test("run again: same text, from now, for as long as before", () => {
		const again = newsRunAgain(row(), NOW, "UTC");
		expect(again).toMatchObject({
			body: "Double XP all weekend.",
			endsAt: "2026-12-07T23:59",
			link: "https://titan.tf/blog/1",
			startsAt: "2026-11-30T23:59",
			title: "Double XP",
		});
		// Ended straight after it started: a day instead of no time at all.
		const brief = row({ endsAt: "2026-11-13T18:31:00.000Z" });
		expect(newsRunAgain(brief, NOW, "UTC").endsAt).toBe("2026-12-01T23:59");
	});

	test("a run keeps its length on the clock when summer time ends or starts", () => {
		// 18:00 to 18:00 a week later: New York turned the clocks back in it.
		const autumn = row({
			endsAt: "2026-11-06T23:00:00.000Z",
			startsAt: "2026-10-30T22:00:00.000Z",
		});
		expect(newsRunAgain(autumn, NOW, NEW_YORK)).toMatchObject({
			endsAt: "2026-12-07T18:59",
			startsAt: "2026-11-30T18:59",
		});
		const spring = moveStart(
			blankNews(NOW, NEW_YORK),
			"2027-03-10T18:00",
			true
		);
		expect(newsInput(spring)).toMatchObject({
			endsAt: "2027-03-17T22:00:00.000Z",
			startsAt: "2027-03-10T23:00:00.000Z",
		});
	});

	test("To follows From (a week on a new entry) until staff set To", () => {
		const fresh = blankNews(NOW, "UTC");
		expect(moveStart(fresh, "2026-12-10T12:00", true)).toMatchObject({
			endsAt: "2026-12-17T12:00",
			startsAt: "2026-12-10T12:00",
		});
		// Run again keeps the earlier run length (a day here).
		const again = newsRunAgain(
			row({ endsAt: "2026-11-14T18:30:00.000Z" }),
			NOW,
			"UTC"
		);
		expect(moveStart(again, "2026-12-10T12:00", true).endsAt).toBe(
			"2026-12-11T12:00"
		);
		// To set by hand (or an edit): only From changes.
		expect(moveStart(fresh, "2026-12-10T12:00", false)).toMatchObject({
			endsAt: fresh.endsAt,
			startsAt: "2026-12-10T12:00",
		});
		// From cleared or half typed: To stays.
		expect(moveStart(fresh, "", true)).toMatchObject({
			endsAt: fresh.endsAt,
			startsAt: "",
		});
	});

	test("errors sit on their fields: To after From, https link, title", () => {
		const good = { ...blankNews(NOW, "UTC"), title: "Hello" };
		expect(errorsOf(good)).toEqual({});
		expect(errorsOf({ ...good, endsAt: good.startsAt })).toEqual({
			[NEWS_FIELD.endsAt]: "To must be after From.",
		});
		expect(errorsOf({ ...good, endsAt: "2026-11-01T00:00" })).toEqual({
			[NEWS_FIELD.endsAt]: "To must be after From.",
		});
		expect(errorsOf({ ...good, endsAt: "", startsAt: "" })).toEqual({
			[NEWS_FIELD.endsAt]: "Enter the date and time it ends.",
			[NEWS_FIELD.startsAt]: "Enter the date and time it starts.",
		});
		for (const link of ["http://titan.tf", "titan.tf/blog", "javascript:1"]) {
			expect(errorsOf({ ...good, link })).toEqual({
				[NEWS_FIELD.link]: "Use a full https:// link, or leave it empty.",
			});
		}
		expect(errorsOf({ ...good, link: " https://titan.tf/blog/1 " })).toEqual(
			{}
		);
		expect(errorsOf({ ...good, title: "   " })).toEqual({
			[NEWS_FIELD.title]: "Give the news a title.",
		});
		expect(errorsOf({ ...good, body: "x".repeat(257) })).toEqual({
			[NEWS_FIELD.body]: "The menu shows at most 256 characters.",
		});
	});

	test("the request carries UTC instants; untouched dates keep their seconds", () => {
		const values = {
			...blankNews(NOW, "UTC"),
			link: " https://titan.tf ",
			title: " Hello ",
		};
		expect(newsInput(values)).toEqual({
			body: "",
			endsAt: "2026-12-07T23:59:00.000Z",
			link: "https://titan.tf",
			startsAt: "2026-11-30T23:59:00.000Z",
			title: "Hello",
		});
		expect(newsInput({ ...values, endsAt: "" })).toBeNull();
		expect(newsInput(blankNews(NOW, SINGAPORE))).toMatchObject({
			endsAt: "2026-12-07T23:59:00.000Z",
			startsAt: "2026-11-30T23:59:00.000Z",
		});

		const stored = row();
		const edited = { ...newsFromRow(stored, SINGAPORE), title: "Triple XP" };
		expect(newsInput(edited, stored)).toMatchObject({
			endsAt: "2026-11-20T18:30:15.000Z",
			startsAt: "2026-11-13T18:30:00.000Z",
			title: "Triple XP",
		});
		// A date staff changed is taken as typed.
		expect(
			newsInput({ ...edited, endsAt: "2026-11-21T10:00" }, stored)?.endsAt
		).toBe("2026-11-21T02:00:00.000Z");
	});
});
