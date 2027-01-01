// bun test apps/server/src/services/support/candidates.test.ts
// Staff applications for both positions and player support on the board.
// Runs against the local replica set (transactions) in a throwaway database.
import {
	afterAll,
	beforeAll,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { SUPPORT_RULES } from "@hype/contracts/staff-applications";
import {
	ApplicationThreadModel,
	mongoose,
	ProfileModel,
	RateLimitModel,
	ServerPlaytimeModel,
	StaffApplicationModel,
	StaffApplicationVoteModel,
	TICKET_STATUS,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import {
	ELIGIBLE,
	makeEligible,
	makeModeratorRecord,
} from "./eligibility-test-kit";
import { SupportError } from "./errors";
import {
	applicationOverview,
	getCandidate,
	listCandidates,
	raiseConcern,
	type StaffApplicationInput,
	staffApplicationMarkdown,
	submitStaffApplication,
	supportCandidate,
	withdrawVote,
} from "./submissions";
import type { Actor } from "./tickets";

const DB_URL = process.env.SUPPORT_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;
const DAY = 86_400_000;
setDefaultTimeout(60_000);

let seq = 0;
/**
 * A player with a profile `days` old and `hours` on titan servers. With the
 * default hours they meet every application requirement (#500).
 */
async function player(
	role = "user",
	days = 365,
	hours: number = ELIGIBLE.hours
): Promise<Actor> {
	seq += 1;
	const userId = new mongoose.Types.ObjectId();
	const steamId = `7656119800000${String(seq).padStart(4, "0")}`;
	await ProfileModel.create({
		joinedAt: new Date(Date.now() - days * DAY),
		name: `P${seq}`,
		steamId,
		userId,
	});
	await ServerPlaytimeModel.create({ steamId, total: hours * 3600, userId });
	if (hours >= ELIGIBLE.hours) {
		// Applicants: days played, level and Discord as every position asks (#500).
		await makeEligible(userId.toHexString(), steamId);
		if (role === "mod") {
			await makeModeratorRecord(userId.toHexString(), steamId);
		}
	}
	return { name: `P${seq}`, role, steamId, userId: userId.toHexString() };
}

const input = (pitch = "I play every day."): StaffApplicationInput => ({
	answers: { nickname: "Nick", why: "Because." },
	availability: {
		english: 80,
		stopWeekdays: "22:00",
		stopWeekends: "23:00",
		weekdays: "18:00",
		weekends: "10:00",
	},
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
			ApplicationThreadModel,
			RateLimitModel,
		].map((m) => m.createIndexes())
	);
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("applying", () => {
	test("the same form sent from two tabs at once is one application", async () => {
		const user = await player();
		const send = () => code(submitStaffApplication(user, "moderator", input()));
		const results = await Promise.all([send(), send()]);
		expect(results).toContain(null);
		expect(results).toContain("APPLICATION_PENDING");
		expect(
			await StaffApplicationModel.countDocuments({ userId: user.userId })
		).toBe(1);
	});

	test("admin is open to moderators only; one open application at a time", async () => {
		const user = await player();
		const mod = await player("mod");
		const overview = await applicationOverview(user);
		expect(overview.positions.moderator.canApply).toBe(true);
		expect(overview.positions.admin.canApply).toBe(false);
		expect(await code(submitStaffApplication(user, "admin", input()))).toBe(
			"FORBIDDEN"
		);
		expect(await code(submitStaffApplication(mod, "moderator", input()))).toBe(
			"FORBIDDEN"
		);
		const res = await submitStaffApplication(mod, "admin", input());
		expect(res.candidateId).not.toBeNull();
		expect(await code(submitStaffApplication(mod, "admin", input()))).toBe(
			"APPLICATION_PENDING"
		);
		const row = await StaffApplicationModel.findById(res.candidateId).lean();
		expect(row?.position).toBe("admin");
		expect(row?.listed).toBe(true);
		const window = (row?.supportClosesAt?.getTime() ?? 0) - Date.now();
		expect(Math.round(window / DAY)).toBe(SUPPORT_RULES.windowDays);
	});

	test("an unlisted application never reaches the board", async () => {
		const user = await player();
		const res = await submitStaffApplication(user, "moderator", input(""));
		expect(res.candidateId).toBeNull();
		const board = await listCandidates(null);
		expect(board.items.some((c) => c.person.id === user.userId)).toBe(false);
	});

	test("the ticket holds the pitch, the board link and the availability", () => {
		const md = staffApplicationMarkdown("moderator", input(), "7656", "abc");
		expect(md).toContain("#### Public pitch");
		expect(md).toContain("/apply/candidates/abc");
		expect(md).toContain("**Steam ID**: 7656");
		expect(md).toContain("From 18:00 to 22:00");
	});
});

describe("player support", () => {
	test("eligible players back, the count follows, the limit holds", async () => {
		const candidates = await Promise.all(
			Array.from({ length: SUPPORT_RULES.maxActiveSupports + 1 }, () =>
				player()
			)
		);
		const ids: string[] = [];
		for (const c of candidates) {
			// biome-ignore lint/performance/noAwaitInLoops: one ticket at a time keeps ticket numbers in order
			const r = await submitStaffApplication(c, "moderator", input());
			ids.push(r.candidateId as string);
		}
		const fan = await player();
		for (const id of ids.slice(0, -1)) {
			// biome-ignore lint/performance/noAwaitInLoops: each backing counts towards the next one's limit
			expect((await supportCandidate(fan, id, "Great guy")).supporters).toBe(1);
		}
		expect(await code(supportCandidate(fan, ids.at(-1) as string, ""))).toBe(
			"SUPPORT_LIMIT"
		);
		// Editing the note of a candidate you already back is not a new slot.
		expect(
			(await supportCandidate(fan, ids[0] as string, "Edit")).supporters
		).toBe(1);
		await withdrawVote(fan, ids[0] as string);
		expect(
			(await supportCandidate(fan, ids.at(-1) as string, "")).supporters
		).toBe(1);
		const detail = await getCandidate(fan, ids.at(-1) as string);
		expect(detail.candidate.viewerVote).toBe("support");
		expect(detail.supporterList).toHaveLength(1);
		expect(detail.concerns).toHaveLength(0);
	});

	test("the limit holds for candidates backed at the same moment", async () => {
		const ids: string[] = [];
		for (let i = 0; i <= SUPPORT_RULES.maxActiveSupports; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one ticket at a time keeps ticket numbers in order
			const applicant = await player();
			const res = await submitStaffApplication(applicant, "moderator", input());
			ids.push(res.candidateId as string);
		}
		const fan = await player();
		const results = await Promise.all(
			ids.map((id) => code(supportCandidate(fan, id, "")))
		);
		expect(results.filter((result) => result !== null)).toEqual([
			"SUPPORT_LIMIT",
		]);
		expect(
			await StaffApplicationVoteModel.countDocuments({ userId: fan.userId })
		).toBe(SUPPORT_RULES.maxActiveSupports);
	});

	test("players who back a candidate at the same moment all count", async () => {
		const id = (
			await submitStaffApplication(await player(), "moderator", input())
		).candidateId as string;
		const fans = await Promise.all(Array.from({ length: 6 }, () => player()));
		await Promise.all(fans.map((fan) => supportCandidate(fan, id, "")));
		const row = await StaffApplicationModel.findById(id).lean();
		expect(row?.supporters).toBe(fans.length);
	});

	test("new accounts, low playtime, staff and the candidate can't back", async () => {
		const c = await player();
		const id = (await submitStaffApplication(c, "moderator", input()))
			.candidateId as string;
		expect(await code(supportCandidate(await player("user", 5), id, ""))).toBe(
			"FORBIDDEN"
		);
		expect(
			await code(supportCandidate(await player("user", 365, 2), id, ""))
		).toBe("FORBIDDEN");
		expect(await code(supportCandidate(await player("mod"), id, ""))).toBe(
			"FORBIDDEN"
		);
		expect(await code(supportCandidate(c, id, ""))).toBe("FORBIDDEN");
	});

	test("concerns are private to staff and exclude support", async () => {
		const c = await player();
		const id = (await submitStaffApplication(c, "moderator", input()))
			.candidateId as string;
		const worried = await player();
		await raiseConcern(worried, id, "Saw them grief on Deathrun.");
		expect(await code(supportCandidate(worried, id, ""))).toBe("VOTE_EXISTS");
		const asPlayer = await getCandidate(await player(), id);
		expect(asPlayer.concerns).toHaveLength(0);
		expect(asPlayer.ticketNumber).toBeNull();
		const asStaff = await getCandidate(await player("admin"), id);
		expect(asStaff.concerns[0]?.reason).toBe("Saw them grief on Deathrun.");
		expect(asStaff.ticketNumber).not.toBeNull();
	});

	test("many later supporters don't hide a concern from staff (#6198)", async () => {
		const id = (
			await submitStaffApplication(await player(), "moderator", input())
		).candidateId as string;
		await raiseConcern(await player(), id, "Sold items for real money.");
		await StaffApplicationVoteModel.insertMany(
			Array.from({ length: 200 }, () => ({
				applicationId: new mongoose.Types.ObjectId(id),
				kind: "support" as const,
				userId: new mongoose.Types.ObjectId(),
			}))
		);
		const asStaff = await getCandidate(await player("admin"), id);
		expect(asStaff.concerns.map((c) => c.reason)).toEqual([
			"Sold items for real money.",
		]);
		expect(asStaff.supporterList).toHaveLength(100);
		const asPlayer = await getCandidate(await player(), id);
		expect(asPlayer.concerns).toHaveLength(0);
		expect(asPlayer.supporterList).toHaveLength(100);
	});

	test("ended candidacies don't take the places of open ones (#6197)", async () => {
		const id = (
			await submitStaffApplication(await player(), "moderator", input())
		).candidateId as string;
		const ended = await submitStaffApplication(
			await player(),
			"moderator",
			input()
		);
		const closed = await StaffApplicationModel.findById(
			ended.candidateId
		).lean();
		await ApplicationThreadModel.updateOne(
			{ _id: closed?.ticketId },
			{ $set: { status: TICKET_STATUS.closed } }
		);
		// Newer than the open one: decided by status, or by a closed conversation.
		const newer = (fields: object) =>
			Array.from({ length: 100 }, () => ({
				listed: true,
				position: "moderator" as const,
				supportClosesAt: new Date(Date.now() + 30 * DAY),
				ticketId: new mongoose.Types.ObjectId(),
				type: "Moderator Application",
				userId: new mongoose.Types.ObjectId(),
				...fields,
			}));
		const rows = await StaffApplicationModel.insertMany([
			...newer({ decidedAt: new Date(), status: "rejected" }),
			...newer({ ticketId: closed?.ticketId }),
		]);
		const board = await listCandidates(null, "moderator");
		await StaffApplicationModel.deleteMany({
			_id: { $in: rows.map((r) => r._id) },
		});
		expect(board.items.map((x) => x.id)).toContain(id);
		expect(board.items.map((x) => x.id)).not.toContain(ended.candidateId);
	});

	test("support freezes when the window ends; decided candidates leave the board", async () => {
		const c = await player();
		const id = (await submitStaffApplication(c, "moderator", input()))
			.candidateId as string;
		const fan = await player();
		await supportCandidate(fan, id, "");
		await StaffApplicationModel.updateOne(
			{ _id: id },
			{ $set: { supportClosesAt: new Date(Date.now() - 1000) } }
		);
		expect(await code(supportCandidate(await player(), id, ""))).toBe(
			"SUPPORT_CLOSED"
		);
		expect((await withdrawVote(fan, id)).supporters).toBe(1);
		const row = await StaffApplicationModel.findById(id).lean();
		await ApplicationThreadModel.updateOne(
			{ _id: row?.ticketId },
			{ $set: { status: TICKET_STATUS.closed } }
		);
		const board = await listCandidates(null);
		expect(board.items.some((x) => x.id === id)).toBe(false);
		expect(await code(getCandidate(null, id))).toBe("NOT_FOUND");
	});

	test("a candidate taken off the list frees the supporter's place", async () => {
		const fan = await player();
		const res = await submitStaffApplication(
			await player(),
			"moderator",
			input()
		);
		const id = res.candidateId as string;
		await supportCandidate(fan, id, "");
		expect((await listCandidates(fan)).viewer?.activeSupports).toBe(1);
		await StaffApplicationModel.updateOne(
			{ _id: id },
			{ $set: { listed: false } }
		);
		expect((await listCandidates(fan)).viewer?.activeSupports).toBe(0);
	});

	test("a decision ends the candidacy while its conversation is still open", async () => {
		const fan = await player();
		const ids: string[] = [];
		for (let i = 0; i < SUPPORT_RULES.maxActiveSupports; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one ticket at a time keeps ticket numbers in order
			const applicant = await player();
			const res = await submitStaffApplication(applicant, "moderator", input());
			ids.push(res.candidateId as string);
			await supportCandidate(fan, res.candidateId as string, "");
		}
		const [rejected, accepted] = ids as [string, string];
		await StaffApplicationModel.updateOne(
			{ _id: rejected },
			{ $set: { decidedAt: new Date(), status: "rejected" } }
		);
		await StaffApplicationModel.updateOne(
			{ _id: accepted },
			{ $set: { decidedAt: new Date(), status: "accepted" } }
		);
		const board = await listCandidates(fan);
		const listed = board.items.map((x) => x.id);
		expect(listed).not.toContain(rejected);
		expect(listed).not.toContain(accepted);
		// Both places are free again for other candidates.
		expect(board.viewer?.activeSupports).toBe(ids.length - 2);
		expect(await code(getCandidate(null, rejected))).toBe("NOT_FOUND");
		expect(await code(supportCandidate(await player(), rejected, ""))).toBe(
			"SUPPORT_CLOSED"
		);
	});
});
