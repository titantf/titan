// Your data (/api/core/account) through the real app and Better Auth sessions:
// the fresh sign-in rule, what the export file holds (own rows only, secrets
// and other players redacted), and asking for, repeating and cancelling a
// deletion with its blockers and the ban refusal. The export's link is in
// ./account-export-link.test.ts.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { clearTestDatabase, resetTestDatabase } from "../../testing/db";
import {
	type SessionUser,
	sessionUserFactory,
} from "../../testing/session-users";
import { loadTestApp } from "../../testing/test-app";

const { app, authEnv } = await loadTestApp();
const {
	AccountDeletionModel,
	BanModel,
	MarketListingModel,
	mongoose,
	NotificationModel,
	SessionModel,
} = await import("@hype/db");

const makeUser = sessionUserFactory(authEnv, {
	steamIdBase: 76_561_198_620_000_000n,
});

const oid = (id: string) => new mongoose.Types.ObjectId(id);
const FILE_NAME =
	/^attachment; filename="titan-tf-data-\d{4}-\d{2}-\d{2}\.json"$/;

function call(
	user: SessionUser,
	method: string,
	path: string,
	body?: unknown
): Promise<Response> {
	return Promise.resolve(
		app.request(`/api/core/account${path}`, {
			body: body === undefined ? undefined : JSON.stringify(body),
			headers: {
				"content-type": "application/json",
				cookie: user.cookie,
				origin: authEnv.origin,
			},
			method,
		})
	);
}

const errorCode = async (res: Response) =>
	((await res.json()) as { error?: { code?: string } }).error?.code;

/** Make every session of `user` older than the fresh sign-in window. */
async function ageSessions(user: SessionUser) {
	await SessionModel.collection.updateMany(
		{ userId: { $in: [oid(user.id), user.id] } },
		{ $set: { createdAt: new Date(Date.now() - 60 * 60_000) } }
	);
}

