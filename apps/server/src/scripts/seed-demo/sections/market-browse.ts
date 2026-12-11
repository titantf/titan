// What the Marketplace list needs to be looked at: more sellers and item
// types on the grid, a few listings whose copy carries something (a stack, a
// copy number from the old site), and listings that ask for items. Sales and
// buy orders come from ./market-exchange.ts.
//
// Every listing is made through POST /market/listings as its seller. Only the
// stack size and the copy number are set through the model first: no route
// writes them (stacks and old copy numbers come from the import).
import { InventoryItemModel } from "@hype/db";
import type { Seeder, SeedUser } from "../context";
import { rng } from "../context";
import { inventoryOf } from "./economy";

type Row = Awaited<ReturnType<typeof inventoryOf>>[number];

/** Sellers the first market section did not use. */
const FIRST_SELLER = 16;
const SELLERS = 12;
const STACKS = 3;
const SWAPS = 3;
/** Copy numbers far above anything the seed or an import writes. */
const COPY_NUMBER_BASE = 9_400_000;

/** Rows a player may list: not favourited, not equipped, with a shop price. */
const listable = (rows: Row[]) =>
	rows.filter(
		(row) =>
			!row.favourite &&
			(row.loadoutSlot === null || row.loadoutSlot === undefined) &&
			(row.itemId?.price ?? 0) > 0
	);

/** The catalogue items most players own: asked for, many can trade for them. */
async function commonItems(limit: number): Promise<string[]> {
	const rows = await InventoryItemModel.aggregate<{ _id: unknown; n: number }>([
		{ $group: { _id: "$itemId", owners: { $addToSet: "$userId" } } },
		{ $project: { n: { $size: "$owners" } } },
		{ $sort: { n: -1, _id: 1 } },
		{ $limit: limit },
	]);
	return rows.map((row) => String(row._id));
}

export async function seedMarketBrowse(s: Seeder): Promise<void> {
	const r = rng("market-browse");
	const sellers = s.players.slice(FIRST_SELLER, FIRST_SELLER + SELLERS);
	if (sellers.length === 0) {
		s.log("! market-browse: no players left to list items");
		return;
	}
	const stock = new Map<string, Row[]>();
	for (const seller of sellers) {
		stock.set(seller.key, listable(await inventoryOf(seller)));
	}
	/** The seller's next free row; a type the market does not show yet first. */
	const shown = new Set<string>();
	const take = (seller: SeedUser): Row | undefined => {
		const rows = stock.get(seller.key) ?? [];
		const fresh = rows.findIndex(
			(candidate) => !shown.has(candidate.itemId?.type ?? "")
		);
		const [row] = rows.splice(Math.max(fresh, 0), 1);
		if (row) {
			shown.add(row.itemId?.type ?? "");
		}
		return row;
	};
	const dollars = (row: Row, low: number, high: number) =>
		(((row.itemId?.price ?? 100) * r.int(low, high)) / 10_000).toFixed(2);
	let listed = 0;

	// 1. Credit listings around the shop price, one or two per seller.
	for (const [i, seller] of sellers.entries()) {
		for (let n = 0; n <= i % 2; n += 1) {
			const row = take(seller);
			if (!row) {
				continue;
			}
			const res = await s.attempt(seller, "POST", "/market/listings", {
				inventoryItemId: String(row._id),
				price: dollars(row, 60, 150),
			});
			listed += res ? 1 : 0;
		}
	}

	// 2. Copies that carry something: a stack sold as one, with a copy number.
	for (const [n, seller] of sellers.slice(0, STACKS).entries()) {
		const row = take(seller);
		if (!row) {
			continue;
		}
		// A copy number already taken (a second run) leaves the row as it was.
		await InventoryItemModel.updateOne(
			{ _id: row._id },
			{ $set: { legacyId: COPY_NUMBER_BASE + n, quantity: r.int(2, 5) } }
		).catch(() => null);
		const res = await s.attempt(seller, "POST", "/market/listings", {
			inventoryItemId: String(row._id),
			price: dollars(row, 120, 190),
		});
		listed += res ? 1 : 0;
	}

	// 3. Listings that ask for items many players own (one with credits on top,
	//    one that wants two different items).
	const common = await commonItems(SWAPS + 2);
	for (const [n, seller] of sellers.slice(STACKS, STACKS + SWAPS).entries()) {
		const row = take(seller);
		const wanted = common.filter((id) => id !== String(row?.itemId?._id));
		const [first, second] = [wanted[n % wanted.length], wanted.at(-1)];
		if (!(row && first)) {
			continue;
		}
		const wants = [{ itemId: first, quantity: 1 }];
		if (n === 2 && second && second !== first) {
			wants.push({ itemId: second, quantity: 2 });
		}
		const res = await s.attempt(seller, "POST", "/market/listings", {
			inventoryItemId: String(row._id),
			price: n === 1 ? "1.00" : undefined,
			wants,
		});
		listed += res ? 1 : 0;
	}
	s.log(`market-browse: ${listed} more listings (stacks and item trades)`);
}
