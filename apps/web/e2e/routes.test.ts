/// <reference types="bun" />
// Unit tests for the crawl's route manifest (bun test; not a Playwright spec):
// every page under src/app is visited, including the pages the game API and
// mobile merges added, with the access level the crawl expects.
import { describe, expect, test } from "bun:test";
import type { SeedIds } from "./routes";
import { buildManifest } from "./routes";

const NO_IDS: SeedIds = { people: [], routes: {} };
const manifest = buildManifest(NO_IDS);
const byPattern = new Map(manifest.map((r) => [r.pattern, r]));

describe("route manifest", () => {
	test("each URL pattern appears once (route groups never collide)", () => {
		const seen = new Set<string>();
		const duplicates = manifest
			.map((r) => r.pattern)
			.filter((p) => {
				const dup = seen.has(p);
				seen.add(p);
				return dup;
			});
		expect(duplicates).toEqual([]);
	});

	test("includes the game API staff page as a staff route", () => {
		expect(byPattern.get("/admin/servers/game-api")).toMatchObject({
			access: "staff",
			path: "/admin/servers/game-api",
			unresolved: false,
		});
	});

	test("game-related public pages are crawled without seeded ids", () => {
		for (const pattern of ["/servers"]) {
			expect(byPattern.get(pattern)?.unresolved).toBe(false);
		}
	});
});
