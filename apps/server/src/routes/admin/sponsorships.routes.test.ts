// Creator sponsorships on the staff console (/admin/sponsorships, #1363): who
// may list, add, edit and delete them, the cursor and filter checks, and what
// the old ticket links lead to. Its conversation is a record of its own
// (#1629); one that was not copied out of the tickets yet still works.
import { describe, expect, test } from "bun:test";
import type {
	SponsorshipDetail,
	SponsorshipListResponse,
} from "@hype/contracts/admin-sponsorships";
import type { SponsorshipReview } from "@hype/contracts/creator";
import type { TicketThread } from "@hype/contracts/support";
import {
	ServerLogModel,
	SponsorshipThreadModel,
	SupportTicketModel,
} from "@hype/db";

import { MAX_TEXT } from "../../services/support/constants";
import type { SessionUser } from "../../testing/session-users";
import { loadParityAdminSuite } from "./parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();

const json = async <T>(res: Response) => (await res.json()) as T;
const codeOf = async (res: Response) =>
	(await json<{ error: { code: string } }>(res)).error.code;

let video = 0;
const add = (sponsor: SessionUser, user: SessionUser = staff.mod) => {
	video += 1;
	return call("POST", "/api/admin/sponsorships", {
		body: {
			description: "Koth on Titan",
			link: `https://www.youtube.com/watch?v=rte${String(video).padStart(8, "0")}`,
			rewardGems: 1200,
			server: "Titan KOTH",
			steamId: sponsor.steamId,
			youtubeHandle: "@RouteClips",
		},
		user,
	});
};

describe("permissions", () => {
	test("players cannot open the list; signed out is 401", async () => {
		const player = await makeUser("user");
		expect(
			(await call("GET", "/api/admin/sponsorships", { user: player })).status
		).toBe(403);
		expect((await call("GET", "/api/admin/sponsorships")).status).toBe(401);
		const sponsor = await makeUser("user");
		expect((await add(sponsor, player)).status).toBe(403);
	});

	test("a mod adds, views and edits; only an admin deletes", async () => {
		const sponsor = await makeUser("user", "Route Sponsor");
		const created = await add(sponsor);
		expect(created.status).toBe(201);
		const row = await json<SponsorshipDetail>(created);
		expect(row).toMatchObject({
			addedBy: { id: staff.mod.id },
			rewardGems: 1200,
			server: "Titan KOTH",
			sponsor: { id: sponsor.id, name: "Route Sponsor" },
			sponsoredServers: [],
			status: "pending",
		});

		const view = await call("GET", `/api/admin/sponsorships/${row.id}`, {
			user: staff.mod,
		});
		expect(view.status).toBe(200);

		const edit = await call("PATCH", `/api/admin/sponsorships/${row.id}`, {
			body: { rewardGems: null, status: "rejected" },
			user: staff.mod,
		});
		expect(await json<SponsorshipDetail>(edit)).toMatchObject({
			rewardGems: null,
			status: "rejected",
		});

		const modDelete = await call(
			"DELETE",
			`/api/admin/sponsorships/${row.id}`,
			{
				body: { reason: "Not ours" },
				user: staff.mod,
			}
		);
		expect(modDelete.status).toBe(403);
		const adminDelete = await call(
			"DELETE",
			`/api/admin/sponsorships/${row.id}`,
			{ body: { reason: "Duplicate request" }, user: staff.admin }
		);
		expect(adminDelete.status).toBe(200);
		expect(
			(
				await call("GET", `/api/admin/sponsorships/${row.id}`, {
					user: staff.mod,
				})
			).status
		).toBe(404);
		const logs = await ServerLogModel.find({
			message: new RegExp(`sponsorship ${row.id}`),
		}).lean();
		expect(logs.length).toBe(3);
	});

	test("a request with the longest description a player can send is still edited", async () => {
		const sponsor = await makeUser("user");
		const description = "d".repeat(MAX_TEXT);
		const sent = await call("POST", "/api/support/sponsorships/youtube", {
			body: {
				description,
				link: "https://www.youtube.com/watch?v=longwords01",
				youtubeHandle: "@RouteClips",
			},
			user: sponsor,
		});
		expect(sent.status).toBe(201);
		const { number } = await json<{ number: number }>(sent);
		const { id } = await json<SponsorshipReview>(
			await call("GET", `/api/support/admin/tickets/${number}/sponsorship`, {
				user: staff.mod,
			})
		);
		const edit = await call("PATCH", `/api/admin/sponsorships/${id}`, {
			body: { description: `${description.slice(1)}!`, rewardGems: 500 },
			user: staff.mod,
		});
		expect(edit.status).toBe(200);
		expect((await json<SponsorshipDetail>(edit)).rewardGems).toBe(500);
	});

	test("approving cannot be done by an edit", async () => {
		const sponsor = await makeUser("user");
		const row = await json<SponsorshipDetail>(await add(sponsor));
		const res = await call("PATCH", `/api/admin/sponsorships/${row.id}`, {
			body: { status: "approved" },
			user: staff.mod,
		});
		expect(res.status).toBe(400);
	});
});

