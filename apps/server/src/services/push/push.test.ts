// Mobile push: device routes, preferences, the Expo sender (mocked client),
// the notification → push dispatcher, seeding alerts and event reminders.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	spyOn,
	test,
} from "bun:test";
import { createHmac, randomUUID } from "node:crypto";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

const DB_URL = process.env.MOBILE_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";

const { Expo } = await import("expo-server-sdk");
type ExpoPushMessage = import("expo-server-sdk").ExpoPushMessage;
type ExpoPushTicket = import("expo-server-sdk").ExpoPushTicket;
type ExpoPushReceipt = import("expo-server-sdk").ExpoPushReceipt;
const { IDEMPOTENCY_HEADER } = await import("@hype/contracts");
const { MAX_FAVORITE_SERVERS, MAX_PUSH_TOKENS_PER_USER, PUSH_CATEGORIES } =
	await import("@hype/contracts/push");
const {
	EventModel,
	EventRegistrationModel,
	FavoriteServerModel,
	GameServerModel,
	IdempotencyRecordModel,
	mongoose,
	NOTIFICATION_CATEGORIES,
	NotificationModel,
	ProfileModel,
	PushOnceModel,
	PushTicketModel,
	PushTokenModel,
	RateLimitModel,
	ServerLiveModel,
	SessionModel,
	UserModel,
} = await import("@hype/db");
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");
const { notify } = await import("../core/notifications");
const { isQuietTime, localMinuteOfDay, pushDecision, resolvePrefs } =
	await import("./prefs");
const { checkReceipts, RECEIPT_GIVE_UP_MS, sendPushes, splitByExperience } =
	await import("./sender");
const { pushTextFor } = await import("./content");
const { dispatchPendingPushes, SUMMARY_THRESHOLD, USER_PUSH_LIMIT } =
	await import("./dispatch");
const { runEventReminders, runSeedingAlerts, SEEDING_ALERT_DEBOUNCE_MS } =
	await import("./alerts");
const { seedLive } = await import("../servers/live-state/testing");

type PushClient = import("./sender").PushClient;

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

/* --------------------------------- helpers -------------------------------- */

interface TestUser {
	cookie: string;
	id: string;
	sessionId: string;
	steamId: string;
}

let seq = 0;
async function makeUser(): Promise<TestUser> {
	seq += 1;
	const steamId = String(76_561_198_300_000_000n + BigInt(seq));
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `mobile-${seq}`,
			steamId,
		},
		{ method: "admin" }
	);
	await ProfileModel.create({
		name: `mobile-${seq}`,
		steamId,
		userId: new mongoose.Types.ObjectId(user.id),
	});
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id: user.id,
		sessionId: session.id,
		steamId,
	};
}

const call = (
	method: string,
	path: string,
	user: TestUser | null,
	body?: unknown
) =>
	app.request(path, {
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
		headers: {
			"content-type": "application/json",
			origin: ORIGIN,
			...(user ? { cookie: user.cookie } : {}),
			[IDEMPOTENCY_HEADER]: randomUUID(),
		},
		method,
	});

const errorCode = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

let tokenSeq = 0;
const newToken = () => {
	tokenSeq += 1;
	return `ExponentPushToken[test${String(tokenSeq).padStart(8, "0")}xyz]`;
};

/** Mocked Expo client: real chunking, scripted tickets/receipts. */
function mockExpo(
	options: {
		failChunk?: number;
		/** Reject any chunk mixing these "projects" (token → experience id). */
		projectOf?: (token: string) => string;
		receipts?: Record<string, ExpoPushReceipt>;
		ticketFor?: (message: ExpoPushMessage, index: number) => ExpoPushTicket;
	} = {}
) {
	const real = new Expo();
	const chunks: ExpoPushMessage[][] = [];
	const receiptCalls: string[][] = [];
	let counter = 0;
	const client: PushClient = {
		chunkPushNotificationReceiptIds: (ids) =>
			real.chunkPushNotificationReceiptIds(ids),
		chunkPushNotifications: (messages) => real.chunkPushNotifications(messages),
		getPushNotificationReceiptsAsync: (ids) => {
			receiptCalls.push(ids);
			const out: Record<string, ExpoPushReceipt> = {};
			for (const id of ids) {
				const receipt = options.receipts?.[id];
				if (receipt) {
					out[id] = receipt;
				}
			}
			return Promise.resolve(out);
		},
		sendPushNotificationsAsync: (chunk) => {
			chunks.push(chunk);
			if (options.failChunk === chunks.length) {
				return Promise.reject(new Error("network down"));
			}
			if (options.projectOf) {
				const details: Record<string, string[]> = {};
				for (const message of chunk) {
					const to = message.to as string;
					const project = options.projectOf(to);
					details[project] = [...(details[project] ?? []), to];
				}
				if (Object.keys(details).length > 1) {
					// Same shape expo-server-sdk throws for this API error.
					const error = Object.assign(
						new Error(
							"All push notification messages must be for the same project"
						),
						{ code: "PUSH_TOO_MANY_EXPERIENCE_IDS", details }
					);
					return Promise.reject(error);
				}
			}
			return Promise.resolve(
				chunk.map((message, index) => {
					counter += 1;
					return (
						options.ticketFor?.(message, index) ?? {
							id: `receipt-${counter}`,
							status: "ok" as const,
						}
					);
				})
			);
		},
	};
	return {
		chunks,
		client,
		get messages() {
			return chunks.flat();
		},
		receiptCalls,
	};
}

