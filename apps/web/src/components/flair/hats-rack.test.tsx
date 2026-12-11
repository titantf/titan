import { describe, expect, test } from "bun:test";
import { FLAIR, flairOfKind } from "@hype/contracts/flair-catalog";
import { renderToStaticMarkup } from "react-dom/server";
import { flairSlug } from "./flair-model";
import { HatArt } from "./hat-art";
import { RACK_HAT_SHAPES } from "./hats-rack";

describe("hat rack", () => {
	test("every hat in the catalogue draws", () => {
		for (const item of flairOfKind("hat")) {
			const svg = renderToStaticMarkup(<HatArt id={item.id} />);
			expect(svg).toContain(`flair-hat--${flairSlug(item.id)}`);
		}
	});

	test("every rack drawing belongs to a hat in the catalogue", () => {
		const hats = new Set(flairOfKind("hat").map((i) => flairSlug(i.id)));
		for (const slug of Object.keys(RACK_HAT_SHAPES)) {
			expect(hats.has(slug)).toBe(true);
		}
	});

	test("animated rack hats are marked animated in the catalogue", () => {
		const animated = FLAIR.filter((i) => i.kind === "hat" && i.animated).map(
			(i) => flairSlug(i.id)
		);
		expect(animated).toContain("propeller");
		expect(animated).toContain("wizard");
		const svg = renderToStaticMarkup(<HatArt id="hat-propeller" />);
		expect(svg).toContain("flair-anim");
		expect(svg).toContain("flair-part");
	});
});
