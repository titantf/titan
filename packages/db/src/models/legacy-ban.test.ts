// The legacy `ban` table imports every row as a Ban document with the
// derived `permanent` / `expiresAt` fields getActiveBan reads.
import { describe, expect, test } from "bun:test";

import { coreLegacyTableMap, legacyBanTransform } from "./core";

describe("legacy ban import", () => {
	test("the ban mapping derives permanent / expiresAt", () => {
		const mapping = coreLegacyTableMap.ban as { transform?: unknown };
		expect(mapping.transform).toBe(legacyBanTransform);
		const createdAt = new Date("2020-01-01T00:00:00Z");
		const timed = legacyBanTransform({
			createdAt,
			legacyId: 42,
			lengthSeconds: 3600,
			reason: "cheating",
			steamId: "76561198000000001",
		});
		expect(timed.permanent).toBe(false);
		expect(timed.expiresAt).toEqual(new Date("2020-01-01T01:00:00Z"));
		expect(timed.legacyId).toBe(42);
		const permanent = legacyBanTransform({
			createdAt,
			lengthSeconds: 0,
			reason: null,
		});
		expect(permanent.permanent).toBe(true);
		expect(permanent.expiresAt).toBeUndefined();
		expect(permanent.reason).toBe("");
	});
});
