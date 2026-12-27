/// <reference types="bun" />

/**
 * A map is shown with its real cover from the maps database, else with its
 * mode's cover, never with TF2's small menu collage (#1458, #1617). If this
 * fails: draw the map with MapPicture (map-picture.tsx), or ask modes.ts
 * `coverOf` for a server and `mapPictureUrl` for a map. On the server:
 * services/maps/covers.ts.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dir, "../../../../..");
const SOURCES = [
	"apps/desktop/src",
	"apps/server/src",
	"apps/web/src",
	"packages/contracts/src",
	"packages/site/src",
	"packages/ui/src",
];
const CODE = /\.(?:css|json|tsx?)$/;
const STOCK_FOLDER = /servers\/stock\b/;
const COVERS_READ = /\/api\/maps\/covers["'`]/;
const MAP_COVER_CALL = /\bmapCover\(/;
const MAP_PICTURE = /<MapPicture\b/;
const SERVERS = "packages/site/src/components/servers";

const files = SOURCES.flatMap((source) =>
	readdirSync(join(ROOT, source), { encoding: "utf8", recursive: true })
		.filter((name) => CODE.test(name))
		.map((name) => {
			const path = join(ROOT, source, name);
			return {
				name: relative(ROOT, path).replaceAll("\\", "/"),
				text: readFileSync(path, "utf8"),
			};
		})
);
const using = (pattern: RegExp) =>
	files
		.filter(({ name, text }) => !name.includes(".test.") && pattern.test(text))
		.map(({ name }) => name)
		.sort();

describe("map pictures", () => {
	test("the menu collages stay gone", () => {
		expect(existsSync(join(ROOT, "apps/web/public/servers/stock"))).toBe(false);
		expect(using(STOCK_FOLDER)).toEqual([
			// Takes the old path out of a challenge category.
			"apps/server/src/services/challenges/season-pack.ts",
		]);
	});

	test("the covers are read in one place, and in one for pages", () => {
		expect(using(COVERS_READ)).toEqual([
			// The launcher's stand-in for the API (vite dev and its tests).
			"apps/desktop/src/site/mock-api.ts",
			// Pages that send their first pictures with the HTML (#3099).
			"apps/web/src/lib/map-covers.ts",
			"packages/contracts/src/public-reads.ts",
			`${SERVERS}/use-map-thumbnails.ts`,
		]);
		expect(using(MAP_COVER_CALL)).toEqual([
			`${SERVERS}/map-pictures.ts`,
			`${SERVERS}/modes.ts`,
		]);
	});

	test("the Mission Maker draws its maps with MapPicture", () => {
		const maker = using(MAP_PICTURE);
		expect(maker).toContain("apps/web/src/components/mvm/preset-missions.tsx");
		expect(maker).toContain("apps/web/src/components/mvm/settings-card.tsx");
	});
});
