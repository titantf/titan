// Ban appeals in the staff console (/admin/ban-appeals, #1629): who may read
// and write them, the list's filters, notes that stay with staff, and the
// decisions: accepting lifts the ban, shortening moves its end and denying
// keeps it, all in the staff log. Someone else's ban goes to a staff vote.
import { beforeAll, describe, expect, test } from "bun:test";
import type {
	AdminBanAppealDetail,
	AdminBanAppealListResponse,
	BanAppealDecideResponse,
} from "@hype/contracts/admin-ban-appeals";
import type { BanAppealResponse } from "@hype/contracts/ban-appeal";
import {
	BanAppealMessageModel,
	BanAppealModel,
	BanModel,
	BanReviewModel,
	ServerLogModel,
} from "@hype/db";

import type { SessionUser } from "../../testing/session-users";
import { errorCode } from "../../testing/test-client";
import { loadParityAdminSuite } from "./parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();
const { forgetBanLockouts } = await import("../../lib/ban-gate");
const { createBanAppeal } = await import("../../services/support/ban-appeals");

const PATH = "/api/admin/ban-appeals";
const MESSAGE = "I was spectating the whole round, please check the demo.";
const REASON = "Checked the demo of the match.";
const DAY = 86_400_000;

beforeAll(async () => {
	await Promise.all([BanAppealModel.init(), BanReviewModel.init()]);
});

const json = async <T>(res: Response) => (await res.json()) as T;

async function refused(res: Response, status: number, code: string) {
	expect(`${res.status} ${await errorCode(res)}`).toBe(`${status} ${code}`);
}

/** A player `by` banned for good, with an open appeal. */
async function appellant(by: SessionUser, name?: string) {
	const player = await makeUser("user", name);
	await BanModel.create({
		bannedById: by.id,
		permanent: true,
		reason: "Aimbot",
		steamId: player.steamId,
		userId: player.id,
	});
	forgetBanLockouts(player.steamId);
	const { number } = await createBanAppeal(
		{
			name: player.name,
			role: "user",
			steamId: player.steamId,
			userId: player.id,
		},
		MESSAGE
	);
	return { number, player };
}

const open = async (number: number, user = staff.mod) =>
	json<AdminBanAppealDetail>(await call("GET", `${PATH}/${number}`, { user }));

const list = async (query: string) =>
	(
		await json<AdminBanAppealListResponse>(
			await call("GET", `${PATH}?${query}`, { user: staff.mod })
		)
	).items.map((row) => row.number);

const decide = (
	number: number,
	user: SessionUser,
	body: { endsInMinutes?: number; outcome: string; falseBan?: boolean }
) =>
	call("POST", `${PATH}/${number}/decide`, {
		body: { reason: REASON, ...body },
		user,
	});

const banOf = (player: SessionUser) =>
	BanModel.findOne({ steamId: player.steamId }).lean();

const logged = (text: string) =>
	ServerLogModel.countDocuments({ message: new RegExp(text) });

describe("permissions", () => {
	test("players get nothing; signed out is 401", async () => {
		const player = await makeUser("user");
		const { number } = await appellant(staff.mod);
		for (const path of [PATH, `${PATH}/${number}`]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			expect((await call("GET", path, { user: player })).status).toBe(403);
			expect((await call("GET", path)).status).toBe(401);
		}
		expect((await decide(number, player, { outcome: "accepted" })).status).toBe(
			403
		);
	});

	test("only an admin deletes, and not while the vote runs", async () => {
		const { number } = await appellant(staff.mod);
		const remove = (user: SessionUser) =>
			call("DELETE", `${PATH}/${number}`, {
				body: { reason: "Sent twice by mistake" },
				user,
			});
		expect((await remove(staff.mod)).status).toBe(403);
		await refused(await remove(staff.admin), 409, "BAN_REVIEW_OPEN");
		expect(
			(await decide(number, staff.root, { outcome: "denied" })).status
		).toBe(200);
		expect((await remove(staff.admin)).status).toBe(200);
		await refused(
			await call("GET", `${PATH}/${number}`, { user: staff.mod }),
			404,
			"APPEAL_NOT_FOUND"
		);
		expect(await BanAppealModel.countDocuments({ number })).toBe(0);
		expect(await logged(`deleted ban appeal #${number}`)).toBe(1);
	});
});

