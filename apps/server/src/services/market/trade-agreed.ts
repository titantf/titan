// What the items of a trade offer had when it was sent. Nothing is held while an
// offer waits, so an owner can still take the paint off an item in it, move its
// kills to another copy or wear a weapon down. The offer keeps what each copy
// had (`TradeItem.agreed`), and the swap (./trade-execute.ts) compares. A live
// trade does the same with ./live-trade-looks.ts, where any change counts but
// new kills and a little wear; here a copy may gain something in the days an
// offer is open, never lose it.
import { weaponWear } from "@hype/contracts/weapon-wear";
import { InventoryItemModel } from "@hype/db";

import type { MarkRead } from "../inventory/copy-marks";
import type { ObjectId, Session } from "./common";

/** `TradeItem.agreed`: only what an owner can take off or use up. */
interface AgreedCopy {
	customName?: string | null;
	customText?: string | null;
	/** Kills of a Strange copy. */
	kills?: number | null;
	/** The colour spec of its paint. */
	paint?: string | null;
	/** Units of an old stack. */
	quantity?: number | null;
	/** Percent of the normal size. */
	titleSize?: number | null;
	/** Durability left of a kept weapon, in percent. */
	wearPercent?: number | null;
}

/** The fields of a copy that `agreedOn` reads. */
export type AgreedRead = Pick<
	MarkRead,
	"customName" | "customText" | "paint" | "strange" | "titleSize" | "weapon"
> & { quantity?: number | null };

/** The same fields as a query's projection. */
export const AGREED_FIELDS = {
	customName: 1,
	customText: 1,
	paint: 1,
	quantity: 1,
	strange: 1,
	titleSize: 1,
	"weapon.durability": 1,
	"weapon.maxDurability": 1,
	"weapon.source": 1,
} as const;

/** What a copy has now, as an offer keeps it. */
export const agreedOn = (copy: AgreedRead): AgreedCopy => ({
	customName: copy.customName?.text,
	customText: copy.customText?.text,
	kills: copy.strange?.kills,
	paint: copy.paint?.spec,
	quantity: copy.quantity,
	titleSize: copy.titleSize?.percent,
	wearPercent: copy.weapon ? weaponWear(copy.weapon)?.percent : undefined,
});

const MARKS = ["customName", "customText", "paint", "titleSize"] as const;
const COUNTS = ["kills", "quantity"] as const;
/** Percent of its durability a weapon may lose in normal play before a deal ends. */
const WEAR_ALLOWED = 10;

/** Whether a weapon at `now` percent is far more worn than it was at `then`. */
export const farMoreWorn = (
	then: number | null | undefined,
	now: number | null | undefined
): boolean => (now ?? 0) + WEAR_ALLOWED < (then ?? 0);

/** Whether a copy lost something it had. `wear`: a far more worn weapon counts too. */
function lostSomething(
	then: AgreedCopy,
	now: AgreedCopy,
	wear: boolean
): boolean {
	return (
		MARKS.some((mark) => Boolean(then[mark]) && then[mark] !== now[mark]) ||
		COUNTS.some((count) => (now[count] ?? 0) < (then[count] ?? 0)) ||
		(wear && farMoreWorn(then.wearPercent, now.wearPercent))
	);
}

/**
 * Whether an item of the offer lost something since it was sent. Read in the
 * transaction of the swap, so a change at the same moment makes one of the two
 * start again. Wear counts only for what the partner gives: the partner sees
 * how worn the sender's weapon is when they accept, the sender does not. A row
 * without `agreed` (an older offer, a live trade) is not compared, and a copy
 * that is gone is for the item gateway to refuse.
 */
export async function hasLesserItem(
	items: readonly {
		agreed?: AgreedCopy | null;
		inventoryItemId: ObjectId;
		ownerId: ObjectId;
	}[],
	partnerId: ObjectId,
	session: Session
): Promise<boolean> {
	const kept = items.filter((item) => item.agreed);
	if (kept.length === 0) {
		return false;
	}
	const copies = await InventoryItemModel.find(
		{ _id: { $in: kept.map((item) => item.inventoryItemId) } },
		AGREED_FIELDS,
		{ session }
	).lean<(AgreedRead & { _id: ObjectId })[]>();
	const byId = new Map(copies.map((copy) => [String(copy._id), copy]));
	return kept.some(({ agreed, inventoryItemId, ownerId }) => {
		const copy = byId.get(String(inventoryItemId));
		return Boolean(
			agreed &&
				copy &&
				lostSomething(
					agreed,
					agreedOn(copy),
					String(ownerId) === String(partnerId)
				)
		);
	});
}
