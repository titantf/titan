// HTTP checks of /api/climb: sign-in gates, the saved look, a run's start on
// the daily or a fresh tower, the finish replay (accepted, and each refusal:
// unknown, another player's, reused, expired, too fast, longer than the wall
// time, oversized), the best-of logic and the leaderboard rows.
import { beforeEach, describe, expect, test } from "bun:test";

import type {
	ClimbFinishResult,
	ClimbLeaderboard,
	ClimbRunView,
} from "@hype/contracts/climb";
import type { Side } from "@hype/contracts/climb-engine";
import { dailyNumber, makeCourse } from "@hype/contracts/climb-engine";
import {
	ClimbBestModel,
	ClimbLookModel,
	ClimbRunModel,
	mongoose,
} from "@hype/db";
import { Hono } from "hono";

import type { AppEnv } from "../lib/http";
import type { Oid } from "../services/commerce/test-helpers";
import {
	makeUser,
	setupTestDb,
	testDbUrl,
} from "../services/commerce/test-helpers";

// The server modules connect to DATABASE_URL on import.
process.env.DATABASE_URL = testDbUrl("routes");
process.env.JOBS_ENABLED = "false";
const { onError } = await import("../lib/http");
const { climbRoutes } = await import("./climb");

setupTestDb("climb-routes");
beforeEach(async () => {
	await Promise.all([
		ClimbRunModel.deleteMany({}),
		ClimbBestModel.deleteMany({}),
		ClimbLookModel.deleteMany({}),
	]);
});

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
app.route("/api/climb", climbRoutes);
app.onError(onError);

function call(
	method: "GET" | "POST" | "PUT",
	path: string,
	user: Oid | null,
	body?: unknown
) {
	const headers: Record<string, string> = {
		"content-type": "application/json",
	};
	if (user) {
		headers["x-test-user"] = String(user);
	}
	let text: string | undefined;
	if (body !== undefined) {
		text = typeof body === "string" ? body : JSON.stringify(body);
	}
	return app.request(`/api/climb${path}`, {
		body: text,
		headers,
		method,
	});
}

const codeOf = async (res: Response) =>
	(
		(await res.json()) as {
			error: { code: string; details?: unknown; message?: string };
		}
	).error;

/** The right side for each of the first `count` floors of `seed`, `gapMs` apart. */
function climbSteps(seed: number, count: number, gapMs = 250) {
	const course = makeCourse(seed);
	return Array.from({ length: count }, (_, i) => ({
		at: i * gapMs,
		side: (course.at(i + 1).x > course.at(i).x ? 1 : -1) as Side,
	}));
}

async function startRun(user: Oid, body: unknown = { mode: "free" }) {
	const res = await call("POST", "/runs", user, body);
	expect(res.status).toBe(201);
	return (await res.json()) as ClimbRunView;
}

/** Moves a run's start back, as if the climb began `ms` ago. */
async function backdate(runId: string, ms: number) {
	await ClimbRunModel.collection.updateOne(
		{ _id: new mongoose.Types.ObjectId(runId) },
		{ $set: { startedAt: new Date(Date.now() - ms) } }
	);
}

async function climb(
	user: Oid,
	floors: number,
	opts: { cls?: string; mode?: unknown } = {}
) {
	const run = await startRun(user, opts.mode ?? { mode: "free" });
	await backdate(run.id, 120_000);
	const res = await call("POST", `/runs/${run.id}/finish`, user, {
		cls: opts.cls ?? "scout",
		steps: climbSteps(run.seed, floors),
	});
	expect(res.status).toBe(200);
	return { result: (await res.json()) as ClimbFinishResult, run };
}

describe("sign-in", () => {
	test("every write needs a session; the board does not", async () => {
		expect((await call("GET", "/look", null)).status).toBe(401);
		expect(
			(await call("PUT", "/look", null, { cls: "spy", team: "red" })).status
		).toBe(401);
		expect((await call("POST", "/runs", null, { mode: "free" })).status).toBe(
			401
		);
		const id = new mongoose.Types.ObjectId().toHexString();
		expect(
			(
				await call("POST", `/runs/${id}/finish`, null, {
					cls: "spy",
					steps: [],
				})
			).status
		).toBe(401);
		expect((await call("GET", "/leaderboard", null)).status).toBe(200);
	});
});

describe("look", () => {
	test("null until saved, then the saved class and team", async () => {
		const u = await makeUser();
		expect(await (await call("GET", "/look", u)).json()).toEqual({
			look: null,
		});
		const put = await call("PUT", "/look", u, { cls: "heavy", team: "blu" });
		expect(put.status).toBe(200);
		await call("PUT", "/look", u, { cls: "medic", team: "red" });
		expect(await (await call("GET", "/look", u)).json()).toEqual({
			look: { cls: "medic", team: "red" },
		});
		expect(await ClimbLookModel.countDocuments({ userId: u })).toBe(1);
	});

	test("only the nine classes and two teams", async () => {
		const u = await makeUser();
		expect(
			(await call("PUT", "/look", u, { cls: "civilian", team: "red" })).status
		).toBe(400);
		expect(
			(await call("PUT", "/look", u, { cls: "spy", team: "green" })).status
		).toBe(400);
	});
});

