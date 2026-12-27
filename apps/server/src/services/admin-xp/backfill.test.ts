// Admin XP backfill (#1202): past work becomes ledger rows with the live
// keys and rules, marked backfill; reruns and live grants never count twice.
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
	BanModel,
	ForumThreadModel,
	GameEventModel,
	mongoose,
	ServerLogModel,
} = await import("@hype/db");
await import("../../services");
const { orderSteps, runAdminXpBackfill, summaryLine } = await import(
	"./backfill"
);
const { collectBans } = await import("./backfill-moderation");
const { collectInGameActions, parseStaffLine } = await import(
	"./backfill-ingame"
);
const { collectRemovals } = await import("./backfill-site");
const { collectServerIssues } = await import("./backfill-work");
const { discordModStep, snowflakeTime } = await import("./backfill-discord");
const { adminXpForBan } = await import("./hooks-bans");
const { adminXpForRemoval } = await import("./hooks-site");
const { makeXpUser } = await import("./testing");

const MIN = 60_000;
const DAY = 86_400_000;
const at = new Date("2026-12-10T12:00:00Z");
const later = (ms: number) => new Date(at.getTime() + ms);
const now = new Date("2026-12-20T12:00:00Z");
let seq = 0;

beforeAll(async () => {
	await resetTestDatabase();
}, 120_000);

