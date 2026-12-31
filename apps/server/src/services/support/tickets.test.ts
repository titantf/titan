// Support tickets: numbering, owner and staff access, the reply flow and
// content reports.
// bun test apps/server/src/services/support  (local replica set, throwaway db)
import {
	afterAll,
	beforeAll,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	mongoose,
	NotificationModel,
	PlayerReportModel,
	SupportReplyModel,
	SupportTicketModel,
	TICKET_STATUS,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { SITE_AUTHOR_ID } from "./people";
import { relayText } from "./relays";
import { listMyReports, submitContentReport } from "./submissions";
import {
	type Actor,
	closeTicket,
	createUserTicket,
	getTicketThread,
	openTicket,
	replyToTicket,
} from "./tickets";

const DB_URL = process.env.SUPPORT_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;

// The shared dev machine can be slow; transactions + index builds need headroom.
setDefaultTimeout(60_000);

const oid = () => new mongoose.Types.ObjectId().toHexString();
const actor = (role = "user", name = "Player"): Actor => ({
	name,
	role,
	steamId: null,
	userId: oid(),
});

beforeAll(async () => {
	process.env.NODE_ENV = "test";
	await mongoose.connect(DB_URL);
	await resetTestDatabase();
	await SupportTicketModel.createIndexes();
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("tickets", () => {
	test("ticket numbers stay unique under concurrent creation", async () => {
		const me = actor();
		const tickets = await Promise.all(
			Array.from({ length: 15 }, (_, i) =>
				openTicket({
					actor: me,
					category: "General",
					message: `m${i}`,
					subject: `s${i}`,
				})
			)
		);
		expect(new Set(tickets.map((t) => t.number)).size).toBe(15);
	});

	test("a long answer sent to a chat is never cut in the middle of an emoji", () => {
		const ticket = {
			_id: new mongoose.Types.ObjectId(),
			number: 7,
			subject: "Help",
			userId: new mongoose.Types.ObjectId(),
		};
		const message = `${"x".repeat(1498)}😀 and more`;
		const text = relayText(ticket, { close: false, kind: "reply", message });
		expect(text).toContain(`\n\n${"x".repeat(1498)}…\n\n`);
	});

	test("staff who answer their own ticket get no notice about it", async () => {
		const mod = actor("mod", "Mod");
		const { number } = await createUserTicket(mod, {
			category: "General",
			message: "my own question",
			subject: "Mine",
		});
		const asStaff = { asStaff: true };
		const reply = await replyToTicket(number, mod, "found it", asStaff);
		expect(reply.status).toBe(TICKET_STATUS.supportReply);
		await closeTicket(number, mod, asStaff);
		const { ticket } = await getTicketThread(number, mod);
		expect(ticket.status).toBe(TICKET_STATUS.closed);
		expect(
			await NotificationModel.countDocuments({ recipientId: mod.userId })
		).toBe(0);
	});

	test("owner-only access, staff reply flow and statuses", async () => {
		const owner = actor();
		const staff = actor("mod", "Mod");
		const { number } = await createUserTicket(owner, {
			category: "General",
			message: "please <script>alert(1)</script>",
			subject: "Help me",
		});
		const thread = await getTicketThread(number, owner);
		expect(thread.ticket.html).not.toContain("<script>");
		await expect(getTicketThread(number, actor())).rejects.toMatchObject({
			status: 404,
		});
		await expect(replyToTicket(number, actor(), "hi")).rejects.toMatchObject({
			status: 404,
		});
		await expect(
			replyToTicket(number, actor(), "hi", { asStaff: true })
		).rejects.toMatchObject({ status: 403 });

		const staffReply = await replyToTicket(number, staff, "On it", {
			asStaff: true,
		});
		expect(staffReply.status).toBe(TICKET_STATUS.supportReply);
		const notes = await NotificationModel.find({ recipientId: owner.userId });
		expect(notes.map((n) => n.title)).toEqual(["Support Reply"]);

		await closeTicket(number, owner);
		await closeTicket(number, staff, { asStaff: true }); // already closed → no-op
		expect(
			await NotificationModel.countDocuments({ recipientId: owner.userId })
		).toBe(1);
		const reopened = await replyToTicket(number, owner, "still broken");
		expect(reopened.status).toBe(TICKET_STATUS.open);

		const closed = await replyToTicket(number, staff, "fixed", {
			asStaff: true,
			close: true,
		});
		expect(closed.status).toBe(TICKET_STATUS.closed);
		expect(
			(
				await NotificationModel.find({ recipientId: owner.userId }).sort({
					_id: 1,
				})
			).map((n) => n.title)
		).toEqual(["Support Reply", "Support Reply", "Ticket Closed"]);
		expect(
			await SupportReplyModel.countDocuments({
				ticketId: (await SupportTicketModel.findOne({ number }))?._id,
			})
		).toBe(3);
	});

	test("staff cannot close over an answer their page did not show", async () => {
		const owner = actor();
		const staff = actor("mod", "Mod");
		const { number } = await createUserTicket(owner, {
			category: "General",
			message: "help",
			subject: "Help me",
		});
		const onPage = { asStaff: true, seen: 0 };
		await replyToTicket(number, staff, "Which map?", { asStaff: true });
		await replyToTicket(number, owner, "The second one");

		const refused = { code: "NEW_ANSWER", status: 409 };
		await expect(closeTicket(number, staff, onPage)).rejects.toMatchObject(
			refused
		);
		await expect(
			replyToTicket(number, staff, "Closing this", { ...onPage, close: true })
		).rejects.toMatchObject(refused);
		const still = await getTicketThread(number, staff, true);
		expect(still.ticket.status).toBe(TICKET_STATUS.open);
		expect(still.replies).toHaveLength(2);

		// The page has it now.
		const closed = await closeTicket(number, staff, { asStaff: true, seen: 1 });
		expect(closed.status).toBe(TICKET_STATUS.closed);
		expect((await getTicketThread(number, owner)).ticket.status).toBe(
			TICKET_STATUS.closed
		);
	});

	test("content reports are deduplicated per user and target", async () => {
		const me = actor();
		const targetId = oid();
		await expect(
			submitContentReport(me, { reason: "x", targetId, type: "forum_thread" })
		).rejects.toMatchObject({ status: 404 });
		// Insert a bare target document (raw, the owning package validates its own shape).
		const threads = mongoose.models.ForumThread;
		if (threads) {
			await threads.collection.insertOne({
				_id: new mongoose.Types.ObjectId(targetId),
			});
		}
		await submitContentReport(me, {
			reason: "spam",
			targetId,
			type: "forum_thread",
		});
		await expect(
			submitContentReport(me, {
				reason: "again",
				targetId,
				type: "forum_thread",
			})
		).rejects.toMatchObject({ code: "ALREADY_REPORTED" });
		const ticket = await PlayerReportModel.findOne({ "ref.id": targetId });
		expect(ticket?.category).toBe("Report Thread");
		expect(ticket?.message).toContain(`/forum/thread/${targetId}`);
		// It is under "My reports", once: the refused second one is not.
		const mine = await listMyReports(me.userId, { limit: 10 });
		expect(mine.items).toMatchObject([
			{ ticketNumber: ticket?.number, type: `Thread #${targetId}` },
		]);
	});
});

// Who a ticket's owner and each reply's author show as. The site posts its
// own replies (the closing note of the retention sweep) as staff replies
// under SITE_AUTHOR_ID, and only those show as the site's support sender. The
// all-zero id is the legacy import's placeholder for a reference it has not
// resolved yet, so it must never read as the site.
describe("who a ticket and its replies show as", () => {
	const ZERO_ID = new mongoose.Types.ObjectId("000000000000000000000000");
	const staffViewer = actor("mod", "Mod");

	/** A ticket owned by `ownerId`, with reply rows written raw like the import's. */
	async function threadOf(
		ownerId: mongoose.Types.ObjectId,
		replies: Record<string, unknown>[]
	) {
		const ticket = await openTicket({
			actor: { ...actor(), userId: String(ownerId) },
			category: "General",
			message: "m",
			subject: "s",
		});
		const now = Date.now();
		await SupportReplyModel.collection.insertMany(
			replies.map((fields, i) => ({
				createdAt: new Date(now + i),
				message: `reply ${i}`,
				ticketId: ticket._id,
				updatedAt: new Date(now + i),
				...fields,
			}))
		);
		return await getTicketThread(ticket.number, staffViewer, true);
	}

	test("the site author id is an id of its own, not the zero id", () => {
		expect(String(SITE_AUTHOR_ID)).toBe("000000006879706573757070");
		expect(SITE_AUTHOR_ID.equals(ZERO_ID)).toBe(false);
		// Time zero: the driver never gives a document such an id.
		expect(SITE_AUTHOR_ID.getTimestamp().getTime()).toBe(0);
	});

	test("a ticket owner and reply authors with the zero id show as unknown", async () => {
		const thread = await threadOf(ZERO_ID, [
			{ staff: true, userId: ZERO_ID },
			{ staff: false, userId: ZERO_ID },
		]);
		expect(thread.ticket.owner).toMatchObject({
			id: String(ZERO_ID),
			name: "Unknown",
		});
		expect(thread.replies.map((r) => r.author.name)).toEqual([
			"Unknown",
			"Unknown",
		]);
	});

	test("only a staff reply under the site author id shows as the site's support sender", async () => {
		const thread = await threadOf(SITE_AUTHOR_ID, [
			{ staff: false, userId: SITE_AUTHOR_ID },
			{ userId: SITE_AUTHOR_ID },
			{ staff: true, userId: new mongoose.Types.ObjectId() },
			{ staff: true, userId: SITE_AUTHOR_ID },
		]);
		// A ticket owner is never the site, whatever the id.
		expect(thread.ticket.owner).toMatchObject({
			id: String(SITE_AUTHOR_ID),
			name: "Unknown",
		});
		expect(thread.replies.map((r) => r.author.name)).toEqual([
			"Unknown",
			"Unknown",
			"Unknown",
			"Titan Support",
		]);
		expect(thread.replies.at(-1)?.author).toMatchObject({
			id: String(SITE_AUTHOR_ID),
			role: "user",
			steamId: null,
		});
	});
});
