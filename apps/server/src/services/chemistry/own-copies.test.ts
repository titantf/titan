// A Chemistry Set uses its copies up, so one with something of its own is never
// counted or poured in (#4269).
import { afterAll, beforeAll, beforeEach, expect, test } from "bun:test";

import { InventoryItemModel } from "@hype/db";

import { addCopies, startSet } from "./bench";
import { countCopies, countEligible } from "./copies";
import {
	connectTestDb,
	disconnectTestDb,
	giveCopies,
	giveSet,
	makeItem,
	makeOwner,
	resetTestDb,
} from "./test-helpers";

const at = new Date();
const OWN: Record<string, unknown>[] = [
	{ paint: { at, key: "pink", spec: "#ff69b4" } },
	{ customName: { at, text: "Old Faithful" } },
	{ customText: { at, text: "Mine since day one" } },
	{ strange: { at, kills: 12 } },
	{ shiny: true },
];

beforeAll(connectTestDb, 60_000);
afterAll(disconnectTestDb, 60_000);
beforeEach(resetTestDb);

test("only the copies with nothing of their own are counted and poured in", async () => {
	const owner = await makeOwner();
	const target = await makeItem();
	const run = await startSet(owner, await giveSet(owner, target));
	await giveCopies(owner, target._id, OWN.length + 2);
	const rows = await InventoryItemModel.find().sort({ _id: 1 }).lean();
	await Promise.all(
		OWN.map((fields, i) =>
			InventoryItemModel.collection.updateOne(
				{ _id: rows[i]?._id },
				{ $set: fields }
			)
		)
	);
	expect(await countCopies(owner, target._id)).toEqual({
		eligible: 2,
		protectedCopies: 0,
	});
	const counts = await countEligible(owner, [target._id]);
	expect(counts.get(String(target._id))).toBe(2);
	expect((await addCopies(owner, run.id, 10, true)).added).toBe(2);
	await expect(addCopies(owner, run.id, 1, true)).rejects.toMatchObject({
		code: "CHEMISTRY_NOT_ENOUGH_COPIES",
	});
	const left = await InventoryItemModel.find().sort({ _id: 1 }).lean();
	expect(left.map((row) => String(row._id))).toEqual(
		rows.slice(0, OWN.length).map((row) => String(row._id))
	);
});
