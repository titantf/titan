import { describe, expect, test } from "bun:test";

import { goneEmoteText, isGonePicture, ownPictureText } from "./html-images";

const picture = (complete: boolean, naturalWidth: number, src = "a.png") => ({
	complete,
	naturalWidth,
	getAttribute: (name: string) => (name === "src" ? src : null),
});

describe("isGonePicture", () => {
	test("a picture that loaded with no pixels is gone", () => {
		expect(isGonePicture(picture(true, 0))).toBe(true);
	});

	test("a loaded picture and a lazy one not started yet stay", () => {
		expect(isGonePicture(picture(true, 640))).toBe(false);
		expect(isGonePicture(picture(false, 0))).toBe(false);
	});

	test("a picture with no source is not judged", () => {
		expect(isGonePicture(picture(true, 0, ""))).toBe(false);
	});
});

describe("ownPictureText", () => {
	test("the old editor's stock text is no caption", () => {
		for (const stock of [
			"image description",
			"Image Title",
			" image ",
			"screenshot",
		]) {
			expect(ownPictureText(stock)).toBe("");
		}
	});

	test("text an author wrote stays", () => {
		expect(ownPictureText(" Acrylic Sword, level 5 ")).toBe(
			"Acrylic Sword, level 5"
		);
		expect(ownPictureText("image of the new HUD")).toBe("image of the new HUD");
	});

	test("nothing stays nothing", () => {
		expect(ownPictureText(undefined)).toBe("");
		expect(ownPictureText(null)).toBe("");
	});
});

describe("goneEmoteText", () => {
	test("a gone emote of either formatter shows its code", () => {
		expect(goneEmoteText({ alt: ":kappa:", className: "emote" })).toBe(
			":kappa:"
		);
		expect(goneEmoteText({ alt: ":gg_wp:", className: "fm-emote" })).toBe(
			":gg_wp:"
		);
	});

	test("other pictures, and emotes without a code, are not text", () => {
		expect(goneEmoteText({ alt: ":kappa:", className: "" })).toBe("");
		expect(goneEmoteText({ alt: "kappa", className: "emote" })).toBe("");
		expect(goneEmoteText({ alt: ":two words:", className: "emote" })).toBe("");
	});
});
