// The two clocks of a server boost (titantf/titan#429).
import { describe, expect, test } from "bun:test";

import { serverBoostSlotSchema, setServerBoostSchema } from "./server-boosts";
import {
	boostFreeAt,
	boostXpEndsAt,
	nextServerBoostLevel,
	SERVER_BOOST_LEVELS,
	serverBoostLevel,
	serverBoostMode,
	serverBoostPerks,
	serverBoostPerksNow,
	serverBoostXpPct,
} from "./server-boosts-rules";

const HOUR = 3_600_000;
const NOW = new Date("2027-01-10T12:00:00.000Z");
const ago = (hours: number) => new Date(NOW.getTime() - hours * HOUR);

describe("boostXpEndsAt", () => {
	test("48 hours from the newest boost; more boosts do not make it longer", () => {
		expect(boostXpEndsAt([ago(40)], NOW)).toEqual(
			new Date(NOW.getTime() + 8 * HOUR)
		);
		expect(boostXpEndsAt([ago(40), ago(1), ago(30)], NOW)).toEqual(
			new Date(NOW.getTime() + 47 * HOUR)
		);
	});

	test("none without a boost, after 48 hours or before it was placed", () => {
		expect(boostXpEndsAt([], NOW)).toBeNull();
		expect(boostXpEndsAt([ago(48), ago(500)], NOW)).toBeNull();
		expect(boostXpEndsAt([ago(-1)], NOW)).toBeNull();
	});
});

describe("levels (#6311)", () => {
	test("1, 4 and 8 boosts, and what is missing for the next one", () => {
		const levels = [0, 1, 3, 4, 7, 8, 40].map(serverBoostLevel);
		expect(levels).toEqual([0, 1, 1, 2, 2, 3, 3]);
		expect(nextServerBoostLevel(0)).toEqual({ level: 1, missing: 1 });
		expect(nextServerBoostLevel(1)).toEqual({ level: 2, missing: 3 });
		expect(nextServerBoostLevel(7)).toEqual({ level: 3, missing: 1 });
		expect(nextServerBoostLevel(8)).toBeNull();
	});

	test("the mode goes by the idle tag, then the map", () => {
		expect(serverBoostMode("tfdb_spacebox", ["Idle"])).toBe("idle");
		expect(serverBoostMode("cp_orange", ["sandbox"])).toBe("idle");
		expect(serverBoostMode("TFDB_spacebox", ["fun"])).toBe("dodgeball");
		expect(serverBoostMode("mvm_mannworks", [])).toBe("play");
	});

	test("extra XP grows with the level, and more where nothing drops", () => {
		const pct = ([0, 1, 2, 3] as const).map((level) =>
			serverBoostXpPct(level, "play")
		);
		expect(pct).toEqual([0, 20, 25, 30]);
		expect(serverBoostXpPct(3, "idle")).toBe(30);
		expect(serverBoostXpPct(2, "dodgeball")).toBe(25);
		expect(serverBoostXpPct(3, "dodgeball")).toBe(35);
	});

	test("a perk that does nothing in a mode is never named there", () => {
		const text = (mode: "dodgeball" | "idle" | "play") =>
			serverBoostPerksNow(3, mode).join("\n");
		expect(text("play")).toContain("supply drop");
		expect(text("idle")).not.toContain("supply drop");
		expect(text("idle")).toContain("farm time");
		expect(text("dodgeball")).not.toContain("supply drop");
		expect(text("dodgeball")).toContain("+35% XP");
	});

	test("a level has the perks of the ones below, and one line of XP", () => {
		expect(serverBoostPerksNow(0)).toEqual([]);
		for (const { level } of SERVER_BOOST_LEVELS) {
			const now = serverBoostPerksNow(level);
			expect(now.filter((perk) => perk.includes("% XP"))).toHaveLength(1);
			expect(new Set(now).size).toBe(now.length);
			for (const perk of serverBoostPerks(level)) {
				expect(now).toContain(perk);
			}
		}
	});
});

test("a boost can be placed again 7 days after it was placed", () => {
	expect(boostFreeAt(NOW).toISOString()).toBe("2027-01-17T12:00:00.000Z");
});

test("a member has slots 1 and 2, and a server or none", () => {
	expect(serverBoostSlotSchema.parse({ slot: "2" })).toEqual({ slot: 2 });
	for (const slot of ["0", "3", "1.5", "x"]) {
		expect(serverBoostSlotSchema.safeParse({ slot }).success).toBe(false);
	}
	expect(setServerBoostSchema.safeParse({ serverId: null }).success).toBe(true);
	expect(setServerBoostSchema.safeParse({}).success).toBe(false);
	expect(setServerBoostSchema.safeParse({ serverId: "x" }).success).toBe(false);
});
