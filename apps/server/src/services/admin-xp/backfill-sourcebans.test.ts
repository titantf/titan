// SourceBans bans in the admin XP backfill (#1202): the archive names who gave
// each ban, and the unsigned bulk lift of 14 Dec 2026 takes no XP back.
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

const { AdminXpEventModel, BanModel, mongoose } = await import("@hype/db");
await import("../../services");
const { runAdminXpBackfill } = await import("./backfill");
const { collectBans } = await import("./backfill-moderation");
const { makeXpUser } = await import("./testing");

const DAY = 86_400_000;
const BULK_LIFT = new Date("2026-12-14T04:27:46.312Z");
const START = new Date("2025-03-01T00:00:00Z");
const now = new Date("2026-12-22T12:00:00Z");
const STEAM64_BASE = 76_561_197_960_265_728n;

const steam2 = (steamId: string) => {
	const account = BigInt(steamId) - STEAM64_BASE;
	return `STEAM_0:${account % 2n}:${account / 2n}`;
};
const seconds = (date: Date) => date.getTime() / 1000;
const admins = () => mongoose.connection.collection("legacy_bans_admins");
const archive = () => mongoose.connection.collection("legacy_bans_bans");

let bid = 0;

beforeAll(async () => {
	await resetTestDatabase();
}, 120_000);

beforeEach(async () => {
	bid = 0;
	await Promise.all([
		AdminXpEventModel.deleteMany({}),
		BanModel.collection.deleteMany({}),
		admins().deleteMany({}),
		archive().deleteMany({}),
	]);
});

afterAll(async () => {
	await Promise.all([admins().deleteMany({}), archive().deleteMany({})]);
	await clearTestDatabase();
	await mongoose.disconnect();
});

const makeAdmin = async (aid: number, user: XpUser) => {
	await admins().insertOne({ aid, authid: steam2(user.steamId) });
};

/** A ban in the archive and, unless `row` is null, on the site. */
async function insertBan(
	aid: number,
	player: XpUser,
	copy: Record<string, unknown> = {},
	row: Record<string, unknown> | null = {}
) {
	bid += 1;
	const createdAt = new Date(START.getTime() + bid * 2 * DAY);
	await archive().insertOne({
		aid,
		authid: steam2(player.steamId),
		bid,
		created: seconds(createdAt),
		ends: seconds(createdAt) + 3600,
		length: 3600,
		RemoveType: "E",
		reason: "aimbot",
		...copy,
	});
	if (row) {
		await BanModel.collection.insertOne({
			createdAt,
			reason: "aimbot",
			sbppId: bid,
			steamId: player.steamId,
			...row,
		});
	}
	return createdAt;
}

const run = (write = true) =>
	runAdminXpBackfill({ collectors: [collectBans], now, write });

const xpOf = async (user: XpUser) =>
	(await AdminXpEventModel.find({ userId: user.userId }).lean()).reduce(
		(sum, r) => sum + r.xp,
		0
	);

describe("SourceBans bans", () => {
	test("pay the archive's issuer once, also after the bulk lift", async () => {
		const mod = await makeXpUser("mod");
		await makeAdmin(3, mod);
		const [a, b, c] = await Promise.all([
			makeXpUser(),
			makeXpUser(),
			makeXpUser(),
		]);
		await insertBan(3, a);
		await insertBan(3, b, {}, { revokedAt: BULK_LIFT });
		await insertBan(3, c, {}, null);

		const dry = await run(false);
		expect(dry.line).toContain("SourceBans bans: 3 by site staff, 0 skipped");
		expect(await AdminXpEventModel.countDocuments({})).toBe(0);

		const first = await run();
		expect(first.line).toContain("SourceBans bans: 3 paid");
		expect(await xpOf(mod)).toBe(45);
		expect(await AdminXpEventModel.countDocuments({ kind: "revoke" })).toBe(0);

		const again = await run();
		expect(again.written).toBe(0);
		expect(again.line).toContain("3 already counted");
		expect(await xpOf(mod)).toBe(45);
	});

	test("the archive wins over the account on the ban row", async () => {
		const [mod, other, player] = await Promise.all([
			makeXpUser("mod"),
			makeXpUser("mod"),
			makeXpUser(),
		]);
		await makeAdmin(3, mod);
		await insertBan(3, player, {}, { bannedById: other.userId });
		await run();
		expect(await xpOf(mod)).toBe(15);
		expect(await xpOf(other)).toBe(0);
	});

	test("former staff, the console and bans on staff pay nothing", async () => {
		const [mod, former, colleague, player] = await Promise.all([
			makeXpUser("mod"),
			makeXpUser(),
			makeXpUser("mod"),
			makeXpUser(),
		]);
		await makeAdmin(3, mod);
		await makeAdmin(4, former);
		await insertBan(4, player);
		await insertBan(0, player);
		await insertBan(3, colleague);
		const s = await run();
		expect(await AdminXpEventModel.countDocuments({})).toBe(0);
		expect(s.line).toContain("0 paid");
		expect(s.line).toContain("1 not site staff");
		expect(s.line).toContain("1 no issuer");
		expect(s.line).toContain("1 own ban or staff banned");
	});

	test("a ban SourceBans lifted on appeal earns nothing", async () => {
		const mod = await makeXpUser("mod");
		const other = await makeXpUser("mod");
		const [a, b] = await Promise.all([makeXpUser(), makeXpUser()]);
		await makeAdmin(3, mod);
		await makeAdmin(5, other);
		const removed = (days: number, ureason: string) => ({
			RemovedBy: 5,
			RemovedOn: seconds(START) + (days * DAY) / 1000,
			RemoveType: "U",
			ureason,
		});
		await insertBan(3, a, removed(60, "Appeal accepted"));
		// Lifted long after for another reason: the XP stays, as it does live.
		await insertBan(3, b, removed(60, "served long enough"));
		const s = await run();
		expect(await xpOf(mod)).toBe(15);
		expect(s.line).toContain("2 paid, 1 of them taken back as lifted");
	});
});