describe("start", () => {
	test("a daily run climbs today's tower; other days are closed", async () => {
		const u = await makeUser();
		const today = dailyNumber();
		const a = await startRun(u, { day: today, mode: "daily" });
		const b = await startRun(u, { day: today, mode: "daily" });
		expect(a.day).toBe(today);
		expect(a.seed).toBe(b.seed);
		expect(a.id).not.toBe(b.id);
		const old = await call("POST", "/runs", u, {
			day: today - 2,
			mode: "daily",
		});
		expect(old.status).toBe(409);
		expect((await codeOf(old)).code).toBe("CLIMB_DAY_CLOSED");
		const next = await call("POST", "/runs", u, {
			day: today + 1,
			mode: "daily",
		});
		expect(next.status).toBe(409);
	});

	test("a free run gets a server-made tower", async () => {
		const u = await makeUser();
		const runs = await Promise.all(
			Array.from({ length: 4 }, () => startRun(u))
		);
		expect(runs.every((run) => run.day === null)).toBe(true);
		const seeds = new Set(runs.map((run) => run.seed));
		expect(seeds.size).toBeGreaterThan(1);
	});
});

describe("finish", () => {
	test("the server replays the steps and keeps its own floor", async () => {
		const u = await makeUser();
		const { result, run } = await climb(u, 30, { cls: "pyro" });
		expect(result.floor).toBe(30);
		expect(result.newBest).toBe(true);
		expect(result.allTime).toEqual({ cls: "pyro", floor: 30 });
		expect(result.daily).toBeNull();
		const stored = await ClimbRunModel.findById(run.id).lean();
		expect(stored?.status).toBe("done");
		expect(stored?.floor).toBe(30);
	});

	test("a claimed floor in the body is ignored", async () => {
		const u = await makeUser();
		const run = await startRun(u);
		await backdate(run.id, 60_000);
		const res = await call("POST", `/runs/${run.id}/finish`, u, {
			cls: "scout",
			floor: 999,
			steps: climbSteps(run.seed, 5),
		});
		expect(((await res.json()) as ClimbFinishResult).floor).toBe(5);
	});

	test("unknown, foreign and reused runs are refused", async () => {
		const u = await makeUser();
		const other = await makeUser();
		const unknown = new mongoose.Types.ObjectId().toHexString();
		const missing = await call("POST", `/runs/${unknown}/finish`, u, {
			cls: "scout",
			steps: [],
		});
		expect(missing.status).toBe(404);
		expect((await codeOf(missing)).code).toBe("CLIMB_RUN_NOT_FOUND");

		const run = await startRun(u);
		const body = { cls: "scout", steps: climbSteps(run.seed, 3) };
		const theirs = await call("POST", `/runs/${run.id}/finish`, other, body);
		expect(theirs.status).toBe(403);
		expect((await codeOf(theirs)).code).toBe("CLIMB_RUN_NOT_YOURS");

		expect((await call("POST", `/runs/${run.id}/finish`, u, body)).status).toBe(
			200
		);
		const again = await call("POST", `/runs/${run.id}/finish`, u, body);
		expect(again.status).toBe(409);
		expect((await codeOf(again)).code).toBe("CLIMB_RUN_FINISHED");
	});

	test("two finishes at once count once", async () => {
		const u = await makeUser();
		const run = await startRun(u);
		const body = { cls: "scout", steps: climbSteps(run.seed, 3) };
		const results = await Promise.all(
			Array.from({ length: 4 }, () =>
				call("POST", `/runs/${run.id}/finish`, u, body)
			)
		);
		const statuses = results.map((r) => r.status).sort();
		expect(statuses).toEqual([200, 409, 409, 409]);
	});

	test("steps faster than a person are rejected and close the run", async () => {
		const u = await makeUser();
		const run = await startRun(u);
		const res = await call("POST", `/runs/${run.id}/finish`, u, {
			cls: "scout",
			steps: climbSteps(run.seed, 40, 10),
		});
		expect(res.status).toBe(422);
		expect(await codeOf(res)).toEqual({
			code: "CLIMB_REPLAY_REJECTED",
			details: { reason: "too-fast" },
			message: "These steps could not have been climbed",
		});
		expect((await ClimbRunModel.findById(run.id).lean())?.status).toBe(
			"rejected"
		);
		expect(await ClimbBestModel.countDocuments({})).toBe(0);
	});

	test("a climb longer than the time since start is rejected", async () => {
		const u = await makeUser();
		const run = await startRun(u);
		const res = await call("POST", `/runs/${run.id}/finish`, u, {
			cls: "scout",
			steps: climbSteps(run.seed, 40, 300),
		});
		expect(res.status).toBe(422);
		expect((await codeOf(res)).details).toEqual({ reason: "too-long" });
	});

	test("a run past its time to live is expired", async () => {
		const u = await makeUser();
		const run = await startRun(u);
		await backdate(run.id, 3 * 60 * 60_000);
		const res = await call("POST", `/runs/${run.id}/finish`, u, {
			cls: "scout",
			steps: climbSteps(run.seed, 3),
		});
		expect(res.status).toBe(410);
		expect((await codeOf(res)).code).toBe("CLIMB_RUN_EXPIRED");
	});

	test("too many steps or an oversized body are refused", async () => {
		const u = await makeUser();
		const run = await startRun(u);
		const many = await call("POST", `/runs/${run.id}/finish`, u, {
			cls: "scout",
			steps: Array.from({ length: 4001 }, (_, i) => ({ at: i * 100, side: 1 })),
		});
		expect(many.status).toBe(400);
		const huge = await call(
			"POST",
			`/runs/${run.id}/finish`,
			u,
			JSON.stringify({ cls: "scout", pad: "x".repeat(200 * 1024), steps: [] })
		);
		expect(huge.status).toBe(413);
		expect((await ClimbRunModel.findById(run.id).lean())?.status).toBe("open");
	});
});

