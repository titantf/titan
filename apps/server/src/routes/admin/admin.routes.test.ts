// HTTP-level checks of /api/admin/*: idempotent replay + concurrency on the
// balance spend path, role hierarchy, session redaction, staff roles stored in
// RoleGrant and the standard error / pagination shapes.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac, randomUUID } from "node:crypto";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

const DB_URL = SERVER_TEST_DB_URL;
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	DeviceSessionModel,
	IdempotencyRecordModel,
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	RoleGrantModel,
	SessionModel,
	UserModel,
} = await import("@hype/db");
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

interface TestUser {
	cookie: string;
	id: string;
	steamId: string;
}

let seq = 0;
async function makeUser(role: string): Promise<TestUser> {
	seq += 1;
	const steamId = String(76_561_198_100_000_000n + BigInt(seq));
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `${role}-${seq}`,
			role,
		},
		{ method: "admin" }
	);
	await UserModel.updateOne({ _id: user.id }, { $set: { steamId } });
	await ProfileModel.create({
		name: `${role}-${seq}`,
		steamId,
		userId: user.id,
	});
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id: user.id,
		steamId,
	};
}

const call = (
	method: string,
	path: string,
	{ body, key, user }: { body?: unknown; key?: string; user?: TestUser } = {}
) => {
	const headers: Record<string, string> = { origin: ORIGIN };
	if (user) {
		headers.cookie = user.cookie;
	}
	if (key) {
		headers["idempotency-key"] = key;
	}
	if (body !== undefined) {
		headers["content-type"] = "application/json";
	}
	return app.request(path, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers,
		method,
	});
};

interface ErrorBody {
	error: { code: string; message: string };
}

let mod: TestUser;
let admin: TestUser;
let root: TestUser;
let member: TestUser;

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[
			UserModel,
			ProfileModel,
			LedgerEntryModel,
			IdempotencyRecordModel,
			RoleGrantModel,
		].map((m) => m.init())
	);
	mod = await makeUser("mod");
	admin = await makeUser("admin");
	root = await makeUser("root");
	member = await makeUser("user");
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("POST /users/:id/balance (spend path)", () => {
	const path = () => `/api/admin/users/${member.id}/balance`;

	test("requires root and an Idempotency-Key", async () => {
		const asAdmin = await call("POST", path(), {
			body: { amount: 5, currency: "gems", note: "test grant" },
			key: randomUUID(),
			user: admin,
		});
		expect(asAdmin.status).toBe(403);
		const noKey = await call("POST", path(), {
			body: { amount: 5, currency: "gems", note: "test grant" },
			user: root,
		});
		expect(noKey.status).toBe(400);
		expect(((await noKey.json()) as ErrorBody).error.code).toBe(
			"IDEMPOTENCY_KEY_REQUIRED"
		);
	});

	test("an exact replay returns the stored response and applies once", async () => {
		const key = randomUUID();
		const body = { amount: 300, currency: "gems", note: "refund" };
		const first = await call("POST", path(), { body, key, user: root });
		expect(first.status).toBe(200);
		const firstBody = await first.json();
		const replay = await call("POST", path(), { body, key, user: root });
		expect(replay.status).toBe(200);
		expect(replay.headers.get("idempotent-replayed")).toBe("true");
		expect(await replay.json()).toEqual(firstBody);
		expect(
			await LedgerEntryModel.countDocuments({ refId: key, userId: member.id })
		).toBe(1);

		const reused = await call("POST", path(), {
			body: { ...body, amount: 301 },
			key,
			user: root,
		});
		expect(reused.status).toBe(409);
		expect(((await reused.json()) as ErrorBody).error.code).toBe(
			"IDEMPOTENCY_KEY_REUSED"
		);
	});

	test("concurrent duplicates with one key apply exactly once", async () => {
		const key = randomUUID();
		const before = await ProfileModel.findOne({ userId: member.id }).lean();
		const responses = await Promise.all(
			Array.from({ length: 6 }, () =>
				call("POST", path(), {
					body: { amount: 7, currency: "tokens", note: "test grant" },
					key,
					user: root,
				})
			)
		);
		const statuses = responses.map((r) => r.status);
		expect(statuses.filter((s) => s === 200).length).toBeGreaterThanOrEqual(1);
		expect(statuses.every((s) => s === 200 || s === 409)).toBe(true);
		const after = await ProfileModel.findOne({ userId: member.id }).lean();
		expect((after?.tokens ?? 0) - (before?.tokens ?? 0)).toBe(7);
		expect(await LedgerEntryModel.countDocuments({ refId: key })).toBe(1);
	});

	test("concurrent debits with different keys never overdraw", async () => {
		const target = await makeUser("user");
		await ProfileModel.updateOne(
			{ userId: target.id },
			{ $set: { gems: 100 } }
		);
		const responses = await Promise.all(
			Array.from({ length: 5 }, () =>
				call("POST", `/api/admin/users/${target.id}/balance`, {
					body: { amount: -60, currency: "gems", note: "test debit" },
					key: randomUUID(),
					user: root,
				})
			)
		);
		expect(responses.filter((r) => r.status === 200)).toHaveLength(1);
		const p = await ProfileModel.findOne({ userId: target.id }).lean();
		expect(p?.gems).toBe(40);
	});

	test("a reason is required", async () => {
		const responses = await Promise.all(
			[undefined, "", "  x "].map((note) =>
				call("POST", path(), {
					body: { amount: 5, currency: "gems", note },
					key: randomUUID(),
					user: root,
				})
			)
		);
		expect(responses.map((r) => r.status)).toEqual([400, 400, 400]);
	});

	test("service errors render in the standard shape", async () => {
		const ghost = new mongoose.Types.ObjectId().toString();
		const res = await call("POST", `/api/admin/users/${ghost}/balance`, {
			body: { amount: 1, currency: "gems", note: "test grant" },
			key: randomUUID(),
			user: root,
		});
		expect(res.status).toBe(404);
		expect(((await res.json()) as ErrorBody).error.code).toBe("NOT_FOUND");
	});
});

