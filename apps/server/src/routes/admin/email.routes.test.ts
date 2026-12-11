// Staff email over HTTP (/api/admin/email) against an in-memory Cloudflare:
// the setup error, set → waiting → verified → forwarding, handle rules,
// who may change whose address, resending the link, rules set up outside
// hype (listed, linked, deleted only by an owner who asks), and the staff log.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";

import { clearTestDatabase, resetTestDatabase } from "../../testing/db";
import type { SessionUser } from "../../testing/session-users";
import { sessionUserFactory } from "../../testing/session-users";
import { loadTestApp } from "../../testing/test-app";

const { app, authEnv } = await loadTestApp({ GAME_REV_WATCHER: "false" });
const {
	IdempotencyRecordModel,
	mongoose,
	ServerLogModel,
	StaffEmailAliasModel,
} = await import("@hype/db");
const { setEmailRoutingConfigForTests } = await import(
	"../../services/admin/email/config"
);
const { FakeCloudflare } = await import("../../services/admin/email/testing");
type Fake = InstanceType<typeof FakeCloudflare>;

const makeUser = sessionUserFactory(authEnv, {
	steamIdBase: 76_561_198_771_000_000n,
});

interface Email {
	address: string;
	canRemove: boolean;
	claimed: boolean;
	destination: string;
	forwarding: { destination: string | null; handle: string } | null;
	match: string;
	origin: string;
	ruleId: string | null;
	state: string;
	verificationSent: boolean;
	verifiedAt: string | null;
}
interface Overview {
	canManageAll: boolean;
	members: { email: Email | null; id: string; name: string }[];
	mine: Email | null;
	outside: {
		handle: string;
		linkable: boolean;
		ruleId: string;
		suggestion: { userId: string } | null;
	}[];
	status: {
		configured: boolean;
		error: string | null;
		reason: string | null;
	};
}

const call = (
	user: SessionUser,
	method: string,
	path: string,
	body?: unknown
) =>
	Promise.resolve(
		app.request(`/api/admin/email${path}`, {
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
const json = async <T>(res: Response) => (await res.json()) as T;
const code = async (res: Response) =>
	(await json<{ error?: { code?: string } }>(res)).error?.code;
const emailOf = async (res: Response) =>
	(await json<{ email: Email | null }>(res)).email;
const overview = async (user: SessionUser) =>
	json<Overview>(await call(user, "GET", ""));
const lastLog = async () =>
	(await ServerLogModel.findOne({}).sort({ _id: -1 }).lean())?.message ?? "";

let cf: Fake;
let owner: SessionUser;
let admin: SessionUser;
let admin2: SessionUser;
let mod: SessionUser;
let handMade: string;

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[IdempotencyRecordModel, StaffEmailAliasModel].map((m) => m.init())
	);
	owner = await makeUser("root", { name: "Owner" });
	admin = await makeUser("admin", { name: "Myst" });
	admin2 = await makeUser("admin", { name: "Chains" });
	mod = await makeUser("mod", { name: "Helper" });
	cf = new FakeCloudflare();
	// What titan.tf has today: role mailboxes, a Worker inbox, a hand-made
	// forward and the catch-all.
	cf.addAddress("r@gmail.com", true);
	cf.addAddress("c@gmail.com", true);
	cf.addRule("support@titan.tf", "r@gmail.com");
	cf.rules.push({
		actions: [{ type: "worker", value: ["auth-test-inbox"] }],
		enabled: true,
		id: cf.nextId(),
		matchers: [{ field: "to", type: "literal", value: "auth-test@titan.tf" }],
		name: "auth-test inbox",
		priority: 0,
	});
	handMade = cf.addRule("chains@titan.tf", "c@gmail.com").id;
	cf.rules.push({
		actions: [{ type: "forward", value: ["r@gmail.com"] }],
		enabled: true,
		id: cf.nextId(),
		matchers: [{ type: "all" }],
		name: "catch-all",
		priority: 2_147_483_647,
	});
}, 60_000);

