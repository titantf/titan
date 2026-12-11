// Closing idle tickets, against the local replica set: the close re-checks
// each ticket inside its transaction, "count" closes nothing and reports the
// tickets it would close apart from the deletes, and the close starts the 2
// years after which the closed-ticket rule deletes the ticket.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	NotificationModel,
	StartupOrderModel,
	SupportReplyModel,
	SupportTicketModel,
	TICKET_STATUS,
} from "@hype/db";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import { replyToTicket } from "../support/tickets";
import { loadHolds } from "./holds";
import { IDLE_TICKET_CLOSING_NOTE, idleTicketRule } from "./idle-ticket-rule";
import { retentionCutoff } from "./periods";
import { ruleName } from "./rule";
import { RETENTION_RULES } from "./rules";
import { runRetention } from "./sweep";
import {
	actorOf,
	closeRetentionDb,
	daysAgo,
	emptyCollections,
	insertBan,
	insertOpenTicket,
	insertReply,
	insertTicket,
	insertUser,
	openRetentionDb,
	remaining,
	SETUP_TIMEOUT_MS,
	stillThere,
} from "./test-helpers";

type Id = Awaited<ReturnType<typeof insertOpenTicket>>;

const DAY_MS = 86_400_000;
const quick = { pauseMs: 0 };

const statusOf = async (ticket: Id) =>
	(await SupportTicketModel.collection.findOne({ _id: ticket }))?.status;

const numberOf = async (ticket: Id) =>
	(await SupportTicketModel.collection.findOne({ _id: ticket }))
		?.number as number;

const closingNotes = (ticket: Id) =>
	SupportReplyModel.collection.countDocuments({
		message: IDLE_TICKET_CLOSING_NOTE,
		ticketId: ticket,
	});

/** What the sweep reads before a batch: the rule's filter and context. */
async function readBatch() {
	const now = new Date();
	const cutoff = retentionCutoff(ruleName(idleTicketRule), idleTicketRule.days);
	const ctx = { cutoff, holds: await loadHolds(now), now };
	const filter = {
		$and: [idleTicketRule.expired(cutoff), await idleTicketRule.notHeld(ctx)],
	};
	return { ctx, filter };
}

/** Every ticket, reply and notification, to compare before and after. */
const ticketData = () =>
	Promise.all(
		[SupportTicketModel, SupportReplyModel, NotificationModel].map((model) =>
			model.collection.find({}).sort({ _id: 1 }).toArray()
		)
	);

/** Move a ticket's close (and its replies) `days` further into the past. */
async function ageClose(ticket: Id, days: number) {
	const back = (field: string) => ({
		[field]: { $subtract: [`$${field}`, days * DAY_MS] },
	});
	await SupportTicketModel.collection.updateOne({ _id: ticket }, [
		{ $set: { ...back("updatedAt"), ...back("lastReplyAt") } },
	]);
	await SupportReplyModel.collection.updateMany({ ticketId: ticket }, [
		{ $set: { ...back("createdAt"), ...back("updatedAt") } },
	]);
}

beforeAll(() => openRetentionDb(SERVER_TEST_DB_URL), SETUP_TIMEOUT_MS);
afterAll(closeRetentionDb);
beforeEach(emptyCollections);

describe("the close re-checks each ticket inside its transaction", () => {
	test("a reply, a close or a payment landing after the read stops the close", async () => {
		const owner = await insertUser();
		const other = await insertUser();
		const authorReplies = await insertOpenTicket(owner, 1000);
		const replyRowOnly = await insertOpenTicket(owner, 1000);
		const staffCloses = await insertOpenTicket(owner, 1000);
		const getsPaid = await insertOpenTicket(owner, 1000);
		const untouched = await insertOpenTicket(owner, 1000);
		const ids = [authorReplies, replyRowOnly, staffCloses, getsPaid, untouched];
		const { ctx, filter } = await readBatch();
		// After the batch was read, before the close.
		await replyToTicket(
			await numberOf(authorReplies),
			actorOf(owner),
			"still broken"
		);
		await insertReply(replyRowOnly, other, "me too", new Date());
		await SupportTicketModel.updateOne(
			{ _id: staffCloses },
			{ $set: { status: TICKET_STATUS.closed } }
		);
		await StartupOrderModel.collection.insertOne({
			number: 1,
			ticketId: getsPaid,
			userId: owner.id,
		});
		const result = await idleTicketRule.remove?.(ids, filter, ctx);
		expect(result).toEqual({ deleted: 1 });
		expect(await Promise.all(ids.map(statusOf))).toEqual([
			TICKET_STATUS.open,
			TICKET_STATUS.open,
			TICKET_STATUS.closed,
			TICKET_STATUS.open,
			TICKET_STATUS.closed,
		]);
		expect(await Promise.all(ids.map(closingNotes))).toEqual([0, 0, 0, 0, 1]);
		expect(
			await NotificationModel.collection.countDocuments({
				type: "support.ticket.reply",
			})
		).toBe(1);
	});
});

