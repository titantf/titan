// Every random farm outcome (found seeds, seed back, item drops), drawn with
// the crypto RNG of @hype/db/lib/fair. Tests pass their own `FarmRng`.
import type { FarmCrop, FarmCropId } from "@hype/contracts/farm-catalog";
import { FARM_CROPS, FARM_RULES } from "@hype/contracts/farm-catalog";
import { StoreItemModel } from "@hype/db";
import { pickWeighted, randomFloat, randomInt } from "@hype/db/lib/fair";

import type { ObjectId, Session } from "./plot";

export interface FarmRng {
	/** Float in [0, 1). */
	float: () => number;
	/** Integer in [min, max). */
	int: (min: number, max: number) => number;
}

export const FAIR_RNG: FarmRng = { float: randomFloat, int: randomInt };

/** A seed by `findWeight` (check-in and play-time finds). */
export const rollSeed = (rng: FarmRng): FarmCropId =>
	pickWeighted(FARM_CROPS, (c) => c.findWeight, rng.float()).id;

/** One play-time roll: a seed one time in `playFindOdds`. */
export const rollPlayFind = (rng: FarmRng): FarmCropId | null =>
	rng.int(0, FARM_RULES.playFindOdds) === 0 ? rollSeed(rng) : null;

/** A harvest gives a seed of the same crop back `seedBackPercent` in 100. */
export const rollSeedBack = (rng: FarmRng): boolean =>
	rng.int(0, 100) < FARM_RULES.seedBackPercent;

/** Whether a harvest of `crop` drops an item (`itemPermille` in 1,000). */
export const rollItemDrop = (rng: FarmRng, crop: FarmCrop): boolean =>
	rng.int(0, 1000) < crop.itemPermille;

const EXP_PACK = /exppack/iu;
const NOT_DROPPED = /gift|exppack|fragment|plus|chest/iu;
/** The cosmetic pool: cheap, ordinary hats and misc items. */
const COSMETIC_QUALITIES = ["Common", "Uncommon"];

/**
 * The item of a drop: half the time the cheapest EXP pack, otherwise a
 * random Common or Uncommon cosmetic. Falls back to the other pool when one
 * is empty; null when the catalogue has neither.
 */
export async function rollDropItem(
	rng: FarmRng,
	session: Session
): Promise<{ id: ObjectId; name: string } | null> {
	const expPack = () =>
		StoreItemModel.findOne(
			{ function: EXP_PACK, price: { $gt: 0 } },
			{ name: 1 },
			{ session }
		)
			.sort({ price: 1, _id: 1 })
			.lean<{ _id: ObjectId; name: string }>();
	const cosmetic = async () => {
		const filter = {
			function: { $not: NOT_DROPPED },
			price: { $gt: 0 },
			quality: { $in: COSMETIC_QUALITIES },
			type: "Cosmetic",
		};
		const count = await StoreItemModel.countDocuments(filter, { session });
		if (count === 0) {
			return null;
		}
		return await StoreItemModel.findOne(filter, { name: 1 }, { session })
			.sort({ _id: 1 })
			.skip(rng.int(0, count))
			.lean<{ _id: ObjectId; name: string }>();
	};
	const order = rng.int(0, 2) === 0 ? [expPack, cosmetic] : [cosmetic, expPack];
	for (const pickPool of order) {
		// biome-ignore lint/performance/noAwaitInLoops: the second pool is a fallback
		const item = await pickPool();
		if (item) {
			return { id: item._id, name: item.name };
		}
	}
	return null;
}
