// Player and content reports on the staff console (#1629), end to end through
// the app: only staff see them and only admins delete; the filters (status,
// category, reporter, search), cursor paging, create / edit / reopen / close /
// delete with their staff log rows. They are records of their own, not in the
// Support tickets queue, and the old ticket page points at the report's page.
import { describe, expect, spyOn, test } from "bun:test";
import {
	REPORT_CATEGORIES,
	type ReportDetail,
	type ReportListResponse,
} from "@hype/contracts/admin-reports";
import type { TicketThread } from "@hype/contracts/support";
import type { AdminTicketList } from "@hype/contracts/support-queues";
import {
	NotificationModel,
	PlayerReportMessageModel,
	PlayerReportModel,
	ServerLogModel,
	SupportReportModel,
	SupportTicketModel,
	TICKET_STATUS,
} from "@hype/db";

import { storeOf } from "../../services/support/cases";
import { membersOf, REPORT_GROUP } from "../../services/support/categories";
import type { SessionUser } from "../../testing/session-users";
import { loadParityAdminSuite } from "../admin/parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();

const BASE = "/api/support/admin/reports";

let nextNumber = 8600;
const players: Record<string, SessionUser> = {};

async function playerNamed(name: string): Promise<SessionUser> {
	players[name] ??= await makeUser("user", name);
	return players[name];
}

async function record(fields: Record<string, unknown> = {}, who = "ann") {
	const player = await playerNamed(who);
	nextNumber += 1;
	const category = String(fields.category ?? "Player Report");
	const doc = await storeOf(category).records.create({
		message: "They cheat",
		number: nextNumber,
		status: TICKET_STATUS.open,
		subject: `Report test ${nextNumber}`,
		userId: player.id,
		...fields,
		category,
	});
	return doc.number;
}

const json = async <T>(res: Response) => (await res.json()) as T;
const codeOf = async (res: Response) =>
	(await json<{ error: { code: string } }>(res)).error.code;

async function list(query: string, user: SessionUser = staff.mod) {
	const res = await call("GET", `${BASE}?${query}`, { user });
	expect(res.status).toBe(200);
	return await json<ReportListResponse>(res);
}

const numbersOf = (page: ReportListResponse) => page.items.map((r) => r.number);

const patch = async (number: number, body: Record<string, unknown>) =>
	await json<ReportDetail>(
		await call("PATCH", `${BASE}/${number}`, { body, user: staff.mod })
	);

const logged = async (pattern: string) =>
	await ServerLogModel.countDocuments({ message: { $regex: pattern } });

