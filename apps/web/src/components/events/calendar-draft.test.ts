/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	CALENDAR_CONTENT_MAX,
	calendarBody,
	calendarDraftOf,
	calendarErrors,
} from "./calendar-draft";

const PATCH_ID = "0123456789abcdef01234567";
const draft = { ...calendarDraftOf(), content: "Text", title: "Example" };

describe("calendarBody", () => {
	test("sends no patch as null, and an ID without its spaces", () => {
		expect(calendarBody(draft).patchId).toBeNull();
		expect(calendarBody({ ...draft, patchId: ` ${PATCH_ID} ` }).patchId).toBe(
			PATCH_ID
		);
	});

	test("a saved post goes back as it came", () => {
		const post = { ...draft, patchId: null, pinned: true, visible: false };
		expect(calendarBody(calendarDraftOf(post))).toEqual(post);
	});
});

describe("calendarErrors", () => {
	const wrong = (patch: Partial<typeof draft>) =>
		Object.entries(calendarErrors({ ...draft, ...patch }))
			.filter(([, message]) => message)
			.map(([field]) => field);

	test("passes what the server takes", () => {
		expect(wrong({})).toEqual([]);
		expect(
			wrong({ banner: "https://example.org/a.png", patchId: PATCH_ID })
		).toEqual([]);
	});

	test("names each field the server would refuse", () => {
		expect(wrong({ banner: "http://example.org/a.png" })).toEqual(["banner"]);
		expect(wrong({ content: "  " })).toEqual(["content"]);
		expect(wrong({ content: "a".repeat(CALENDAR_CONTENT_MAX + 1) })).toEqual([
			"content",
		]);
		expect(wrong({ patchId: "2.5" })).toEqual(["patchId"]);
		expect(wrong({ title: " " })).toEqual(["title"]);
	});
});