describe("count mode", () => {
	test("closes nothing and reports the tickets it would close apart from the deletes", async () => {
		const owner = await insertUser();
		await insertOpenTicket(owner, 1000);
		await insertOpenTicket(owner, 500);
		const paid = await insertOpenTicket(owner, 1000);
		await StartupOrderModel.collection.insertOne({
			number: 1,
			ticketId: paid,
			userId: owner.id,
		});
		await insertOpenTicket(owner, 30);
		// Imported shape: a recent reply row, no lastReplyAt.
		const repliedRow = await insertOpenTicket(owner, 1000);
		await insertReply(repliedRow, owner, "bump", daysAgo(100));
		// Another player's: the open tickets above hold their owner.
		const other = await insertUser();
		const closedLongAgo = await insertTicket(other);
		await insertReply(closedLongAgo, other);
		const before = await ticketData();
		const report = await runRetention({ limits: quick, mode: "count" });
		expect(await ticketData()).toEqual(before);
		const outcomes = "collections" in report ? report.collections : [];
		const idle = outcomes.find((c) => c.rule === "idle_support_tickets");
		expect(idle).toMatchObject({
			action: "close",
			collection: "support_tickets",
			held: 2,
			older: 4,
			wouldClose: 2,
		});
		expect(idle).not.toHaveProperty("wouldDelete");
		const deleting = outcomes.find((c) => c.rule === "support_tickets");
		expect(deleting).toMatchObject({
			action: "delete",
			dependents: { support_replies: 1, support_reports: 0 },
			wouldDelete: 1,
		});
		expect(deleting).not.toHaveProperty("wouldClose");
	});
});

describe("the close starts the 2 years of a closed ticket", () => {
	test("deleted 2 years after the close, not before, like a staff close", async () => {
		const owner = await insertUser();
		const staff = await insertUser({ role: "mod" });
		const idle = await insertOpenTicket(owner, 1200);
		const byStaff = await insertOpenTicket(owner, 1200);
		await replyToTicket(
			await numberOf(byStaff),
			actorOf(staff, "mod"),
			"done",
			{
				asStaff: true,
				close: true,
			}
		);
		const start = Date.now();
		const sweep = () => runRetention({ limits: quick, mode: "delete" });
		await sweep();
		const closed = await SupportTicketModel.collection.findOne({ _id: idle });
		expect(closed).toMatchObject({ replyCount: 1, status: 0 });
		// Dated like a staff close: the note is its last reply and last write.
		expect(closed?.lastReplyAt.getTime()).toBeGreaterThanOrEqual(start);
		expect(closed?.updatedAt.getTime()).toBeGreaterThanOrEqual(start);
		// Right after the close, and on the next night's run.
		await sweep();
		expect(await remaining(SupportTicketModel, [idle, byStaff])).toEqual([
			true,
			true,
		]);
		// 2 years minus a day after the close.
		await Promise.all([idle, byStaff].map((t) => ageClose(t, 730)));
		await sweep();
		expect(await remaining(SupportTicketModel, [idle, byStaff])).toEqual([
			true,
			true,
		]);
		// 2 years plus a day: both go, the closing note with the ticket.
		await Promise.all([idle, byStaff].map((t) => ageClose(t, 2)));
		await sweep();
		expect(await remaining(SupportTicketModel, [idle, byStaff])).toEqual([
			false,
			false,
		]);
		expect(await SupportReplyModel.collection.countDocuments({})).toBe(0);
	});

	test("the later delete still respects holds", async () => {
		const banned = await insertUser();
		await insertBan(banned);
		const ticket = await insertOpenTicket(banned, 1200);
		await runRetention({ limits: quick, mode: "delete" });
		expect(await statusOf(ticket)).toBe(TICKET_STATUS.closed);
		await ageClose(ticket, 800);
		await runRetention({ limits: quick, mode: "delete" });
		expect(await stillThere(SupportTicketModel, ticket)).toBe(true);
	});

	test("idle tickets close after every deleting rule of the run", () => {
		expect(RETENTION_RULES.at(-1)).toBe(idleTicketRule);
	});
});