beforeAll(async () => {
	await resetTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("status", () => {
	test("a fresh account: no blockers, nothing pending, the 14-day wait", async () => {
		const user = await makeUser("user");
		const res = await call(user, "GET", "");
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({
			blockers: [],
			freshSignIn: true,
			keepYears: 5,
			pending: null,
			waitDays: 14,
		});
	});

	test("an old sign-in may not export or delete, but may cancel", async () => {
		const user = await makeUser("user");
		await ageSessions(user);
		const status = (await (await call(user, "GET", "")).json()) as {
			freshSignIn: boolean;
		};
		expect(status.freshSignIn).toBe(false);
		const exported = await call(user, "POST", "/export");
		expect(exported.status).toBe(403);
		expect(await errorCode(exported)).toBe("REAUTH_REQUIRED");
		const deleted = await call(user, "POST", "/deletion", {
			confirm: "DELETE",
		});
		expect(deleted.status).toBe(403);
		expect(await errorCode(deleted)).toBe("REAUTH_REQUIRED");
		const cancelled = await call(user, "DELETE", "/deletion");
		expect(cancelled.status).toBe(404);
		expect(await errorCode(cancelled)).toBe("NO_DELETION");
	});

	test("signed out: 401", async () => {
		const res = await app.request("/api/core/account");
		expect(res.status).toBe(401);
	});
});

describe("export", () => {
	test("the file holds the player's own rows, without secrets or other players", async () => {
		const user = await makeUser("user");
		const other = await makeUser("user");
		await NotificationModel.collection.insertMany([
			{
				apiToken: "never-exported",
				createdAt: new Date(),
				data: { from: other.steamId, mine: user.steamId },
				message: "Your trade went through",
				read: false,
				recipientId: oid(user.id),
				senderId: oid(other.id),
				title: "Trade",
				type: "trade",
			},
			{
				createdAt: new Date(),
				message: "Someone else's notification",
				read: false,
				recipientId: oid(other.id),
				title: "Other",
				type: "trade",
			},
		]);

		const linkRes = await call(user, "POST", "/export");
		expect(linkRes.status).toBe(201);
		const link = (await linkRes.json()) as {
			expiresAt: string;
			id: string;
			url: string;
		};
		expect(link.url).toBe(`/api/core/account/export/${link.id}`);
		const minutes = (Date.parse(link.expiresAt) - Date.now()) / 60_000;
		expect(minutes).toBeGreaterThan(14);
		expect(minutes).toBeLessThanOrEqual(15);

		const file = await app.request(link.url, {
			headers: { cookie: user.cookie, origin: authEnv.origin },
		});
		expect(file.status).toBe(200);
		expect(file.headers.get("cache-control")).toBe("no-store");
		expect(file.headers.get("content-disposition")).toMatch(FILE_NAME);
		interface Rows {
			count: number;
			rows: Record<string, unknown>[];
		}
		const body = (await file.json()) as {
			account: { id: string; steamId: string };
			collections: {
				account_exports?: Rows;
				notifications: Rows;
				session: Rows;
			};
			format: number;
		};
		expect(body.format).toBe(1);
		expect(body.account.id).toBe(user.id);
		expect(body.account.steamId).toBe(user.steamId);
		expect(body.collections.account_exports).toBeUndefined();
		// Sessions are listed without their tokens.
		const sessions = body.collections.session.rows;
		expect(sessions.length).toBeGreaterThan(0);
		expect(sessions.some((s) => "token" in s)).toBe(false);
		const notes = body.collections.notifications;
		expect(notes.count).toBe(1);
		const [row] = notes.rows;
		expect(row?.title).toBe("Trade");
		expect(row?.recipientId).toBe(user.id);
		expect(row?.senderId).toBe("another player");
		expect(row?.data).toEqual({ from: "another player", mine: user.steamId });
		expect(row && "apiToken" in row).toBe(false);
		expect(JSON.stringify(body)).not.toContain("Someone else's notification");
		expect(JSON.stringify(body)).not.toContain(other.steamId);
	});
});

describe("deletion", () => {
	test("confirm, see it pending, refuse a second, cancel", async () => {
		const user = await makeUser("user");
		const unconfirmed = await call(user, "POST", "/deletion", {
			confirm: "delete",
		});
		expect(unconfirmed.status).toBe(400);

		const before = Date.now();
		const res = await call(user, "POST", "/deletion", { confirm: "DELETE" });
		expect(res.status).toBe(201);
		const pending = (await res.json()) as {
			id: string;
			requestedAt: string;
			runAfter: string;
			started: boolean;
		};
		expect(pending.started).toBe(false);
		const days =
			(Date.parse(pending.runAfter) - Date.parse(pending.requestedAt)) /
			86_400_000;
		expect(days).toBe(14);
		expect(Date.parse(pending.requestedAt)).toBeGreaterThanOrEqual(
			before - 1000
		);

		const status = (await (await call(user, "GET", "")).json()) as {
			pending: unknown;
		};
		expect(status.pending).toEqual(pending);

		const twice = await call(user, "POST", "/deletion", { confirm: "DELETE" });
		expect(twice.status).toBe(409);
		expect(await errorCode(twice)).toBe("DELETION_PENDING");

		const cancel = await call(user, "DELETE", "/deletion");
		expect(cancel.status).toBe(200);
		expect(await cancel.json()).toEqual({ cancelled: true });
		const row = await AccountDeletionModel.findById(pending.id).lean();
		expect(row?.status).toBe("cancelled");

		const after = (await (await call(user, "GET", "")).json()) as {
			pending: unknown;
		};
		expect(after.pending).toBeNull();
		expect((await call(user, "DELETE", "/deletion")).status).toBe(404);
	});

	test("a deletion that began to erase cannot be cancelled", async () => {
		const user = await makeUser("user");
		const res = await call(user, "POST", "/deletion", { confirm: "DELETE" });
		const { id } = (await res.json()) as { id: string };
		await AccountDeletionModel.updateOne(
			{ _id: id },
			{ $set: { heldReason: "error", noticeSavedAt: new Date() } }
		);

		const status = (await (await call(user, "GET", "")).json()) as {
			pending: { started: boolean } | null;
		};
		expect(status.pending?.started).toBe(true);
		const cancel = await call(user, "DELETE", "/deletion");
		expect(cancel.status).toBe(409);
		expect(await errorCode(cancel)).toBe("DELETION_STARTED");
		const row = await AccountDeletionModel.findById(id).lean();
		expect(row?.status).toBe("pending");
	});

	test("open market listings block a deletion", async () => {
		const user = await makeUser("user");
		await MarketListingModel.collection.insertOne({
			createdAt: new Date(),
			sellerId: oid(user.id),
			status: "active",
		});
		const status = (await (await call(user, "GET", "")).json()) as {
			blockers: unknown[];
		};
		expect(status.blockers).toEqual([{ code: "market-listings", count: 1 }]);
		const res = await call(user, "POST", "/deletion", { confirm: "DELETE" });
		expect(res.status).toBe(409);
		const body = (await res.json()) as {
			error: { code: string; details?: { blockers: unknown[] } };
		};
		expect(body.error.code).toBe("ACCOUNT_BLOCKED");
		expect(body.error.details?.blockers).toEqual([
			{ code: "market-listings", count: 1 },
		]);
		expect(
			await AccountDeletionModel.countDocuments({ userId: oid(user.id) })
		).toBe(0);
	});

	test("staff accounts are blocked", async () => {
		const mod = await makeUser("mod");
		const status = (await (await call(mod, "GET", "")).json()) as {
			blockers: { code: string }[];
		};
		expect(status.blockers.map((b) => b.code)).toEqual(["staff-role"]);
		const res = await call(mod, "POST", "/deletion", { confirm: "DELETE" });
		expect(res.status).toBe(409);
	});

	test("a banned player is sent to staff", async () => {
		const user = await makeUser("user");
		const staff = await makeUser("admin");
		const now = new Date();
		await BanModel.create({
			bannedById: staff.id,
			createdAt: now,
			expiresAt: new Date(now.getTime() + 86_400_000),
			lengthSeconds: 86_400,
			reason: "test ban",
			steamId: user.steamId,
			userId: user.id,
		});
		const res = await call(user, "POST", "/deletion", { confirm: "DELETE" });
		expect(res.status).toBe(403);
		expect(await errorCode(res)).toBe("BANNED");
	});
});
