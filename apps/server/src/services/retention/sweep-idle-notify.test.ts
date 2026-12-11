// Telling the authors of the idle tickets a run closed, against the local
// replica set. The notifications go out after the close has committed, so
// nothing there may fail the run: a ticket without an author (an imported one
// whose author the import could not resolve) is closed without a
// notification, a notification that fails is logged, and in both cases the
// other authors are still told and the rest of the run still happens.
import type { Mock } from "bun:test";
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	spyOn,
	test,
} from "bun:test";
import {
	NotificationModel,
	ProfileModel,
	SupportReplyModel,
	SupportTicketModel,
	TICKET_STATUS,
} from "@hype/db";
import { log } from "evlog";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import { IDLE_TICKET_CLOSING_NOTE, idleTicketRule } from "./idle-ticket-rule";
import { runRetention } from "./sweep";
import type { Player } from "./test-helpers";
import {
	closeRetentionDb,
	emptyCollections,
	insertOpenTicket,
	insertUser,
	newSteamId,
	openRetentionDb,
	SETUP_TIMEOUT_MS,
} from "./test-helpers";

type Id = Awaited<ReturnType<typeof insertOpenTicket>>;

const quick = { pauseMs: 0 };
const NOTIFY_FAILED = "retention.idle_ticket_notify_failed";

const ticketOf = (ticket: Id) =>
	SupportTicketModel.collection.findOne({ _id: ticket });

const statuses = (tickets: readonly Id[]) =>
	Promise.all(tickets.map(async (t) => (await ticketOf(t))?.status));

const closingNotes = (tickets: readonly Id[]) =>
	Promise.all(
		tickets.map((ticketId) =>
			SupportReplyModel.collection.countDocuments({
				message: IDLE_TICKET_CLOSING_NOTE,
				ticketId,
			})
		)
	);

/** The ticket numbers `player` has a "Support Reply" notification for. */
const notifiedOf = async (player: Player) =>
	(
		await NotificationModel.collection
			.find({ recipientId: player.id, type: "support.ticket.reply" })
			.toArray()
	)
		.map((n) => n.payload?.ref as number)
		.sort((a, b) => a - b);

const numbersOf = async (tickets: readonly Id[]) =>
	(await Promise.all(tickets.map(ticketOf)))
		.map((t) => t?.number as number)
		.sort((a, b) => a - b);

let warn: Mock<typeof log.warn>;

/** The failed-notification events logged so far in this test. */
const failuresLogged = () =>
	warn.mock.calls
		.map(([event]) => event as Record<string, unknown>)
		.filter((event) => event?.action === NOTIFY_FAILED);

beforeAll(() => openRetentionDb(SERVER_TEST_DB_URL), SETUP_TIMEOUT_MS);
afterAll(closeRetentionDb);
beforeEach(async () => {
	await emptyCollections();
	warn = spyOn(log, "warn");
});
afterEach(() => {
	warn.mockRestore();
});

describe("the authors are told after the commit, and nothing there fails the run", () => {
	test("an idle ticket without an author is closed without a notification, the run completes and the later tickets are still notified", async () => {
		const owner = await insertUser();
		// Oldest first: the sweep walks, and closes, by age. Imported shape:
		// the author reference set to null, or not there at all.
		const first = await insertOpenTicket(owner, 1200);
		const nullAuthor = await insertOpenTicket(owner, 1100, { userId: null });
		const second = await insertOpenTicket(owner, 1000);
		const noAuthorField = await insertOpenTicket(owner, 900);
		await SupportTicketModel.collection.updateOne(
			{ _id: noAuthorField },
			{ $unset: { userId: "" } }
		);
		const third = await insertOpenTicket(owner, 800);
		// The step of the run that comes after the rules.
		await ProfileModel.collection.insertOne({
			credits: 50,
			lastIp: "198.51.100.1",
			steamId: newSteamId(),
			userId: owner.id,
		});
		const tickets = [first, nullAuthor, second, noAuthorField, third];

		const report = await runRetention({ limits: quick, mode: "delete" });

		expect(await statuses(tickets)).toEqual(
			tickets.map(() => TICKET_STATUS.closed)
		);
		expect(await closingNotes(tickets)).toEqual([1, 1, 1, 1, 1]);
		const outcomes = "collections" in report ? report.collections : [];
		expect(
			outcomes.find((c) => c.rule === "idle_support_tickets")
		).toMatchObject({ action: "close", closed: 5 });
		// The run went on past the rules.
		expect("lastIp" in report && report.lastIp).toEqual({
			cleared: 1,
			remaining: 0,
		});
		// The three tickets with an author, the two after the author-less
		// ones included; nothing for nobody.
		expect(await notifiedOf(owner)).toEqual(
			await numbersOf([first, second, third])
		);
		expect(await NotificationModel.collection.countDocuments({})).toBe(3);
		// Skipped, not tried and caught.
		expect(failuresLogged()).toEqual([]);
	});

	test("a notification that fails is logged, its ticket stays closed and the next authors are still told", async () => {
		const owners = await Promise.all([
			insertUser(),
			insertUser(),
			insertUser(),
		]);
		const tickets = await Promise.all(
			owners.map((owner, i) => insertOpenTicket(owner, 1200 - i * 100))
		);
		const numbers = await numbersOf(tickets);
		const create = spyOn(NotificationModel, "create");
		create.mockRejectedValueOnce(new Error("notifications unavailable"));
		try {
			const report = await runRetention({
				limits: quick,
				mode: "delete",
				rules: [idleTicketRule],
			});
			expect("collections" in report && report.collections).toEqual([
				expect.objectContaining({ action: "close", closed: 3 }),
			]);
		} finally {
			create.mockRestore();
		}
		expect(await statuses(tickets)).toEqual(
			tickets.map(() => TICKET_STATUS.closed)
		);
		expect(await closingNotes(tickets)).toEqual([1, 1, 1]);
		const told = (await Promise.all(owners.map(notifiedOf))).flat();
		expect(told).toHaveLength(2);
		// The one ticket whose notification failed is the one logged.
		const untold = numbers.filter((n) => !told.includes(n));
		expect(failuresLogged()).toEqual([
			{
				action: NOTIFY_FAILED,
				error: expect.objectContaining({
					message: "notifications unavailable",
				}),
				ticket: untold[0],
			},
		]);
	});
});
