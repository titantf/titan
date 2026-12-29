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
		].map((m) => m.createIndexes())
	);
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("applying", () => {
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
