// Breeding two pets (#2017): the player pays, both parents rest, and an egg
// waits in the database until it is ready. Then it hatches once into a pet that
// is rolled from what its parents were when it was paid, so it does not matter
// what happened to them since. The rules and the odds are in
// @hype/contracts/pets/breeding; what the site shows is in ./breeding-views.
import type { PetCopy } from "@hype/contracts/pets";
import { petGrownAt } from "@hype/contracts/pets/age";
import {
	type PetGeneParent,
	petBreedingPrice,
	petEggReadyAt,
	petNotReady,
	rollYoungGenes,
	rollYoungSpecies,
	rollYoungUnusual,
} from "@hype/contracts/pets/breeding";
import type {
	BreedPetsResponse,
	HatchBredEggResponse,
} from "@hype/contracts/pets/breeding-api";
import { PET_FOOD_MAX } from "@hype/contracts/pets/care";
import { rollPetGender } from "@hype/contracts/pets/gender";
import { petRarity } from "@hype/contracts/pets/genes";
import { petRestsUntil } from "@hype/contracts/pets/rest";
import { type PetSpecies, petSpecies } from "@hype/contracts/pets/species";
import {
	UNUSUAL_PET_EFFECTS,
	withoutSmallEffect,
} from "@hype/contracts/pets/unusual-list";
import { InventoryItemModel, mongoose, PetBreedingModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { pick, randomFloat } from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";
import { debit } from "@hype/db/lib/wallet";

import { countSitePetTask } from "../../challenges/pet-tasks";
import { notify } from "../../core/notifications";
import { tradedCopies } from "../auto-slot-rules";
import { InventoryError, itemNotFound } from "../errors";
import { itemRefs, recordUnboxed } from "../found";
import { addPetLitter } from "../item-gateway-pet";
import { type ClientSession, grantItems, type Id, type Owner } from "../items";
import {
	type BredPetRow,
	bredPetOf,
	type EggRow,
	isNumbered,
	type NumberedPet,
} from "./bred-pets";
import { breedingRefused, petPair, petParentOf } from "./breeding-rules";
import { bredEggView } from "./breeding-views";
import { earnedAtHatch } from "./first-mythic";
import { ownPet } from "./list";
import { ensurePetDef } from "./pet-def";
import { PET_ROW_FIELDS, type PetRow } from "./views";

const busy = () =>
	new InventoryError(
		409,
		"BREEDING_BUSY",
		"You have a bred egg already. Hatch it first."
	);

/** Both parents have one litter more and rest; refused when one just had another. */
async function restParents(
	userId: Id,
	pair: readonly NumberedPet[],
	now: Date,
	session: ClientSession
): Promise<void> {
	for (const { _id, pet } of pair) {
		const litters = pet.litters ?? 0;
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, one write at a time
		const done = await addPetLitter(
			_id,
			userId,
			{ litters, restsUntil: petRestsUntil(litters, now) },
			session
		);
		if (!done) {
			throw breedingRefused("RESTING");
		}
	}
}

/**
 * Pay for a litter of two own pets. `price` is what the player agreed to:
 * another one by now refuses it. All of it happens or nothing does.
 */
export async function breedPets(
	owner: Owner,
	{ petIds, price }: { petIds: readonly string[]; price: number },
	now = new Date()
): Promise<BreedPetsResponse> {
	const pay = async (session: ClientSession): Promise<BreedPetsResponse> => {
		const { steamId, userId } = owner;
		const pair = await petPair(userId, petIds, session);
		if (
			await PetBreedingModel.exists({ state: "growing", userId }).session(
				session
			)
		) {
			throw busy();
		}
		for (const row of pair) {
			const reason = petNotReady(petParentOf(row), now);
			if (reason) {
				throw breedingRefused(reason);
			}
		}
		// The other side of a trade sees how many litters a pet had.
		const traded = await tradedCopies(userId, session);
		if (pair.some(({ _id }) => traded.has(String(_id)))) {
			throw new InventoryError(
				409,
				"PET_IN_TRADE",
				"One of these pets is in an open trade offer or trade post. Close it first."
			);
		}
		const cost = petBreedingPrice(pair[0].pet.genes, pair[1].pet.genes);
		if (cost !== price) {
			throw new InventoryError(
				409,
				"PRICE_CHANGED",
				"The price changed. You paid nothing; check it and try again."
			);
		}
		await restParents(userId, pair, now, session);
		const egg: EggRow = {
			_id: new mongoose.Types.ObjectId(),
			paidAt: now,
			parents: pair.map(bredPetOf),
			price: cost,
			readyAt: petEggReadyAt(now),
		};
		await PetBreedingModel.create(
			[{ ...egg, state: "growing", steamId, userId }],
			{
				session,
			}
		);
		const balance = await debit(userId, "credits", cost, {
			meta: { parents: egg.parents.map(({ serial }) => serial) },
			reason: "inventory.pet-breeding",
			ref: { id: egg._id, type: "PetBreeding" },
			session,
		});
		return { balance, egg: await bredEggView(egg, session) };
	};
	try {
		return await withTransaction(pay);
	} catch (error) {
		// Two different pairs paid at the same moment: the index keeps one egg.
		throw isDuplicateKeyError(error) ? busy() : error;
	}
}

/** The parents as the roll reads them; a species that is no more is left out. */
function geneParents(
	parents: readonly BredPetRow[]
): [PetGeneParent, PetGeneParent] {
	const known = parents.flatMap(({ genes, species: id, unusual }) => {
		const species = petSpecies(id);
		return species ? [{ genes, species, unusual }] : [];
	});
	const [a, b = a] = known;
	if (!(a && b)) {
		throw itemNotFound();
	}
	return [a, b];
}

/** The pet that hatches: a baby, full, level 1, without a name. */
function youngOf(
	parents: readonly BredPetRow[],
	now: Date
): { pet: PetCopy; species: PetSpecies; unusual?: number } {
	const pair = geneParents(parents);
	const species = rollYoungSpecies(randomFloat, pair);
	const genes = rollYoungGenes(randomFloat, pair, species);
	const unusual = rollYoungUnusual(
		randomFloat,
		pair,
		() => pick(UNUSUAL_PET_EFFECTS).id
	);
	return {
		pet: {
			born: now,
			food: PET_FOOD_MAX,
			gender: rollPetGender(randomFloat),
			generation: Math.max(...parents.map(({ generation }) => generation)) + 1,
			genes: unusual === undefined ? genes : withoutSmallEffect(genes),
			grownAt: petGrownAt(now),
			name: "",
			parents: parents.map(({ serial }) => serial),
			species: species.id,
			xp: 0,
		},
		species,
		unusual,
	};
}

/** Why this egg does not hatch, for the player. */
async function notHatched(
	userId: Id,
	eggId: Id,
	session: ClientSession
): Promise<InventoryError> {
	const egg = await PetBreedingModel.findOne(
		{ _id: eggId, userId },
		{ state: 1 },
		{ session }
	).lean();
	if (!egg) {
		return itemNotFound();
	}
	return egg.state === "hatched"
		? new InventoryError(409, "EGG_HATCHED", "This egg has hatched already.")
		: new InventoryError(409, "EGG_NOT_READY", "This egg is not ready yet.");
}

/** Hatch a bred egg that is ready. The change of its state lets it happen once. */
export async function hatchBredEgg(
	owner: Owner,
	eggId: Id,
	now = new Date()
): Promise<HatchBredEggResponse> {
	return await withTransaction(async (session) => {
		const { userId } = owner;
		const egg = await PetBreedingModel.findOneAndUpdate(
			{ _id: eggId, readyAt: { $lte: now }, state: "growing", userId },
			{ $set: { hatchedAt: now, state: "hatched" } },
			{ session }
		).lean<EggRow>();
		if (!egg) {
			throw await notHatched(userId, eggId, session);
		}
		const { pet, species, unusual } = youngOf(egg.parents, now);
		const rarity = petRarity(pet.genes);
		const def = await ensurePetDef(species, rarity, session);
		const earned = await earnedAtHatch(userId, rarity, session);
		const ids = await grantItems(owner, def._id, 1, session, {
			cause: {
				activity: "pet-breeding",
				origin: "craft",
				ref: { id: String(egg._id), type: "PetBreeding" },
			},
			pet: { ...pet, ...earned },
			unusual,
		});
		await recordUnboxed(owner, itemRefs(ids, def._id), "web", session);
		const ref = { id: egg._id, type: "PetBreeding" };
		await countSitePetTask({ now, ref, userId }, "pet_hatch", session);
		const [id] = ids;
		const row =
			id &&
			(await InventoryItemModel.findById(id, PET_ROW_FIELDS, {
				session,
			}).lean<PetRow>());
		const hatched = id && (await ownPet(userId, id, session));
		if (!(row && isNumbered(row) && hatched)) {
			throw itemNotFound();
		}
		await PetBreedingModel.updateOne(
			{ _id: egg._id },
			{ $set: { young: bredPetOf(row) } },
			{ session }
		);
		return { pet: hatched };
	});
}

/** Tell every player whose egg is ready, once. Returns how many were told. */
export async function tellReadyEggs(
	signal: AbortSignal,
	now = new Date()
): Promise<number> {
	const tellOne = () =>
		withTransaction(async (session) => {
			const egg = await PetBreedingModel.findOneAndUpdate(
				{ noticeAt: null, readyAt: { $lte: now }, state: "growing" },
				{ $set: { noticeAt: now } },
				{ session }
			).lean<EggRow & { userId: mongoose.Types.ObjectId }>();
			if (!egg) {
				return false;
			}
			await notify(
				{
					category: "items",
					href: "/pets/breeding",
					message: "The egg of your two pets is ready to hatch.",
					recipientId: egg.userId,
					title: "Your egg is ready",
					type: "pets.eggReady",
				},
				session
			);
			return true;
		});
	let told = 0;
	// biome-ignore lint/performance/noAwaitInLoops: one egg and its notification at a time
	while (!signal.aborted && (await tellOne())) {
		told += 1;
	}
	return told;
}
