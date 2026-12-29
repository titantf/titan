import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

/** The line that closes an opening tag. */
const TAG_END = /\n\t*>\n/;
const source = (file: string) =>
	readFileSync(new URL(`./${file}`, import.meta.url), "utf8");

/** The opening tags of `name` in a file, up to the end of their props. */
const openTags = (file: string, name: string) =>
	source(file)
		.split(`<${name}\n`)
		.slice(1)
		.map((rest) => rest.split(TAG_END)[0] ?? "");

describe("the front page on a touch screen", () => {
	test.each([
		["wallet.tsx", "TAP_TALL"],
		["live-board.tsx", "TAP_TALL"],
		["questions.tsx", "TAP_TALL"],
		["landing-photo.tsx", "TAP_LINE"],
	])("the link of its own in %s has a tap area", (file, area) => {
		const links = openTags(file, "Link");
		expect(links).toHaveLength(1);
		expect(links[0]).toContain(area);
	});

	test("the digit buttons of the practice safe are 44px high", () => {
		const digits = openTags("practice-safe.tsx", "button").filter((tag) =>
			tag.includes("aria-label={`Digit")
		);
		expect(digits).toHaveLength(2);
		for (const tag of digits) {
			expect(tag).toContain("h-[44px]");
		}
	});
});

describe("the wallet cards side by side", () => {
	test("only the text row takes the extra height of a card", () => {
		expect(source("wallet.tsx")).toContain(
			"@3xl:grid-rows-[auto_auto_auto_1fr_auto]"
		);
	});
});
