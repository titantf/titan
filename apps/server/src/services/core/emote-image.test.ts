// Which emote image URLs get drawn; the rest show as their :code: text.
import { describe, expect, test } from "bun:test";
import { usableEmoteImage } from "./emote-image";
import { LEGACY_EMOTES } from "./legacy-markup.fixtures";

describe("usableEmoteImage", () => {
	test("https and site images are drawn as they are", () => {
		expect(usableEmoteImage(LEGACY_EMOTES[0].image)).toBe(
			"https://media.titan.tf/emotes/gg.png"
		);
		expect(usableEmoteImage("/emotes/pog.gif")).toBe("/emotes/pog.gif");
		expect(
			usableEmoteImage("https://cdn.discordapp.com/emojis/1234567890.png")
		).toBe("https://cdn.discordapp.com/emojis/1234567890.png");
	});

	test("http and protocol-relative URLs are upgraded to https", () => {
		expect(usableEmoteImage("http://i.imgur.com/abc.png")).toBe(
			"https://i.imgur.com/abc.png"
		);
		expect(usableEmoteImage("//i.imgur.com/abc.png")).toBe(
			"https://i.imgur.com/abc.png"
		);
	});

	test("expired uploads and dead hosts keep the code text", () => {
		expect(usableEmoteImage(LEGACY_EMOTES[1].image)).toBeNull();
		for (const dead of [
			"https://media.discordapp.net/attachments/1/2/x.png",
			"http://i45.tinypic.com/abc.gif",
			"http://s3.photobucket.com/albums/x.png",
			"http://img.imageshack.us/x.png",
		]) {
			expect(usableEmoteImage(dead)).toBeNull();
		}
	});

	test("anything else that is not a plain image URL is refused", () => {
		for (const bad of [
			"",
			null,
			undefined,
			"javascript:alert(1)",
			"data:image/png;base64,AAAA",
			"https://x.com/a b.png",
			"https://x.com/a).png",
			"emotes/relative.png",
		]) {
			expect(usableEmoteImage(bad)).toBeNull();
		}
	});
});