describe("bests", () => {
	test("a daily run raises the day's and the all-time best; lower runs do not", async () => {
		const u = await makeUser();
		const today = dailyNumber();
		const daily = { day: today, mode: "daily" };
		const first = await climb(u, 20, { cls: "soldier", mode: daily });
		expect(first.result.daily).toEqual({ cls: "soldier", floor: 20 });
		expect(first.result.allTime).toEqual({ cls: "soldier", floor: 20 });

		const lower = await climb(u, 12, { cls: "spy", mode: daily });
		expect(lower.result.newBest).toBe(false);
		expect(lower.result.daily).toEqual({ cls: "soldier", floor: 20 });

		const tie = await climb(u, 20, { cls: "sniper", mode: daily });
		expect(tie.result.newBest).toBe(false);
		expect(tie.result.daily?.cls).toBe("soldier");

		const free = await climb(u, 35, { cls: "engineer" });
		expect(free.result.daily).toBeNull();
		expect(free.result.allTime).toEqual({ cls: "engineer", floor: 35 });
		expect(
			(await ClimbBestModel.findOne({ day: today, userId: u }).lean())?.floor
		).toBe(20);
	});

	test("a floor 0 run saves no best", async () => {
		const u = await makeUser();
		const { result } = await climb(u, 0);
		expect(result.floor).toBe(0);
		expect(result.allTime).toBeNull();
		expect(await ClimbBestModel.countDocuments({})).toBe(0);
	});
});

describe("leaderboard", () => {
	test("today and all time, best first, with the viewer's own row", async () => {
		const [a, b, c] = [await makeUser(), await makeUser(), await makeUser()];
		const daily = { day: dailyNumber(), mode: "daily" };
		await climb(a, 15, { cls: "demoman", mode: daily });
		await climb(b, 25, { cls: "heavy", mode: daily });
		await climb(c, 40, { cls: "medic" });

		const board = (await (
			await call("GET", "/leaderboard", a)
		).json()) as ClimbLeaderboard;
		expect(board.day).toBe(dailyNumber());
		expect(board.today.rows.map((r) => [r.rank, r.floor, r.cls])).toEqual([
			[1, 25, "heavy"],
			[2, 15, "demoman"],
		]);
		expect(board.allTime.rows.map((r) => r.floor)).toEqual([40, 25, 15]);
		expect(board.today.me?.rank).toBe(2);
		expect(board.allTime.me?.rank).toBe(3);
		const [row] = board.today.rows;
		expect(Object.keys(row?.player ?? {}).sort()).toEqual(
			expect.arrayContaining(["avatar", "name", "nameColor", "steamId"])
		);

		const signedOut = (await (
			await call("GET", "/leaderboard", null)
		).json()) as ClimbLeaderboard;
		expect(signedOut.today.me).toBeNull();
	});

	test("the viewer's rank beyond the top 25", async () => {
		const users = await Promise.all(
			Array.from({ length: 27 }, () => makeUser())
		);
		await ClimbBestModel.insertMany(
			users.map((userId, i) => ({
				cls: "scout",
				day: 0,
				floor: 100 - i,
				reachedAt: new Date(),
				runId: new mongoose.Types.ObjectId(),
				userId,
			}))
		);
		const last = users.at(-1) as Oid;
		const board = (await (
			await call("GET", "/leaderboard", last)
		).json()) as ClimbLeaderboard;
		expect(board.allTime.rows).toHaveLength(25);
		expect(board.allTime.me).toMatchObject({ floor: 74, rank: 27 });
		expect(board.today).toEqual({ me: null, rows: [] });
	});
});
