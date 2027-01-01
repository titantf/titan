/// <reference types="bun" />
// An appeal answered on the player's page also leaves the list and the menu.
import { expect, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";

import { STAFF_QUEUES_KEY } from "@/components/admin/admin-sidebar";

import { refreshTradeBans, TRADE_BANS_KEY } from "./trade-ban-refresh";

const USER_ID = "65f000000000000000000001";

test("the player's page, the lists and the menu counts are read again", async () => {
	const client = new QueryClient();
	const keys = [
		[...TRADE_BANS_KEY, "appeals"],
		[...STAFF_QUEUES_KEY],
		["admin", "user", USER_ID, "trade-bans"],
	];
	for (const key of keys) {
		client.setQueryData(key, {});
	}
	await refreshTradeBans(client, USER_ID);
	expect(keys.map((key) => client.getQueryState(key)?.isInvalidated)).toEqual([
		true,
		true,
		true,
	]);
});
