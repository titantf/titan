import { describe, expect, test } from "bun:test";

import { fitBlock, LINE } from "./block-fit";
import { textEm } from "./tag-fit";

const WIDTH = 74;
const HEIGHT = 57;
const fit = (text: string) => fitBlock(text, WIDTH, HEIGHT, 18);

describe("fitBlock", () => {
	test("a short text is one large line", () => {
		expect(fit("gg")).toEqual({ lines: ["gg"], size: 18 });
	});

	test("every text shows whole and stays on the face", () => {
		const texts = [
			"The sentry was friendly, until it was not",
			"Stabbed in the back by a teammate, or so I thought",
			"W".repeat(80),
			"i ".repeat(40),
			`${"long ".repeat(12)}end`,
			"가나다라마바사아자차카타파하".repeat(4),
		];
		for (const text of texts) {
			const { lines, size } = fit(text);
			expect(lines.join("").replaceAll(" ", "")).toBe(text.replaceAll(" ", ""));
			for (const line of lines) {
				expect(textEm(line) * size).toBeLessThanOrEqual(WIDTH + 0.01);
			}
			expect(lines.length * size * LINE).toBeLessThanOrEqual(HEIGHT + 0.01);
		}
	});

	test("a gravestone's longest shop text stays readable", () => {
		const { size } = fit("Stabbed in the back by a teammate, or so I thought");
		expect(size).toBeGreaterThan(8);
	});

	test("lines are about the same length", () => {
		expect(fit("Gone to get snacks").lines).toEqual([
			"Gone",
			"to get",
			"snacks",
		]);
	});

	test("no text is no line", () => {
		expect(fit("  ").lines).toEqual([]);
	});
});
