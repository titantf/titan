// A banned player's own appeal on the ban page (#1474): the latest appeal
// opens as a conversation and takes answers, from a session the ban locked
// out or with the ban token of a refused sign-in. Every other appeal and
// ticket, a bad token and a decided appeal are refused, and the staff vote
// never shows. Appeals are their own records since #1629.
import { afterEach, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import type {
	BanAppealResponse,
	BanAppealThread,
} from "@hype/contracts/ban-appeal";
import {
	BanAppealMessageModel,
	BanAppealModel,
	BanModel,
	BanReviewModel,
	RateLimitModel,
	SupportReplyModel,
	SupportTicketModel,
} from "@hype/db";

import type { SessionUser } from "../../testing/session-users";
import { errorCode } from "../../testing/test-client";
import { loadParityAdminSuite } from "../admin/parity-admin.fixtures";

const { call, ENV, makeUser, staff } = await loadParityAdminSuite();
const { signBanToken } = await import("@hype/auth/lib/ban-token");
const { forgetBanLockouts } = await import("../../lib/ban-gate");
const { SITE_AUTHOR_ID } = await import("../../services/support/people");
const { createBanAppeal } = await import("../../services/support/ban-appeals");
const { createUserTicket } = await import("../../services/support/tickets");

const APPEAL = "/api/core/bans/appeal";
const REPLIES = `${APPEAL}/replies`;
const MESSAGE = "I was spectating the whole round, please check the demo.";
const TWO_HOURS = 2 * 3_600_000;

const actorOf = (user: SessionUser) => ({
	name: user.name,
	role: "user",
	steamId: user.steamId,
	userId: user.id,
});

async function banned(name?: string): Promise<SessionUser> {
	const player = await makeUser("user", name);
	await BanModel.create({
		permanent: true,
		reason: "Aimbot",
		steamId: player.steamId,
		userId: player.id,
	});
	forgetBanLockouts(player.steamId);
	return player;
}

/** A banned player with an open appeal. */
async function appellant(name?: string) {
	const player = await banned(name);
	const { number } = await createBanAppeal(actorOf(player), MESSAGE);
	return { number, player };
}

const tokenOf = (user: SessionUser, at?: Date) =>
	signBanToken(ENV.BETTER_AUTH_SECRET, user.steamId, at);

const readRes = (user?: SessionUser, token?: string, number?: number) => {
	const query = new URLSearchParams();
	if (token) {
		query.set("token", token);
	}
	if (number !== undefined) {
		query.set("number", String(number));
	}
	return call("GET", query.size > 0 ? `${APPEAL}?${query}` : APPEAL, { user });
};

async function read(
	user?: SessionUser,
	token?: string
): Promise<BanAppealThread | null> {
	const res = await readRes(user, token);
	expect(res.status).toBe(200);
	return ((await res.json()) as BanAppealResponse).appeal;
}

const answer = (
	body: { message: string; number: number; token?: string },
	user?: SessionUser
) => call("POST", REPLIES, { body, user });

const send = (token?: string) =>
	call("POST", APPEAL, { body: { message: MESSAGE, token } });

const staffReply = async (number: number, message: string) => {
	const res = await call("POST", `/api/admin/ban-appeals/${number}/replies`, {
		body: { message },
		user: staff.mod,
	});
	expect(res.status).toBe(201);
};

const repliesOn = async (number: number) => {
	const appeal = await BanAppealModel.findOne({ number }).lean();
	return await BanAppealMessageModel.countDocuments({ appealId: appeal?._id });
};

async function refused(res: Response, status: number, code: string) {
	expect(`${res.status} ${await errorCode(res)}`).toBe(`${status} ${code}`);
}

afterEach(() => forgetBanLockouts());

describe("their own appeal", () => {
	test("a locked session reads the staff reply and answers it", async () => {
		const { number, player } = await appellant("Locked Player");
		await staffReply(number, "Which round was it?");

		const res = await readRes(player);
		expect(res.headers.get("cache-control")).toBe("private, no-store");
		const { appeal } = (await res.json()) as {
			appeal: BanAppealThread;
		};
		expect(Object.keys(appeal).sort()).toEqual([
			"ban",
			"canReply",
			"createdAt",
			"messages",
			"number",
			"status",
			"statusLabel",
		]);
		expect(appeal).toMatchObject({
			canReply: true,
			number,
			status: "reviewing",
		});
		expect(appeal.messages.map((m) => [m.author, m.staff])).toEqual([
			["Locked Player", false],
			[staff.mod.name, true],
		]);
		for (const message of appeal.messages) {
			expect(Object.keys(message).sort()).toEqual([
				"author",
				"createdAt",
				"html",
				"id",
				"staff",
			]);
		}
		expect(appeal.messages[0]?.html).toContain("spectating the whole round");
		expect(appeal.messages[1]?.html).toContain("Which round was it?");

		const sent = await answer({ message: "Round three.", number }, player);
		expect(sent.status).toBe(201);
		expect(await sent.json()).toMatchObject({
			number,
			status: "reviewing",
		});
		const after = await read(player);
		expect(after?.messages).toHaveLength(3);
		expect(after?.messages[2]).toMatchObject({
			author: "Locked Player",
			staff: false,
		});
		expect(after?.messages[2]?.html).toContain("Round three.");
		// Staff read the answer on the same appeal.
		expect(await repliesOn(number)).toBe(2);
	});

	test("the ban token of a refused sign-in reads and answers without a session", async () => {
		const { number, player } = await appellant();
		const token = tokenOf(player);
		expect(await read(undefined, token)).toMatchObject({
			canReply: true,
			number,
		});
		const sent = await answer({
			message: "It was cp_dustbowl.",
			number,
			token,
		});
		expect(sent.status).toBe(201);
		expect((await read(undefined, token))?.messages).toHaveLength(2);
	});

	test("the same reply sent twice at the same time is posted once", async () => {
		const { number, player } = await appellant();
		const { number: second, player: signedOut } = await appellant();
		const message = "Please look at round three again.";
		for (const [appeal, user, token] of [
			[number, player, undefined],
			[second, undefined, tokenOf(signedOut)],
		] as const) {
			const key = randomUUID();
			const press = () =>
				call("POST", REPLIES, {
					body: { message, number: appeal, token },
					key,
					user,
				});
			// biome-ignore lint/performance/noAwaitInLoops: one player at a time
			const both = await Promise.all([press(), press()]);
			// The loser waits (409) or gets the winner's answer.
			const statuses = both.map((res) => res.status).sort();
			expect(statuses[0]).toBe(201);
			expect([201, 409]).toContain(statuses[1] as number);
			// The answer got lost: the retry reads the same result.
			const retry = await press();
			expect(retry.status).toBe(201);
			expect(retry.headers.get("idempotent-replayed")).toBe("true");
			expect(await repliesOn(appeal)).toBe(1);
			// The same words with a new key are a new reply.
			expect(
				(await answer({ message, number: appeal, token }, user)).status
			).toBe(201);
			expect(await repliesOn(appeal)).toBe(2);
		}
	});

	test("too many replies are refused until the ten minutes are over", async () => {
		const { number, player } = await appellant();
		await RateLimitModel.create({
			count: 10,
			key: `core.ban-appeal-reply:account:${player.steamId}`,
			resetAt: new Date(Date.now() + 10 * 60_000),
		});
		const res = await answer({ message: "One more.", number }, player);
		expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(500);
		await refused(res, 429, "RATE_LIMITED");
	});

	test("no ticket is made, and the ban is kept with the appeal", async () => {
		const { number, player } = await appellant();
		expect(await SupportTicketModel.countDocuments({ userId: player.id })).toBe(
			0
		);
		const body = (await (await readRes(player)).json()) as BanAppealResponse;
		expect(body).toMatchObject({
			appeal: { ban: { permanent: true, reason: "Aimbot" }, number },
			ban: { permanent: true, reason: "Aimbot" },
			canAppeal: false,
			others: [],
		});
	});

	test("without an appeal there is nothing to read or answer", async () => {
		const player = await banned();
		expect(await read(player)).toBeNull();
		await refused(
			await answer({ message: "Hello?", number: 1 }, player),
			404,
			"NOT_FOUND"
		);
	});
});

describe("refused", () => {
	test("an expired, a forged and a missing token", async () => {
		const { number, player } = await appellant();
		const { player: other } = await appellant();
		const expired = tokenOf(player, new Date(Date.now() - TWO_HOURS));
		// Another player's signature on this player's SteamID.
		const forged = [
			...tokenOf(player).split(".").slice(0, 2),
			tokenOf(other).split(".")[2],
		].join(".");
		for (const token of [expired, forged, undefined]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			await refused(await readRes(undefined, token), 401, "BAN_TOKEN_INVALID");
			await refused(
				await answer({ message: "Let me in.", number, token }),
				401,
				"BAN_TOKEN_INVALID"
			);
			await refused(await send(token), 401, "BAN_TOKEN_INVALID");
		}
		expect(await repliesOn(number)).toBe(0);
	});

	test("another player's appeal", async () => {
		const { player } = await appellant();
		const { number: theirs, player: other } = await appellant();
		for (const [user, token] of [
			[player, undefined],
			[undefined, tokenOf(player)],
		] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			const res = await answer(
				{ message: "Not my appeal.", number: theirs, token },
				user
			);
			await refused(res, 404, "NOT_FOUND");
			expect((await read(user, token))?.number).not.toBe(theirs);
			// Asking for it by number finds nothing.
			const asked = (await (
				await readRes(user, token, theirs)
			).json()) as BanAppealResponse;
			expect(asked.appeal).toBeNull();
			expect(asked.others.map((o) => o.number)).not.toContain(theirs);
		}
		expect(await repliesOn(theirs)).toBe(0);
		expect((await read(other))?.messages).toHaveLength(1);
	});

	test("a normal ticket of their own, and the ticket pages", async () => {
		const { number: appeal, player } = await appellant();
		const { number } = await createUserTicket(actorOf(player), {
			category: "Other",
			message: "My trade is stuck since yesterday.",
			subject: "Trade",
		});
		await refused(
			await answer({ message: "Any news?", number }, player),
			404,
			"NOT_FOUND"
		);
		const ticket = await SupportTicketModel.findOne({ number }).lean();
		expect(
			await SupportReplyModel.countDocuments({ ticketId: ticket?._id })
		).toBe(0);
		// The newer normal ticket does not take the appeal's place.
		expect((await read(player))?.number).toBe(appeal);
		for (const path of [
			"/api/support/tickets",
			`/api/support/tickets/${number}`,
			`/api/support/tickets/${appeal}`,
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time
			await refused(await call("GET", path, { user: player }), 403, "BANNED");
		}
	});
});

describe("after the decision", () => {
	test("the result shows without the vote or the staff note, and is final", async () => {
		const { number, player } = await appellant();
		const open = await BanReviewModel.findOne({ ticketNumber: number }).lean();
		const decided = await call(
			"POST",
			`/api/admin/ban-reviews/${open?._id}/decide`,
			{
				body: { outcome: "upheld", reason: "the demo shows a secret tell" },
				user: staff.root,
			}
		);
		expect(decided.status).toBe(200);

		const appeal = await read(player);
		expect(appeal).toMatchObject({
			canReply: false,
			status: "denied",
		});
		expect(appeal?.messages).toHaveLength(2);
		expect(appeal?.messages[1]?.html).toContain("kept your ban.");
		const sent = JSON.stringify(appeal);
		expect(sent).not.toContain("secret tell");
		expect(sent).not.toContain("Root decided");
		expect(sent).not.toContain(staff.root.name);

		await refused(
			await answer({ message: "Please look again.", number }, player),
			409,
			"APPEAL_CLOSED"
		);
		const saved = await BanAppealModel.findOne({ number }).lean();
		expect(saved?.status).toBe("denied");
		expect(await repliesOn(number)).toBe(1);
	});

	test("a result posted before the change loses its vote count", async () => {
		const { number, player } = await appellant();
		const saved = await BanAppealModel.findOne({ number }).lean();
		await BanAppealMessageModel.create({
			appealId: saved?._id,
			message:
				"Staff reviewed your appeal and kept your ban. Staff voted 1 to lift, 3 to uphold.",
			staff: true,
			userId: SITE_AUTHOR_ID,
		});
		const html = (await read(player))?.messages[1]?.html ?? "";
		expect(html).toContain("kept your ban.");
		expect(html).not.toContain("voted");
		expect(html).not.toContain("uphold");
	});

	test("once the ban is lifted the appeal can be read but not answered", async () => {
		const { number, player } = await appellant();
		await BanModel.updateOne(
			{ steamId: player.steamId },
			{ $set: { revokedAt: new Date() } }
		);
		forgetBanLockouts(player.steamId);
		expect(await read(player)).toMatchObject({ canReply: false, number });
		await refused(
			await answer({ message: "Thanks!", number }, player),
			409,
			"NOT_BANNED"
		);
	});
});
