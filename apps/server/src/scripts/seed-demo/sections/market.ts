// Marketplace listings, mystery boxes and trade offers (as players).
import type { Seeder, SeedUser } from "../context";
import { rng } from "../context";
import { inventoryOf } from "./economy";

const idOf = (body: unknown): string | null => {
	const b = body as Record<string, unknown> | null;
	const v =
		b?.id ??
		(b?.listing as Record<string, unknown> | undefined)?.id ??
		(b?.offer as Record<string, unknown> | undefined)?.id ??
		(b?.trade as Record<string, unknown> | undefined)?.id ??
		(b?.box as Record<string, unknown> | undefined)?.id;
	return typeof v === "string" ? v : null;
};

async function tradableInventory(u: SeedUser) {
	return (await inventoryOf(u)).filter(
		(row) =>
			!row.favourite &&
			(row.loadoutSlot === null || row.loadoutSlot === undefined)
	);
}

export async function seedMarket(s: Seeder): Promise<void> {
	const r = rng("market");
	const sellers = s.players.slice(0, 16);

	// Listings: two per seller, priced around the shop price.
	const listings: { id: string; seller: SeedUser }[] = [];
	for (const seller of sellers) {
		const inv = (await tradableInventory(seller)).filter(
			(row) => (row.itemId?.price ?? 0) > 0
		);
		for (const row of inv.slice(0, 2)) {
			const dollars = ((row.itemId?.price ?? 100) * r.int(70, 140)) / 10_000;
			const res = await s.attempt(seller, "POST", "/market/listings", {
				inventoryItemId: String(row._id),
				price: dollars.toFixed(2),
			});
			const id = idOf(res);
			if (id) {
				listings.push({ id, seller });
			}
		}
	}
	// A third of them sell; one is withdrawn.
	for (const [i, listing] of listings.entries()) {
		if (i % 3 === 0) {
			const buyer = s.players[(i + 20) % s.players.length];
			if (buyer && buyer.key !== listing.seller.key) {
				await s.attempt(buyer, "POST", `/market/listings/${listing.id}/buy`);
			}
		} else if (i === 4) {
			await s.attempt(
				listing.seller,
				"DELETE",
				`/market/listings/${listing.id}`
			);
		}
	}

	// Mystery boxes from inventory items (the last two plain copies, so the
	// trades below still find the first ones).
	const boxes: { id: string; owner: SeedUser }[] = [];
	for (const [n, key] of ["u09", "u14", "u22"].entries()) {
		const owner = s.user(key);
		const items = (await tradableInventory(owner)).slice(-2);
		if (items.length === 0) {
			continue;
		}
		const res = await s.attempt(owner, "POST", "/market/mysteryboxes", {
			itemIds: items.map((row) => String(row._id)),
			message: "Something shiny inside. Good luck!",
			name: ["Scrap Surprise", "Trail Mix", "Lucky Dip"][n] ?? "Mystery",
			price: (2 + n * 1.5).toFixed(2),
		});
		const id = idOf(res);
		if (id) {
			boxes.push({ id, owner });
		}
	}
	const [firstBox] = boxes;
	if (firstBox) {
		await s.attempt(
			s.user("u25"),
			"POST",
			`/market/mysteryboxes/${firstBox.id}/buy`
		);
	}

	// Trade offers in every state.
	const pairs: [string, string, "accept" | "decline" | "cancel" | null][] = [
		["u06", "u07", "accept"],
		["u08", "u09", "accept"],
		["u10", "u11", "decline"],
		["u12", "u13", "cancel"],
		["u14", "u15", null],
		["u16", "u06", null],
		["u17", "u06", null],
	];
	for (const [fromKey, toKey, outcome] of pairs) {
		const from = s.user(fromKey);
		const to = s.user(toKey);
		const url = await s.call<{ partner: string; secret: string }>(
			to,
			"GET",
			"/market/trades/url"
		);
		const mine = (await tradableInventory(from)).slice(0, 1);
		const theirs = (await tradableInventory(to)).slice(0, 1);
		const res = await s.attempt(from, "POST", "/market/trades", {
			message: "Fair swap? Let me know.",
			myCredits: outcome === "accept" ? "1.50" : undefined,
			myItems: mine.map((x) => String(x._id)),
			partner: url.partner,
			secret: url.secret,
			theirItems: theirs.map((x) => String(x._id)),
		});
		const id = idOf(res);
		if (!(id && outcome)) {
			continue;
		}
		if (outcome === "cancel") {
			await s.attempt(from, "POST", `/market/trades/${id}/cancel`);
		} else {
			await s.attempt(to, "POST", `/market/trades/${id}/${outcome}`);
		}
	}
}
