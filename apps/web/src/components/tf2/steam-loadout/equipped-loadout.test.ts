/// <reference types="bun" />

// The player's equipped items as a builder loadout, how often Steam is asked
// again, and what each way of coming back empty-handed is called.

import { describe, expect, test } from "bun:test";
import { TF_CLASSES } from "@hype/contracts/tf2-creations/common";
import type { EquippedItem, PlayerEquipped } from "@hype/contracts/tf2-steam";

import { ApiError } from "@/lib/api-client";

import { readLoadout, writeLoadout } from "../loadout-link";
import {
	emptyTrouble,
	equippedLoadout,
	fetchEquipped,
	troubleOf,
} from "./equipped-loadout";

const ROCKET_LAUNCHER: EquippedItem = {
	defindex: 18,
	killstreak: 3,
	name: "Rocket Launcher",
	position: "primary",
	quality: 11,
	sheen: 7,
	slot: "primary",
};
const TEAM_CAPTAIN: EquippedItem = {
	defindex: 378,
	name: "The Team Captain",
	paint: 0xb8_38_3b,
	paintBlu: 0x58_85_a2,
	position: "head",
	quality: 5,
	slot: "cosmetic",
	style: 1,
	unusual: 13,
	unusualName: "Burning Flames",
};

function equipped(
	worn: Partial<PlayerEquipped["classes"]> = {},
	rest: Partial<PlayerEquipped> = {}
): PlayerEquipped {
	const none = Object.fromEntries(TF_CLASSES.map((cls) => [cls, []]));
	return {
		classes: { ...none, ...worn } as PlayerEquipped["classes"],
		fetchedAt: "2026-12-23T10:00:00.000Z",
		private: false,
		stale: false,
		steamId: "76561198000000201",
		...rest,
	};
}

const SOLDIER = equipped({ soldier: [ROCKET_LAUNCHER, TEAM_CAPTAIN] });

describe("equipped items in the builder", () => {
	test("a class gets its items with paint, style, effect, killstreak and sheen", () => {
		const loadout = equippedLoadout(SOLDIER, "soldier", "Mine");
		expect(loadout).toEqual({
			cls: "soldier",
			effect: "",
			held: "primary",
			kit: {
				cosmetic1: {
					defindex: 378,
					paint: 0xb8_38_3b,
					style: 1,
					unusual: 13,
				},
				primary: { defindex: 18, killstreak: 3, sheen: 7 },
			},
			name: "Mine",
		});
		// The address keeps all of it.
		expect(readLoadout(writeLoadout(loadout))).toEqual(loadout);
	});

	test("a class with nothing equipped is empty, not the starter kit", () => {
		expect(equippedLoadout(SOLDIER, "spy", "").kit).toEqual({});
	});

	test("private and bare backpacks have nothing to show", () => {
		expect(emptyTrouble(SOLDIER)).toBeNull();
		expect(emptyTrouble(equipped({}, { private: true }))).toBe("private");
		expect(emptyTrouble(equipped())).toBe("nothing-equipped");
	});
});

describe("fetching", () => {
	const tooOften = new ApiError(429, "RATE_LIMITED", "slow down");

	/** Refuses to ask Steam again, and answers `kept` otherwise. */
	const limited = (kept: PlayerEquipped) => (refresh: boolean) =>
		refresh ? Promise.reject(tooOften) : Promise.resolve(kept);

	test("asks Steam again", async () => {
		const asked: boolean[] = [];
		const answer = await fetchEquipped((refresh) => {
			asked.push(refresh);
			return Promise.resolve(SOLDIER);
		});
		expect(answer).toEqual(SOLDIER);
		expect(asked).toEqual([true]);
	});

	test("asked too often, the site's copy will do", async () => {
		expect(await fetchEquipped(limited(SOLDIER))).toEqual(SOLDIER);
	});

	test("asked too often, an old private answer is not repeated as news", async () => {
		const read = fetchEquipped(limited(equipped({}, { private: true })));
		expect(await read.catch(troubleOf)).toBe("asked-too-often");
	});

	test("Steam down is not hidden behind a second read", async () => {
		const down = new ApiError(502, "STEAM_UNAVAILABLE", "x");
		let reads = 0;
		const read = fetchEquipped(() => {
			reads += 1;
			return Promise.reject(down);
		});
		expect(await read.catch(troubleOf)).toBe("steam-down");
		expect(reads).toBe(1);
	});

	test("each failure has its own words", () => {
		const of = (status: number, code: string) =>
			troubleOf(new ApiError(status, code, "x"));
		expect(of(503, "STEAM_RATE_LIMITED")).toBe("steam-busy");
		expect(of(403, "STEAM_ACCOUNT_REQUIRED")).toBe("no-steam-account");
		expect(of(503, "STEAM_NOT_CONFIGURED")).toBe("site-down");
		expect(of(502, "HTTP_502")).toBe("site-down");
		expect(troubleOf(new TypeError("Failed to fetch"))).toBe("offline");
	});
});
