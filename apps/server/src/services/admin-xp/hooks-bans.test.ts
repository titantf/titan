// Admin XP ban hooks (#1164): a ban pays its issuer, a lift on review takes
// it back at any age, a direct unban only within 24 h (someone else) or
// 10 minutes (the issuer), and a decided appeal pays its voters.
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
const { adminXpBansLifted, adminXpForAppeal, adminXpForBan, liftTakesBack } =
	await import("./hooks-bans");
const { makeXpUser } = await import("./testing");

const MIN = 60_000;
const at = new Date("2026-12-20T12:00:00Z");
const later = (ms: number) => new Date(at.getTime() + ms);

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

describe("liftTakesBack", () => {
	const issuer = new mongoose.Types.ObjectId();
	const other = new mongoose.Types.ObjectId();
	const ban = { bannedById: issuer, createdAt: at, id: "b1" };

	test("a review or appeal always takes it back", () => {
		expect(
			liftTakesBack(ban, { byId: null, review: true }, later(90 * 86_400_000))
		).toBe("ban lifted on appeal or review");
	});

	test("someone else's unban within 24 h takes it back, later not", () => {
		const how = { byId: other, review: false };
		expect(liftTakesBack(ban, how, later(23 * 60 * MIN))).toContain("24 hours");
		expect(liftTakesBack(ban, how, later(25 * 60 * MIN))).toBeNull();
	});

	test("the issuer's own unban within 10 minutes takes it back, later not", () => {
		const how = { byId: issuer, review: false };
		expect(liftTakesBack(ban, how, later(9 * MIN))).toContain("10 minutes");
		expect(liftTakesBack(ban, how, later(11 * MIN))).toBeNull();
	});
});

describe("ban hooks", () => {
	test("a ban pays the issuer; an early unban by other staff takes it back", async () => {
		const [mod, admin, player] = [
			await makeXpUser("mod"),
			await makeXpUser("admin"),
			await makeXpUser(),
		];
		const banId = String(new mongoose.Types.ObjectId());
		await adminXpForBan({
			actorId: mod.userId,
			at,
			banId,
			label: `"${player.steamId}"`,
			target: { steamId: player.steamId },
			where: "Test server",
		});
		expect(await xpOf(mod.userId)).toBe(15);
		const row = await AdminXpEventModel.findOne({ sourceId: banId }).lean();
		expect(row?.where).toBe("Test server");
		const lifted = [{ bannedById: mod.userId, createdAt: at, id: banId }];
		await adminXpBansLifted(
			lifted,
			{ byId: admin.userId, review: false },
			later(MIN)
		);
		expect(await xpOf(mod.userId)).toBe(0);
	});

	test("an old ban lifted directly keeps its XP", async () => {
		const [mod, admin, player] = [
			await makeXpUser("mod"),
			await makeXpUser("admin"),
			await makeXpUser(),
		];
		const banId = String(new mongoose.Types.ObjectId());
		await adminXpForBan({
			actorId: mod.userId,
			at,
			banId,
			label: "x",
			target: { steamId: player.steamId },
		});
		const lifted = [{ bannedById: mod.userId, createdAt: at, id: banId }];
		await adminXpBansLifted(
			lifted,
			{ byId: admin.userId, review: false },
			later(2 * 86_400_000)
		);
		expect(await xpOf(mod.userId)).toBe(15);
	});

	test("a decided appeal pays each voter and the deciding root once", async () => {
		const [a, b, root, player] = [
			await makeXpUser("mod"),
			await makeXpUser("admin"),
			await makeXpUser("root"),
			await makeXpUser(),
		];
		const input = {
			at,
			caseId: String(new mongoose.Types.ObjectId()),
			deciderId: root.userId,
			outcome: "upheld" as const,
			player: { name: "p", steamId: player.steamId, userId: player.userId },
			voterIds: [a.userId, b.userId, a.userId],
		};
		await adminXpForAppeal(input);
		await adminXpForAppeal(input);
		expect(await xpOf(a.userId)).toBe(25);
		expect(await xpOf(b.userId)).toBe(25);
		expect(await xpOf(root.userId)).toBe(25);
		expect(await AdminXpEventModel.countDocuments({ source: "appeal" })).toBe(
			3
		);
	});
});
