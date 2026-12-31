import { expect, test } from "bun:test";

import {
	BACKGROUND_COPY_FILE,
	backgroundCopyFile,
	backgroundCopyPath,
} from "./background-copy";

const STEAM = "76561198000000001";

test("a background on another site has a copy under the player's profile", () => {
	const own = "https://pictures.example/a.jpg";
	expect(backgroundCopyPath(STEAM, own)).toBe(
		`/api/social/profiles/${STEAM}/background/${backgroundCopyFile(own)}`
	);
});

test("another address has another name, and every name is one the API takes", () => {
	const names = [
		"https://pictures.example/a.jpg",
		"https://pictures.example/b.jpg",
		"https://pictures.example/a.jpg?size=2",
		`https://pictures.example/${"long/".repeat(90)}é🙂.png`,
	].map(backgroundCopyFile);
	expect(new Set(names).size).toBe(names.length);
	for (const name of names) {
		expect(name).toMatch(BACKGROUND_COPY_FILE);
	}
});

test("no copy of our own pictures, of a GIF, or of anything that is no https address", () => {
	for (const address of [
		"https://media.titan.tf/uploads/a.webp",
		"https://titan.tf/a.webp",
		"https://pictures.example/a.GIF",
		"https://pictures.example/a.gif?x=1",
		"http://pictures.example/a.jpg",
		"/assets/images/a.jpg",
		"https://",
		"",
	]) {
		expect(backgroundCopyPath(STEAM, address)).toBeNull();
	}
	expect(
		backgroundCopyPath("someone", "https://pictures.example/a.jpg")
	).toBeNull();
	expect(backgroundCopyPath(STEAM, "https://nottitan.tf/a.jpg")).not.toBeNull();
});
