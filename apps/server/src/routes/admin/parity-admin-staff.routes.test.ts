// Regressions for the parity2 / admin review (r5), staff accounts: per-request
// staff grant expiry and its daily job, balance retries applied once, the
// admin user search and the error shape of a refused staff action.
import { describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { LedgerEntryModel, RoleGrantModel, UserModel } from "@hype/db";

import { errorCode } from "../../testing/test-client";
import { loadParityAdminSuite } from "./parity-admin.fixtures";

const { call, makeUser, staff } = await loadParityAdminSuite();
const { clearGrantExpiryCache } = await import("../../services/core/roles");

describe("staff grant expiry (parity2-staff-role-expiry-not-enforced-per-request)", () => {
	test("an expired grant is refused on the next request and demoted", async () => {
		const expired = await makeUser("mod");
		await RoleGrantModel.create({
			expiresAt: new Date(Date.now() - 60_000),
			flags: "o",
			nickname: "expired",
			steamId: expired.steamId,
		});
		clearGrantExpiryCache();
		const res = await call("GET", "/api/admin/users", { user: expired });
		expect(res.status).toBe(403);
		expect((await UserModel.findById(expired.id).lean())?.role).toBe("user");
		// A live grant keeps working.
		const live = await makeUser("mod");
		await RoleGrantModel.create({
			expiresAt: new Date(Date.now() + 86_400_000),
			flags: "o",
			nickname: "live",
			steamId: live.steamId,
		});
		expect((await call("GET", "/api/admin/users", { user: live })).status).toBe(
			200
		);
	});

	test("an expired grant below a role set elsewhere does not lock the account out", async () => {
		// syncRoleGrant never lowers a higher role set outside the grant, so
		// the per-request check must not refuse that role either.
		const owner = await makeUser("root");
		await RoleGrantModel.create({
			expiresAt: new Date(Date.now() - 60_000),
			flags: "o",
			nickname: "old mod grant",
			steamId: owner.steamId,
		});
		clearGrantExpiryCache();
		// Twice: the second request runs with the expiry already cached.
		const first = await call("GET", "/api/admin/users", { user: owner });
		expect(first.status).toBe(200);
		const second = await call("GET", "/api/admin/users", { user: owner });
		expect(second.status).toBe(200);
		expect((await UserModel.findById(owner.id).lean())?.role).toBe("root");
	});
});

describe("core-expire-role-grants", () => {
	test("demotes a staff role whose grant expired long before the 48 h window", async () => {
		const { expireRoleGrants } = await import("../../jobs/pkg-core");
		const stale = await makeUser("admin");
		await RoleGrantModel.create({
			expiresAt: new Date(Date.now() - 10 * 86_400_000),
			flags: "b",
			nickname: "stale",
			steamId: stale.steamId,
		});
		await expireRoleGrants.run({
			alert: async () => undefined,
			log: () => undefined,
			name: expireRoleGrants.name,
			signal: new AbortController().signal,
			startedAt: new Date(),
			trigger: "manual",
		} as unknown as Parameters<typeof expireRoleGrants.run>[0]);
		expect((await UserModel.findById(stale.id).lean())?.role).toBe("user");
	});
});

describe("balance retries (admin-02)", () => {
	test("retrying one attempt with its key applies once", async () => {
		const player = await makeUser("user");
		const key = randomUUID();
		const body = { amount: 25, currency: "gems", note: "refund #1" };
		const first = await call("POST", `/api/admin/users/${player.id}/balance`, {
			body,
			key,
			user: staff.root,
		});
		const retry = await call("POST", `/api/admin/users/${player.id}/balance`, {
			body,
			key,
			user: staff.root,
		});
		expect(first.status).toBe(200);
		expect(retry.status).toBe(200);
		expect(await LedgerEntryModel.countDocuments({ userId: player.id })).toBe(
			1
		);
	});
});

describe("admin user search (admin-09)", () => {
	test("names match by prefix, case-insensitively", async () => {
		await makeUser("user", "Zephyrine");
		const hit = (await (
			await call("GET", "/api/admin/users?q=zeph", { user: staff.mod })
		).json()) as { items: { name: string }[] };
		expect(hit.items.map((i) => i.name)).toContain("Zephyrine");
		const inner = (await (
			await call("GET", "/api/admin/users?q=phyrine", { user: staff.mod })
		).json()) as { items: { name: string }[] };
		expect(inner.items.map((i) => i.name)).not.toContain("Zephyrine");
	});
});

test("codeOf helper sanity", async () => {
	const res = await call("POST", `/api/admin/users/${staff.root.id}/ban`, {
		body: { reason: "nope" },
		user: staff.mod,
	});
	expect(res.status).toBe(403);
	expect(await errorCode(res)).toBe("FORBIDDEN");
});
