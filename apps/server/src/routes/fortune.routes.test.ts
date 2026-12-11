// HTTP checks of /api/fortune: the `fortune` flag hides every route (404,
// nothing written) while off; with it on, sign-in, the Idempotency-Key on
// every move (a replay answers the stored result and spends once), validated
// bodies and params, the rate limit headers, every endpoint's answer against
// its contract schema and every error it can give. The server's clock and
// RNG are real here: pending actions are set up in the database.
import { beforeEach, describe, expect, test } from "bun:test";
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
import { FORTUNE_RULES } from "@hype/contracts/fortune-catalog";
import { IDEMPOTENT_REPLAY_HEADER } from "@hype/contracts/idempotency";
import { FortuneBoardModel, mongoose } from "@hype/db";
import { Hono } from "hono";

import type { AppEnv } from "../lib/http";
import type { Oid } from "../services/commerce/test-helpers";
import { setupTestDb, testDbUrl } from "../services/commerce/test-helpers";
import type { BoardSetup, Player } from "../services/fortune/test-helpers";

// The server modules connect to DATABASE_URL on import.
process.env.DATABASE_URL = testDbUrl("routes");
process.env.JOBS_ENABLED = "false";
const { onError } = await import("../lib/http");
const { fortuneRoutes } = await import("./fortune");
const { clearFlagsCache, setFlag } = await import("../services/core/flags");
const h = await import("../services/fortune/test-helpers");

setupTestDb("fortune-routes");

const app = new Hono<AppEnv>();
app.use(async (c, next) => {
	const id = c.req.header("x-test-user");
	c.set(
		"user",
		id
			? ({ id, role: "user" } as unknown as NonNullable<
					AppEnv["Variables"]["user"]
				>)
			: null
	);
	await next();
});
app.route("/api/fortune", fortuneRoutes);
app.onError(onError);

const admin = new mongoose.Types.ObjectId();

function call(
	method: "GET" | "POST",
	path: string,
	user: Oid | null,
	body?: unknown,
	key: string | null = crypto.randomUUID()
) {
	const headers: Record<string, string> = {
		"content-type": "application/json",
	};
	if (user) {
		headers["x-test-user"] = String(user);
	}
	if (key && method !== "GET") {
		headers["idempotency-key"] = key;
	}
	// The game's own route is /api/fortune, without a trailing slash.
	return app.request(`/api/fortune${path === "/" ? "" : path}`, {
		body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
		headers,
		method,
	});
}

const codeOf = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

async function flag(on: boolean) {
	await setFlag("fortune", on, admin);
	clearFlagsCache();
}

const ago = (ms: number) => new Date(Date.now() - ms);

/** A player the server may pick, on the real clock. */
async function live(fields: BoardSetup = {}) {
	const p = await h.player();
	await h.setBoard(
		p,
		{
			firstSpinAt: ago(3 * h.DAY_MS),
			landmarks: h.built(1, 1, 1, 0, 0),
			lastSpinAt: ago(h.HOUR_MS),
			...fields,
		},
		new Date()
	);
	return p;
}

/** `me` with a pending attack on `target` that started now. */
async function attacking(target: Player) {
	const me = await h.player();
	await h.setBoard(
		me,
		{ pending: h.pendingAttack(target.userId, 1, new Date()) },
		new Date()
	);
	return me;
}

const CRATES = [600, 0, 360, 240];

/** `me` with a pending raid on a target whose pot left their stash already. */
async function raiding() {
	const target = await live({ coins: 10_400 - 1200 });
	const me = await h.player();
	const now = new Date();
	await h.setBoard(
		me,
		{
			pending: {
				bet: 1,
				crates: CRATES,
				expiresAt: new Date(now.getTime() + FORTUNE_RULES.pendingMs),
				id: new mongoose.Types.ObjectId(),
				kind: "raid",
				opened: [],
				startedAt: now,
				stash: 10_000,
				targetId: target.userId,
			},
		},
		now
	);
	return { me, target };
}

const ROUTES = [
	["GET", "/"],
	["POST", "/spin"],
	["POST", "/check-in"],
	["POST", "/build"],
	["POST", "/repair"],
	["POST", "/attack"],
	["POST", "/attack/target"],
	["POST", "/raid/pick"],
	["POST", "/hits/read"],
	["GET", "/leaderboard"],
	["GET", "/players/76561198000000001"],
] as const;

