/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	CODE_LENGTH,
	cleanCode,
	codeBoxes,
	isCompleteCode,
} from "./code-input";

describe("cleanCode", () => {
	test("keeps digits only", () => {
		expect(cleanCode("12a4")).toBe("124");
		expect(cleanCode("abc")).toBe("");
		expect(cleanCode("")).toBe("");
	});

	test("a pasted code with a space or a dash is accepted", () => {
		expect(cleanCode("123 456")).toBe("123456");
		expect(cleanCode(" 123-456\n")).toBe("123456");
	});

	test("cuts what is longer than the code", () => {
		expect(cleanCode("1234567890")).toBe("123456");
		expect(cleanCode("12345678", 8)).toBe("12345678");
	});

	test("a backspace is the browser handing over one digit fewer", () => {
		expect(cleanCode("12345")).toBe("12345");
		expect(cleanCode("")).toBe("");
	});

	test("full-width and other non-ASCII digits are dropped, not guessed", () => {
		expect(cleanCode("１２３456")).toBe("456");
	});
});

describe("isCompleteCode", () => {
	test("only six digits are complete", () => {
		expect(isCompleteCode("123456")).toBe(true);
		expect(isCompleteCode("12345")).toBe(false);
		expect(isCompleteCode("12345a")).toBe(false);
		expect(isCompleteCode("1234567")).toBe(false);
	});
});

describe("codeBoxes", () => {
	test("always one box per digit", () => {
		expect(codeBoxes("", false)).toHaveLength(CODE_LENGTH);
		expect(codeBoxes("123456", true)).toHaveLength(CODE_LENGTH);
	});

	test("the first empty box is active while focused", () => {
		const boxes = codeBoxes("12", true);
		expect(boxes.map((b) => b.char)).toEqual(["1", "2", "", "", "", ""]);
		expect(boxes.map((b) => b.active)).toEqual([
			false,
			false,
			true,
			false,
			false,
			false,
		]);
	});

	test("a full code keeps the last box active", () => {
		const boxes = codeBoxes("123456", true);
		expect(boxes.findIndex((b) => b.active)).toBe(5);
	});

	test("no box is active without focus", () => {
		expect(codeBoxes("12", false).some((b) => b.active)).toBe(false);
	});

	test("after a backspace the freed box is the active one", () => {
		const after = codeBoxes(cleanCode("12345"), true);
		expect(after[5]).toEqual({ active: true, char: "" });
	});
});
