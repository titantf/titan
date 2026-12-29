import { expect, test } from "bun:test";

import { shownBackground } from "./shown-background";

test("a web address and a path of the site stay", () => {
	for (const kept of [
		"https://media.titan.tf/uploads/a.webp",
		"/assets/images/backgrounds/a.jpg",
	]) {
		expect(shownBackground(kept)).toBe(kept);
	}
});

test("an http address becomes https, which the settings accept", () => {
	expect(shownBackground("http://pictures.example/a.jpg")).toBe(
		"https://pictures.example/a.jpg"
	);
});

test("a file on somebody's own PC is never shown", () => {
	for (const hidden of [
		"C:\\Users\\someone\\Pictures\\a.jpg",
		"C:/Users/someone/a.jpg",
		"file:///C:/Users/someone/a.jpg",
		"\\\\pc\\share\\a.jpg",
		"//pc/share/a.jpg",
		"blue",
		"",
		null,
		undefined,
	]) {
		expect(shownBackground(hidden)).toBe("");
	}
});
