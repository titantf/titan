// Top subscribers of the Titan+ page: a name can start with a colour code
// ("<#ef8141>Name"), which the page showed as text.
import { expect, test } from "bun:test";
import { DonationModel } from "@hype/db";

import { topSubscribers } from "./plus";
import { makeUser, setupTestDb } from "./test-helpers";

setupTestDb("plus_top_subscribers");

async function subscriber(name: string, amountCents: number) {
	const userId = await makeUser({}, { name });
	await DonationModel.create({ amountCents, currency: "USD", userId });
}

test("names come without colour codes, most paid first", async () => {
	await subscriber("<#ef8141>Test Player", 300);
	await subscriber("Plain Name", 200);
	await subscriber("<#ef8141>", 100);
	const rows = await topSubscribers();
	expect(rows.map((row) => row.name)).toEqual([
		"Test Player",
		"Plain Name",
		"Unknown",
	]);
});