describe("adding, reading and editing", () => {
	test("staff add one for a banned player, once", async () => {
		const player = await makeUser("user", "Added Appellant");
		const add = () =>
			call("POST", PATH, {
				body: { message: MESSAGE, steamId: player.steamId },
				user: staff.mod,
			});
		await refused(await add(), 409, "NOT_BANNED");
		await BanModel.create({
			permanent: true,
			reason: "Wallhack",
			steamId: player.steamId,
			userId: player.id,
		});
		const created = await add();
		expect(created.status).toBe(201);
		const appeal = await json<AdminBanAppealDetail>(created);
		expect(appeal).toMatchObject({
			addedBy: { id: staff.mod.id },
			ban: { permanent: true, reason: "Wallhack" },
			player: { id: player.id, name: "Added Appellant" },
			status: "new",
			vote: { open: true },
			waiting: true,
		});
		await refused(await add(), 409, "APPEAL_OPEN");

		const edited = await call("PATCH", `${PATH}/${appeal.number}`, {
			body: { message: `${MESSAGE} Thanks.`, status: "reviewing" },
			user: staff.mod,
		});
		expect(await json<AdminBanAppealDetail>(edited)).toMatchObject({
			message: `${MESSAGE} Thanks.`,
			status: "reviewing",
		});
		expect(await logged(`edited ban appeal #${appeal.number}`)).toBe(1);
	});

	test("what a player wrote themselves is not rewritten", async () => {
		const { number } = await appellant(staff.mod);
		await refused(
			await call("PATCH", `${PATH}/${number}`, {
				body: { message: "Staff put these words here instead." },
				user: staff.mod,
			}),
			409,
			"NOT_EDITABLE"
		);
	});

	test("the list filters by status and finds a name or number", async () => {
		const { number } = await appellant(staff.mod, "Findable Zebra");
		expect(await list("q=Findable+Zebra")).toEqual([number]);
		expect(await list(`q=${number}&status=open`)).toContain(number);
		expect(await list(`q=${number}&status=denied`)).not.toContain(number);
	});

	test("the player reads the answer, never a note", async () => {
		const { number, player } = await appellant(staff.mod);
		const post = (path: string, body: Record<string, string>) =>
			call("POST", `${PATH}/${number}/${path}`, { body, user: staff.mod });
		expect((await post("notes", { text: "a secret hint" })).status).toBe(201);
		expect((await post("replies", { message: "Which map?" })).status).toBe(201);
		const appeal = await open(number);
		expect(appeal.notes.map((n) => n.text)).toEqual(["a secret hint"]);
		expect(appeal).toMatchObject({ status: "reviewing", waiting: false });
		const own = JSON.stringify(
			await json<BanAppealResponse>(
				await call("GET", "/api/core/bans/appeal", { user: player })
			)
		);
		expect(own).toContain("Which map?");
		expect(own).not.toContain("secret hint");
	});
});

