// Hatching a pet egg (#1608): the egg is used up and one rolled pet comes out,
// both in one transaction, the way a chest opens. The egg leaves by a
// conditional delete, so it hatches once however often it is asked for. A special
// egg (#5430) hatches here too, but only from the incubator (./incubator).
import { PET_EGG_ITEM_TYPE } from "@hype/contracts/pets";
import { petGrownAt } from "@hype/contracts/pets/age";
import type { HatchPetResponse } from "@hype/contracts/pets/api";
import { petEggPool } from "@hype/contracts/pets/egg-pools";
import { petRarity } from "@hype/contracts/pets/genes";
import { specialEggOfItem } from "@hype/contracts/pets/special-eggs";
import { rollUnusualPet } from "@hype/contracts/pets/unusual-list";
import { pick, randomFloat } from "@hype/db/lib/fair";
import { withTransaction } from "@hype/db/lib/tx";

import { countSitePetTask } from "../../challenges/pet-tasks";
import { madeFrom } from "../../market/item-hold";
import { InventoryError, itemNotFound } from "../errors";
import { itemRefs, recordUnboxed } from "../found";
import {
	type ClientSession,
	consumeAndRelease,
	grantItems,
	type Id,
	loadOwned,
	type Owner,
} from "../items";
import { assertNotWrapped } from "../wrapped";
import { earnedAtHatch } from "./first-mythic";
import { ownPet } from "./list";
import { newPet } from "./new-pet";
import { ensurePetDef } from "./pet-def";

/** The effect of an Unusual pet (#1949), rolled apart from the genes. */
const rollEffect = () => rollUnusualPet(randomFloat);

/**
 * Use up one egg of `owner` for one pet of its pool, at the odds of ./odds.
 * `effectOf` is there for the tests: the real roll gives one pet in a hundred
 * an effect. `joined`: the transaction of a group of eggs
 * (services/bulk-jobs/eggs.ts). `saidOn`: the game server that prints the pet.
 */
export function hatchEgg(
	owner: Owner,
	eggId: Id,
	effectOf: () => number | undefined = rollEffect,
	joined?: ClientSession,
	saidOn: Id | null = null
): Promise<HatchPetResponse> {
	return hatch(owner, eggId, { effectOf, joined, saidOn, started: false });
}

/** Hatch a special egg that is back from the incubator, in that transaction. */
export const hatchStarted = (
	owner: Owner,
	eggId: Id,
	session: ClientSession
): Promise<HatchPetResponse> =>
	hatch(owner, eggId, { effectOf: rollEffect, joined: session, started: true });

function hatch(
	owner: Owner,
	eggId: Id,
	{
		effectOf,
		joined,
		saidOn = null,
		started,
	}: {
		effectOf: () => number | undefined;
		joined?: ClientSession;
		saidOn?: Id | null;
		started: boolean;
	}
): Promise<HatchPetResponse> {
	const run = async (session: ClientSession): Promise<HatchPetResponse> => {
		const { item, row } = await loadOwned(owner, eggId, session);
		if (item.type !== PET_EGG_ITEM_TYPE) {
			throw new InventoryError(
				400,
				"NOT_AN_EGG",
				"Only a pet egg can be hatched."
			);
		}
		assertNotWrapped(row, "hatched");
		if (!started && specialEggOfItem(item)) {
			throw new InventoryError(
				409,
				"EGG_NOT_STARTED",
				"This egg does not hatch right away. Start it on the Incubator page first."
			);
		}
		const used = await consumeAndRelease(owner, eggId, item._id, session, {
			event: "used",
			via: "opened",
		});
		const pool = petEggPool(item.function);
		const species = pick(pool.species);
		// After the egg is used up, so a second request never gets to a roll.
		const unusual = effectOf();
		const born = newPet(species, pool.odds, unusual !== undefined);
		const rarity = petRarity(born.genes);
		const pet = {
			...born,
			grownAt: petGrownAt(born.born),
			...(await earnedAtHatch(owner.userId, rarity, session)),
		};
		const def = await ensurePetDef(species, rarity, session);
		const ids = await grantItems(owner, def._id, 1, session, {
			cause: {
				origin: "chest",
				ref: { id: String(eggId), type: "InventoryItem" },
				saidOn,
				sourceItemId: item._id,
			},
			...madeFrom([used]),
			pet,
			unusual,
		});
		await recordUnboxed(owner, itemRefs(ids, def._id), "web", session);
		const ref = { id: eggId, type: "InventoryItem" };
		await countSitePetTask({ ref, userId: owner.userId }, "pet_hatch", session);
		const [id] = ids;
		const hatched = id && (await ownPet(owner.userId, id, session));
		if (!hatched) {
			throw itemNotFound();
		}
		return { eggId: String(eggId), eggImage: item.image, pet: hatched };
	};
	return withTransaction(run, { session: joined });
}
