// bun test apps/server/src/services/support/hero-application.test.ts
// Hero applications: who may apply, the ticket they open and the candidate
// board. Runs against the local replica set (transactions) in a throwaway
// database, like candidates.test.ts.
import {
	afterAll,
	beforeAll,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { questionsOf } from "@hype/contracts/staff-application-questions";
import {
	mongoose,
	ProfileModel,
	ServerPlaytimeModel,
	StaffApplicationModel,
	StaffApplicationVoteModel,
	SupportTicketModel,
	TICKET_STATUS,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { categoryGroup } from "./categories";
import { SupportError } from "./errors";
import type { StaffApplicationInput } from "./submissions";
import {
	applicationOverview,
	getCandidate,
	listCandidates,
	raiseConcern,
	staffApplicationMarkdown,
	submitStaffApplication,
	supportCandidate,
} from "./submissions";
import type { Actor } from "./tickets";

const DB_URL = process.env.SUPPORT_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;
const DAY = 86_400_000;
setDefaultTimeout(60_000);

let seq = 0;
/** A player a year old with 50 hours on titan servers. */
async function player(role = "user"): Promise<Actor> {
	seq += 1;
	const userId = new mongoose.Types.ObjectId();
	const steamId = `7656119800100${String(seq).padStart(4, "0")}`;
	await ProfileModel.create({
		joinedAt: new Date(Date.now() - 365 * DAY),
		name: `H${seq}`,
		steamId,
		userId,
	});
	await ServerPlaytimeModel.create({ steamId, total: 50 * 3600, userId });
	return { name: `H${seq}`, role, steamId, userId: userId.toHexString() };
}

/** Every Hero question answered, as the route hands it to the service. */
const heroInput = (
	pitch = "I report every exploit I find."
): StaffApplicationInput => ({
	answers: Object.fromEntries(
		questionsOf("hero").map((q) => [q.key, `answer to ${q.key}`])
	),
	availability: null,
	listed: pitch.length > 0,
	pitch,
});

const code = async (p: Promise<unknown>) => {
	try {
		await p;
		return null;
	} catch (e) {
		return e instanceof SupportError ? e.code : String(e);
	}
};

beforeAll(async () => {
	process.env.NODE_ENV = "test";
	await mongoose.connect(DB_URL);
	await resetTestDatabase();
	await Promise.all(
		[
			ProfileModel,
			StaffApplicationModel,
			StaffApplicationVoteModel,
			SupportTicketModel,
		].map((m) => m.createIndexes())
	);
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("who may apply for Hero", () => {
	test("players may; moderators, admins and root may not", async () => {
		expect((await applicationOverview(await player())).positions.hero).toEqual({
			canApply: true,
			reason: null,
		});
		for (const role of ["mod", "admin", "root"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one staff member at a time keeps the cases readable
			const staff = await player(role);
			const state = (await applicationOverview(staff)).positions.hero;
			expect(state.canApply).toBe(false);
			expect(state.reason).toBe("Staff can't apply for Hero.");
			expect(
				await code(submitStaffApplication(staff, "hero", heroInput()))
			).toBe("FORBIDDEN");
		}
	});

	test("an open application blocks a second one, of any position", async () => {
		const user = await player();
		await submitStaffApplication(user, "hero", heroInput());
		const overview = await applicationOverview(user);
		expect(overview.positions.hero.canApply).toBe(false);
		expect(overview.positions.moderator.canApply).toBe(false);
		expect(await code(submitStaffApplication(user, "hero", heroInput()))).toBe(
			"APPLICATION_PENDING"
		);
		const mod = await player();
		await submitStaffApplication(mod, "moderator", {
			...heroInput(""),
			answers: {},
			availability: {
				english: 70,
				stopWeekdays: "22:00",
				stopWeekends: "23:00",
				weekdays: "18:00",
				weekends: "10:00",
			},
		});
		expect(await code(submitStaffApplication(mod, "hero", heroInput()))).toBe(
			"APPLICATION_PENDING"
		);
	});
});

describe("a Hero application", () => {
	test("opens a Hero ticket in the applications group", async () => {
		const user = await player();
		const res = await submitStaffApplication(user, "hero", heroInput());
		const ticket = await SupportTicketModel.findOne({
			number: res.number,
		}).lean();
		expect(ticket?.category).toBe("Hero Application");
		expect(ticket?.subject).toBe("Hero Application (answer to nickname)");
		expect(ticket?.ref).toEqual({ id: "hero", type: "application" });
		expect(categoryGroup("Hero Application")).toBe("applications");
		expect(categoryGroup("Admin Application")).toBe("applications");
		const row = await StaffApplicationModel.findById(res.candidateId).lean();
		expect(row?.position).toBe("hero");
		expect(row?.type).toStartWith("Hero Application (");
		const mine = await applicationOverview(user);
		expect(mine.items[0]?.type).toBe(row?.type);
		expect(mine.items[0]?.statusLabel).toBe("Pending");
		expect(mine.items[0]?.ticketNumber).toBe(res.number);
	});

	test("the ticket has the Hero answers and no availability", () => {
		const md = staffApplicationMarkdown("hero", heroInput(), "7656", "abc");
		expect(md).toContain("#### Community");
		expect(md).toContain("what do you do?**\n\nanswer to reporting");
		expect(md).toContain("**Steam ID**: 7656");
		expect(md).not.toContain("English");
		expect(md).not.toContain("Available on");
		expect(md).not.toContain("#### Personality");
	});

	test("is on the board with its position, and players can back it or raise a concern", async () => {
		const hero = await player();
		const id = (await submitStaffApplication(hero, "hero", heroInput()))
			.candidateId as string;
		const onBoard = (await listCandidates(null, "hero")).items.find(
			(c) => c.id === id
		);
		expect(onBoard?.position).toBe("hero");
		expect(
			(await listCandidates(null, "moderator")).items.some((c) => c.id === id)
		).toBe(false);
		expect(
			(await supportCandidate(await player(), id, "Reports everything"))
				.supporters
		).toBe(1);
		await raiseConcern(await player(), id, "Abused a map exploit last week.");
		const asStaff = await getCandidate(await player("admin"), id);
		expect(asStaff.candidate.position).toBe("hero");
		expect(asStaff.supporterList).toHaveLength(1);
		expect(asStaff.concerns[0]?.reason).toBe("Abused a map exploit last week.");
		expect(asStaff.ticketNumber).not.toBeNull();
		const row = await StaffApplicationModel.findById(id).lean();
		await SupportTicketModel.updateOne(
			{ _id: row?.ticketId },
			{ $set: { status: TICKET_STATUS.closed } }
		);
		expect(
			(await listCandidates(null, "hero")).items.some((c) => c.id === id)
		).toBe(false);
	});
});
