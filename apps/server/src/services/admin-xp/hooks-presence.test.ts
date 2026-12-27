// Admin XP for time on game servers (#1164): every 30 counted minutes of a
// UTC day pay a `server_time` block, from `admin.presence` reports with at
// least two humans on, at most the daily server time cap, never twice.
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

const { AdminXpEventModel, GameEventModel, mongoose } = await import(
	"@hype/db"
);
await import("../../services");
const { activeSecondsOn, adminXpForServerTime, serverTimeBlocks } =
	await import("./hooks-presence");
const { makeXpUser } = await import("./testing");

const MIN = 60_000;
const at = new Date("2026-12-20T12:00:00Z");
const WHERE = "Test server";

beforeAll(async () => {
	await resetTestDatabase();
}, 120_000);

beforeEach(async () => {
	await AdminXpEventModel.deleteMany({});
	await GameEventModel.deleteMany({ type: "admin.presence" });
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

let seq = 0;

/** A stored `admin.presence` report, as the handler leaves it. */
async function report(
	steamId: string,
	seconds: number,
	humans: number,
	occurredAt = at
): Promise<void> {
	seq += 1;
	await GameEventModel.collection.insertOne({
		class: "admin",
		eventId: `presence-test:${seq}`,
		extra: { active: [{ seconds, steamId }], humans },
		installId: "presence-test",
		occurredAt,
		receivedAt: occurredAt,
		seq,
		status: "applied",
		type: "admin.presence",
	});
}

describe("serverTimeBlocks", () => {
	test("one block per 30 minutes, at most the daily cap", () => {
		expect(serverTimeBlocks(29 * 60)).toBe(0);
		expect(serverTimeBlocks(30 * 60)).toBe(1);
		expect(serverTimeBlocks(95 * 60)).toBe(3);
		expect(serverTimeBlocks(24 * 3600)).toBe(6);
	});
});

describe("server time", () => {
	test("counts reports of that UTC day with at least two humans on", async () => {
		const mod = await makeXpUser("mod");
		await report(mod.steamId, 300, 3);
		await report(mod.steamId, 300, 1);
		await report(mod.steamId, 300, 2, new Date(at.getTime() - 86_400_000));
		await report("76561198000000999", 300, 3);
		expect(await activeSecondsOn(mod.steamId, at)).toBe(300);
	});

	test("a completed block pays once; replays pay nothing more", async () => {
		const mod = await makeXpUser("mod");
		for (let i = 0; i < 6; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: test setup
			await report(mod.steamId, 300, 4, new Date(at.getTime() + i * 5 * MIN));
		}
		const input = { at, steamId: mod.steamId, where: WHERE };
		await adminXpForServerTime(input);
		expect(await xpOf(mod.userId)).toBe(10);
		await adminXpForServerTime(input);
		expect(await xpOf(mod.userId)).toBe(10);
		const row = await AdminXpEventModel.findOne({ userId: mod.userId }).lean();
		expect(row?.source).toBe("server_time");
		expect(row?.where).toBe(WHERE);
	});

	test("a long day pays the daily cap, and players earn nothing", async () => {
		const [mod, player] = [await makeXpUser("mod"), await makeXpUser()];
		await report(mod.steamId, 10 * 3600, 5);
		await report(player.steamId, 10 * 3600, 5);
		await adminXpForServerTime({ at, steamId: mod.steamId, where: WHERE });
		await adminXpForServerTime({ at, steamId: player.steamId, where: WHERE });
		expect(await xpOf(mod.userId)).toBe(60);
		expect(await AdminXpEventModel.countDocuments({ userId: mod.userId })).toBe(
			6
		);
		expect(await xpOf(player.userId)).toBe(0);
	});
});
