// Fault injection against the real API (r4 chaos findings): MongoDB
// `failCommand` fail points make a commit lose its acknowledgement, the
// idempotency settle fail, a profile read fail mid-webhook and reads drop
// their connection. Clients retry with the SAME Idempotency-Key, like the web
// "Try again" and native's automatic mutation retry.
//
// Needs a replica set started with `--setParameter enableTestCommands=1`.
// `bun run test:chaos` starts a private one; CI runs the "Chaos" job. On a
// server without test commands (the shared dev replica set) the suite skips,
// unless HYPE_REQUIRE_FAILPOINTS=1 (CI), where that is a failure.
//
// Fail points are global to the mongod, so every one is scoped to this
// process's appName (and a namespace where it matters).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac, randomUUID } from "node:crypto";

import { MongoClient } from "mongodb";

import { testDatabaseName } from "../testing/db";
import { ownTradeUrl } from "../testing/trade-url";

const BASE =
	process.env.CHAOS_DATABASE_URL ?? "mongodb://127.0.0.1:27017/?replicaSet=rs0";
const APP = `hype-chaos-${process.pid}`;
const DB_NAME = testDatabaseName("chaos");
const dbUrl = new URL(BASE);
dbUrl.pathname = `/${DB_NAME}`;
dbUrl.searchParams.set("appName", APP);

const faults = new MongoClient(BASE, {
	appName: "hype-chaos-faults",
	serverSelectionTimeoutMS: 5000,
});

async function failPointsAvailable(): Promise<boolean> {
	try {
		await faults.connect();
		await faults
			.db("admin")
			.command({ configureFailPoint: "failCommand", mode: "off" });
		return true;
	} catch {
		return false;
	}
}

const available = await failPointsAvailable();
if (!available) {
	await faults.close().catch(() => undefined);
	if (process.env.HYPE_REQUIRE_FAILPOINTS === "1") {
		throw new Error(
			`failCommand is not available on ${BASE}: start mongod with --setParameter enableTestCommands=1 (bun run test:chaos does)`
		);
	}
	console.warn(
		"chaos: failCommand unavailable (no enableTestCommands) — skipping; run `bun run test:chaos`"
	);
}

type FailPointMode = "alwaysOn" | { skip: number } | { times: number };

function failPoint(data: Record<string, unknown>, mode: FailPointMode) {
	return faults.db("admin").command({
		configureFailPoint: "failCommand",
		data: { appName: APP, ...data },
		mode,
	});
}
const clearFailPoint = () =>
	faults
		.db("admin")
		.command({ configureFailPoint: "failCommand", mode: "off" });

/** The commit applies, but its majority acknowledgement never arrives. */
const LOST_COMMIT_ACK = {
	failCommands: ["commitTransaction"],
	writeConcernError: {
		code: 64,
		codeName: "WriteConcernFailed",
		errInfo: { wtimeout: true },
		errmsg: "chaos: replication ack timed out",
	},
};

async function setup() {
	process.env.DATABASE_URL = dbUrl.toString();
	process.env.JOBS_ENABLED = "false";
	const db = await import("@hype/db");
	await db.mongoose.connect(dbUrl.toString(), { appName: APP });
	const { setDefaultCommitBudget } = await import("@hype/db/lib/tx");
	const { createApp } = await import("../app");
	const { auth } = await import("../services");
	const { ENV } = await import("../env.server");
	const { handleOrderPaid } = await import("../services/commerce/polar");
	const { startCheckout } = await import("../services/commerce/checkout");
	const { polarOrder } = await import("../services/commerce/test-helpers");
	return {
		app: createApp(),
		auth,
		db,
		ENV,
		handleOrderPaid,
		polarOrder,
		setDefaultCommitBudget,
		startCheckout,
	};
}

// Top-level: bun's describe callbacks are synchronous.
const ctx = available ? await setup() : null;

