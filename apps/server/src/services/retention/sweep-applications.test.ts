// Staff applications, 366 days after the decision, against the local replica
// set: what dates a decision (the ticket's close), what goes with an
// application (votes, ticket, replies, report rows) and which applications
// stay whatever their age.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	SponsorshipRequestModel,
	StaffApplicationModel,
	StaffApplicationVoteModel,
	StartupOrderModel,
	SupportReplyModel,
	SupportReportModel,
	SupportTicketModel,
	TICKET_STATUS,
} from "@hype/db";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import { decidedApplicationRule } from "./application-rule";
import type { Holds } from "./holds";
import { loadHolds } from "./holds";
import type { RuleOutcome } from "./sweep";
import { runRetention } from "./sweep";
import type { Player } from "./test-helpers";
import {
	closeRetentionDb,
	daysAgo,
	emptyCollections,
	insertApplication,
	insertBan,
	insertReply,
	insertTicket,
	insertUser,
	insertVote,
	openRetentionDb,
	remaining,
	SETUP_TIMEOUT_MS,
	stillThere,
} from "./test-helpers";

const NO_HOLDS: Holds = {
	activeBans: 0,
	names: new Set(),
	openTickets: 0,
	steamIds: new Set(),
	userIds: new Set(),
};

/** Run only the application rule; its outcome. */
async function sweepApplications(
	mode: "count" | "delete" = "delete"
): Promise<RuleOutcome | undefined> {
	const report = await runRetention({
		limits: { pauseMs: 0 },
		mode,
		rules: [decidedApplicationRule],
	});
	return "collections" in report ? report.collections[0] : undefined;
}

/** An application whose ticket was closed (decided) `decidedDays` ago. */
async function decidedApplication(
	applicant: Player,
	decidedDays: number,
	ticket: Record<string, unknown> = {}
) {
	const ticketId = await insertTicket(applicant, {
		ref: { id: "moderator", type: "application" },
		updatedAt: daysAgo(decidedDays),
		...ticket,
	});
	const applicationId = await insertApplication(applicant, ticketId);
	return { applicationId, ticketId };
}

beforeAll(() => openRetentionDb(SERVER_TEST_DB_URL), SETUP_TIMEOUT_MS);
afterAll(closeRetentionDb);
beforeEach(emptyCollections);

describe("decided over 366 days ago", () => {
	test("the application goes with its votes, its ticket, the ticket's replies and report row", async () => {
		const applicant = await insertUser();
		const voter = await insertUser();
		const { applicationId, ticketId } = await decidedApplication(
			applicant,
			367
		);
		await insertVote(applicationId, voter, "support");
		await insertVote(applicationId, applicant, "concern");
		await insertReply(ticketId, applicant, "accepted, welcome", daysAgo(370));
		await SupportReportModel.collection.insertOne({
			createdAt: daysAgo(1200),
			ticketId,
			type: "x",
			userId: applicant.id,
		});
		const outcome = await sweepApplications();
		expect(outcome).toMatchObject({
			collection: "staff_applications",
			deleted: 1,
			dependents: {
				staff_application_votes: 2,
				support_replies: 1,
				support_reports: 1,
				support_tickets: 1,
			},
		});
		expect(await stillThere(StaffApplicationModel, applicationId)).toBe(false);
		expect(await stillThere(SupportTicketModel, ticketId)).toBe(false);
		expect(await StaffApplicationVoteModel.collection.countDocuments()).toBe(0);
		expect(await SupportReplyModel.collection.countDocuments()).toBe(0);
		expect(await SupportReportModel.collection.countDocuments()).toBe(0);
	});

	test("the full sweep takes it too, and the 2-year ticket rule does not take it first", async () => {
		const applicant = await insertUser();
		const { applicationId, ticketId } = await decidedApplication(
			applicant,
			800
		);
		const report = await runRetention({
			limits: { pauseMs: 0 },
			mode: "delete",
		});
		const byRule =
			"collections" in report
				? Object.fromEntries(report.collections.map((c) => [c.rule, c.deleted]))
				: {};
		expect(byRule.support_tickets).toBe(0);
		expect(byRule.staff_applications).toBe(1);
		expect(await stillThere(SupportTicketModel, ticketId)).toBe(false);
		expect(await stillThere(StaffApplicationModel, applicationId)).toBe(false);
	});
});

