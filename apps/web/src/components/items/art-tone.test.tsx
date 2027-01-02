/// <reference types="bun" />

import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { artTone } from "./art-tone";
import { ItemImg } from "./item-image";

const drawn = (image: string) =>
	renderToStaticMarkup(<ItemImg alt="Trail" image={image} preview={false} />);

test("a black or white picture says its tone, from any address", () => {
	expect(artTone("/assets/images/items/trails/heart.png")).toBe("dark");
	expect(artTone("https://titan.tf/assets/images/items/trails/blade.png")).toBe(
		"light"
	);
	expect(artTone("/assets/images/items/trails/water.png")).toBeUndefined();
	expect(artTone("/art/pets/items/crow.webp")).toBe("dark");
	expect(artTone("/art/pets/items/seal.webp")).toBeUndefined();
	expect(artTone("/art/pets/skins/casual-badge-16.webp")).toBe("dark");
	expect(artTone("/art/pets/skins/monoculus-2.webp")).toBe("light");
});

test("the item picture carries the tone for the glow", () => {
	expect(drawn("images/items/trails/heart.png")).toContain('data-tone="dark"');
	expect(drawn("images/items/trails/water.png")).not.toContain("data-tone");
	expect(drawn("art/pets/items/crow.webp")).toContain('data-tone="dark"');
});
