import { describe, expect, test } from "bun:test";

import {
	artPath,
	artSources,
	artSrc,
	artWidthFor,
	itemThumbSrc,
	originalUrl,
	parseArtPath,
} from "./art-src";

describe("art URLs", () => {
	test("legacy art and legacy uploads resize, the rest stays as is", () => {
		expect(artPath("/assets/images/items/hats/a b.png")).toBe(
			"images/items/hats/a b.png"
		);
		expect(artPath("https://media.titan.tf/legacy/discord/x.gif")).toBe(
			"media/legacy/discord/x.gif"
		);
		expect(artPath("/assets/images/items/a.svg")).toBeNull();
		expect(artPath("/assets/images/items/a.webp")).toBeNull();
		expect(artPath("/assets/images/items/a.png?v=2")).toBeNull();
		expect(artPath("/assets/skins/a.png")).toBeNull();
		expect(artPath("https://media.titan.tf/uploads/a.png")).toBeNull();
		expect(artPath("https://example.com/assets/images/a.png")).toBeNull();
		expect(artPath(null)).toBeNull();
	});

	test("artSrc names the version and width", () => {
		expect(artSrc("/assets/images/items/a.png", 256)).toBe(
			"/img/v1/256/images/items/a.png.webp"
		);
	});

	test("widths cover the pixels asked, item art stops at 512", () => {
		expect(artWidthFor(1)).toBe(64);
		expect(artWidthFor(200)).toBe(256);
		expect(artWidthFor(900)).toBe(512);
		expect(artWidthFor(900, 1024)).toBe(1024);
	});

	test("item tiles use the pre-built 256px WebP, bigger views the original", () => {
		expect(artSources("/assets/images/items/hats/a b.png", 96)).toEqual({
			src: "/assets/images/items-256/hats/a b.webp",
		});
		expect(artSources("/assets/images/items/a.jpg", 300, "25vw")).toEqual({
			src: "/assets/images/items-256/a.webp",
		});
		expect(artSources("/assets/images/items/a.png", 300)).toBeNull();
		expect(itemThumbSrc("/assets/images/items/a.gif")).toBeNull();
		expect(itemThumbSrc("/assets/images/items/a.png?v=2")).toBeNull();
		expect(itemThumbSrc("/assets/images/skins/a.png")).toBeNull();
		expect(artSources("/brand/x.png", 96)).toBeNull();
	});

	test("other legacy art: srcset runs from the 1x width to 512", () => {
		const s = artSources("https://media.titan.tf/legacy/d/a.png", 96);
		expect(s?.sizes).toBe("192px");
		expect(s?.src).toBe("/img/v1/192/media/legacy/d/a.png.webp");
		expect(s?.srcSet?.split(", ").map((x) => x.split(" ")[1])).toEqual([
			"128w",
			"192w",
			"256w",
			"384w",
			"512w",
		]);
	});
});

describe("parseArtPath", () => {
	test("reads what artSrc writes", () => {
		const url = artSrc("/assets/images/items/a.png", 128) ?? "";
		expect(parseArtPath(url.split("/").slice(2))).toEqual({
			path: ["images", "items", "a.png"],
			width: 128,
		});
		expect(
			parseArtPath(["v1", "1024", "media", "legacy", "d", "x.png.webp"])
		).toEqual({ path: ["media", "legacy", "d", "x.png"], width: 1024 });
	});

	test("refuses other versions, widths, folders, types and dot parts", () => {
		const no = [
			["v2", "128", "images", "a.png.webp"],
			["v1", "100", "images", "a.png.webp"],
			["v1", "128", "skins", "a.png.webp"],
			["v1", "128", "media", "uploads", "a.png.webp"],
			["v1", "128", "images", "a.svg.webp"],
			["v1", "128", "images", "a.png"],
			["v1", "128", "images", "..", "a.png.webp"],
			["v1", "128", "images", ".png.webp"],
			["v1", "128", "images", "a\\b.png.webp"],
			["v1", "128", "images"],
		];
		for (const parts of no) {
			expect(parseArtPath(parts)).toBeNull();
		}
	});

	test("the fallback is the original", () => {
		expect(originalUrl(["images", "items", "a b.png"])).toBe(
			"/assets/images/items/a%20b.png"
		);
		expect(originalUrl(["media", "legacy", "x.png"])).toBe(
			"https://media.titan.tf/legacy/x.png"
		);
	});
});
