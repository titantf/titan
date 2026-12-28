/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { draftKey, draftVersion, readDraft } from "./form-draft";

const START = {
	campaign: null as { id: string } | null,
	note: "",
	share: true,
	wants: [] as string[],
};

describe("draftKey", () => {
	test("is another one for each account and thing", () => {
		expect(draftKey("trade", "a")).not.toBe(draftKey("trade", "b"));
		expect(draftKey("trade", "a", "1")).not.toBe(draftKey("trade", "a", "2"));
	});

	test("is null while nobody is signed in", () => {
		expect(draftKey("trade", undefined)).toBeNull();
		expect(draftKey("trade", "")).toBeNull();
	});
});

describe("draftVersion", () => {
	test("changes only with what the edit started from", () => {
		expect(draftVersion({ title: "Hat" })).toBe(draftVersion({ title: "Hat" }));
		expect(draftVersion({ title: "Hat" })).not.toBe(
			draftVersion({ title: "Cap" })
		);
	});
});

describe("readDraft", () => {
	test("gives back text, switches, lists and objects", () => {
		const typed = {
			campaign: { id: "c" },
			note: "Hi",
			share: false,
			wants: ["hat"],
		};
		expect(readDraft(JSON.stringify(typed), START)).toEqual(typed);
	});

	test("leaves out what the form does not have or can't hold", () => {
		const raw = JSON.stringify({
			note: null,
			old: "x",
			share: "no",
			wants: {},
		});
		expect(readDraft(raw, START)).toEqual({});
	});

	test("is null without a draft that can be read", () => {
		expect(readDraft(null, START)).toBeNull();
		expect(readDraft("{", START)).toBeNull();
		expect(readDraft("[]", START)).toBeNull();
	});
});