describe("decisions", () => {
	test("whoever gave the ban accepts: the ban is lifted in the same step", async () => {
		const { number, player } = await appellant(staff.mod);
		const res = await decide(number, staff.mod, { outcome: "accepted" });
		expect(res.status).toBe(200);
		expect(await json<BanAppealDecideResponse>(res)).toMatchObject({
			appeal: { currentBan: null, status: "accepted" },
			pending: false,
		});
		expect((await banOf(player))?.revokedAt).toBeInstanceOf(Date);
		expect(await logged(`unbanned ${player.name}`)).toBe(1);
		await refused(
			await decide(number, staff.root, { outcome: "denied" }),
			409,
			"DECISION_NOT_ALLOWED"
		);
	});

	test("someone else's ban waits for the staff vote", async () => {
		const { number, player } = await appellant(staff.admin);
		for (const outcome of ["accepted", "denied"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await decide(number, staff.mod, { outcome });
			await refused(res, 409, "DECISION_NOT_ALLOWED");
		}
		const shorten = await decide(number, staff.mod, {
			endsInMinutes: 60,
			outcome: "shortened",
		});
		await refused(shorten, 409, "DECISION_NOT_ALLOWED");
		expect((await banOf(player))?.revokedAt ?? null).toBeNull();
		expect((await open(number)).status).toBe("new");
	});

	test("the answer says when a newer ban is still active", async () => {
		const { number, player } = await appellant(staff.mod);
		await BanModel.create({
			bannedById: staff.mod.id,
			createdAt: new Date(Date.now() + 1000),
			expiresAt: new Date(Date.now() + 2 * DAY),
			permanent: false,
			reason: "Chat",
			steamId: player.steamId,
			userId: player.id,
		});
		const res = await decide(number, staff.root, {
			falseBan: false,
			outcome: "accepted",
		});
		expect(res.status).toBe(200);
		const appeal = await BanAppealModel.findOne({ number }).lean();
		expect(appeal?.status).toBe("accepted");
		const answer = await BanAppealMessageModel.findOne({
			appealId: appeal?._id,
			staff: true,
		}).lean();
		expect(answer?.message).toBe(
			"Staff reviewed your appeal and lifted your ban. You got another ban since, and that one is still active."
		);
	});

	test("shortening moves the end of the ban and ends the vote", async () => {
		const { number, player } = await appellant(staff.mod);
		const before = Date.now();
		const res = await decide(number, staff.root, {
			endsInMinutes: 7 * 24 * 60,
			outcome: "shortened",
		});
		expect(res.status).toBe(200);
		const { appeal } = await json<BanAppealDecideResponse>(res);
		expect(appeal).toMatchObject({
			status: "shortened",
			vote: { open: false },
		});
		expect(appeal.decisionNote).toBe(REASON);
		const ban = await banOf(player);
		expect(ban).toMatchObject({ permanent: false });
		const left = (ban?.expiresAt?.getTime() ?? 0) - before;
		expect(Math.abs(left - 7 * DAY)).toBeLessThan(60_000);
		expect(await logged(`shortened the ban of ${player.name}`)).toBe(1);
		// The player reads the result, not the reason.
		const own = JSON.stringify(
			await json<BanAppealResponse>(
				await call("GET", "/api/core/bans/appeal", { user: player })
			)
		);
		expect(own).toContain("shortened your ban");
		expect(own).not.toContain(REASON);
	});

	test("once the ban is over, staff read that the player can't answer", async () => {
		const { number, player } = await appellant(staff.mod);
		expect((await open(number)).can.reply).toEqual({ ok: true, text: null });
		await BanModel.updateOne(
			{ steamId: player.steamId },
			{ $set: { expiresAt: new Date(Date.now() - DAY), permanent: false } }
		);
		const { reply } = (await open(number)).can;
		expect(reply.ok).toBe(true);
		expect(reply.text).toContain("not banned any more");
	});

	test("a longer ban is not a shorter one", async () => {
		const { number, player } = await appellant(staff.mod);
		await BanModel.updateOne(
			{ steamId: player.steamId },
			{ $set: { expiresAt: new Date(Date.now() + DAY), permanent: false } }
		);
		await refused(
			await decide(number, staff.root, {
				endsInMinutes: 7 * 24 * 60,
				outcome: "shortened",
			}),
			409,
			"NOT_SHORTER"
		);
		expect((await open(number)).status).toBe("new");
	});

	test("root denies; a reopened appeal keeps its messages", async () => {
		const { number, player } = await appellant(staff.admin);
		expect(
			(await decide(number, staff.root, { outcome: "denied" })).status
		).toBe(200);
		expect((await banOf(player))?.revokedAt ?? null).toBeNull();
		const denied = await open(number);
		expect(denied).toMatchObject({ status: "denied" });
		expect(denied.can.reply.ok).toBe(false);

		const reopened = await call("PATCH", `${PATH}/${number}`, {
			body: { status: "reviewing" },
			user: staff.admin,
		});
		expect(await json<AdminBanAppealDetail>(reopened)).toMatchObject({
			decidedAt: null,
			status: "reviewing",
			vote: { open: true },
		});
		const row = await BanAppealModel.findOne({ number }).lean();
		expect(
			await BanAppealMessageModel.countDocuments({ appealId: row?._id })
		).toBe(1);
	});
});
