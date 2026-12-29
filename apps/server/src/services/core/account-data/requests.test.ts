// Account deletion runs (the core-account-deletions job) against MongoDB: a
// run waits for its day, then deletes, anonymises and keeps rows per
// ./policy.ts and removes the account; the record keeps no id. A ban, a
// staff role or a blocker puts a due run off a day; a cancelled request never
// runs. Plus the wait floor, the policy modes and the export redaction.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { createHmac } from "node:crypto";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	AccountDeletionModel,
	AccountModel,
	BanModel,
	BlogPostModel,
	ConversationModel,
	EventModel,
	ForumThreadModel,
	LedgerEntryModel,
	MarketListingModel,
	mongoose,
	NotificationModel,
	PrivateMessageModel,
	ProfileModel,
	SessionModel,
	UserModel,
} = await import("@hype/db");
const { auth } = await import("../../../services");
const { ACCOUNT_DELETION_WAIT_DAYS } = await import(
	"@hype/contracts/account-data"
);
const { createProfileUser } = await import("../../../testing/session-users");
const {
	blockersOf,
	CANCELLED_KEEP_DAYS,
	cancelDeletion,
	HOLD_MS,
	requestDeletion,
	runAfterFrom,
	runDueDeletions,
} = await import("./requests");
const { exportFilter } = await import("./export-filter");
const { accountPlans, EXPORT_SKIP } = await import("./policy");
const { OTHER_PLAYER, redactDocument } = await import("./redact");

const DAY_MS = 86_400_000;
const SECRET = "test-deletion-record-secret-0123456789";
const oid = (id: string) => new mongoose.Types.ObjectId(id);

let seq = 0;
async function makeUser(role = "user") {
	seq += 1;
	const steamId = String(76_561_198_630_000_000n + BigInt(seq));
	const user = await createProfileUser(
		{ auth },
		{ name: `deleter-${seq}`, role, steamId }
	);
	return { ...user, role };
}
type User = Awaited<ReturnType<typeof makeUser>>;

const actor = (user: User) => ({
	steamId: user.steamId,
	userId: user.id,
});

interface Alert {
	kind: string;
}
function runCtx(now: Date, secret: string | null = SECRET) {
	const alerts: Alert[] = [];
	return {
		alerts,
		ctx: {
			alert: (kind: string) => {
				alerts.push({ kind });
				return Promise.resolve();
			},
			log: () => undefined,
			now,
			secret: secret ?? undefined,
		},
	};
}

const due = (requestedAt: Date) =>
	new Date(requestedAt.getTime() + (ACCOUNT_DELETION_WAIT_DAYS + 1) * DAY_MS);

beforeAll(async () => {
	await resetTestDatabase();
});