beforeEach(async () => {
	await Promise.all([
		AdminXpEventModel.deleteMany({}),
		BanModel.collection.deleteMany({}),
		ForumThreadModel.collection.deleteMany({}),
		GameEventModel.collection.deleteMany({}),
		ServerLogModel.collection.deleteMany({}),
	]);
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

async function insertBan(
	by: XpUser,
	player: XpUser,
	createdAt: Date,
	revoked?: { at: Date; by?: XpUser }
) {
	const _id = new mongoose.Types.ObjectId();
	await BanModel.collection.insertOne({
		_id,
		bannedById: by.userId,
		createdAt,
		reason: "test",
		revokedAt: revoked?.at ?? null,
		revokedById: revoked?.by?.userId ?? null,
		steamId: player.steamId,
		updatedAt: createdAt,
		userId: player.userId,
	});
	return String(_id);
}

/** An in-game staff log line (`LogAction`), as titan-admin and the old servers wrote it. */
async function insertComm(
	by: XpUser,
	verb: string,
	target: XpUser,
	createdAt: Date
) {
	seq += 1;
	await ServerLogModel.collection.insertOne({
		createdAt,
		hostname: "Test server",
		message: `"staff<${seq}><${by.steamId}><Red>" ${verb} "player<${seq + 1}><${target.steamId}><Blue>"`,
		name: "staff",
		status: "optional",
		steamId: by.steamId,
	});
}

describe("runAdminXpBackfill", () => {
	test("a dry run reads the steps and writes nothing", async () => {
		const mod = await makeXpUser("mod");
		const player = await makeXpUser();
		await insertBan(mod, player, at);
		const s = await runAdminXpBackfill({ collectors: [collectBans], now });
		expect(s.write).toBe(false);
		expect(s.steps).toBe(1);
		expect(s.perSource.ban?.steps).toBe(1);
		expect(s.line).toContain("dry run");
		expect(await AdminXpEventModel.countDocuments({})).toBe(0);
	});

	test("bans pay as backfill rows once; a rerun writes nothing", async () => {
		const mod = await makeXpUser("mod");
		const player = await makeXpUser();
		const banId = await insertBan(mod, player, at);
		const first = await runAdminXpBackfill({
			collectors: [collectBans],
			now,
			write: true,
		});
		expect(first.written).toBe(1);
		expect(first.perSource.ban?.xp).toBe(15);
		const row = await AdminXpEventModel.findOne({ sourceId: banId }).lean();
		expect(row?.backfill).toBe(true);
		expect(row?.createdAt.getTime()).toBe(at.getTime());
		const again = await runAdminXpBackfill({
			collectors: [collectBans],
			now,
			write: true,
		});
		expect(again.written).toBe(0);
		expect(again.skipped).toBe(1);
		expect(await xpOf(mod.userId)).toBe(15);
		expect(
			await ServerLogModel.countDocuments({ name: "Admin XP backfill" })
		).toBeGreaterThanOrEqual(2);
	});

	test("a ban the live hook already paid is skipped (same key)", async () => {
		const mod = await makeXpUser("mod");
		const player = await makeXpUser();
		const banId = await insertBan(mod, player, at);
		await adminXpForBan({
			actorId: mod.userId,
			at,
			banId,
			label: "x",
			target: { steamId: player.steamId },
		});
		const s = await runAdminXpBackfill({
			collectors: [collectBans],
			now,
			write: true,
		});
		expect(s.written).toBe(0);
		expect(s.skipped).toBe(1);
		expect(await xpOf(mod.userId)).toBe(15);
	});

	test("lifted bans follow the live take-back rules", async () => {
		const mod = await makeXpUser("mod");
		const admin = await makeXpUser("admin");
		const a = await makeXpUser();
		const b = await makeXpUser();
		// Lifted by other staff within a day: taken back.
		await insertBan(mod, a, at, { at: later(2 * 60 * MIN), by: admin });
		// Lifted by other staff after two days: kept.
		await insertBan(mod, b, later(MIN), { at: later(2 * DAY), by: admin });
		const s = await runAdminXpBackfill({
			collectors: [collectBans],
			now,
			write: true,
		});
		expect(await xpOf(mod.userId)).toBe(15);
		expect(s.perSource.ban?.xp).toBe(15);
		expect(await AdminXpEventModel.countDocuments({ kind: "revoke" })).toBe(1);
	});

	test("repeat decay and the daily cap match the live hooks", async () => {
		const mod = await makeXpUser("mod");
		const players = await Promise.all(
			Array.from({ length: 40 }, () => makeXpUser())
		);
		const ids: string[] = [];
		for (const [i, player] of players.entries()) {
			// biome-ignore lint/performance/noAwaitInLoops: rows in order
			ids.push(await insertBan(mod, player, later(i * MIN)));
		}
		await runAdminXpBackfill({ collectors: [collectBans], now, write: true });
		const backfilled = await xpOf(mod.userId);
		await AdminXpEventModel.deleteMany({});
		for (const [i, player] of players.entries()) {
			// biome-ignore lint/performance/noAwaitInLoops: live order matters
			await adminXpForBan({
				actorId: mod.userId,
				at: later(i * MIN),
				banId: ids[i] ?? "",
				label: "x",
				target: { steamId: player.steamId },
			});
		}
		expect(backfilled).toBe(await xpOf(mod.userId));
		expect(backfilled).toBeLessThan(40 * 15);
	});

	test("an unmute by other staff within the hour takes the mute back once", async () => {
		const mod = await makeXpUser("mod");
		const admin = await makeXpUser("admin");
		const player = await makeXpUser();
		const other = await makeXpUser();
		await insertComm(mod, "muted", player, at);
		await insertComm(admin, "unmuted", player, later(10 * MIN));
		await insertComm(mod, "muted", other, later(3 * 60 * MIN));
		const run = () =>
			runAdminXpBackfill({
				collectors: [collectInGameActions],
				now,
				write: true,
			});
		await run();
		const after = await xpOf(mod.userId);
		expect(after).toBe(8);
		const again = await run();
		expect(again.written).toBe(0);
		expect(await xpOf(mod.userId)).toBe(after);
		expect(await AdminXpEventModel.countDocuments({ kind: "revoke" })).toBe(1);
	});

	test("removals: still removed pays, removed then restored nets zero", async () => {
		const mod = await makeXpUser("mod");
		// Three authors: the same-target rule would zero repeats on one.
		const [author, other, third] = await Promise.all([
			makeXpUser(),
			makeXpUser(),
			makeXpUser(),
		]);
		const kept = new mongoose.Types.ObjectId();
		const restored = new mongoose.Types.ObjectId();
		await ForumThreadModel.collection.insertOne({
			_id: kept,
			authorId: author.userId,
			createdAt: at,
			deleted: 2,
			deletedAt: later(MIN),
			deletedById: mod.userId,
			steamId: author.steamId,
		});
		await adminXpForRemoval({
			at: later(MIN),
			author: { steamId: other.steamId, userId: other.userId },
			id: new mongoose.Types.ObjectId(),
			kind: "post",
			staffId: mod.userId,
		});
		const label = `"${third.steamId}"`;
		await ServerLogModel.create([
			{
				actorId: mod.userId,
				createdAt: later(2 * MIN),
				hostname: "Website",
				message: `"mod <><>" deleted forum thread ${String(restored)} by ${label}`,
				name: "mod",
			},
			{
				actorId: mod.userId,
				createdAt: later(3 * MIN),
				hostname: "Website",
				message: `"mod <><>" restored forum thread ${String(restored)} by ${label}`,
				name: "mod",
			},
		]);
		const s = await runAdminXpBackfill({
			collectors: [collectRemovals],
			now,
			write: true,
		});
		// 5 (live post) + 5 (kept thread) + 5 - 5 (restored thread).
		expect(await xpOf(mod.userId)).toBe(10);
		expect(s.perSource.removal?.xp).toBe(5);
	});

	test("server issues without a GitHub token are skipped with a note", async () => {
		const s = await runAdminXpBackfill({
			collectors: [collectServerIssues],
			issues: { token: "" },
			now,
			write: false,
		});
		expect(s.steps).toBe(0);
		expect(s.line).toContain("no GITHUB_ISSUES_TOKEN");
	});
});

describe("in-game staff log lines", () => {
	test("parses the actor, verb and target of a LogAction line", () => {
		const line = parseStaffLine(
			'"Admin<12><[U:1:123]><Red>" gagged "Player<15><STEAM_0:1:456><Blue>"'
		);
		expect(line?.action).toEqual({ kind: "grant", sources: ["gag"] });
		expect(line?.actorSteamId).toBe("76561197960265851");
		expect(line?.targetSteamId).toBe("76561197960266641");
		expect(
			parseStaffLine('"A<1><[U:1:1]><>" silenced "B<2><[U:1:2]><>"')?.action
		).toEqual({ kind: "grant", sources: ["mute", "gag"] });
		expect(
			parseStaffLine('"A<1><[U:1:1]><>" unmuted "B<2><[U:1:2]><>"')?.action
		).toEqual({ kind: "undo", sources: ["mute"] });
		expect(
			parseStaffLine('"A<1><[U:1:1]><>" kicked "B<2><[U:1:2]><>"')?.action
		).toEqual({ kind: "grant", sources: ["kick"] });
		expect(
			parseStaffLine('"A<1><[U:1:1]><>" slapped "B<2><[U:1:2]><>"')
		).toBeNull();
	});

	test("kicks and warnings pay by SteamID; a line the live hook paid is skipped", async () => {
		const mod = await makeXpUser("mod");
		const [a, b] = await Promise.all([makeXpUser(), makeXpUser()]);
		await insertComm(mod, "kicked", a, at);
		await insertComm(mod, "warned", b, later(MIN));
		// The live hook paid the warning at the same instant (game event key).
		await AdminXpEventModel.collection.insertOne({
			backfill: false,
			createdAt: later(MIN),
			key: "warn:live-event:grant",
			kind: "grant",
			reason: "warned",
			revokedAt: null,
			source: "warn",
			sourceId: "live-event",
			target: b.steamId,
			updatedAt: later(MIN),
			userId: mod.userId,
			where: "Test server",
			xp: 3,
		});
		const s = await runAdminXpBackfill({
			collectors: [collectInGameActions],
			now,
			write: true,
		});
		expect(s.written).toBe(1);
		expect(s.perSource.kick?.written).toBe(1);
		expect(s.skipped).toBe(1);
	});
});

describe("Discord moderation", () => {
	const ctxFor = (discordId: string, userId: string) =>
		({
			staffByDiscordId: new Map([[discordId, userId]]),
		}) as unknown as Parameters<typeof discordModStep>[0];
	const id = "1300000000000000000";

	test("pays the linked staff actor of a ban or timeout, not of other member updates", () => {
		const ctx = ctxFor("42", "u1");
		const ban = discordModStep(ctx, {
			action_type: 22,
			id,
			target_id: "7",
			user_id: "42",
		});
		expect(ban?.source).toBe("discord_mod");
		expect(ban?.at.getTime()).toBe(snowflakeTime(id).getTime());
		const nick = discordModStep(ctx, {
			action_type: 24,
			changes: [{ key: "nick", new_value: "x" }],
			id,
			target_id: "7",
			user_id: "42",
		});
		expect(nick).toBeNull();
		const timeout = discordModStep(ctx, {
			action_type: 24,
			changes: [{ key: "communication_disabled_until", new_value: "2026" }],
			id,
			target_id: "7",
			user_id: "42",
		});
		expect(timeout?.kind).toBe("grant");
	});

	test("skips actors who are not staff and actions on staff", () => {
		const ctx = ctxFor("42", "u1");
		expect(
			discordModStep(ctx, { action_type: 22, id, target_id: "7", user_id: "9" })
		).toBeNull();
		expect(
			discordModStep(ctx, {
				action_type: 20,
				id,
				target_id: "42",
				user_id: "42",
			})
		).toBeNull();
	});
});

describe("orderSteps", () => {
	test("oldest first, grants before take-backs at the same instant", () => {
		const step = (ms: number, kind: "grant" | "revoke") => ({
			at: new Date(ms),
			kind,
			run: () => Promise.resolve({ status: "written" as const }),
			source: "ban" as const,
		});
		const sorted = orderSteps([
			step(2, "grant"),
			step(1, "revoke"),
			step(1, "grant"),
		]);
		expect(sorted.map((s) => `${s.at.getTime()}${s.kind}`)).toEqual([
			"1grant",
			"1revoke",
			"2grant",
		]);
	});
});

describe("summaryLine", () => {
	test("staff, rows written / skipped and XP per source", () => {
		const line = summaryLine({
			earners: 2,
			failed: 0,
			ineligible: 1,
			notes: [],
			perSource: {
				ban: { steps: 3, written: 2, xp: 30 },
				mute: { steps: 1, written: 1, xp: 8 },
			},
			skipped: 4,
			staff: 5,
			steps: 9,
			titles: null,
			write: true,
			written: 3,
		});
		expect(line).toContain("5 staff (2 earned)");
		expect(line).toContain("3 rows written, 5 skipped");
		expect(line).toContain("ban 30, mute 8");
	});
});
