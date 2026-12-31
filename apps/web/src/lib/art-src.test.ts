import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";

import {
	artPath,
	artSources,
	artSrc,
	artWidthFor,
	bannerSrc,
	isSiteArt,
	itemPictureSrc,
	itemThumbSrc,
	mapHeroSources,
	mapSources,
	mapSrc,
	originalUrl,
	parseArtPath,
	uploadSrc,
	wallTitleSrc,
	widestOf,
} from "@/lib/art-src";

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

	test("art over 160px uses the pre-built 512px WebP (#1459)", () => {
		const url = "/assets/images/items/hats/a b.png";
		const thumb = { src: "/assets/images/items-256/hats/a b.webp" };
		const tile = { src: "/assets/images/items-512/hats/a b.webp" };
		expect(artSources(url, 160)).toEqual(thumb);
		expect(artSources(url, 161)).toEqual(tile);
		expect(artSources(url, 256)).toEqual(tile);
		expect(artSources(url, 257)).toBeNull();
		// A tile in a grid keeps the light one at any width.
		expect(artSources(url, 192, "160px")).toEqual(thumb);
		expect(artSources(url, 96, "(min-width: 640px) 208px, 45vw")).toEqual(
			thumb
		);
		expect(artSources(url, 200, "384px")).toEqual(thumb);
		for (const type of ["PNG", "jpg", "jpeg"]) {
			expect(artSources(`/assets/images/items/a.${type}`, 200)).toEqual({
				src: "/assets/images/items-512/a.webp",
			});
		}
	});

	test("a GIF and an address with a query have no pre-built copy", () => {
		for (const size of [96, 200]) {
			const gif = artSources("/assets/images/items/a.gif", size)?.src;
			expect(gif).toStartWith("/img/v1/");
			expect(artSources("/assets/images/items/a.png?v=2", size)).toBeNull();
		}
	});

	test("a copy that does not load gives way to the original", () => {
		const url = "/assets/images/items/a.png";
		const loads = (size: number, sizes?: string) =>
			[0, 1, 2].map((failures) => itemPictureSrc(url, failures, size, sizes));
		expect(loads(96)).toEqual(["/assets/images/items-256/a.webp", url, null]);
		expect(loads(200)).toEqual(["/assets/images/items-512/a.webp", url, null]);
		expect(loads(96, "208px")).toEqual([
			"/assets/images/items-256/a.webp",
			url,
			null,
		]);
		// The original itself: after it only the default picture is left.
		expect(loads(300)).toEqual([url, null, null]);
	});

	test("painted shop pictures use their 256px copy in tiles (#475)", () => {
		expect(artSources("/art/items/legend-egg-1.webp", 128, "45vw")).toEqual({
			src: "/art/items-256/legend-egg-1.webp",
		});
		expect(artSources("/art/items/pinata.webp", 96)).toEqual({
			src: "/art/items-256/pinata.webp",
		});
		// The picture is a 512px WebP itself.
		expect(artSources("/art/items/pinata.webp", 200)).toBeNull();
		expect(artSources("/art/items/pinata.webp", 300)).toBeNull();
		expect(itemThumbSrc("/art/items/pinata.webp?v=2")).toBeNull();
		expect(itemThumbSrc("/art/items/../x.webp")).toBeNull();
		expect(itemThumbSrc("/art/items/sub/x.webp")).toBeNull();
		expect(itemThumbSrc("/art/currency/credits.webp")).toBeNull();
	});

	test("other legacy art: one picture for every screen, up to 512", () => {
		const at = (width: number) => `/img/v1/${width}/media/legacy/d/a.png.webp`;
		const url = "https://media.titan.tf/legacy/d/a.png";
		expect(artSources(url, 96)).toEqual({ src: at(192) });
		expect(artSources(url, 300, "(min-width: 1280px) 180px, 45vw")).toEqual({
			src: at(384),
		});
		expect(artSources(url, 300)).toEqual({ src: at(512) });
	});

	test("a sizes gives its widest fixed length, not its conditions", () => {
		expect(widestOf("(min-width: 1024px) 15rem, (min-width: 640px) 30vw")).toBe(
			240
		);
		expect(widestOf("(min-width: 640px) 320px, 100vw")).toBe(320);
		expect(widestOf("(min-width: 640px) 30vw, 45vw")).toBe(256);
	});
});

