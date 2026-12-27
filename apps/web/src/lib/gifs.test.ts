/// <reference types="bun" />
import { expect, test } from "bun:test";

import { movesByItself } from "@/lib/gifs";

test("a .gif file and everything of the GIF provider play by themselves (#239)", () => {
	for (const url of [
		"https://media.example.com/a.gif",
		"https://media.example.com/a.GIF?v=2",
		"https://static.klipy.com/ii/a/x.webp",
		"/img/v1/192/images/items/emotes/2707.gif.webp",
	]) {
		expect(movesByItself(url)).toBe(true);
	}
	for (const url of [
		"https://media.example.com/a.webp",
		"https://media.example.com/a.gif.png",
		"/images/a.png",
	]) {
		expect(movesByItself(url)).toBe(false);
	}
});
