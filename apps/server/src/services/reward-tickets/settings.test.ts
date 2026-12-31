// Saving the reward ticket settings from a form that was open for a while.
import { expect, test } from "bun:test";
import { ServerLogModel } from "@hype/db";

import { setupTestDb } from "../commerce/test-helpers";
import { getTicketSettings, saveTicketSettings } from "./settings";

setupTestDb("reward-ticket-settings");

const actor = { id: "a".repeat(24), name: "Staff" };

test("a save keeps the numbers it does not name (#5052)", async () => {
	await saveTicketSettings(actor, { reason: "New price", redeemCost: 77 });
	await saveTicketSettings(actor, { perReport: 9, reason: "More for reports" });
	expect(await getTicketSettings()).toMatchObject({
		perReport: 9,
		redeemCost: 77,
	});
	const log = await ServerLogModel.findOne({}).sort({ _id: -1 }).lean();
	expect(log?.message).toContain("-> 9)");
	expect(log?.message).not.toContain("redeemCost");
});
