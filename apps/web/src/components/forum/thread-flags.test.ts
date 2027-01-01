import { describe, expect, test } from "bun:test";

import { readDraft } from "@/lib/form-draft";
import {
	flagsToSend,
	reactionsFromDraft,
	reactionsToSend,
	tagsToSend,
} from "./thread-flags";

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

test("the reactions switch is sent when it was changed (#6345)", () => {
	expect(reactionsToSend(true)).toEqual({});
	expect(reactionsToSend(false)).toEqual({ allowReactions: false });
	const off = { allowReactions: false };
	expect(reactionsToSend(false, off)).toEqual({});
	expect(reactionsToSend(true, off)).toEqual({ allowReactions: true });
});

test("an edit's draft does not undo the menu's switch (#6381)", () => {
	const on = { allowReactions: true };
	const off = { allowReactions: false };
	/** Leaves an edit of a thread and opens it again when it is `now`. */
	const comeBack = (chosen: boolean, opened: typeof on, now: typeof on) => {
		const raw = JSON.stringify({ reactions: reactionsToSend(chosen, opened) });
		const start = { reactions: reactionsToSend(now.allowReactions, now) };
		return reactionsFromDraft(readDraft(raw, start)?.reactions ?? {}, now);
	};
	// Only the text was edited, and the menu turned reactions off or on since.
	expect(comeBack(true, on, off)).toBe(false);
	expect(comeBack(false, off, on)).toBe(true);
	// What was changed in the form itself comes back.
	expect(comeBack(false, on, on)).toBe(false);
	expect(comeBack(true, off, off)).toBe(true);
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
