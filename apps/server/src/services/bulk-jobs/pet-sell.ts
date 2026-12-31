// Bulk job "sell" (#4585): each chosen pet goes on the Market for its own
// price, exactly as from the Sell form (market/listings.ts), so its rules on
// prices, shelves and favourites hold. A pet that is worn stays: in any loadout,
// for every class or for one (#5937), as when a pet is released.
import { DomainError } from "@hype/contracts/errors";
import { InventoryItemModel } from "@hype/db";

import { runPromise } from "../../lib/effect/runtime";
import { eachInOrder } from "../core/batch-action";
import { itemNotFound } from "../inventory/errors";
import type { Owner } from "../inventory/items";
import { livePets } from "../inventory/pets/worn";
import { isWorn } from "../inventory/worn-now";
import { MarketError } from "../market/common";
import { createListingEffect } from "../market/listings";
import { clearItemCaches } from "../market/settlement";
import { nextOfList } from "./pick";
import type { BulkHandler, BulkJobRow, Session } from "./types";

/** The price chosen for `id`; 0, which no listing takes, when there is none. */
function priceOf({ pick }: BulkJobRow, id: string): number {
	const at = pick?.ids?.findIndex((known) => String(known) === id) ?? -1;
	return pick?.prices?.[at] ?? 0;
}

async function sellOne(
	owner: Owner,
	id: string,
	priceCents: number,
	session: Session
): Promise<void> {
	const { userId } = owner;
	const pet = await InventoryItemModel.findOne(
		livePets({ _id: id, userId }),
		{ itemId: 1, userId: 1 },
		{ session }
	).lean();
	if (!pet) {
		throw itemNotFound();
	}
	if (await isWorn(pet, session)) {
		throw new MarketError(
			409,
			"PET_WORN",
			"You wear this pet in one of your loadouts. Take it off first."
		);
	}
	await runPromise(
		// The name is only for messages about a sale.
		createListingEffect({ ...owner, name: "" }, id, priceCents, [], session)
	);
}

export const petSellHandler: BulkHandler = {
	// One that is refused must not hold the others back.
	groupSize: 1,
	paid: false,
	picker: () => (job, want) => Promise.resolve(nextOfList(job, want)),
	refused: (error): error is DomainError =>
		error instanceof DomainError && error.status < 500,
	async work(job, owner, ids, session) {
		await eachInOrder(ids, (id) =>
			sellOne(owner, id, priceOf(job, id), session)
		);
		return {
			// Again after the commit: a read in between kept the old numbers.
			after: () => Promise.resolve(clearItemCaches(null)),
			gains: [],
		};
	},
};
