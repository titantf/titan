// Season leaderboards: the live and frozen boards, per country, my rank, the
// read cache, and the profile card of GET /players/:steamId with private
// profiles. Shared setup in seasons.fixtures.ts.
import { beforeAll, describe, expect, test } from "bun:test";
import type { PlayerSeasonsResponse } from "@hype/contracts/progression";
import type { mongoose } from "@hype/db";
import { xpForLevel } from "@hype/game-contract";
import { Hono } from "hono";

import type { AppEnv } from "../../../lib/http";
import { FREEZE_GRACE_MS, runSeasonRollover } from "./freeze";
import {
	mySeason,
	playerSeasons,
	seasonCountries,
	seasonLeaderboard,
	seasonsOverview,
} from "./leaderboard";
import {
	DEC_2026,
	give,
	makePlayer,
	S1_END,
	setupSeasonsDatabase,
} from "./seasons.fixtures";

setupSeasonsDatabase();

describe("leaderboards", () => {
	test("live top 100 by season XP, per country, and my rank outside the top 100", async () => {
		const players: Awaited<ReturnType<typeof makePlayer>>[] = [];
		for (let i = 0; i < 105; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: deterministic setup
			players.push(await makePlayer({ country: i % 2 ? "SG" : "DE" }));
		}
		for (const [i, p] of players.entries()) {
			// biome-ignore lint/performance/noAwaitInLoops: deterministic setup
			await give(p, 10_000 - i * 10);
		}
		const lb = await seasonLeaderboard(1, null);
		expect(lb?.frozen).toBe(false);
		expect(lb?.items).toHaveLength(100);
		expect(lb?.items[0]).toMatchObject({
			country: { code: "DE", name: "Germany" },
			level: 7,
			rank: 1,
			xp: 10_000,
		});
		expect(lb?.items[0]?.player.steamId).toBe(players[0]?.steamId);
		expect(lb?.items[99]?.rank).toBe(100);

		const sg = await seasonLeaderboard(1, "SG");
		expect(sg?.country).toEqual({ code: "SG", name: "Singapore" });
		expect(sg?.items).toHaveLength(52);
		expect(sg?.items.every((r) => r.country?.code === "SG")).toBe(true);
		expect(sg?.items.map((r) => r.rank).slice(0, 3)).toEqual([1, 2, 3]);

		const last = players.at(-1) as (typeof players)[number];
		const mine = await mySeason(String(last.userId));
		expect(mine.season?.number).toBe(1);
		expect(mine.standing).toMatchObject({
			country: { code: "DE", name: "Germany" },
			countryRank: 53,
			frozen: false,
			rank: 105,
			xp: 10_000 - 104 * 10,
		});

		const countries = await seasonCountries(1);
		expect(countries?.items).toEqual([
			{ code: "DE", name: "Germany", players: 53 },
			{ code: "SG", name: "Singapore", players: 52 },
		]);
		expect(await seasonLeaderboard(9, null)).toBeNull();
	});

	test("ties share the rank on the live board", async () => {
		const a = await makePlayer();
		const b = await makePlayer();
		const c = await makePlayer();
		await give(a, 100);
		await give(b, 100);
		await give(c, 50);
		const lb = await seasonLeaderboard(1, null);
		expect(lb?.items.map((r) => r.rank)).toEqual([1, 1, 3]);
		const mine = await mySeason(String(c.userId));
		expect(mine.standing?.rank).toBe(3);
	});

	test("past seasons read the frozen standings; the profile card lists badges and history", async () => {
		const a = await makePlayer({ country: "DE" });
		const b = await makePlayer({ country: "DE" });
		await give(a, xpForLevel(5));
		await give(b, 500);
		await runSeasonRollover(new Date(S1_END.getTime() + FREEZE_GRACE_MS));
		// XP of the new season does not move the frozen board.
		await give(b, 99_999, DEC_2026);

		const past = await seasonLeaderboard(1, null);
		expect(past?.frozen).toBe(true);
		expect(past?.items.map((r) => [r.player.steamId, r.rank, r.level])).toEqual(
			[
				[a.steamId, 1, 5],
				[b.steamId, 2, 1],
			]
		);
		const pastDe = await seasonLeaderboard(1, "DE");
		expect(pastDe?.items.map((r) => r.rank)).toEqual([1, 2]);

		const mineBefore = await mySeason(String(b.userId), 1);
		expect(mineBefore.standing).toMatchObject({
			frozen: true,
			rank: 2,
			xp: 500,
		});

		const overview = await seasonsOverview();
		expect(overview.current?.number).toBe(2);
		expect(overview.items.map((s) => [s.number, s.status])).toEqual([
			[2, "active"],
			[1, "frozen"],
		]);

		const card = await playerSeasons(a.steamId);
		expect(card.current?.season.number).toBe(2);
		expect(card.current?.standing).toBeNull();
		expect(card.history).toEqual([
			expect.objectContaining({ frozen: true, level: 5, rank: 1, season: 1 }),
		]);
		expect(card.badges.map((x) => x.label).sort()).toEqual([
			"Season 1 level 5",
			"Season 1 top 1",
		]);
		const cardB = await playerSeasons(b.steamId);
		expect(cardB.current?.standing).toMatchObject({ rank: 1, xp: 99_999 });
	});

	test("reads are cached; the freeze clears the season keys", async () => {
		const a = await makePlayer();
		await give(a, 100);
		const first = await seasonLeaderboard(1, null);
		await give(a, 100);
		// Cached: the board still shows 100 XP until the TTL or a freeze.
		expect((await seasonLeaderboard(1, null))?.items[0]?.xp).toBe(
			first?.items[0]?.xp
		);
		await runSeasonRollover(new Date(S1_END.getTime() + FREEZE_GRACE_MS));
		const after = await seasonLeaderboard(1, null);
		expect(after?.frozen).toBe(true);
		expect(after?.items[0]?.xp).toBe(200);
	});
});

