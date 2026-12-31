// HTTP-level checks of POST /api/commerce/admin/subscribers/:id/grant (#1702):
// admins only, reason required, days on top of what the player has, a date and
// for life, the audit row with before and after, the free donation row, and
// the refusals (staff, lifetime, an earlier date, a renewing subscription).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import type { EndSubscriptionResult } from "@hype/contracts/staff-people";

import {
	type Cast,
	call,
	DAY_MS,
	db,
	errorCode,
	inDays,
	makeModerator,
	makeUser,
	plusOf,
	setPlus,
	setUpCast,
	subscriber,
	type TestUser,
	tearDown,
} from "../../testing/staff-people-harness";

const LIST = "/api/commerce/admin/subscribers";
const GAVE_AUDIT_RE = /gave Titan Plus to/;
const WEEK = { days: 7, kind: "days" };
const LIFETIME = { kind: "lifetime" };
const REASON = "won the community event";
const { DonationModel, PLUS_LIFETIME, PlusSubscriptionModel, ServerLogModel } =
	db;

let cast: Cast;

const grant = (target: { id: string }, body: unknown, user?: TestUser) =>
	call("POST", `${LIST}/${target.id}/grant`, {
		body,
		key: randomUUID(),
		user: user ?? cast.admin,
	});

/** The newest "gave Titan Plus" audit row written by the admin. */
const lastAudit = async () =>
	(
		await ServerLogModel.findOne({
			actorId: cast.admin.id,
			message: GAVE_AUDIT_RE,
		})
			.sort({ createdAt: -1, _id: -1 })
			.lean()
	)?.message ?? "";

/** The gift is refused with this code, and nothing about the player changes. */
async function expectRefused(target: TestUser, gift: unknown, code: string) {
	const before = await plusOf(target);
	const res = await grant(target, { gift, reason: REASON });
	expect(res.status).toBe(409);
	expect(await errorCode(res)).toBe(code);
	expect((await plusOf(target))?.getTime()).toBe(before?.getTime());
	expect(await DonationModel.exists({ userId: target.id })).toBeNull();
}

beforeAll(async () => {
	cast = await setUpCast();
}, 120_000);

afterAll(tearDown);

