// Birthdays through the real app: the settings routes and their lock, the
// home page list (public profiles only, own time zone) and the flag on
// player cards that every name badge reads.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { mongoose, ProfileModel, SessionModel, UserModel } = await import(
	"@hype/db"
);
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");
const { localDate } = await import("../../services/core/birthday");
const { loadUserCards } = await import("../../services/core/user-cards");
const { clearCache } = await import("../../services/stats/cache");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const DAY = 86_400_000;

let seq = 0;
async function makeUser(profile: Record<string, unknown> = {}) {
	seq += 1;
	const steamId = String(76_561_198_310_000_000n + BigInt(seq));
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `bday-${seq}`,
			steamId,
		},
		{ method: "admin" }
	);
	await ProfileModel.create({
		name: `bday-${seq}`,
		steamId,
		userId: new mongoose.Types.ObjectId(user.id),
		...profile,
	});
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id: user.id,
		steamId,
	};
}

const call = (
	method: string,
	path: string,
	as?: { cookie: string },
	body?: unknown,
	headers: Record<string, string> = {}
) =>
	app.request(path, {
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
		headers: {
			"content-type": "application/json",
			...(as ? { cookie: as.cookie } : {}),
			origin: ORIGIN,
			...headers,
		},
		method,
	});

const settingsOf = async (as: { cookie: string }) =>
	(await (await call("GET", "/api/core/settings", as)).json()) as {
		birthday: {
			day: number | null;
			editableUntil: string | null;
			lockedUntil: string | null;
			month: number | null;
		};
	};

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all([
		UserModel.init(),
		ProfileModel.init(),
		SessionModel.init(),
	]);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
});

describe("/api/core/settings/birthday", () => {
	test("needs a signed-in player", async () => {
		const res = await call("PUT", "/api/core/settings/birthday", undefined, {
			day: 1,
			month: 1,
		});
		expect(res.status).toBe(401);
	});

	test("save, fix within 24 hours, then locked; remove keeps the lock", async () => {
		const me = await makeUser();
		expect((await settingsOf(me)).birthday.month).toBeNull();

		let res = await call("PUT", "/api/core/settings/birthday", me, {
			day: 31,
			month: 4,
		});
		expect(res.status).toBe(400);

		res = await call("PUT", "/api/core/settings/birthday", me, {
			day: 12,
			month: 4,
		});
		expect(res.status).toBe(200);
		let view = (await settingsOf(me)).birthday;
		expect(view).toMatchObject({ day: 12, lockedUntil: null, month: 4 });
		expect(view.editableUntil).not.toBeNull();

		res = await call("PUT", "/api/core/settings/birthday", me, {
			day: 13,
			month: 4,
		});
		expect(res.status).toBe(200);

		// Two days later the fix window is over.
		await ProfileModel.updateOne(
			{ userId: me.id },
			{ $set: { "birthday.setAt": new Date(Date.now() - 2 * DAY) } }
		);
		res = await call("PUT", "/api/core/settings/birthday", me, {
			day: 14,
			month: 4,
		});
		expect(res.status).toBe(409);
		const body = (await res.json()) as {
			error: { code: string; details: { lockedUntil: string } };
		};
		expect(body.error.code).toBe("BIRTHDAY_LOCKED");
		view = (await settingsOf(me)).birthday;
		expect(view).toMatchObject({ day: 13, editableUntil: null, month: 4 });
		expect(view.lockedUntil).toBe(body.error.details.lockedUntil);

		res = await call("DELETE", "/api/core/settings/birthday", me);
		expect(res.status).toBe(200);
		view = (await settingsOf(me)).birthday;
		expect(view.month).toBeNull();
		expect(view.lockedUntil).not.toBeNull();
		res = await call("PUT", "/api/core/settings/birthday", me, {
			day: 1,
			month: 1,
		});
		expect(res.status).toBe(409);
	});

	test("idempotent: a retried save replays, removing twice is fine", async () => {
		const me = await makeUser();
		const key = { "idempotency-key": crypto.randomUUID() };
		const first = await call(
			"PUT",
			"/api/core/settings/birthday",
			me,
			{ day: 3, month: 7 },
			key
		);
		expect(first.status).toBe(200);
		const retry = await call(
			"PUT",
			"/api/core/settings/birthday",
			me,
			{ day: 3, month: 7 },
			key
		);
		expect(retry.status).toBe(200);
		expect(retry.headers.get("idempotent-replayed")).toBe("true");
		// Saving the stored value again without a key changes nothing either.
		const again = await call("PUT", "/api/core/settings/birthday", me, {
			day: 3,
			month: 7,
		});
		expect(again.status).toBe(200);

		for (const _ of [1, 2]) {
			// biome-ignore lint/performance/noAwaitInLoops: the second removal must see the first
			const res = await call("DELETE", "/api/core/settings/birthday", me);
			expect(res.status).toBe(200);
		}
		const stored = await ProfileModel.findOne({ userId: me.id })
			.select("birthday")
			.lean<{ birthday?: Record<string, unknown> }>();
		// No date is kept after removal, only the lock dates.
		expect(stored?.birthday?.day).toBeNull();
		expect(stored?.birthday?.month).toBeNull();
		expect(stored?.birthday?.lockedUntil).toBeInstanceOf(Date);
		expect(Object.keys(stored?.birthday ?? {}).sort()).toEqual([
			"day",
			"lockedUntil",
			"month",
			"setAt",
		]);
	});

	test("the settings view never carries a year or an age", async () => {
		const me = await makeUser();
		await call("PUT", "/api/core/settings/birthday", me, { day: 9, month: 11 });
		const view = (await settingsOf(me)).birthday;
		expect(Object.keys(view).sort()).toEqual([
			"day",
			"editableUntil",
			"lockedUntil",
			"month",
		]);
	});
});

