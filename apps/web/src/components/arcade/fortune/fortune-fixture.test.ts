/// <reference types="bun" />

// The fixture answers the exact shapes of the API (every answer passes the
// response schema with no key added or missing), refuses moves with the
// API's error codes, and can only be switched on in a development build.
import { afterEach, describe, expect, test } from "bun:test";
import { FARM_RULES } from "@hype/contracts/farm-catalog";
import type { FortuneBuildResult } from "@hype/contracts/fortune";
import {
	fortuneAttackResultSchema,
	fortuneAttackTargetResultSchema,
	fortuneBuildResultSchema,
	fortuneCheckInResultSchema,
	fortuneHitsReadResultSchema,
	fortuneLeaderboardSchema,
	fortunePlayerViewSchema,
	fortuneRaidPickResultSchema,
	fortuneSpinResultSchema,
	fortuneStateSchema,
} from "@hype/contracts/fortune";
import { FORTUNE_ERRORS } from "@hype/contracts/fortune-errors";
import type { z } from "zod";
import { ApiError } from "@/lib/api-client";
import { fortuneFixtureOn } from "./fortune-api";
import { fixtureApi } from "./fortune-fixture";

/** Passes the schema and carries no key the schema does not know. */
function exact<S extends z.ZodType>(schema: S, answer: unknown): z.infer<S> {
	const parsed = schema.parse(answer);
	expect(parsed).toEqual(answer as z.infer<S>);
	return parsed;
}

async function codeOf(run: () => Promise<unknown>): Promise<string> {
	try {
		await run();
	} catch (error) {
		if (error instanceof ApiError) {
			const known = FORTUNE_ERRORS[error.code as keyof typeof FORTUNE_ERRORS];
			if (known) {
				expect(error.status).toBe(known.status);
				expect(error.message).toBe(known.message);
			}
			return error.code;
		}
		throw error;
	}
	return "no error";
}

let game = 0;
/** A fresh fixture game (one per query string). */
function fresh(query: string) {
	game += 1;
	return fixtureApi(`?fixture=1&${query}&game=${game}`);
}

/** NODE_ENV is typed read-only; the tests set it through this view. */
const env = process.env as Record<string, string | undefined>;
const { NODE_ENV } = env;
afterEach(() => {
	env.NODE_ENV = NODE_ENV;
});

describe("the switch", () => {
	test("is on only for ?fixture=1 in a development build", () => {
		env.NODE_ENV = "development";
		expect(fortuneFixtureOn("?fixture=1")).toBe(true);
		expect(fortuneFixtureOn("?fixture=0")).toBe(false);
		expect(fortuneFixtureOn("")).toBe(false);
		for (const mode of ["production", "test"]) {
			env.NODE_ENV = mode;
			expect(fortuneFixtureOn("?fixture=1")).toBe(false);
		}
	});
});

