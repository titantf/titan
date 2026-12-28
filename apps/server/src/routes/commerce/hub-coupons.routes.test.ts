// Staff promo code routes: who may list, switch off and edit a code, what a
// disabled code does to a redeem, and the audit rows (an edit logs the values
// before and after).
import { describe, expect, test } from "bun:test";

import type { AdminCoupon } from "@hype/contracts/exchange-hub";
import type { PageResult } from "@hype/contracts/pagination";
import { CouponModel, ServerLogModel } from "@hype/db";

import {
	makeUser,
	type Oid,
	profileOf,
	setupTestDb,
	testDbUrl,
} from "../../services/commerce/test-helpers";

// The server modules connect to DATABASE_URL on import.
process.env.DATABASE_URL = testDbUrl("hubcoupons");
process.env.JOBS_ENABLED = "false";
const { call, errorCode, json } = await import("./hub-test-app");
const { createCoupon } = await import("../../services/commerce/coupons");

setupTestDb("hubcoupons");

type Role = "user" | "mod" | "admin" | "root";
let seq = 0;

async function makeCode(
	fields: { uses?: number; validSeconds?: number; gems?: number } = {}
) {
	seq += 1;
	const code = `HUB-${seq}-${crypto.randomUUID().slice(0, 8)}`;
	const doc = await createCoupon({
		code,
		comments: "hub test",
		reward: { amount: fields.gems ?? 100, type: "gems" },
		uses: fields.uses ?? 5,
		validSeconds: fields.validSeconds ?? 0,
	});
	return { code, id: String(doc?._id) };
}

const setDisabled = (
	id: string,
	as: Oid,
	role: Role,
	body: unknown = { disabled: true, reason: "Leaked on a forum" }
) => call("PUT", `/admin/coupons/${id}/disabled`, { as, body, role });
const edit = (id: string, as: Oid, role: Role, body: unknown) =>
	call("PATCH", `/admin/coupons/${id}`, { as, body, role });
const redeem = (as: Oid, code: string) =>
	call("POST", "/promotions/redeem", { as, body: { code } });
const logsOf = async (actor: Oid) =>
	(await ServerLogModel.find({ actorId: actor }).lean()).map((l) => l.message);

describe("GET /admin/coupons", () => {
	test("admin and above; search by code start and by state", async () => {
		const staff = await makeUser();
		const active = await makeCode();
		const usedUp = await makeCode({ uses: 1 });
		const expired = await makeCode();
		const off = await makeCode();
		await CouponModel.updateOne({ _id: usedUp.id }, { usesRemaining: 0 });
		await CouponModel.updateOne(
			{ _id: expired.id },
			{ expiresAt: new Date(Date.now() - 60_000) }
		);
		await CouponModel.updateOne({ _id: off.id }, { disabledAt: new Date() });

		expect((await call("GET", "/admin/coupons")).status).toBe(401);
		for (const role of ["user", "mod"] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: two roles
			const res = await call("GET", "/admin/coupons", { as: staff, role });
			expect(res.status).toBe(403);
		}
		const list = async (query: string) =>
			json<PageResult<AdminCoupon>>(
				await call("GET", `/admin/coupons${query}`, {
					as: staff,
					role: "admin",
				})
			);
		const all = await list("?limit=100");
		const stateOf = (id: string) => all.items.find((c) => c.id === id)?.state;
		expect(stateOf(active.id)).toBe("active");
		expect(stateOf(usedUp.id)).toBe("used_up");
		expect(stateOf(expired.id)).toBe("expired");
		expect(stateOf(off.id)).toBe("disabled");
		expect(all.total).toBeGreaterThanOrEqual(4);

		const ids = async (query: string) =>
			(await list(query)).items.map((c) => c.id);
		expect(await ids("?state=disabled&limit=100")).toContain(off.id);
		expect(await ids("?state=disabled&limit=100")).not.toContain(active.id);
		expect(await ids("?state=used_up&limit=100")).toEqual([usedUp.id]);
		expect(await ids("?state=expired&limit=100")).toEqual([expired.id]);
		expect(await ids("?state=active&limit=100")).toContain(active.id);
		expect(await ids("?state=active&limit=100")).not.toContain(usedUp.id);
		// Case-insensitive start of the code; a regex is taken literally.
		expect(await ids(`?q=${active.code.toLowerCase()}`)).toEqual([active.id]);
		expect(await ids("?q=.*")).toEqual([]);
		const bad = await call("GET", "/admin/coupons?state=broken", {
			as: staff,
			role: "admin",
		});
		expect(bad.status).toBe(400);
	});
});

