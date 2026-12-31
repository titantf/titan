// Bug reports on the staff console (#1363), end to end through the app: only
// staff see them and only admins delete; the filters (status, severity, area,
// reporter, linked issue), cursor paging, create / edit / delete with their
// staff log rows. They are records of their own (#1629), not in the Support
// tickets queue, and the old ticket page points at the bug report's page.
import { describe, expect, spyOn, test } from "bun:test";
import {
	BUG_REPORT_CATEGORIES,
	type BugReportDetail,
	type BugReportListResponse,
	parseBugIssue,
} from "@hype/contracts/bug-reports";
import type { TicketThread } from "@hype/contracts/support";
import type { AdminTicketList } from "@hype/contracts/support-queues";
import {
	BugReportMessageModel,
	BugReportModel,
	NotificationModel,
	ServerLogModel,
	SupportReportModel,
	SupportTicketModel,
	TICKET_STATUS,
} from "@hype/db";

import { storeOf } from "../../services/support/cases";
import {
	BUG_GROUPS,
	groupMembers,
	membersOf,
} from "../../services/support/categories";
import type { SessionUser } from "../../testing/session-users";
import { loadParityAdminSuite } from "../admin/parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();

const BASE = "/api/support/admin/bug-reports";

let nextNumber = 8100;
const players: Record<string, SessionUser> = {};

async function playerNamed(name: string): Promise<SessionUser> {
	players[name] ??= await makeUser("user", name);
	return players[name];
}

