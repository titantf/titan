/// <reference types="bun" />
// HTTP-level checks of the advent calendar's player routes: the state of
// every door for a viewer, that what a shut door holds never leaves the
// server, the open route's guards (sign-in, Idempotency-Key, validation), an
// exact replay, a second key and six requests at once paying once, and that
// no route buys, skips or gifts a door.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import type { AdventOpenResult, AdventState } from "@hype/contracts/advent";
import { IDEMPOTENT_REPLAY_HEADER } from "@hype/contracts/idempotency";
import { AdventCalendarModel, mongoose } from "@hype/db";
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import { utcDayKey } from "../../services/advent/rules";
import type { AdventViewerRef } from "../../services/advent/state";
import {
	holdings,
	makeCalendarAroundNow,
	makeItem,
	makePlayer,
	setPlayed,
} from "../../services/advent/testing";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

// The server modules read DATABASE_URL on import.
process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
const { onError } = await import("../../lib/http");
const { adventRoutes } = await import("../advent");

setDefaultTimeout(60_000);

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
app.route("/api/advent", adventRoutes);
app.onError(onError);

function send(
	method: "GET" | "POST",
	path: string,
	viewer: AdventViewerRef | null,
	{ key = crypto.randomUUID() }: { key?: string | null } = {}
) {
	const headers: Record<string, string> = {
		"content-type": "application/json",
	};
	if (viewer) {
		headers["x-test-user"] = viewer.userId;
	}
	if (key && method !== "GET") {
		headers["idempotency-key"] = key;
	}
	return app.request(`/api/advent${path}`, {
		body: method === "GET" ? undefined : "{}",
		headers,
		method,
	});
}

const codeOf = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

const SECRET_ITEM = "Secret Sleigh Bell";
let secretItemId = "";
const today = () => utcDayKey(new Date());
const playToday = (viewer: AdventViewerRef, minutes: number) =>
	setPlayed(viewer.steamId, today(), minutes * 60);

/** Door `day` out of a state (throws when the calendar is missing). */
function doorOf(state: AdventState, day: number) {
	const door = state.calendar?.doors.find((d) => d.day === day);
	if (!door) {
		throw new Error(`no door ${day}`);
	}
	return door;
}

/** Nothing a shut door holds may be in the body: not its parts, not its line. */
function expectNoSecrets(text: string, openedDays: number[] = []) {
	expect(text).not.toContain(SECRET_ITEM);
	expect(text).not.toContain(secretItemId);
	for (let day = 1; day <= 25; day += 1) {
		if (!openedDays.includes(day)) {
			expect(text).not.toContain(`Flavour of door ${day}"`);
		}
	}
	if (openedDays.length === 0) {
		expect(text).not.toContain('"kind"');
	}
}

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await resetTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

// Today is door 12; the calendar went live 4 days ago, so doors 1 to 7 are
// snowed in, 8 to 11 are past, 13 to 25 are still to come.
beforeEach(async () => {
	const item = await makeItem(SECRET_ITEM);
	secretItemId = String(item._id);
	await makeCalendarAroundNow({
		liveDaysAgo: 4,
		rewards: {
			9: [{ amount: 43_211, kind: "credits" }],
			12: [{ amount: 1500, kind: "credits" }],
			13: [{ amount: 77, kind: "gems" }],
			14: [{ itemId: item._id, kind: "item", quantity: 2 }],
		},
		todayDoor: 12,
	});
});

