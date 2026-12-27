/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { figures, isFigureName } from "./figures";

const app = join(import.meta.dirname, "../..");
const figuresDir = join(app, "public/figures");
const contentDir = join(app, "content/docs");

const SVG_TAG = /<svg\b[^>]*>/;
const WIDTH = /\swidth="([\d.]+)"/;
const HEIGHT = /\sheight="([\d.]+)"/;
const VIEW_BOX = /\sviewBox="[-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)"/;
// A reference that leaves the file: an http(s) or protocol-relative URL in
// href, src or CSS url(). Namespace declarations (xmlns) are not loads.
const EXTERNAL_LOAD =
	/(?:href|src)\s*=\s*["'](?:https?:)?\/\/|url\(\s*["']?(?:https?:)?\/\//i;
const FIGURE_TAG = /<Figure\b([^>]*)>/g;
const NAME_ATTRIBUTE = /\bname="([^"]*)"/;
const ALT_ATTRIBUTE = /\balt="([^"]*)"/;
/** The drawings that open a section are all this high; diagrams are not. */
const SECTION_DRAWING_HEIGHT = 460;
/** A screen reader says a section drawing's text before the page itself. */
const SECTION_ALT_LIMIT = 150;
const FENCE = /^\s*(```|~~~)/;

/** The picture's own size: width and height, or the viewBox without them. */
function svgSize(svg: string): { height: number; width: number } {
	const tag = SVG_TAG.exec(svg)?.[0] ?? "";
	const width = WIDTH.exec(tag)?.[1];
	const height = HEIGHT.exec(tag)?.[1];
	if (width && height) {
		return { height: Number(height), width: Number(width) };
	}
	const box = VIEW_BOX.exec(tag);
	return { height: Number(box?.[2]), width: Number(box?.[1]) };
}

function mdxFiles(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			return mdxFiles(path);
		}
		return entry.name.endsWith(".mdx") ? [path] : [];
	});
}

/** The `<Figure>` tags of a page outside fenced code blocks. */
function figureTags(mdx: string): string[] {
	let fence: string | null = null;
	const prose: string[] = [];
	for (const line of mdx.split("\n")) {
		const marker = FENCE.exec(line)?.[1];
		if (fence) {
			if (marker === fence) {
				fence = null;
			}
		} else if (marker) {
			fence = marker;
		} else {
			prose.push(line);
		}
	}
	return [...prose.join("\n").matchAll(FIGURE_TAG)].map(
		(match) => match[1] ?? ""
	);
}

const names = Object.keys(figures);

describe("figures", () => {
	test("public/figures holds exactly a light and a dark SVG per figure", () => {
		const expected = names
			.flatMap((name) => [`${name}.dark.svg`, `${name}.light.svg`])
			.sort();
		expect(readdirSync(figuresDir).sort()).toEqual(expected);
	});

	test("every figure has alt text and the size of its files", () => {
		for (const [name, figure] of Object.entries(figures)) {
			expect(figure.alt.trim().length).toBeGreaterThan(0);
			for (const mode of ["light", "dark"]) {
				const svg = readFileSync(
					join(figuresDir, `${name}.${mode}.svg`),
					"utf8"
				);
				const size = svgSize(svg);
				expect([name, mode, Math.round(size.width)]).toEqual([
					name,
					mode,
					figure.width,
				]);
				expect([name, mode, Math.round(size.height)]).toEqual([
					name,
					mode,
					figure.height,
				]);
			}
		}
	});

	test("every file is standalone: no script, no foreignObject, no external load", () => {
		for (const file of readdirSync(figuresDir)) {
			const svg = readFileSync(join(figuresDir, file), "utf8");
			expect([file, svg.includes("<script")]).toEqual([file, false]);
			expect([file, svg.includes("<foreignObject")]).toEqual([file, false]);
			expect([file, EXTERNAL_LOAD.test(svg)]).toEqual([file, false]);
		}
	});

	test("every <Figure> in the content names a figure", () => {
		for (const file of mdxFiles(contentDir)) {
			for (const attributes of figureTags(readFileSync(file, "utf8"))) {
				const name = NAME_ATTRIBUTE.exec(attributes)?.[1] ?? "";
				expect([file, name, isFigureName(name)]).toEqual([file, name, true]);
			}
		}
	});

	test("the drawing that opens a section has one short sentence as its text", () => {
		const drawings = Object.entries(figures).filter(
			([, figure]) => figure.height === SECTION_DRAWING_HEIGHT
		);
		expect(drawings.length).toBeGreaterThan(0);
		for (const [name, figure] of drawings) {
			expect([name, figure.alt.length <= SECTION_ALT_LIMIT]).toEqual([
				name,
				true,
			]);
		}
		const drawingNames = new Set(drawings.map(([name]) => name));
		for (const file of mdxFiles(contentDir)) {
			for (const attributes of figureTags(readFileSync(file, "utf8"))) {
				const name = NAME_ATTRIBUTE.exec(attributes)?.[1] ?? "";
				const alt = ALT_ATTRIBUTE.exec(attributes)?.[1] ?? "";
				if (drawingNames.has(name)) {
					expect([file, name, alt.length <= SECTION_ALT_LIMIT]).toEqual([
						file,
						name,
						true,
					]);
				}
			}
		}
	});

	test("isFigureName", () => {
		expect(isFigureName(names[0] ?? "")).toBe(true);
		expect(isFigureName("no-such-figure")).toBe(false);
		expect(isFigureName("toString")).toBe(false);
	});
});
