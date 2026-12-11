import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import { ITEM_QUALITIES } from "@hype/contracts/items";
import { readStylesheet } from "@/lib/read-stylesheet";
import {
	BACKDROP_HOURS,
	BACKDROPS,
	backdropById,
	backdropSlug,
} from "./backdrops";

const css = readStylesheet(join(import.meta.dir, "..", "..", "backdrops.css"));

const ID = /^backdrop-[a-z]+$/u;
const ART_RULE = /\.flair-backdrop--(?<slug>[a-z]+)/gu;

describe("avatar backdrops", () => {
	test("ids are unique and in Flair's shape", () => {
		const ids = BACKDROPS.map((backdrop) => backdrop.id);
		expect(new Set(ids).size).toBe(ids.length);
		for (const id of ids) {
			expect(id).toMatch(ID);
		}
	});

	test("every item has a name, a blurb, a known quality and no em dash", () => {
		for (const backdrop of BACKDROPS) {
			expect(backdrop.name.length).toBeGreaterThan(0);
			expect(backdrop.blurb.length).toBeGreaterThan(0);
			expect(ITEM_QUALITIES).toContain(backdrop.quality);
			expect(backdrop.name + backdrop.blurb).not.toContain("—");
		}
		expect(BACKDROP_HOURS).toBeGreaterThan(0);
	});

	test("every item has its art, and only moving ones are animated", () => {
		for (const backdrop of BACKDROPS) {
			const slug = backdropSlug(backdrop.id);
			expect(css).toContain(`.flair-backdrop--${slug}`);
			expect(css.includes(`.flair-backdrop--${slug}.flair-anim`)).toBe(
				backdrop.animated
			);
		}
	});

	test("the art has no rule without an item", () => {
		const slugs = new Set(BACKDROPS.map((b) => backdropSlug(b.id)));
		for (const [, slug] of css.matchAll(ART_RULE)) {
			expect(slugs.has(slug as string)).toBe(true);
		}
	});

	test("an unknown or missing id is no backdrop: the team wall shows", () => {
		expect(backdropById("backdrop-night")?.name).toBe("Night watch");
		expect(backdropById("backdrop-nope")).toBeNull();
		expect(backdropById(null)).toBeNull();
		expect(backdropById(undefined)).toBeNull();
	});
});
