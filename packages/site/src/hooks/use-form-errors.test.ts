/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { constraintMessage } from "./use-form-errors";

const OK = {
	rangeUnderflow: false,
	tooLong: false,
	tooShort: false,
	typeMismatch: false,
	valueMissing: false,
};

describe("the line under a field that is wrong", () => {
	test("says how a link and an email address look", () => {
		const wrong = { ...OK, typeMismatch: true };
		expect(constraintMessage(wrong, { type: "url" })).toBe(
			"Enter a full URL (https://…)."
		);
		expect(constraintMessage(wrong, { type: "email" })).toBe(
			"Enter a full email address (name@example.com)."
		);
	});

	test("an empty field is required, whatever its type", () => {
		const empty = { ...OK, typeMismatch: true, valueMissing: true };
		expect(constraintMessage(empty, { type: "email" })).toBe(
			"This field is required."
		);
	});

	test("names the limit", () => {
		expect(
			constraintMessage({ ...OK, tooShort: true }, { minLength: 10 })
		).toBe("Use at least 10 characters.");
		expect(constraintMessage({ ...OK, tooLong: true }, { maxLength: 50 })).toBe(
			"Use at most 50 characters."
		);
		expect(
			constraintMessage({ ...OK, rangeUnderflow: true }, { min: "5" })
		).toBe("Enter 5 or more.");
	});
});
