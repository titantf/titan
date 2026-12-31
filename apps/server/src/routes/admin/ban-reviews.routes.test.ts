// Ban reviews end to end: a long ban, an appeal or an unban of someone
// else's ban goes to a staff vote; the issuer and the requester cannot vote;
// a share of the staff decides; root may decide with all staff told; staff
// hear about each step in their inbox; the sweep reminds and escalates. A ban
// lifted as false gives its issuer a strike (#221).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { requiredVotes } from "@hype/contracts/staff-votes";
import {
	BanAppealModel,
	BanReviewModel,
	BanReviewSettingsModel,
	mongoose,
	NotificationModel,
	PlayerReportModel,
	StrikeModel,
	UserModel,
} from "@hype/db";

import type { SessionUser } from "../../testing/session-users";
import { loadParityAdminSuite } from "./parity-admin.fixtures";

const { app, call, ENV, makeUser, origin, staff } =
	await loadParityAdminSuite();
const { getActiveBan } = await import("../../services/core/bans");
const { sweepBanReviews } = await import(
	"../../services/admin/ban-review-sweep"
);
const { signBanToken } = await import("@hype/auth/lib/ban-token");

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const VOTE = "I checked the demo and the chat log of the match.";

interface Detail {
	canVote: boolean;
	eligible: number;
	evidence: { href: string; text: string; title: string }[];
	falseBan: boolean | null;
	id: string;
	kind: string;
	lift: number;
	outcome: string | null;
	override: boolean;
	requestedBy: { id: string } | null;
	required: number;
	status: string;
	ticketNumber: number | null;
	uphold: number;
	votes: {
		choice: string;
		falseBan: boolean | null;
		reason: string;
		voter: { id: string };
	}[];
	waitingOn: { id: string }[];
}

let mod2: SessionUser;
let mod3: SessionUser;

beforeAll(async () => {
	await Promise.all([
		BanReviewModel.init(),
		BanReviewSettingsModel.init(),
		StrikeModel.init(),
	]);
	mod2 = await makeUser("mod");
	mod3 = await makeUser("mod");
}, 60_000);

const json = async <T>(res: Response) => (await res.json()) as T;
const codeOf = async (res: Response) =>
	(await json<{ error: { code: string } }>(res)).error.code;

async function ban(
	by: SessionUser,
	player: SessionUser,
	expiresInDays?: number
): Promise<string | null> {
	const res = await call("POST", `/api/admin/users/${player.id}/ban`, {
		body: { expiresInDays, reason: "aimbot in a ranked match" },
		user: by,
	});
	expect(res.status).toBe(200);
	return (await json<{ reviewId?: string | null }>(res)).reviewId ?? null;
}

const detail = async (id: string, user: SessionUser = staff.admin) =>
	await json<Detail>(
		await call("GET", `/api/admin/ban-reviews/${id}`, { user })
	);

const vote = (
	id: string,
	user: SessionUser,
	choice: "lift" | "uphold",
	reason = VOTE,
	falseBan = false
) =>
	call("POST", `/api/admin/ban-reviews/${id}/vote`, {
		body: { choice, reason, ...(choice === "lift" ? { falseBan } : {}) },
		user,
	});

const strikesOf = (user: SessionUser) =>
	StrikeModel.countDocuments({ removedAt: null, userId: user.id });

const inbox = (user: SessionUser, type: string) =>
	NotificationModel.countDocuments({ recipientId: user.id, type });

describe("requiredVotes", () => {
	const rules = { minimum: 2, percent: 30 };
	test("a share of the voters, at least the minimum, never more than the voters", () => {
		expect(requiredVotes(0, rules)).toBe(0);
		expect(requiredVotes(1, rules)).toBe(1);
		expect(requiredVotes(2, rules)).toBe(2);
		expect(requiredVotes(5, rules)).toBe(2);
		expect(requiredVotes(10, rules)).toBe(3);
		expect(requiredVotes(11, rules)).toBe(4);
		expect(requiredVotes(20, { minimum: 2, percent: 50 })).toBe(10);
	});
});

describe("opening a case", () => {
	test("a short ban opens none; a long one does, without the issuer as a voter", async () => {
		const short = await makeUser("user");
		expect(await ban(staff.mod, short, 3)).toBeNull();
		const player = await makeUser("user");
		const id = await ban(staff.mod, player, 30);
		expect(id).toBeString();
		const d = await detail(id as string);
		// Staff: mod (issuer, out), admin, root, mod2, mod3.
		expect(d).toMatchObject({ eligible: 4, kind: "ban", required: 2 });
		expect(d.waitingOn.map((p) => p.id)).not.toContain(staff.mod.id);
		expect(await inbox(staff.admin, "ban-review.opened")).toBeGreaterThan(0);
		expect(await inbox(staff.mod, "ban-review.opened")).toBe(0);
		const own = await vote(id as string, staff.mod, "lift");
		expect(own.status).toBe(403);
		expect(await codeOf(own)).toBe("NOT_A_VOTER");
		// The staff queue counts the case for voters only.
		const queues = (u: SessionUser) =>
			call("GET", "/api/admin/queues", { user: u }).then((r) =>
				json<{ banReviews: number }>(r)
			);
		expect((await queues(staff.admin)).banReviews).toBeGreaterThan(0);
		expect((await queues(staff.mod)).banReviews).toBe(0);
	});
});

