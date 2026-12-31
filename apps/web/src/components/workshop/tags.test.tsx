/// <reference types="bun" />

// The tag field keeps to what the API takes: it refused the whole form over a
// long tag, and tags after the 20th were gone without a word.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { TagsInput } from "./client";
import { cutTags, TAG_MAX, TAGS_MAX, withTags } from "./tags";

const many = (count: number) =>
	Array.from({ length: count }, (_, index) => `tag ${index}`);

const fieldOf = (tags: string[]) =>
	renderToStaticMarkup(<TagsInput onChange={() => undefined} value={tags} />);

describe("the tag field", () => {
	test("adds each tag once", () => {
		expect(withTags(["red"], " blue, red,blue ,, ")).toEqual(["red", "blue"]);
	});

	test("stops each tag at its limit, also in a pasted list", () => {
		const long = "a".repeat(TAG_MAX + 5);
		expect(cutTags(`${long},b`)).toBe(`${"a".repeat(TAG_MAX)},b`);
		expect(cutTags("red, blue")).toBe("red, blue");
	});

	test("stops at the most tags, and says so", () => {
		expect(withTags(many(TAGS_MAX - 1), "x,y")).toHaveLength(TAGS_MAX);
		expect(fieldOf(many(TAGS_MAX - 1))).not.toContain("You can add up to");
		expect(fieldOf(many(TAGS_MAX))).toContain("You can add up to 20.");
	});
});