describe("the 366 days run from the decision", () => {
	test("an old application decided, written or replied to inside 366 days stays", async () => {
		const applicant = await insertUser();
		const decidedLately = await decidedApplication(applicant, 365);
		const repliedLately = await decidedApplication(applicant, 400, {
			lastReplyAt: daysAgo(30),
		});
		const decidedLongAgo = await decidedApplication(applicant, 367);
		await sweepApplications();
		expect(
			await remaining(StaffApplicationModel, [
				decidedLately.applicationId,
				repliedLately.applicationId,
				decidedLongAgo.applicationId,
			])
		).toEqual([true, true, false]);
		expect(
			await remaining(SupportTicketModel, [
				decidedLately.ticketId,
				repliedLately.ticketId,
			])
		).toEqual([true, true]);
	});

	test("an application made inside 366 days stays, even on an old closed ticket", async () => {
		const applicant = await insertUser();
		const ticketId = await insertTicket(applicant);
		const applicationId = await insertApplication(applicant, ticketId, 100);
		await sweepApplications();
		expect(await stillThere(StaffApplicationModel, applicationId)).toBe(true);
		expect(await stillThere(SupportTicketModel, ticketId)).toBe(true);
	});

	test("an undecided application (ticket open, answered by staff or by the applicant) stays, whatever its age, and so does one whose ticket is missing", async () => {
		const applicant = await insertUser();
		const undecided = await Promise.all(
			[
				TICKET_STATUS.open,
				TICKET_STATUS.supportReply,
				TICKET_STATUS.userReply,
			].map((status) => decidedApplication(applicant, 1200, { status }))
		);
		// Another applicant: an open ticket holds its author's rows anyway.
		const other = await insertUser();
		const orphan = await decidedApplication(other, 1200);
		await SupportTicketModel.collection.deleteOne({ _id: orphan.ticketId });
		const vote = await insertVote(orphan.applicationId, other);
		const decided = await decidedApplication(other, 1200);

		// The decision check on its own, with no hold at all.
		const now = new Date();
		const rows = await StaffApplicationModel.collection.find({}).toArray();
		const kept = await decidedApplicationRule.keep?.(rows, {
			cutoff: daysAgo(366),
			holds: NO_HOLDS,
			now,
		});
		expect([...(kept ?? [])].sort()).toEqual(
			[...undecided.map((u) => u.applicationId), orphan.applicationId]
				.map(String)
				.sort()
		);

		await sweepApplications();
		expect(
			await remaining(StaffApplicationModel, [
				...undecided.map((u) => u.applicationId),
				orphan.applicationId,
				decided.applicationId,
			])
		).toEqual([true, true, true, true, false]);
		expect(
			await remaining(
				SupportTicketModel,
				undecided.map((u) => u.ticketId)
			)
		).toEqual([true, true, true]);
		expect(await stillThere(StaffApplicationVoteModel, vote)).toBe(true);
	});
});

