// The catalogue item (StoreItem, type "Pet") of one pet species in one rarity
// (#1608), made when the first such pet hatches. Everything else about a pet
// is on its copy (`InventoryItem.pet`).
import { PET_ITEM_TYPE } from "@hype/contracts/pets";
import { PET_RARITIES, type PetRarity } from "@hype/contracts/pets/genes";
import { petPicture } from "@hype/contracts/pets/picture";
import { type PetSpecies, petSpecies } from "@hype/contracts/pets/species";
import { type mongoose, StoreItemModel } from "@hype/db";

import { invalidateItemCaches } from "../staff-items/audit";

/** The key of the item: "<number in pets.cfg>:<rarity>". */
export const petKey = (species: number, rarity: PetRarity): string =>
	`${species}:${rarity}`;

/** The key of the item of an adopted pet (#2012), one per species. */
export const ADOPTED_PET_KEY = /^\d+:Common:adopted$/;
const adoptedPetKey = (species: number): string =>
	`${petKey(species, "Common")}:adopted`;

/** What every pet of one item has in common. */
export interface PetKind {
	adopted: boolean;
	rarity: PetRarity;
	species: PetSpecies;
}

/** What a key stands for; null when pets.cfg no longer has the species. */
export function readPetKey(key: string): PetKind | null {
	const [number, strength] = key.split(":");
	const species = petSpecies(Number(number));
	const rarity = PET_RARITIES.find((name) => name === strength);
	return species && rarity
		? { adopted: ADOPTED_PET_KEY.test(key), rarity, species }
		: null;
}

/** Every pet item there is, or those of one species, by the id of the item. */
export async function petKinds(
	species?: PetSpecies
): Promise<Map<string, PetKind>> {
	const items = await StoreItemModel.find(
		{
			petKey: {
				$type: "string",
				...(species && { $regex: `^${species.id}:` }),
			},
		},
		{ petKey: 1 }
	).lean();
	return new Map(
		items.flatMap(({ _id, petKey: key }) => {
			const kind = readPetKey(key ?? "");
			return kind ? [[String(_id), kind] as const] : [];
		})
	);
}

export interface PetDef {
	_id: mongoose.Types.ObjectId;
	name: string;
	quality: string;
}

/** What differs between the items: the key, and whether it may leave its owner. */
interface PetDefFields {
	description: string;
	mayLeave: boolean;
	petKey: string;
	rarity: PetRarity;
}

/**
 * The item with this key, made on its first pet, in the caller's transaction
 * (an aborted one leaves no item behind). Two first pets racing on the unique
 * key conflict as transactions: the loser runs again and finds the item of the
 * winner. Price 0: the shop never sells or buys a pet.
 */
async function findOrMakeDef(
	species: PetSpecies,
	fields: PetDefFields,
	session: mongoose.ClientSession
): Promise<PetDef> {
	const existing = await StoreItemModel.findOne(
		// `$type` as in the partial unique index, so the query can use it.
		{ petKey: { $eq: fields.petKey, $type: "string" } },
		{ _id: 1, name: 1, quality: 1 },
		{ session }
	).lean<PetDef>();
	if (existing) {
		return existing;
	}
	const [doc] = await StoreItemModel.create(
		[
			{
				description: fields.description,
				image: petPicture(species),
				isGiftable: fields.mayLeave,
				isMarketable: fields.mayLeave,
				isTradable: fields.mayLeave,
				name: species.name,
				petKey: fields.petKey,
				price: 0,
				quality: fields.rarity,
				type: PET_ITEM_TYPE,
			},
		],
		{ session }
	);
	if (!doc) {
		throw new Error(`pet item ${fields.petKey} was not created`);
	}
	invalidateItemCaches();
	return { _id: doc._id, name: doc.name, quality: doc.quality };
}

/** The item of a species and rarity. */
export const ensurePetDef = (
	species: PetSpecies,
	rarity: PetRarity,
	session: mongoose.ClientSession
): Promise<PetDef> =>
	findOrMakeDef(
		species,
		{
			description: "A pet that follows you in game.",
			mayLeave: true,
			petKey: petKey(species.id, rarity),
			rarity,
		},
		session
	);

/**
 * The item of a pet adopted before pets were items (#2012): Common, and it
 * stays with its owner. Whether an item may be traded is on the item, so it is
 * not the Common one that eggs give.
 */
export const ensureAdoptedPetDef = (
	species: PetSpecies,
	session: mongoose.ClientSession
): Promise<PetDef> =>
	findOrMakeDef(
		species,
		{
			description:
				"A pet that follows you in game. You adopted it before pets were items, so it can't be traded or sold.",
			mayLeave: false,
			petKey: adoptedPetKey(species.id),
			rarity: "Common",
		},
		session
	);