describe("birthdays today", () => {
	test("home list: public, today in their own zone; cards carry the flag", async () => {
		const today = localDate(new Date(), "UTC");
		const tomorrow = localDate(new Date(Date.now() + DAY), "UTC");
		const celebrating = await makeUser({
			birthday: { day: today.day, month: today.month },
			name: "Cake Person",
			settings: { timezone: "UTC" },
		});
		const hidden = await makeUser({
			birthday: { day: today.day, month: today.month },
			settings: { privateProfile: true, timezone: "UTC" },
		});
		const notYet = await makeUser({
			birthday: { day: tomorrow.day, month: tomorrow.month },
			settings: { timezone: "UTC" },
		});

		const home = (await (await call("GET", "/api/core/home")).json()) as {
			birthdays: {
				count: number;
				users: { birthday: boolean; steamId: string }[];
			};
		};
		const ids = home.birthdays.users.map((u) => u.steamId);
		expect(ids).toContain(celebrating.steamId);
		expect(ids).not.toContain(hidden.steamId);
		expect(ids).not.toContain(notYet.steamId);
		expect(home.birthdays.count).toBe(home.birthdays.users.length);
		expect(home.birthdays.users.every((u) => u.birthday)).toBe(true);

		const cards = await loadUserCards([celebrating.id, hidden.id, notYet.id]);
		expect(cards.get(celebrating.id)?.birthday).toBe(true);
		// A private profile keeps its badge; only the home list leaves it out.
		expect(cards.get(hidden.id)?.birthday).toBe(true);
		expect(cards.get(notYet.id)?.birthday).toBe(false);
	});

	test("a celebrating viewer is wished and listed first, even past the first 12", async () => {
		const today = localDate(new Date(), "UTC");
		const crowd = await Promise.all(
			Array.from({ length: 13 }, (_, i) =>
				makeUser({
					birthday: { day: today.day, month: today.month },
					score: 1_000_000 - i,
					settings: { timezone: "UTC" },
				})
			)
		);
		const me = await makeUser({
			birthday: { day: today.day, month: today.month },
			score: 0,
			settings: { timezone: "UTC" },
		});
		const shy = await makeUser({
			birthday: { day: today.day, month: today.month },
			settings: { privateProfile: true, timezone: "UTC" },
		});
		interface Home {
			birthdays: { count: number; users: { steamId: string }[] };
			viewer: { birthday: boolean } | null;
		}
		clearCache("core:home");
		const mine = (await (
			await call("GET", "/api/core/home", me)
		).json()) as Home;
		expect(mine.viewer?.birthday).toBe(true);
		expect(mine.birthdays.users[0]?.steamId).toBe(me.steamId);
		expect(mine.birthdays.users).toHaveLength(12);

		const other = (await (
			await call("GET", "/api/core/home", crowd[0])
		).json()) as Home;
		expect(other.birthdays.users.map((u) => u.steamId)).not.toContain(
			me.steamId
		);

		const hidden = (await (
			await call("GET", "/api/core/home", shy)
		).json()) as Home;
		expect(hidden.viewer?.birthday).toBe(true);
		expect(hidden.birthdays.users.map((u) => u.steamId)).not.toContain(
			shy.steamId
		);
	});
});
