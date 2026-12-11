// The one plain-text rule of every TF2 area: no HTML tag and no control
// character, line breaks allowed only where the text may have lines.
import { describe, expect, test } from "bun:test";

import {
	plainTextMessage,
	plainTextProblem,
	plainTextSchema,
} from "./plain-text";

const accepts = (
	schema: { safeParse: (value: unknown) => { success: boolean } },
	value: unknown
): boolean => schema.safeParse(value).success;

describe("plainTextProblem", () => {
	test.each([
		"<b>x</b>",
		"<B>shout</B>",
		"<script>",
		"<script>alert(1)</script>",
		"</div>",
		"<!-- x",
		"<!DOCTYPE html>",
		"<?xml",
		"<img src=x onerror=alert(1)>",
		"<a href=https://example.com>keys</a>",
		"fine until <i",
	])("markup: %p", (text) => {
		expect(plainTextProblem(text)).toBe("markup");
	});

	test.each([
		"",
		"under < 5 keys",
		"<3",
		"< b>",
		"<1>",
		"a > b",
		"a & b",
		"&lt;b&gt;",
		"keys -> ref",
		"line one\nline two",
		"tab\tseparated\r\n",
		"café ❤ 🔑",
	])("plain: %p", (text) => {
		expect(plainTextProblem(text)).toBeNull();
	});

	test.each([
		["NUL", "\u0000"],
		["escape", "a\u001bb"],
		["backspace", "a\u0008"],
		["delete", "\u007f"],
		["a C1 control", "\u0085"],
	])("control: %s", (_name, text) => {
		expect(plainTextProblem(text)).toBe("control");
	});

	test("markup is reported before a control character", () => {
		expect(plainTextProblem("<b>\u0000")).toBe("markup");
	});

	test("each problem has its message", () => {
		expect(plainTextMessage("markup")).toBe(
			"Plain text only: HTML tags are not allowed"
		);
		expect(plainTextMessage("control")).toBe(
			"Control characters are not allowed"
		);
	});
});

describe("plainTextSchema", () => {
	test("trims, then holds the text to min and max", () => {
		const schema = plainTextSchema(5, { min: 1 });
		expect(schema.parse("  abc  ")).toBe("abc");
		expect(accepts(schema, "abcde")).toBe(true);
		expect(accepts(schema, "  abcde  ")).toBe(true);
		expect(accepts(schema, "abcdef")).toBe(false);
		expect(accepts(schema, "   ")).toBe(false);
		expect(accepts(schema, "")).toBe(false);
		expect(accepts(plainTextSchema(5), "")).toBe(true);
		expect(accepts(schema, 5)).toBe(false);
	});

	test("refuses markup and control characters, naming the problem", () => {
		const schema = plainTextSchema(100);
		const markup = schema.safeParse("<b>x</b>");
		expect(markup.success).toBe(false);
		expect(markup.error?.issues).toHaveLength(1);
		expect(markup.error?.issues[0]).toMatchObject({
			code: "custom",
			message: "Plain text only: HTML tags are not allowed",
			params: { problem: "markup" },
		});
		const control = schema.safeParse("a\u0000b");
		expect(control.error?.issues[0]).toMatchObject({
			message: "Control characters are not allowed",
			params: { problem: "control" },
		});
	});

	test("is not held to the offer rule", () => {
		expect(accepts(plainTextSchema(100), "asked for PayPal")).toBe(true);
	});
});

describe("one line", () => {
	test("a line break or a tab is a control character", () => {
		for (const text of ["two\nlines", "tab\there", "cr\r"]) {
			expect(plainTextProblem(text, { singleLine: true })).toBe("control");
			expect(plainTextProblem(text)).toBeNull();
		}
		expect(plainTextProblem("Über Scout ☆", { singleLine: true })).toBeNull();
	});

	test("the schema refuses a second line and still trims", () => {
		const schema = plainTextSchema(10, { min: 1, singleLine: true });
		expect(schema.parse("  Scout  ")).toBe("Scout");
		expect(accepts(schema, "Sco\nut")).toBe(false);
		expect(accepts(schema, "   ")).toBe(false);
		expect(accepts(schema, "<b>x</b>")).toBe(false);
	});
});
