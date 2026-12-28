// Closed tickets, 2 years after close, against the local replica set: what
// dates a close, what goes with a ticket (replies, report rows) and which
// tickets stay whatever their age.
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
	StartupOrderModel,
	SupportReplyModel,
	SupportReportModel,
	SupportTicketModel,
	SupportTopicModel,
	TICKET_STATUS,
} from "@hype/db";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import { loadHolds } from "./holds";
import { runRetention } from "./sweep";
import {
	closeRetentionDb,
	daysAgo,
	emptyCollections,
	idAt,
	insertBan,
	insertReply,
	insertTicket,
	insertUser,
	openRetentionDb,
	remaining,
	SETUP_TIMEOUT_MS,
	stillThere,
} from "./test-helpers";
import { closedTicketRule } from "./ticket-rule";

const sweep = () => runRetention({ limits: { pauseMs: 0 }, mode: "delete" });

beforeAll(() => openRetentionDb(SERVER_TEST_DB_URL), SETUP_TIMEOUT_MS);
afterAll(closeRetentionDb);
beforeEach(emptyCollections);

describe("what dates a close", () => {
	test("a ticket closed over 2 years ago goes with its replies, report row and public topic", async () => {
		const owner = await insertUser();
		const ticket = await insertTicket(owner);
		const reply = await insertReply(ticket, owner);
		await SupportReportModel.collection.insertOne({
			createdAt: daysAgo(1200),
			kind: "player",
			ticketId: ticket,
			type: "Player Report (x)",
			userId: owner.id,
		});
		await SupportTopicModel.collection.insertOne({
			number: 1,
			shared: true,
			ticketId: ticket,
			title: "How do I join?",
			userId: owner.id,
		});
		const report = await runRetention({
			limits: { pauseMs: 0 },
			mode: "delete",
		});
		expect(await stillThere(SupportTicketModel, ticket)).toBe(false);
		expect(await stillThere(SupportReplyModel, reply)).toBe(false);
		expect(await SupportReportModel.collection.countDocuments({})).toBe(0);
		expect(await SupportTopicModel.collection.countDocuments({})).toBe(0);
		const outcome =
			"collections" in report
				? report.collections.find((c) => c.collection === "support_tickets")
				: undefined;
		expect(outcome?.deleted).toBe(1);
		expect(outcome?.dependents).toEqual({
			support_replies: 1,
			support_reports: 1,
			support_topics: 1,
		});
	});

	test("a close, a write or a reply inside the 2 years keeps the ticket", async () => {
		const owner = await insertUser();
		const closedRecently = await insertTicket(owner, {
			updatedAt: daysAgo(700),
		});
		const repliedRecently = await insertTicket(owner, {
			lastReplyAt: daysAgo(10),
		});
		const repliedOld = await insertTicket(owner, {
			lastReplyAt: daysAgo(800),
		});
		await sweep();
		expect(
			await remaining(SupportTicketModel, [closedRecently, repliedRecently])
		).toEqual([true, true]);
		expect(await stillThere(SupportTicketModel, repliedOld)).toBe(false);
	});

	test("an imported ticket (no updatedAt) is dated by its import, its _id", async () => {
		const owner = await insertUser();
		const legacy = (importedAt: Date) =>
			SupportTicketModel.collection
				.insertOne({
					_id: idAt(importedAt),
					category: "General",
					createdAt: daysAgo(3000),
					message: "old",
					number: Math.floor(Math.random() * 1e9),
					status: TICKET_STATUS.closed,
					steamId: owner.steamId,
					subject: "old",
					userId: owner.id,
				})
				.then((r) => r.insertedId);
		const importedLately = await legacy(daysAgo(30));
		const importedLongAgo = await legacy(daysAgo(800));
		await sweep();
		expect(await stillThere(SupportTicketModel, importedLately)).toBe(true);
		expect(await stillThere(SupportTicketModel, importedLongAgo)).toBe(false);
	});

	test("an open ticket stays, whatever its age", async () => {
		const owner = await insertUser();
		const tickets = await Promise.all(
			[
				TICKET_STATUS.open,
				TICKET_STATUS.supportReply,
				TICKET_STATUS.userReply,
			].map((status) => insertTicket(owner, { status }))
		);
		await sweep();
		expect(await remaining(SupportTicketModel, tickets)).toEqual([
			true,
			true,
			true,
		]);
	});
});

describe("tickets that stay whatever their age", () => {
	test("a payment, a staff application or a sponsorship request points at it", async () => {
		// The ticket rule alone: an application's ticket follows the
		// application (./sweep-applications.test.ts).
		const owner = await insertUser();
		const ofOrder = await insertTicket(owner);
		const ofApplication = await insertTicket(owner);
		const ofSponsorship = await insertTicket(owner);
		const byRefType = await insertTicket(owner, {
			ref: { id: "42", type: "startup_order" },
		});
		await StartupOrderModel.collection.insertOne({
			number: 1,
			ticketId: ofOrder,
			userId: owner.id,
		});
		const indexRow = { createdAt: daysAgo(1200), type: "x", userId: owner.id };
		await StaffApplicationModel.collection.insertOne({
			...indexRow,
			ticketId: ofApplication,
		});
		await SponsorshipRequestModel.collection.insertOne({
			...indexRow,
			ticketId: ofSponsorship,
		});
		await runRetention({
			limits: { pauseMs: 0 },
			mode: "delete",
			rules: [closedTicketRule],
		});
		expect(
			await remaining(SupportTicketModel, [
				ofOrder,
				ofApplication,
				ofSponsorship,
				byRefType,
			])
		).toEqual([true, true, true, true]);
	});

	test("it is a held player's, or names one by SteamID or nickname", async () => {
		const banned = await insertUser({ name: "Rage Quitter" });
		await insertBan(banned);
		const reporter = await insertUser();
		const ownTicket = await insertTicket(banned);
		const namesInMessage = await insertTicket(reporter, {
			message: `evidence for ${banned.steamId}`,
		});
		const namesInReply = await insertTicket(reporter);
		await insertReply(namesInReply, reporter, `profile ${banned.steamId}`);
		const namesByNickname = await insertTicket(reporter, {
			ref: { id: "rage quitter", type: "player" },
		});
		const unrelated = await insertTicket(reporter, {
			ref: { id: "someone else", type: "player" },
		});
		await sweep();
		expect(
			await remaining(SupportTicketModel, [
				ownTicket,
				namesInMessage,
				namesInReply,
				namesByNickname,
			])
		).toEqual([true, true, true, true]);
		expect(await stillThere(SupportTicketModel, unrelated)).toBe(false);
	});
});

describe("deleting re-checks each ticket", () => {
	test("a ticket reopened after it was read is not deleted, nor its replies", async () => {
		const owner = await insertUser();
		const ticket = await insertTicket(owner);
		const reply = await insertReply(ticket, owner);
		const cutoff = daysAgo(731);
		const filter = closedTicketRule.expired(cutoff);
		await SupportTicketModel.collection.updateOne(
			{ _id: ticket },
			{ $set: { status: TICKET_STATUS.userReply } }
		);
		const now = new Date();
		const ctx = { cutoff, holds: await loadHolds(now), now };
		const result = await closedTicketRule.remove?.([ticket], filter, ctx);
		expect(result).toEqual({ deleted: 0, dependents: {} });
		expect(await stillThere(SupportTicketModel, ticket)).toBe(true);
		expect(await stillThere(SupportReplyModel, reply)).toBe(true);
	});
});
