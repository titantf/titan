// "My requests" (#1629), end to end through the app: the player's one list of
// tickets, reports, applications, requests, orders and ban appeals, wherever
// each is kept. Nobody sees or opens another player's.
import { describe, expect, test } from "bun:test";
import type { PageResult } from "@hype/contracts/pagination";
import type { TicketListItem, TicketThread } from "@hype/contracts/support";
import {
	BanAppealModel,
	NotificationModel,
	SupportTicketModel,
	TICKET_STATUS,
} from "@hype/db";

import { storeOf } from "../../services/support/cases";
import { notifyUser } from "../../services/support/notify";
import {
	supportReplyNotification,
	ticketClosedNotification,
} from "../../services/support/ticket-replies";
import type { SessionUser } from "../../testing/session-users";
import { loadParityAdminSuite } from "../admin/parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();

const LIST = "/api/support/tickets";

const CATEGORIES = {
	application: "Moderator Application",
	bug: "General Bug",
	"map-request": "Map Request (Map Addition)",
	order: "Sponsor Order",
	report: "Player Report",
	sponsorship: "Sponsorship Request",
	ticket: "General",
	titanium: "Request for Titanium Item",
} as const;

let nextNumber = 9300;

async function record(
	player: SessionUser,
	category: string,
	fields: Record<string, unknown> = {}
): Promise<number> {
	nextNumber += 1;
	const doc = await storeOf(category).records.create({
		message: "My private answer",
		number: nextNumber,
		status: TICKET_STATUS.open,
		subject: `Request ${nextNumber}`,
		userId: player.id,
		...fields,
		category,
	});
	return doc.number;
}

async function appeal(player: SessionUser): Promise<number> {
	nextNumber += 1;
	const doc = await BanAppealModel.create({
		lastMessageAt: new Date(),
		message: "My private answer",
		number: nextNumber,
		userId: player.id,
	});
	return doc.number;
}

async function list(user: SessionUser, query = "") {
	const res = await call("GET", `${LIST}?limit=50${query}`, { user });
	expect(res.status).toBe(200);
	return (await res.json()) as PageResult<TicketListItem>;
}

const numbersOf = (page: PageResult<TicketListItem>) =>
	page.items.map((row) => row.number).sort((a, b) => a - b);

describe("My requests (#1629)", () => {
	test("holds every kind, each with its kind", async () => {
		const player = await makeUser("user", "everykind");
		const made: Record<string, number> = {};
		for (const [kind, category] of Object.entries(CATEGORIES)) {
			// biome-ignore lint/performance/noAwaitInLoops: the numbers count up
			made[kind] = await record(player, category);
		}
		made.appeal = await appeal(player);

		const page = await list(player);
		expect(page.total).toBe(Object.keys(made).length);
		expect(
			Object.fromEntries(page.items.map((row) => [row.kind, row.number]))
		).toEqual(made);
		expect(page.items.find((row) => row.kind === "appeal")?.category).toBe(
			"Ban appeal"
		);
	});

	test("an old ticket that was copied shows once", async () => {
		const player = await makeUser("user", "copied");
		const category = CATEGORIES.titanium;
		const number = await record(player, category);
		// The copy keeps the id of the ticket, as here.
		const copy = await storeOf(category).records.findOne({ number }).lean();
		await SupportTicketModel.create({
			_id: copy?._id,
			category,
			message: "Old",
			number,
			status: TICKET_STATUS.open,
			subject: "Old copy",
			userId: player.id,
		});
		const page = await list(player);
		expect(numbersOf(page)).toEqual([number]);
		expect(page.total).toBe(1);
	});

	test("the search and the status work across the kinds", async () => {
		const player = await makeUser("user", "searcher");
		const open = await record(player, CATEGORIES.order, {
			subject: "Numbat server",
		});
		const closed = await record(player, CATEGORIES["map-request"], {
			status: TICKET_STATUS.closed,
			subject: "Numbat map",
		});
		const ban = await appeal(player);
		expect(numbersOf(await list(player, "&q=numbat"))).toEqual([open, closed]);
		expect(numbersOf(await list(player, "&q=appeal"))).toEqual([ban]);
		expect(numbersOf(await list(player, "&status=closed"))).toEqual([closed]);
		expect(numbersOf(await list(player, "&status=open"))).toEqual([open, ban]);
	});

	test("nobody else sees or opens them, except staff on the staff pages", async () => {
		const owner = await makeUser("user", "owner");
		const other = await makeUser("user", "other");
		await appeal(owner);
		expect((await call("GET", LIST)).status).toBe(401);
		for (const category of Object.values(CATEGORIES)) {
			// biome-ignore lint/performance/noAwaitInLoops: one kind at a time
			const n = await record(owner, category);
			const own = await call("GET", `${LIST}/${n}`, { user: owner });
			expect([category, own.status]).toEqual([category, 200]);
			expect(((await own.json()) as TicketThread).ticket.number).toBe(n);
			const theirs = await call("GET", `${LIST}/${n}`, { user: other });
			expect([category, theirs.status]).toEqual([category, 404]);
			const admin = `/api/support/admin/tickets/${n}`;
			expect((await call("GET", admin, { user: other })).status).toBe(403);
			expect((await call("GET", admin, { user: staff.mod })).status).toBe(200);
		}
		expect((await list(other)).items).toEqual([]);
	});
});

describe("the bell of a ticket that was read", () => {
	const unread = (user: SessionUser) =>
		NotificationModel.countDocuments({ read: false, recipientId: user.id });

	test("its notices up to that moment are read, newer and other ones stay", async () => {
		const player = await makeUser("user", "bellreader");
		const other = await makeUser("user", "bellother");
		const number = await record(player, CATEGORIES.ticket);
		await notifyUser(player.id, supportReplyNotification(number));
		await notifyUser(player.id, ticketClosedNotification(number));
		await notifyUser(player.id, supportReplyNotification(number + 5000));
		await notifyUser(other.id, supportReplyNotification(number));
		const read = (user: SessionUser | undefined, at: Date) =>
			call("POST", `${LIST}/${number}/read`, {
				body: { at: at.toISOString() },
				user,
			});
		const now = Date.now();

		expect((await read(undefined, new Date())).status).toBe(401);
		// The page was loaded before staff answered.
		expect((await read(player, new Date(now - 60_000))).status).toBe(200);
		expect(await unread(player)).toBe(3);

		expect((await read(player, new Date(now + 1000))).status).toBe(200);
		expect(await unread(player)).toBe(1);
		expect(await unread(other)).toBe(1);
	});
});
