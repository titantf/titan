// What a bulk job gave: one `bulk_job_drops` row per item, Unusual effect,
// paint and Shiny mark (#313), or per pet (#1997), and the job's best item. Both
// are written in the transaction of the group that gave them (./engine.ts).
import type { BulkDrop } from "@hype/contracts/bulk-jobs";
import { ITEM_QUALITIES, type ItemQuality } from "@hype/contracts/items";
import type { PetCopyView } from "@hype/contracts/pets/copy-view";
import { BULK_JOB_KEEP_MS, BulkJobDropModel } from "@hype/db";

import { plainItem } from "../inventory/plain-item";
import { shinyMark } from "../inventory/shiny";
import type { BulkGain, ObjectId, Session } from "./types";

/**
 * The value as it goes over the wire. An absent optional field would be saved
 * as null, which the response schemas refuse.
 */
export const stored = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** An Unusual pet (#1949) comes before one with a small effect. */
const effectRank = ({ pet, unusual }: Pick<BulkDrop, "pet" | "unusual">) => {
	if (pet && unusual) {
		return 2;
	}
	return unusual || pet?.effect ? 1 : 0;
};

/** Sort values: the order a Golden Key picks by (inventory/better-roll.ts). */
export const dropRank = ({
	item,
	pet,
	shiny,
	unusual,
}: Pick<BulkDrop, "item" | "pet" | "shiny" | "unusual">) => ({
	price: item.price,
	qualityRank: ITEM_QUALITIES.indexOf(item.quality as ItemQuality),
	unusualRank: effectRank({ pet, unusual }) + (shiny ? 1 : 0),
});

/** Sorts drops, the best one first. */
export function byWorth(a: BulkDrop, b: BulkDrop): number {
	const left = dropRank(a);
	const right = dropRank(b);
	return (
		right.qualityRank - left.qualityRank ||
		right.unusualRank - left.unusualRank ||
		right.price - left.price
	);
}

/** The better of two drops; `a` on a tie, so the first one found stays. */
const better = (a: BulkDrop, b: BulkDrop): BulkDrop =>
	byWorth(a, b) > 0 ? b : a;

/** The best single item of `best` so far and the new `drops`. */
export function bestDrop(
	best: BulkDrop | null,
	drops: readonly BulkDrop[]
): BulkDrop | null {
	let kept = best;
	for (const drop of drops) {
		const one = { ...drop, count: 1 };
		kept = kept ? better(kept, one) : one;
	}
	return kept;
}

function dropKey(gain: BulkGain): string {
	const { bonus, copyId, item, paint, shiny, unusual, weaponName } = gain;
	if (copyId) {
		return `copy:${copyId}`;
	}
	const effect = unusual ? `:u${unusual.id}` : "";
	const rolled = weaponName ? `:w:${weaponName}` : "";
	const coat = paint ? `:p:${paint.spec}` : "";
	const mark = shiny ? ":shiny" : "";
	return `${item.itemId}${effect}${rolled}${coat}${mark}${bonus ? ":bonus" : ""}`;
}

/** The paint as a row keeps it: absent on plain copies. */
export const paintMark = (paint: BulkGain["paint"]): Pick<BulkDrop, "paint"> =>
	paint ? { paint } : {};

/** What only a row of one copy has. */
export const ownCopy = ({
	copyId,
	eggImage,
	pet,
}: {
	copyId?: string | null;
	eggImage?: string | null;
	pet?: PetCopyView | null;
}): Pick<BulkDrop, "copyId" | "eggImage" | "pet"> => ({
	...(copyId ? { copyId } : {}),
	...(eggImage ? { eggImage } : {}),
	...(pet ? { pet } : {}),
});

/** Adds up the same items: one drop per key, with the best level. */
export function tallyDrops(gains: readonly BulkGain[]): BulkDrop[] {
	const drops = new Map<string, BulkDrop>();
	for (const gain of gains) {
		const key = dropKey(gain);
		const count = gain.count ?? 1;
		const level = gain.level ?? null;
		const drop = drops.get(key);
		if (!drop) {
			drops.set(key, {
				bonus: gain.bonus ?? false,
				...ownCopy(gain),
				count,
				// A row stands for every copy of the item, not for the first one.
				item: plainItem(gain.item),
				key,
				level,
				...paintMark(gain.paint),
				...shinyMark(gain.shiny),
				unusual: gain.unusual ?? null,
			});
			continue;
		}
		drop.count += count;
		if (level !== null) {
			drop.level = Math.max(level, drop.level ?? level);
		}
	}
	return [...drops.values()];
}

/** Adds `drops` to the job's rows. */
export async function saveDrops(
	jobId: ObjectId,
	drops: readonly BulkDrop[],
	session: Session
): Promise<void> {
	if (drops.length === 0) {
		return;
	}
	// The end of the job sets it again on every row, to the day the job goes.
	const expiresAt = new Date(Date.now() + BULK_JOB_KEEP_MS);
	await BulkJobDropModel.bulkWrite(
		drops.map((drop) => ({
			updateOne: {
				filter: { jobId, key: drop.key },
				update: {
					$inc: { count: drop.count },
					...(drop.level === null ? {} : { $max: { level: drop.level } }),
					$set: { expiresAt },
					$setOnInsert: {
						bonus: drop.bonus,
						...ownCopy(drop),
						item: stored(drop.item),
						...dropRank(drop),
						...paintMark(drop.paint),
						...shinyMark(drop.shiny),
						...(drop.unusual ? { unusual: drop.unusual.id } : {}),
					},
				},
				upsert: true,
			},
		})),
		{ session }
	);
}
