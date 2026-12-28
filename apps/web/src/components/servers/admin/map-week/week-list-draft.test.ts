/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	followList,
	isDirty,
	isOutdated,
	loadList,
	type WeekListDraft,
} from "./week-list-draft";

const OLD = ["koth_first", "pl_second"];
const NEW = ["cp_other"];
const typed = (text: string): WeekListDraft => ({ ...loadList(OLD), text });

describe("the list of the map of the week", () => {
	test("without typed text it follows what somebody else saved", () => {
		const draft = loadList(OLD);
		expect(isDirty(draft)).toBe(false);
		expect(followList(draft, [...OLD])).toBe(draft);
		expect(followList(draft, NEW)).toEqual(loadList(NEW));
		expect(isOutdated(draft, NEW)).toBe(false);
	});

	test("typed text is never replaced, and is told apart as old", () => {
		const draft = typed("koth_first");
		expect(followList(draft, NEW)).toBe(draft);
		expect(isOutdated(draft, OLD)).toBe(false);
		expect(isOutdated(draft, NEW)).toBe(true);
	});

	test("a refused save counts before the new list is there", () => {
		const draft = { ...typed("koth_first"), refused: true };
		expect(isOutdated(draft, OLD)).toBe(true);
		// Back to the old text: nothing to lose, so the new list loads.
		expect(followList({ ...draft, text: OLD.join("\n") }, NEW)).toEqual(
			loadList(NEW)
		);
	});

	test("an empty list is an empty text", () => {
		expect(loadList([]).text).toBe("");
		expect(isDirty(loadList([]))).toBe(false);
	});
});
