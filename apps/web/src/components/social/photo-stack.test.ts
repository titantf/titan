/// <reference types="bun" />

// Post pictures in the card stack (#926): which paragraphs of a post's HTML
// become a stack, and the shared box every picture keeps its shape in.
import { describe, expect, test } from "bun:test";

import { splitPictures } from "@/components/social/photo-stack/split-pictures";
import {
	boxRatio,
	frontIndex,
	ringOffset,
	spotOf,
	stepsToFront,
} from "@/components/social/photo-stack/stack-geometry";

const img = (n: number, extra = "") =>
	`<img src="https://media.titan.tf/p${n}.webp" alt="Shot ${n}" loading="lazy"${extra}>`;

describe("splitPictures", () => {
	test("a run of picture-only paragraphs is one stack, in place", () => {
		const parts = splitPictures(
			`<p>Look</p>\n<p>${img(1)}</p>\n<p>${img(2)}\n${img(3)}</p>\n<p>After</p>`
		);
		expect(parts.map((p) => p.kind)).toEqual(["html", "pictures", "html"]);
		const [, stack] = parts;
		expect(
			stack?.kind === "pictures" && stack.photos.map((p) => p.url)
		).toEqual([1, 2, 3].map((n) => `https://media.titan.tf/p${n}.webp`));
	});

	test("an upload shows its smaller copy, the viewer the original (#1459)", () => {
		const file = "uploads/ff5ec824cd71dc0e7a57a08d1a334bec.webp";
		const [stack] = splitPictures(
			`<p><img src="https://media.titan.tf/${file}" alt=""></p>`
		);
		expect(stack?.kind === "pictures" && stack.photos[0]).toMatchObject({
			thumb: `/img/v1/1024/media/${file}.webp`,
			url: `https://media.titan.tf/${file}`,
		});
	});

	test("text without pictures stays one part", () => {
		const html = "<p>Hello <strong>there</strong></p>";
		expect(splitPictures(html)).toEqual([{ html, kind: "html" }]);
	});

	test("emotes, icons, linked pictures and pictures beside text stay", () => {
		for (const inner of [
			img(1, ' class="emote"'),
			img(1, ' width="32" height="32"'),
			`<a href="https://titan.tf">${img(1)}</a>`,
			`Look ${img(1)}`,
			`<span class="spoiler">${img(1)}</span>`,
		]) {
			expect(splitPictures(`<p>${inner}</p>`).map((p) => p.kind)).toEqual([
				"html",
			]);
		}
	});

	test("pictures in a quote or a list stay in the HTML", () => {
		const html = `<blockquote><p>${img(1)}</p></blockquote><ul><li><p>${img(2)}</p></li></ul>`;
		expect(splitPictures(html)).toEqual([{ html, kind: "html" }]);
	});

	test("the old editor's stock text is no description", () => {
		const parts = splitPictures(
			'<p><img src="https://media.titan.tf/a.png" alt="image description"></p>'
		);
		const [stack] = parts;
		expect(stack?.kind === "pictures" && stack.photos[0]?.alt).toBe("");
	});
});

describe("stack geometry", () => {
	test("the front card is full size and the rest end inside its width", () => {
		for (const count of [2, 3, 4, 5, 6]) {
			const spots = Array.from({ length: count }, (_, index) =>
				spotOf(index, 0, count)
			);
			expect(spots[0]).toMatchObject({ scale: 1, x: 0, z: 100 });
			for (const { scale, x } of spots) {
				expect(Math.abs(x) + scale / 2).toBeLessThan(0.5001);
			}
		}
	});

	test("the shared box stays between 4:5 and 2:1", () => {
		expect(boxRatio([9 / 16])).toBe(4 / 5);
		expect(boxRatio([4])).toBe(2);
		expect(boxRatio([16 / 9, 3 / 4])).toBe(16 / 9 / 1.8);
	});

	test("a side card comes to the front the short way round", () => {
		expect(frontIndex(-1, 5)).toBe(4);
		expect(stepsToFront(4, 0, 5)).toBe(-1);
		expect(stepsToFront(2, 0, 5)).toBe(2);
	});

	test("a long stack places its cards by their short way to the front", () => {
		expect(ringOffset(0, 0, 12)).toBe(0);
		expect(ringOffset(11, 0, 12)).toBe(-1);
		expect(ringOffset(1, 13, 12)).toBe(0);
		expect(ringOffset(3, -1, 12)).toBe(4);
		expect(ringOffset(1, 0, 2)).toBe(1);
	});

	test("a ring of its own shape keeps the front card full size", () => {
		const ring = { back: 0.8, lean: 28, orbit: 0.36 };
		expect(spotOf(0, 0, 6, ring)).toMatchObject({ scale: 1, z: 100 });
		expect(spotOf(3, 0, 6, ring).scale).toBeCloseTo(0.8);
		expect(spotOf(3, 0, 6, ring).y).toBeCloseTo(-28);
	});
});