describe("flag off", () => {
	beforeEach(() => flag(false));

	test("every route is a 404 and nothing is written", async () => {
		const p = await h.player();
		for (const [method, path] of ROUTES) {
			for (const user of [p.userId, null]) {
				// biome-ignore lint/performance/noAwaitInLoops: one request at a time (rate limits, readable failures)
				const res = await call(method, path, user, { bet: 1 });
				expect(res.status).toBe(404);
			}
		}
		expect(await FortuneBoardModel.countDocuments({})).toBe(0);
	});
});

describe("flag on", () => {
	beforeEach(async () => {
		await flag(true);
		await h.resetFortune();
	});

	test("signed out is 401 on every route", async () => {
		for (const [method, path] of ROUTES) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time (rate limits, readable failures)
			const res = await call(method, path, null, { bet: 1 });
			expect(res.status).toBe(401);
		}
	});

	test("moves need an Idempotency-Key", async () => {
		const p = await h.player();
		for (const [method, path] of ROUTES) {
			if (method === "POST") {
				// biome-ignore lint/performance/noAwaitInLoops: one request at a time (rate limits, readable failures)
				const res = await call(method, path, p.userId, {}, null);
				expect(res.status).toBe(400);
				expect(await codeOf(res)).toBe("IDEMPOTENCY_KEY_REQUIRED");
			}
		}
	});

	test("bodies and params are validated: only choices", async () => {
		const p = await h.player();
		const bad: [string, unknown][] = [
			["/spin", { bet: 4 }],
			["/spin", { bet: "1" }],
			["/spin", {}],
			["/build", { landmarkId: "Red Fort" }],
			["/repair", { landmarkId: "" }],
			["/attack", { landmarkId: "x".repeat(41) }],
			["/attack/target", { steamId: "not-a-steam-id" }],
			["/raid/pick", { spot: 4 }],
			["/raid/pick", { spot: -1 }],
			["/raid/pick", { spot: 1.5 }],
		];
		for (const [path, body] of bad) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time (rate limits, readable failures)
			const res = await call("POST", path, p.userId, body);
			expect(res.status).toBe(400);
		}
		const param = await call("GET", "/players/abc", p.userId);
		expect(param.status).toBe(400);
		expect(await FortuneBoardModel.countDocuments({})).toBe(0);
	});

	test("an unknown account is a 404", async () => {
		const ghost = new mongoose.Types.ObjectId();
		for (const [method, path, body] of [
			["GET", "/", undefined],
			["POST", "/spin", { bet: 1 }],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time (rate limits, readable failures)
			const res = await call(method, path, ghost, body);
			expect(res.status).toBe(404);
			expect(await codeOf(res)).toBe("PROFILE_NOT_FOUND");
		}
	});
});

