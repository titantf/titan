import { describe, expect, test } from "bun:test";

import { findPublicRead, PUBLIC_READS } from "./public-reads";

describe("PUBLIC_READS", () => {
	test("matches exact paths, ignoring the query", () => {
		expect(findPublicRead("/api/admin/alerts")?.revalidate).toBe(30);
		expect(findPublicRead("/api/stats/worldmap?range=y")?.path).toBe(
			"/api/stats/worldmap"
		);
		expect(findPublicRead("/api/stats/worldmap/x")).toBeUndefined();
		expect(findPublicRead("/api/admin/alerts/global")).toBeUndefined();
	});

	test("every entry has a positive revalidate and a unique path", () => {
		const paths = PUBLIC_READS.map((r) => r.path);
		expect(new Set(paths).size).toBe(paths.length);
		for (const r of PUBLIC_READS) {
			expect(r.revalidate).toBeGreaterThan(0);
		}
	});
});
