import { describe, expect, test } from "bun:test";

import type { Place } from "./browser-model";
import { globeCenter, placePins } from "./server-globe-model";

const place = (
	code: string,
	players: number,
	ms: number | null,
	lng = 0
): Place => ({
	code,
	location: { anchor: "right", label: code, lat: 10, lng },
	ping:
		ms === null
			? { state: "measuring" }
			: {
					at: 0,
					grade: "good",
					jitter: 0,
					ms,
					refreshing: false,
					state: "ok",
				},
	players,
	servers: 2,
	slots: 48,
});

describe("placePins", () => {
	test("busy places beat and grow; empty ones are small idle dots", () => {
		const [busy, empty] = placePins([
			place("SG", 20, null),
			place("FR", 0, null),
		]);
		expect(busy?.tone).toBe("live");
		expect(busy?.size).toBe(1);
		expect(empty?.tone).toBe("idle");
		expect(empty?.size).toBe(0.15);
		expect(empty?.note).toBeUndefined();
	});

	test("the note is your ping once measured, else the players", () => {
		const [timed, untimed] = placePins([
			place("SG", 5, 38),
			place("DE", 7, null),
		]);
		expect(timed?.note).toBe("38 ms");
		expect(timed?.label).toContain("38 ms from you");
		expect(untimed?.note).toBe("7");
	});
});

describe("globeCenter", () => {
	test("faces the place nearest you", () => {
		expect(
			globeCenter([place("FR", 30, 180, 2), place("SG", 1, 12, 103)])
		).toEqual([103, 10]);
	});

	test("with no ping yet, faces the busiest; with nothing, Asia", () => {
		expect(
			globeCenter([place("FR", 30, null, 2), place("SG", 1, null, 103)])
		).toEqual([2, 10]);
		expect(globeCenter([])).toEqual([100, 15]);
	});
});
