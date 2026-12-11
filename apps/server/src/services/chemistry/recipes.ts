// Chemistry Set definitions: one StoreItem of type "Chemistry Set" and one
// ChemistryRecipe per (target item, rarity), created on demand the first time
// a set for that pair is dropped, bought or granted. Concurrent first
// creations make one definition (claim on the target, unique indexes as a
// backstop, the loser's transaction retries and finds the winner's).
import type { ChemistryRarity } from "@hype/contracts/chemistry-rules";
import {
	CHEMISTRY_RULES,
	CHEMISTRY_SET_TYPE,
	chemistrySetName,
} from "@hype/contracts/chemistry-rules";
import type { mongoose } from "@hype/db";
import { ChemistryRecipeModel, cleanItemName, StoreItemModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import type { ClientSession, Id, StoreItemDoc } from "../inventory/items";
import { claimDefinition, DefinitionRaceError } from "../inventory/variants";
import { ChemistryError } from "./errors";
import { isAllowedTarget } from "./targets";

type ObjectId = mongoose.Types.ObjectId;

export interface RecipeDoc {
	_id: ObjectId;
	copiesNeeded: number;
	rarity: string;
	setItemId: ObjectId;
	targetItemId: ObjectId;
}

export interface SetDefinition {
	recipe: RecipeDoc;
	set: StoreItemDoc;
}

/** The recipe of a set definition, or null when the item is not a set. */
export function recipeOfSet(
	setItemId: Id,
	session?: ClientSession
): Promise<RecipeDoc | null> {
	return ChemistryRecipeModel.findOne({ setItemId }, null, {
		session,
	}).lean<RecipeDoc>();
}

/**
 * The set definition for `target` in `rarity`, created when missing. The
 * target must be an allowed one (`isAllowedTarget`); callers pass a loaded
 * definition, never a client value.
 */
export async function findOrCreateSetDefinition(
	target: StoreItemDoc,
	rarity: ChemistryRarity,
	session: ClientSession
): Promise<SetDefinition> {
	if (!isAllowedTarget(target)) {
		throw new ChemistryError(
			400,
			"CHEMISTRY_TARGET_NOT_ALLOWED",
			"A Chemistry Set cannot name this item."
		);
	}
	const existing = await ChemistryRecipeModel.findOne(
		{ rarity, targetItemId: target._id },
		null,
		{ session }
	).lean<RecipeDoc>();
	if (existing) {
		const set = await StoreItemModel.findById(existing.setItemId, null, {
			session,
		}).lean<StoreItemDoc>();
		if (set) {
			return { recipe: existing, set };
		}
	}
	await claimDefinition(target._id, session);
	try {
		const [setDoc] = await StoreItemModel.create(
			[
				{
					description: "",
					function: "",
					image: target.image,
					isGiftable: true,
					isMarketable: true,
					isTradable: true,
					name: chemistrySetName(rarity, cleanItemName(target.name)),
					price: 0,
					quality: rarity,
					sale: 0,
					type: CHEMISTRY_SET_TYPE,
				},
			],
			{ session }
		);
		const set = setDoc?.toObject() as StoreItemDoc;
		const [recipeDoc] = await ChemistryRecipeModel.create(
			[
				{
					copiesNeeded: CHEMISTRY_RULES.copiesNeeded[rarity],
					rarity,
					setItemId: set._id,
					targetItemId: target._id,
				},
			],
			{ session }
		);
		return { recipe: recipeDoc?.toObject() as RecipeDoc, set };
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			throw new DefinitionRaceError("Concurrent set create; retrying", {
				cause: error,
			});
		}
		throw error;
	}
}
