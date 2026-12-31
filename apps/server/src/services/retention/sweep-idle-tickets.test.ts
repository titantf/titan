// Open tickets with no reply for 12 months, against the local replica set:
// which ones the sweep closes, the closing note it posts to the author, what
// keeps a ticket open (any reply, a payment, a sponsorship request) and what
// does not (holds). The re-check, the count and the 2 years after the close:
// ./sweep-idle-close.test.ts.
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
	SponsorshipRequestModel,
	StaffApplicationModel,
	StartupOrderModel,
	SupportReplyModel,
	SupportTicketModel,
	TICKET_STATUS,
} from "@hype/db";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import { SITE_AUTHOR_ID } from "../support/people";
import { getTicketThread, replyToTicket } from "../support/tickets";
import { IDLE_TICKET_CLOSING_NOTE, idleTicketRule } from "./idle-ticket-rule";
import { runRetention } from "./sweep";
import {
	actorOf,
	closeRetentionDb,
	daysAgo,
	emptyCollections,
	insertBan,
	insertOpenTicket,
	insertReply,
	insertUser,
	openRetentionDb,
	SETUP_TIMEOUT_MS,
} from "./test-helpers";

type Id = Awaited<ReturnType<typeof insertOpenTicket>>;

const closeIdle = (mode: "delete" | "off" = "delete") =>
	runRetention({ limits: { pauseMs: 0 }, mode, rules: [idleTicketRule] });

const statusOf = async (ticket: Id) =>
	(await SupportTicketModel.collection.findOne({ _id: ticket }))?.status;

const statuses = (tickets: readonly Id[]) => Promise.all(tickets.map(statusOf));

const closingNotes = (ticket: Id) =>
	SupportReplyModel.collection
		.find({ message: IDLE_TICKET_CLOSING_NOTE, ticketId: ticket })
		.toArray();

const OPEN = TICKET_STATUS.open;
const CLOSED = TICKET_STATUS.closed;

beforeAll(() => openRetentionDb(SERVER_TEST_DB_URL), SETUP_TIMEOUT_MS);
afterAll(closeRetentionDb);
beforeEach(emptyCollections);

describe("12 months without a reply", () => {
	test("12 months minus a day: the ticket stays open, nothing is posted", async () => {
		const owner = await insertUser();
		const made = await insertOpenTicket(owner, 365);
		const replied = await insertOpenTicket(owner, 1000, {
			lastReplyAt: daysAgo(365),
		});
		await insertReply(replied, owner, "any news?", daysAgo(365));
		await closeIdle();
		expect(await statuses([made, replied])).toEqual([OPEN, OPEN]);
		expect(await SupportReplyModel.collection.countDocuments({})).toBe(1);
		expect(await NotificationModel.collection.countDocuments({})).toBe(0);
	});

	test("reopened by staff: the 12 months start again", async () => {
		const owner = await insertUser();
		const tickets = [
			await insertOpenTicket(owner, 1000, { reopenedAt: daysAgo(1) }),
			await insertOpenTicket(owner, 1000, { reopenedAt: daysAgo(367) }),
		];
		await closeIdle();
		expect(await statuses(tickets)).toEqual([OPEN, CLOSED]);
	});

	test("12 months plus a day: closed, with the closing note to the author", async () => {
		const owner = await insertUser();
		const made = await insertOpenTicket(owner, 367);
		const replied = await insertOpenTicket(owner, 1000, {
			lastReplyAt: daysAgo(367),
			replyCount: 1,
		});
		await insertReply(replied, owner, "any news?", daysAgo(367));
		const answered = await insertOpenTicket(owner, 400, {
			status: TICKET_STATUS.supportReply,
		});
		const userReplied = await insertOpenTicket(owner, 400, {
			status: TICKET_STATUS.userReply,
		});
		const start = new Date();
		const report = await closeIdle();
		const tickets = [made, replied, answered, userReplied];
		expect(await statuses(tickets)).toEqual([CLOSED, CLOSED, CLOSED, CLOSED]);
		expect("collections" in report && report.collections).toEqual([
			expect.objectContaining({
				action: "close",
				closed: 4,
				collection: "support_tickets",
				rule: "idle_support_tickets",
			}),
		]);
		for (const ticket of tickets) {
			// biome-ignore lint/performance/noAwaitInLoops: one ticket at a time keeps failures readable
			const notes = await closingNotes(ticket);
			expect(notes).toHaveLength(1);
			expect(notes[0]).toMatchObject({
				message:
					"Closed after 12 months without activity. Open a new ticket if you still need help.",
				staff: true,
				userId: SITE_AUTHOR_ID,
			});
			expect(notes[0]?.createdAt.getTime()).toBeGreaterThanOrEqual(
				start.getTime()
			);
		}
		const doc = await SupportTicketModel.collection.findOne({ _id: replied });
		expect(doc?.replyCount).toBe(2);
		const notified = await NotificationModel.collection
			.find({ recipientId: owner.id })
			.toArray();
		expect(notified).toHaveLength(4);
		const number = (await SupportTicketModel.collection.findOne({ _id: made }))
			?.number as number;
		expect(notified).toContainEqual(
			expect.objectContaining({
				category: "support",
				message: `Ticket #${number} has a new support reply.`,
				payload: { href: `/tickets/${number}`, ref: number },
				title: "Support Reply",
				type: "support.ticket.reply",
			})
		);
		const thread = await getTicketThread(number, actorOf(owner));
		expect(thread.ticket.status).toBe(CLOSED);
		expect(thread.replies.at(-1)).toMatchObject({
			author: { name: "Titan Support" },
			staff: true,
		});
		expect(thread.replies.at(-1)?.html).toContain(
			"Open a new ticket if you still need help."
		);
	});

	test("a closed ticket gets no closing note", async () => {
		const owner = await insertUser();
		const closed = await insertOpenTicket(owner, 1000, { status: CLOSED });
		await closeIdle();
		expect(await closingNotes(closed)).toHaveLength(0);
		expect(await NotificationModel.collection.countDocuments({})).toBe(0);
	});

	test("any reply, from the author, staff or anyone else, resets the clock", async () => {
		const owner = await insertUser();
		const staff = await insertUser({ role: "mod" });
		const other = await insertUser();
		// Imported shape: reply rows, no lastReplyAt on the ticket.
		const byAuthor = await insertOpenTicket(owner, 1000);
		await insertReply(byAuthor, owner, "bump", daysAgo(300));
		const byStaff = await insertOpenTicket(owner, 1000);
		await insertReply(byStaff, staff, "looking", daysAgo(300), {
			staff: true,
		});
		const byOther = await insertOpenTicket(owner, 1000);
		await insertReply(byOther, other, "same here", daysAgo(300));
		// lastReplyAt alone.
		const dated = await insertOpenTicket(owner, 1000, {
			lastReplyAt: daysAgo(300),
		});
		// A staff reply through the support pages, today.
		const live = await insertOpenTicket(owner, 1000);
		const number = (await SupportTicketModel.collection.findOne({ _id: live }))
			?.number as number;
		await replyToTicket(number, actorOf(staff, "mod"), "On it", {
			asStaff: true,
		});
		await closeIdle();
		const tickets = [byAuthor, byStaff, byOther, dated, live];
		expect(await statuses(tickets)).toEqual([
			OPEN,
			OPEN,
			OPEN,
			OPEN,
			TICKET_STATUS.supportReply,
		]);
		const notes = await Promise.all(tickets.map(closingNotes));
		expect(notes.flat()).toHaveLength(0);
	});
});

