// A deletion whose run was put off or failed part-way: the put-off runs do not
// use up the tries of one that failed, and a request can be cancelled until a
// run began to erase, not after. Rows from before `noticeSavedAt` say that
// with the reason of the failed run.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";
import type { CollectionPlan } from "./policy";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { AccountDeletionModel, MarketListingModel, mongoose, UserModel } =
	await import("@hype/db");
const { auth } = await import("../../../services");
const { createProfileUser } = await import("../../../testing/session-users");
const {
	cancelDeletion,
	HOLD_MS,
	MAX_ATTEMPTS,
	pendingDeletionOf,
	RETRY_MS,
	requestDeletion,
	runDueDeletions,
} = await import("./requests");
const { accountPlans } = await import("./policy");

const DAY_MS = 86_400_000;
const oid = (id: string) => new mongoose.Types.ObjectId(id);

let seq = 0;
/** A player whose deletion is due at `at`. */
async function dueDeletion() {
	seq += 1;
	const user = await createProfileUser(
		{ auth },
		{
			name: `retrier-${seq}`,
			role: "user",
			steamId: String(76_561_198_650_000_000n + BigInt(seq)),
		}
	);
	const requestedAt = new Date();
	const { id } = await requestDeletion(
		{ steamId: user.steamId, userId: user.id },
		requestedAt
	);
	return { at: requestedAt.getTime() + 15 * DAY_MS, id, userId: user.id };
}

/** Run the job at `at`; with `broken`, one collection cannot be cleared. */
const runAt = (at: number, broken = false) =>
	runDueDeletions({
		alert: () => Promise.resolve(),
		log: () => undefined,
		now: new Date(at),
		plans: broken
			? accountPlans().map((plan) =>
					plan.collection === "notifications"
						? { ...plan, model: null as unknown as CollectionPlan["model"] }
						: plan
				)
			: undefined,
		secret: "test-deletion-record-secret-0123456789",
	});

const block = (userId: string) =>
	MarketListingModel.collection.insertOne({
		sellerId: oid(userId),
		status: "active",
	});

const unblock = (userId: string) =>
	MarketListingModel.collection.deleteMany({ sellerId: oid(userId) });

const rowOf = (id: string) => AccountDeletionModel.findById(id).lean();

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

describe("tries", () => {
	test("put-off runs do not use up the tries of a run that failed", async () => {
		const { at, id, userId } = await dueDeletion();
		await block(userId);
		let now = at;
		for (let day = 0; day <= MAX_ATTEMPTS; day += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one day after the other
			expect(await runAt(now)).toMatchObject({ held: 1 });
			now += HOLD_MS;
		}
		await unblock(userId);

		expect(await runAt(now, true)).toMatchObject({ failed: 0, retry: 1 });
		expect(await rowOf(id)).toMatchObject({
			attempts: 1,
			failed: ["notifications", "notifications (other party)"],
			heldReason: "error",
			status: "pending",
		});

		expect(await runAt(now + RETRY_MS)).toMatchObject({ done: 1 });
		expect(await UserModel.exists({ _id: userId })).toBeNull();
	});

	test("an older row that counted its put-off runs gets every try too", async () => {
		const { at, id } = await dueDeletion();
		await AccountDeletionModel.updateOne(
			{ _id: id },
			{ $set: { attempts: 9, heldReason: "blocked" } }
		);
		expect(await runAt(at, true)).toMatchObject({ failed: 0, retry: 1 });
		expect((await rowOf(id))?.attempts).toBe(1);
	});

	test("a run that fails every time still stops after the last try", async () => {
		const { at, id } = await dueDeletion();
		let now = at;
		for (let run = 1; run < MAX_ATTEMPTS; run += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one run after the other
			expect(await runAt(now, true)).toMatchObject({ retry: 1 });
			now += RETRY_MS;
		}
		expect(await runAt(now, true)).toMatchObject({ failed: 1, retry: 0 });
		expect(await rowOf(id)).toMatchObject({
			attempts: MAX_ATTEMPTS,
			status: "failed",
		});
	});
});

describe("cancelling", () => {
	test("a run that was only put off can still be cancelled", async () => {
		const { at, id, userId } = await dueDeletion();
		await block(userId);
		expect(await runAt(at)).toMatchObject({ held: 1 });
		expect((await pendingDeletionOf(userId))?.started).toBe(false);
		expect(await cancelDeletion(userId)).toBe(true);
		expect((await rowOf(id))?.status).toBe("cancelled");
	});

	test("one that began to erase cannot, also when put off after that", async () => {
		const { at, id, userId } = await dueDeletion();
		expect(await runAt(at, true)).toMatchObject({ retry: 1 });
		expect((await pendingDeletionOf(userId))?.started).toBe(true);
		expect(await cancelDeletion(userId)).toBe(false);

		await block(userId);
		expect(await runAt(at + RETRY_MS)).toMatchObject({ held: 1 });
		expect((await rowOf(id))?.heldReason).toBe("blocked");
		expect((await pendingDeletionOf(userId))?.started).toBe(true);
		expect(await cancelDeletion(userId)).toBe(false);

		await unblock(userId);
		expect(await runAt(at + RETRY_MS + HOLD_MS)).toMatchObject({ done: 1 });
	});

	test("an older row that failed part-way cannot either", async () => {
		const { id, userId } = await dueDeletion();
		await AccountDeletionModel.collection.updateOne(
			{ _id: oid(id) },
			{ $set: { heldReason: "error" }, $unset: { noticeSavedAt: "" } }
		);
		expect((await pendingDeletionOf(userId))?.started).toBe(true);
		expect(await cancelDeletion(userId)).toBe(false);
		expect((await rowOf(id))?.status).toBe("pending");
	});
});