describe("what voters read", () => {
	test("a case lists the reports about the player, and no others", async () => {
		const player = await makeUser("user");
		const other = await makeUser("user");
		const report = (number: number, steamId: string, subject: string) => ({
			category: "Player Report",
			message: `Aimbot on Dustbowl: ${steamId}`,
			number,
			subject,
			userId: new mongoose.Types.ObjectId(other.id),
		});
		await PlayerReportModel.create([
			report(9901, player.steamId, "Aims through walls"),
			report(9902, other.steamId, "Somebody else"),
		]);
		const id = await ban(staff.mod, player);
		expect((await detail(id as string)).evidence).toMatchObject([
			{
				text: `Aimbot on Dustbowl: ${player.steamId}`,
				title: "Aims through walls",
			},
		]);
	});
});

describe("voting", () => {
	test("two lift votes lift the ban; each voter votes once with a reason", async () => {
		const player = await makeUser("user");
		const id = (await ban(staff.mod, player, 30)) as string;
		expect((await vote(id, staff.admin, "lift", "short")).status).toBe(400);
		const first = await vote(id, staff.admin, "lift");
		expect(first.status).toBe(200);
		expect(await json<Detail>(first)).toMatchObject({
			lift: 1,
			status: "open",
		});
		const again = await vote(id, staff.admin, "uphold");
		expect(again.status).toBe(409);
		expect(await codeOf(again)).toBe("ALREADY_VOTED");
		expect(await getActiveBan(player.steamId)).not.toBeNull();
		const second = await json<Detail>(await vote(id, mod2, "lift"));
		expect(second).toMatchObject({ outcome: "lifted", status: "closed" });
		expect(second.votes.map((v) => v.reason)).toEqual([VOTE, VOTE]);
		expect(await getActiveBan(player.steamId)).toBeNull();
		expect(await inbox(player, "ban-review.lifted")).toBe(1);
		expect(await inbox(staff.mod, "ban-review.decided")).toBeGreaterThan(0);
		const late = await vote(id, mod3, "uphold");
		expect(late.status).toBe(409);
		expect(await codeOf(late)).toBe("REVIEW_CLOSED");
	});

	test("two uphold votes keep a permanent ban", async () => {
		const player = await makeUser("user");
		const id = (await ban(staff.mod, player)) as string;
		await vote(id, staff.admin, "uphold");
		const d = await json<Detail>(await vote(id, mod2, "uphold"));
		expect(d).toMatchObject({ outcome: "upheld", status: "closed" });
		expect(await getActiveBan(player.steamId)).not.toBeNull();
	});
});

