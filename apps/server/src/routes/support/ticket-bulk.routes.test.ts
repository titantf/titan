// Staff bulk actions on support tickets (#785), end to end through the app:
// only staff may call them, deleting needs admin (checked per ticket), each
// changed ticket gets its own staff log row, tickets that cannot change are
// skipped with a reason, and "select all matching" acts on the list filter.
import { beforeEach, describe, expect, spyOn, test } from "bun:test";
import type {
	TicketAssignee,
	TicketBulkResult,
} from "@hype/contracts/support-bulk";
import type { AdminTicketList } from "@hype/contracts/support-queues";
import {
	NotificationModel,
	RateLimitModel,
	ServerLogModel,
	SupportReplyModel,
	SupportReportModel,
	SupportTicketModel,
	TICKET_STATUS,
} from "@hype/db";

import type { SessionUser } from "../../testing/session-users";
import { loadParityAdminSuite } from "../admin/parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();

const BULK = "/api/support/admin/tickets/bulk";
const { closed, open, supportReply, userReply } = TICKET_STATUS;

let player: SessionUser;
let nextNumber = 7000;

async function ticket(fields: Record<string, unknown> = {}) {
	if (!player) {
		player = await makeUser("user");
	}
	nextNumber += 1;
	const doc = await SupportTicketModel.create({
		category: "General",
		number: nextNumber,
		status: open,
		subject: `Bulk test ${nextNumber}`,
		userId: player.id,
		...fields,
	});
	return doc.number;
}

const bulk = (user: SessionUser | undefined, body: Record<string, unknown>) =>
	call("POST", BULK, { body, user });

async function bulkOk(
	user: SessionUser,
	body: Record<string, unknown>
): Promise<TicketBulkResult> {
	const res = await bulk(user, body);
	expect(res.status).toBe(200);
	return (await res.json()) as TicketBulkResult;
}

const codeOf = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

const loaded = (number: number) =>
	SupportTicketModel.findOne({ number }).lean<{
		assigneeId?: unknown;
		priority?: string;
		status: number;
		tags?: string[];
	}>();

const BULK_LIMIT_KEY = /^support\.staff\.bulk/;

const logsAbout = (number: number) =>
	ServerLogModel.countDocuments({
		message: { $regex: `ticket #${number}\\b.*\\(bulk\\)$` },
	});

beforeEach(async () => {
	// The 20 per minute limit is not what these tests are about.
	await RateLimitModel.deleteMany({ key: BULK_LIMIT_KEY });
});

describe("who may run bulk actions", () => {
	test("signed out 401, a player 403, on the action and the assignee list", async () => {
		const n = await ticket();
		expect(
			(await bulk(undefined, { action: "close", numbers: [n] })).status
		).toBe(401);
		const user = await makeUser("user");
		expect((await bulk(user, { action: "close", numbers: [n] })).status).toBe(
			403
		);
		const list = await call("GET", "/api/support/admin/tickets/assignees", {
			user,
		});
		expect(list.status).toBe(403);
		expect((await loaded(n))?.status).toBe(open);
	});

	test("a mod cannot delete: every ticket is skipped and kept", async () => {
		const n = await ticket();
		const result = await bulkOk(staff.mod, { action: "delete", numbers: [n] });
		expect(result.changed).toEqual([]);
		expect(result.skipped).toEqual([
			{ number: n, why: "only admins can delete tickets" },
		]);
		expect(await loaded(n)).not.toBeNull();
	});

	test("numbers or a filter, not both and not neither", async () => {
		const n = await ticket();
		const both = await bulk(staff.mod, {
			action: "close",
			filter: { status: "open" },
			numbers: [n],
		});
		expect(both.status).toBe(400);
		expect((await bulk(staff.mod, { action: "close" })).status).toBe(400);
	});
});

