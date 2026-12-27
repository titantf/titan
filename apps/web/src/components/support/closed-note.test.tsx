/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { ClosedNote } from "./closed-note";

describe("the note over a closed case", () => {
	test("a player reads how to reopen their own case", () => {
		const page = renderToStaticMarkup(<ClosedNote />);
		expect(page).toContain("If your issue has not been resolved");
	});

	test("staff read what their reply does, not the player's text", () => {
		const page = renderToStaticMarkup(<ClosedNote staff />);
		expect(page).toContain("A reply reopens it and tells the player.");
		expect(page).not.toContain("your issue");
	});
});
