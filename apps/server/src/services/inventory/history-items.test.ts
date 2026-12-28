// The item of a history page and of the drops keeps the colours of its name.
// Runs against the shared test replica set (src/testing/db.ts).
import { expect, test } from "bun:test";

import { historyCopy, loadHistoryItems } from "./history-items";
import { makeStoreItem, setupHistoryDb } from "./history-test-helpers";

setupHistoryDb();

const TAG = { name: "Name Tag: #ff0000Sun#0000ffset", type: "Name Tag" };

async function historyItemOf(fields: { name: string; type?: string }) {
	const { _id } = await makeStoreItem(fields);
	const item = (await loadHistoryItems([_id])).get(String(_id));
	if (!item) {
		throw new Error("item missing");
	}
	return item;
}

test("a name with colour codes comes with them, and plain for reading", async () => {
	const item = await historyItemOf(TAG);
	expect(item.colouredName).toContain("#ff0000Sun#0000ffset");
	expect(item.name).toContain("Sunset");
	expect(item.name).not.toContain("#");
});

test("a name without codes has no second name", async () => {
	const item = await historyItemOf({ name: "History Hat" });
	expect("colouredName" in item).toBe(false);
});

test("a present somebody else wrapped does not give the name away", async () => {
	const item = await historyItemOf(TAG);
	const wrap = { at: "2026-12-24T00:00:00.000Z", by: null, self: false };
	const shown = historyCopy(item, { wrap });
	expect(shown.colouredName).toBeUndefined();
	expect(JSON.stringify(shown)).not.toContain("Sun");
});
