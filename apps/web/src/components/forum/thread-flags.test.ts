import { describe, expect, test } from "bun:test";

import { flagsToSend, tagsToSend } from "./thread-flags";

const OPEN = { locked: false, pinned: false };

describe("flagsToSend", () => {
	test("a new thread sends both", () => {
		expect(flagsToSend(OPEN)).toEqual(OPEN);
	});

	test("an edit sends only what changed in the form (#4230)", () => {
		expect(flagsToSend(OPEN, OPEN)).toEqual({});
		expect(flagsToSend({ ...OPEN, pinned: true }, OPEN)).toEqual({
			pinned: true,
		});
		expect(flagsToSend(OPEN, { locked: true, pinned: false })).toEqual({
			locked: false,
		});
	});
});

describe("tagsToSend", () => {
	test("a new thread sends its categories, also none", () => {
		expect(tagsToSend(["a"])).toEqual({ tagIds: ["a"] });
		expect(tagsToSend([])).toEqual({ tagIds: [] });
	});

	test("an edit sends them only when the form changed them (#6141)", () => {
		const opened = { tagIds: ["a", "b"] };
		expect(tagsToSend(["a", "b"], opened)).toEqual({});
		expect(tagsToSend(["a"], opened)).toEqual({ tagIds: ["a"] });
		expect(tagsToSend([], opened)).toEqual({ tagIds: [] });
	});
});
