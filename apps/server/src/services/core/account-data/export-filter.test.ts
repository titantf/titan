// The export must not read a whole collection to find one player's rows
// (#4579). No database: the registered schemas only.
import { expect, test } from "bun:test";

import { mongoose } from "@hype/db";

import { lookupKeys } from "../../admin/account-moves/own-keys";
import { exportFilter } from "./export-filter";
import { accountPlans, type Subject } from "./policy";

const subject: Subject = {
	steamId: "76561198000000001",
	userId: new mongoose.Types.ObjectId(),
};

/** Large on titan.tf: these were stopped, or read from end to end. */
const LARGE = [
	"chat_messages",
	"found_entries",
	"item_drops",
	"item_history",
	"server_connects",
	"server_disconnects",
	"server_playtimes",
	"store_inventory",
	"user_challenges",
];

test.each(LARGE)("%s: every side of the search has an index", (collection) => {
	const plan = accountPlans().find((row) => row.collection === collection);
	if (!plan) {
		throw new Error(`No plan for ${collection}`);
	}
	const filter = exportFilter(plan, subject) ?? {};
	const sides = (filter.$or as Record<string, unknown>[]) ?? [filter];
	const indexed = lookupKeys(plan.model.schema);
	const slow = sides
		.map((side) => Object.keys(side))
		.filter((paths) => !paths.some((path) => indexed.has(path)));
	expect(slow).toEqual([]);
});