describe("false bans (#221)", () => {
	const issuers: string[] = [];
	const newIssuer = async () => {
		const issuer = await makeUser("mod");
		issuers.push(issuer.id);
		return issuer;
	};
	// The extra moderators leave the staff, so later votes count the same staff.
	afterAll(async () => {
		await UserModel.updateMany(
			{ _id: { $in: issuers } },
			{ $set: { role: "user" } }
		);
	});

	test("a lift vote has to say whether the ban was false", async () => {
		const player = await makeUser("user");
		const id = (await ban(staff.mod, player, 30)) as string;
		const res = await call("POST", `/api/admin/ban-reviews/${id}/vote`, {
			body: { choice: "lift", reason: VOTE },
			user: staff.admin,
		});
		expect(res.status).toBe(400);
	});

	test("a false ban gives the issuer one strike, another reason gives none", async () => {
		const issuer = await newIssuer();
		const player = await makeUser("user");
		const other = (await ban(issuer, player, 30)) as string;
		await vote(other, staff.admin, "lift", VOTE, false);
		const lifted = await json<Detail>(
			await vote(other, mod2, "lift", VOTE, false)
		);
		expect(lifted).toMatchObject({ falseBan: false, outcome: "lifted" });
		expect(await strikesOf(issuer)).toBe(0);

		const wrong = (await ban(issuer, player, 30)) as string;
		await vote(wrong, staff.admin, "lift", VOTE, true);
		const called = await json<Detail>(
			await vote(wrong, mod2, "lift", VOTE, true)
		);
		expect(called).toMatchObject({ falseBan: true, outcome: "lifted" });
		expect(called.votes.map((v) => v.falseBan)).toEqual([true, true]);
		const strike = await StrikeModel.findOne({ userId: issuer.id }).lean();
		expect(strike).toMatchObject({
			givenById: null,
			source: "false-ban",
			targetRole: "mod",
		});
		expect(String(strike?.reviewId)).toBe(wrong);
		expect(await strikesOf(issuer)).toBe(1);
		expect(await inbox(issuer, "strike.given")).toBe(1);
	});

	test("a split lift vote is not a false ban", async () => {
		const issuer = await newIssuer();
		const player = await makeUser("user");
		const id = (await ban(issuer, player, 30)) as string;
		await vote(id, staff.admin, "lift", VOTE, true);
		const d = await json<Detail>(await vote(id, mod2, "lift", VOTE, false));
		expect(d).toMatchObject({ falseBan: false, outcome: "lifted" });
		expect(await strikesOf(issuer)).toBe(0);
	});

	test("root calls a ban false; the owner never gets a strike", async () => {
		const issuer = await newIssuer();
		const player = await makeUser("user");
		const decide = (id: string) =>
			call("POST", `/api/admin/ban-reviews/${id}/decide`, {
				body: { falseBan: true, outcome: "lifted", reason: "wrong player" },
				user: staff.root,
			});
		expect(
			(await decide((await ban(issuer, player, 30)) as string)).status
		).toBe(200);
		expect(await strikesOf(issuer)).toBe(1);
		expect(
			(await decide((await ban(staff.root, player, 30)) as string)).status
		).toBe(200);
		expect(await strikesOf(staff.root)).toBe(0);
	});
});

describe("the case list", () => {
	test("finds a case by player name or SteamID and by kind, oldest or newest first", async () => {
		const first = await makeUser("user", "Listcase Alpha");
		const second = await makeUser("user", "Listcase Bravo");
		const a = (await ban(staff.mod, first)) as string;
		const b = (await ban(staff.mod, second)) as string;
		const ids = async (query: string) =>
			(
				await json<{ items: { id: string }[] }>(
					await call("GET", `/api/admin/ban-reviews?${query}`, {
						user: staff.admin,
					})
				)
			).items
				.map((r) => r.id)
				.filter((id) => id === a || id === b);
		expect(await ids("status=open")).toEqual([a, b]);
		expect(await ids("status=open&sort=newest")).toEqual([b, a]);
		expect(await ids("q=listcase%20bra")).toEqual([b]);
		expect(await ids(`q=${second.steamId}`)).toEqual([b]);
		expect(await ids("kind=ban&q=listcase")).toEqual([a, b]);
		expect(await ids("kind=appeal&q=listcase")).toEqual([]);
		const bad = await call("GET", "/api/admin/ban-reviews?sort=sideways", {
			user: staff.admin,
		});
		expect(bad.status).toBe(400);
	});
});

describe("unbans", () => {
	test("lifting someone else's ban is a vote; lifting your own is instant", async () => {
		const player = await makeUser("user");
		expect(await ban(staff.mod, player, 2)).toBeNull();
		const asked = await call("POST", `/api/admin/users/${player.id}/unban`, {
			body: { reason: "the report was a misunderstanding" },
			user: staff.admin,
		});
		expect(asked.status).toBe(200);
		const pending = await json<{ pending: boolean; reviewId: string }>(asked);
		expect(pending.pending).toBe(true);
		expect(await getActiveBan(player.steamId)).not.toBeNull();
		const d = await detail(pending.reviewId, staff.root);
		expect(d.kind).toBe("unban");
		expect(d.requestedBy?.id).toBe(staff.admin.id);
		// Neither the issuer nor the requester votes.
		expect(d.eligible).toBe(3);
		const own = await call("POST", `/api/admin/users/${player.id}/unban`, {
			body: { reason: "my mistake, wrong player" },
			user: staff.mod,
		});
		expect(
			await json<{ pending: boolean; revoked: number }>(own)
		).toMatchObject({ pending: false, revoked: 1 });
		expect(await getActiveBan(player.steamId)).toBeNull();
		expect((await detail(pending.reviewId)).outcome).toBe("void");
	});

	test("root's unban also lifts a ban issued after the case opened", async () => {
		const player = await makeUser("user");
		const id = (await ban(staff.mod, player, 30)) as string;
		await ban(staff.mod, player, 2);
		const res = await call("POST", `/api/admin/users/${player.id}/unban`, {
			body: { reason: "both bans were a mistake" },
			user: staff.root,
		});
		expect(res.status).toBe(200);
		expect(await getActiveBan(player.steamId)).toBeNull();
		expect((await detail(id)).outcome).toBe("lifted");
	});

	test("a decision says when a newer ban is still active", async () => {
		const player = await makeUser("user");
		const id = (await ban(staff.mod, player, 30)) as string;
		await ban(staff.mod, player, 2);
		const res = await call("POST", `/api/admin/ban-reviews/${id}/decide`, {
			body: {
				falseBan: false,
				outcome: "lifted",
				reason: "the evidence was faked",
			},
			user: staff.root,
		});
		expect(res.status).toBe(200);
		expect(await getActiveBan(player.steamId)).not.toBeNull();
		const note = await NotificationModel.findOne({
			recipientId: player.id,
			type: "ban-review.lifted",
		}).lean();
		expect(note?.message).toContain("still active");
	});

	test("root decides without the vote, and every staff member is told", async () => {
		const player = await makeUser("user");
		const id = (await ban(staff.mod, player, 30)) as string;
		const body = {
			falseBan: false,
			outcome: "lifted",
			reason: "the evidence was faked",
		};
		const denied = await call("POST", `/api/admin/ban-reviews/${id}/decide`, {
			body,
			user: staff.admin,
		});
		expect(denied.status).toBe(403);
		const before = await inbox(mod3, "ban-review.decided");
		const res = await call("POST", `/api/admin/ban-reviews/${id}/decide`, {
			body,
			user: staff.root,
		});
		expect(await json<Detail>(res)).toMatchObject({
			outcome: "lifted",
			override: true,
		});
		expect(await getActiveBan(player.steamId)).toBeNull();
		expect(await inbox(mod3, "ban-review.decided")).toBe(before + 1);
	});
});

