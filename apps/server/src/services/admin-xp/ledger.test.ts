// Admin XP ledger (#1164): grants follow the rules (staff only, not on
// yourself, bots or staff, first action on a target pays, diminishing
// returns, daily cap), replays never pay twice, take-backs cancel a grant,
// every XP move writes a staff audit line, and badges read the ledger.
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

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { AdminXpEventModel, mongoose, ServerLogModel, UserModel } = await import(
	"@hype/db"
);
await import("../../services");
const { grantAdminXp, takeBackAdminXp } = await import("./ledger");
const { adminBadgesBySteamId, adminBadgesFor, profileAdminBadge } =
	await import("./badge");
const { adminXpLeaderboard, adminXpOf } = await import("./summary");
const { makeXpUser } = await import("./testing");

type XpUser = Awaited<ReturnType<typeof makeXpUser>>;

const HOUR = 3_600_000;
const at = new Date("2026-12-20T12:00:00Z");

beforeAll(async () => {
	await resetTestDatabase();
}, 120_000);

beforeEach(async () => {
	await AdminXpEventModel.deleteMany({});
	await ServerLogModel.deleteMany({});
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

let n = 0;
const ban = (staff: XpUser, target: XpUser | null, when = at) => {
	n += 1;
	return grantAdminXp({
		at: when,
		reason: "banned a player",
		source: "ban",
		sourceId: `ban-${n}`,
		target: target ? { steamId: target.steamId } : { steamId: null },
		userId: staff.userId,
	});
};

const total = async (user: XpUser) => {
	const rows = await AdminXpEventModel.find({ userId: user.userId }).lean();
	return rows.reduce((sum, r) => sum + r.xp, 0);
};

describe("grantAdminXp", () => {
	test("pays a staff member the base XP once and logs it", async () => {
		const [mod, player] = [await makeXpUser("mod"), await makeXpUser()];
		const input = {
			at,
			reason: 'banned "x"',
			source: "ban" as const,
			sourceId: "once",
			target: { steamId: player.steamId },
			userId: mod.userId,
		};
		expect(await grantAdminXp(input)).toEqual({ status: "granted", xp: 15 });
		expect(await grantAdminXp(input)).toEqual({ status: "duplicate", xp: 0 });
		expect(await total(mod)).toBe(15);
		const log = await ServerLogModel.findOne({ actorId: mod.userId }).lean();
		expect(log?.message).toContain('earned 15 team XP: banned "x"');
	});

	test("players, yourself, bots and other staff earn nothing", async () => {
		const [mod, admin, player] = [
			await makeXpUser("mod"),
			await makeXpUser("admin"),
			await makeXpUser(),
		];
		expect((await ban(player, mod)).status).toBe("not_staff");
		expect((await ban(mod, mod)).status).toBe("self");
		expect((await ban(mod, null)).status).toBe("bot");
		expect((await ban(mod, admin)).status).toBe("staff_target");
		expect(await AdminXpEventModel.countDocuments()).toBe(0);
		expect(await ServerLogModel.countDocuments()).toBe(0);
	});

	test("only the first action on a target within 24 h pays", async () => {
		const [mod, player] = [await makeXpUser("mod"), await makeXpUser()];
		expect((await ban(mod, player)).xp).toBe(15);
		expect(await ban(mod, player, new Date(at.getTime() + HOUR))).toEqual({
			status: "granted",
			xp: 0,
		});
		const later = new Date(at.getTime() + 25 * HOUR);
		expect((await ban(mod, player, later)).xp).toBe(15);
	});

	test("diminishing returns per source and the daily cap", async () => {
		const mod = await makeXpUser("mod");
		const paid: number[] = [];
		for (let i = 0; i < 40; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: each grant reads the ones before
			const target = await makeXpUser();
			paid.push((await ban(mod, target, new Date(at.getTime() + i))).xp);
		}
		expect(paid.slice(0, 10)).toEqual(new Array(10).fill(15));
		expect(paid.slice(10, 20)).toEqual(new Array(10).fill(7));
		expect(paid.slice(20, 40)).toEqual(new Array(20).fill(3));
		// 150 + 70 + 60 = 280 under the cap; appeals fill it to 400.
		for (let i = 0; i < 10; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: each grant reads the ones before
			const target = await makeXpUser();
			await grantAdminXp({
				at: new Date(at.getTime() + 100 + i),
				reason: "appeal",
				source: "appeal",
				sourceId: `cap-${i}`,
				target: { userId: target.userId },
				userId: mod.userId,
			});
		}
		expect(await total(mod)).toBe(400);
		// The next UTC day starts afresh.
		const tomorrow = new Date(at.getTime() + 24 * HOUR);
		expect((await ban(mod, await makeXpUser(), tomorrow)).xp).toBe(15);
	});
});

describe("takeBackAdminXp", () => {
	test("a negative row cancels the grant once, with an audit line", async () => {
		const [mod, player] = [await makeXpUser("mod"), await makeXpUser()];
		await grantAdminXp({
			at,
			reason: "banned",
			source: "ban",
			sourceId: "lift-me",
			target: { steamId: player.steamId },
			userId: mod.userId,
		});
		const input = {
			reason: "ban lifted on appeal",
			source: "ban" as const,
			sourceId: "lift-me",
		};
		expect(await takeBackAdminXp(input)).toBe(15);
		expect(await takeBackAdminXp(input)).toBe(0);
		expect(await total(mod)).toBe(0);
		const grant = await AdminXpEventModel.findOne({
			key: "ban:lift-me:grant",
		}).lean();
		expect(grant?.revokedAt).toBeInstanceOf(Date);
		const lines = await ServerLogModel.find({ actorId: mod.userId }).lean();
		expect(lines.map((l) => l.message).join("\n")).toContain(
			"lost 15 team XP: ban lifted on appeal"
		);
	});

	test("an undone action pays when it is done again", async () => {
		const [mod, player] = [await makeXpUser("mod"), await makeXpUser()];
		const minute = (m: number) => new Date(at.getTime() + m * 60_000);
		expect((await ban(mod, player)).xp).toBe(15);
		await takeBackAdminXp({
			at: minute(3),
			reason: "own ban lifted within 10 minutes",
			source: "ban",
			sourceId: `ban-${n}`,
		});
		// Another kind of action on the player still pays nothing.
		const appeal = await grantAdminXp({
			at: minute(4),
			reason: "appeal",
			source: "appeal",
			sourceId: "undone-appeal",
			target: { steamId: player.steamId },
			userId: mod.userId,
		});
		expect(appeal.xp).toBe(0);
		expect((await ban(mod, player, minute(5))).xp).toBe(15);
		// That ban stands, so the next one is a repeat.
		expect((await ban(mod, player, minute(6))).xp).toBe(0);
		expect(await total(mod)).toBe(15);
	});

	test("nothing to take back without a paid grant", async () => {
		expect(
			await takeBackAdminXp({ reason: "x", source: "ban", sourceId: "none" })
		).toBe(0);
	});
});

describe("badges and summaries", () => {
	test("current staff with XP get a badge; the level is for staff", async () => {
		const [mod, gone, fresh, player] = [
			await makeXpUser("mod"),
			await makeXpUser("mod"),
			await makeXpUser("admin"),
			await makeXpUser(),
		];
		await ban(mod, player);
		await ban(gone, player);
		await UserModel.updateOne({ _id: gone.userId }, { $set: { role: "user" } });
		const ids = [mod.id, gone.id, fresh.id, player.id];
		const publicView = await adminBadgesFor(ids, { viewerIsStaff: false });
		expect([...publicView.keys()]).toEqual([mod.id]);
		expect(publicView.get(mod.id)).toEqual({
			rank: "recruit",
			rankName: "Recruit",
		});
		const staffView = await adminBadgesBySteamId([mod.steamId], {
			viewerIsStaff: true,
		});
		expect(staffView.get(mod.steamId)?.level).toBe(1);
	});

	test("the profile badge traces its XP per source", async () => {
		const [mod, a, b, c, d] = [
			await makeXpUser("mod"),
			await makeXpUser(),
			await makeXpUser(),
			await makeXpUser(),
			await makeXpUser(),
		];
		await ban(mod, a);
		await ban(mod, b, new Date(at.getTime() + 1));
		await ban(mod, c, new Date(at.getTime() + 2));
		// Same target within 24 h: a row that pays 0 is not counted.
		await ban(mod, a, new Date(at.getTime() + 3));
		// Another player: the same-target rule spans sources, so an appeal by
		// a player this staff member banned today pays 0.
		await grantAdminXp({
			at: new Date(at.getTime() + 4),
			reason: "appeal",
			source: "appeal",
			sourceId: "profile-appeal",
			target: { userId: d.userId },
			userId: mod.userId,
		});
		// A lifted ban: the take-back cancels the XP and the count.
		await takeBackAdminXp({
			reason: "ban lifted",
			source: "ban",
			sourceId: `ban-${n - 1}`,
		});
		const badge = await profileAdminBadge(mod.id, "mod");
		expect(badge?.xp).toBe(55);
		expect(badge?.level).toBeNumber();
		expect(badge?.bySource).toEqual([
			{ count: 1, source: "appeal", xp: 25 },
			{ count: 2, source: "ban", xp: 30 },
		]);
		expect(await profileAdminBadge(mod.id, "user")).toBeNull();
		expect(await profileAdminBadge(a.id, "mod")).toBeNull();
	});

	test("leaderboard and one staff member's rows, paged", async () => {
		const mod = await makeXpUser("root");
		for (let i = 0; i < 55; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: rows in time order
			await ban(mod, await makeXpUser(), new Date(at.getTime() + i * 1000));
		}
		const board = await adminXpLeaderboard(at);
		const mine = board.find((s) => s.userId === mod.id);
		expect(mine?.bySource).toEqual([
			{ count: 55, source: "ban", xp: mine?.xp ?? 0 },
		]);
		expect(mine?.today.xp).toBe(mine?.xp);
		const first = await adminXpOf(mod.id, { now: at });
		expect(first?.events).toHaveLength(50);
		expect(first?.nextCursor).toBeString();
		const second = await adminXpOf(mod.id, { cursor: first?.nextCursor });
		expect(second?.events).toHaveLength(5);
		expect(second?.nextCursor).toBeUndefined();
		const ids = new Set(
			[...(first?.events ?? []), ...(second?.events ?? [])].map((e) => e.id)
		);
		expect(ids.size).toBe(55);
	});
});