describe("close and reopen", () => {
	test("close and delete leave a ticket the player answered since the list was loaded", async () => {
		const a = await ticket();
		const doc = await SupportTicketModel.findOne({ number: a }).orFail().lean();
		const reply = await SupportReplyModel.create({
			message: "One more thing",
			ticketId: doc._id,
			userId: player.id,
		});
		const at = new Date(reply.get("createdAt")).getTime();
		const shown = (ms: number) => ({ [a]: new Date(at + ms).toISOString() });
		const why = "has a new answer from the player, read it first";
		for (const action of ["close", "delete"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one action after the other
			const result = await bulkOk(staff.admin, {
				action,
				numbers: [a],
				shown: shown(-1),
			});
			expect(result).toEqual({ changed: [], skipped: [{ number: a, why }] });
		}
		expect((await loaded(a))?.status).toBe(open);
		const seen = await bulkOk(staff.admin, {
			action: "close",
			numbers: [a],
			shown: shown(0),
		});
		expect(seen.changed).toEqual([a]);
	});

	test("closes the open ones, skips the closed one, tells each owner, logs each", async () => {
		const a = await ticket();
		const b = await ticket({ status: userReply });
		const c = await ticket({ status: closed });
		const result = await bulkOk(staff.mod, {
			action: "close",
			numbers: [a, b, c, 999_999],
		});
		expect(result.changed.sort()).toEqual([a, b].sort());
		expect(result.skipped).toEqual([
			{ number: c, why: "already closed" },
			{ number: 999_999, why: "not found" },
		]);
		for (const n of [a, b]) {
			// biome-ignore lint/performance/noAwaitInLoops: one ticket at a time keeps the failure readable
			expect((await loaded(n))?.status).toBe(closed);
			expect(await logsAbout(n)).toBe(1);
			expect(
				await NotificationModel.countDocuments({
					"payload.ref": n,
					type: "support.ticket.closed",
				})
			).toBe(1);
		}
		expect(await logsAbout(c)).toBe(0);
	});

	test("a ticket without an author closes like any other, alone and in a bulk", async () => {
		// As the old import wrote a ticket whose author it could not resolve.
		const authorless = async () => {
			const number = await ticket();
			await SupportTicketModel.collection.updateOne(
				{ number },
				{ $unset: { userId: "" } }
			);
			return number;
		};
		const a = await ticket();
		const b = await authorless();
		const c = await ticket();
		const result = await bulkOk(staff.mod, {
			action: "close",
			numbers: [a, b, c],
		});
		expect(result).toEqual({ changed: [a, b, c], skipped: [] });
		expect((await loaded(b))?.status).toBe(closed);

		const single = await authorless();
		const path = `/api/support/admin/tickets/${single}`;
		const reply = await call("POST", `${path}/replies`, {
			body: { message: "We found it" },
			user: staff.mod,
		});
		expect(reply.status).toBeLessThan(300);
		expect((await loaded(single))?.status).toBe(supportReply);
		const close = await call("POST", `${path}/close`, { user: staff.mod });
		expect(close.status).toBeLessThan(300);
		expect((await loaded(single))?.status).toBe(closed);
	});

	test("an error halfway tells what changed, what failed and what was not tried", async () => {
		// Closing your own ticket sends no notice, so the failing one is b's.
		const a = await ticket({ userId: staff.mod.id });
		const b = await ticket();
		const c = await ticket();
		const broken = spyOn(NotificationModel, "create").mockRejectedValueOnce(
			new Error("the notice cannot be stored")
		);
		try {
			const result = await bulkOk(staff.mod, {
				action: "close",
				numbers: [a, b, c],
			});
			expect(result.changed).toEqual([a]);
			expect(result.skipped.map((s) => s.number)).toEqual([b, c]);
		} finally {
			broken.mockRestore();
		}
		expect((await loaded(a))?.status).toBe(closed);
		expect((await loaded(b))?.status).toBe(open);
		expect((await loaded(c))?.status).toBe(open);
		expect(await logsAbout(b)).toBe(0);
	});

	test("a ban appeal kept from the old tickets is not touched", async () => {
		const n = await ticket({ category: "Appeal a Ban" });
		const result = await bulkOk(staff.admin, { action: "close", numbers: [n] });
		expect(result.skipped).toEqual([{ number: n, why: "not found" }]);
		expect((await loaded(n))?.status).toBe(open);
	});

	test("reopen sets closed tickets to open and skips open ones", async () => {
		const a = await ticket({ status: closed });
		const b = await ticket();
		const result = await bulkOk(staff.mod, {
			action: "reopen",
			numbers: [a, b],
		});
		expect(result.changed).toEqual([a]);
		expect(result.skipped).toEqual([{ number: b, why: "not closed" }]);
		expect((await loaded(a))?.status).toBe(open);
	});
});

describe("assign, priority, status, tag", () => {
	test("assigns to a staff member, shows in the list, and unassigns", async () => {
		const a = await ticket({ subject: "Assign me please" });
		const list = await call("GET", "/api/support/admin/tickets/assignees", {
			user: staff.mod,
		});
		expect(list.status).toBe(200);
		const { items } = (await list.json()) as { items: TicketAssignee[] };
		expect(items.map((s) => s.id)).toContain(staff.admin.id);
		expect(items.map((s) => s.id)).not.toContain(player.id);

		const result = await bulkOk(staff.mod, {
			action: "assign",
			assigneeId: staff.admin.id,
			numbers: [a],
		});
		expect(result.changed).toEqual([a]);
		expect(String((await loaded(a))?.assigneeId)).toBe(staff.admin.id);
		const rows = await call(
			"GET",
			"/api/support/admin/tickets?status=all&q=Assign%20me%20please",
			{ user: staff.mod }
		);
		const body = (await rows.json()) as {
			items: { assignee: { id: string } | null; number: number }[];
		};
		expect(body.items.find((t) => t.number === a)?.assignee?.id).toBe(
			staff.admin.id
		);

		const again = await bulkOk(staff.mod, {
			action: "assign",
			assigneeId: null,
			numbers: [a],
		});
		expect(again.changed).toEqual([a]);
		expect((await loaded(a))?.assigneeId).toBeUndefined();
	});

	test("a player is never an assignee", async () => {
		const a = await ticket();
		const res = await bulk(staff.mod, {
			action: "assign",
			assigneeId: player.id,
			numbers: [a],
		});
		expect(res.status).toBe(400);
		expect(await codeOf(res)).toBe("ASSIGNEE_NOT_STAFF");
	});

	test("priority, status and a tag, each skipped when already so", async () => {
		const a = await ticket();
		const b = await ticket({ priority: "high", status: supportReply });
		const prio = await bulkOk(staff.mod, {
			action: "priority",
			numbers: [a, b],
			priority: "high",
		});
		expect(prio.changed).toEqual([a]);
		expect(prio.skipped).toEqual([{ number: b, why: "already high" }]);
		expect((await loaded(a))?.priority).toBe("high");

		const status = await bulkOk(staff.mod, {
			action: "status",
			numbers: [a, b],
			status: "waiting",
		});
		expect(status.changed).toEqual([a]);
		expect((await loaded(a))?.status).toBe(supportReply);

		const tag = await bulkOk(staff.mod, {
			action: "tag",
			numbers: [a, b],
			tag: "Needs Dev!",
		});
		expect(tag.changed.sort()).toEqual([a, b].sort());
		expect((await loaded(a))?.tags).toEqual(["needs-dev"]);
		const twice = await bulkOk(staff.mod, {
			action: "tag",
			numbers: [a],
			tag: "needs-dev",
		});
		expect(twice.skipped).toEqual([{ number: a, why: "already tagged" }]);
		const bad = await bulk(staff.mod, {
			action: "tag",
			numbers: [a],
			tag: "!!",
		});
		expect(await codeOf(bad)).toBe("TAG_INVALID");
	});
});

describe("delete and select all matching", () => {
	test("an admin deletes a ticket and its replies; a linked one is kept", async () => {
		const a = await ticket();
		const linked = await ticket();
		const linkedDoc = await SupportTicketModel.findOne({ number: linked });
		await SupportReplyModel.create({
			message: "a reply",
			ticketId: (await SupportTicketModel.findOne({ number: a }))?._id,
			userId: player.id,
		});
		await SupportReportModel.create({
			ticketId: linkedDoc?._id,
			type: "Player",
			userId: player.id,
		});
		const result = await bulkOk(staff.admin, {
			action: "delete",
			numbers: [a, linked],
		});
		expect(result.changed).toEqual([a]);
		expect(result.skipped[0]?.number).toBe(linked);
		expect(await loaded(a)).toBeNull();
		expect(await loaded(linked)).not.toBeNull();
		expect(await logsAbout(a)).toBe(1);
	});

	test("a filter acts on every ticket it matches, and refuses an empty match", async () => {
		const a = await ticket({ subject: "Zebra crossing lag" });
		const b = await ticket({ subject: "Zebra map crash" });
		const other = await ticket({ subject: "Something else" });
		const result = await bulkOk(staff.mod, {
			action: "close",
			filter: { q: "zebra", status: "open" },
		});
		expect(result.changed.sort()).toEqual([a, b].sort());
		expect((await loaded(other))?.status).toBe(open);
		const none = await bulk(staff.mod, {
			action: "close",
			filter: { q: "no-such-words-here", status: "open" },
		});
		expect(await codeOf(none)).toBe("BULK_SIZE");
	});

	test("a category filter acts on that category only (#534)", async () => {
		const wanted = await ticket({
			category: "Payment Issue",
			subject: "Numbat refund",
		});
		const other = await ticket({ subject: "Numbat question" });
		const listed = await call(
			"GET",
			"/api/support/admin/tickets?status=open&q=numbat&category=Payment%20Issue",
			{ user: staff.mod }
		);
		const list = (await listed.json()) as AdminTicketList;
		expect(list.items.map((t) => t.number)).toEqual([wanted]);

		const result = await bulkOk(staff.mod, {
			action: "close",
			filter: { category: "Payment Issue", q: "numbat", status: "open" },
		});
		expect(result.changed).toEqual([wanted]);
		expect((await loaded(wanted))?.status).toBe(closed);
		expect((await loaded(other))?.status).toBe(open);
	});

	test("a filter leaves the records of a staff section alone (#1629)", async () => {
		const support = await ticket({ subject: "Quokka lag spike" });
		const map = await ticket({
			category: "Map Request (Update)",
			subject: "Quokka cp_dustbowl stuck spot",
		});
		const maps = await bulk(staff.mod, {
			action: "close",
			filter: { q: "quokka", queue: "maps", status: "open" },
		});
		expect(await codeOf(maps)).toBe("BULK_SIZE");
		const result = await bulkOk(staff.mod, {
			action: "close",
			filter: { q: "quokka", status: "open" },
		});
		expect(result.changed).toEqual([support]);
		expect((await loaded(map))?.status).toBe(open);
	});
});

describe("the staff list's open count (#857)", () => {
	test("each queue's open count is what its Open tab lists", async () => {
		await ticket({
			category: "Map Request (Update)",
			subject: "Wombat koth_harvest hole",
		});
		await ticket({
			category: "Map Request (Update)",
			subject: "Wombat pl_upward clip",
		});
		await ticket({ subject: "Wombat payment question" });
		const lists = await Promise.all(
			(["support", "maps"] as const).map(async (queue) => {
				const res = await call(
					"GET",
					`/api/support/admin/tickets?queue=${queue}&status=open&limit=1`,
					{ user: staff.mod }
				);
				expect(res.status).toBe(200);
				return { list: (await res.json()) as AdminTicketList, queue };
			})
		);
		for (const { list, queue } of lists) {
			const openInQueue = list.queues.find((q) => q.key === queue)?.count;
			expect(list.query.queue).toBe(queue);
			expect(list.total).toBe(openInQueue ?? -1);
			// Map requests have a staff section of their own (#1629).
			expect(list.total > 0).toBe(queue === "support");
		}
	});
});