async function ticket(fields: Record<string, unknown> = {}, who = "ann") {
	const player = await playerNamed(who);
	nextNumber += 1;
	const category = String(fields.category ?? "Bug Report");
	const doc = await storeOf(category).records.create({
		message: "It broke",
		number: nextNumber,
		status: TICKET_STATUS.open,
		subject: `Bug test ${nextNumber}`,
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
	return await json<BugReportListResponse>(res);
}

const numbersOf = (page: BugReportListResponse) =>
	page.items.map((r) => r.number);

describe("bug reports (#1363)", () => {
	test("the contract's categories are the registry's bug, map bug and exploit groups", () => {
		expect<string[]>([...BUG_REPORT_CATEGORIES].sort()).toEqual(
			[...membersOf(BUG_GROUPS).names].sort()
		);
		expect(groupMembers("bugs").prefixes).toEqual([]);
	});

	test("an issue is a number, #number or a titantf/titan issue link", () => {
		expect(parseBugIssue("123")).toBe(123);
		expect(parseBugIssue(" #45 ")).toBe(45);
		expect(parseBugIssue("https://github.com/titantf/titan/issues/1363")).toBe(
			1363
		);
		expect(
			parseBugIssue("github.com/titantf/titan/issues/7#issuecomment-1")
		).toBe(7);
		expect(parseBugIssue("https://github.com/other/repo/issues/3")).toBeNull();
		expect(parseBugIssue("https://github.com/titantf/titan/pull/3")).toBeNull();
		expect(parseBugIssue("soon")).toBeNull();
		expect(parseBugIssue("0")).toBeNull();
	});

	test("players and signed-out visitors get no bug reports", async () => {
		expect((await call("GET", BASE)).status).toBe(401);
		const player = await playerNamed("ann");
		expect((await call("GET", BASE, { user: player })).status).toBe(403);
		const n = await ticket();
		expect((await call("GET", `${BASE}/${n}`, { user: player })).status).toBe(
			403
		);
		expect(
			(await call("DELETE", `${BASE}/${n}`, { user: player })).status
		).toBe(403);
	});

	test("filters: status, severity, area, reporter and linked issue", async () => {
		const tag = "Wallaby";
		const subject = (s: string) => `${tag} ${s}`;
		const high = await ticket({
			bug: { area: "website", severity: "high" },
			subject: subject("high website"),
		});
		const low = await ticket(
			{ bug: { severity: "low" }, subject: subject("low") },
			"bob"
		);
		const closed = await ticket({
			status: TICKET_STATUS.closed,
			subject: subject("closed"),
		});
		const waiting = await ticket({
			github: { issue: 99, url: "https://github.com/titantf/titan/issues/99" },
			status: TICKET_STATUS.supportReply,
			subject: subject("waiting"),
		});
		const general = await ticket({
			category: "General",
			subject: subject("not a bug"),
		});
		const q = `q=${tag}`;

		expect(numbersOf(await list(q))).toEqual([waiting, low, high]);
		expect(numbersOf(await list(`${q}&status=all`))).toEqual([
			waiting,
			closed,
			low,
			high,
		]);
		expect(numbersOf(await list(`${q}&status=closed`))).toEqual([closed]);
		expect(numbersOf(await list(`${q}&status=waiting`))).toEqual([waiting]);
		expect(numbersOf(await list(`${q}&status=needs-reply`))).toEqual([
			low,
			high,
		]);
		expect(numbersOf(await list(`${q}&severity=high`))).toEqual([high]);
		expect(numbersOf(await list(`${q}&severity=unset`))).toEqual([waiting]);
		expect(numbersOf(await list(`${q}&area=website`))).toEqual([high]);
		expect(numbersOf(await list(`${q}&area=unset`))).toEqual([waiting, low]);
		expect(numbersOf(await list(`${q}&issue=linked`))).toEqual([waiting]);
		expect(numbersOf(await list(`${q}&issue=none`))).toEqual([low, high]);
		expect(numbersOf(await list(`${q}&sort=oldest`))).toEqual([
			high,
			low,
			waiting,
		]);

		const bob = await playerNamed("bob");
		const byBob = await list(`${q}&reporter=${bob.id}`);
		expect(numbersOf(byBob)).toEqual([low]);
		expect(byBob.reporter?.id).toBe(bob.id);
		expect(byBob.items[0]?.reporter.id).toBe(bob.id);

		const [row] = (await list(`${q}&issue=linked`)).items;
		expect(row?.issue).toEqual({
			number: 99,
			url: "https://github.com/titantf/titan/issues/99",
		});
		expect(numbersOf(await list(`q=${general}`))).toEqual([]);
		expect(
			(await call("GET", `${BASE}?severity=urgent`, { user: staff.mod })).status
		).toBe(400);
	});

	test("cursor paging walks every row once, then ends", async () => {
		const tag = "Bandicoot";
		const made: number[] = [];
		for (let i = 0; i < 5; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: the rows must be made in order
			made.push(await ticket({ subject: `${tag} ${i}` }));
		}
		const seen: number[] = [];
		let cursor: string | null = null;
		let pages = 0;
		do {
			// biome-ignore lint/performance/noAwaitInLoops: each page needs the cursor of the one before
			const page: BugReportListResponse = await list(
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

	test("bug reports are not in the Support queue; its counts agree", async () => {
		const bug = await ticket({ category: "Website Bug", subject: "Numbat" });
		const other = await ticket({ category: "General", subject: "Numbat" });
		const res = await call(
			"GET",
			"/api/support/admin/tickets?queue=support&status=all&q=Numbat",
			{ user: staff.mod }
		);
		const queue = await json<AdminTicketList>(res);
		const numbers = queue.items.map((t) => t.number);
		expect(numbers).toContain(other);
		expect(numbers).not.toContain(bug);
		expect(queue.facets.groups.map((g) => g.key)).not.toContain("bugs");

		const open = await call(
			"GET",
			"/api/support/admin/tickets?queue=support&status=open&limit=1",
			{ user: staff.mod }
		);
		const openList = await json<AdminTicketList>(open);
		expect(openList.queues.find((q) => q.key === "support")?.count).toBe(
			openList.total
		);
	});

	test("the old ticket page points a bug report at its own page", async () => {
		const bug = await ticket({ category: "Server Bug" });
		const other = await ticket({ category: "General" });
		const thread = async (n: number) =>
			await json<TicketThread>(
				await call("GET", `/api/support/admin/tickets/${n}`, {
					user: staff.mod,
				})
			);
		expect((await thread(bug)).ticket.section).toBe(
			`/admin/bug-reports/${bug}`
		);
		expect((await thread(other)).ticket.section).toBeNull();
		const notBug = await call("GET", `${BASE}/${other}`, { user: staff.mod });
		expect(notBug.status).toBe(404);
	});

	test("staff log a bug for a player, edit it, and an admin deletes it", async () => {
		const carol = await playerNamed("carol");
		const created = await call("POST", BASE, {
			body: {
				area: "forum",
				message: "The reply button does nothing",
				reporterId: carol.id,
				severity: "medium",
				subject: "Forum reply button",
			},
			user: staff.mod,
		});
		expect(created.status).toBe(201);
		const { number } = await json<{ number: number }>(created);
		const stored = await BugReportModel.findOne({ number }).lean();
		expect(await SupportTicketModel.exists({ number })).toBeNull();
		expect(String(stored?.userId)).toBe(carol.id);
		expect(stored?.category).toBe("Bug Report");
		expect(stored?.bug).toEqual({ area: "forum", severity: "medium" });
		expect(
			await SupportReportModel.countDocuments({ ticketId: stored?._id })
		).toBe(1);
		expect(
			await ServerLogModel.countDocuments({
				message: { $regex: `logged bug report #${number}\\b` },
			})
		).toBe(1);

		const badIssue = await call("PATCH", `${BASE}/${number}`, {
			body: { issue: "https://github.com/other/repo/issues/1" },
			user: staff.mod,
		});
		expect(badIssue.status).toBe(400);
		expect(await codeOf(badIssue)).toBe("INVALID_ISSUE");

		const edited = await call("PATCH", `${BASE}/${number}`, {
			body: {
				area: null,
				category: "Website Bug",
				issue: "#321",
				severity: "critical",
				status: "waiting",
				subject: "Reply button",
			},
			user: staff.mod,
		});
		expect(edited.status).toBe(200);
		const detail = await json<BugReportDetail>(edited);
		expect(detail).toMatchObject({
			area: null,
			category: "Website Bug",
			issue: { number: 321 },
			severity: "critical",
			status: TICKET_STATUS.supportReply,
			subject: "Reply button",
		});
		// What the player reads under "My reports".
		const mine = await SupportReportModel.findOne({
			ticketId: stored?._id,
		}).lean();
		expect(mine?.type).toBe("Website Bug");
		expect(
			await ServerLogModel.countDocuments({
				message: { $regex: `edited bug report #${number}:` },
			})
		).toBe(1);

		const unlinked = await json<BugReportDetail>(
			await call("PATCH", `${BASE}/${number}`, {
				body: { issue: "", status: "closed" },
				user: staff.mod,
			})
		);
		expect(unlinked.issue).toBeNull();
		expect(unlinked.issueSkip).toBe("staff");
		expect(unlinked.status).toBe(TICKET_STATUS.closed);

		const asMod = await call("DELETE", `${BASE}/${number}`, {
			user: staff.mod,
		});
		expect(asMod.status).toBe(403);
		const deleted = await call("DELETE", `${BASE}/${number}`, {
			user: staff.admin,
		});
		expect(deleted.status).toBe(200);
		expect(await BugReportModel.exists({ number })).toBeNull();
		expect(
			await SupportReportModel.countDocuments({ ticketId: stored?._id })
		).toBe(0);
		expect(
			await BugReportMessageModel.countDocuments({ ticketId: stored?._id })
		).toBe(0);
		expect(
			await ServerLogModel.countDocuments({
				message: { $regex: `deleted bug report #${number}\\b` },
			})
		).toBe(1);
		const again = await call("GET", `${BASE}/${number}`, { user: staff.mod });
		expect(again.status).toBe(404);
	});

	test("an edit that cannot close the report changes and logs nothing", async () => {
		const number = await ticket({ subject: "Before" });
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
		expect(await BugReportModel.findOne({ number }).lean()).toMatchObject({
			status: TICKET_STATUS.open,
			subject: "Before",
		});
		expect(
			await ServerLogModel.countDocuments({
				message: { $regex: `edited bug report #${number}: subject "After"` },
			})
		).toBe(0);
	});

	test("an edit does not close over an answer the page did not show", async () => {
		const number = await ticket({ subject: "Before" });
		const doc = await BugReportModel.findOne({ number }).orFail().lean();
		await BugReportMessageModel.create({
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
		expect(await BugReportModel.findOne({ number }).lean()).toMatchObject({
			status: TICKET_STATUS.open,
			subject: "Before",
		});
		expect((await save(1)).status).toBe(200);
		expect((await BugReportModel.findOne({ number }).lean())?.status).toBe(
			TICKET_STATUS.closed
		);
	});

	test("deleting a copied bug report deletes its old ticket too", async () => {
		const number = await ticket();
		const copy = await BugReportModel.findOne({ number }).lean();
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

	test("logging a bug for an unknown account is refused", async () => {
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