describe("GET /api/advent", () => {
	test("signed out: the calendar with locked doors and no reward at all", async () => {
		const res = await send("GET", "", null);
		expect(res.status).toBe(200);
		const text = await res.text();
		const state = JSON.parse(text) as AdventState;
		expect(state.viewer).toBeNull();
		expect(state.calendar?.phase).toBe("open");
		expect(state.calendar?.today).toBe(12);
		expect(state.calendar?.doors).toHaveLength(25);
		expect(state.calendar?.snow).toMatchObject({ doors: 7, open: true });
		expect(doorOf(state, 1).state).toBe("snowed");
		expect(doorOf(state, 7).state).toBe("snowed");
		expect(doorOf(state, 8).state).toBe("missed");
		expect(doorOf(state, 12).state).toBe("today");
		expect(doorOf(state, 13).state).toBe("future");
		expect(state.calendar?.doors.every((d) => d.reward === null)).toBe(true);
		expect(state.calendar?.doors.every((d) => d.flavour === null)).toBe(true);
		expectNoSecrets(text);
		expect(text).not.toContain("43211");
	});

	test("signed in: play time, then ready at 30 minutes; shut doors stay secret", async () => {
		const viewer = await makePlayer();
		await playToday(viewer, 18);
		const before = (await (
			await send("GET", "", viewer)
		).json()) as AdventState;
		expect(before.viewer).toMatchObject({
			banned: false,
			fullRewards: true,
			opened: 0,
			playedTodaySeconds: 18 * 60,
			snowAllowance: 0,
		});
		expect(doorOf(before, 12).state).toBe("today");
		await playToday(viewer, 30);
		const res = await send("GET", "", viewer);
		const text = await res.text();
		const after = JSON.parse(text) as AdventState;
		expect(doorOf(after, 12).state).toBe("ready");
		// Played today, inside the snow days: the oldest snowed-in door is ready.
		expect(after.viewer?.snowAllowance).toBe(1);
		expect(doorOf(after, 1).snowReady).toBe(true);
		expect(doorOf(after, 2).snowReady).toBe(false);
		expectNoSecrets(text);
	});

	test("no calendar: an empty answer, so entry points stay hidden", async () => {
		await AdventCalendarModel.deleteMany({});
		const res = await send("GET", "", await makePlayer());
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ calendar: null, viewer: null });
	});
});