afterAll(async () => {
	setEmailRoutingConfigForTests(undefined);
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("not configured", () => {
	test("owners learn which setting is missing; admins get a plain note; changes answer 503", async () => {
		setEmailRoutingConfigForTests({
			accountId: null,
			token: null,
			zoneId: null,
		});
		const mine = await overview(admin);
		expect(mine.status.configured).toBe(false);
		expect(mine.status.reason).not.toContain("CLOUDFLARE");
		const theirs = await overview(owner);
		expect(theirs.status.reason).toContain("CLOUDFLARE_EMAIL_ROUTING_TOKEN");
		expect(theirs.status.reason).toContain("CLOUDFLARE_ZONE_ID");
		const put = await call(admin, "PUT", "/me", {
			destination: "me@gmail.com",
			handle: "myst",
		});
		expect(put.status).toBe(503);
		expect(await code(put)).toBe("EMAIL_ROUTING_NOT_CONFIGURED");
	});
});

describe("own address", () => {
	beforeAll(() => setEmailRoutingConfigForTests(cf.config()));

	test("mods and members cannot reach the page's API", async () => {
		expect((await call(mod, "GET", "")).status).toBe(403);
		const put = await call(mod, "PUT", "/me", {
			destination: "h@gmail.com",
			handle: "helper",
		});
		expect(put.status).toBe(403);
	});

	test("reserved, malformed and taken handles are refused", async () => {
		const cases = [
			["support", "INVALID_HANDLE"],
			["postmaster", "INVALID_HANDLE"],
			["a..b", "INVALID_HANDLE"],
			["x", "INVALID_HANDLE"],
			["chains", "HANDLE_TAKEN"],
			["auth-test", "HANDLE_TAKEN"],
		] as const;
		// Every one is refused before anything is written, so order does not matter.
		const codes = await Promise.all(
			cases.map(async ([handle]) =>
				code(
					await call(admin, "PUT", "/me", {
						destination: "me@gmail.com",
						handle,
					})
				)
			)
		);
		expect(codes).toEqual(cases.map(([, expected]) => expected));
		const loop = await call(admin, "PUT", "/me", {
			destination: "other@titan.tf",
			handle: "myst",
		});
		expect(await code(loop)).toBe("INVALID_DESTINATION");
		expect(cf.writes()).toEqual([]);
	});

	test("set: Cloudflare mails a link, nothing forwards until it is clicked", async () => {
		const res = await call(admin, "PUT", "/me", {
			destination: "Me@Gmail.com",
			handle: "Myst",
		});
		expect(res.status).toBe(200);
		const email = await emailOf(res);
		expect(email).toMatchObject({
			address: "myst@titan.tf",
			canRemove: true,
			origin: "hype",
			state: "waiting",
			verificationSent: true,
			verifiedAt: null,
		});
		expect(cf.addresses.some((a) => a.email === "me@gmail.com")).toBe(true);
		expect(cf.rules.some((r) => r.matchers[0]?.value === "myst@titan.tf")).toBe(
			false
		);
		const log = await lastLog();
		expect(log).toContain("myst@titan.tf → m***@gmail.com");
		expect(log).not.toContain("me@gmail.com");
	});

	test("checking again: still waiting, then forwarding once verified", async () => {
		const waiting = await emailOf(await call(admin, "POST", "/me/sync"));
		expect(waiting?.state).toBe("waiting");
		expect(cf.writes().filter((w) => w.path.includes("/rules"))).toEqual([]);
		cf.verify("me@gmail.com");
		const active = await emailOf(await call(admin, "POST", "/me/sync"));
		expect(active?.state).toBe("active");
		const rule = cf.rules.find((r) => r.id === active?.ruleId);
		expect(rule?.matchers).toEqual([
			{ field: "to", type: "literal", value: "myst@titan.tf" },
		]);
		expect(rule?.actions).toEqual([
			{ type: "forward", value: ["me@gmail.com"] },
		]);
		expect(rule?.name).toContain(`(user ${admin.id})`);
		expect(await lastLog()).toContain("forwarding is on");
		expect((await overview(admin)).mine?.state).toBe("active");
	});

	test("a new destination keeps the old forwarding until it is verified", async () => {
		const res = await call(admin, "PUT", "/me", {
			destination: "new@proton.me",
			handle: "myst",
		});
		const email = await emailOf(res);
		expect(email?.state).toBe("waiting");
		expect(email?.forwarding).toEqual({
			destination: "me@gmail.com",
			handle: "myst",
		});
	});

	test("resend replaces the unverified destination; a verified one is refused", async () => {
		const before = cf.addresses.find((a) => a.email === "new@proton.me")?.id;
		const res = await call(admin, "POST", "/me/resend");
		expect(res.status).toBe(200);
		const after = cf.addresses.find((a) => a.email === "new@proton.me")?.id;
		expect(after).toBeDefined();
		expect(after).not.toBe(before);
		cf.verify("new@proton.me");
		expect(await code(await call(admin, "POST", "/me/resend"))).toBe(
			"ALREADY_VERIFIED"
		);
		const synced = await emailOf(await call(admin, "POST", "/me/sync"));
		expect(synced?.state).toBe("active");
		expect(cf.rules.filter((r) => r.name.includes(admin.id))).toHaveLength(1);
	});

	test("a Cloudflare refusal is reported, not hidden", async () => {
		cf.failWith = 403;
		try {
			const view = await overview(admin);
			expect(view.status.error).toContain("token");
			const put = await call(admin, "PUT", "/me", {
				destination: "me@gmail.com",
				handle: "myst",
			});
			expect(await code(put)).toBe("CLOUDFLARE_FORBIDDEN");
		} finally {
			cf.failWith = null;
		}
	});
});

describe("owners", () => {
	test("admins cannot touch someone else's address", async () => {
		const res = await call(admin, "PUT", `/users/${admin2.id}`, {
			destination: "c@gmail.com",
			handle: "c2",
		});
		expect(res.status).toBe(403);
		expect(
			(
				await call(admin, "DELETE", `/outside/${handMade}`, {
					confirmHandle: "chains",
				})
			).status
		).toBe(403);
	});

	test("see every admin and the rules set up outside hype, with obvious matches", async () => {
		const view = await overview(owner);
		expect(view.canManageAll).toBe(true);
		expect(view.members.map((m) => m.name).sort()).toEqual([
			"Chains",
			"Myst",
			"Owner",
		]);
		const chains = view.outside.find((o) => o.handle === "chains");
		expect(chains).toMatchObject({
			linkable: true,
			suggestion: { userId: admin2.id },
		});
		expect(view.outside.find((o) => o.handle === "support")?.linkable).toBe(
			false
		);
		expect(view.outside.some((o) => o.handle === "myst")).toBe(false);
		expect(view.members.find((m) => m.id === admin2.id)?.email).toMatchObject({
			claimed: false,
			match: "name",
		});
		const admins = await overview(admin2);
		expect(admins.outside).toEqual([]);
		expect(admins.members).toEqual([]);
		expect(admins.mine?.claimed).toBe(false);
		// Only a guess: the admin sees where the rule goes, masked.
		expect(admins.mine?.destination).toContain("***@");
	});

	test("an address only goes to admins and owners", async () => {
		const res = await call(owner, "PUT", `/users/${mod.id}`, {
			destination: "h@gmail.com",
			handle: "helper",
		});
		expect(await code(res)).toBe("NOT_ADMIN");
	});

	test("link a hand-made rule; only an owner who confirms deletes it", async () => {
		const linked = await call(owner, "POST", `/outside/${handMade}/link`, {
			userId: admin2.id,
		});
		expect(linked.status).toBe(200);
		expect(await emailOf(linked)).toMatchObject({
			address: "chains@titan.tf",
			origin: "outside",
			state: "active",
		});
		const { mine } = await overview(admin2);
		expect(mine).toMatchObject({ canRemove: false, claimed: true });
		expect(await code(await call(admin2, "DELETE", "/me"))).toBe("OWNER_ONLY");
		expect(
			await code(await call(owner, "DELETE", `/users/${admin2.id}`, {}))
		).toBe("CONFIRM_OUTSIDE_RULE");
		expect(cf.rules.some((r) => r.id === handMade)).toBe(true);
		const gone = await call(owner, "DELETE", `/users/${admin2.id}`, {
			deleteOutsideRule: true,
		});
		expect(gone.status).toBe(200);
		expect(cf.rules.some((r) => r.id === handMade)).toBe(false);
		expect(await lastLog()).toContain("set up outside hype");
	});

	test("an owner sets a member's address and deletes an unused outside rule by its handle", async () => {
		const set = await call(owner, "PUT", `/users/${admin2.id}`, {
			destination: "c@gmail.com",
			handle: "chains",
		});
		expect((await emailOf(set))?.state).toBe("active");
		const old = cf.addRule(
			"old@titan.tf",
			"r@gmail.com",
			"Rule created by hand"
		);
		const wrong = await call(owner, "DELETE", `/outside/${old.id}`, {
			confirmHandle: "olde",
		});
		expect(await code(wrong)).toBe("CONFIRMATION_MISMATCH");
		const ok = await call(owner, "DELETE", `/outside/${old.id}`, {
			confirmHandle: "old",
		});
		expect(ok.status).toBe(200);
		expect(cf.rules.some((r) => r.id === old.id)).toBe(false);
	});

	test("removing a hype address deletes only its rule; other rules are never touched", async () => {
		const res = await call(admin, "DELETE", "/me");
		expect(res.status).toBe(200);
		expect(
			await StaffEmailAliasModel.countDocuments({ userId: admin.id })
		).toBe(0);
		expect(cf.rules.some((r) => r.name.includes(admin.id))).toBe(false);
		const handles = cf.rules.map((r) => r.matchers[0]?.value ?? "all");
		expect(handles).toContain("support@titan.tf");
		expect(handles).toContain("auth-test@titan.tf");
		expect(handles).toContain("all");
		expect(await lastLog()).toContain("removed staff email myst@titan.tf");
	});
});
