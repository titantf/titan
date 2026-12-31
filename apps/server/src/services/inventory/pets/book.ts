// The pet book (#2592): every species, rarity, colour and Unusual effect a pet
// can have, and which of them a player has had. Worked out when it is asked
// for, from the pets they have and the item history (./finds).
import type { PetCopy } from "@hype/contracts/pets";
import type { PetBookResponse } from "@hype/contracts/pets/api";
import { PET_COLOURS } from "@hype/contracts/pets/gene-looks";
import { PET_RARITIES, petColour, petRarity } from "@hype/contracts/pets/genes";
import { EGG_SPECIES, petSpecies } from "@hype/contracts/pets/species";
import { UNUSUAL_PET_EFFECTS } from "@hype/contracts/pets/unusual-list";
import {
	BankItemModel,
	InventoryItemModel,
	ItemHistoryModel,
	MarketListingModel,
	mongoose,
} from "@hype/db";

import { STADIUM_REF, TRIP_REF } from "../item-gateway-trip";
import { type FindEntry, petFinds } from "./finds";
import { type PetKind, petKinds } from "./pet-def";
import { livePets } from "./worn";

type ObjectId = mongoose.Types.ObjectId;

/** What is on one copy, wherever it is now. */
interface PetLooks {
	pet?: PetCopy | null;
	unusual?: number | null;
}

interface PastEntry extends FindEntry {
	refId?: string;
	refType?: string;
}

const LOOKS = { _id: 0, pet: 1, unusual: 1 } as const;

/** Pets that were the player's at some time, and the listings some are in. */
async function pastPets(userId: ObjectId, kinds: Map<string, PetKind>) {
	const itemId = {
		$in: [...kinds.keys()].map((id) => new mongoose.Types.ObjectId(id)),
	};
	const theirs = await ItemHistoryModel.distinct("serial", {
		itemId,
		userIds: userId,
	});
	const entries = await ItemHistoryModel.find(
		{ serial: { $in: theirs } },
		{
			_id: 0,
			at: 1,
			event: 1,
			holderId: 1,
			itemId: 1,
			refId: 1,
			refType: 1,
			serial: 1,
		}
	)
		.sort({ seq: 1, serial: 1 })
		.lean<PastEntry[]>();
	const player = String(userId);
	const finds = petFinds(entries).filter((find) => find.userId === player);
	const last = new Map(entries.map((entry) => [entry.serial, entry]));
	const listings = finds.flatMap(({ serial }) => {
		const entry = last.get(serial);
		return entry?.event === "listed" &&
			entry.refType === "MarketListing" &&
			entry.refId
			? [new mongoose.Types.ObjectId(entry.refId)]
			: [];
	});
	return { finds, listings };
}

/** The looks of these copies: in an inventory, held by a game, or listed. */
async function looksOf(
	serials: number[],
	listings: ObjectId[]
): Promise<PetLooks[]> {
	const [owned, held, listed] = await Promise.all([
		InventoryItemModel.find({ serial: { $in: serials } }, LOOKS).lean<
			PetLooks[]
		>(),
		BankItemModel.find(
			{ deleted: false, serial: { $in: serials } },
			LOOKS
		).lean<PetLooks[]>(),
		MarketListingModel.find(
			{ _id: { $in: listings } },
			{ _id: 0, "snapshot.pet": 1, "snapshot.unusual": 1 }
		).lean<{ snapshot?: PetLooks }[]>(),
	]);
	return [...owned, ...held, ...listed.map(({ snapshot }) => snapshot ?? {})];
}

/** The player's pets: in the bag, on an expedition or in a stadium (#5941). */
async function ownPets(userId: ObjectId): Promise<PetLooks[]> {
	const filter = livePets({ userId });
	const [home, out] = await Promise.all([
		InventoryItemModel.find(filter, LOOKS).lean<PetLooks[]>(),
		// The bank holds a pet that is out, and it is still its owner's.
		BankItemModel.find(
			{
				...filter,
				deleted: false,
				locked: true,
				"lockRef.refType": { $in: [STADIUM_REF, TRIP_REF] },
			},
			LOOKS
		).lean<PetLooks[]>(),
	]);
	return [...home, ...out];
}

/** The book of one player, without who they are. */
export async function petBook(
	userId: ObjectId
): Promise<Omit<PetBookResponse, "owner">> {
	const [kinds, mine] = await Promise.all([petKinds(), ownPets(userId)]);
	const past = await pastPets(userId, kinds);
	const looks = await looksOf(
		past.finds.map(({ serial }) => serial),
		past.listings
	);

	const now = new Map<number, number>();
	const species = new Set<number>();
	const rarities = new Set<string>();
	for (const { pet } of mine) {
		if (pet) {
			now.set(pet.species, (now.get(pet.species) ?? 0) + 1);
			species.add(pet.species);
			rarities.add(petRarity(pet.genes));
		}
	}
	// The item says these two, so they stay known when the copy is gone.
	for (const { itemId } of past.finds) {
		const kind = kinds.get(itemId);
		if (kind) {
			species.add(kind.species.id);
			rarities.add(kind.rarity);
		}
	}
	const colours = new Set<string>();
	const effects = new Set<number>();
	for (const { pet, unusual } of [...mine, ...looks]) {
		const kind = pet && petSpecies(pet.species);
		if (kind) {
			colours.add(petColour(pet.genes, kind));
		}
		if (unusual) {
			effects.add(unusual);
		}
	}

	return {
		colours: PET_COLOURS.filter(Boolean).map((colour) => ({
			colour,
			found: colours.has(colour),
		})),
		rarities: PET_RARITIES.map((rarity) => ({
			found: rarities.has(rarity),
			rarity,
		})),
		species: EGG_SPECIES.map(({ id, name }) => ({
			found: species.has(id),
			id,
			name,
			now: now.get(id) ?? 0,
		})),
		unusual: {
			found: UNUSUAL_PET_EFFECTS.filter(({ id }) => effects.has(id)).map(
				({ id, name }) => ({ id, name })
			),
			total: UNUSUAL_PET_EFFECTS.length,
		},
	};
}
