import { describe, expect, test } from "bun:test";

import {
	LEGEND_COUNT,
	LEGEND_POOL_MIN,
	legendPatchSchema,
	legendStatusAt,
	legendsRosterInputSchema,
	legendWakeTimes,
} from "./legends-hunt";

const SEASON_END = new Date("2027-01-01T00:00:00.000Z");

describe("legendWakeTimes", () => {
	test("a launch on 14 Dec 20:00 SGT wakes a legend every two days", () => {
		const wakes = legendWakeTimes(
			new Date("2026-12-14T20:00:00+08:00"),
			SEASON_END
		);
		expect(wakes.map((d) => d.toISOString())).toEqual([
			"2026-12-14T12:00:00.000Z",
			"2026-12-16T12:00:00.000Z",
			"2026-12-18T12:00:00.000Z",
			"2026-12-20T12:00:00.000Z",
			"2026-12-22T12:00:00.000Z",
			"2026-12-24T12:00:00.000Z",
			"2026-12-26T12:00:00.000Z",
		]);
	});

	test("a late launch still wakes all seven before the season ends", () => {
		const wakes = legendWakeTimes(
			new Date("2026-12-24T00:00:00.000Z"),
			SEASON_END
		);
		expect(wakes).toHaveLength(LEGEND_COUNT);
		for (const wake of wakes) {
			expect(wake.getTime()).toBeLessThan(SEASON_END.getTime());
		}
	});
});

describe("legendStatusAt", () => {
	const wakesAt = new Date("2026-12-16T12:00:00.000Z");

	test("asleep, awake, escaped and beaten", () => {
		const at = (iso: string) => new Date(iso);
		expect(
			legendStatusAt(
				{ beatenAt: null, wakesAt },
				SEASON_END,
				at("2026-12-15T00:00:00Z")
			)
		).toBe("asleep");
		expect(
			legendStatusAt(
				{ beatenAt: null, wakesAt },
				SEASON_END,
				at("2026-12-16T12:00:00Z")
			)
		).toBe("awake");
		expect(
			legendStatusAt(
				{ beatenAt: null, wakesAt },
				SEASON_END,
				at("2027-01-01T00:00:00Z")
			)
		).toBe("escaped");
		expect(
			legendStatusAt(
				{ beatenAt: at("2026-12-20T00:00:00Z"), wakesAt },
				SEASON_END,
				at("2027-01-02T00:00:00Z")
			)
		).toBe("beaten");
	});
});

describe("legendPatchSchema", () => {
	test("an empty patch is refused", () => {
		expect(legendPatchSchema.safeParse({}).success).toBe(false);
	});

	test("a patch keeps only the fields it names (no defaults filled in)", () => {
		const parsed = legendPatchSchema.parse({ className: "medic" });
		expect(Object.keys(parsed)).toEqual(["className"]);
	});
});

describe("legendsRosterInputSchema", () => {
	test("takes seven different players and refuses one twice", () => {
		const legend = (slot: number, steamId: string) => ({
			className: null,
			maxHealth: LEGEND_POOL_MIN,
			name: `Example ${slot}`,
			slot,
			steamId,
			team: slot % 2 ? "red" : "blu",
		});
		const legends = Array.from({ length: LEGEND_COUNT }, (_, i) =>
			legend(i + 1, `7656119800000000${i}`)
		);
		const base = { launchAt: "2026-12-14T20:00:00+08:00", legends };
		const ok = legendsRosterInputSchema.safeParse(base);
		const twice = legendsRosterInputSchema.safeParse({
			...base,
			legends: [...legends.slice(0, 6), legend(7, legends[0]?.steamId ?? "")],
		});
		expect(ok.success).toBe(true);
		expect(twice.success).toBe(false);
	});
});
