/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { constraintMessage, shownFault } from "./use-form-errors";

const OK = {
	badInput: false,
	rangeOverflow: false,
	rangeUnderflow: false,
	stepMismatch: false,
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
		expect(
			constraintMessage({ ...OK, rangeOverflow: true }, { max: "90" })
		).toBe("Enter 90 or less.");
	});

	test("says which numbers fit (#5790)", () => {
		const wrong = { ...OK, stepMismatch: true };
		expect(constraintMessage(wrong, { step: "0.01", type: "number" })).toBe(
			"Use at most two decimals, like 4.25."
		);
		expect(constraintMessage(wrong, { step: "", type: "number" })).toBe(
			"Enter a whole number."
		);
		expect(
			constraintMessage(
				{ ...OK, badInput: true, valueMissing: true },
				{ type: "number" }
			)
		).toBe("Enter a number.");
	});

	test("the form's own words win over the browser's check", () => {
		const wrong = { ...OK, stepMismatch: true };
		const price = { step: "0.01", type: "number" };
		expect(shownFault("Höchstens zwei Dezimalstellen.", wrong, price)).toBe(
			"Höchstens zwei Dezimalstellen."
		);
		expect(shownFault(null, wrong, price)).toBe(
			"Use at most two decimals, like 4.25."
		);
	});
});