describe("player and content reports (#1629)", () => {
	test("the contract's categories are the registry's reports group", () => {
		const members = membersOf([REPORT_GROUP]);
		expect<string[]>([...REPORT_CATEGORIES].sort()).toEqual(
			[...members.names].sort()
		);
		expect(members.prefixes).toEqual([]);
	});

	test("players and signed-out visitors get no reports", async () => {
		expect((await call("GET", BASE)).status).toBe(401);
		const player = await playerNamed("ann");
		expect((await call("GET", BASE, { user: player })).status).toBe(403);
		const n = await record();
		for (const method of ["GET", "DELETE"] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await call(method, `${BASE}/${n}`, { user: player });
			expect(res.status).toBe(403);
		}
	});

	test("filters: status, category, reporter and search", async () => {
		const tag = "Quokka";
		const cheating = await record({
			category: "Cheating",
			ref: { id: "some cheater", type: "player" },
			subject: `${tag} cheating`,
		});
		const spam = await record(
			{ category: "Spam", subject: `${tag} spam` },
			"bob"
		);
		const closed = await record({
			status: TICKET_STATUS.closed,
			subject: `${tag} closed`,
		});
		const q = `q=${tag}`;

		expect(numbersOf(await list(q))).toEqual([spam, cheating]);
		expect(numbersOf(await list(`${q}&status=all`))).toEqual([
			closed,
			spam,
			cheating,
		]);
		expect(numbersOf(await list(`${q}&status=closed`))).toEqual([closed]);
		expect(numbersOf(await list(`${q}&category=Spam`))).toEqual([spam]);
		expect(numbersOf(await list(`${q}&sort=oldest`))).toEqual([cheating, spam]);
		expect(numbersOf(await list(`q=${closed}&status=all`))).toEqual([closed]);

		const bob = await playerNamed("bob");
		const byBob = await list(`${q}&reporter=${bob.id}`);
		expect(numbersOf(byBob)).toEqual([spam]);
		expect(byBob.reporter?.id).toBe(bob.id);

		const [row] = (await list(`${q}&category=Cheating`)).items;
		expect(row?.about).toEqual({ id: "some cheater", type: "player" });
		expect(byBob.items[0]?.about).toBeNull();
		expect(
			(await call("GET", `${BASE}?category=General`, { user: staff.mod }))
				.status
		).toBe(400);
	});

	test("cursor paging walks every row once, then ends", async () => {
		const tag = "Potoroo";
		const made: number[] = [];
		for (let i = 0; i < 5; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: the rows must be made in order
			made.push(await record({ subject: `${tag} ${i}` }));
		}
		const seen: number[] = [];
		let cursor: string | null = null;
		let pages = 0;
		do {
			// biome-ignore lint/performance/noAwaitInLoops: each page needs the cursor of the one before
			const page: ReportListResponse = await list(
				`q=${tag}&limit=2${cursor ? `&cursor=${cursor}` : ""}`
			);
			seen.push(...numbersOf(page));
			cursor = page.nextCursor;
			pages += 1;
		} while (cursor && pages < 10);
		expect(seen).toEqual([...made].reverse());
		expect(pages).toBe(3);
		const bad = await call("GET", `${BASE}?cursor=nonsense`, {
			user: staff.mod,
		});
		expect(bad.status).toBe(400);
		expect(await codeOf(bad)).toBe("INVALID_CURSOR");
	});

	test("reports are not in the Support queue, copied or not", async () => {
		const report = await record({ subject: "Bilby" });
		const other = await record({ category: "General", subject: "Bilby" });
		// The old ticket of a report that was copied, and one that was not.
		const ann = await playerNamed("ann");
		await SupportTicketModel.create(
			[report, 8999].map((number) => ({
				category: "Player Report",
				message: "Old",
				number,
				status: TICKET_STATUS.closed,
				subject: "Bilby",
				userId: ann.id,
			}))
		);
		const res = await call(
			"GET",
			"/api/support/admin/tickets?queue=support&status=all&q=Bilby",
			{ user: staff.mod }
		);
		const queue = await json<AdminTicketList>(res);
		expect(queue.items.map((t) => t.number)).toEqual([other]);
	});

	test("the old ticket page points a report at its own page", async () => {
		const report = await record({ category: "Report Post" });
		const other = await record({ category: "General" });
		const thread = async (n: number) =>
			await json<TicketThread>(
				await call("GET", `/api/support/admin/tickets/${n}`, {
					user: staff.mod,
				})
			);
		expect((await thread(report)).ticket.section).toBe(
			`/admin/reports/${report}`
		);
		expect((await thread(other)).ticket.section).toBeNull();
		const notReport = await call("GET", `${BASE}/${other}`, {
			user: staff.mod,
		});
		expect(notReport.status).toBe(404);
	});

	test("staff log a report, edit, close and reopen it; an admin deletes it", async () => {
		const carol = await playerNamed("carol");
		const created = await call("POST", BASE, {
			body: {
				category: "Griefing",
				message: "Blocks the spawn door",
				player: "Door Blocker",
				reporterId: carol.id,
				subject: "Spawn door",
			},
			user: staff.mod,
		});
		expect(created.status).toBe(201);
		const { number } = await json<{ number: number }>(created);
		const stored = await PlayerReportModel.findOne({ number }).lean();
		expect(await SupportTicketModel.exists({ number })).toBeNull();
		expect(String(stored?.userId)).toBe(carol.id);
		expect(stored?.ref).toMatchObject({ id: "door blocker", type: "player" });
		expect(
			await SupportReportModel.countDocuments({ ticketId: stored?._id })
		).toBe(1);
		expect(await logged(`logged report #${number}\\b`)).toBe(1);

		const reply = await call(
			"POST",
			`/api/support/admin/tickets/${number}/replies`,
			{ body: { message: "We are looking at it" }, user: staff.mod }
		);
		expect(reply.status).toBeLessThan(300);
		expect(
			await PlayerReportMessageModel.countDocuments({ ticketId: stored?._id })
		).toBe(1);

		expect(
			await patch(number, {
				category: "Abusive Chat",
				status: "closed",
				subject: "Door and chat",
			})
		).toMatchObject({
			category: "Abusive Chat",
			status: TICKET_STATUS.closed,
			subject: "Door and chat",
		});
		// What the player reads under "My reports".
		const mine = await SupportReportModel.findOne({
			ticketId: stored?._id,
		}).lean();
		expect(mine?.type).toBe("Door and chat");
		expect(await logged(`edited report #${number}:`)).toBe(1);
		expect((await patch(number, { status: "open" })).status).toBe(
			TICKET_STATUS.open
		);

		const remove = async (user: SessionUser) =>
			(await call("DELETE", `${BASE}/${number}`, { user })).status;
		expect(await remove(staff.mod)).toBe(403);
		expect(await remove(staff.admin)).toBe(200);
		expect(await PlayerReportModel.exists({ number })).toBeNull();
		const byReport = { ticketId: stored?._id };
		expect(await SupportReportModel.countDocuments(byReport)).toBe(0);
		expect(await PlayerReportMessageModel.countDocuments(byReport)).toBe(0);
		expect(await logged(`deleted report #${number}\\b`)).toBe(1);
		expect(await remove(staff.admin)).toBe(404);
	});

	test("an edit that cannot close the report changes and logs nothing", async () => {
		const number = await record({ subject: "Before" });
		const broken = spyOn(NotificationModel, "create").mockRejectedValueOnce(
			new Error("the notice cannot be stored")
		);
		try {
			const res = await call("PATCH", `${BASE}/${number}`, {
				body: { status: "closed", subject: "After" },
				user: staff.mod,
			});
			expect(res.status).toBe(500);
		} finally {
			broken.mockRestore();
		}
		expect(await PlayerReportModel.findOne({ number }).lean()).toMatchObject({
			status: TICKET_STATUS.open,
			subject: "Before",
		});
		expect(await logged(`edited report #${number}:`)).toBe(0);
	});

	test("an edit does not close over an answer the page did not show", async () => {
		const number = await record({ subject: "Before" });
		const doc = await PlayerReportModel.findOne({ number }).orFail().lean();
		await PlayerReportMessageModel.create({
			message: "One more thing",
			ticketId: doc._id,
			userId: doc.userId,
		});
		const save = (seen: number) =>
			call("PATCH", `${BASE}/${number}`, {
				body: { seen, status: "closed", subject: "After" },
				user: staff.mod,
			});
		const refused = await save(0);
		expect(refused.status).toBe(409);
		expect(await codeOf(refused)).toBe("NEW_ANSWER");
		expect(await PlayerReportModel.findOne({ number }).lean()).toMatchObject({
			status: TICKET_STATUS.open,
			subject: "Before",
		});
		expect((await save(1)).status).toBe(200);
		expect((await PlayerReportModel.findOne({ number }).lean())?.status).toBe(
			TICKET_STATUS.closed
		);
	});

	test("deleting a copied report deletes its old ticket too", async () => {
		const number = await record();
		const copy = await PlayerReportModel.findOne({ number }).lean();
		await SupportTicketModel.collection.insertOne({
			...copy,
			_id: copy?._id,
		});
		const res = await call("DELETE", `${BASE}/${number}`, {
			user: staff.admin,
		});
		expect(res.status).toBe(200);
		expect(await SupportTicketModel.exists({ number })).toBeNull();
	});

	test("logging a report for an unknown account is refused", async () => {
		const res = await call("POST", BASE, {
			body: {
				message: "x",
				reporterId: "0123456789abcdef01234567",
				subject: "Nobody",
			},
			user: staff.mod,
		});
		expect(res.status).toBe(404);
	});
});
