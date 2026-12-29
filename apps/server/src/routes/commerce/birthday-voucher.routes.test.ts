// The birthday gift setting (#222): root only, and within its limits.
import { describe, expect, test } from "bun:test";

import type { BirthdayVoucherSettings } from "@hype/contracts/birthday-voucher";
import {
	BIRTHDAY_VOUCHER_DEFAULT,
	BIRTHDAY_VOUCHER_LIMITS,
} from "@hype/contracts/birthday-voucher-limits";

import {
	makeUser,
	setupTestDb,
	testDbUrl,
} from "../../services/commerce/test-helpers";

// The server modules connect to DATABASE_URL on import.
process.env.DATABASE_URL = testDbUrl("birthdayvoucherroutes");
process.env.JOBS_ENABLED = "false";
const { call, json } = await import("./hub-test-app");

setupTestDb("birthdayvoucherroutes");

const PATH = "/admin/vouchers/birthday";
const BODY = { ...BIRTHDAY_VOUCHER_DEFAULT, reason: "Test" };

describe("the birthday gift setting", () => {
	test("root reads and changes it, nobody else", async () => {
		const staff = await makeUser();
		expect((await call("GET", PATH)).status).toBe(401);
		for (const role of ["user", "admin"] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: two roles, four small requests
			expect((await call("GET", PATH, { as: staff, role })).status).toBe(403);
			expect(
				(await call("PUT", PATH, { as: staff, body: BODY, role })).status
			).toBe(403);
		}
		const read = async () =>
			json<BirthdayVoucherSettings>(
				await call("GET", PATH, { as: staff, role: "root" })
			);
		expect(await read()).toEqual({
			...BIRTHDAY_VOUCHER_DEFAULT,
			updatedAt: null,
		});
		const saved = await call("PUT", PATH, {
			as: staff,
			body: { ...BODY, enabled: false, value: 250 },
			role: "root",
		});
		expect(saved.status).toBe(200);
		expect(await read()).toMatchObject({ enabled: false, value: 250 });
		// A form that was open since before then sends only its days (#5052).
		const later = await call("PUT", PATH, {
			as: staff,
			body: { reason: "Test", validDays: 7 },
			role: "root",
		});
		expect(later.status).toBe(200);
		expect(await read()).toMatchObject({
			enabled: false,
			validDays: 7,
			value: 250,
		});
	});

	test("a gift outside the limits, or without a reason, is refused", async () => {
		const staff = await makeUser();
		const { fixedCents, percent, validDays } = BIRTHDAY_VOUCHER_LIMITS;
		for (const wrong of [
			{ value: 0 },
			{ value: fixedCents + 1 },
			{ kind: "percent", value: percent + 1 },
			{ validDays: 0 },
			{ validDays: validDays + 1 },
			{ reason: " " },
			// A value without its kind.
			{ kind: undefined },
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: a few small requests
			const res = await call("PUT", PATH, {
				as: staff,
				body: { ...BODY, ...wrong },
				role: "root",
			});
			expect(res.status).toBe(400);
		}
	});
});