describe.skipIf(!ctx)("chaos: fault injection", () => {
	if (!ctx) {
		return;
	}
	const {
		app,
		auth,
		db,
		ENV,
		handleOrderPaid,
		polarOrder,
		setDefaultCommitBudget,
		startCheckout,
	} = ctx;
	const { mongoose } = db;
	const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;
	let restoreBudget: () => void = () => undefined;

	beforeAll(async () => {
		await mongoose.connection.dropDatabase();
		await Promise.all(
			Object.values(mongoose.models).map((m) => m.createCollection())
		);
		// autoIndex is off under NODE_ENV=test (src/test-setup.ts): build the
		// unique indexes the idempotency layer and the economy rely on.
		await Promise.all(
			Object.values(mongoose.models).map((m) => m.createIndexes())
		);
		// Give up on an unknown commit after 0.5 s instead of 12 s.
		restoreBudget = setDefaultCommitBudget(500);
	}, 120_000);

	afterAll(async () => {
		restoreBudget();
		await clearFailPoint().catch(() => undefined);
		await faults.close();
		await mongoose.connection.dropDatabase();
		await mongoose.disconnect();
	}, 60_000);

	interface TestUser {
		cookie: string;
		id: string;
		steamId: string;
	}
	let seq = 0;
	async function makeUser(
		role: "root" | "user",
		balances: { credits?: number } = {}
	): Promise<TestUser> {
		seq += 1;
		const steamId = String(76_561_198_300_000_000n + BigInt(seq));
		const authCtx = await auth.$context;
		const user = await authCtx.internalAdapter.createUser(
			{
				email: `${steamId}@steam.invalid`,
				emailVerified: false,
				name: `chaos-${seq}`,
				role,
			},
			{ method: "admin" }
		);
		await db.UserModel.updateOne(
			{ _id: user.id },
			{ $set: { createdAt: new Date("2020-01-01"), steamId } }
		);
		await db.ProfileModel.create({
			credits: balances.credits ?? 0,
			name: `chaos-${seq}`,
			steamId,
			tradeUrl: ownTradeUrl(steamId),
			userId: user.id,
		});
		const session = await authCtx.internalAdapter.createSession(user.id);
		const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
			.update(session.token)
			.digest("base64");
		return {
			cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
			id: user.id,
			steamId,
		};
	}

	async function call(
		method: string,
		path: string,
		user: TestUser,
		{ body, key }: { body?: unknown; key?: string } = {}
	) {
		const headers: Record<string, string> = {
			cookie: user.cookie,
			origin: ORIGIN,
		};
		if (method !== "GET") {
			headers["idempotency-key"] = key ?? randomUUID();
		}
		if (body !== undefined) {
			headers["content-type"] = "application/json";
		}
		const res = await app.request(path, {
			body: body === undefined ? undefined : JSON.stringify(body),
			headers,
			method,
		});
		const json = (await res.json().catch(() => null)) as {
			error?: { code: string };
		} | null;
		return {
			code: json?.error?.code,
			json,
			res,
			status: res.status,
		};
	}

	const credits = async (userId: string) =>
		(await db.ProfileModel.findOne({ userId }).lean())?.credits ?? 0;

	test("chaos-01: admin credit whose commit ack is lost → 503 OUTCOME_UNKNOWN; same-key retry never credits twice", async () => {
		const root = await makeUser("root");
		const target = await makeUser("user");
		const key = randomUUID();
		const body = { amountCents: 100, steamId: target.steamId };
		await failPoint(LOST_COMMIT_ACK, "alwaysOn");
		let first: Awaited<ReturnType<typeof call>>;
		try {
			first = await call("POST", "/api/commerce/admin/credits", root, {
				body,
				key,
			});
		} finally {
			await clearFailPoint();
		}
		expect(first.status).toBe(503);
		expect(first.code).toBe("OUTCOME_UNKNOWN");
		expect(first.res.headers.get("retry-after")).toBe("2");

		const retry = await call("POST", "/api/commerce/admin/credits", root, {
			body,
			key,
		});
		expect(retry.status).toBe(409);
		expect(retry.code).toBe("IDEMPOTENT_REPLAY_UNAVAILABLE");
		expect(await credits(target.id)).toBe(100);
		expect(
			await db.LedgerEntryModel.countDocuments({
				reason: "exchange.staff-credits",
				userId: target.id,
			})
		).toBe(1);
		expect(
			await db.ExchangeOrderModel.countDocuments({ userId: target.id })
		).toBe(1);
	}, 60_000);

	test("chaos-01: a market buy whose commit ack is lost is never reported as SOLD to its buyer", async () => {
		const seller = await makeUser("user");
		const buyer = await makeUser("user", { credits: 1000 });
		const item = await db.StoreItemModel.create({
			name: "Chaos Hat",
			price: 100,
			quality: "Rare",
			type: "Consumable",
		});
		const inv = await db.InventoryItemModel.create({
			itemId: item._id,
			steamId: seller.steamId,
			userId: seller.id,
		});
		const listed = await call("POST", "/api/market/listings", seller, {
			body: { inventoryItemId: String(inv._id), price: 1 },
		});
		expect(listed.status).toBeLessThan(300);
		const listingId = (listed.json as unknown as { id: string }).id;
		const key = randomUUID();
		await failPoint(LOST_COMMIT_ACK, "alwaysOn");
		let first: Awaited<ReturnType<typeof call>>;
		try {
			first = await call(
				"POST",
				`/api/market/listings/${listingId}/buy`,
				buyer,
				{
					key,
				}
			);
		} finally {
			await clearFailPoint();
		}
		expect(first.status).toBe(503);
		expect(first.code).toBe("OUTCOME_UNKNOWN");
		const retry = await call(
			"POST",
			`/api/market/listings/${listingId}/buy`,
			buyer,
			{ key }
		);
		expect(retry.code).toBe("IDEMPOTENT_REPLAY_UNAVAILABLE");
		// A fresh attempt (user taps Buy again) sees its own purchase.
		const fresh = await call(
			"POST",
			`/api/market/listings/${listingId}/buy`,
			buyer
		);
		expect(fresh.status).toBe(200);
		expect(await credits(buyer.id)).toBe(900);
		expect(await credits(seller.id)).toBe(100);
	}, 60_000);

	test("chaos-02: storing the response fails after the commit → 200, then IN_PROGRESS, then never a second credit", async () => {
		const root = await makeUser("root");
		const target = await makeUser("user");
		const key = randomUUID();
		const body = { amountCents: 100, steamId: target.steamId };
		// Skip the in-transaction "committed" marker, fail every settle write
		// (MaxTimeMSExpired: not a topology change, so the driver fails fast).
		await failPoint(
			{
				errorCode: 50,
				failCommands: ["update"],
				namespace: `${DB_NAME}.idempotency_records`,
			},
			{ skip: 1 }
		);
		let first: Awaited<ReturnType<typeof call>>;
		try {
			first = await call("POST", "/api/commerce/admin/credits", root, {
				body,
				key,
			});
		} finally {
			await clearFailPoint();
		}
		expect(first.status).toBe(200);
		expect(
			(await db.IdempotencyRecordModel.findOne({ key }).lean())?.state
		).toBe("committed");
		const early = await call("POST", "/api/commerce/admin/credits", root, {
			body,
			key,
		});
		expect(early.code).toBe("IN_PROGRESS");
		// The lease runs out (crash/restart case): still never re-run.
		await db.IdempotencyRecordModel.updateOne(
			{ key },
			{ $set: { lockedUntil: new Date(Date.now() - 1000) } }
		);
		const late = await call("POST", "/api/commerce/admin/credits", root, {
			body,
			key,
		});
		expect(late.code).toBe("IDEMPOTENT_REPLAY_UNAVAILABLE");
		expect(await credits(target.id)).toBe(100);
		expect(
			await db.LedgerEntryModel.countDocuments({
				reason: "exchange.staff-credits",
				userId: target.id,
			})
		).toBe(1);
	}, 60_000);

	test("chaos-03: a transient profile read during Polar order.paid never fails the paid order", async () => {
		const buyer = await makeUser("user");
		const friend = await makeUser("user");
		const ids = { giftcard: "prod_gc" };
		await startCheckout(
			{ recipientId: friend.id, slug: "giftcard", userId: buyer.id },
			ids,
			() => Promise.resolve({ id: `co_${randomUUID()}`, url: "https://x" })
		);
		const order = polarOrder(new mongoose.Types.ObjectId(buyer.id), {
			netAmount: 500,
			productId: "prod_gc",
		});
		await failPoint(
			{
				errorCode: 91,
				failCommands: ["find"],
				namespace: `${DB_NAME}.profiles`,
			},
			{ times: 1 }
		);
		let deliveries = 0;
		try {
			while (deliveries < 3) {
				deliveries += 1;
				// biome-ignore lint/performance/noAwaitInLoops: Polar redelivers one at a time
				const ok = await handleOrderPaid(order, ids).then(
					() => true,
					() => false
				);
				const payment = await db.PaymentOrderModel.findOne({
					polarOrderId: order.id,
				}).lean();
				expect(payment?.status ?? "none").not.toBe("failed");
				if (ok) {
					break;
				}
			}
		} finally {
			await clearFailPoint();
		}
		const payment = await db.PaymentOrderModel.findOne({
			polarOrderId: order.id,
		}).lean();
		expect(payment?.status).toBe("fulfilled");
		expect(
			await db.CouponModel.countDocuments({ paymentOrderId: payment?._id })
		).toBe(1);
	}, 60_000);

	test("chaos-05: a dropped connection or ShutdownInProgress on a read → 503 DATABASE_UNAVAILABLE + Retry-After", async () => {
		const viewer = await makeUser("user");
		for (const data of [{ closeConnection: true }, { errorCode: 91 }] as Record<
			string,
			unknown
		>[]) {
			// biome-ignore lint/performance/noAwaitInLoops: one fault at a time
			await failPoint(
				{
					...data,
					failCommands: ["find", "aggregate"],
					namespace: `${DB_NAME}.market_listings`,
				},
				{ times: 2 }
			);
			let res: Awaited<ReturnType<typeof call>>;
			try {
				res = await call("GET", "/api/market/listings/mine", viewer);
			} finally {
				await clearFailPoint();
			}
			expect(res.status).toBe(503);
			expect(res.code).toBe("DATABASE_UNAVAILABLE");
			expect(res.res.headers.get("retry-after")).toBe("1");
		}
	}, 60_000);
});