describe("the site's own large pictures (#1459)", () => {
	const card = "https://titan.tf/art/cards/series5/poot-man.png";
	const at = (width: number) =>
		`/img/v1/${width}/art/cards/series5/poot-man.png.webp`;

	test("a trading card in a tile is a small WebP, not the 512px PNG", () => {
		expect(artSources(card, 56)).toEqual({ src: at(128) });
		expect(artSources(card, 128)).toEqual({ src: at(256) });
		expect(artSources("/art/cards/series5/poot-man.png", 56)).toEqual({
			src: at(128),
		});
	});

	test("each card, legend's still and challenge's picture of public/ has its copies", () => {
		const root = join(import.meta.dir, "../../public");
		const files = [
			...readdirSync(join(root, "art/cards"), { recursive: true })
				.map((file) => `art/cards/${String(file).replaceAll("\\", "/")}`)
				.filter((file) => file.endsWith(".png")),
			...readdirSync(join(root, "art/brand-cards"))
				.filter((file) => file.endsWith(".png"))
				.map((file) => `art/brand-cards/${file}`),
			...readdirSync(join(root, "legends/seven"))
				.filter((file) => file.endsWith(".webp"))
				.map((file) => `legends/seven/${file}`),
			...readdirSync(join(root, "art/challenges"), { recursive: true })
				.map((file) => `art/challenges/${String(file).replaceAll("\\", "/")}`)
				.filter((file) => file.endsWith(".webp")),
		];
		expect(files.length).toBeGreaterThan(7);
		for (const file of files) {
			const small = artSrc(`/${file}`, 384) ?? "";
			const art = parseArtPath(small.split("/").slice(2));
			expect(art).toEqual({ path: file.split("/"), width: 384 });
			expect(isSiteArt(art?.path ?? [])).toBe(true);
			expect(originalUrl(art?.path ?? [])).toBe(`/${file}`);
		}
	});

	test("a card that was drawn again has new copies (#4165)", () => {
		expect(artSources(`${card}?v=2`, 56)).toEqual({ src: `${at(128)}?v=2` });
		expect(artSrc(`${card}?v=2`, 384)).toBe(`${at(384)}?v=2`);
		for (const url of [
			`${card}?v=2&w=9`,
			`${card}?v=x`,
			`${card}?w=2`,
			"/assets/images/skins/a.png?v=2",
			"https://example.com/art/cards/series5/poot-man.png?v=2",
		]) {
			expect(artSrc(url, 384)).toBeNull();
			expect(artSources(url, 56)).toBeNull();
		}
		// the mark belongs to the address, never to the file /img reads
		expect(
			parseArtPath(["v1", "128", "art", "cards", "series5", "a.png?v=2.webp"])
		).toBeNull();
	});

	test("no other picture of public/ and no other host", () => {
		for (const url of [
			"/art/challenges/CREDITS.md",
			"/art/challenges/../items/x.webp",
			"/art/challenges//x.webp",
			"/art/cards/series5/poot-man.png?v=2",
			"/art/cards/series5/../x.png",
			"/art/cards/x.png",
			"/art/currency/credits.webp",
			"/legends/x.webp",
			"https://example.com/art/cards/series5/poot-man.png",
		]) {
			expect(artPath(url)).toBeNull();
		}
		for (const parts of [
			["v1", "128", "art", "currency", "credits.webp.webp"],
			["v1", "128", "art", "cards", "..", "x.png.webp"],
			["v1", "128", "legends", "x.webp.webp"],
		]) {
			expect(parseArtPath(parts)).toBeNull();
		}
	});
});

describe("map pictures (#1819)", () => {
	const shot = "https://media.titan.tf/maps/pl_upward/0a1b/spectator-9f.webp";

	test("a tile gets a copy of its own size, not the 2560px picture", () => {
		const at = (width: number) =>
			`/img/v1/${width}/media/maps/pl_upward/0a1b/spectator-9f.webp.webp`;
		expect(mapSources(shot, 200)).toEqual({
			src: at(256),
			srcSet: `${at(256)} 1x, ${at(512)} 2x`,
		});
		expect(mapSources(shot, 640).srcSet).toBe(`${at(1024)} 1x, ${at(1024)} 2x`);
	});

	test("/img makes every copy it names", () => {
		for (const width of [128, 256, 512, 1024, 1536] as const) {
			expect(parseArtPath(mapSrc(shot, width).split("/").slice(2))).toEqual({
				path: ["media", "maps", "pl_upward", "0a1b", "spectator-9f.webp"],
				width,
			});
		}
	});

	test("a player's screenshot uses the copies the gallery has (#426)", () => {
		const at = (width: number) =>
			`https://media.titan.tf/gallery/maps/${width}/0a1b2c3d4e5f.webp`;
		expect(mapSrc(at(1600), 256)).toBe(at(480));
		expect(mapSources(at(1600), 200)).toEqual({
			src: at(480),
			srcSet: `${at(480)} 1x, ${at(960)} 2x`,
		});
		expect(mapSrc(at(1600), 1024)).toBe(at(960));
		expect(mapHeroSources(at(1600))).toEqual({
			phone: at(960),
			src: at(1600),
			srcSet: undefined,
		});
		const wall = "https://media.titan.tf/gallery/weare/1600/0a1b2c3d4e5f.webp";
		expect(mapSrc(wall, 256)).toBe(wall);
	});

	test("across a page: a phone's copy, a plain screen's, the original (#1459)", () => {
		const at = (width: number) =>
			`/img/v1/${width}/media/maps/pl_upward/0a1b/spectator-9f.webp.webp`;
		expect(mapHeroSources(shot)).toEqual({
			phone: at(1024),
			src: at(1536),
			srcSet: `${at(1536)} 1x, ${shot} 2x`,
		});
		const other = "https://example.com/maps/a.webp";
		expect(mapHeroSources(other)).toEqual({ phone: null, src: other });
	});

	test("mode covers and pictures from other hosts stay as they are", () => {
		for (const url of [
			"/servers/covers/payload.webp",
			"https://example.com/maps/a.webp",
			"https://media.titan.tf/maps/a.gif",
			`${shot}?v=2`,
		]) {
			expect(mapSources(url, 200)).toEqual({ src: url });
		}
	});
});

