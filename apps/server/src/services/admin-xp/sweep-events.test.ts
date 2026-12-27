// Admin XP for hosting events (#1164): an ended, approved event on a titan
// server pays its staff host once, only when enough other humans played.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import type { XpUser } from "./testing";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	AdminXpEventModel,
	EventModel,
	GamePresenceModel,
	GameServerModel,
	mongoose,
} = await import("@hype/db");
await import("../../services");
const { EVENT_MIN_PLAYERS, eventWindow, sweepEventHostXp } = await import(
	"./sweep-events"
);
const { makeXpUser } = await import("./testing");

const HOUR = 3_600_000;
const now = new Date("2026-12-20T20:00:00Z");
const ago = (ms: number) => new Date(now.getTime() - ms);
const ADDRESS = "203.0.113.7:27015";
let serverId: XpUser["userId"];
let seq = 0;

beforeAll(async () => {
	await resetTestDatabase();
	serverId = new mongoose.Types.ObjectId();
	await GameServerModel.collection.insertOne({
		_id: serverId,
		address: ADDRESS,
		alias: "Test server",
	});
}, 120_000);

beforeEach(async () => {
	await AdminXpEventModel.deleteMany({});
	await EventModel.deleteMany({});
	await GamePresenceModel.deleteMany({});
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

const xpOf = async (userId: XpUser["userId"]) =>
	(await AdminXpEventModel.find({ userId }).lean()).reduce(
		(sum, r) => sum + r.xp,
		0
	);

async function event(
	host: XpUser,
	fields: Record<string, unknown> = {}
): Promise<void> {
	await EventModel.collection.insertOne({
		deleted: false,
		endAt: ago(HOUR),
		hostId: host.userId,
		hostSteamId: host.steamId,
		pending: false,
		serverIp: ADDRESS,
		startAt: ago(3 * HOUR),
		title: "Test event",
		...fields,
	});
}

/** A human on the server from `from` to `to` (null: still on). */
async function played(steamId: string, from: Date, to: Date | null) {
	seq += 1;
	await GamePresenceModel.collection.insertOne({
		endedAt: to,
		installId: "events-test",
		lastSeenAt: to ?? now,
		serverId,
		sessionId: `events-test:${seq}`,
		startedAt: from,
		steamId,
	});
}

const player = (n: number) => String(76_561_198_000_000_000n + BigInt(n));

/** `count` players, from `from` to `to` (null: still on). */
async function crowd(
	count: number,
	from = ago(2 * HOUR),
	to: Date | null = ago(HOUR + HOUR / 2)
) {
	await Promise.all(
		Array.from({ length: count }, (_, i) => played(player(i + 1), from, to))
	);
}

describe("eventWindow", () => {
	test("an event without an end counts one hour", () => {
		const startAt = ago(5 * HOUR);
		expect(eventWindow({ startAt }).end).toEqual(
			new Date(startAt.getTime() + HOUR)
		);
	});
});

describe("sweepEventHostXp", () => {
	test("an event that ran with players pays its host once", async () => {
		const host = await makeXpUser("mod");
		await event(host);
		await crowd(EVENT_MIN_PLAYERS);
		expect((await sweepEventHostXp(now)).granted).toBe(1);
		expect((await sweepEventHostXp(now)).granted).toBe(0);
		expect(await xpOf(host.userId)).toBe(100);
	});

	test("too few players, or only the host: nothing", async () => {
		const host = await makeXpUser("mod");
		await event(host);
		await crowd(EVENT_MIN_PLAYERS - 1);
		await played(host.steamId, ago(2 * HOUR), null);
		await played("BOT", ago(2 * HOUR), null);
		const result = await sweepEventHostXp(now);
		expect(result.tooFew).toBe(1);
		expect(await xpOf(host.userId)).toBe(0);
	});

	test("players outside the event's time do not count", async () => {
		const host = await makeXpUser("mod");
		await event(host);
		await crowd(EVENT_MIN_PLAYERS, ago(10 * HOUR), ago(9 * HOUR));
		await sweepEventHostXp(now);
		expect(await xpOf(host.userId)).toBe(0);
	});

	test("not over, pending, removed or off titan's servers: nothing", async () => {
		const host = await makeXpUser("mod");
		await event(host, { endAt: new Date(now.getTime() + HOUR) });
		await event(host, { pending: true });
		await event(host, { deleted: true });
		await event(host, { serverIp: "198.51.100.1:27015" });
		await crowd(EVENT_MIN_PLAYERS + 1);
		await sweepEventHostXp(now);
		expect(await AdminXpEventModel.countDocuments({})).toBe(0);
	});

	test("a host who is not staff earns nothing", async () => {
		const host = await makeXpUser();
		await event(host);
		await crowd(EVENT_MIN_PLAYERS);
		await sweepEventHostXp(now);
		expect(await AdminXpEventModel.countDocuments({})).toBe(0);
	});

	test("a player still on when the event ends counts", async () => {
		const host = await makeXpUser("admin");
		await event(host, { serverIp: "203.0.113.7" });
		await crowd(EVENT_MIN_PLAYERS, ago(2 * HOUR), null);
		await sweepEventHostXp(now);
		expect(await xpOf(host.userId)).toBe(100);
	});
});