describe("POST /api/commerce/admin/subscribers/:id/grant", () => {
	test("admins only: a moderator and a player get 403", async () => {
		const target = await makeUser("user", "Grant Guard");
		const body = { gift: WEEK, reason: REASON };
		expect((await grant(target, body, cast.member)).status).toBe(403);
		expect((await grant(target, body, cast.mod)).status).toBe(403);
		const signedOut = await call("POST", `${LIST}/${target.id}/grant`, {
			body,
			key: randomUUID(),
		});
		expect(signedOut.status).toBe(401);
		expect(await plusOf(target)).toBeNull();
	});

	test("needs an Idempotency-Key, a reason and a known gift", async () => {
		const target = await makeUser("user", "Grant Input");
		const noKey = await call("POST", `${LIST}/${target.id}/grant`, {
			body: { gift: WEEK, reason: REASON },
			user: cast.admin,
		});
		expect(noKey.status).toBe(400);
		expect(await errorCode(noKey)).toBe("IDEMPOTENCY_KEY_REQUIRED");
		const bodies = [
			{ gift: WEEK },
			{ gift: WEEK, reason: "x" },
			{ reason: REASON },
			{ gift: { days: 8, kind: "days" }, reason: REASON },
			{ gift: { kind: "until", until: "soon" }, reason: REASON },
		];
		const wrong = await Promise.all(bodies.map((body) => grant(target, body)));
		expect(wrong.map(({ status }) => status)).toEqual(bodies.map(() => 400));
		const badId = { id: "not-an-id" };
		const wrongId = await grant(badId, { gift: WEEK, reason: REASON });
		expect(wrongId.status).toBe(400);
		// Nothing changed and nothing was logged.
		expect(await plusOf(target)).toBeNull();
		expect(await lastAudit()).toBe("");
	});

	test("days go on top of what the player has", async () => {
		const target = await subscriber("Grant Extend", 15);
		const before = await plusOf(target);
		const res = await grant(target, { gift: WEEK, reason: REASON });
		expect(res.status).toBe(200);
		const body = (await res.json()) as EndSubscriptionResult;
		expect(body.ok).toBe(true);
		expect(body.previousPlusUntil).toBe(before?.toISOString() ?? null);

		const after = await plusOf(target);
		expect(after?.toISOString()).toBe(body.plusUntil);
		expect(after?.getTime()).toBe((before?.getTime() ?? 0) + 7 * DAY_MS);
		expect(await lastAudit()).toContain(
			`gave Titan Plus to "${target.steamId}" (until ${before?.toISOString()} -> ${body.plusUntil}) reason: ${REASON}`
		);
	});

	test("days start now for a player without Titan+, as a free gift", async () => {
		const target = await makeUser("user", "Grant New");
		const startedAt = Date.now();
		const res = await grant(target, {
			gift: { days: 30, kind: "days" },
			reason: REASON,
		});
		expect(res.status).toBe(200);
		const after = (await plusOf(target))?.getTime() ?? 0;
		expect(after).toBeGreaterThanOrEqual(startedAt + 30 * DAY_MS);
		expect(after).toBeLessThanOrEqual(Date.now() + 30 * DAY_MS);
		expect(await lastAudit()).toContain(`"${target.steamId}" (until none -> `);

		const rows = await DonationModel.find({ userId: target.id }).lean();
		expect(rows).toHaveLength(1);
		expect(rows[0]?.amountCents).toBe(0);
		expect(rows[0]?.type).toBe("plus");
		expect(String(rows[0]?.grantedById)).toBe(cast.admin.id);
	});

	test("until a date", async () => {
		const target = await subscriber("Grant Until", 5);
		const until = inDays(45).toISOString();
		const gift = { kind: "until", until };
		const res = await grant(target, { gift, reason: REASON });
		expect(res.status).toBe(200);
		expect((await plusOf(target))?.toISOString()).toBe(until);
	});

	test("for life", async () => {
		const target = await makeUser("user", "Grant Lifetime");
		const res = await grant(target, { gift: LIFETIME, reason: REASON });
		expect(res.status).toBe(200);
		expect((await plusOf(target))?.getTime()).toBe(PLUS_LIFETIME.getTime());
		expect(await lastAudit()).toContain(
			`"${target.steamId}" (until none -> lifetime) reason: ${REASON}`
		);
	});

	test("refuses staff: Titan+ comes with the role", async () => {
		const staff = await makeUser("user", "Grant Staff");
		expect((await makeModerator(cast.root, staff)).status).toBe(200);
		await expectRefused(staff, WEEK, "PLUS_STAFF_PERK");
	});

	test("refuses a player who has it for life", async () => {
		const target = await makeUser("user", "Grant Twice");
		await setPlus(target, PLUS_LIFETIME);
		await expectRefused(target, WEEK, "PLUS_ALREADY_LIFETIME");
		await expectRefused(target, LIFETIME, "PLUS_ALREADY_LIFETIME");
	});

	test("refuses a date in the past or before the current end", async () => {
		const target = await subscriber("Grant Earlier", 20);
		const until = (days: number) => ({
			kind: "until",
			until: inDays(days).toISOString(),
		});
		await expectRefused(target, until(-1), "PLUS_ENDS_LATER");
		await expectRefused(target, until(10), "PLUS_ENDS_LATER");
	});

	test("refuses for life while a subscription renews, but adds days", async () => {
		const target = await subscriber("Grant Renewing", 20);
		await PlusSubscriptionModel.create({
			currentPeriodEnd: inDays(20),
			polarSubscriptionId: `sub-${randomUUID()}`,
			status: "active",
			userId: target.id,
		});
		await expectRefused(target, LIFETIME, "PLUS_SUBSCRIPTION_RENEWS");
		const res = await grant(target, { gift: WEEK, reason: REASON });
		expect(res.status).toBe(200);
	});

	test("refuses for life while a refused payment is tried again", async () => {
		const target = await subscriber("Grant Payment Failed", 20);
		await PlusSubscriptionModel.create({
			currentPeriodEnd: inDays(20),
			polarSubscriptionId: `sub-${randomUUID()}`,
			status: "past_due",
			userId: target.id,
		});
		await expectRefused(target, LIFETIME, "PLUS_SUBSCRIPTION_RENEWS");
	});

	test("an unknown player is a 404", async () => {
		const res = await grant(
			{ id: new db.mongoose.Types.ObjectId().toHexString() },
			{ gift: WEEK, reason: REASON }
		);
		expect(res.status).toBe(404);
		expect(await errorCode(res)).toBe("PROFILE_NOT_FOUND");
	});

	test("an exact replay adds the days once", async () => {
		const target = await subscriber("Grant Replay", 15);
		const before = (await plusOf(target))?.getTime() ?? 0;
		const key = randomUUID();
		const send = () =>
			call("POST", `${LIST}/${target.id}/grant`, {
				body: { gift: WEEK, reason: "double click" },
				key,
				user: cast.admin,
			});
		const first = await send();
		expect(first.status).toBe(200);
		const replay = await send();
		expect(replay.status).toBe(200);
		expect(replay.headers.get("idempotent-replayed")).toBe("true");
		expect(await replay.json()).toEqual(await first.json());
		expect((await plusOf(target))?.getTime()).toBe(before + 7 * DAY_MS);
	});
});
