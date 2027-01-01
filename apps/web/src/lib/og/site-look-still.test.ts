/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { THEME_FLAIR } from "@hype/contracts/flair-themes";
import { siteFlairImage } from "@hype/contracts/site-items";
import { SITE_THEMES, siteThemeItemId } from "@hype/contracts/site-themes";

import { siteLookStill } from "./site-look-still";

const PUBLIC = join(import.meta.dir, "../../../public");
const stillOf = (id: string) => siteLookStill(siteFlairImage(id));

describe("siteLookStill", () => {
	test("a theme, its banner, frame and backdrop each have their picture", () => {
		expect(stillOf("theme-badlands")).toEqual({
			fills: true,
			src: "/themes/badlands/day.webp",
		});
		expect(stillOf("banner-theme-badlands")?.src).toBe(
			"/themes/badlands/banner-day.webp"
		);
		expect(stillOf("frame-theme-badlands")?.src).toBe(
			"/themes/badlands/frame.webp"
		);
		expect(stillOf("backdrop-theme-badlands")?.src).toBe(
			"/avatars/backdrop/theme-badlands.webp"
		);
	});

	test("every theme's picture is in public/", () => {
		const ids = [
			...THEME_FLAIR.map(({ id }) => id),
			...SITE_THEMES.map(({ id }) => siteThemeItemId(id)),
		];
		const missing = ids.filter((id) => {
			const still = stillOf(id);
			return !(still && existsSync(join(PUBLIC, still.src)));
		});
		expect(missing).toEqual([]);
	});

	test("TF2's own effects and poses have their still", () => {
		expect(stillOf("unusual-3015")).toEqual({
			fills: false,
			glows: true,
			src: "/art/unusual/3015.webp",
		});
		const pose = stillOf("stance-stand_item1-heavy");
		expect(pose?.src).toBe("/art/looks/stance-stand_item1-heavy.webp");
		expect(existsSync(join(PUBLIC, pose?.src ?? "none"))).toBe(true);
	});

	test("a look drawn in CSS, a picture and no picture have none", () => {
		expect(stillOf("name-sunrise")).toBeNull();
		expect(siteLookStill("/assets/images/items/dust.png")).toBeNull();
		expect(siteLookStill(null)).toBeNull();
	});
});