describe("the fixture's answers", () => {
	test("state, leaderboard and a player's map", async () => {
		const api = fresh("coins=1234&map=2");
		const state = exact(fortuneStateSchema, await api.state());
		expect(state.coins).toBe(1234);
		expect(state.map.mapId).toBe("granary");
		expect(state.level).toBe(3);
		expect(state.hits.items).toHaveLength(2);
		expect(state.hits.unread).toBe(2);
		expect(state.pending).toBeNull();
		const board = exact(fortuneLeaderboardSchema, await api.leaderboard());
		expect(board.rows.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5]);
		expect(board.me?.stars).toBe(state.stars);
		const rival = board.rows.find((r) => r.player.name === "Fixture Medic");
		const view = exact(
			fortunePlayerViewSchema,
			await api.player(rival?.player.steamId ?? "")
		);
		expect(view.map.mapId).toBe("badwater");
		expect(await codeOf(() => api.player("76561198000000001"))).toBe(
			"PLAYER_NOT_FOUND"
		);
	});

	test("check-in and the hit log", async () => {
		const api = fresh("line=none");
		await api.spin(5);
		const checked = exact(fortuneCheckInResultSchema, await api.checkIn());
		expect(checked.spins).toBe(15);
		expect(checked.state.spins.count).toBe(50);
		expect(checked.state.checkIn.done).toBe(true);
		expect(await codeOf(() => api.checkIn())).toBe("ALREADY_CHECKED_IN");
		const read = exact(fortuneHitsReadResultSchema, await api.readHits());
		expect(read.state.hits.unread).toBe(0);
		expect(read.state.hits.items).toHaveLength(2);
	});

	test("every line of a spin", async () => {
		for (const line of ["none", "coins", "jackpot", "spins", "shield"]) {
			const api = fresh(`line=${line}`);
			// biome-ignore lint/performance/noAwaitInLoops: one game per line, in order
			const spin = exact(fortuneSpinResultSchema, await api.spin(2));
			expect(spin.bet).toBe(2);
			expect(spin.state.spins.count).toBeGreaterThanOrEqual(38);
			expect(spin.state.pending).toBeNull();
		}
		const lit = exact(
			fortuneSpinResultSchema,
			await fresh("line=jackpot").spin(1)
		);
		expect(lit.paylines).toEqual([0, 1, 2]);
		const api = fresh("line=none"); // a random line can leave an attack pending
		const spin = exact(fortuneSpinResultSchema, await api.spin(1));
		const again = exact(fortuneSpinResultSchema, await api.spin(1));
		expect(again.spinId).not.toBe(spin.spinId);
		expect(spin.state.spins.count).toBeGreaterThanOrEqual(39);
		expect(await codeOf(() => api.spin(4))).toBe("VALIDATION_ERROR");
	});

	test("build, repair and their refusals", async () => {
		const api = fresh("coins=250");
		const built = exact(fortuneBuildResultSchema, await api.build("red-fort"));
		expect(built).toMatchObject({
			landmarkId: "red-fort",
			mapComplete: false,
			nextMapId: null,
			reward: null,
			spentCoins: 200,
			stage: 1,
			stageBefore: 0,
		});
		expect(built.state.coins).toBe(50);
		expect(built.state.stars).toBe(1);
		expect(await codeOf(() => api.build("red-fort"))).toBe("NO_COINS");
		expect(await codeOf(() => api.build("red-yard"))).toBe(
			"LANDMARK_NOT_FOUND"
		);
		expect(await codeOf(() => api.repair("red-fort"))).toBe(
			"LANDMARK_NOT_DAMAGED"
		);
	});

	/** Builds every stage of the first map, returning the last answer. */
	async function finishFirstMap(query: string) {
		const api = fresh(query);
		const steps = [
			...["red-fort", "red-fort", "red-fort"],
			...["sewers", "sewers", "sewers"],
			...["bridge", "bridge", "bridge"],
			...["intel-room", "intel-room", "intel-room"],
			...["blu-fort", "blu-fort", "blu-fort"],
		];
		let last: FortuneBuildResult | undefined;
		for (const id of steps) {
			// biome-ignore lint/performance/noAwaitInLoops: each stage builds on the last
			last = await api.build(id);
		}
		return exact(fortuneBuildResultSchema, last);
	}

	test("finishing a map pays credits and XP and opens the next", async () => {
		const done = await finishFirstMap("coins=99999");
		expect(done.mapComplete).toBe(true);
		expect(done.reward).toEqual({ cappedCents: 0, creditsCents: 500, xp: 300 });
		expect(done.state.week.paidCents).toBe(500);
		expect(done.nextMapId).toBe("well");
		expect(done.state.map.mapId).toBe("well");
		expect(done.state.level).toBe(2);
		expect(done.state.stars).toBe(15);
	});

	test("the map's credits stop at the weekly cap shared with the farm", async () => {
		const cap = FARM_RULES.weeklyCapCents;
		const done = await finishFirstMap(`coins=99999&paid=${cap - 200}`);
		expect(done.reward).toEqual({
			cappedCents: 300,
			creditsCents: 200,
			xp: 300,
		});
		expect(done.state.week).toMatchObject({ capCents: cap, paidCents: cap });
	});
});

