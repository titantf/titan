// Season items over HTTP (GET /api/flair/mine): an item of a season the
// player does not own is listed only while a contract of its season is
// enabled (`open` on its progress entry). Closed, the answer carries no
// festive word at all; open, the item comes back with its progress, with no
// other change; an owned one is listed either way. The rule is
// listFlair (@hype/contracts/flair-listing), shared with the web pickers.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setSystemTime,
	test,
} from "bun:test";
import { randomUUID } from "node:crypto";
import type { FlairMine } from "@hype/contracts/flair";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL =
	process.env.FLAIR_SEASON_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";
process.env.CLIENT_IP_HEADER = "x-real-ip";

const { CHRISTMAS_2026 } = await import("@hype/contracts/flair-catalog");
const {
	ContractModel,
	FlairUnlockModel,
	mongoose,
	ProfileModel,
	SessionModel,
	UserModel,
} = await import("@hype/db");
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");
const { makeUser, mintSession } = await import("../authz/personas");
const { sessionCookie } = await import("../testing/session-users");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
const env = { auth, origin: ORIGIN, secret: ENV.BETTER_AUTH_SECRET };
const SANTA = "hat-santa-2026";
/** A moment inside the Christmas 2026 season, so the dates never close it. */
const DURING = new Date(Date.UTC(2026, 11, 20, 12));
const FESTIVE_WORDS = /festive|santa hat/iu;
let ip = 0;

async function signedIn(label: string, owned: string[] = []) {
	const user = await makeUser(env, "user", label);
	for (const itemId of owned) {
		// biome-ignore lint/performance/noAwaitInLoops: one seed row
		await FlairUnlockModel.create({ itemId, steamId: user.steamId });
	}
	return sessionCookie(await mintSession(env, user.id), env.secret);
}

async function mine(cookie: string): Promise<{
	body: FlairMine;
	text: string;
}> {
	ip += 1;
	const res = await app.request("/api/flair/mine", {
		headers: {
			cookie,
			origin: ORIGIN,
			"x-real-ip": `10.46.0.${ip % 250}`,
		},
	});
	expect(res.status).toBe(200);
	const text = await res.text();
	return { body: JSON.parse(text) as FlairMine, text };
}

/** A contract of the Christmas season, enabled or not. */
const festiveContract = (enabled: boolean) =>
	ContractModel.create({
		enabled,
		name: `Season contract ${randomUUID().slice(0, 8)}`,
		season: CHRISTMAS_2026.id,
	});

const listed = (body: FlairMine) => body.items.map((i) => i.id);

beforeAll(async () => {
	setSystemTime(DURING);
	await resetTestDatabase();
	await Promise.all(
		[UserModel, SessionModel, ProfileModel, FlairUnlockModel].map((m) =>
			m.init()
		)
	);
}, 60_000);

beforeEach(async () => {
	await ContractModel.deleteMany({ season: CHRISTMAS_2026.id });
});

afterAll(async () => {
	setSystemTime();
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("GET /api/flair/mine lists a season item only while it can be earned", () => {
	test("closed, no contract of the season: not listed, no festive word", async () => {
		const { body, text } = await mine(await signedIn("season-none"));
		expect(listed(body)).not.toContain(SANTA);
		expect(body.items.some((i) => i.season !== null)).toBe(false);
		expect(body.seasonProgress).toEqual([
			{ done: 0, itemId: SANTA, need: CHRISTMAS_2026.contracts, open: false },
		]);
		expect(text).not.toMatch(FESTIVE_WORDS);
	});

	test("closed, the season's contracts exist but are disabled: not listed", async () => {
		await festiveContract(false);
		const { body, text } = await mine(await signedIn("season-off"));
		expect(listed(body)).not.toContain(SANTA);
		expect(body.seasonProgress[0]?.open).toBe(false);
		expect(text).not.toMatch(FESTIVE_WORDS);
	});

	test("open, one contract of the season enabled: listed with its progress", async () => {
		await festiveContract(false);
		await festiveContract(true);
		const { body } = await mine(await signedIn("season-on"));
		expect(listed(body)).toContain(SANTA);
		expect(body.items.find((i) => i.id === SANTA)).toMatchObject({
			kind: "hat",
			priceCents: null,
			season: { id: CHRISTMAS_2026.id, label: "Christmas 2026" },
			source: { kind: "season", label: "Christmas 2026" },
		});
		expect(body.owned).not.toContain(SANTA);
		expect(body.seasonProgress).toEqual([
			{ done: 0, itemId: SANTA, need: CHRISTMAS_2026.contracts, open: true },
		]);
	});

	test("owned: listed and owned while closed and while open", async () => {
		const cookie = await signedIn("season-owner", [SANTA]);
		const closed = await mine(cookie);
		expect(closed.body.seasonProgress[0]?.open).toBe(false);
		expect(listed(closed.body)).toContain(SANTA);
		expect(closed.body.owned).toContain(SANTA);
		await festiveContract(true);
		const open = await mine(cookie);
		expect(open.body.seasonProgress[0]?.open).toBe(true);
		expect(listed(open.body)).toContain(SANTA);
		expect(open.body.owned).toContain(SANTA);
	});
});
