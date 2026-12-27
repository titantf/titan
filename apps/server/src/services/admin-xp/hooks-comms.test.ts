// Admin XP in-game comm hooks (#1164): kicks, mutes, gags and warnings pay
// once per event, a silence is a mute and a gag, and an unmute / ungag takes
// the XP back within 1 h (other staff) or 10 minutes (the issuer).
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

const { AdminXpEventModel, mongoose } = await import("@hype/db");
await import("../../services");
const { adminXpForCommAction, commUndoTakesBack } = await import(
	"./hooks-comms"
);
const { makeXpUser } = await import("./testing");

const MIN = 60_000;
const at = new Date("2026-12-20T12:00:00Z");
const later = (ms: number) => new Date(at.getTime() + ms);
const WHERE = "Test server";

beforeAll(async () => {
	await resetTestDatabase();
}, 120_000);

beforeEach(async () => {
	await AdminXpEventModel.deleteMany({});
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

const eventId = () => String(new mongoose.Types.ObjectId());

describe("commUndoTakesBack", () => {
	const issuer = new mongoose.Types.ObjectId();
	const other = new mongoose.Types.ObjectId();
	const grant = { createdAt: at, userId: issuer };

	test("other staff within 1 h takes it back, later not", () => {
		expect(commUndoTakesBack(grant, other, later(59 * MIN))).toContain(
			"1 hour"
		);
		expect(commUndoTakesBack(grant, other, later(61 * MIN))).toBeNull();
		expect(commUndoTakesBack(grant, null, later(5 * MIN))).toContain("1 hour");
	});

	test("the issuer within 10 minutes takes it back, later not", () => {
		expect(commUndoTakesBack(grant, issuer, later(9 * MIN))).toContain(
			"10 minutes"
		);
		expect(commUndoTakesBack(grant, issuer, later(11 * MIN))).toBeNull();
	});
});

describe("comm hooks", () => {
	test("a kick and a warning pay once per event; a replay pays nothing", async () => {
		const [mod, a, b] = [
			await makeXpUser("mod"),
			await makeXpUser(),
			await makeXpUser(),
		];
		const kick = {
			action: "kick" as const,
			actorId: mod.userId,
			at,
			eventId: eventId(),
			targetSteamId: a.steamId,
			where: WHERE,
		};
		await adminXpForCommAction(kick);
		await adminXpForCommAction(kick);
		await adminXpForCommAction({
			...kick,
			action: "warn",
			eventId: eventId(),
			targetSteamId: b.steamId,
		});
		expect(await xpOf(mod.userId)).toBe(4 + 5);
		const row = await AdminXpEventModel.findOne({ source: "kick" }).lean();
		expect(row?.where).toBe(WHERE);
	});

	test("a silence is a mute and a gag; other staff's unsilence within 1 h takes it back", async () => {
		const [mod, admin, player] = [
			await makeXpUser("mod"),
			await makeXpUser("admin"),
			await makeXpUser(),
		];
		const silence = {
			action: "silence" as const,
			actorId: mod.userId,
			at,
			eventId: eventId(),
			targetSteamId: player.steamId,
			where: WHERE,
		};
		await adminXpForCommAction(silence);
		const rows = await AdminXpEventModel.find({ userId: mod.userId }).lean();
		expect(rows.map((r) => r.source).sort()).toEqual(["gag", "mute"]);
		// The same-target rule pays the first of the two.
		expect(await xpOf(mod.userId)).toBe(8);
		await adminXpForCommAction({
			...silence,
			action: "unsilence",
			actorId: admin.userId,
			at: later(20 * MIN),
			eventId: eventId(),
		});
		expect(await xpOf(mod.userId)).toBe(0);
	});

	test("an own unmute after 10 minutes, or another's after 1 h, keeps the XP", async () => {
		const [mod, admin, player] = [
			await makeXpUser("mod"),
			await makeXpUser("admin"),
			await makeXpUser(),
		];
		const mute = {
			action: "mute" as const,
			actorId: mod.userId,
			at,
			eventId: eventId(),
			targetSteamId: player.steamId,
			where: WHERE,
		};
		await adminXpForCommAction(mute);
		await adminXpForCommAction({
			...mute,
			action: "unmute",
			at: later(15 * MIN),
			eventId: eventId(),
		});
		await adminXpForCommAction({
			...mute,
			action: "unmute",
			actorId: admin.userId,
			at: later(2 * 60 * MIN),
			eventId: eventId(),
		});
		// An ungag finds no gag to take back.
		await adminXpForCommAction({
			...mute,
			action: "ungag",
			actorId: admin.userId,
			at: later(MIN),
			eventId: eventId(),
		});
		expect(await xpOf(mod.userId)).toBe(8);
	});

	test("an own ungag within 10 minutes takes the gag back", async () => {
		const [mod, player] = [await makeXpUser("mod"), await makeXpUser()];
		const gag = {
			action: "gag" as const,
			actorId: mod.userId,
			at,
			eventId: eventId(),
			targetSteamId: player.steamId,
			where: WHERE,
		};
		await adminXpForCommAction(gag);
		expect(await xpOf(mod.userId)).toBe(8);
		await adminXpForCommAction({
			...gag,
			action: "ungag",
			at: later(5 * MIN),
			eventId: eventId(),
		});
		expect(await xpOf(mod.userId)).toBe(0);
	});
});
