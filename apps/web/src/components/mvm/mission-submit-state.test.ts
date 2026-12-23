/// <reference types="bun" />

// The "Submit to Workshop" form of a mission (#1490, #1531): what it starts
// from, what stops a send, and the body the server gets.
import { describe, expect, test } from "bun:test";
import type { MissionEntry } from "@hype/contracts/mission-submissions";

import {
	entryValues,
	firstValues,
	type SubmitValues,
	submitBody,
	submitProblems,
} from "./mission-submit-state";

const picture = { description: "", title: "", url: "https://a.test/1.png" };

const values = (changes: Partial<SubmitValues> = {}): SubmitValues => ({
	...firstValues("Night Shift"),
	tier: "advanced",
	...changes,
});

const wrong = (changes: Partial<SubmitValues>) =>
	Object.entries(submitProblems(values(changes)))
		.filter(([, problem]) => problem !== null)
		.map(([field]) => field);

describe("where the form starts", () => {
	test("a first entry has the mission's name and asks for the rest", () => {
		const first = firstValues("Night Shift");
		expect(first.title).toBe("Night Shift");
		expect(first.tier).toBe("");
		expect(first.allowCopy).toBe(false);
	});

	test("a new version keeps what the entry says, with an empty note", () => {
		const entry: MissionEntry = {
			allowCopy: true,
			description: "Hard",
			screenshots: [{ ...picture, title: "Wave 3" }],
			tags: ["tanks"],
			thumbnail: "https://a.test/t.png",
			tier: "expert",
			title: "Night Shift 2",
		};
		expect(entryValues(entry)).toEqual({ ...entry, note: "" });
	});
});

describe("submitProblems", () => {
	test("a filled form can go", () => {
		expect(wrong({ screenshots: [picture] })).toEqual([]);
	});

	test("title and difficulty are needed", () => {
		expect(wrong({ tier: "", title: "  " }).sort()).toEqual(["tier", "title"]);
	});

	test("a picture row needs a full link", () => {
		for (const url of ["", "a.test/1.png", "/1.png", "ftp://a.test/1.png"]) {
			expect(wrong({ screenshots: [{ ...picture, url }] })).toEqual([
				"pictures",
			]);
		}
	});

	test("the thumbnail may stay empty, else it is a full link", () => {
		expect(wrong({ thumbnail: "" })).toEqual([]);
		expect(wrong({ thumbnail: "https://a.test/t.png" })).toEqual([]);
		expect(wrong({ thumbnail: "a.test/t.png" })).toEqual(["thumbnail"]);
	});

	test("the Workshop's limits hold", () => {
		const many = Array.from({ length: 21 }, () => picture);
		expect(wrong({ screenshots: many })).toEqual(["pictures"]);
		expect(wrong({ description: "x".repeat(20_001) })).toEqual(["description"]);
		expect(wrong({ tags: ["x".repeat(65)] })).toEqual(["tags"]);
		const tags = Array.from({ length: 21 }, (_, at) => `tag ${at}`);
		expect(wrong({ tags })).toEqual(["tags"]);
	});
});

test("the body is trimmed and carries every field", () => {
	expect(
		submitBody(
			values({
				note: " Fixed wave 2 ",
				screenshots: [{ ...picture, title: " A " }],
				title: " Night Shift ",
			})
		)
	).toEqual({
		allowCopy: false,
		description: "",
		note: "Fixed wave 2",
		screenshots: [{ ...picture, title: "A" }],
		tags: [],
		thumbnail: "",
		tier: "advanced",
		title: "Night Shift",
	});
});