beforeEach(async () => {
	await AccountDeletionModel.deleteMany({});
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("wait", () => {
	test("the wait is 14 days and never shorter (decision 2)", () => {
		expect(ACCOUNT_DELETION_WAIT_DAYS).toBe(14);
		const now = new Date("2026-12-11T00:00:00Z");
		expect(runAfterFrom(now).toISOString()).toBe("2026-12-25T00:00:00.000Z");
		expect(() => runAfterFrom(now, 13)).toThrow();
	});
});

describe("run", () => {
	test("deletes, anonymises and keeps per the policy, then removes the account", async () => {
		const user = await makeUser();
		const other = await makeUser();
		const ctx = await auth.$context;
		await ctx.internalAdapter.createSession(user.id);
		await AccountModel.collection.insertOne({
			accountId: user.steamId,
			createdAt: new Date(),
			providerId: "steam",
			updatedAt: new Date(),
			userId: oid(user.id),
		});
		await NotificationModel.collection.insertMany([
			{ recipientId: oid(user.id), title: "mine", type: "t" },
			{ recipientId: oid(other.id), title: "theirs", type: "t" },
		]);
		await LedgerEntryModel.collection.insertOne({
			amount: 100,
			createdAt: new Date(),
			userId: oid(user.id),
		});
		const thread = await ForumThreadModel.collection.insertOne({
			authorId: oid(user.id),
			body: "a post",
			steamId: user.steamId,
			title: "a thread",
		});
		const post = await BlogPostModel.collection.insertOne({
			authorId: oid(other.id),
			authorSteamId: user.steamId,
			title: "a post naming the player",
		});

		const requestedAt = new Date();
		const pending = await requestDeletion(actor(user), requestedAt);

		// Not due yet: nothing happens.
		const early = runCtx(new Date(requestedAt.getTime() + 13 * DAY_MS));
		expect((await runDueDeletions(early.ctx)).done).toBe(0);
		expect(await UserModel.exists({ _id: user.id })).not.toBeNull();

		const run = runCtx(due(requestedAt));
		const outcome = await runDueDeletions(run.ctx);
		expect(outcome.done).toBe(1);
		expect(run.alerts).toEqual([]);

		// The account is gone.
		expect(await UserModel.exists({ _id: user.id })).toBeNull();
		expect(await ProfileModel.exists({ userId: user.id })).toBeNull();
		expect(
			await AccountModel.collection.countDocuments({ userId: oid(user.id) })
		).toBe(0);
		expect(
			await SessionModel.collection.countDocuments({
				userId: { $in: [oid(user.id), user.id] },
			})
		).toBe(0);

		// Deleted: their notifications, not the other player's.
		expect(
			await NotificationModel.collection.countDocuments({
				recipientId: oid(user.id),
			})
		).toBe(0);
		expect(
			await NotificationModel.collection.countDocuments({
				recipientId: oid(other.id),
			})
		).toBe(1);

		// Kept: the coin ledger.
		expect(
			await LedgerEntryModel.collection.countDocuments({
				userId: oid(user.id),
			})
		).toBe(1);

		// Anonymised: the thread stays without the SteamID; a post that names
		// them as the other party loses it too.
		const keptThread = await ForumThreadModel.collection.findOne({
			_id: thread.insertedId,
		});
		expect(keptThread?.title).toBe("a thread");
		expect(keptThread?.steamId ?? null).not.toBe(user.steamId);
		const keptPost = await BlogPostModel.collection.findOne({
			_id: post.insertedId,
		});
		expect(keptPost?.authorSteamId ?? null).not.toBe(user.steamId);

		// The record: no id or SteamID, a keyed hash, the counts, 5 years.
		const record = await AccountDeletionModel.findById(pending.id).lean();
		expect(record?.status).toBe("done");
		expect(record?.userId ?? null).toBeNull();
		expect(record?.steamId ?? null).toBeNull();
		expect(record?.accountHash).toBe(
			createHmac("sha256", SECRET).update(user.id).digest("hex")
		);
		// Two notifications: the one above and "deletion scheduled".
		expect(record?.deleted).toMatchObject({
			account: 1,
			notifications: 2,
			profiles: 1,
			user: 1,
		});
		expect(record?.anonymised).toMatchObject({ forum_threads: 1 });
		const keepYears =
			((record?.keepUntil?.getTime() ?? 0) - Date.now()) / (365 * DAY_MS);
		expect(keepYears).toBeGreaterThan(4.9);
		expect(keepYears).toBeLessThan(5.1);
	});

	test("without DELETION_RECORD_SECRET the record has no hash and staff are told", async () => {
		const user = await makeUser();
		const requestedAt = new Date();
		const pending = await requestDeletion(actor(user), requestedAt);
		const run = runCtx(due(requestedAt), null);
		expect((await runDueDeletions(run.ctx)).done).toBe(1);
		expect(run.alerts.map((a) => a.kind)).toEqual([
			"account-deletion-unhashed",
		]);
		const record = await AccountDeletionModel.findById(pending.id).lean();
		expect(record?.accountHash ?? null).toBeNull();
		expect(record?.userId ?? null).toBeNull();
	});

	test("a blocker that appeared after the request puts the run off a day", async () => {
		const user = await makeUser();
		const requestedAt = new Date();
		const pending = await requestDeletion(actor(user), requestedAt);
		await MarketListingModel.collection.insertOne({
			sellerId: oid(user.id),
			status: "active",
		});
		const now = due(requestedAt);
		const outcome = await runDueDeletions(runCtx(now).ctx);
		expect(outcome).toMatchObject({ done: 0, held: 1 });
		const row = await AccountDeletionModel.findById(pending.id).lean();
		expect(row?.status).toBe("pending");
		expect(row?.heldReason).toBe("blocked");
		expect(row?.runAfter.getTime()).toBe(now.getTime() + HOLD_MS);
		expect(await UserModel.exists({ _id: user.id })).not.toBeNull();
	});

	test("a ban after the request puts the run off", async () => {
		const user = await makeUser();
		const staff = await makeUser("admin");
		const requestedAt = new Date();
		const pending = await requestDeletion(actor(user), requestedAt);
		await BanModel.create({
			bannedById: staff.id,
			createdAt: requestedAt,
			expiresAt: new Date(requestedAt.getTime() + 60 * DAY_MS),
			lengthSeconds: 60 * 86_400,
			reason: "test ban",
			steamId: user.steamId,
			userId: user.id,
		});
		const outcome = await runDueDeletions(runCtx(due(requestedAt)).ctx);
		expect(outcome).toMatchObject({ done: 0, held: 1 });
		const row = await AccountDeletionModel.findById(pending.id).lean();
		expect(row?.heldReason).toBe("banned");
		expect(await UserModel.exists({ _id: user.id })).not.toBeNull();
	});

	test("staff cannot book one, whatever their session counts as", async () => {
		const user = await makeUser("mod");
		await expect(requestDeletion(actor(user))).rejects.toMatchObject({
			code: "ACCOUNT_BLOCKED",
		});
		expect(await blockersOf(user.id)).toMatchObject([{ code: "staff-role" }]);
		expect(await AccountDeletionModel.countDocuments({})).toBe(0);
	});

	test("a staff role given after the request puts the run off", async () => {
		const user = await makeUser();
		const requestedAt = new Date();
		const pending = await requestDeletion(actor(user), requestedAt);
		await UserModel.updateOne({ _id: user.id }, { $set: { role: "mod" } });
		const outcome = await runDueDeletions(runCtx(due(requestedAt)).ctx);
		expect(outcome).toMatchObject({ done: 0, held: 1 });
		const row = await AccountDeletionModel.findById(pending.id).lean();
		expect(row?.heldReason).toBe("staff");
	});

	test("a cancelled request never runs and is dropped after 30 days", async () => {
		const user = await makeUser();
		const requestedAt = new Date();
		const pending = await requestDeletion(actor(user), requestedAt);
		expect(await cancelDeletion(user.id, requestedAt)).toBe(true);
		expect(await cancelDeletion(user.id, requestedAt)).toBe(false);
		expect((await runDueDeletions(runCtx(due(requestedAt)).ctx)).done).toBe(0);
		expect(await UserModel.exists({ _id: user.id })).not.toBeNull();
		const row = await AccountDeletionModel.findById(pending.id).lean();
		expect(row?.status).toBe("cancelled");
		expect(row?.keepUntil.getTime()).toBe(
			requestedAt.getTime() + CANCELLED_KEEP_DAYS * DAY_MS
		);
	});

	test("requests over 25 days old and not done raise an alert", async () => {
		const user = await makeUser();
		const requestedAt = new Date();
		await requestDeletion(actor(user), requestedAt);
		await MarketListingModel.collection.insertOne({
			sellerId: oid(user.id),
			status: "active",
		});
		const run = runCtx(new Date(requestedAt.getTime() + 26 * DAY_MS));
		const outcome = await runDueDeletions(run.ctx);
		expect(outcome).toMatchObject({ held: 1, overdue: 1 });
		expect(run.alerts.map((a) => a.kind)).toEqual(["account-deletion-overdue"]);
	});
});

describe("co-hosted events", () => {
	test("a deletion takes the player off them and leaves the event", async () => {
		const user = await makeUser();
		const host = await makeUser();
		const event = await EventModel.create({
			coHostIds: [oid(user.id), oid(host.id)],
			hostId: host.id,
			startAt: new Date(),
			title: "Shared night",
		});
		const requestedAt = new Date();
		await requestDeletion(actor(user), requestedAt);
		expect((await runDueDeletions(runCtx(due(requestedAt)).ctx)).done).toBe(1);
		const row = await EventModel.findById(event._id).lean();
		expect((row?.coHostIds ?? []).map(String)).toEqual([host.id]);
		expect(String(row?.hostId)).toBe(host.id);
	});

	test("an export finds them and hides the other co-hosts", () => {
		const plan = accountPlans().find((p) => p.collection === "events");
		expect(plan?.partyIds).toContain("coHostIds");
		expect(plan?.userRefs).toContain("coHostIds");
	});
});

describe("private messages (#249)", () => {
	test("a deletion takes both sides of the player's conversations", async () => {
		const [user, other, third] = [
			await makeUser(),
			await makeUser(),
			await makeUser(),
		];
		const sides = (a: User, b: User) => [
			{ partnerId: oid(b.id), seq: 1, userId: oid(a.id) },
			{ partnerId: oid(a.id), seq: 1, userId: oid(b.id) },
		];
		const message = (from: User, to: User, text: string) => ({
			createdAt: new Date(),
			pair: [from.id, to.id].sort().join(":"),
			recipientId: oid(to.id),
			senderId: oid(from.id),
			seq: 1,
			text,
		});
		await ConversationModel.collection.insertMany([
			...sides(user, other),
			...sides(other, third),
		]);
		await PrivateMessageModel.collection.insertMany([
			message(user, other, "sent"),
			{ ...message(other, user, "received"), seq: 2 },
			message(other, third, "between two others"),
		]);
		const requestedAt = new Date();
		await requestDeletion(actor(user), requestedAt);
		expect((await runDueDeletions(runCtx(due(requestedAt)).ctx)).done).toBe(1);
		const left = await PrivateMessageModel.find({}).lean();
		expect(left.map((row) => row.text)).toEqual(["between two others"]);
		expect(await ConversationModel.countDocuments({})).toBe(2);
	});

	test("an export has what the player sent and got", () => {
		const plans = new Map(accountPlans().map((p) => [p.collection, p]));
		for (const name of ["social_messages", "social_conversations"]) {
			expect(plans.get(name)?.mode).toBe("delete");
			expect(EXPORT_SKIP.has(name)).toBe(false);
		}
		// The key of the conversation holds the other player's user id.
		expect(plans.get("social_messages")?.hidden).toContain("pair");
	});

	test("an export never reads the other player's side (#249)", () => {
		const userId = new mongoose.Types.ObjectId();
		const subject = { steamId: "76561198000000001", userId };
		const paths = (collection: string) => {
			const plan = accountPlans().find((p) => p.collection === collection);
			const filter = plan && exportFilter(plan, subject);
			return ((filter?.$or ?? []) as object[]).flatMap(Object.keys);
		};
		// Their side says when they read, a mention is in someone else's message.
		expect(paths("social_conversations")).toEqual(["userId"]);
		expect(paths("social_messages")).toEqual(["senderId", "recipientId"]);
	});
});

describe("policy", () => {
	test("payments, the coin ledger, bans and deletion records are kept", () => {
		const mode = new Map(accountPlans().map((p) => [p.collection, p.mode]));
		expect(mode.get("ledger_entries")).toBe("keep");
		expect(mode.get("bans")).toBe("keep");
		expect(mode.get("shadow_bans")).toBe("keep");
		expect(mode.get("welcome_boosts")).toBe("keep");
		expect(mode.get("anticheat_detections")).toBe("keep");
		expect(mode.get("account_deletions")).toBe("keep");
		expect(mode.get("notifications")).toBe("delete");
		expect(mode.get("forum_threads")).toBe("anonymise");
		expect(mode.get("user")).toBe("core");
	});

	test("the export leaves out its own bookkeeping", () => {
		expect(EXPORT_SKIP.has("account_exports")).toBe(true);
		expect(EXPORT_SKIP.has("account_deletions")).toBe(true);
	});

	test("the export never tells a player about a shadow ban (#261)", () => {
		expect(EXPORT_SKIP.has("shadow_bans")).toBe(true);
	});

	test("nor what the anti-cheat saw (#2911)", () => {
		expect(EXPORT_SKIP.has("anticheat_detections")).toBe(true);
	});
});

describe("redaction", () => {
	const me = new mongoose.Types.ObjectId();
	const them = new mongoose.Types.ObjectId();
	const ctx = {
		steamId: "76561198000000001",
		userId: me.toHexString(),
		userRefs: new Set(["members"]),
	};

	test("keeps the player's ids, replaces other players', drops secrets", () => {
		const createdAt = new Date("2026-12-01T10:00:00Z");
		const out = redactDocument(
			{
				__v: 3,
				_id: new mongoose.Types.ObjectId("0123456789abcdef01234567"),
				apiToken: "x",
				createdAt,
				members: [me, them],
				nested: { password: "p", sellerId: them.toHexString() },
				partnerSteamId: "76561198000000002",
				serverSeed: "s",
				steamId: "76561198000000001",
				userId: me,
			},
			ctx
		);
		expect(out).toEqual({
			_id: "0123456789abcdef01234567",
			createdAt: "2026-12-01T10:00:00.000Z",
			members: [me.toHexString(), OTHER_PLAYER],
			nested: { sellerId: OTHER_PLAYER },
			partnerSteamId: OTHER_PLAYER,
			steamId: "76561198000000001",
			userId: me.toHexString(),
		});
	});
});
