/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { voteBody } from "./schemas";

const BODY = { description: "Why", options: ["A", "B"], title: "Which?" };

const messages = (over: Partial<typeof BODY>) =>
	voteBody
		.safeParse({ ...BODY, ...over })
		.error?.issues.map((issue) => issue.message);

describe("the words of a vote (#5195)", () => {
	test("too long is refused with the limit, never cut without a word", () => {
		const short = "Use at most 200 characters.";
		expect(messages({ title: "x".repeat(201) })).toEqual([short]);
		expect(messages({ options: ["A", "x".repeat(201)] })).toEqual([short]);
		expect(messages({ description: "x".repeat(20_001) })).toEqual([
			"Use at most 20,000 characters.",
		]);
	});

	test("exactly the limit goes through whole", () => {
		const title = "x".repeat(200);
		expect(voteBody.parse({ ...BODY, title }).title).toBe(title);
		expect(messages({ title: " " })).toEqual(["Question is required"]);
	});
});
