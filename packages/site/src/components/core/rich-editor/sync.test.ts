import { describe, expect, test } from "bun:test";

import {
	asWritten,
	ECHO_LIMIT,
	emptyEchoes,
	isBlank,
	received,
	sent,
} from "./sync";

const typed = (...texts: string[]) => texts.reduce(sent, emptyEchoes());

describe("received", () => {
	test("the echo of the latest text is no news", () => {
		const result = received(typed("O", "Oh"), "Oh");
		expect(result.outside).toBe(false);
		expect(result.queue.waiting).toEqual([]);
	});

	test("a late echo does not reset the box (#911)", () => {
		// The page renders "Oh" while the keyboard already committed "Oh I".
		const late = received(typed("Oh", "Oh I"), "Oh");
		expect(late.outside).toBe(false);
		expect(late.queue.waiting).toEqual(["Oh I"]);
		const caught = received(late.queue, "Oh I");
		expect(caught.outside).toBe(false);
		expect(caught.queue.waiting).toEqual([]);
	});

	test("a cleared form is news, even after the box was empty before", () => {
		const { queue } = received(typed("a", "", "hi"), "hi");
		const cleared = received(queue, "");
		expect(cleared.outside).toBe(true);
		expect(cleared.queue.waiting).toEqual([]);
	});

	test("a text the editor never wrote is news", () => {
		const reply = received(typed("x"), "@ana x");
		expect(reply.outside).toBe(true);
		expect(reply.queue.waiting).toEqual([]);
	});

	test("the same text twice waits up to the newest copy", () => {
		const result = received(typed("a", "ab", "a"), "a");
		expect(result.outside).toBe(false);
		expect(result.queue.waiting).toEqual([]);
	});
});

describe("sent", () => {
	test("keeps only the newest echoes when the page never answers", () => {
		const many = Array.from({ length: ECHO_LIMIT + 10 }, (_, i) => `t${i}`);
		const queue = typed(...many);
		expect(queue.waiting.length).toBe(ECHO_LIMIT);
		expect(queue.waiting.at(-1)).toBe(`t${ECHO_LIMIT + 9}`);
		expect(queue.waiting[0]).toBe("t10");
	});
});

describe("asWritten (#1574)", () => {
	const untouched = { reads: "_a_\n\nb", text: "*a*\n\n\nb" };

	test("an untouched text comes back letter for letter", () => {
		expect(asWritten(untouched, "_a_\n\nb")).toBe("*a*\n\n\nb");
	});

	test("a changed one is what the editor says", () => {
		expect(asWritten(untouched, "_a_\n\nbc")).toBe("_a_\n\nbc");
	});
});

describe("isBlank", () => {
	const p = (...texts: string[]) => ({
		children: texts.map((text) => ({ text })),
		type: "p",
	});

	test("one empty line is blank", () => {
		expect(isBlank([p("")])).toBe(true);
	});

	test("text is not blank", () => {
		expect(isBlank([p("Oh")])).toBe(false);
		expect(isBlank([p(" ")])).toBe(false);
	});

	test("two lines, or a line of two parts, are not blank", () => {
		expect(isBlank([p(""), p("")])).toBe(false);
		expect(isBlank([p("", "")])).toBe(false);
	});

	test("an empty document is not blank (nothing to draw a prompt in)", () => {
		expect(isBlank([])).toBe(false);
	});

	test("an empty line inside a quote is blank", () => {
		expect(isBlank([{ children: [p("")] }])).toBe(true);
	});
});
