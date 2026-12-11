import { describe, expect, test } from "bun:test";
import type { FlairItem } from "@hype/contracts/flair-catalog";
import { FLAIR } from "@hype/contracts/flair-catalog";
import { renderToStaticMarkup } from "react-dom/server";

import { BackdropArt, BannerArt, EffectArt, FrameArt } from "./art";
import { nameplateClass, nameStyleClass } from "./flair-model";
import { HatArt } from "./hat-art";

/** The markup or class an item is drawn with, wherever it shows. */
function drawn(item: FlairItem): string {
	switch (item.kind) {
		case "hat":
			return renderToStaticMarkup(<HatArt id={item.id} />);
		case "frame":
			return renderToStaticMarkup(<FrameArt id={item.id} />);
		case "backdrop":
			return renderToStaticMarkup(<BackdropArt id={item.id} />);
		case "banner":
			return renderToStaticMarkup(<BannerArt id={item.id} />);
		case "effect":
			return renderToStaticMarkup(<EffectArt id={item.id} />);
		case "nameplate":
			return nameplateClass(item.id);
		case "nameStyle":
			return nameStyleClass(item.id);
		default:
			return "";
	}
}

/**
 * Kinds the site does not draw yet: eng/legacy-medal shipped the medals on the server and in
 * the catalogue only, so a medal has no art to move. Once it is drawn, take it out of here.
 */
const NOT_DRAWN_YET = new Set<FlairItem["kind"]>(["badge"]);

describe("animated flair", () => {
	test("kinds without art are not drawn yet", () => {
		for (const item of FLAIR.filter((i) => NOT_DRAWN_YET.has(i.kind))) {
			expect({ id: item.id, drawn: drawn(item) }).toEqual({
				id: item.id,
				drawn: "",
			});
		}
	});

	test("every kind has items that move", () => {
		const kinds = new Set(FLAIR.filter((i) => i.animated).map((i) => i.kind));
		for (const kind of new Set(FLAIR.map((i) => i.kind))) {
			expect(kinds.has(kind)).toBe(true);
		}
	});

	test("every item marked animated is drawn with its motion hook", () => {
		for (const item of FLAIR.filter(
			(i) => i.animated && !NOT_DRAWN_YET.has(i.kind)
		)) {
			const html = drawn(item);
			// Effects are particles that always move; the rest use .flair-anim.
			const hook = item.kind === "effect" ? "flair-effect" : "flair-anim";
			expect({ id: item.id, moves: html.includes(hook) }).toEqual({
				id: item.id,
				moves: true,
			});
		}
	});

	test("items not marked animated stay still", () => {
		for (const item of FLAIR.filter(
			(i) => !i.animated && i.kind !== "effect"
		)) {
			expect({
				id: item.id,
				moves: drawn(item).includes("flair-anim"),
			}).toEqual({ id: item.id, moves: false });
		}
	});
});
