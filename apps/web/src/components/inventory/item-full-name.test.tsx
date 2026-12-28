/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { ItemFullName } from "./item-full-name";

const HTML_TAG = /<[^>]+>/g;

const words = (name: string, quality: string) =>
	renderToStaticMarkup(<ItemFullName item={{ name, quality }} />)
		.replace(HTML_TAG, "")
		.trim();

describe("the title of an item's window", () => {
	test("has the rarity before the name", () => {
		expect(words("Party Hat", "Rare")).toBe("Rare Party Hat");
	});

	test("says the rarity of a Chemistry Set once", () => {
		expect(words("Divine Chemistry Set: Fire Trail", "Divine")).toBe(
			"Divine Chemistry Set: Fire Trail"
		);
	});
});
