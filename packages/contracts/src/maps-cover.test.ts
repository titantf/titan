import { describe, expect, test } from "bun:test";

import { inCoverOrder, isMenuPicture, pickCover } from "./maps-cover";

const shot = (id: string, kind: string) => ({ id, kind });

describe("map covers", () => {
	const all = [
		shot("menu", "menu"),
		shot("top", "overview"),
		shot("wiki", "scraped"),
		shot("cam-new", "spectator"),
		shot("cam-old", "spectator"),
		shot("staff", "upload"),
	];

	test("a picture from inside the map comes first, a menu picture last", () => {
		expect(inCoverOrder(all, null).map((s) => s.id)).toEqual([
			"staff",
			"cam-new",
			"cam-old",
			"wiki",
			"top",
			"menu",
		]);
	});

	test("the chosen picture wins, but never a menu or top-down one", () => {
		expect(pickCover(all, "wiki")?.id).toBe("wiki");
		expect(pickCover(all, "menu")?.id).toBe("staff");
		expect(pickCover(all, "top")?.id).toBe("staff");
	});

	test("a menu picture shows only when nothing else exists", () => {
		expect(pickCover([shot("menu", "menu")], null)?.id).toBe("menu");
		expect(pickCover([], "gone")).toBeNull();
	});

	test("a menu picture is known by its file", () => {
		expect(isMenuPicture("https://media.example/maps/a/1/menu.webp")).toBe(
			true
		);
		expect(isMenuPicture("https://media.example/maps/a/1/mid.webp")).toBe(
			false
		);
	});
});
