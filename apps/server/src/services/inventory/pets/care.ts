// Feeding and naming a pet (#1608). The website and the game both come here,
// so a meal is counted, and a name is checked, the same way. A refused meal
// never costs the food: the pet is checked first, in the same transaction.
import type { OwnPet } from "@hype/contracts/pets/api";
import {
	type PetFoodKey,
	type PetHunger,
	petFoodAfterMeal,
	petHunger,
} from "@hype/contracts/pets/care";
import { checkPetName, PET_NAME_MAX } from "@hype/contracts/pets/names";
import { petSpecies } from "@hype/contracts/pets/species";
import { findBlockedWord } from "@hype/contracts/text-blocklist";
import { InventoryItemModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { countPetTask, countSitePetTask } from "../../challenges/pet-tasks";
import type { EventCtx } from "../../game/core/registry";
import { tradedCopies } from "../auto-slot-rules";
import { InventoryError, itemNotFound } from "../errors";
import { changePet } from "../item-gateway-pet";
import type { ItemEnd } from "../item-history";
import {
	type ClientSession,
	consumeAndRelease,
	type Id,
	type Owner,
} from "../items";
import { copyRank } from "../use-order";
import { NOT_WRAPPED } from "../wrapped";
import { ownPet } from "./list";
import { foodItems } from "./stock";
import { PET_ROW_FIELDS, type PetRow } from "./views";
import { livePets } from "./worn";

export interface FedPet {
	favourite: boolean;
	/** The hunger before and after: the perks change only when it does. */
	hunger: { after: PetHunger; before: PetHunger };
	/** How many of this food are left. */
	left: number;
	pet: OwnPet;
}

export interface FeedOptions {
	/** The game event it was fed in; without one it was fed on the website. */
	event?: EventCtx;
	/** The caller's transaction; without one the meal gets its own. */
	session?: ClientSession;
	/** Where it was fed, for the food's item history. */
	via: ItemEnd["via"];
}

/** The refusal of a meal no pet needs. */
export const petFull = () =>
	new InventoryError(409, "PET_FULL", "Your pet is full.");

async function petOf(
	owner: Owner,
	petId: Id,
	session: ClientSession
): Promise<PetRow> {
	const row = await InventoryItemModel.findOne(
		livePets({ _id: petId, userId: owner.userId }),
		PET_ROW_FIELDS,
		{ session }
	).lean<PetRow>();
	if (!row) {
		throw itemNotFound();
	}
	return row;
}

async function viewOf(
	owner: Owner,
	petId: Id,
	session: ClientSession
): Promise<OwnPet> {
	const pet = await ownPet(owner.userId, petId, session);
	if (!pet) {
		throw itemNotFound();
	}
	return pet;
}

/** Use up one `food` of `owner`; returns how many are left. */
export async function eatOne(
	owner: Owner,
	food: PetFoodKey,
	end: ItemEnd,
	session: ClientSession
): Promise<number> {
	const items = await foodItems(food, session);
	const held = {
		itemId: { $in: items.map((item) => item._id) },
		userId: owner.userId,
		...NOT_WRAPPED,
	};
	const copies = await InventoryItemModel.find(
		held,
		{ favourite: 1, itemId: 1 },
		{ session }
	)
		.sort({ shiny: 1, _id: 1 })
		.lean();
	// One in a trade goes after the others, one marked with a heart last.
	const traded = await tradedCopies(owner.userId, session);
	const rankOf = (row: (typeof copies)[number]) =>
		copyRank(row, traded.has(String(row._id)));
	const [copy] = copies.toSorted((a, b) => rankOf(a) - rankOf(b));
	if (!copy) {
		throw new InventoryError(409, "NOT_OWNED", "You have none of this food.");
	}
	await consumeAndRelease(owner, copy._id, copy.itemId, session, end);
	return await InventoryItemModel.countDocuments(held, { session });
}

/** Give a pet one `food`. PET_FULL and NOT_OWNED use nothing up. */
export function feedPet(
	owner: Owner,
	petId: Id,
	food: PetFoodKey,
	{ event, session, via }: FeedOptions
): Promise<FedPet> {
	return withTransaction(
		async (tx) => {
			const row = await petOf(owner, petId, tx);
			const liked = petSpecies(row.pet.species)?.favourite;
			if (!liked) {
				throw itemNotFound();
			}
			const after = petFoodAfterMeal(row.pet.food, food, liked);
			if (after === null) {
				throw petFull();
			}
			const left = await eatOne(
				owner,
				food,
				{
					event: "used",
					ref: { id: String(row._id), type: "InventoryItem" },
					via,
				},
				tx
			);
			await changePet(row._id, owner.userId, { food: after }, tx);
			if (event) {
				await countPetTask(event, "pet_feed");
			} else {
				const ref = { id: row._id, type: "InventoryItem" };
				await countSitePetTask({ ref, userId: owner.userId }, "pet_feed", tx);
			}
			return {
				favourite: food === liked,
				hunger: { after: petHunger(after), before: petHunger(row.pet.food) },
				left,
				pet: await viewOf(owner, row._id, tx),
			};
		},
		{ session }
	);
}

/** The name as it is kept, or the refusal the player reads. */
function allowedName(raw: string): string {
	const check = checkPetName(raw);
	if (!check.ok) {
		throw new InventoryError(
			400,
			"INVALID_NAME",
			`A pet's name has at most ${PET_NAME_MAX} letters and no special characters.`
		);
	}
	if (findBlockedWord(check.name)) {
		throw new InventoryError(
			400,
			"NAME_NOT_ALLOWED",
			"This name has a word that is not allowed. Choose another name."
		);
	}
	return check.name;
}

/** Name a pet, or take its name off with "". */
export function renamePet(
	owner: Owner,
	petId: Id,
	rawName: string,
	session?: ClientSession
): Promise<OwnPet> {
	return withTransaction(
		async (tx) => {
			const row = await petOf(owner, petId, tx);
			const name = allowedName(rawName);
			await changePet(row._id, owner.userId, { name }, tx);
			return await viewOf(owner, row._id, tx);
		},
		{ session }
	);
}