describe("PUT /admin/coupons/:id/disabled", () => {
	test("admin switches a code off: redeems stop, the reason is logged", async () => {
		const [admin, player] = [await makeUser(), await makeUser()];
		const { code, id } = await makeCode({ gems: 250 });
		for (const role of ["user", "mod"] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: two roles
			expect((await setDisabled(id, admin, role)).status).toBe(403);
		}
		const noReason = await setDisabled(id, admin, "admin", { disabled: true });
		expect(noReason.status).toBe(400);
		const noKey = await call("PUT", `/admin/coupons/${id}/disabled`, {
			as: admin,
			body: { disabled: true, reason: "Leaked on a forum" },
			key: null,
			role: "admin",
		});
		expect(noKey.status).toBe(400);

		const off = await setDisabled(id, admin, "admin");
		expect(off.status).toBe(200);
		expect(
			await json<{ changed: boolean; coupon: AdminCoupon }>(off)
		).toMatchObject({ changed: true, coupon: { state: "disabled" } });
		const refused = await redeem(player, code);
		expect(refused.status).toBe(400);
		expect(await errorCode(refused)).toBe("DISABLED");
		expect((await profileOf(player))?.gems).toBe(0);

		// Asking for the same state again changes and logs nothing more.
		const again = await setDisabled(id, admin, "admin");
		expect(await json<{ changed: boolean }>(again)).toMatchObject({
			changed: false,
		});
		const on = await setDisabled(id, admin, "admin", {
			disabled: false,
			reason: "False alarm",
		});
		expect(on.status).toBe(200);
		expect((await redeem(player, code)).status).toBe(200);
		expect((await profileOf(player))?.gems).toBe(250);

		const logs = await logsOf(admin);
		expect(
			logs.filter((m) => m.includes(`disabled coupon "${code}"`))
		).toHaveLength(1);
		expect(logs.some((m) => m.includes("Leaked on a forum"))).toBe(true);
		expect(
			logs.some(
				(m) =>
					m.includes(`enabled coupon "${code}"`) && m.includes("False alarm")
			)
		).toBe(true);
		const ghost = await setDisabled("0123456789abcdef01234567", admin, "admin");
		expect(ghost.status).toBe(404);
		expect(await errorCode(ghost)).toBe("COUPON_NOT_FOUND");
	});
});

describe("PATCH /admin/coupons/:id", () => {
	test("root only; logs before and after; a used-up code works again", async () => {
		const [admin, root, first, second] = [
			await makeUser(),
			await makeUser(),
			await makeUser(),
			await makeUser(),
		];
		const { code, id } = await makeCode({ gems: 40, uses: 1 });
		expect((await redeem(first, code)).status).toBe(200);
		const spent = await redeem(second, code);
		expect(await errorCode(spent)).toBe("NO_USES_LEFT");

		const body = { reason: "Second batch for the event", usesRemaining: 3 };
		for (const role of ["user", "mod", "admin"] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: three roles
			expect((await edit(id, admin, role, body)).status).toBe(403);
		}
		expect((await edit(id, root, "root", { usesRemaining: 3 })).status).toBe(
			400
		);
		expect(
			(await edit(id, root, "root", { reason: "Nothing to change" })).status
		).toBe(400);
		expect(
			(await edit(id, root, "root", { reason: "Negative", usesRemaining: -1 }))
				.status
		).toBe(400);

		const res = await edit(id, root, "root", body);
		expect(res.status).toBe(200);
		expect((await json<{ coupon: AdminCoupon }>(res)).coupon).toMatchObject({
			state: "active",
			uses: 3,
			usesRemaining: 3,
		});
		expect((await redeem(second, code)).status).toBe(200);
		expect((await profileOf(second))?.gems).toBe(40);
		// The first player still cannot use it twice.
		expect(await errorCode(await redeem(first, code))).toBe("ALREADY_USED");

		const until = new Date(Date.now() + 3 * 86_400_000).toISOString();
		const expiry = await edit(id, root, "root", {
			expiresAt: until,
			reason: "Ends with the event",
		});
		expect(expiry.status).toBe(200);
		expect((await json<{ coupon: AdminCoupon }>(expiry)).coupon.expiresAt).toBe(
			until
		);
		const logs = await logsOf(root);
		expect(
			logs.some(
				(m) =>
					m.includes(`edited coupon "${code}"`) &&
					m.includes("uses left 0/1 → 3/3") &&
					m.includes("Second batch for the event")
			)
		).toBe(true);
		expect(logs.some((m) => m.includes(`expiry never → ${until}`))).toBe(true);
	});

	test("uses left typed on an old number are refused, and nothing is saved", async () => {
		const [root, player] = [await makeUser(), await makeUser()];
		const { code, id } = await makeCode({ uses: 5 });
		// The page shows 5 left; then a player redeems.
		expect((await redeem(player, code)).status).toBe(200);
		const body = { reason: "Five more for the event", usesRemaining: 10 };
		const until = new Date(Date.now() + 86_400_000).toISOString();
		const old = await edit(id, root, "root", {
			...body,
			expiresAt: until,
			seenUsesRemaining: 5,
		});
		expect(old.status).toBe(409);
		expect(await errorCode(old)).toBe("COUPON_CHANGED");
		const row = await CouponModel.findById(id).lean();
		expect(row).toMatchObject({ expiresAt: null, uses: 5, usesRemaining: 4 });
		expect(await logsOf(root)).toEqual([]);

		const fresh = await edit(id, root, "root", {
			...body,
			seenUsesRemaining: 4,
		});
		expect(fresh.status).toBe(200);
		expect((await json<{ coupon: AdminCoupon }>(fresh)).coupon).toMatchObject({
			uses: 10,
			usesRemaining: 10,
		});
	});

	test("an unlimited code has no uses to edit; unknown ids are 404", async () => {
		const root = await makeUser();
		const { id } = await makeCode({ uses: 0 });
		const res = await edit(id, root, "root", {
			reason: "Trying to cap it",
			usesRemaining: 10,
		});
		expect(res.status).toBe(400);
		expect(await errorCode(res)).toBe("COUPON_UNLIMITED");
		const ghost = await edit("0123456789abcdef01234567", root, "root", {
			reason: "No such code",
			usesRemaining: 1,
		});
		expect(ghost.status).toBe(404);
		expect((await edit("not-an-id", root, "root", {})).status).toBe(400);
	});
});
