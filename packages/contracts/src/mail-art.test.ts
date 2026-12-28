import { expect, test } from "bun:test";

import { mailArtPath, mailArtSource } from "./mail-art";

test("the site's own WebP pictures have a PNG copy for emails", () => {
	expect(mailArtPath("/art/items/juggernaut-disc.webp")).toBe(
		"/img/mail/art/items/juggernaut-disc.png"
	);
	expect(mailArtPath("/wardrobe/pose-1.webp")).toBe(
		"/img/mail/wardrobe/pose-1.png"
	);
	const id = "a1".repeat(16);
	for (const look of [
		`looks/${id}/red-theme-midnight`,
		`looks/${id}/red-wall.${id}-48-41`,
	]) {
		expect(mailArtPath(`https://media.titan.tf/${look}.webp`)).toBe(
			`/img/mail/media/${look}.png`
		);
	}
	for (const path of [
		"https://media.titan.tf/legacy/a.webp",
		`https://media.titan.tf/uploads/${id}.webp`,
		"https://elsewhere.test/art/items/a.webp",
		"/art/items/anomaly.png",
		"/art/../secret.webp",
		"/uploads/a.webp",
		"/art.webp",
	]) {
		expect(mailArtPath(path)).toBeNull();
	}
});

test("a PNG copy's address leads back to its picture and nowhere else", () => {
	expect(mailArtSource(["art", "pets", "items", "cat.png"])).toEqual([
		"art",
		"pets",
		"items",
		"cat.webp",
	]);
	const id = "a1".repeat(16);
	expect(mailArtSource(["media", "looks", id, "red-wall.png"])).toEqual([
		"media",
		"looks",
		id,
		"red-wall.webp",
	]);
	for (const parts of [
		["media", "legacy", "a.png"],
		["art", "items", "cat.webp"],
		["art", "..", "cat.png"],
		["art", "../../cat.png"],
		["brand", "logo.png"],
		["art.png"],
		[],
	]) {
		expect(mailArtSource(parts)).toBeNull();
	}
});
