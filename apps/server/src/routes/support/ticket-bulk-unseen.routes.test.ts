// "Select all matching" on the staff ticket list acts on what the list showed:
// a ticket that a player opened or answered after the list was loaded is not
// put away unread.
import { expect, test } from "bun:test";
import type { TicketBulkResult } from "@hype/contracts/support-bulk";
import {
	type mongoose,
	SupportReplyModel,
	SupportTicketModel,
	TICKET_STATUS,
} from "@hype/db";

import { loadParityAdminSuite } from "../admin/parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();

const BULK = "/api/support/admin/tickets/bulk";
const LISTED = new Date("2026-03-01T12:00:00.000Z");
const before = new Date(LISTED.getTime() - 60_000);
const after = new Date(LISTED.getTime() + 60_000);

const ANSWERED = "has a new answer from the player, read it first";
const OPENED = "opened after this list was loaded, read it first";

const statusOf = async (number: number) =>
	(await SupportTicketModel.findOne({ number }).lean())?.status;

test("close, delete and waiting leave out what came in after the list", async () => {
	const player = await makeUser("user", "unseen");
	const ticket = async (number: number, createdAt: Date) =>
		await SupportTicketModel.create({
			category: "General",
			createdAt,
			number,
			status: TICKET_STATUS.open,
			subject: `Pangolin ${number}`,
			userId: player.id,
		});
	const reply = async (
		ticketId: mongoose.Types.ObjectId,
		createdAt: Date,
		isStaff: boolean
	) =>
		await SupportReplyModel.create({
			createdAt,
			message: "One more thing",
			staff: isStaff,
			ticketId,
			userId: isStaff ? staff.mod.id : player.id,
		});
	const read = await ticket(8801, before);
	await reply(read._id, before, false);
	await reply(read._id, after, true);
	const answered = await ticket(8802, before);
	await reply(answered._id, after, false);
	await ticket(8803, after);

	const run = async (action: Record<string, unknown>) => {
		const res = await call("POST", BULK, {
			body: {
				...action,
				filter: { q: "pangolin", status: "open" },
				listedAt: LISTED.toISOString(),
			},
			user: staff.admin,
		});
		expect(res.status).toBe(200);
		return (await res.json()) as TicketBulkResult;
	};
	const unseen = [
		{ number: 8803, why: OPENED },
		{ number: 8802, why: ANSWERED },
	];

	expect(await run({ action: "status", status: "waiting" })).toEqual({
		changed: [8801],
		skipped: unseen,
	});
	expect(await run({ action: "close" })).toEqual({
		changed: [8801],
		skipped: unseen,
	});
	expect(await run({ action: "delete" })).toEqual({
		changed: [],
		skipped: unseen,
	});
	expect(await statusOf(8802)).toBe(TICKET_STATUS.open);
	expect(await statusOf(8803)).toBe(TICKET_STATUS.open);

	// Nothing is buried by a priority: every match gets it.
	const priority = await run({ action: "priority", priority: "high" });
	expect(priority.changed).toEqual([8803, 8802]);
});
