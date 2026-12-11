// Purchases, carts, gifts, chests, loadouts, favourites and the collection
// book, all through the commerce/inventory API as each player.
import { InventoryItemModel, StoreItemModel } from "@hype/db";
import type { Seeder, SeedUser } from "../context";
import { rng } from "../context";

/** Loadout slot per equippable item type (first slot of the category). */
const SLOT_BY_TYPE: Record<string, number> = {
	"Battle Call": 6,
	"Charge Reaction": 23,
	"Chat Dye": 5,
	Consumable: 1,
	"Death Cry": 15,
	"Dispenser Theme": 22,
	"Medic Cry": 7,
	"Name Dye": 4,
	"Name Tag": 3,
	REM: 24,
	"Taunt Reaction": 8,
	Trail: 16,
	"Ubercharge Reaction": 9,
};

const SPECIAL_FN_RE = /gift|exppack|cheatcode/iu;

interface ItemRow {
	_id: unknown;
	function?: string | null;
	name: string;
	price?: number | null;
	type?: string | null;
}

/**
 * A user's copies by definition, then grant order (the order the original
 * {userId, itemId} index returned). The explicit sort keeps the seed
 * deterministic: without it the order follows whichever {userId, …} index the
 * planner picks, and later steps stake, list and trade the first rows.
 */
export async function inventoryOf(user: SeedUser) {
	return await InventoryItemModel.find({ userId: user.id })
		.sort({ itemId: 1, _id: 1 })
		.populate<{ itemId: ItemRow }>("itemId", "name type function price")
		.lean();
}

export async function seedEconomy(s: Seeder): Promise<void> {
	const r = rng("economy");
	const catalog = await StoreItemModel.find({}).lean<ItemRow[]>();
	const shop = catalog.filter(
		(i) => (i.price ?? 0) > 0 && !SPECIAL_FN_RE.test(i.function ?? "")
	);
	const byName = (name: string) => {
		const item = catalog.find((i) => i.name === name);
		if (!item) {
			throw new Error(`Missing catalogue item ${name}`);
		}
		return String(item._id);
	};
	const buyers = s.all.filter((u) => u.key !== "u35"); // Newbie: empty inventory

	// 1. Direct purchases (4–9 items each, a few duplicates).
	for (const u of buyers) {
		const picks = r.sample(shop, r.int(4, 9));
		for (const [n, item] of picks.entries()) {
			await s.attempt(
				u,
				"POST",
				"/commerce/shop/buy",
				{ itemId: String(item._id) },
				{ key: `buy:${u.key}:${n}` }
			);
		}
		// Everyone gets at least one chest and one trail to play with.
		await s.attempt(
			u,
			"POST",
			"/commerce/shop/buy",
			{ itemId: byName("Supply Chest") },
			{ key: `buy:${u.key}:chest` }
		);
		await s.attempt(
			u,
			"POST",
			"/commerce/shop/buy",
			{ itemId: byName("Fire Trail") },
			{ key: `buy:${u.key}:trail` }
		);
	}

	// 2. Cart checkout (three items) for a handful of users; one left in the cart.
	for (const key of ["u06", "u09", "u13", "u21"]) {
		const u = s.user(key);
		for (const name of ["Sandvich", "Sandvich", "Name Tag"]) {
			await s.attempt(
				u,
				"POST",
				"/commerce/cart/items",
				{
					itemId: byName(name),
				},
				{ key: `cart:${key}:${name}:${r.next()}` }
			);
		}
		if (key !== "u21") {
			await s.attempt(u, "POST", "/commerce/cart/checkout", {});
		}
	}

	// 3. Gift cards / Titan+ pass / EXP packs.
	await s.attempt(s.user("u07"), "POST", "/commerce/gifts/giftcard", {
		itemId: byName("$5 Gift Card"),
		recipientId: s.user("u08").id,
	});
	await s.attempt(s.user("u09"), "POST", "/commerce/gifts/plus", {
		itemId: byName("Titan+ Access Pass (1 month)"),
		recipientId: s.user("u10").id,
	});
	await s.attempt(s.user("u11"), "POST", "/commerce/exppacks/buy", {
		itemId: byName("EXP Pack (Small)"),
	});
	await s.attempt(s.user("u12"), "POST", "/commerce/cheatcodes/buy", {
		itemId: byName("Cheat Code: Helium"),
	});

	// 4. Open chests (some users keep theirs unopened).
	for (const [i, u] of buyers.entries()) {
		if (i % 3 === 2) {
			continue;
		}
		const chests = (await inventoryOf(u)).filter(
			(row) => row.itemId?.function === "Chest"
		);
		if (chests.length > 0) {
			await s.attempt(u, "POST", "/inventory/chests/open", {
				ids: chests.slice(0, 2).map((c) => String(c._id)),
			});
		}
	}

	// 5. Loadouts, favourites, collection book.
	for (const [i, u] of buyers.entries()) {
		const inv = await inventoryOf(u);
		const used = new Set<number>();
		for (const row of inv) {
			const slot = SLOT_BY_TYPE[row.itemId?.type ?? ""];
			if (slot === undefined || used.has(slot)) {
				continue;
			}
			used.add(slot);
			await s.attempt(u, "PUT", `/inventory/loadout/0/${slot}`, {
				inventoryId: String(row._id),
			});
		}
		const [first] = inv;
		if (first && i % 2 === 0) {
			await s.attempt(u, "POST", `/inventory/items/${first._id}/favourite`, {
				favourite: true,
			});
		}
		if (i % 3 === 0) {
			const unequipped = inv.filter(
				(row) => SLOT_BY_TYPE[row.itemId?.type ?? ""] === undefined
			);
			const distinct = unequipped.filter(
				(row, n) =>
					unequipped.findIndex(
						(x) => String(x.itemId?._id) === String(row.itemId?._id)
					) === n
			);
			for (const row of distinct.slice(0, 2)) {
				await s.attempt(u, "POST", `/inventory/items/${row._id}/slot`);
			}
		}
	}

	// 6. Second-hand: a couple of buy-backs.
	for (const key of ["u14", "u15"]) {
		const u = s.user(key);
		const row = (await inventoryOf(u)).find((x) => !x.favourite);
		if (row) {
			await s.attempt(u, "POST", `/inventory/items/${row._id}/sell`);
		}
	}
}
