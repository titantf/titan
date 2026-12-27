/// <reference types="bun" />
// Staff tools of the advent calendar over HTTP: root only (the role matrix),
// a door can be changed until its UTC day begins and never after, every
// change is logged with old and new reward and the reason, and a reward is
// checked (caps, real items, no gift cards, no contract season flair).
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import type { AdventAdminCalendar } from "@hype/contracts/advent";
import { idOfPiece } from "@hype/contracts/flair-piece";
import { PIECE_START } from "@hype/contracts/flair-piece-options";
import { IDEMPOTENT_REPLAY_HEADER } from "@hype/contracts/idempotency";
import { siteItemLegacyId } from "@hype/contracts/site-items";
import { AdventCalendarModel, mongoose, ServerLogModel } from "@hype/db";
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import { editDoor } from "../../services/advent/admin";
import {
	makeCalendar,
	makeCalendarAroundNow,
	makeItem,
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

const MADE_FRAME = idOfPiece(PIECE_START.frame, true);

type Role = "user" | "mod" | "admin" | "root";

const app = new Hono<AppEnv>();
app.use(async (c, next) => {
	const id = c.req.header("x-test-user");
	c.set(
		"user",
		id
			? ({
					id,
					name: "Staff Tester",
					role: c.req.header("x-test-role") ?? "user",
				} as unknown as NonNullable<AppEnv["Variables"]["user"]>)
			: null
	);
	await next();
});
app.route("/api/advent", adventRoutes);
app.onError(onError);

const STAFF_ID = String(new mongoose.Types.ObjectId());

function send(
	method: "GET" | "PUT",
	path: string,
	role: Role | null,
	body?: unknown,
	{ key = crypto.randomUUID() }: { key?: string | null } = {}
) {
	const headers: Record<string, string> = {
		"content-type": "application/json",
	};
	if (role) {
		headers["x-test-user"] = STAFF_ID;
		headers["x-test-role"] = role;
	}
	if (key && method !== "GET") {
		headers["idempotency-key"] = key;
	}
	return app.request(`/api/advent/admin${path}`, {
		body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
		headers,
		method,
	});
}

const codeOf = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

const REASON = "Owner asked for a bigger Sunday";
const edit = (reward: unknown[], extra: Record<string, unknown> = {}) => ({
	reason: REASON,
	reward,
	...extra,
});
const DOOR_13 = "/calendars/2026/doors/13";
const logs = () => ServerLogModel.find({}).lean();
const storedDoor = async (day: number) =>
	(await AdventCalendarModel.findOne({ year: 2026 }).lean())?.doors.find(
		(d) => d.day === day
	);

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

// Today is door 12 (its day has begun); door 13 is tomorrow.
beforeEach(async () => {
	await ServerLogModel.deleteMany({});
	await makeCalendarAroundNow({ liveDaysAgo: 11, todayDoor: 12 });
});

describe("role matrix", () => {
	test("signed out 401; user, mod and admin 403; root 200", async () => {
		const body = edit([{ amount: 100, kind: "credits" }]);
		const calls = (role: Role | null) => [
			send("GET", "/calendars/2026", role),
			send("PUT", DOOR_13, role, body),
			send("PUT", "/calendars/2026/streak-reward", role, body),
		];
		expect((await Promise.all(calls(null))).map((r) => r.status)).toEqual([
			401, 401, 401,
		]);
		for (const role of ["user", "mod", "admin"] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: three roles
			const statuses = (await Promise.all(calls(role))).map((r) => r.status);
			expect(statuses).toEqual([403, 403, 403]);
		}
		expect((await storedDoor(13))?.reward).toMatchObject([
			{ amount: 1000, kind: "credits" },
		]);
		expect(await logs()).toHaveLength(0);
		expect((await Promise.all(calls("root"))).map((r) => r.status)).toEqual([
			200, 200, 200,
		]);
	});
});

describe("root", () => {
	test("reads every door with its reward and whether it can still change", async () => {
		const res = await send("GET", "/calendars/2026", "root");
		const cal = (await res.json()) as AdventAdminCalendar;
		expect(cal.doors).toHaveLength(25);
		expect(cal.doors[0]).toMatchObject({
			day: 1,
			editable: false,
			flavour: "Flavour of door 1",
			reward: [{ amount: 1000, kind: "credits" }],
		});
		expect(cal.doors[11]?.editable).toBe(false);
		expect(cal.doors[12]?.editable).toBe(true);
		expect(cal.streakRewardEditable).toBe(true);
		expect((await send("GET", "/calendars/2031", "root")).status).toBe(404);
	});

	test("changes tomorrow's door: stored, logged with old, new and reason; a replay logs once", async () => {
		const item = await makeItem("Sunday chest");
		const key = crypto.randomUUID();
		const body = edit(
			[
				{ itemId: String(item._id), kind: "item", quantity: 2 },
				{ amount: 2500, kind: "credits" },
			],
			{ flavour: "  A bigger Sunday.  " }
		);
		const res = await send("PUT", DOOR_13, "root", body, { key });
		expect(res.status).toBe(200);
		const cal = (await res.json()) as AdventAdminCalendar;
		expect(cal.doors[12]).toMatchObject({
			flavour: "A bigger Sunday.",
			reward: [
				{ kind: "item", name: "Sunday chest", quantity: 2 },
				{ amount: 2500, kind: "credits" },
			],
		});
		const stored = await storedDoor(13);
		expect(String(stored?.reward[0]?.itemId)).toBe(String(item._id));
		expect(stored?.reward[1]).toMatchObject({ amount: 2500, kind: "credits" });
		const replay = await send("PUT", DOOR_13, "root", body, { key });
		expect(replay.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe("true");
		const rows = await logs();
		expect(rows).toHaveLength(1);
		expect(rows[0]?.message).toContain("edited advent calendar 2026 door 13");
		expect(rows[0]?.message).toContain("10.00 credits -> 2x Sunday chest");
		expect(rows[0]?.message).toContain("+ 25.00 credits");
		expect(rows[0]?.message).toContain(`Reason: ${REASON}`);
		expect(String(rows[0]?.actorId)).toBe(STAFF_ID);
	});

	test("needs an Idempotency-Key and a reason", async () => {
		const noKey = await send(
			"PUT",
			DOOR_13,
			"root",
			edit([{ amount: 100, kind: "credits" }]),
			{ key: null }
		);
		expect(noKey.status).toBe(400);
		expect(await codeOf(noKey)).toBe("IDEMPOTENCY_KEY_REQUIRED");
		const noReason = await send("PUT", DOOR_13, "root", {
			reward: [{ amount: 100, kind: "credits" }],
		});
		expect(noReason.status).toBe(400);
		expect(await codeOf(noReason)).toBe("VALIDATION_ERROR");
		expect(await logs()).toHaveLength(0);
	});

	test("today's door and past doors are fixed", async () => {
		const body = edit([{ amount: 9999, kind: "credits" }]);
		for (const day of [12, 11, 1]) {
			// biome-ignore lint/performance/noAwaitInLoops: three doors
			const res = await send(
				"PUT",
				`/calendars/2026/doors/${day}`,
				"root",
				body
			);
			expect(res.status).toBe(409);
			expect(await codeOf(res)).toBe("ADVENT_DOOR_LOCKED");
			expect((await storedDoor(day))?.reward).toMatchObject([
				{ amount: 1000, kind: "credits" },
			]);
		}
		expect(await logs()).toHaveLength(0);
	});

	test("a reward is checked before it is stored", async () => {
		const giftCard = await makeItem("$5 Gift Card", { function: "Item_Gift5" });
		const titanium = await makeItem("Titanium Hat", {
			function: "",
			quality: "Titanium",
		});
		const missing = String(new mongoose.Types.ObjectId());
		const bad: [unknown[], string][] = [
			[[], "VALIDATION_ERROR"],
			[[{ amount: 50_001, kind: "credits" }], "VALIDATION_ERROR"],
			[[{ amount: 0, kind: "credits" }], "VALIDATION_ERROR"],
			[[{ amount: 1.5, kind: "gems" }], "VALIDATION_ERROR"],
			[[{ amount: 501, kind: "luckycoins" }], "VALIDATION_ERROR"],
			[[{ amount: 5, kind: "tokens" }], "VALIDATION_ERROR"],
			[[{ itemId: missing, kind: "item", quantity: 6 }], "VALIDATION_ERROR"],
			[
				Array.from({ length: 5 }, (_, i) => ({
					amount: i + 1,
					kind: "credits",
				})),
				"VALIDATION_ERROR",
			],
			[
				[{ itemId: missing, kind: "item", quantity: 1 }],
				"ADVENT_REWARD_INVALID",
			],
			[
				[{ itemId: String(giftCard._id), kind: "item", quantity: 1 }],
				"ADVENT_REWARD_INVALID",
			],
			[
				[{ itemId: String(titanium._id), kind: "item", quantity: 1 }],
				"ADVENT_REWARD_INVALID",
			],
			[[{ flairId: "no-such-flair", kind: "flair" }], "ADVENT_REWARD_INVALID"],
			[[{ flairId: "hat-santa-2026", kind: "flair" }], "ADVENT_REWARD_INVALID"],
			// A look players made is an item, never an unlock (#1630).
			[[{ flairId: MADE_FRAME, kind: "flair" }], "ADVENT_REWARD_INVALID"],
			[
				[
					{ amount: 100, kind: "credits" },
					{ amount: 200, kind: "credits" },
				],
				"ADVENT_REWARD_INVALID",
			],
		];
		for (const [reward, code] of bad) {
			// biome-ignore lint/performance/noAwaitInLoops: one request per case
			const res = await send("PUT", DOOR_13, "root", edit(reward));
			expect(res.status).toBe(400);
			expect(await codeOf(res)).toBe(code);
		}
		expect((await storedDoor(13))?.reward).toMatchObject([
			{ amount: 1000, kind: "credits" },
		]);
		expect(await logs()).toHaveLength(0);
	});

	test("an item sold for gems is refused, in a door and as the keepsake (#233)", async () => {
		const sold = { currency: "gems", currencyPrice: 40, function: "" };
		const item = await makeItem("Gem Hat", sold);
		const off = await makeItem("Old Gem Hat", { ...sold, currencyPrice: 0 });
		const put = (path: string, { _id }: { _id: unknown }) =>
			send(
				"PUT",
				path,
				"root",
				edit([{ itemId: String(_id), kind: "item", quantity: 1 }])
			);
		for (const path of [DOOR_13, "/calendars/2026/streak-reward"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request per place
			const res = await put(path, item);
			expect(res.status).toBe(400);
			expect(await codeOf(res)).toBe("ADVENT_REWARD_INVALID");
		}
		expect(await logs()).toHaveLength(0);
		// Without a gem price it is an item like any other.
		expect((await put(DOOR_13, off)).status).toBe(200);
	});

	test("a look sold for gems is refused, in a door and as the keepsake (#233)", async () => {
		const flairId = "frame-ring";
		const look = await makeItem("Thin ring", {
			currency: "gems",
			currencyPrice: 40,
			function: `Site_Flair:${flairId}`,
			legacyId: siteItemLegacyId({ id: flairId, source: "flair" }),
			type: "Site Look",
		});
		const put = (path: string) =>
			send("PUT", path, "root", edit([{ flairId, kind: "flair" }]));
		for (const path of [DOOR_13, "/calendars/2026/streak-reward"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request per place
			const res = await put(path);
			expect(res.status).toBe(400);
			expect(await codeOf(res)).toBe("ADVENT_REWARD_INVALID");
		}
		expect(await logs()).toHaveLength(0);
		// Later tests put this look in a door as well.
		await look.deleteOne();
		expect((await put(DOOR_13)).status).toBe(200);
	});

	test("sets and clears the streak keepsake", async () => {
		const path = "/calendars/2026/streak-reward";
		const set = await send(
			"PUT",
			path,
			"root",
			edit([{ flairId: "frame-ring", kind: "flair" }])
		);
		expect(set.status).toBe(200);
		expect(
			((await set.json()) as AdventAdminCalendar).streakReward
		).toMatchObject([
			{ flairId: "frame-ring", kind: "flair", name: "Thin ring" },
		]);
		const cleared = await send("PUT", path, "root", edit([]));
		expect(cleared.status).toBe(200);
		expect(
			((await cleared.json()) as AdventAdminCalendar).streakReward
		).toEqual([]);
		expect(await logs()).toHaveLength(2);
	});
});

describe("the edge of a door's day", () => {
	const actor = { id: STAFF_ID, name: "Staff Tester", steamId: null };
	const input = {
		reason: REASON,
		reward: [{ amount: 300, kind: "credits" as const }],
	};

	test("23:59:59.999 the day before still edits; 00:00:00.000 does not", async () => {
		await makeCalendar({
			firstDate: "2026-12-01",
			liveAt: new Date("2026-12-01T00:00:00.000Z"),
		});
		await editDoor(
			actor,
			2026,
			13,
			input,
			new Date("2026-12-12T23:59:59.999Z")
		);
		expect((await storedDoor(13))?.reward).toMatchObject([
			{ amount: 300, kind: "credits" },
		]);
		await expect(
			editDoor(
				actor,
				2026,
				13,
				{ ...input, reward: [{ amount: 400, kind: "credits" }] },
				new Date("2026-12-13T00:00:00.000Z")
			)
		).rejects.toMatchObject({ code: "ADVENT_DOOR_LOCKED", status: 409 });
		expect((await storedDoor(13))?.reward).toMatchObject([
			{ amount: 300, kind: "credits" },
		]);
	});
});
