// The caller's own backpack over HTTP (GET /api/tf2/trading/backpack): the
// session's linked Steam account only, signed in, with a Steam account.
import { describe, expect, test } from "bun:test";
import type { Inventory } from "@hype/contracts/tf2-trading/items";
import { inventorySchema } from "@hype/contracts/tf2-trading/items";

import {
	board,
	call,
	expectError,
	expectShape,
	keyItem,
	makeUser,
	makeUserWithoutSteam,
	nextAssetId,
	ok,
	registerOutpostSuite,
	scattergun,
} from "./testing/kit";

registerOutpostSuite();

describe("GET /backpack", () => {
	test("the caller's own items, tradable or not, exact shape", async () => {
		const trader = await makeUser();
		const gun = scattergun(nextAssetId(), { tradable: false });
		const key = keyItem(nextAssetId());
		board.setBackpack(trader.steamId, [gun, key]);

		const res = await call("GET", "/backpack", trader);
		const body = expectShape(inventorySchema, await ok<Inventory>(res));
		expect(body.steamId).toBe(trader.steamId);
		expect(body.items).toEqual([gun, key]);
		expect(body.totalAssets).toBe(2);
		expect(body.stale).toBe(false);
	});

	test("another trader's items never show", async () => {
		const trader = await makeUser();
		const other = await makeUser();
		board.setBackpack(other.steamId, [keyItem(nextAssetId())]);
		board.setBackpack(trader.steamId, []);

		const body = await ok<Inventory>(await call("GET", "/backpack", trader));
		expect(body.steamId).toBe(trader.steamId);
		expect(body.items).toEqual([]);
	});

	test("refresh=true is accepted; an unknown query key is not", async () => {
		const trader = await makeUser();
		board.setBackpack(trader.steamId, []);
		await ok(await call("GET", "/backpack?refresh=true", trader));
		await expectError(
			await call("GET", "/backpack?steamId=76561197960287930", trader),
			400,
			"VALIDATION_ERROR"
		);
	});

	test("401 signed out, 403 without a linked Steam account", async () => {
		await expectError(await call("GET", "/backpack"), 401, "UNAUTHORIZED");
		await expectError(
			await call("GET", "/backpack", await makeUserWithoutSteam()),
			403,
			"STEAM_ACCOUNT_REQUIRED"
		);
	});
});
