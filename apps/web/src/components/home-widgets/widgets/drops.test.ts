/// <reference types="bun" />
// A home page left open kept the four drops it was opened with.
import { expect, test } from "bun:test";
import type { DropsPage } from "@hype/contracts/item-history";
import { QueryClient } from "@tanstack/react-query";

import { recentDropsRead } from "./drops";

test("an open home page asks for the newest drops again every minute", () => {
	for (const player of [null, "76561198000000001"]) {
		const { queryKey, refetchInterval } = recentDropsRead(player);
		const client = new QueryClient();
		client.setQueryData<DropsPage>(queryKey, { items: [], nextCursor: null });
		const query = client.getQueryCache().find<DropsPage>({ queryKey });
		expect(query && refetchInterval(query)).toBe(60_000);
		client.clear();
	}
});
