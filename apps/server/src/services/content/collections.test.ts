// Which collections Titan Launcher gets with the pack list (no database).
//   cd apps/server && bun test src/services/content/collections.test.ts
import { describe, expect, test } from "bun:test";

import { CONTENT_COLLECTIONS, collectionsFor } from "./collections";
import { packKeySchema } from "./manifest";
import { MODE_PACKS } from "./mode-packs";

const packs = (...keys: string[]) => keys.map((key) => ({ key }));
const shape = (keys: string[]) =>
	collectionsFor(packs(...keys)).map(({ key, parts }) => [
		key,
		...parts.map((part) => part.key),
	]);

describe("collectionsFor", () => {
	test("lists only parts that are published", () => {
		expect(shape(["core", "maps-ma", "mode-mvm"])).toEqual([
			["mvm", "mode-mvm", "maps-ma"],
		]);
	});

	test("one part alone is no collection", () => {
		expect(shape(["core", "mode-sf2"])).toEqual([]);
		expect(shape(["mode-sf2", "maps-slender"])).toEqual([
			["slender-fortress", "mode-sf2", "maps-slender"],
		]);
	});

	test("nothing published, nothing listed", () => {
		expect(collectionsFor([])).toEqual([]);
	});
});

describe("the collections", () => {
	test("have valid keys, and no key or part twice", () => {
		const keys = CONTENT_COLLECTIONS.map((collection) => collection.key);
		expect(new Set(keys).size).toBe(keys.length);
		for (const { key, parts } of CONTENT_COLLECTIONS) {
			const used = parts.map((part) => part.key);
			expect(new Set(used).size).toBe(used.length);
			for (const name of [key, ...used]) {
				expect(packKeySchema.safeParse(name).success).toBe(true);
			}
		}
	});

	test("have both maps and assets, so one can suggest the other", () => {
		for (const { parts } of CONTENT_COLLECTIONS) {
			expect(new Set(parts.map((part) => part.kind)).size).toBe(2);
		}
	});

	test("do not promise all the maps when a pack leaves some out", () => {
		const partly = new Set(
			MODE_PACKS.filter((pack) => pack.leaveOutMaps?.length).map(
				(pack) => pack.key
			)
		);
		expect(partly.has("maps-slender")).toBe(true);
		const wrong = CONTENT_COLLECTIONS.filter(
			({ description, parts }) =>
				description.includes("all the maps") &&
				parts.some((part) => partly.has(part.key))
		);
		expect(wrong.map((collection) => collection.key)).toEqual([]);
	});
});
