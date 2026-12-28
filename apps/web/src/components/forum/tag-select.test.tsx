/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { TAP_AREA } from "@/lib/tap-area";

import { SAMPLE_CATEGORIES } from "./samples";
import { tagDotColor } from "./tag-pill";
import { TagSelect } from "./tag-select";

const BUTTON = /<button[^>]*>/g;

const tags = SAMPLE_CATEGORIES.slice(0, 2).map((tag) => ({
	...tag,
	color: "123456",
}));

const render = () =>
	renderToStaticMarkup(
		<TagSelect
			categories={tags}
			onChange={() => undefined}
			value={tags.slice(0, 1).map((tag) => tag.id)}
		/>
	);

describe("the tags of a new thread", () => {
	test("a tag looks like a button before it is picked", () => {
		const [picked, other] = render().match(BUTTON) ?? [];
		expect(picked).toContain('aria-pressed="true"');
		expect(picked).toContain("bg-foreground");
		expect(other).toContain('aria-pressed="false"');
		expect(other).toContain("bg-tint ");
	});

	test("each one has a finger's room on phones", () => {
		const buttons = render().match(BUTTON) ?? [];
		expect(buttons).toHaveLength(2);
		for (const button of buttons) {
			for (const name of TAP_AREA.split(" ")) {
				expect(button).toContain(name);
			}
		}
	});
});

describe("the dot of a tag", () => {
	test("a dark or light colour is mixed with the text colour", () => {
		expect(tagDotColor("123456")).toBe(
			"color-mix(in oklab, #123456 65%, var(--foreground))"
		);
	});

	test("no colour, or a wrong one, leaves the dot its grey", () => {
		expect(tagDotColor("")).toBeUndefined();
		expect(tagDotColor(null)).toBeUndefined();
		expect(tagDotColor("red;")).toBeUndefined();
	});
});