describe("appeals", () => {
	test("an appeal opens a case, and the vote decides it", async () => {
		const player = await makeUser("user");
		await ban(staff.mod, player, 2);
		const token = signBanToken(ENV.BETTER_AUTH_SECRET, player.steamId);
		const res = await app.request("/api/core/bans/appeal", {
			body: JSON.stringify({
				message: "I was not cheating, please check the demo.",
				token,
			}),
			headers: { "content-type": "application/json", origin },
			method: "POST",
		});
		expect(res.status).toBe(201);
		const { number } = await json<{ number: number }>(res);
		const open = await BanReviewModel.findOne({
			status: "open",
			ticketNumber: number,
		}).lean();
		expect(open?.kind).toBe("appeal");
		const early = await call(
			"POST",
			`/api/admin/ban-appeals/${number}/decide`,
			{
				body: { outcome: "denied", reason: "the demo is clear to me" },
				user: staff.admin,
			}
		);
		expect(early.status).toBe(409);
		expect(await codeOf(early)).toBe("DECISION_NOT_ALLOWED");
		const id = String(open?._id);
		await vote(id, staff.admin, "uphold");
		await vote(id, mod2, "uphold");
		const appeal = await BanAppealModel.findOne({ number }).lean();
		expect(appeal?.status).toBe("denied");
		expect(await getActiveBan(player.steamId)).not.toBeNull();
	});
});

describe("the sweep", () => {
	test("reminds voters after 48 hours and escalates to root after 7 days", async () => {
		const player = await makeUser("user");
		const id = (await ban(staff.mod, player, 60)) as string;
		const now = Date.now();
		const reminded = await sweepBanReviews(new Date(now + 49 * HOUR));
		expect(reminded.reminded).toBeGreaterThan(0);
		expect(await inbox(mod3, "ban-review.reminder")).toBeGreaterThan(0);
		const again = await inbox(mod3, "ban-review.reminder");
		await sweepBanReviews(new Date(now + 50 * HOUR));
		expect(await inbox(mod3, "ban-review.reminder")).toBe(again);
		const late = await sweepBanReviews(new Date(now + 8 * DAY));
		expect(late.escalated).toBeGreaterThan(0);
		expect(await inbox(staff.root, "ban-review.overdue")).toBeGreaterThan(0);
		expect((await detail(id)).status).toBe("open");
	});
});

describe("settings", () => {
	test("only root changes the vote rules, with a reason", async () => {
		const body = {
			minimum: 3,
			percent: 50,
			reason: "bigger team now",
			reviewMinDays: 14,
		};
		const admin = await call("PUT", "/api/admin/ban-reviews/settings", {
			body,
			user: staff.admin,
		});
		expect(admin.status).toBe(403);
		const root = await call("PUT", "/api/admin/ban-reviews/settings", {
			body,
			user: staff.root,
		});
		expect(root.status).toBe(200);
		const read = await json<{ minimum: number; percent: number }>(
			await call("GET", "/api/admin/ban-reviews/settings", { user: staff.mod })
		);
		expect(read).toMatchObject({ minimum: 3, percent: 50 });
		const player = await makeUser("user");
		expect(await ban(staff.mod, player, 10)).toBeNull();
	});
});