describe("tickets that stay open whatever their age", () => {
	test("a payment points at it", async () => {
		const owner = await insertUser();
		const ofOrder = await insertOpenTicket(owner, 1000);
		const byRefType = await insertOpenTicket(owner, 1000, {
			ref: { id: "7", type: "startup_order" },
		});
		const idle = await insertOpenTicket(owner, 1000);
		await StartupOrderModel.collection.insertOne({
			number: 1,
			ticketId: ofOrder,
			userId: owner.id,
		});
		await closeIdle();
		expect(await statuses([ofOrder, byRefType, idle])).toEqual([
			OPEN,
			OPEN,
			CLOSED,
		]);
	});

	test("a sponsorship request points at it", async () => {
		const owner = await insertUser();
		const ofRequest = await insertOpenTicket(owner, 1000);
		const byRefType = await insertOpenTicket(owner, 1000, {
			ref: { id: "https://youtube.example/x", type: "sponsorship" },
		});
		const idle = await insertOpenTicket(owner, 1000);
		await SponsorshipRequestModel.collection.insertOne({
			createdAt: daysAgo(1000),
			ticketId: ofRequest,
			type: "YouTube Sponsorship",
			userId: owner.id,
		});
		await closeIdle();
		expect(await statuses([ofRequest, byRefType, idle])).toEqual([
			OPEN,
			OPEN,
			CLOSED,
		]);
	});

	test("a staff application points at it (the shared check: a close would read as a decision)", async () => {
		const owner = await insertUser();
		const ofApplication = await insertOpenTicket(owner, 1000);
		await StaffApplicationModel.collection.insertOne({
			createdAt: daysAgo(1000),
			ticketId: ofApplication,
			type: "Moderator Application",
			userId: owner.id,
		});
		await closeIdle();
		expect(await statusOf(ofApplication)).toBe(OPEN);
	});
});

describe("holds do not stop a close", () => {
	test("a banned author, a held player named, an author with another open ticket", async () => {
		const banned = await insertUser({ name: "Rage Quitter" });
		await insertBan(banned);
		const reporter = await insertUser();
		const ofBanned = await insertOpenTicket(banned, 1000);
		const namesBanned = await insertOpenTicket(reporter, 1000, {
			message: `evidence for ${banned.steamId}`,
		});
		const reportsBanned = await insertOpenTicket(reporter, 1000, {
			ref: { id: "rage quitter", type: "player" },
		});
		// The reporter also has a fresh open ticket, which holds them.
		const fresh = await insertOpenTicket(reporter, 10);
		await closeIdle();
		expect(
			await statuses([ofBanned, namesBanned, reportsBanned, fresh])
		).toEqual([CLOSED, CLOSED, CLOSED, OPEN]);
	});
});

describe("off switch", () => {
	test("off closes nothing and writes nothing", async () => {
		const owner = await insertUser();
		const idle = await insertOpenTicket(owner, 1000);
		expect(await closeIdle("off")).toEqual({ mode: "off" });
		expect(await statusOf(idle)).toBe(OPEN);
		expect(await SupportReplyModel.collection.countDocuments({})).toBe(0);
		expect(await NotificationModel.collection.countDocuments({})).toBe(0);
	});
});