describe("endpoints", () => {
	beforeEach(async () => {
		await flag(true);
		await h.resetFortune();
	});

	test("a new player sees a full tank and nothing is written", async () => {
		const p = await h.player();
		const res = await call("GET", "/", p.userId);
		expect(res.status).toBe(200);
		const state = fortuneStateSchema.parse(await res.json());
		expect(state.spins.count).toBe(FORTUNE_RULES.regenCap);
		expect(state.pending).toBeNull();
		expect(await FortuneBoardModel.countDocuments({})).toBe(0);
	});

	test("a replayed spin answers the stored result and spends once", async () => {
		const p = await h.player();
		const key = crypto.randomUUID();
		const first = await call("POST", "/spin", p.userId, { bet: 2 }, key);
		expect(first.status).toBe(200);
		expect(first.headers.get("x-ratelimit-limit")).toBe("120");
		const body = fortuneSpinResultSchema.parse(await first.json());
		expect(body.bet).toBe(2);
		const before = await h.boardOf(p.userId);
		const replay = await call("POST", "/spin", p.userId, { bet: 2 }, key);
		expect(replay.status).toBe(200);
		expect(replay.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect(await replay.json()).toEqual(body);
		const after = await h.boardOf(p.userId);
		expect(after?.v).toBe(before?.v);
		expect(after?.spins).toBe(before?.spins);
	});

	test("spin refusals", async () => {
		const empty = await h.player();
		await h.setBoard(empty, { spins: 0, spinsAt: new Date() }, new Date());
		const none = await call("POST", "/spin", empty.userId, { bet: 1 });
		expect(none.status).toBe(409);
		expect(await codeOf(none)).toBe("NO_SPINS");
		const me = await attacking(await live());
		const busy = await call("POST", "/spin", me.userId, { bet: 1 });
		expect(busy.status).toBe(409);
		expect(await codeOf(busy)).toBe("PENDING_ACTION");
	});

	test("check-in once per day", async () => {
		const p = await h.player();
		const res = await call("POST", "/check-in", p.userId);
		expect(res.status).toBe(200);
		const body = fortuneCheckInResultSchema.parse(await res.json());
		expect(body.spins).toBe(FORTUNE_RULES.checkInSpins);
		const again = await call("POST", "/check-in", p.userId);
		expect(again.status).toBe(409);
		expect(await codeOf(again)).toBe("ALREADY_CHECKED_IN");
	});

	test("build and repair, and their refusals", async () => {
		const p = await h.player();
		await h.setBoard(
			p,
			{
				coins: 1000,
				landmarks: [{ damaged: true, stage: 1 }, ...h.built(0, 3, 0, 0)],
			},
			new Date()
		);
		const refused: [string, string, number, string][] = [
			["/build", "red-fort", 409, "LANDMARK_DAMAGED"],
			["/build", "blu-fort", 409, "LANDMARK_FINISHED"],
			["/build", "rocket", 404, "LANDMARK_NOT_FOUND"],
			["/repair", "sewers", 409, "LANDMARK_NOT_DAMAGED"],
			["/repair", "rocket", 404, "LANDMARK_NOT_FOUND"],
		];
		for (const [path, landmarkId, status, code] of refused) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time (rate limits, readable failures)
			const res = await call("POST", path, p.userId, { landmarkId });
			expect([path, landmarkId, res.status]).toEqual([
				path,
				landmarkId,
				status,
			]);
			expect(await codeOf(res)).toBe(code);
		}
		const repaired = await call("POST", "/repair", p.userId, {
			landmarkId: "red-fort",
		});
		expect(repaired.status).toBe(200);
		const fixed = fortuneBuildResultSchema.parse(await repaired.json());
		expect(fixed.stage).toBe(1);
		const built = await call("POST", "/build", p.userId, {
			landmarkId: "sewers",
		});
		expect(built.status).toBe(200);
		expect(fortuneBuildResultSchema.parse(await built.json()).stage).toBe(1);
		await h.setBoard(p, { coins: 0 }, new Date());
		const poor = await call("POST", "/build", p.userId, {
			landmarkId: "sewers",
		});
		expect(poor.status).toBe(409);
		expect(await codeOf(poor)).toBe("NO_COINS");
	});

	test("attack: refusals, then it lands with only a card of the target", async () => {
		const target = await live();
		const idle = await h.player();
		const none = await call("POST", "/attack", idle.userId, {
			landmarkId: "red-fort",
		});
		expect(none.status).toBe(409);
		expect(await codeOf(none)).toBe("NO_PENDING_ATTACK");
		const me = await attacking(target);
		for (const [landmarkId, status, code] of [
			["intel-room", 409, "NOT_ATTACKABLE"],
			["rocket", 404, "LANDMARK_NOT_FOUND"],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time (rate limits, readable failures)
			const res = await call("POST", "/attack", me.userId, { landmarkId });
			expect(res.status).toBe(status);
			expect(await codeOf(res)).toBe(code);
		}
		const res = await call("POST", "/attack", me.userId, {
			landmarkId: "red-fort",
		});
		expect(res.status).toBe(200);
		const raw = await res.json();
		const body = fortuneAttackResultSchema.parse(raw);
		expect(body.target.steamId).toBe(target.steamId);
		expect(Object.keys(body.target).sort()).toEqual([
			"avatarUrl",
			"level",
			"name",
			"steamId",
		]);
		expect(JSON.stringify(raw)).not.toContain(target.id);
		expect(await h.hitsOn(target.userId)).toHaveLength(1);
	});

	test("switching the attack's target, and every refusal", async () => {
		const target = await live();
		const me = await attacking(target);
		const now = new Date();
		const friend = await live();
		await h.befriend(me.userId, friend.userId, 5, now);
		const fresh = await live({ firstSpinAt: ago(h.HOUR_MS) });
		await h.befriend(me.userId, fresh.userId, 5, now);
		const stranger = await live();
		const noBoard = await h.player();
		for (const [steamId, status, code] of [
			[me.steamId, 400, "CANNOT_TARGET_SELF"],
			[noBoard.steamId, 404, "PLAYER_NOT_FOUND"],
			[stranger.steamId, 403, "TARGET_NOT_ALLOWED"],
			[fresh.steamId, 409, "TARGET_PROTECTED"],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time (rate limits, readable failures)
			const res = await call("POST", "/attack/target", me.userId, { steamId });
			expect([code, res.status]).toEqual([code, status]);
			expect(await codeOf(res)).toBe(code);
		}
		const res = await call("POST", "/attack/target", me.userId, {
			steamId: friend.steamId,
		});
		expect(res.status).toBe(200);
		const body = fortuneAttackTargetResultSchema.parse(await res.json());
		expect(body.pending.target.steamId).toBe(friend.steamId);
		const idle = await h.player();
		const none = await call("POST", "/attack/target", idle.userId, {
			steamId: friend.steamId,
		});
		expect(none.status).toBe(409);
		expect(await codeOf(none)).toBe("NO_PENDING_ATTACK");
	});

	test("raid picks: refusals, three picks, the rest goes back", async () => {
		const idle = await h.player();
		const none = await call("POST", "/raid/pick", idle.userId, { spot: 0 });
		expect(none.status).toBe(409);
		expect(await codeOf(none)).toBe("NO_PENDING_RAID");
		const { me, target } = await raiding();
		const first = await call("POST", "/raid/pick", me.userId, { spot: 0 });
		expect(first.status).toBe(200);
		const opened = fortuneRaidPickResultSchema.parse(await first.json());
		expect(opened).toMatchObject({ coins: 600, done: false, revealed: null });
		const twice = await call("POST", "/raid/pick", me.userId, { spot: 0 });
		expect(twice.status).toBe(409);
		expect(await codeOf(twice)).toBe("CRATE_OPENED");
		await call("POST", "/raid/pick", me.userId, { spot: 1 });
		const last = await call("POST", "/raid/pick", me.userId, { spot: 3 });
		const done = fortuneRaidPickResultSchema.parse(await last.json());
		expect(done).toMatchObject({ done: true, picksLeft: 0, totalCoins: 840 });
		expect(done.revealed).toHaveLength(4);
		// The pot was 1200: the 360 not opened goes back.
		expect((await h.boardOf(target.userId))?.coins).toBe(10_400 - 840);
	});

	test("hits log, leaderboard and another player's map", async () => {
		const target = await live();
		const me = await attacking(target);
		await call("POST", "/attack", me.userId, { landmarkId: "red-fort" });
		const read = await call("POST", "/hits/read", target.userId);
		expect(read.status).toBe(200);
		const { state } = fortuneHitsReadResultSchema.parse(await read.json());
		expect(state.hits.unread).toBe(0);
		expect(state.hits.items[0]?.by.steamId).toBe(me.steamId);

		const board = await call("GET", "/leaderboard", me.userId);
		expect(board.status).toBe(200);
		expect(board.headers.get("x-ratelimit-limit")).toBe("60");
		const top = fortuneLeaderboardSchema.parse(await board.json());
		expect(top.rows.map((r) => r.player.steamId)).toContain(target.steamId);

		const view = await call("GET", `/players/${target.steamId}`, me.userId);
		expect(view.status).toBe(200);
		const map = fortunePlayerViewSchema.parse(await view.json());
		expect(map.player.steamId).toBe(target.steamId);
		const ghost = await h.player();
		const missing = await call("GET", `/players/${ghost.steamId}`, me.userId);
		expect(missing.status).toBe(404);
		expect(await codeOf(missing)).toBe("PLAYER_NOT_FOUND");
	});
});