describe("POST /api/advent/doors/:day/open", () => {
	test("needs a session, an Idempotency-Key and a door number from 1 to 25", async () => {
		const viewer = await makePlayer();
		await playToday(viewer, 30);
		expect((await send("POST", "/doors/12/open", null)).status).toBe(401);
		const noKey = await send("POST", "/doors/12/open", viewer, { key: null });
		expect(noKey.status).toBe(400);
		expect(await codeOf(noKey)).toBe("IDEMPOTENCY_KEY_REQUIRED");
		for (const day of ["0", "26", "1.5", "abc"]) {
			// biome-ignore lint/performance/noAwaitInLoops: four requests
			const res = await send("POST", `/doors/${day}/open`, viewer);
			expect(res.status).toBe(400);
		}
		expect((await holdings(viewer)).claims).toHaveLength(0);
	});

	test("opens today's door: the reward and its line appear, the rest stays secret", async () => {
		const viewer = await makePlayer();
		await playToday(viewer, 31);
		const res = await send("POST", "/doors/12/open", viewer);
		expect(res.status).toBe(200);
		const text = await res.text();
		const body = JSON.parse(text) as AdventOpenResult;
		expect(body).toMatchObject({
			alreadyOpened: false,
			day: 12,
			keepsake: null,
			paid: [{ amount: 1500, kind: "credits" }],
			reduced: false,
		});
		const door = doorOf(body.state, 12);
		expect(door.state).toBe("opened");
		expect(door.reward).toEqual([{ amount: 1500, kind: "credits" }]);
		expect(door.flavour).toBe("Flavour of door 12");
		expect(body.state.viewer?.opened).toBe(1);
		expect(body.state.viewer?.streak).toEqual({ from: 12, intact: true });
		expectNoSecrets(text, [12]);
		expect((await holdings(viewer)).balances.credits).toBe(1500);
	});

	test("the same key replays the stored answer; a new key says already opened; paid once", async () => {
		const viewer = await makePlayer();
		await playToday(viewer, 30);
		const key = crypto.randomUUID();
		const first = await send("POST", "/doors/12/open", viewer, { key });
		const body = await first.json();
		const replay = await send("POST", "/doors/12/open", viewer, { key });
		expect(replay.status).toBe(200);
		expect(replay.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		expect(await replay.json()).toEqual(body);
		const second = await send("POST", "/doors/12/open", viewer);
		expect(second.status).toBe(200);
		expect(((await second.json()) as AdventOpenResult).alreadyOpened).toBe(
			true
		);
		const held = await holdings(viewer);
		expect(held.balances.credits).toBe(1500);
		expect(held.ledger).toHaveLength(1);
		expect(held.claims).toHaveLength(1);
	});

	test("six requests at once with their own keys pay once", async () => {
		const viewer = await makePlayer();
		await playToday(viewer, 30);
		const results = await Promise.all(
			Array.from({ length: 6 }, () => send("POST", "/doors/12/open", viewer))
		);
		// A loser may be told to retry (503 TRANSACTION_CONFLICT); none may fail otherwise.
		expect(results.every((r) => r.status === 200 || r.status === 503)).toBe(
			true
		);
		const bodies = (await Promise.all(
			results.filter((r) => r.status === 200).map((r) => r.json())
		)) as AdventOpenResult[];
		expect(bodies.filter((b) => !b.alreadyOpened)).toHaveLength(1);
		const held = await holdings(viewer);
		expect(held.balances.credits).toBe(1500);
		expect(held.ledger).toHaveLength(1);
		expect(held.claims).toHaveLength(1);
	});

	test("not enough play, a door to come and a missed door are refused without a word about the reward", async () => {
		const viewer = await makePlayer();
		await playToday(viewer, 29);
		const early = await send("POST", "/doors/12/open", viewer);
		expect(early.status).toBe(409);
		const earlyBody = (await early.json()) as {
			error: { code: string; details: Record<string, number> };
		};
		expect(earlyBody.error.code).toBe("ADVENT_NEED_PLAY");
		expect(earlyBody.error.details).toEqual({
			neededSeconds: 1800,
			playedSeconds: 29 * 60,
		});
		await playToday(viewer, 60);
		const future = await send("POST", "/doors/14/open", viewer);
		expect(future.status).toBe(409);
		const futureText = await future.text();
		expect(futureText).toContain("ADVENT_DOOR_NOT_YET");
		expectNoSecrets(futureText);
		const missed = await send("POST", "/doors/9/open", viewer);
		expect(missed.status).toBe(409);
		expect(await codeOf(missed)).toBe("ADVENT_DOOR_MISSED");
		expect((await holdings(viewer)).balances.credits).toBe(0);
	});

	test("under 5 hours the answer says the reward was reduced", async () => {
		const newcomer = await makePlayer({ totalHours: 2 });
		await AdventCalendarModel.updateOne(
			{},
			{ $set: { "doors.11.reward": [{ amount: 20, kind: "gems" }] } }
		);
		await playToday(newcomer, 30);
		const body = (await (
			await send("POST", "/doors/12/open", newcomer)
		).json()) as AdventOpenResult;
		expect(body.reduced).toBe(true);
		expect(body.paid).toEqual([{ amount: 500, kind: "credits" }]);
		expect(body.state.viewer?.fullRewards).toBe(false);
		expect(doorOf(body.state, 12).reduced).toBe(true);
		expect((await holdings(newcomer)).balances).toEqual({
			credits: 500,
			gems: 0,
			luckycoins: 0,
		});
	});
});

describe("no buying", () => {
	test("the only routes are: read, open, and the staff tools", () => {
		const methods = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
		const routes = [
			...new Set(
				adventRoutes.routes
					.filter((r) => methods.has(r.method))
					.map((r) => `${r.method} ${r.path}`)
			),
		].sort();
		expect(routes).toEqual([
			"GET /",
			"GET /admin/calendars/:year",
			"POST /doors/:day/open",
			"PUT /admin/calendars/:year/doors/:day",
			"PUT /admin/calendars/:year/streak-reward",
		]);
	});
});
