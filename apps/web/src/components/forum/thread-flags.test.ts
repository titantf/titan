import { describe, expect, test } from "bun:test";

import { flagsToSend } from "./thread-flags";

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