describe("applications that stay whatever their age", () => {
	test("the applicant is held: an active ban, or an open ticket", async () => {
		const banned = await insertUser();
		await insertBan(banned);
		const waiting = await insertUser();
		await insertTicket(waiting, { status: TICKET_STATUS.open });
		const free = await insertUser();
		const ofBanned = await decidedApplication(banned, 1200);
		const ofWaiting = await decidedApplication(waiting, 1200);
		const ofFree = await decidedApplication(free, 1200);
		await sweepApplications();
		expect(
			await remaining(StaffApplicationModel, [
				ofBanned.applicationId,
				ofWaiting.applicationId,
				ofFree.applicationId,
			])
		).toEqual([true, true, false]);
	});

	test("a held player owns the application or its ticket", async () => {
		const banned = await insertUser();
		await insertBan(banned);
		const free = await insertUser();
		// Each side on its own: the ticket of a free applicant owned by a held
		// player, and a held applicant's application on a free player's ticket.
		const heldTicket = await decidedApplication(free, 1200, {
			steamId: banned.steamId,
			userId: banned.id,
		});
		const heldApplicant = await decidedApplication(free, 1200);
		await StaffApplicationModel.collection.updateOne(
			{ _id: heldApplicant.applicationId },
			{ $set: { steamId: banned.steamId, userId: banned.id } }
		);
		const neither = await decidedApplication(free, 1200);
		await sweepApplications();
		expect(
			await remaining(StaffApplicationModel, [
				heldTicket.applicationId,
				heldApplicant.applicationId,
				neither.applicationId,
			])
		).toEqual([true, true, false]);
	});

	test("its ticket names a held player, or a payment or a sponsorship request also points at it", async () => {
		const banned = await insertUser();
		await insertBan(banned);
		const applicant = await insertUser();
		const naming = await decidedApplication(applicant, 1200);
		await insertReply(naming.ticketId, applicant, `see ${banned.steamId}`);
		const paid = await decidedApplication(applicant, 1200);
		await StartupOrderModel.collection.insertOne({
			number: 1,
			ticketId: paid.ticketId,
			userId: applicant.id,
		});
		const sponsored = await decidedApplication(applicant, 1200);
		await SponsorshipRequestModel.collection.insertOne({
			createdAt: daysAgo(1200),
			ticketId: sponsored.ticketId,
			type: "x",
			userId: applicant.id,
		});
		const free = await decidedApplication(applicant, 1200);
		await sweepApplications();
		expect(
			await remaining(StaffApplicationModel, [
				naming.applicationId,
				paid.applicationId,
				sponsored.applicationId,
				free.applicationId,
			])
		).toEqual([true, true, true, false]);
		expect(
			await remaining(SupportTicketModel, [
				naming.ticketId,
				paid.ticketId,
				sponsored.ticketId,
			])
		).toEqual([true, true, true]);
	});
});

describe("count and re-check", () => {
	test("count mode counts what would go and changes nothing", async () => {
		const applicant = await insertUser();
		const gone = await decidedApplication(applicant, 400);
		await insertVote(gone.applicationId, applicant);
		await insertReply(gone.ticketId, applicant);
		const waiting = await insertUser();
		await decidedApplication(waiting, 1200, { status: TICKET_STATUS.open });
		const outcome = await sweepApplications("count");
		expect(outcome).toMatchObject({
			dependents: {
				staff_application_votes: 1,
				support_replies: 1,
				support_reports: 0,
				support_tickets: 1,
			},
			held: 1,
			older: 2,
			wouldDelete: 1,
		});
		expect(await StaffApplicationModel.collection.countDocuments()).toBe(2);
		expect(await SupportTicketModel.collection.countDocuments()).toBe(2);
	});

	test("an application whose ticket was reopened after it was read is not deleted", async () => {
		const applicant = await insertUser();
		const { applicationId, ticketId } = await decidedApplication(
			applicant,
			400
		);
		const vote = await insertVote(applicationId, applicant);
		const now = new Date();
		const cutoff = daysAgo(366);
		const ctx = { cutoff, holds: await loadHolds(now), now };
		const filter = decidedApplicationRule.expired(cutoff);
		await SupportTicketModel.collection.updateOne(
			{ _id: ticketId },
			{ $set: { status: TICKET_STATUS.userReply } }
		);
		const result = await decidedApplicationRule.remove?.(
			[applicationId],
			filter,
			ctx
		);
		expect(result).toEqual({ deleted: 0, dependents: {} });
		expect(await stillThere(StaffApplicationModel, applicationId)).toBe(true);
		expect(await stillThere(SupportTicketModel, ticketId)).toBe(true);
		expect(await stillThere(StaffApplicationVoteModel, vote)).toBe(true);
	});
});
