// A deletion run and a player's own open transactions (./erasing.ts) against
// MongoDB: what was open when the run began is counted, what comes later is
// refused, and an account that only waits for its day works normally.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { setTimeout as sleep } from "node:timers/promises";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	AccountDeletionModel,
	MarketAuctionModel,
	mongoose,
	ProfileModel,
	UserModel,
} = await import("@hype/db");
const { withTransaction } = await import("@hype/db/lib/tx");
const { auth } = await import("../../../services");
const { ACCOUNT_DELETION_WAIT_DAYS } = await import(
	"@hype/contracts/account-data"
);
const { createProfileUser } = await import("../../../testing/session-users");
const { isBeingErased, settleOpenWrites } = await import("./erasing");
const { requestDeletion, runDueDeletions } = await import("./requests");

const DAY_MS = 86_400_000;

let seq = 0;
async function makeUser() {
	seq += 1;
	const steamId = String(76_561_198_640_000_000n + BigInt(seq));
	const user = await createProfileUser(
		{ auth },
		{ name: `erasing-${seq}`, role: "user", steamId }
	);
	return { ...user, _id: new mongoose.Types.ObjectId(user.id) };
}

const requestOf = (
	userId: InstanceType<typeof mongoose.Types.ObjectId>,
	fields: Record<string, unknown>
) =>
	AccountDeletionModel.create({
		keepUntil: new Date(Date.now() + 30 * DAY_MS),
		runAfter: new Date(),
		userId,
		...fields,
	});

beforeAll(async () => {
	await resetTestDatabase();
});

beforeEach(async () => {
	await AccountDeletionModel.deleteMany({});
	await MarketAuctionModel.collection.deleteMany({});
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("isBeingErased", () => {
	test("from the start of a run until the end, not while the request waits", async () => {
		const userId = new mongoose.Types.ObjectId();
		expect(await isBeingErased(userId)).toBe(false);
		const cases = [
			[{ status: "pending" }, false],
			[{ heldReason: "blocked", status: "pending" }, false],
			[{ noticeSavedAt: new Date(), status: "cancelled" }, false],
			[{ status: "running" }, true],
			[{ status: "failed" }, true],
			[{ heldReason: "error", status: "pending" }, true],
			[{ noticeSavedAt: new Date(), status: "pending" }, true],
		] as const;
		for (const [fields, erased] of cases) {
			// biome-ignore lint/performance/noAwaitInLoops: one state at a time
			await AccountDeletionModel.deleteMany({});
			await requestOf(userId, fields);
			expect([fields, await isBeingErased(String(userId))]).toEqual([
				fields,
				erased,
			]);
			expect(await isBeingErased(new mongoose.Types.ObjectId())).toBe(false);
		}
	});
});

describe("a run next to the player's own transactions", () => {
	test("a bid that was still open when the run began puts it off", async () => {
		const user = await makeUser();
		const requestedAt = new Date();
		await requestDeletion(
			{ steamId: user.steamId, userId: user.id },
			requestedAt
		);
		const run = () =>
			runDueDeletions({
				alert: () => Promise.resolve(),
				log: () => undefined,
				now: new Date(
					requestedAt.getTime() + (ACCOUNT_DELETION_WAIT_DAYS + 1) * DAY_MS
				),
				secret: "test-deletion-record-secret-0123456789",
			});
		let started: ReturnType<typeof run> | undefined;
		await withTransaction(async (session) => {
			await ProfileModel.updateOne(
				{ userId: user._id },
				{ $inc: { listingWrites: 1 } },
				{ session }
			);
			await MarketAuctionModel.collection.insertOne(
				{ leaderId: user._id, status: "active" },
				{ session }
			);
			started ??= run();
			// Long enough for the run to come to its count.
			await sleep(500);
		});
		expect(await started).toMatchObject({ done: 0, held: 1 });
		expect(await UserModel.exists({ _id: user._id })).not.toBeNull();
		// Put off, so the player can go on.
		expect(await isBeingErased(user._id)).toBe(false);
	});

	test("a transaction from before the run starts again and sees it", async () => {
		const user = await makeUser();
		let tries = 0;
		const erased = await withTransaction(async (session) => {
			tries += 1;
			const seen = await isBeingErased(user._id, session);
			if (tries === 1) {
				await requestOf(user._id, { status: "running" });
				await settleOpenWrites(user._id);
			}
			await ProfileModel.updateOne(
				{ userId: user._id },
				{ $inc: { listingWrites: 1 } },
				{ session }
			);
			return seen;
		});
		expect(tries).toBe(2);
		expect(erased).toBe(true);
	});
});