describe("the fixture's attack and raid", () => {
	test("an attack blocks the next spin, can switch to a friend and hits once", async () => {
		const api = fresh("line=attack");
		expect(await codeOf(() => api.attack("rocket"))).toBe("NO_PENDING_ATTACK");
		const spin = exact(fortuneSpinResultSchema, await api.spin(2));
		expect(spin.outcome).toEqual({ kind: "attack" });
		expect(spin.reels).toEqual(["rocket", "rocket", "rocket"]);
		const { pending } = spin.state;
		if (pending?.kind !== "attack") {
			throw new Error("no pending attack");
		}
		expect(pending.expiresInSeconds).toBe(1800);
		expect(pending.canSwitch.length).toBeGreaterThan(0);
		expect(await codeOf(() => api.spin(1))).toBe("PENDING_ACTION");
		expect(await codeOf(() => api.raidPick(0))).toBe("NO_PENDING_RAID");
		expect(await codeOf(() => api.attackTarget("76561199999999994"))).toBe(
			"TARGET_NOT_ALLOWED"
		);
		expect(await codeOf(() => api.attackTarget("76561199999999990"))).toBe(
			"CANNOT_TARGET_SELF"
		);
		const friend = pending.canSwitch.find((p) => p.name === "Fixture Engineer");
		const switched = exact(
			fortuneAttackTargetResultSchema,
			await api.attackTarget(friend?.steamId ?? "")
		);
		expect(switched.pending.target.name).toBe("Fixture Engineer");
		expect(switched.pending.bet).toBe(2);
		expect(switched.state.pending).toEqual(switched.pending);
		expect(await codeOf(() => api.attack("intel-room"))).toBe("NOT_ATTACKABLE");
		const hit = exact(fortuneAttackResultSchema, await api.attack("red-fort"));
		expect(hit).toMatchObject({
			blocked: false,
			coinsWon: 1600,
			damagedAfter: true,
			landmarkId: "red-fort",
			shieldsLeft: null,
			stageAfter: 2,
		});
		expect(hit.state.pending).toBeNull();
		expect(hit.state.coins).toBe(5000 + 1600);
		expect(await codeOf(() => api.attack("red-fort"))).toBe(
			"NO_PENDING_ATTACK"
		);
	});

	test("a raid opens three of four crates that were fixed before the first pick", async () => {
		const api = fresh("line=raid");
		const spin = exact(fortuneSpinResultSchema, await api.spin(1));
		expect(spin.outcome).toEqual({ kind: "raid" });
		const { pending } = spin.state;
		if (pending?.kind !== "raid") {
			throw new Error("no pending raid");
		}
		expect(pending).toMatchObject({ opened: [], picks: 3, spots: 4 });
		expect(pending.stashCoins).toBeGreaterThan(0);
		expect(await codeOf(() => api.attack("red-fort"))).toBe(
			"NO_PENDING_ATTACK"
		);
		const first = exact(fortuneRaidPickResultSchema, await api.raidPick(1));
		expect(first).toMatchObject({ done: false, picksLeft: 2, revealed: null });
		expect(await codeOf(() => api.raidPick(1))).toBe("CRATE_OPENED");
		const resumed = exact(fortuneStateSchema, await api.state());
		expect(resumed.pending).toMatchObject({
			kind: "raid",
			opened: [{ coins: first.coins, spot: 1 }],
		});
		const second = await api.raidPick(0);
		const third = exact(fortuneRaidPickResultSchema, await api.raidPick(3));
		expect(third.done).toBe(true);
		expect(third.picksLeft).toBe(0);
		expect(third.totalCoins).toBe(first.coins + second.coins + third.coins);
		expect(third.revealed).toHaveLength(4);
		expect(third.revealed?.[1]?.coins).toBe(first.coins);
		expect(third.revealed?.[3]?.coins).toBe(third.coins);
		expect(third.state.pending).toBeNull();
		expect(third.state.coins).toBe(5000 + third.totalCoins);
		expect(await codeOf(() => api.raidPick(2))).toBe("NO_PENDING_RAID");
	});
});
