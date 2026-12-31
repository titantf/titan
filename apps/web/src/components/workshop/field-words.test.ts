// A refused form names the field as the player sees it.
import { describe, expect, test } from "bun:test";

import { fieldProblem } from "./field-words";

describe("fieldProblem", () => {
	test("a link the server refused says what a link looks like", () => {
		expect(fieldProblem("file", "Invalid input")).toBe(
			"File URL: use a full link that starts with https://"
		);
	});

	test("the checker's own words are never shown", () => {
		expect(
			fieldProblem("tags", "Too big: expected array to have <=20 items")
		).toBe('Check "Tags" and send it again.');
		expect(fieldProblem("weaponSlot")).toBe('Check "Slot" and send it again.');
	});

	test("a sentence of ours stays, with the field when it does not name it", () => {
		expect(fieldProblem("title", "Title is required")).toBe(
			"Title is required"
		);
		expect(fieldProblem("options", "Use at most 200 characters.")).toBe(
			"Options: Use at most 200 characters."
		);
	});

	test("a field without a place on the form is not named", () => {
		for (const field of ["attemptId", "constructor"]) {
			expect(fieldProblem(field, "Invalid UUID")).toBe(
				"Something on the form is not right. Check it and send it again."
			);
		}
	});
});