describe("banners (#1459)", () => {
	const imgur = (ask: number) =>
		`https://i.imgur.com/biocuzN_d.webp?maxwidth=${ask}&fidelity=grand`;

	test("a picture on imgur is the smallest copy that is large enough", () => {
		const url = "https://i.imgur.com/biocuzN.jpeg";
		expect(bannerSrc(url, 142)).toBe(imgur(160));
		expect(bannerSrc(url, 146)).toBe(imgur(320));
		expect(bannerSrc(url, 760)).toBe(imgur(760));
		// "maxwidth=1200" answers 1125 pixels.
		expect(bannerSrc(url, 1126)).toBe(imgur(1280));
		expect(bannerSrc(url, 1920)).toBe(url);
	});

	test("a map's picture and a legacy upload are copies from /img", () => {
		const map = "https://media.titan.tf/maps/pl_upward/0a1b/a-9f.webp";
		const at = (width: number) =>
			`/img/v1/${width}/media/maps/pl_upward/0a1b/a-9f.webp.webp`;
		expect(bannerSrc(map, 900)).toBe(at(1024));
		expect(bannerSrc(map, 1448)).toBe(at(1536));
		expect(bannerSrc(map, 1920)).toBe(map);
		const old = "https://media.titan.tf/legacy/d/a.png";
		expect(bannerSrc(old, 760)).toBe("/img/v1/768/media/legacy/d/a.png.webp");
		expect(bannerSrc(old, 1448)).toBe(old);
	});

	test("no banner is an empty address", () => {
		for (const none of [null, undefined, ""]) {
			expect(bannerSrc(none, 142)).toBe("");
		}
	});

	test("every other banner stays as it is", () => {
		for (const url of [
			"",
			"/events/default-banner.webp",
			"https://example.com/a.jpg",
			"https://i.imgur.com/biocuzN.gif",
			"https://i.imgur.com/biocuzN.jpeg?1",
			"https://i.imgur.com/biocuzNl.jpeg",
			"https://imgur.com/biocuzN.jpeg",
			"http://i.imgur.com/biocuzN.jpeg",
			"https://media.titan.tf/legacy/d/a.gif",
			"https://media.titan.tf/uploads/a.png",
		]) {
			expect(bannerSrc(url, 142)).toBe(url);
		}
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
			["v1", "128", "media", "legacy", "a.webp.webp"],
			["v1", "128", "media", "maps", "..", "a.webp.webp"],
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

	test("an uploaded picture has one copy, 1024 wide (#1459)", () => {
		const file = "ff5ec824cd71dc0e7a57a08d1a334bec.webp";
		const small = `/img/v1/1024/media/uploads/${file}.webp`;
		expect(uploadSrc(`https://media.titan.tf/uploads/${file}`)).toBe(small);
		expect(parseArtPath(small.split("/").slice(2))).toEqual({
			path: ["media", "uploads", file],
			width: 1024,
		});
		expect(
			parseArtPath(["v1", "512", "media", "uploads", `${file}.webp`])
		).toBeNull();
		for (const url of [
			`https://media.titan.tf/uploads/${file.replace("webp", "gif")}`,
			`https://media.titan.tf/uploads/a/${file}`,
			`https://media.titan.tf/uploads/${file}?v=2`,
			`https://example.com/uploads/${file}`,
			null,
		]) {
			expect(uploadSrc(url)).toBeNull();
		}
	});

	test("the pictures behind a wall's title have one copy, 1024 wide (#2617)", () => {
		const montage = "https://media.titan.tf/gallery/weare/montage.webp";
		const small = "/img/v1/1024/media/gallery/weare/montage.webp.webp";
		expect(wallTitleSrc(montage)).toBe(small);
		expect(parseArtPath(small.split("/").slice(2))).toEqual({
			path: ["media", "gallery", "weare", "montage.webp"],
			width: 1024,
		});
		for (const parts of [
			["512", "media", "gallery", "weare", "montage.webp.webp"],
			["1024", "media", "gallery", "weare", "960", "e4b4d11b2cb9.webp.webp"],
			["1024", "media", "gallery", "maps", "montage.webp.webp"],
			["1024", "images", "gallery", "weare", "montage.webp.webp"],
		]) {
			expect(parseArtPath(["v1", ...parts])).toBeNull();
		}
		for (const url of [`${montage}?v=2`, "/gallery/weare/montage.webp", null]) {
			expect(wallTitleSrc(url)).toBeNull();
		}
	});

	test("1536 is for map pictures alone (#1459)", () => {
		for (const parts of [
			["images", "items", "a.png.webp"],
			["media", "legacy", "a.png.webp"],
			["art", "cards", "series5", "poot-man.png.webp"],
		]) {
			expect(parseArtPath(["v1", "1536", ...parts])).toBeNull();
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
