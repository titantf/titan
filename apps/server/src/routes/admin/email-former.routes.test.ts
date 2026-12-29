// Staff email after the staff role, against an in-memory Cloudflare: the
// address and its rule end when an owner removes or lowers the role and when
// the role runs out; a Cloudflare fault does not stop the role change, and a
// rule set up by hand stays for an owner to delete.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import { clearTestDatabase, resetTestDatabase } from "../../testing/db";
import {
	type SessionUser,
	sessionUserFactory,
} from "../../testing/session-users";
import { loadTestApp } from "../../testing/test-app";

const { app, authEnv } = await loadTestApp({ GAME_REV_WATCHER: "false" });
const {
	IdempotencyRecordModel,
	JobRunModel,
	mongoose,
	RoleGrantModel,
	ServerLogModel,
	StaffEmailAliasModel,
	UserModel,
} = await import("@hype/db");
const { runJob } = await import("../../jobs");
const { expireRoleGrants } = await import("../../jobs/pkg-core");
const { setEmailRoutingConfigForTests } = await import(
	"../../services/admin/email/config"
);
const { endFormerStaffEmail } = await import(
	"../../services/admin/email/former"
);
const { FakeCloudflare } = await import("../../services/admin/email/testing");

const makeUser = sessionUserFactory(authEnv, {
	steamIdBase: 76_561_198_772_000_000n,
});

const DESTINATION = "inbox@gmail.com";
const cf = new FakeCloudflare();
let owner: SessionUser;

const call = (
	user: SessionUser,
	method: string,
	path: string,
	body?: unknown
) =>
	Promise.resolve(
		app.request(`/api/admin${path}`, {
			body: body === undefined ? undefined : JSON.stringify(body),
			headers: {
				cookie: user.cookie,
				origin: authEnv.origin,
				...(method === "GET" ? {} : { "idempotency-key": randomUUID() }),
				...(body === undefined ? {} : { "content-type": "application/json" }),
			},
			method,
		})
	);
const removeRole = (user: SessionUser) =>
	call(owner, "DELETE", `/staff/${user.id}`, { reason: "stepped down" });
const forwards = (handle: string) =>
	cf.rules.some((r) => r.matchers[0]?.value === `${handle}@titan.tf`);
const saved = (user: SessionUser) =>
	StaffEmailAliasModel.countDocuments({ userId: user.id });
/** The last staff log line about an address. */
const logOf = async (handle: string) =>
	(
		await ServerLogModel.findOne({
			message: { $regex: `staff email ${handle}@` },
		})
			.sort({ _id: -1 })
			.lean()
	)?.message ?? "";

/** An admin whose address forwards. */
async function adminWithAddress(handle: string) {
	const user = await makeUser("admin", { name: handle });
	const res = await call(user, "PUT", "/email/me", {
		destination: DESTINATION,
		handle,
	});
	expect(res.status).toBe(200);
	expect(forwards(handle)).toBe(true);
	return user;
}

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[IdempotencyRecordModel, JobRunModel, StaffEmailAliasModel].map((m) =>
			m.init()
		)
	);
	owner = await makeUser("root", { name: "Owner" });
	cf.addAddress(DESTINATION, true);
	setEmailRoutingConfigForTests(cf.config());
}, 60_000);

afterAll(async () => {
	setEmailRoutingConfigForTests(undefined);
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("staff email after the staff role", () => {
	test("removing the role ends the address; other addresses and rules stay", async () => {
		cf.addRule("support@titan.tf", DESTINATION);
		const stays = await adminWithAddress("stays");
		const leaves = await adminWithAddress("leaves");
		expect((await removeRole(leaves)).status).toBe(200);
		expect(forwards("leaves")).toBe(false);
		expect(await saved(leaves)).toBe(0);
		expect(forwards("stays")).toBe(true);
		expect(await saved(stays)).toBe(1);
		expect(forwards("support")).toBe(true);
		const log = await logOf("leaves");
		expect(log).toContain("removed staff email leaves@titan.tf");
		expect(log).toContain("Owner");
		expect(log).not.toContain(DESTINATION);
	});

	test("lowering an admin to mod ends the address; an edit that keeps the role does not", async () => {
		const user = await adminWithAddress("lowered");
		const setRole = (role: string) =>
			call(owner, "PUT", `/staff/${user.id}`, { nickname: "Lowered", role });
		expect((await setRole("admin")).status).toBe(200);
		expect(forwards("lowered")).toBe(true);
		expect((await setRole("mod")).status).toBe(200);
		expect(forwards("lowered")).toBe(false);
		expect(await saved(user)).toBe(0);
	});

	test("a role that runs out ends the address with the hourly job", async () => {
		const user = await adminWithAddress("timed");
		await RoleGrantModel.create({
			expiresAt: new Date(Date.now() - 60_000),
			flags: "bcdefgjk",
			immunity: 80,
			nickname: "Timed",
			steamId: user.steamId,
			userId: user.id,
		});
		const run = await runJob(expireRoleGrants, "manual");
		expect(run.ran && run.status === "ok").toBe(true);
		expect((await UserModel.findById(user.id).lean())?.role).toBe("user");
		expect(forwards("timed")).toBe(false);
		expect(await saved(user)).toBe(0);
		expect(forwards("stays")).toBe(true);
	});

	test("Cloudflare not answering does not stop the role change; the next run ends the address", async () => {
		const user = await adminWithAddress("later");
		cf.failWith = 500;
		try {
			expect((await removeRole(user)).status).toBe(200);
		} finally {
			cf.failWith = null;
		}
		expect((await call(user, "GET", "/email")).status).toBe(403);
		expect(forwards("later")).toBe(true);
		expect(await endFormerStaffEmail()).toBe(1);
		expect(forwards("later")).toBe(false);
		expect(await saved(user)).toBe(0);
		expect(await endFormerStaffEmail()).toBe(0);
	});

	test("a rule set up by hand stays for an owner to delete, and the log says so", async () => {
		const user = await makeUser("admin", { name: "Byhand" });
		const rule = cf.addRule("byhand@titan.tf", DESTINATION);
		const linked = await call(owner, "POST", `/email/outside/${rule.id}/link`, {
			userId: user.id,
		});
		expect(linked.status).toBe(200);
		expect((await removeRole(user)).status).toBe(200);
		expect(await endFormerStaffEmail()).toBe(0);
		expect(forwards("byhand")).toBe(true);
		expect(await saved(user)).toBe(1);
		expect(await logOf("byhand")).toContain("left staff email byhand@titan.tf");
	});
});
