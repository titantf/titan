/// <reference types="bun" />

import { describe, expect, mock, test } from "bun:test";

mock.module("@/env", () => ({
	ENV: {
		NEXT_PUBLIC_APP_URL: "https://titan.tf",
		SERVER_URL: "http://localhost",
	},
}));

const { pictureAddress } = await import("./images");

describe("pictureAddress", () => {
	test("gives a stored item path its address", () => {
		expect(pictureAddress("images/items/dust.png")).toBe(
			"/assets/images/items/dust.png"
		);
		expect(pictureAddress("art/items/crumpkin-patch.webp")).toBe(
			"/art/items/crumpkin-patch.webp"
		);
	});

	test("gives a site look the picture it is drawn with", () => {
		expect(pictureAddress("/site-look/theme-badlands")).toBe(
			"/themes/badlands/day.webp"
		);
	});

	test("leaves an address as it is", () => {
		for (const src of [
			"/assets/images/items/dust.png",
			"/art/items/crumpkin-patch.webp",
			"https://media.titan.tf/uploads/a.webp",
			"//elsewhere.example/a.png",
		]) {
			expect(pictureAddress(src)).toBe(src);
		}
	});
});
