import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { messageParts } from "./chat";
import { IMAGE_HOSTS, shownImage } from "./images";

describe("launcher images", () => {
	test("titan media and Steam avatars are shown", () => {
		for (const url of [
			"https://media.titan.tf/emotes/gg.webp",
			"https://avatars.steamstatic.com/abc_full.jpg",
			"https://avatars.akamai.steamstatic.com/abc_medium.jpg",
			"data:image/svg+xml,%3Csvg%2F%3E",
		]) {
			expect(shownImage(url), url).toBe(url);
		}
	});

	test("anything else is not loaded", () => {
		for (const url of [
			"https://evil.example/e.png",
			"http://media.titan.tf/e.png",
			"https://media.titan.tf.evil.example/e.png",
			"https://user@media.titan.tf/e.png",
			"https://media.titan.tf:8443/e.png",
			"https://evil.example/?u=avatars.steamstatic.com",
			"//evil.example/e.png",
			"assets/images/avatar.jpg",
			"javascript:alert(1)",
			"",
			null,
			undefined,
		]) {
			expect(shownImage(url), String(url)).toBeNull();
		}
	});

	test("a class portrait from titan.tf shows, nothing else from there does", () => {
		const portrait =
			"https://titan.tf/api/core/avatar/class/soldier/team-spirit-red.png";
		expect(shownImage(portrait)).toBe(portrait);
		for (const url of [
			"https://titan.tf/api/core/avatar",
			"https://titan.tf/api/core/avatar/class/soldier/../../me.png",
			"https://titan.tf/a.png",
			"http://titan.tf/api/core/avatar/class/soldier/team-spirit-red.png",
			"https://www.evil.example/api/core/avatar/class/soldier/team-spirit-red.png",
		]) {
			expect(shownImage(url), url).toBeNull();
		}
	});

	test("an emote hosted elsewhere stays text", () => {
		const emotes = {
			gg: "https://media.titan.tf/emotes/gg.webp",
			spy: "https://evil.example/spy.gif",
		};
		expect(messageParts("gg :gg: :spy:", emotes)).toEqual([
			{ text: "gg " },
			{ emote: "https://media.titan.tf/emotes/gg.webp", text: ":gg:" },
			{ text: " :spy:" },
		]);
	});

	test("the window CSP lets Feed pictures from any https host load, as titan.tf does", () => {
		const conf = JSON.parse(
			readFileSync(
				join(import.meta.dir, "../../src-tauri/tauri.conf.json"),
				"utf8"
			)
		) as { app: { security: { csp: { "img-src": string } } } };
		const imgSrc = conf.app.security.csp["img-src"].split(" ");
		// No plain http: pictures, no blob: from other origins.
		expect(imgSrc).toEqual(["'self'", "data:", "https:"]);
		// The chat filter's hosts stay https and inside that.
		for (const host of IMAGE_HOSTS) {
			expect(shownImage(`https://${host}/a.png`)).toBe(`https://${host}/a.png`);
		}
	});
});
