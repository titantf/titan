// HTTP-level checks of POST /api/commerce/admin/subscribers/:id/end: admins
// only, reason required, the audit row with before and after, the explicit
// confirmation for lifetime, and the refusals (staff, a renewing
// subscription, nothing to end).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import type {
	EndSubscriptionResult,
	SubscriberPage,
} from "@hype/contracts/staff-people";

import {
	type Cast,
	call,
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
const ENDED_AUDIT_RE = /ended Titan Plus of/;
const { PLUS_LIFETIME, PlusSubscriptionModel, RoleGrantModel, ServerLogModel } =
	db;

let cast: Cast;

const end = (target: { id: string }, body: unknown, user?: TestUser) =>
	call("POST", `${LIST}/${target.id}/end`, {
		body,
		key: randomUUID(),
		user: user ?? cast.root,
	});

/** The newest "ended Titan Plus" audit row written by root. */
const lastAudit = async () =>
	(
		await ServerLogModel.findOne({
			actorId: cast.root.id,
			message: ENDED_AUDIT_RE,
		})
			.sort({ createdAt: -1, _id: -1 })
			.lean()
	)?.message ?? "";

beforeAll(async () => {
	cast = await setUpCast();
}, 120_000);

afterAll(tearDown);

describe("POST /api/commerce/admin/subscribers/:id/end", () => {
	test("admins only, with an Idempotency-Key and a reason", async () => {
		const target = await subscriber("End Guard", 15);
		const body = { reason: "refund dispute" };
		expect((await end(target, body, cast.member)).status).toBe(403);
		expect((await end(target, body, cast.mod)).status).toBe(403);
		const signedOut = await call("POST", `${LIST}/${target.id}/end`, {
			body,
			key: randomUUID(),
		});
		expect(signedOut.status).toBe(401);

		const noKey = await call("POST", `${LIST}/${target.id}/end`, {
			body,
			user: cast.root,
		});
		expect(noKey.status).toBe(400);
		expect(await errorCode(noKey)).toBe("IDEMPOTENCY_KEY_REQUIRED");
		expect((await end(target, {})).status).toBe(400);
		expect((await end(target, { reason: "x" })).status).toBe(400);
		expect((await end({ id: "not-an-id" }, body)).status).toBe(400);
		// Nothing changed and nothing was logged.
		expect((await plusOf(target))?.getTime()).toBeGreaterThan(Date.now());
		expect(await lastAudit()).toBe("");
	});

	test("ends timed Titan Plus now, drops the game flags, writes the audit row", async () => {
		const target = await subscriber("End Timed", 15);
		await RoleGrantModel.create({
			expiresAt: inDays(15),
			flags: "rt",
			steamId: target.steamId,
		});
		const before = await plusOf(target);
		const startedAt = Date.now();

		const res = await end(target, { reason: "refund dispute" });
		expect(res.status).toBe(200);
		const body = (await res.json()) as EndSubscriptionResult;
		expect(body.ok).toBe(true);
		expect(body.previousPlusUntil).toBe(before?.toISOString() ?? null);

		// Read back: Titan Plus ends now, and the imported game grant is gone.
		const after = await plusOf(target);
		expect(after?.toISOString()).toBe(body.plusUntil);
		expect(after?.getTime()).toBeGreaterThanOrEqual(startedAt - 1000);
		expect(after?.getTime()).toBeLessThanOrEqual(Date.now());
		expect(await RoleGrantModel.exists({ steamId: target.steamId })).toBeNull();

		const audit = await lastAudit();
		expect(audit).toContain(`ended Titan Plus of "${target.steamId}"`);
		expect(audit).toContain(
			`(until ${before?.toISOString()} -> ${body.plusUntil}`
		);
		expect(audit).toContain("in-game Titan Plus flags removed");
		expect(audit).toContain("reason: refund dispute");

		// The player moved to the "ended" list; a second end has nothing to end.
		const ended = (await (
			await call("GET", `${LIST}?status=ended`, { user: cast.admin })
		).json()) as SubscriberPage;
		expect(ended.items.map((i) => i.id)).toContain(target.id);
		const again = await end(target, { reason: "refund dispute" });
		expect(again.status).toBe(409);
		expect(await errorCode(again)).toBe("PLUS_NOT_ACTIVE");
	});

	test("an admin may end it", async () => {
		const target = await subscriber("End By Admin", 15);
		const res = await end(target, { reason: "asked for it" }, cast.admin);
		expect(res.status).toBe(200);
		expect((await plusOf(target))?.getTime()).toBeLessThanOrEqual(Date.now());
	});

	test("a grant with other flags keeps them", async () => {
		const target = await subscriber("End Keeps Flags", 15);
		await RoleGrantModel.create({ flags: "art", steamId: target.steamId });
		expect((await end(target, { reason: "left the server" })).status).toBe(200);
		const grant = await RoleGrantModel.findOne({
			steamId: target.steamId,
		}).lean();
		expect(grant?.flags).toBe("a");
	});

	test("lifetime needs an explicit confirmation", async () => {
		const target = await makeUser("user", "End Lifetime");
		await setPlus(target, PLUS_LIFETIME);

		const refused = await end(target, { reason: "account sold" });
		expect(refused.status).toBe(409);
		expect(await errorCode(refused)).toBe("PLUS_LIFETIME_CONFIRM");
		expect((await plusOf(target))?.getTime()).toBe(PLUS_LIFETIME.getTime());

		const res = await end(target, { lifetime: true, reason: "account sold" });
		expect(res.status).toBe(200);
		const body = (await res.json()) as EndSubscriptionResult;
		expect(body.previousPlusUntil).toBeNull();
		expect((await plusOf(target))?.getTime()).toBeLessThanOrEqual(Date.now());
		expect(await lastAudit()).toContain(
			`"${target.steamId}" (until lifetime -> ${body.plusUntil}) reason: account sold`
		);
	});

	test("refuses staff: Titan Plus comes with the role", async () => {
		const staff = await makeUser("user", "End Staff");
		expect((await makeModerator(cast.root, staff)).status).toBe(200);
		const res = await end(staff, { lifetime: true, reason: "testing" });
		expect(res.status).toBe(409);
		expect(await errorCode(res)).toBe("PLUS_STAFF_PERK");
		expect((await plusOf(staff))?.getTime()).toBe(PLUS_LIFETIME.getTime());
	});

	test("refuses a subscription that renews", async () => {
		const target = await subscriber("End Renewing", 20);
		await PlusSubscriptionModel.create({
			currentPeriodEnd: inDays(20),
			polarSubscriptionId: `sub-${randomUUID()}`,
			status: "active",
			userId: target.id,
		});
		const res = await end(target, { reason: "testing" });
		expect(res.status).toBe(409);
		expect(await errorCode(res)).toBe("PLUS_SUBSCRIPTION_RENEWS");
		expect((await plusOf(target))?.getTime()).toBeGreaterThan(Date.now());
	});

	test("refuses a subscription whose last payment was refused", async () => {
		const target = await subscriber("End Payment Failed", 20);
		await PlusSubscriptionModel.create({
			currentPeriodEnd: inDays(20),
			polarSubscriptionId: `sub-${randomUUID()}`,
			status: "past_due",
			userId: target.id,
		});
		const res = await end(target, { reason: "testing" });
		expect(res.status).toBe(409);
		expect(await errorCode(res)).toBe("PLUS_SUBSCRIPTION_RENEWS");
		expect((await plusOf(target))?.getTime()).toBeGreaterThan(Date.now());
	});

	test("refuses a player without Titan Plus, and an unknown player", async () => {
		const none = await end(cast.member, { reason: "testing" });
		expect(none.status).toBe(409);
		expect(await errorCode(none)).toBe("PLUS_NOT_ACTIVE");

		const missing = await end(
			{ id: new db.mongoose.Types.ObjectId().toHexString() },
			{ reason: "testing" }
		);
		expect(missing.status).toBe(404);
		expect(await errorCode(missing)).toBe("PROFILE_NOT_FOUND");
	});

	test("an exact replay does not end twice", async () => {
		const target = await subscriber("End Replay", 15);
		const key = randomUUID();
		const send = () =>
			call("POST", `${LIST}/${target.id}/end`, {
				body: { reason: "double click" },
				key,
				user: cast.root,
			});
		const first = await send();
		expect(first.status).toBe(200);
		const replay = await send();
		expect(replay.status).toBe(200);
		expect(replay.headers.get("idempotent-replayed")).toBe("true");
		expect(await replay.json()).toEqual(await first.json());
	});
});