describe("private profiles: GET /players/:steamId", () => {
	const PUBLIC_CACHE = "public, max-age=60, stale-while-revalidate=300";
	const NOT_SHARED = "private, no-store";
	let app: Hono<AppEnv>;

	beforeAll(async () => {
		// Imported here, after the file's own connection: lib/http opens the
		// app's database connection on import when there is none.
		const { noStoreByDefault, onError } = await import("../../../lib/http");
		const { seasonsRoutes } = await import(
			"../../../routes/progression/seasons"
		);
		app = new Hono<AppEnv>();
		// The API's default cache policy (app.ts) and the test's viewer.
		app.use(noStoreByDefault);
		app.use(async (c, next) => {
			const id = c.req.header("x-test-user");
			c.set(
				"user",
				id
					? ({
							id,
							role: c.req.header("x-test-role") ?? "user",
						} as unknown as NonNullable<AppEnv["Variables"]["user"]>)
					: null
			);
			await next();
		});
		app.route("/api/progression/seasons", seasonsRoutes);
		app.onError(onError);
	}, 60_000);

	async function card(
		steamId: string,
		viewer?: { role?: string; userId: mongoose.Types.ObjectId }
	) {
		const res = await app.request(
			`/api/progression/seasons/players/${steamId}`,
			{
				headers: viewer
					? {
							"x-test-role": viewer.role ?? "user",
							"x-test-user": String(viewer.userId),
						}
					: {},
			}
		);
		return {
			body: (await res.json()) as PlayerSeasonsResponse,
			cache: res.headers.get("cache-control"),
			status: res.status,
		};
	}

	/** Frozen Season 1 at level 5 and rank 1 (two badges), then 2,500 XP in Season 2. */
	async function veteran(extra: Record<string, unknown> = {}) {
		const p = await makePlayer(extra);
		await give(p, xpForLevel(5));
		await runSeasonRollover(new Date(S1_END.getTime() + FREEZE_GRACE_MS));
		await give(p, 2500, DEC_2026);
		return p;
	}

	const expectFullCard = (body: PlayerSeasonsResponse) => {
		expect(body.current?.season.number).toBe(2);
		expect(body.current?.standing).toMatchObject({
			level: 3,
			rank: 1,
			xp: 2500,
		});
		expect(body.history).toEqual([
			expect.objectContaining({ frozen: true, level: 5, rank: 1, season: 1 }),
		]);
		expect(body.badges.map((b) => b.label).sort()).toEqual([
			"Season 1 level 5",
			"Season 1 top 1",
		]);
	};

	test("a private profile answers everyone else like a player without season data, never publicly cached", async () => {
		const hidden = await veteran({ settings: { privateProfile: true } });
		const newcomer = await makePlayer();
		const other = await makePlayer();
		// The owner reads first: their cached card must not reach anyone else.
		expectFullCard((await card(hidden.steamId, hidden)).body);

		const blank = await card(newcomer.steamId);
		expect(blank.body).toEqual({
			badges: [],
			current: {
				season: expect.objectContaining({ number: 2, status: "active" }),
				standing: null,
			},
			history: [],
		});

		const signedOut = await card(hidden.steamId);
		expect(signedOut.status).toBe(200);
		expect(signedOut.body).toEqual(blank.body);
		expect(signedOut.cache).toBe(NOT_SHARED);

		const stranger = await card(hidden.steamId, other);
		expect(stranger.status).toBe(200);
		expect(stranger.body).toEqual(blank.body);
		expect(stranger.cache).toBe(NOT_SHARED);
	});

	test("a private profile still shows its owner and staff the card, never publicly cached", async () => {
		const hidden = await veteran({ settings: { privateProfile: true } });
		const staff = await makePlayer();

		const own = await card(hidden.steamId, hidden);
		expect(own.status).toBe(200);
		expectFullCard(own.body);
		expect(own.cache).toBe(NOT_SHARED);

		const mod = await card(hidden.steamId, { ...staff, role: "mod" });
		expectFullCard(mod.body);
		expect(mod.cache).toBe(NOT_SHARED);
	});

	test("a public profile (and an unknown player) keeps the public cache for every viewer", async () => {
		const open = await veteran();
		const other = await makePlayer();

		const signedOut = await card(open.steamId);
		expect(signedOut.status).toBe(200);
		expectFullCard(signedOut.body);
		expect(signedOut.cache).toBe(PUBLIC_CACHE);

		const signedIn = await card(open.steamId, other);
		expectFullCard(signedIn.body);
		expect(signedIn.cache).toBe(PUBLIC_CACHE);

		const unknown = await card("76561197960265728");
		expect(unknown.status).toBe(200);
		expect(unknown.body).toMatchObject({ badges: [], history: [] });
		expect(unknown.body.current?.standing).toBeNull();
		expect(unknown.cache).toBe(PUBLIC_CACHE);
	});
});
