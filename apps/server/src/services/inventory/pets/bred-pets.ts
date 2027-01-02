// The pets in a breeding row (#2017) and what the site shows of them. A row
// keeps what a pet was like, so a parent that is traded away or gone still has
// its place in the egg and in the family tree.
import { withBattleGenes } from "@hype/contracts/pets/battle-stats";
import type { FamilyPet } from "@hype/contracts/pets/breeding-api";
import { type PetGender, petGender } from "@hype/contracts/pets/gender";
import {
	type PetGenes,
	petColour,
	petEffect,
	petRarity,
	petSize,
	petSkin,
} from "@hype/contracts/pets/genes";
import { petSpecies } from "@hype/contracts/pets/species";
import { unusualView } from "@hype/contracts/unusual-effect-list";
import {
	BankItemModel,
	InventoryItemModel,
	MarketListingModel,
	type mongoose,
	PetBreedingModel,
} from "@hype/db";

import type { ClientSession, Id } from "../items";
import type { PetRow } from "./views";
import { livePets } from "./worn";

/** A pet as a breeding row keeps it. */
export interface BredPetRow {
	gender: PetGender;
	generation: number;
	genes: PetGenes;
	petId: mongoose.Types.ObjectId;
	serial: number;
	species: number;
	unusual?: number | null;
}

/** An egg as a breeding row keeps it. */
export interface EggRow {
	_id: mongoose.Types.ObjectId;
	paidAt: Date;
	parents: BredPetRow[];
	price: number;
	readyAt: Date;
}

/** The egg that waits for `userId`, or null. */
export const growingEgg = (userId: Id) =>
	PetBreedingModel.findOne({ state: "growing", userId }).lean<EggRow>();

/** A pet copy that has its number: every one that can be a parent. */
export type NumberedPet = PetRow & { serial: number };

export const isNumbered = (row: PetRow): row is NumberedPet =>
	typeof row.serial === "number";

/** What a breeding row keeps of a pet, with the battle rolls it hands on. */
export const bredPetOf = ({
	_id,
	pet,
	serial,
	unusual,
}: NumberedPet): BredPetRow => ({
	gender: petGender(pet),
	generation: pet.generation ?? 1,
	genes: withBattleGenes(pet),
	petId: _id,
	serial,
	species: pet.species,
	...(unusual ? { unusual } : {}),
});

interface NamedPetRow {
	pet: { name?: string };
	serial: number;
}

/**
 * The names pets have now, by serial. One on an expedition, in a stadium, in an
 * auction or for sale keeps its name; one that is wrapped or gone has none.
 */
export async function petNames(
	serials: readonly number[],
	session?: ClientSession
): Promise<Map<number, string>> {
	const names = new Map<number, string>();
	const missing = () => serials.filter((serial) => !names.has(serial));
	const add = (rows: readonly NamedPetRow[]) => {
		for (const { pet, serial } of rows) {
			names.set(serial, pet.name ?? "");
		}
	};
	// One read after the other: a transaction takes no two at once.
	add(
		await InventoryItemModel.find(
			livePets({ serial: { $in: serials } }),
			{ "pet.name": 1, serial: 1 },
			{ session }
		).lean<NamedPetRow[]>()
	);
	if (missing().length > 0) {
		add(
			await BankItemModel.find(
				livePets({ deleted: false, serial: { $in: missing() } }),
				{ "pet.name": 1, serial: 1 },
				{ session }
			).lean<NamedPetRow[]>()
		);
	}
	if (missing().length > 0) {
		const listings = await MarketListingModel.find(
			{
				"snapshot.pet": { $ne: null },
				"snapshot.serial": { $in: missing() },
				"snapshot.wrap": null,
				status: "active",
			},
			{ "snapshot.pet.name": 1, "snapshot.serial": 1 },
			{ session }
		).lean<{ snapshot: NamedPetRow }[]>();
		add(listings.map(({ snapshot }) => snapshot));
	}
	return names;
}

/** What everyone may see of it; none for a species that is no more. */
export function familyPet(
	{ gender, generation, genes, serial, species: id, unusual }: BredPetRow,
	names: ReadonlyMap<number, string>
): FamilyPet[] {
	const species = petSpecies(id);
	const effect = unusualView(unusual);
	return species
		? [
				{
					colour: petColour(genes, species),
					effect: effect ? "" : petEffect(genes),
					gender,
					generation,
					name: names.get(serial) ?? "",
					rarity: petRarity(genes),
					serial,
					size: petSize(genes, species),
					skin: petSkin(genes, species),
					species: species.id,
					speciesName: species.name,
					unusual: effect,
				},
			]
		: [];
}