describe("list", () => {
	test("a bad cursor or period is refused", async () => {
		const badCursor = await call(
			"GET",
			"/api/admin/sponsorships?cursor=not-a-cursor",
			{ user: staff.mod }
		);
		expect(badCursor.status).toBe(400);
		expect(await codeOf(badCursor)).toBe("INVALID_CURSOR");
		const badPeriod = await call(
			"GET",
			"/api/admin/sponsorships?period=2026-13",
			{ user: staff.mod }
		);
		expect(badPeriod.status).toBe(400);
	});

	test("filters by sponsor and pages with the cursor", async () => {
		const sponsor = await makeUser("user", "Paged Sponsor");
		const first = await json<SponsorshipDetail>(await add(sponsor));
		const second = await json<SponsorshipDetail>(await add(sponsor));
		const page = await json<SponsorshipListResponse>(
			await call(
				"GET",
				`/api/admin/sponsorships?sponsor=${sponsor.steamId}&limit=1`,
				{ user: staff.mod }
			)
		);
		expect(page.items.map((r) => r.id)).toEqual([second.id]);
		const next = await json<SponsorshipListResponse>(
			await call(
				"GET",
				`/api/admin/sponsorships?sponsor=${sponsor.steamId}&limit=1&cursor=${encodeURIComponent(page.nextCursor ?? "")}`,
				{ user: staff.mod }
			)
		);
		expect(next.items.map((r) => r.id)).toEqual([first.id]);
	});
});

describe("old ticket links", () => {
	test("a sponsorship's ticket maps to its id, and it is not in the Support queue", async () => {
		const sponsor = await makeUser("user");
		const row = await json<SponsorshipDetail>(await add(sponsor));
		const review = await json<SponsorshipReview>(
			await call(
				"GET",
				`/api/support/admin/tickets/${row.ticketNumber}/sponsorship`,
				{ user: staff.mod }
			)
		);
		expect(review.id).toBe(row.id);
		const tickets = await json<{ items: { number: number }[] }>(
			await call("GET", "/api/support/admin/tickets?status=all&limit=100", {
				user: staff.mod,
			})
		);
		expect(tickets.items.map((t) => t.number)).not.toContain(row.ticketNumber);
	});
});

describe("the conversation (#1629)", () => {
	test("is kept outside the tickets, and works before and after its old ticket is copied", async () => {
		const sponsor = await makeUser("user");
		const row = await json<SponsorshipDetail>(await add(sponsor));
		const number = row.ticketNumber;
		expect(await SupportTicketModel.exists({ number })).toBeNull();
		const kept = await SponsorshipThreadModel.collection.findOne({ number });
		if (!kept) {
			throw new Error("no conversation");
		}
		const works = async () => {
			const asStaff = await json<TicketThread>(
				await call("GET", `/api/support/admin/tickets/${number}`, {
					user: staff.mod,
				})
			);
			expect(asStaff.ticket.section).toBe(`/admin/sponsorships/${row.id}`);
			const opened = await call("GET", `/api/support/tickets/${number}`, {
				user: sponsor,
			});
			expect(opened.status).toBe(200);
			const own = await json<{ items: { number: number }[] }>(
				await call("GET", "/api/support/tickets", { user: sponsor })
			);
			expect(own.items.map((t) => t.number)).toEqual([number ?? 0]);
			const detail = await json<SponsorshipDetail>(
				await call("GET", `/api/admin/sponsorships/${row.id}`, {
					user: staff.mod,
				})
			);
			expect(detail.ticketNumber).toBe(number);
		};
		await works();
		// As it was before the copy: the conversation is a support ticket.
		await SupportTicketModel.collection.insertOne(kept);
		await SponsorshipThreadModel.collection.deleteOne({ number });
		await works();
		await SponsorshipThreadModel.collection.insertOne(kept);
		await works();
	});
});
