// The player's own item ledger does not wait on ITEMS_HISTORY_ENABLED: that
// switch holds the public look-up of any copy by serial (/api/items), while
// GET /api/commerce/ledger/items only ever lists the caller's own moves.
// With the flag unset: 200 with the caller's rows and a private counterpart
// masked, 401 signed out, and /api/items stays held off. The rest of the
// route: ./ledger-items.routes.test.ts.
import { describe, expect, test } from "bun:test";

import type { ItemLedgerRow } from "@hype/contracts/item-ledger";
import type { CursorPage } from "@hype/contracts/pagination";

import { setupTestDb, testDbUrl } from "../../services/commerce/test-helpers";

process.env.DATABASE_URL = testDbUrl("ledger-items-open");
process.env.JOBS_ENABLED = "false";
delete process.env.ITEMS_HISTORY_ENABLED;
const { call, json } = await import("./hub-test-app");
const { featureOn, heldOffBy } = await import("../../lib/feature-gate");
const { acceptOffer } = await import("../../services/market/trades");
const { actor, giveCopy, makePlayer, makeStoreItem, sendTrade } = await import(
	"../../services/inventory/history-test-helpers"
);

setupTestDb("ledger-items-open");

describe("GET /api/commerce/ledger/items with ITEMS_HISTORY_ENABLED unset", () => {
	test("own rows only, counterparts masked; 401 signed out", async () => {
		expect(featureOn("ITEMS_HISTORY_ENABLED")).toBe(false);
		expect(heldOffBy("/api/items/history/1")).toBe("ITEMS_HISTORY_ENABLED");

		const ann = await makePlayer("ann");
		const hidden = await makePlayer("hidden", { privateProfile: true });
		const other = await makePlayer("other");
		const hat = await makeStoreItem();
		const copy = await giveCopy(ann, hat._id);
		await giveCopy(other, hat._id);
		const offerId = await sendTrade(ann, hidden, [copy.id]);
		await acceptOffer(actor(hidden), offerId);

		const res = await call("GET", "/ledger/items", { as: ann.userId });
		expect(res.status).toBe(200);
		const body = await json<CursorPage<ItemLedgerRow>>(res);
		expect(body.items.map((r) => `${r.event} ${r.direction}`)).toEqual([
			"traded out",
			"created in",
		]);
		expect(body.items[0]?.to).toMatchObject({
			name: "A private player",
			private: true,
			steamId: null,
		});
		expect(body.items.every((r) => r.staff === null)).toBe(true);

		expect((await call("GET", "/ledger/items")).status).toBe(401);
	});
});
