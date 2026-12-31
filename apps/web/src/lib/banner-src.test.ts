// Banners and covers as small copies (#1459): the pictures of the Updates,
// those on Unsplash and our own from other places. More in art-src.test.ts.
import { describe, expect, test } from "bun:test";

import {
	artPath,
	bannerSrc,
	originalUrl,
	parseArtPath,
	uploadSrc,
} from "@/lib/art-src";

describe("the pictures of the Updates (#1459)", () => {
	const file = `${"0a".repeat(32)}.png`;
	const url = `/api/updates/media/${file}`;

	test("a cover is a copy from /img, made from the API's picture", () => {
		const small = bannerSrc(url, 512);
		expect(small).toBe(`/img/v1/512/updates/${file}.webp`);
		const art = parseArtPath(small.split("/").slice(2));
		expect(art).toEqual({ path: ["updates", file], width: 512 });
		expect(originalUrl(art?.path ?? [])).toBe(url);
		expect(bannerSrc(url, 1920)).toBe(url);
	});

	test("no GIF, and nothing else of the API", () => {
		for (const other of [
			url.replace(".png", ".gif"),
			url.replace("0a0a", "../a"),
			`${url}?v=2`,
			`https://example.com${url}`,
			"/api/updates/media/a.png",
		]) {
			expect(artPath(other)).toBeNull();
			expect(bannerSrc(other, 512)).toBe(other);
		}
		for (const parts of [
			["a.png.webp"],
			[`${file.replace(".png", ".gif")}.webp`],
			["..", `${file}.webp`],
			["x", `${file}.webp`],
		]) {
			expect(parseArtPath(["v1", "512", "updates", ...parts])).toBeNull();
		}
		expect(parseArtPath(["v1", "1536", "updates", `${file}.webp`])).toBeNull();
	});
});

describe("banners from other places (#1459)", () => {
	test("a picture on Unsplash is as wide as it is drawn", () => {
		const photo = "https://images.unsplash.com/photo-15-a1?auto=format&q=80";
		expect(bannerSrc(photo, 760)).toBe(`${photo}&w=760`);
		expect(bannerSrc(`${photo}&w=1350&fit=crop`, 760)).toBe(
			`${photo}&w=760&fit=crop`
		);
		expect(bannerSrc("https://images.unsplash.com/photo-15-a1", 142)).toBe(
			"https://images.unsplash.com/photo-15-a1?w=142"
		);
		// No wider than its address asks for, and a cut stays as it was made.
		for (const same of [
			`${photo}&w=400`,
			`${photo}&w=1350&h=600`,
			`${photo}&ar=16:9`,
			"https://images.unsplash.com/a.jpg",
		]) {
			expect(bannerSrc(same, 760)).toBe(same);
		}
	});

	test("pictures of our own from other places are copies too", () => {
		expect(bannerSrc("/assets/images/background6.jpg", 760)).toBe(
			"/img/v1/768/images/background6.jpg.webp"
		);
		expect(
			bannerSrc("https://titan.tf/assets/images/backgrounds/a.png", 512)
		).toBe("/img/v1/512/images/backgrounds/a.png.webp");
		expect(bannerSrc("/art/challenges/maps/upward.webp", 192)).toBe(
			"/img/v1/192/art/challenges/maps/upward.webp.webp"
		);
		const upload = `https://media.titan.tf/uploads/${"0a".repeat(16)}.webp`;
		expect(bannerSrc(upload, 142)).toBe(uploadSrc(upload) ?? "");
		expect(bannerSrc(upload, 1448)).toBe(upload);
		// Item art has copies of its own.
		const item = "/assets/images/items/a.png";
		expect(bannerSrc(item, 142)).toBe(item);
		expect(bannerSrc(`https://titan.tf${item}`, 142)).toBe(
			`https://titan.tf${item}`
		);
	});
});
