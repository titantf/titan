/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { diagramSvg, isDiagramSvg } from "./diagram-svg";

const FIGURES = path.join(
	import.meta.dir,
	"../../../../fumadocs/public/figures"
);
const LIGHT = ".light.svg";
const FIXED_COLOR =
	/#(?:[0-9a-f]{6}|[0-9a-f]{3})(?![0-9a-z_-])|rgba?\(\s*\d+\s*,|="(?:black|white)"/i;
const TOKEN_IN_ATTRIBUTE = /\s(?:fill|stroke)="(?:var|color-mix)\(/;

const diagrams = readdirSync(FIGURES)
	.filter((file) => file.endsWith(LIGHT))
	.map((file) => ({
		name: file.slice(0, -LIGHT.length),
		svg: readFileSync(path.join(FIGURES, file), "utf8"),
	}))
	.filter(({ name, svg }) => isDiagramSvg(svg, name));

describe("the docs' diagrams in the reader's colours", () => {
	test("the docs have diagrams to draw", () => {
		expect(diagrams.length).toBeGreaterThan(0);
	});

	test("no fixed colour and no embedded font is left in any diagram", () => {
		for (const { name, svg } of diagrams) {
			const drawn = diagramSvg(svg);
			expect(FIXED_COLOR.exec(drawn)?.[0] ?? null, name).toBeNull();
			expect(TOKEN_IN_ATTRIBUTE.test(drawn), name).toBe(false);
			expect(drawn.includes("@font-face"), name).toBe(false);
			expect(drawn.includes("TitanDocs"), name).toBe(false);
			expect(drawn.includes("var(--foreground)"), name).toBe(true);
		}
	});

	test("a diagram keeps its own size and its links to its own parts", () => {
		for (const { name, svg } of diagrams) {
			const drawn = diagramSvg(svg);
			expect(drawn.startsWith('<svg width="'), name).toBe(true);
			expect(drawn.includes(`id="m-${name}-light"`), name).toBe(true);
			expect(drawn.match(/url\(#/g)?.length ?? 0, name).toBe(
				svg.match(/url\(#/g)?.length ?? 0
			);
		}
	});

	test("a section drawing is not a diagram", () => {
		const hero = readFileSync(
			path.join(FIGURES, `getting-started${LIGHT}`),
			"utf8"
		);
		expect(isDiagramSvg(hero, "getting-started")).toBe(false);
	});
});
