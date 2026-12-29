/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	lacksOwnMusicPicture,
	MUSIC_ITEM_ART,
	musicItemPicture,
} from "./music-item-art";

const HAT = "images/items/taunt_effect_3.png";
const track = (name: string, image: string) => ({
	image,
	name,
	type: "Taunt Reaction",
});

describe("music item pictures (#5173)", () => {
	test("no two tracks share a picture", () => {
		const pictures = Object.values(MUSIC_ITEM_ART);
		expect(new Set(pictures).size).toBe(pictures.length);
	});

	test("a Chemistry Set has the picture of the track it makes", () => {
		const seven = track("Shred Alert: No Name 7", HAT);
		const picture = "art/items/taunt-music-no-name-7.webp";
		expect(musicItemPicture(seven)).toBe(picture);
		expect(
			musicItemPicture({
				image: HAT,
				name: `Holy Chemistry Set: ${seven.name}`,
				type: "Chemistry Set",
			})
		).toBe(picture);
	});

	test("an Ubercharge Music track has its own too", () => {
		const item = {
			image: "images/items/ubercharge_effect.png",
			name: "Ubercharge Music: Dream an Über",
			type: "Ubercharge Reaction",
		};
		expect(musicItemPicture(item)).toBe(
			"art/items/uber-music-dream-an-uber.webp"
		);
		expect(lacksOwnMusicPicture(item)).toBe(false);
		expect(
			lacksOwnMusicPicture({ ...item, name: "Ubercharge Music: New" })
		).toBe(true);
	});

	test("a track not in the list, or another kind of item, has none", () => {
		expect(musicItemPicture(track("Shred Alert: No Name 99", HAT))).toBeNull();
		expect(
			musicItemPicture({ image: "", name: "Explosion", type: "Death Effect" })
		).toBeNull();
	});

	test("a new track needs a picture of its own", () => {
		const taken = "art/items/taunt-music-no-name-1.webp";
		for (const image of ["", HAT, `/assets/${HAT}`, taken]) {
			expect(lacksOwnMusicPicture(track("Shred Alert: New", image))).toBe(true);
		}
		const uploaded = "https://media.titan.tf/uploads/new.webp";
		expect(lacksOwnMusicPicture(track("Shred Alert: New", uploaded))).toBe(
			false
		);
	});

	test("a track that has one, and other items, are fine", () => {
		expect(lacksOwnMusicPicture(track("Shred Alert: No Name 1", HAT))).toBe(
			false
		);
		expect(
			lacksOwnMusicPicture({ image: "", name: "Hi", type: "Chat Bubble" })
		).toBe(false);
	});
});
