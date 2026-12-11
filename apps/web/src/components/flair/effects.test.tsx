import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { flairOfKind } from "@hype/contracts/flair-catalog";
import { renderToStaticMarkup } from "react-dom/server";

import { EFFECT_SLUGS, EffectArt } from "./art";
import { flairSlug } from "./flair-model";

const NETWORK_URL_RE = /url\(["']?https?:/u;
const CLASS_RE = /flair-effect (?<className>flair-fx-[a-z-]+)/u;

const css = ["../../flair.css", "../../flair-effects.css"]
	.map((f) => readFileSync(new URL(f, import.meta.url), "utf8"))
	.join("\n");

describe("profile effects", () => {
	test("every effect in the catalogue draws particles with a style", () => {
		for (const item of flairOfKind("effect")) {
			const html = renderToStaticMarkup(<EffectArt id={item.id} />);
			expect(html).toContain("<i ");
			const cls = html.match(CLASS_RE)?.[1];
			expect(cls).toBeDefined();
			expect(css).toContain(`.${cls} i`);
		}
	});

	test("every drawn effect is in the catalogue", () => {
		const items = new Set(flairOfKind("effect").map((i) => flairSlug(i.id)));
		for (const slug of EFFECT_SLUGS) {
			expect(items.has(slug)).toBe(true);
		}
	});

	test("effects load nothing from the network", () => {
		expect(css).not.toMatch(NETWORK_URL_RE);
	});
});