describe("users", () => {
	test("search returns the page shape and filters by ban", async () => {
		await UserModel.updateOne({ _id: member.id }, { $set: { banned: true } });
		const res = await call("GET", "/api/admin/users?banned=1&limit=10", {
			user: mod,
		});
		expect(res.status).toBe(200);
		const page = (await res.json()) as {
			items: { id: string }[];
			limit: number;
			page: number;
			pages: number;
			total: number;
		};
		expect(page).toMatchObject({ limit: 10, page: 1, pages: 1, total: 1 });
		expect(page.items.map((i) => i.id)).toEqual([member.id]);
		await UserModel.updateOne({ _id: member.id }, { $set: { banned: false } });
	});

	test("mods cannot read staff session IPs; admins can for lower roles", async () => {
		const [s] = await SessionModel.create([
			{
				expiresAt: new Date(Date.now() + 86_400_000),
				ipAddress: "198.51.100.7",
				token: `t-${randomUUID()}`,
				userAgent: "UA",
				userId: admin.id,
			},
		]);
		await DeviceSessionModel.create({ country: "DE", sessionId: s?._id });
		const asMod = await call("GET", `/api/admin/users/${admin.id}`, {
			user: mod,
		});
		expect(asMod.status).toBe(200);
		const text = await asMod.text();
		expect(text).not.toContain("198.51.100.7");
		expect(text).toContain('"sessionDetails":false');
		expect(text).toContain('"country":"DE"');

		const adminOnRoot = await (
			await call("GET", `/api/admin/users/${root.id}`, { user: admin })
		).text();
		expect(adminOnRoot).toContain('"sessionDetails":false');

		const asRoot = await (
			await call("GET", `/api/admin/users/${admin.id}`, { user: root })
		).text();
		expect(asRoot).toContain("198.51.100.7");
	});
});

describe("staff roles", () => {
	test("PUT writes the RoleGrant, replays, and DELETE removes it", async () => {
		const target = await makeUser("user");
		const key = randomUUID();
		const body = { flags: "abcfjkot:80", nickname: "Helper", role: "mod" };
		const put = await call("PUT", `/api/admin/staff/${target.id}`, {
			body,
			key,
			user: root,
		});
		expect(put.status).toBe(200);
		const replay = await call("PUT", `/api/admin/staff/${target.id}`, {
			body,
			key,
			user: root,
		});
		expect(replay.headers.get("idempotent-replayed")).toBe("true");
		const grant = await RoleGrantModel.findOne({
			steamId: target.steamId,
		}).lean();
		expect(grant?.flags).toBe("acfjkot");
		expect((await UserModel.findById(target.id).lean())?.role).toBe("mod");

		const list = (await (
			await call("GET", "/api/admin/staff", { user: root })
		).json()) as { items: { flags: string; id: string }[] };
		expect(list.items.find((i) => i.id === target.id)?.flags).toBe(
			"acfjkot:80"
		);

		const del = await call("DELETE", `/api/admin/staff/${target.id}`, {
			body: { reason: "left the team" },
			key: randomUUID(),
			user: root,
		});
		expect(del.status).toBe(200);
		expect(await RoleGrantModel.exists({ steamId: target.steamId })).toBeNull();
		expect((await UserModel.findById(target.id).lean())?.role).toBe("user");
	});

	test("only root manages staff", async () => {
		const res = await call("PUT", `/api/admin/staff/${member.id}`, {
			body: { role: "mod" },
			key: randomUUID(),
			user: admin,
		});
		expect(res.status).toBe(403);
	});
});

describe("alerts", () => {
	test("GET is public and cacheable", async () => {
		const res = await call("GET", "/api/admin/alerts");
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toContain("public");
	});

	test("the Renown promo switch: admin only, keyed, served with the alerts", async () => {
		const path = "/api/admin/promos/renown";
		const asMod = await call("PUT", path, {
			body: { enabled: true },
			key: randomUUID(),
			user: mod,
		});
		expect(asMod.status).toBe(403);
		const noKey = await call("PUT", path, {
			body: { enabled: true },
			user: admin,
		});
		expect(noKey.status).toBe(400);
		const unknown = await call("PUT", "/api/admin/promos/other", {
			body: { enabled: true },
			key: randomUUID(),
			user: admin,
		});
		expect(unknown.status).toBe(400);

		const on = await call("PUT", path, {
			body: { enabled: true },
			key: randomUUID(),
			user: admin,
		});
		expect(on.status).toBe(200);
		expect(await on.json()).toMatchObject({ enabled: true, key: "renown" });
		const alerts = (await (await call("GET", "/api/admin/alerts")).json()) as {
			promos: { renown: { enabled: boolean } };
		};
		expect(alerts.promos.renown.enabled).toBe(true);

		const off = await call("PUT", path, {
			body: { enabled: false },
			key: randomUUID(),
			user: admin,
		});
		expect(await off.json()).toMatchObject({ enabled: false });
	});
});
