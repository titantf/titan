// Trade reputation over the API (#1695): rating needs a sign-in, the scores
// are public, only staff remove a rating, and a report of a trade or a rating
// comes from the players it is about and carries the trade's own record.
import { beforeAll, describe, expect, test } from "bun:test";
import type {
	PlayerReputation,
	Reputations,
} from "@hype/contracts/trade-reputation";
import {
	PlayerReportModel,
	ProfileModel,
	TradeOfferModel,
	TradeRatingModel,
} from "@hype/db";

import type { SessionUser } from "../../testing/session-users";
import { errorCode } from "../../testing/test-client";
import { loadParityAdminSuite } from "../admin/parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();

const SENDER_LINE = /gave:\n- 5\.00 credits/;

beforeAll(async () => {
	await TradeRatingModel.init();
});

const json = async <T>(res: Response) => (await res.json()) as T;

async function refused(res: Response, status: number, code: string) {
	expect(`${res.status} ${await errorCode(res)}`).toBe(`${status} ${code}`);
}

/** A finished trade: five credits for two. */
async function finished(from: SessionUser, to: SessionUser) {
	const offer = await TradeOfferModel.create({
		endedAt: new Date(),
		message: "for your hat",
		money: 500,
		partnerId: to.id,
		partnerMoney: 200,
		partnerSteamId: to.steamId,
		senderId: from.id,
		senderSteamId: from.steamId,
		status: "accepted",
	});
	return String(offer._id);
}

const rate = (user: SessionUser | undefined, id: string, body: object) =>
	call("POST", `/api/market/trades/${id}/rating`, { body, user });

const reputation = async (of: SessionUser, user?: SessionUser) =>
	json<PlayerReputation>(
		await call("GET", `/api/market/reputation/${of.steamId}`, { user })
	);

const report = (user: SessionUser, type: string, targetId: string) =>
	call("POST", "/api/support/reports", {
		body: { reason: "They never sent the rest.", targetId, type },
		user,
	});

const players = async () => {
	const pair = [await makeUser("user"), await makeUser("user")] as const;
	await ProfileModel.updateMany(
		{ userId: { $in: pair.map((p) => p.id) } },
		{ $set: { joinedAt: new Date("2020-01-01") } }
	);
	return pair;
};

describe("rating", () => {
	test("needs a sign-in and a known value, and shows on the public score", async () => {
		const [ann, ben] = await players();
		const id = await finished(ann, ben);
		expect((await rate(undefined, id, { value: "positive" })).status).toBe(401);
		expect((await rate(ann, id, { value: "great" })).status).toBe(400);
		const long = { comment: "x".repeat(201), value: "positive" };
		expect((await rate(ann, id, long)).status).toBe(400);
		const good = { comment: "Fast and friendly", value: "positive" };
		expect((await rate(ann, id, good)).status).toBe(200);
		await refused(await rate(ann, id, good), 409, "ALREADY_RATED");
		const res = await call(
			"GET",
			`/api/market/reputation?players=${ann.steamId},${ben.steamId}`
		);
		const scores = (await json<Reputations>(res)).players;
		expect(scores[ben.steamId]).toMatchObject({ score: 1, trades: 1 });
		expect(scores[ann.steamId]).toMatchObject({ score: 0, trades: 1 });
		const list = await reputation(ben);
		expect(list).toMatchObject({ canRemove: false, canReport: false });
		expect(list.items[0]).toMatchObject({
			comment: "Fast and friendly",
			rater: { steamId: ann.steamId },
		});
	});

	test("a player nobody rated has an empty list and their trades", async () => {
		const [ann, ben] = await players();
		await finished(ann, ben);
		expect(await reputation(ann)).toMatchObject({
			items: [],
			nextCursor: null,
			private: false,
			reputation: { negative: 0, positive: 0, score: 0, trades: 1 },
		});
	});

	test("only staff remove one, with a reason", async () => {
		const [ann, ben] = await players();
		await rate(ann, await finished(ann, ben), { value: "negative" });
		const { canRemove, items } = await reputation(ben, staff.mod);
		expect(canRemove).toBe(true);
		const remove = (user: SessionUser, reason: string) =>
			call("POST", `/api/admin/trade-ratings/${items[0]?.id}/remove`, {
				body: { reason },
				user,
			});
		expect((await remove(ben, "It is not true")).status).toBe(403);
		expect((await remove(staff.mod, "")).status).toBe(400);
		expect((await remove(staff.mod, "Insult in the comment")).status).toBe(200);
		expect((await reputation(ben)).items).toEqual([]);
	});
});

describe("reports", () => {
	test("a trade is reported by a player who was in it, with its record", async () => {
		const [ann, ben] = await players();
		const outsider = await makeUser("user");
		const id = await finished(ann, ben);
		await refused(await report(outsider, "trade_offer", id), 404, "NOT_FOUND");
		expect((await report(ben, "trade_offer", id)).status).toBe(201);
		const ticket = await PlayerReportModel.findOne({ "ref.id": id }).lean();
		const text = ticket?.message ?? "";
		expect(text).toMatch(SENDER_LINE);
		expect(text).toContain("- 2.00 credits");
		expect(text).toContain(`/u/${ann.steamId}`);
		expect(text).toContain("for your hat");
		expect(text).toEndWith("They never sent the rest.");
	});

	test("a rating is reported by the player it is about", async () => {
		const [ann, ben] = await players();
		await rate(ann, await finished(ann, ben), {
			comment: "[click](https://example.com)",
			value: "negative",
		});
		const { canReport, items } = await reputation(ben, ben);
		expect(canReport).toBe(true);
		const id = items[0]?.id ?? "";
		await refused(await report(ann, "trade_rating", id), 404, "NOT_FOUND");
		expect((await report(ben, "trade_rating", id)).status).toBe(201);
		const ticket = await PlayerReportModel.findOne({ "ref.id": id }).lean();
		expect(ticket?.message).toContain("negative");
		// What a player typed is text in the ticket, never a link.
		expect(ticket?.message).not.toContain("[click](");
	});
});
