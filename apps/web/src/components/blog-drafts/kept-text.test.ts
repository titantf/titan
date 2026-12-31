/// <reference types="bun" />

// A writer's text that was not saved yet (#4764).
import { describe, expect, test } from "bun:test";

import { draftVersion } from "@/lib/form-draft";

import { keptText } from "./kept-text";

const SAVED = {
	banner: "",
	content: "Two medics, one plan.",
	patchNumber: "",
	title: "The last wave",
};
const TYPED = { ...SAVED, title: "How we cleared the last wave" };

describe("keptText", () => {
	test("gives back what was typed over the saved version", () => {
		expect(keptText({ over: draftVersion(SAVED), values: TYPED }, SAVED)).toBe(
			TYPED
		);
	});

	test("shows the saved version when it is newer", () => {
		const newer = { ...SAVED, content: "Three medics." };
		expect(keptText({ over: draftVersion(SAVED), values: TYPED }, newer)).toBe(
			newer
		);
	});
});
