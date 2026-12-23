/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { formatViewerDateTime } from "@/lib/utc";

import { packLine } from "./pack-line";

const UNLOCK = "2026-12-01T03:41:00.000Z";
const EXPIRY = "2026-12-08T00:00:00.000Z";
const pack = { expiresAt: null, unlockAt: UNLOCK, uses: 0, usesRemaining: 0 };

describe("packLine", () => {
	test("dates and uses", () => {
		const full = { ...pack, expiresAt: EXPIRY, uses: 10, usesRemaining: 3 };
		expect(packLine(full)).toBe(
			"Unlocks 1 Dec 2026, 03:41 UTC · expires 8 Dec 2026, 00:00 UTC · 3/10 uses left"
		);
		expect(packLine(pack)).toBe("Unlocks 1 Dec 2026, 03:41 UTC");
	});

	test("dates on the viewer's clock", () => {
		expect(packLine({ ...pack, expiresAt: EXPIRY }, formatViewerDateTime)).toBe(
			`Unlocks ${formatViewerDateTime(UNLOCK)} · expires ${formatViewerDateTime(EXPIRY)}`
		);
	});

	test("an imported pack without an unlock date shows no unlock date", () => {
		const imported = { ...pack, unlockAt: null };
		expect(packLine(imported)).toBe("");
		const expiring = { ...imported, expiresAt: EXPIRY };
		expect(packLine(expiring)).toBe("Expires 8 Dec 2026, 00:00 UTC");
		const limited = { ...imported, uses: 5, usesRemaining: 5 };
		expect(packLine(limited)).toBe("5/5 uses left");
	});
});