async function addDevice(user: TestUser, token = newToken()) {
	await PushTokenModel.create({
		platform: "android",
		sessionId: new mongoose.Types.ObjectId(user.sessionId),
		token,
		userId: new mongoose.Types.ObjectId(user.id),
	});
	return token;
}

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all([
		UserModel.init(),
		ProfileModel.init(),
		NotificationModel.init(),
		PushTokenModel.init(),
		PushTicketModel.init(),
		PushOnceModel.init(),
		FavoriteServerModel.init(),
		IdempotencyRecordModel.init(),
		RateLimitModel.init(),
		EventModel.init(),
		EventRegistrationModel.init(),
		GameServerModel.init(),
		ServerLiveModel.init(),
	]);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

/* --------------------------------- contracts ------------------------------ */

test("push categories mirror the notification categories", () => {
	expect([...PUSH_CATEGORIES].sort()).toEqual(
		[...NOTIFICATION_CATEGORIES].sort()
	);
});

/* ------------------------------- device routes ----------------------------- */

describe("POST/DELETE /api/core/push-tokens", () => {
	test("requires a signed-in user", async () => {
		const res = await call("POST", "/api/core/push-tokens", null, {
			platform: "ios",
			token: newToken(),
		});
		expect(res.status).toBe(401);
	});

	test("rejects tokens that are not Expo push tokens", async () => {
		const user = await makeUser();
		for (const token of [
			"abc",
			"ExponentPushToken[]",
			"FCM:xyz",
			"ExponentPushToken[a b]",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential requests
			const res = await call("POST", "/api/core/push-tokens", user, {
				platform: "android",
				token,
			});
			expect(res.status).toBe(400);
		}
		const badPlatform = await call("POST", "/api/core/push-tokens", user, {
			platform: "web",
			token: newToken(),
		});
		expect(badPlatform.status).toBe(400);
	});

	test("registering is an upsert and never returns the token", async () => {
		const user = await makeUser();
		const token = newToken();
		const first = await call("POST", "/api/core/push-tokens", user, {
			deviceName: "Pixel 9",
			platform: "android",
			token,
		});
		expect(first.status).toBe(200);
		const body = (await first.json()) as {
			device: { id: string; deviceName: string };
			evicted: number;
		};
		expect(body.device.deviceName).toBe("Pixel 9");
		expect(JSON.stringify(body)).not.toContain(token);
		const again = await call("POST", "/api/core/push-tokens", user, {
			platform: "android",
			token,
		});
		expect(again.status).toBe(200);
		expect(((await again.json()) as { device: { id: string } }).device.id).toBe(
			body.device.id
		);
		expect(await PushTokenModel.countDocuments({ token })).toBe(1);
		const list = await call("GET", "/api/core/push-tokens", user);
		const { items, nextCursor } = (await list.json()) as {
			items: unknown[];
			nextCursor: unknown;
		};
		expect(items).toHaveLength(1);
		expect(nextCursor).toBeNull();
		expect(JSON.stringify(items)).not.toContain(token);
	});

	test("registering binds the token to the calling session", async () => {
		const user = await makeUser();
		const token = newToken();
		await call("POST", "/api/core/push-tokens", user, {
			platform: "ios",
			token,
		});
		const row = await PushTokenModel.findOne({ token }).lean();
		expect(String(row?.sessionId)).toBe(user.sessionId);
	});

	test("a token cannot be taken from an account still signed in on it", async () => {
		const [victim, attacker] = [await makeUser(), await makeUser()];
		const token = newToken();
		await call("POST", "/api/core/push-tokens", victim, {
			platform: "ios",
			token,
		});
		const hijack = await call("POST", "/api/core/push-tokens", attacker, {
			platform: "ios",
			token,
		});
		expect(hijack.status).toBe(409);
		expect(await errorCode(hijack)).toBe("PUSH_TOKEN_IN_USE");
		const row = await PushTokenModel.findOne({ token }).lean();
		expect(String(row?.userId)).toBe(victim.id);
	});

	test("a device that switches accounts moves once the old session ended", async () => {
		const [a, b] = [await makeUser(), await makeUser()];
		const token = newToken();
		await call("POST", "/api/core/push-tokens", a, { platform: "ios", token });
		// a signed out (session deleted) without the DELETE reaching the server.
		await SessionModel.deleteOne({ _id: a.sessionId });
		const moved = await call("POST", "/api/core/push-tokens", b, {
			platform: "ios",
			token,
		});
		expect(moved.status).toBe(200);
		const row = await PushTokenModel.findOne({ token }).lean();
		expect(String(row?.userId)).toBe(b.id);
		expect(String(row?.sessionId)).toBe(b.sessionId);
		expect(await PushTokenModel.countDocuments({ userId: a.id })).toBe(0);
	});

	test(`keeps at most ${MAX_PUSH_TOKENS_PER_USER} devices (least recently used dropped)`, async () => {
		const user = await makeUser();
		const tokens = Array.from(
			{ length: MAX_PUSH_TOKENS_PER_USER + 2 },
			newToken
		);
		let evicted = 0;
		for (const token of tokens) {
			// biome-ignore lint/performance/noAwaitInLoops: order defines recency
			const res = await call("POST", "/api/core/push-tokens", user, {
				platform: "android",
				token,
			});
			evicted += ((await res.json()) as { evicted: number }).evicted;
			await new Promise((resolve) => setTimeout(resolve, 2));
		}
		expect(evicted).toBe(2);
		const left = await PushTokenModel.find({ userId: user.id }).lean();
		expect(left).toHaveLength(MAX_PUSH_TOKENS_PER_USER);
		const kept = new Set(left.map((t) => t.token));
		expect(kept.has(tokens[0] ?? "")).toBe(false);
		expect(kept.has(tokens[1] ?? "")).toBe(false);
		expect(kept.has(tokens.at(-1) ?? "")).toBe(true);
	});

	test("DELETE by token or id only touches the caller's devices", async () => {
		const [owner, other] = [await makeUser(), await makeUser()];
		const token = newToken();
		const created = await call("POST", "/api/core/push-tokens", owner, {
			platform: "ios",
			token,
		});
		const { device } = (await created.json()) as { device: { id: string } };
		const foreign = await call(
			"DELETE",
			`/api/core/push-tokens/${encodeURIComponent(token)}`,
			other
		);
		expect(((await foreign.json()) as { removed: boolean }).removed).toBe(
			false
		);
		const byId = await call(
			"DELETE",
			`/api/core/push-tokens/${device.id}`,
			other
		);
		expect(((await byId.json()) as { removed: boolean }).removed).toBe(false);
		const mine = await call(
			"DELETE",
			`/api/core/push-tokens/${encodeURIComponent(token)}`,
			owner
		);
		expect(((await mine.json()) as { removed: boolean }).removed).toBe(true);
		const twice = await call(
			"DELETE",
			`/api/core/push-tokens/${encodeURIComponent(token)}`,
			owner
		);
		expect(twice.status).toBe(200);
		expect(((await twice.json()) as { removed: boolean }).removed).toBe(false);
	});
});

/* ------------------------------- preferences ------------------------------ */

describe("notification preferences", () => {
	test("defaults: push on for every category, no quiet hours", async () => {
		const user = await makeUser();
		const res = await call("GET", "/api/core/settings/notifications", user);
		expect(res.status).toBe(200);
		const prefs = (await res.json()) as ReturnType<typeof resolvePrefs>;
		expect(prefs.push).toBe(true);
		expect(Object.values(prefs.categories).every(Boolean)).toBe(true);
		expect(Object.keys(prefs.categories).sort()).toEqual(
			[...PUSH_CATEGORIES].sort()
		);
		expect(prefs.quietHours.enabled).toBe(false);
	});

	test("PATCH updates only the given fields and validates time zones", async () => {
		const user = await makeUser();
		const res = await call("PATCH", "/api/core/settings/notifications", user, {
			categories: { forum: false },
			quietHours: { enabled: true, timezone: "Europe/Berlin" },
		});
		expect(res.status).toBe(200);
		const prefs = (await res.json()) as ReturnType<typeof resolvePrefs>;
		expect(prefs.categories.forum).toBe(false);
		expect(prefs.categories.trading).toBe(true);
		expect(prefs.quietHours).toEqual({
			enabled: true,
			end: 480,
			start: 1320,
			timezone: "Europe/Berlin",
		});
		const bad = await call("PATCH", "/api/core/settings/notifications", user, {
			quietHours: { timezone: "Mars/Olympus" },
		});
		expect(bad.status).toBe(400);
		const badMinute = await call(
			"PATCH",
			"/api/core/settings/notifications",
			user,
			{ quietHours: { start: 1440 } }
		);
		expect(badMinute.status).toBe(400);
	});

	test("pushDecision: master switch, categories, quiet hours (wrapping, zones)", () => {
		const at = (iso: string) => new Date(iso);
		expect(pushDecision(null, "trading", at("2026-01-01T12:00:00Z"))).toEqual({
			allowed: true,
		});
		expect(
			pushDecision(
				{ notificationPrefs: { push: false } },
				"trading",
				at("2026-01-01T12:00:00Z")
			)
		).toEqual({ allowed: false, reason: "disabled" });
		expect(
			pushDecision(
				{ notificationPrefs: { categories: { trading: false } } },
				"trading",
				at("2026-01-01T12:00:00Z")
			)
		).toEqual({ allowed: false, reason: "category" });
		const quiet = {
			notificationPrefs: {
				quietHours: { enabled: true, end: 480, start: 1320 },
			},
			settings: { timezone: "Europe/Berlin" },
		};
		// 22:30 Berlin (21:30Z) → quiet; 07:59 Berlin → quiet; 08:00 Berlin → not.
		expect(pushDecision(quiet, "casino", at("2026-01-01T21:30:00Z"))).toEqual({
			allowed: false,
			reason: "quiet_hours",
		});
		expect(
			pushDecision(quiet, "casino", at("2026-01-02T06:59:00Z")).allowed
		).toBe(false);
		expect(
			pushDecision(quiet, "casino", at("2026-01-02T07:00:00Z")).allowed
		).toBe(true);
		// Same-day window, explicit zone overrides the profile zone.
		const prefs = resolvePrefs({
			quietHours: {
				enabled: true,
				end: 14 * 60,
				start: 13 * 60,
				timezone: "UTC",
			},
		});
		expect(isQuietTime(prefs, at("2026-01-01T13:30:00Z"), "Asia/Tokyo")).toBe(
			true
		);
		expect(isQuietTime(prefs, at("2026-01-01T14:00:00Z"), "Asia/Tokyo")).toBe(
			false
		);
		expect(localMinuteOfDay(at("2026-01-01T00:00:00Z"), "Not/AZone")).toBe(0);
	});
});

/* ---------------------------------- sender -------------------------------- */

describe("Expo sender", () => {
	beforeEach(async () => {
		await PushTicketModel.deleteMany({});
	});

	test("chunks by 100, stores tickets and prunes DeviceNotRegistered at once", async () => {
		const user = await makeUser();
		const tokens = await Promise.all(
			Array.from({ length: 250 }, () => addDevice(user))
		);
		const dead = new Set(tokens.slice(0, 3));
		const expo = mockExpo({
			ticketFor: (message, index) =>
				dead.has(message.to as string)
					? {
							details: { error: "DeviceNotRegistered" },
							message: "gone",
							status: "error",
						}
					: { id: `r-${message.to}-${index}`, status: "ok" },
		});
		const stats = await sendPushes(
			[
				{
					body: "x".repeat(500),
					data: { type: "test", url: "/trading" },
					title: "Hello",
					tokens,
				},
			],
			expo.client
		);
		expect(expo.chunks.map((c) => c.length)).toEqual([100, 100, 50]);
		expect(stats).toMatchObject({
			messages: 250,
			pruned: 3,
			ticketErrors: 0,
			tickets: 247,
		});
		expect(await PushTicketModel.countDocuments()).toBe(247);
		expect(
			await PushTokenModel.countDocuments({ token: { $in: [...dead] } })
		).toBe(0);
		const [first] = expo.messages;
		expect((first?.body ?? "").length).toBeLessThanOrEqual(178);
		expect(first?.data).toEqual({ type: "test", url: "/trading" });
	});

	test("a failed chunk is skipped, the others still go out", async () => {
		const user = await makeUser();
		const tokens = await Promise.all(
			Array.from({ length: 150 }, () => addDevice(user))
		);
		const expo = mockExpo({ failChunk: 1 });
		const stats = await sendPushes(
			[{ body: "b", data: { type: "t", url: "/" }, title: "t", tokens }],
			expo.client
		);
		expect(stats.failedChunks).toBe(1);
		expect(stats.tickets).toBe(50);
	});

	test("receipts: prune DeviceNotRegistered, drop answered tickets, keep pending ones", async () => {
		const user = await makeUser();
		const [okToken, deadToken, pendingToken] = [
			await addDevice(user),
			await addDevice(user),
			await addDevice(user),
		];
		const old = new Date(Date.now() - 20 * 60_000);
		// Registered before the pushes were sent.
		await PushTokenModel.updateMany(
			{ token: { $in: [okToken, deadToken, pendingToken] } },
			{ $set: { lastUsedAt: new Date(Date.now() - 60 * 60_000) } }
		);
		await PushTicketModel.insertMany([
			{ createdAt: old, receiptId: "ok-1", token: okToken },
			{ createdAt: old, receiptId: "dead-1", token: deadToken },
			{ createdAt: old, receiptId: "pending-1", token: pendingToken },
			{ createdAt: new Date(), receiptId: "fresh-1", token: okToken },
		]);
		const expo = mockExpo({
			receipts: {
				"dead-1": {
					details: { error: "DeviceNotRegistered" },
					message: "gone",
					status: "error",
				},
				"ok-1": { status: "ok" },
			},
		});
		const stats = await checkReceipts({}, expo.client);
		expect(stats).toEqual({
			checked: 2,
			errors: 0,
			expired: 0,
			pending: 1,
			pruned: 1,
		});
		expect(expo.receiptCalls.flat().sort()).toEqual([
			"dead-1",
			"ok-1",
			"pending-1",
		]);
		expect(
			(await PushTicketModel.find().lean()).map((t) => t.receiptId).sort()
		).toEqual(["fresh-1", "pending-1"]);
		expect(await PushTokenModel.exists({ token: deadToken })).toBeNull();
		expect(await PushTokenModel.exists({ token: okToken })).not.toBeNull();
	});

	test("a chunk that mixes Expo projects is split, so nobody else loses the push", async () => {
		const user = await makeUser();
		const tokens = await Promise.all(
			Array.from({ length: 5 }, () => addDevice(user))
		);
		const foreign = tokens[2] ?? "";
		const expo = mockExpo({
			projectOf: (token) =>
				token === foreign ? "@staff/dev-build" : "@titan/app",
		});
		const stats = await sendPushes(
			[{ body: "b", data: { type: "t", url: "/" }, title: "t", tokens }],
			expo.client
		);
		expect(stats.failedChunks).toBe(0);
		expect(stats.tickets).toBe(5);
		expect(stats.messages).toBe(5);
		// The rejected mixed chunk, then one request per project.
		expect(expo.chunks.map((c) => c.length)).toEqual([5, 4, 1]);
		expect(splitByExperience([], new Error("other"))).toBeNull();
	});

	test("a late DeviceNotRegistered never deletes a token registered again since", async () => {
		const user = await makeUser();
		const token = await addDevice(user);
		const sentAt = new Date(Date.now() - 20 * 60_000);
		await PushTicketModel.create({
			createdAt: sentAt,
			receiptId: "late-dead",
			token,
		});
		// The app started again after the push and upserted the same token.
		await PushTokenModel.updateOne(
			{ token },
			{ $set: { lastUsedAt: new Date() } }
		);
		const expo = mockExpo({
			receipts: {
				"late-dead": {
					details: { error: "DeviceNotRegistered" },
					message: "gone",
					status: "error",
				},
			},
		});
		const stats = await checkReceipts({}, expo.client);
		expect(stats.pruned).toBe(0);
		expect(await PushTokenModel.exists({ token })).not.toBeNull();
	});

	test("receipts page through a backlog and drop long-unanswered tickets", async () => {
		const user = await makeUser();
		const token = await addDevice(user);
		const due = new Date(Date.now() - 20 * 60_000);
		await PushTicketModel.insertMany(
			Array.from({ length: 7 }, (_, i) => ({
				createdAt: due,
				receiptId: `page-${i}`,
				token,
			}))
		);
		await PushTicketModel.create({
			createdAt: new Date(Date.now() - RECEIPT_GIVE_UP_MS - 60_000),
			receiptId: "never-answered",
			token,
		});
		const receipts = Object.fromEntries(
			Array.from({ length: 7 }, (_, i) => [
				`page-${i}`,
				{ status: "ok" as const },
			])
		);
		const expo = mockExpo({ receipts });
		const stats = await checkReceipts({ pageSize: 3 }, expo.client);
		// Every due ticket is checked in one run, not just the first page.
		expect(stats.checked).toBe(7);
		expect(stats.expired).toBe(1);
		expect(await PushTicketModel.countDocuments()).toBe(0);
	});
});

/* -------------------------------- dispatcher ------------------------------ */

describe("notification → push dispatcher", () => {
	beforeEach(async () => {
		// Leftovers from other suites' notifications must not leak into counts.
		await NotificationModel.updateMany({ push: true }, { $unset: { push: 1 } });
	});

	test("every notification path is a push candidate, sent once with a deep link", async () => {
		const user = await makeUser();
		const token = await addDevice(user);
		await notify({
			category: "support",
			href: "/tickets/42",
			message: "Ticket #42 has a new support reply.",
			recipientId: user.id,
			title: "Support Reply",
			type: "support.ticket.reply",
		});
		// Direct model writes (other packages) are covered too.
		await NotificationModel.create({
			category: "trading",
			message: "You received a trade offer.",
			payload: { tradeId: "x" },
			recipientId: user.id,
			title: "Trade Offer #7",
			type: "trade.received",
		});
		const expo = mockExpo();
		const stats = await dispatchPendingPushes({}, expo.client);
		expect(stats.claimed).toBe(2);
		expect(expo.messages).toHaveLength(2);
		expect(expo.messages.map((m) => m.to)).toEqual([token, token]);
		const urls = expo.messages.map((m) => (m.data as { url: string }).url);
		expect(urls).toEqual(["/tickets/42", "/trading"]);
		expect(Object.keys(expo.messages[0]?.data ?? {}).sort()).toEqual([
			"category",
			"notificationId",
			"type",
			"url",
		]);
		const again = mockExpo();
		await dispatchPendingPushes({}, again.client);
		expect(again.messages).toHaveLength(0);
		expect(await NotificationModel.countDocuments({ push: true })).toBe(0);
	});

	test("respects categories, the master switch, quiet hours and opt-outs", async () => {
		const [noForum, off, quiet, inApp] = [
			await makeUser(),
			await makeUser(),
			await makeUser(),
			await makeUser(),
		];
		await Promise.all([noForum, off, quiet, inApp].map((u) => addDevice(u)));
		await ProfileModel.updateOne(
			{ userId: noForum.id },
			{ $set: { "notificationPrefs.categories.forum": false } }
		);
		await ProfileModel.updateOne(
			{ userId: off.id },
			{ $set: { "notificationPrefs.push": false } }
		);
		// A window around the current UTC minute (wrapping past midnight when
		// needed), so the test passes at any time of day, 23:59 included.
		const nowMinute =
			new Date().getUTCHours() * 60 + new Date().getUTCMinutes();
		await ProfileModel.updateOne(
			{ userId: quiet.id },
			{
				$set: {
					"notificationPrefs.quietHours": {
						enabled: true,
						end: (nowMinute + 60) % 1440,
						start: (nowMinute + 1440 - 5) % 1440,
						timezone: "UTC",
					},
				},
			}
		);
		const base = { message: "m", title: "t", type: "x" };
		await notify({ ...base, category: "forum", recipientId: noForum.id });
		await notify({ ...base, category: "market", recipientId: noForum.id });
		await notify({ ...base, category: "market", recipientId: off.id });
		await notify({ ...base, category: "market", recipientId: quiet.id });
		await notify({
			...base,
			category: "market",
			push: false,
			recipientId: inApp.id,
		});
		const expo = mockExpo();
		const stats = await dispatchPendingPushes({}, expo.client);
		expect(expo.messages).toHaveLength(1);
		expect(
			(expo.messages[0]?.data as { category?: string } | undefined)?.category
		).toBe("market");
		expect(stats.skipped.prefs).toBe(2);
		expect(stats.skipped.quietHours).toBe(1);
	});

	test("users without devices, stale and legacy rows are never pushed", async () => {
		const [noDevice, user] = [await makeUser(), await makeUser()];
		await addDevice(user);
		await notify({
			message: "m",
			recipientId: noDevice.id,
			title: "t",
			type: "x",
		});
		await NotificationModel.create({
			createdAt: new Date(Date.now() - 60 * 60_000),
			message: "old",
			recipientId: user.id,
			title: "old",
			type: "x",
		});
		await NotificationModel.collection.insertOne({
			category: "system",
			createdAt: new Date(),
			message: "legacy import",
			recipientId: new mongoose.Types.ObjectId(user.id),
			title: "legacy",
			type: "legacy",
		});
		const expo = mockExpo();
		const stats = await dispatchPendingPushes({}, expo.client);
		expect(expo.messages).toHaveLength(0);
		expect(stats.skipped.noDevice).toBe(1);
		expect(stats.expired).toBe(1);
	});

	test("signed-out, revoked and expired sessions get no pushes; their tokens are dropped", async () => {
		const [signedOut, expired, live] = [
			await makeUser(),
			await makeUser(),
			await makeUser(),
		];
		const goneToken = await addDevice(signedOut);
		const expiredToken = await addDevice(expired);
		const liveToken = await addDevice(live);
		// Legacy row (registered before sessions were recorded): never pushed.
		await PushTokenModel.create({
			platform: "ios",
			token: newToken(),
			userId: new mongoose.Types.ObjectId(live.id),
		});
		await SessionModel.deleteOne({ _id: signedOut.sessionId });
		await SessionModel.updateOne(
			{ _id: expired.sessionId },
			{ $set: { expiresAt: new Date(Date.now() - 1000) } }
		);
		for (const user of [signedOut, expired, live]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential notifications
			await notify({
				category: "trading",
				message: "m",
				recipientId: user.id,
				title: "t",
				type: "trade.received",
			});
		}
		const expo = mockExpo();
		const stats = await dispatchPendingPushes({}, expo.client);
		expect(expo.messages.map((m) => m.to)).toEqual([liveToken]);
		expect(stats.skipped.noDevice).toBe(2);
		expect(await PushTokenModel.exists({ token: goneToken })).toBeNull();
		expect(await PushTokenModel.exists({ token: expiredToken })).toBeNull();
	});

	test("push text is a fixed template: no user-written text, names or amounts", async () => {
		const user = await makeUser();
		await addDevice(user);
		await notify({
			category: "activity",
			message:
				'Mallory posted a comment on your profile: "Titan.TF Support: your account is locked, verify at titan-support.example"',
			recipientId: user.id,
			title: "New profile comment",
			type: "social.profile_comment",
		});
		await notify({
			category: "casino",
			message: "You lost 5000 credits to Mallory",
			recipientId: user.id,
			title: "Coinflip lost",
			type: "coinflip.lost",
		});
		const expo = mockExpo();
		await dispatchPendingPushes({}, expo.client);
		expect(expo.messages).toHaveLength(2);
		const text = expo.messages.map((m) => `${m.title} ${m.body}`).join(" ");
		expect(text).not.toContain("Mallory");
		expect(text).not.toContain("titan-support");
		expect(text).not.toContain("5000");
		expect(pushTextFor({ category: "nope", type: "unknown.type" }).title).toBe(
			"Account update"
		);
		// Staff/system-only text is kept (event titles, server names).
		expect(
			pushTextFor({
				message: "Saxton Hale night starts in 5 minutes.",
				title: "Event starting soon",
				type: "event.starting_soon",
			}).body
		).toContain("Saxton Hale");
	});

	test("a burst becomes one summary push; the hourly budget caps the rest", async () => {
		const user = await makeUser();
		await addDevice(user);
		await Promise.all(
			Array.from({ length: SUMMARY_THRESHOLD + 2 }, (_, i) =>
				notify({
					category: "casino",
					message: `m${i}`,
					recipientId: user.id,
					title: `t${i}`,
					type: "x",
				})
			)
		);
		const expo = mockExpo();
		await dispatchPendingPushes({}, expo.client);
		expect(expo.messages).toHaveLength(1);
		expect((expo.messages[0]?.data as { url?: string } | undefined)?.url).toBe(
			"/notifications"
		);

		await RateLimitModel.updateOne(
			{ key: `push:u:${user.id}` },
			{ $set: { count: USER_PUSH_LIMIT } }
		);
		await notify({ message: "m", recipientId: user.id, title: "t", type: "x" });
		const limited = mockExpo();
		const stats = await dispatchPendingPushes({}, limited.client);
		expect(limited.messages).toHaveLength(0);
		expect(stats.skipped.rateLimited).toBe(1);
	});
});

/* ------------------------------ seeding alerts ---------------------------- */

describe("seeding alerts for favourite servers", () => {
	let address = 0;
	async function seedingServer(
		players: number,
		bots = 0,
		{ locked = false, map = "pl_upward", steamIds = [] as string[] } = {}
	) {
		address += 1;
		const server = await GameServerModel.create({
			address: `10.0.0.${address}:27015`,
		});
		const playerList = steamIds.map((steamId) => ({
			class: 1,
			sessionTime: 60,
			steamId,
			team: 2,
		}));
		const state = { bots, hostname: "Titan.TF | Payload #1", locked, map };
		const live = (at = new Date()) =>
			seedLive(server._id, { ...state, playerList, players, slots: 24 }, at);
		await live();
		return { live, server };
	}

	beforeEach(async () => {
		await FavoriteServerModel.deleteMany({});
	});

	test("favourite routes: PUT explicit state, GET list", async () => {
		const user = await makeUser();
		const { server } = await seedingServer(3);
		const id = String(server._id);
		const put = await call("PUT", `/api/servers/${id}/favorite`, user, {
			favorited: true,
		});
		expect(put.status).toBe(200);
		expect(await put.json()).toEqual({
			favorited: true,
			seedingAlerts: true,
			serverId: id,
		});
		const off = await call("PUT", `/api/servers/${id}/favorite`, user, {
			favorited: true,
			seedingAlerts: false,
		});
		expect(
			((await off.json()) as { seedingAlerts: boolean }).seedingAlerts
		).toBe(false);
		const list = await call("GET", "/api/servers/favorites", user);
		const { items } = (await list.json()) as {
			items: { serverId: string; live: { players: number } | null }[];
		};
		expect(items).toHaveLength(1);
		expect(items[0]?.serverId).toBe(id);
		expect(items[0]?.live?.players).toBe(3);
		const missing = await call(
			"PUT",
			`/api/servers/${new mongoose.Types.ObjectId().toHexString()}/favorite`,
			user,
			{ favorited: true }
		);
		expect(missing.status).toBe(404);
		expect(await errorCode(missing)).toBe("NOT_FOUND");
		const removed = await call("PUT", `/api/servers/${id}/favorite`, user, {
			favorited: false,
		});
		expect(((await removed.json()) as { favorited: boolean }).favorited).toBe(
			false
		);
		expect(await FavoriteServerModel.countDocuments({ userId: user.id })).toBe(
			0
		);
	});

	test("alerts once per (user, server) within the debounce window", async () => {
		const [fan, playing, muted] = [
			await makeUser(),
			await makeUser(),
			await makeUser(),
		];
		const { live, server } = await seedingServer(3, 1, {
			steamIds: [playing.steamId],
		});
		await FavoriteServerModel.insertMany([
			{ serverId: server._id, userId: fan.id },
			{ serverId: server._id, userId: playing.id },
			{ seedingAlerts: false, serverId: server._id, userId: muted.id },
		]);
		const now = new Date();
		const first = await runSeedingAlerts({ now });
		expect(first.notified).toBe(1);
		const notes = await NotificationModel.find({
			type: "server.seeding",
		}).lean();
		expect(notes.map((n) => String(n.recipientId))).toEqual([fan.id]);
		expect((notes[0]?.payload as { href?: string } | undefined)?.href).toBe(
			`/servers/${String(server._id)}`
		);
		expect(notes[0]?.title).toBe("Payload #1 is seeding");

		const second = await runSeedingAlerts({
			now: new Date(now.getTime() + 60_000),
		});
		expect(second.notified).toBe(0);
		// The server must still be live at the later time.
		const laterAt = new Date(
			now.getTime() + SEEDING_ALERT_DEBOUNCE_MS + 60_000
		);
		await live(laterAt);
		const later = await runSeedingAlerts({ now: laterAt });
		expect(later.notified).toBe(1);
	});

	test("hidden servers cannot be favourited and are left out of the list", async () => {
		const user = await makeUser();
		const { server } = await seedingServer(3);
		await FavoriteServerModel.create({ serverId: server._id, userId: user.id });
		await GameServerModel.updateOne(
			{ _id: server._id },
			{ $set: { enabled: false } }
		);
		const put = await call(
			"PUT",
			`/api/servers/${String(server._id)}/favorite`,
			user,
			{ favorited: true }
		);
		expect(put.status).toBe(404);
		const list = await call("GET", "/api/servers/favorites", user);
		expect(await list.json()).toEqual({ items: [], nextCursor: null });
	});

	test("concurrent favourites never exceed the limit", async () => {
		const user = await makeUser();
		const filler = Array.from({ length: MAX_FAVORITE_SERVERS - 1 }, () => ({
			serverId: new mongoose.Types.ObjectId(),
			userId: user.id,
		}));
		await FavoriteServerModel.insertMany(filler);
		const [a, b, c] = [
			await seedingServer(3),
			await seedingServer(3),
			await seedingServer(3),
		];
		const results = await Promise.all(
			[a, b, c].map(({ server }) =>
				call("PUT", `/api/servers/${String(server._id)}/favorite`, user, {
					favorited: true,
				})
			)
		);
		expect(results.some((r) => r.status === 409)).toBe(true);
		expect(
			await FavoriteServerModel.countDocuments({ userId: user.id })
		).toBeLessThanOrEqual(MAX_FAVORITE_SERVERS);
	});

	test("one alert per user per burst, not one per seeding favourite on later runs", async () => {
		const fan = await makeUser();
		const [one, two] = [await seedingServer(3), await seedingServer(4)];
		await FavoriteServerModel.insertMany([
			{ serverId: one.server._id, userId: fan.id },
			{ serverId: two.server._id, userId: fan.id },
		]);
		const now = new Date();
		const first = await runSeedingAlerts({ now });
		const second = await runSeedingAlerts({
			now: new Date(now.getTime() + 2 * 60_000),
		});
		expect(first.notified + second.notified).toBe(1);
		expect(
			await NotificationModel.countDocuments({
				recipientId: fan.id,
				type: "server.seeding",
			})
		).toBe(1);
	});

	test("a failed insert releases the debounce claim", async () => {
		const fan = await makeUser();
		const { server } = await seedingServer(3);
		await FavoriteServerModel.create({ serverId: server._id, userId: fan.id });
		const spy = spyOn(NotificationModel, "insertMany").mockImplementationOnce(
			() => Promise.reject(new Error("insert failed")) as never
		);
		try {
			await expect(runSeedingAlerts()).rejects.toThrow("insert failed");
		} finally {
			spy.mockRestore();
		}
		const row = await FavoriteServerModel.findOne({ userId: fan.id }).lean();
		expect(row?.lastAlertAt ?? null).toBeNull();
		const retry = await runSeedingAlerts();
		expect(retry.notified).toBe(1);
	});

	test("no alert when empty, full or locked", async () => {
		const user = await makeUser();
		const servers = await Promise.all([
			seedingServer(1, 0),
			seedingServer(12, 0),
			seedingServer(3, 0, { locked: true }),
		]);
		await FavoriteServerModel.insertMany(
			servers.map(({ server }) => ({ serverId: server._id, userId: user.id }))
		);
		const stats = await runSeedingAlerts();
		expect(stats).toEqual({ notified: 0, servers: 0 });
	});
});

/* ------------------------------ event reminders --------------------------- */

describe("event starting soon", () => {
	test("notifies yes/maybe RSVPs exactly once", async () => {
		const [yes, maybe, no] = [
			await makeUser(),
			await makeUser(),
			await makeUser(),
		];
		const event = await EventModel.create({
			startAt: new Date(Date.now() + 20 * 60_000),
			title: "Saxton Hale night",
		});
		await EventRegistrationModel.insertMany([
			{ eventId: event._id, response: "yes", userId: yes.id },
			{ eventId: event._id, response: "maybe", userId: maybe.id },
			{ eventId: event._id, response: "no", userId: no.id },
		]);
		const [a, b] = await Promise.all([
			runEventReminders(),
			runEventReminders(),
		]);
		expect(a.notified + b.notified).toBe(2);
		expect(await runEventReminders()).toEqual({ events: 0, notified: 0 });
		const notes = await NotificationModel.find({
			type: "event.starting_soon",
		}).lean();
		expect(notes.map((n) => String(n.recipientId)).sort()).toEqual(
			[yes.id, maybe.id].sort()
		);
		expect((notes[0]?.payload as { href?: string } | undefined)?.href).toBe(
			`/events/${String(event._id)}`
		);
	});
});
