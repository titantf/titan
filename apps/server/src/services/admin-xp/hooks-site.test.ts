// Admin XP website hooks (#1164): a ticket closed with an outcome pays its
// closer once and a staff reopen takes it back; a gallery decision pays once;
// a staff removal pays once and a restore takes it back.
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
const { storeOf } = await import("../support/cases");
const {
	adminXpForGallery,
	adminXpForRemoval,
	adminXpForReport,
	adminXpRemovalRestored,
	adminXpReportsReopened,
	ticketHasOutcome,
} = await import("./hooks-site");
const { makeXpUser } = await import("./testing");

const at = new Date("2026-12-20T12:00:00Z");
let ticketSeq = 90_000;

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

async function ticket(
	owner: XpUser,
	category: string,
	ref?: { id: string; type: string }
): Promise<number> {
	ticketSeq += 1;
	await storeOf(category).records.collection.insertOne({
		category,
		createdAt: at,
		message: "test",
		number: ticketSeq,
		ref,
		status: 1,
		steamId: owner.steamId,
		subject: "test",
		updatedAt: at,
		userId: owner.userId,
	});
	return ticketSeq;
}

describe("ticketHasOutcome", () => {
	const row = (category: string, type?: string) => ({
		category,
		number: 1,
		ref: type ? { type } : null,
		userId: new mongoose.Types.ObjectId(),
	});

	test("a report always has one", () => {
		expect(ticketHasOutcome(row("Cheating"), false)).toBe(true);
		expect(ticketHasOutcome(row("Report Post", "post"), false)).toBe(true);
		expect(ticketHasOutcome(row("Server Bug"), false)).toBe(true);
	});

	test("another ticket only once staff answered it", () => {
		expect(ticketHasOutcome(row("General"), false)).toBe(false);
		expect(ticketHasOutcome(row("General"), true)).toBe(true);
	});

	test("ban appeals never (they pay as appeals)", () => {
		expect(ticketHasOutcome(row("Appeal a Ban"), true)).toBe(false);
	});
});

describe("tickets", () => {
	test("a closed report pays once; a staff reopen takes it back for good", async () => {
		const mod = await makeXpUser("mod");
		const player = await makeXpUser();
		const n = await ticket(player, "Player Report", {
			id: "x",
			type: "player",
		});
		await adminXpForReport(n, mod.userId, { at });
		await adminXpForReport(n, mod.userId, { at });
		expect(await xpOf(mod.userId)).toBe(20);
		await adminXpReportsReopened([n], "reopened by staff", at);
		expect(await xpOf(mod.userId)).toBe(0);
		await adminXpForReport(n, mod.userId, { at });
		expect(await xpOf(mod.userId)).toBe(0);
	});

	test("not by staff, not answered, or a staff ticket: nothing", async () => {
		const mod = await makeXpUser("mod");
		const admin = await makeXpUser("admin");
		const player = await makeXpUser();
		const general = await ticket(player, "General");
		await adminXpForReport(general, null, { answered: true, at });
		await adminXpForReport(general, mod.userId, { at });
		const own = await ticket(admin, "Player Report");
		await adminXpForReport(own, mod.userId, { at });
		expect(await xpOf(mod.userId)).toBe(0);
		await adminXpForReport(general, mod.userId, { answered: true, at });
		expect(await xpOf(mod.userId)).toBe(20);
	});

	test("a player is not staff: closing pays nothing", async () => {
		const player = await makeXpUser();
		const other = await makeXpUser();
		const n = await ticket(other, "Cheating");
		await adminXpForReport(n, player.userId, { at });
		expect(await AdminXpEventModel.countDocuments({})).toBe(0);
	});
});

describe("gallery", () => {
	test("a decision pays once per submission", async () => {
		const mod = await makeXpUser("mod");
		const player = await makeXpUser();
		const input = {
			at,
			decision: "accepted" as const,
			player: { steamId: player.steamId, userId: player.userId },
			staffId: mod.userId,
			submissionId: String(new mongoose.Types.ObjectId()),
		};
		await adminXpForGallery(input);
		await adminXpForGallery(input);
		expect(await xpOf(mod.userId)).toBe(6);
	});
});

describe("removals", () => {
	test("a removal pays once; a restore takes it back", async () => {
		const mod = await makeXpUser("mod");
		const player = await makeXpUser();
		const id = new mongoose.Types.ObjectId();
		const input = {
			at,
			author: { steamId: player.steamId, userId: player.userId },
			id,
			kind: "forum_thread" as const,
			staffId: mod.userId,
		};
		await adminXpForRemoval(input);
		await adminXpForRemoval(input);
		expect(await xpOf(mod.userId)).toBe(5);
		await adminXpRemovalRestored("forum_thread", id, at);
		expect(await xpOf(mod.userId)).toBe(0);
		const row = await AdminXpEventModel.findOne({ kind: "revoke" }).lean();
		expect(row?.sourceId).toBe(`forum_thread:${id}`);
	});

	test("the same id of another kind is another item", async () => {
		const mod = await makeXpUser("mod");
		const a = await makeXpUser();
		const b = await makeXpUser();
		const id = new mongoose.Types.ObjectId();
		const base = { at, id, staffId: mod.userId };
		await adminXpForRemoval({ ...base, author: a, kind: "post" });
		await adminXpForRemoval({ ...base, author: b, kind: "comment" });
		expect(await xpOf(mod.userId)).toBe(10);
	});
});
