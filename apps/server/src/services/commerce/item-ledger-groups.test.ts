// The two forms of the item ledger's group table agree: for every event,
// origin, `via` and staff actor an entry can carry, the Mongo filter of each
// group (the `kind` filter) matches exactly the entries `itemLedgerGroup`
// puts in that group, so every entry is in one group and only one.
import { describe, expect, test } from "bun:test";
import { ITEM_EVENTS, ITEM_ORIGINS } from "@hype/contracts/item-history";
import { ITEM_LEDGER_GROUPS } from "@hype/contracts/item-ledger";
import { ItemHistoryModel, mongoose } from "@hype/db";

import { setupHistoryDb } from "../inventory/history-test-helpers";
import {
	itemGroupFilter,
	itemLedgerDirection,
	itemLedgerGroup,
} from "./item-ledger-groups";

setupHistoryDb();

const VIAS = [
	undefined,
	"listing",
	"auction",
	"buy-order",
	"coinflip",
	"giveaway",
	"lottery",
	"mysterybox",
	"secretsanta",
	"birthdaygift",
	"giftwrap",
	"trade-gift",
	"challenge",
	"challengeset",
	"playercontract",
	"applied",
	"collection",
	"craft",
	"deleted",
	"opened",
	"refund",
	"shop-sell",
	"bank-retired",
	"titlegrant",
	"straypet",
	"voucher",
];

describe("item ledger groups", () => {
	test("the Mongo filter of each group matches what the function says", async () => {
		const userId = new mongoose.Types.ObjectId();
		const itemId = new mongoose.Types.ObjectId();
		const staff = new mongoose.Types.ObjectId();
		const docs: Record<string, unknown>[] = [];
		let serial = 0;
		for (const event of ITEM_EVENTS) {
			for (const origin of event === "created"
				? [undefined, ...ITEM_ORIGINS]
				: [undefined]) {
				for (const via of VIAS) {
					for (const actorId of [undefined, staff]) {
						serial += 1;
						docs.push({
							at: new Date(),
							event,
							itemId,
							location: "inventory",
							seq: 0,
							serial,
							userIds: [userId],
							...(origin ? { origin } : {}),
							...(via ? { via } : {}),
							...(actorId ? { actorId } : {}),
						});
					}
				}
			}
		}
		await ItemHistoryModel.insertMany(docs);
		const all = await ItemHistoryModel.find({ userIds: userId }).lean();
		expect(all).toHaveLength(docs.length);

		const placed = new Map<string, string>();
		const byGroup = await Promise.all(
			ITEM_LEDGER_GROUPS.map((group) =>
				ItemHistoryModel.find({
					$and: [{ userIds: userId }, itemGroupFilter(group)],
				}).lean()
			)
		);
		for (const [i, group] of ITEM_LEDGER_GROUPS.entries()) {
			const found = byGroup[i] ?? [];
			const expected = all.filter((d) => itemLedgerGroup(d) === group);
			expect(found.map((d) => String(d._id)).sort()).toEqual(
				expected.map((d) => String(d._id)).sort()
			);
			for (const d of found) {
				expect(placed.get(String(d._id))).toBeUndefined();
				placed.set(String(d._id), group);
			}
		}
		expect(placed.size).toBe(all.length);
	});

	// #4851: these read "Casino" or "Trades" in the player's item ledger.
	test("a sent gift is a gift, the prize of a contract is a reward", () => {
		for (const via of ["birthdaygift", "giftwrap", "secretsanta"]) {
			for (const event of ["locked", "traded", "unlocked"]) {
				expect(itemLedgerGroup({ event, via })).toBe("gifts");
			}
		}
		for (const via of ["challenge", "challengeset", "playercontract"]) {
			for (const event of ["locked", "unlocked", "won"]) {
				expect(itemLedgerGroup({ event, via })).toBe("rewards");
			}
		}
		expect(itemLedgerGroup({ event: "won", via: "coinflip" })).toBe("casino");
		expect(itemLedgerGroup({ event: "traded" })).toBe("trades");
		expect(itemLedgerGroup({ event: "traded", via: "trade-gift" })).toBe(
			"trades"
		);
	});

	test("direction: received, given away, used up, or neither", () => {
		const me = String(new mongoose.Types.ObjectId());
		const other = String(new mongoose.Types.ObjectId());
		const dir = (entry: Parameters<typeof itemLedgerDirection>[0]) =>
			itemLedgerDirection(entry, me);
		expect(dir({ event: "created", toUserId: me })).toBe("in");
		expect(dir({ actorId: me, event: "created", toUserId: other })).toBe(
			"none"
		);
		expect(dir({ event: "traded", fromUserId: other, toUserId: me })).toBe(
			"in"
		);
		expect(dir({ event: "sold", fromUserId: me, toUserId: other })).toBe("out");
		expect(dir({ event: "won", fromUserId: me, toUserId: other })).toBe("out");
		expect(dir({ event: "destroyed", fromUserId: me })).toBe("out");
		for (const event of ["listed", "unlisted", "locked", "unlocked"]) {
			expect(dir({ event, fromUserId: me, toUserId: me })).toBe("none");
		}
		expect(dir({ event: "banked", toUserId: me })).toBe("none");
	});
});
