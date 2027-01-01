// What refuses a move to another Steam account (./blockers.ts): an open order
// stops a deletion too (#6529), and staff read each one once.
import { afterAll, beforeAll, expect, test } from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { ExchangeOrderModel, KeyPaymentOrderModel, mongoose } = await import(
	"@hype/db"
);
const { auth } = await import("../../../services");
const { createProfileUser } = await import("../../../testing/session-users");
const { openBlockers } = await import("./blockers");

beforeAll(async () => {
	await resetTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

test("open orders at the Bank and with the trade bot are each named once", async () => {
	const steamId = "76561198631000001";
	const user = await createProfileUser(
		{ auth },
		{ name: "mover", role: "user", steamId }
	);
	const userId = new mongoose.Types.ObjectId(user.id);
	const open = () => openBlockers({ role: "user", steamId, userId }, "from");
	expect(await open()).toEqual([]);

	await ExchangeOrderModel.collection.insertOne({
		status: "pending",
		type: "Withdraw Gems",
		userId,
	});
	await KeyPaymentOrderModel.collection.insertOne({
		code: "TITAN-MOVE-0001",
		open: true,
		status: "pending",
		steamId,
		userId,
	});
	expect(await open()).toEqual([
		{ code: "exchange-orders", count: 1, side: "from" },
		{ code: "key-orders", count: 1, side: "from" },
	]);
});

test("an open trade of the same Steam account under another user counts", async () => {
	const steamId = "76561198631000002";
	const user = await createProfileUser(
		{ auth },
		{ name: "taker", role: "user", steamId }
	);
	await KeyPaymentOrderModel.collection.insertOne({
		code: "TITAN-MOVE-0002",
		open: true,
		status: "pending",
		steamId,
		userId: new mongoose.Types.ObjectId(),
	});
	expect(
		await openBlockers(
			{
				role: "user",
				steamId,
				userId: new mongoose.Types.ObjectId(user.id),
			},
			"to"
		)
	).toEqual([{ code: "key-orders", count: 1, side: "to" }]);
});
