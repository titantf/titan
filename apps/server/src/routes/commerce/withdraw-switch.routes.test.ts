// The staff off switch for metal withdrawals (feature flag
// `exchangeWithdrawals`, /admin/flags): on by default, admin+ only to flip,
// logged, and while off the API refuses new withdrawals (403
// WITHDRAWALS_PAUSED) but keeps placed orders listed and lets staff finish
// them.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";

const {
	ExchangeOrderModel,
	FeatureFlagModel,
	IdempotencyRecordModel,
	LedgerEntryModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	ServerLogModel,
	StockModel,
	UserModel,
} = await import("@hype/db");
const { routeHarness } = await import("../../testing/route-harness");
const { createTestClient } = await import("../../testing/test-client");
const { clearFlagsCache } = await import("../../services/core/flags");

const { app, makeUser, origin } = await routeHarness();
const call = createTestClient(app, { origin });

type Player = Awaited<ReturnType<typeof makeUser>>;
let player: Player;
let mod: Player;
let admin: Player;
let placed = "";

const FLAG = "/api/admin/flags/exchangeWithdrawals";
const withdraw = (user: Player) =>
	call("POST", "/api/commerce/exchange/withdraw", {
		body: { refined: 1 },
		user,
	});
const gemsOf = async (user: Player) =>
	(
		await ProfileModel.findOne({
			userId: new mongoose.Types.ObjectId(user.id),
		}).lean()
	)?.gems;
const errorCode = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[
			UserModel,
			ProfileModel,
			IdempotencyRecordModel,
			FeatureFlagModel,
			ServerLogModel,
			ExchangeOrderModel,
			StockModel,
			LedgerEntryModel,
			NotificationModel,
		].map((m) => m.init())
	);
	player = await makeUser("withdraw-player");
	mod = await makeUser("withdraw-mod", "mod");
	admin = await makeUser("withdraw-admin", "admin");
	await ProfileModel.updateOne(
		{ userId: new mongoose.Types.ObjectId(player.id) },
		{
			$set: {
				gems: 10_000,
				tradeUrl:
					"https://steamcommunity.com/tradeoffer/new/?partner=1&token=abc",
			},
		}
	);
	await StockModel.create({ priceCents: 5, quantity: 10, type: "refined" });
	clearFlagsCache();
}, 60_000);

afterAll(async () => {
	clearFlagsCache();
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("metal withdrawal switch", () => {
	test("on by default: a player withdraws and the order is pending", async () => {
		const flags = (await (await call("GET", "/api/core/flags")).json()) as {
			exchangeWithdrawals: boolean;
		};
		expect(flags.exchangeWithdrawals).toBe(true);
		const res = await withdraw(player);
		expect(res.status).toBe(200);
		const { order } = (await res.json()) as {
			order: { id: string; status: string };
		};
		expect(order.status).toBe("pending");
		placed = order.id;
		expect(await gemsOf(player)).toBe(9000);
	});

	test("only admins switch it: signed out 401, players and moderators 403", async () => {
		expect((await call("PUT", FLAG, { body: { enabled: false } })).status).toBe(
			401
		);
		for (const user of [player, mod]) {
			// biome-ignore lint/performance/noAwaitInLoops: two callers, one request each
			const res = await call("PUT", FLAG, { body: { enabled: false }, user });
			expect(res.status).toBe(403);
		}
		expect(
			await FeatureFlagModel.countDocuments({ key: "exchangeWithdrawals" })
		).toBe(0);
		expect((await withdraw(player)).status).toBe(200);
		expect(await gemsOf(player)).toBe(8000);
	});

	test("off: new withdrawals 403 WITHDRAWALS_PAUSED, nothing taken, change logged", async () => {
		const res = await call("PUT", FLAG, {
			body: { enabled: false },
			user: admin,
		});
		expect(res.status).toBe(200);
		const logs = await ServerLogModel.find({ actorId: admin.id }).lean();
		expect(logs.map((l) => l.message).join("\n")).toContain(
			"turned the exchangeWithdrawals feature flag off"
		);

		const refused = await withdraw(player);
		expect(refused.status).toBe(403);
		expect(await errorCode(refused)).toBe("WITHDRAWALS_PAUSED");
		expect(await gemsOf(player)).toBe(8000);
		expect(
			(await StockModel.findOne({ type: "refined" }).lean())?.quantity
		).toBe(8);
		expect(
			await ExchangeOrderModel.countDocuments({ type: "Withdraw Gems" })
		).toBe(2);
	});

	test("off: placed orders stay listed and staff still deliver and refund them", async () => {
		const pending = (await (
			await call("GET", "/api/commerce/exchange/orders?view=pending", {
				user: player,
			})
		).json()) as { items: { id: string; status: string }[] };
		expect(pending.items.map((o) => o.id)).toContain(placed);

		const delivered = await call("POST", "/api/commerce/admin/orders/deliver", {
			body: { orderId: placed },
			user: admin,
		});
		expect(delivered.status).toBe(200);
		expect(((await delivered.json()) as { updated: number }).updated).toBe(1);
		expect((await ExchangeOrderModel.findById(placed).lean())?.status).toBe(
			"delivered"
		);

		const refunded = await call("POST", "/api/commerce/admin/orders/refund", {
			body: { userId: player.id },
			user: admin,
		});
		expect(refunded.status).toBe(200);
		expect(await gemsOf(player)).toBe(9000);
	});

	test("on again: withdrawals open", async () => {
		const res = await call("PUT", FLAG, {
			body: { enabled: true },
			user: admin,
		});
		expect(res.status).toBe(200);
		expect((await withdraw(player)).status).toBe(200);
		expect(await gemsOf(player)).toBe(8000);
	});
});
