// What the inventory list and the inspect view show on one copy besides its
// definition: its gift origin ("Gifted by <player>", ./item-gifts.ts) and,
// for a Gift Wrap present (#1351), who wrapped it; and the serial that links
// it to its history page (#1402); the paint of a painted name tag or title
// (#1357); the effect of an Unusual title (#1449); the wear of a kept MvM
// weapon (#1599); and whose head a Bounty Head is (#52,
// ../bounty-heads/view.ts). Read side only; wrapping and unwrapping are in
// ./gift-wrap.ts, painting in ./paint.ts.
import type { BountyHead } from "@hype/contracts/bounty-head";
import {
	GIFT_WRAP_FUNCTION,
	type ItemWrapView,
} from "@hype/contracts/gift-wrap";
import type { ItemGiftView } from "@hype/contracts/item-origin";
import type { ItemPaintView } from "@hype/contracts/item-paint";
import { unusualView } from "@hype/contracts/unusual-effect-list";
import type { UnusualEffectView } from "@hype/contracts/unusual-effects";
import { type WeaponWear, weaponWear } from "@hype/contracts/weapon-wear";
import type { mongoose } from "@hype/db";

import { bountyHeadViews, type StoredBountyHead } from "../bounty-heads/view";
import type { HistoryViewer } from "./history-players";
import { giftViews, type OriginRead } from "./item-gifts";

type Id = string | mongoose.Types.ObjectId;

/** `InventoryItem.wrap` as read back. */
export interface WrapRead {
	at: Date | string;
	by: Id;
}

/** `InventoryItem.paint` as read back. */
export interface PaintRead {
	at?: Date | string | null;
	key: string;
	spec: string;
}

/** The part of `InventoryItem.weapon` its wear is read from. */
export interface WeaponRead {
	durability?: number | null;
	maxDurability?: number | null;
	source: string;
}

/** The per-copy fields a mark is read from. */
export interface MarkRead {
	bountyHead?: StoredBountyHead | null;
	origin?: OriginRead | null;
	paint?: PaintRead | null;
	serial?: number | null;
	/** Unusual effect id (#1449). */
	unusual?: number | null;
	/** A kept MvM weapon (#1348). */
	weapon?: WeaponRead | null;
	wrap?: WrapRead | null;
}

/** The marks of one copy as the API sends them. */
export interface CopyMarks {
	/** How this copy was given (#1053). */
	gift?: ItemGiftView | null;
	/** Whose head a Bounty Head is (#52). */
	head?: BountyHead | null;
	/** A Paint Can's colour on a name tag or title (#1357). */
	paint?: ItemPaintView | null;
	/** Its history page, `/item/<serial>` (#1402). */
	serial?: number | null;
	/** The effect of an Unusual title (#1449). */
	unusual?: UnusualEffectView | null;
	/** Wear of a kept robot or giant weapon (#1599). */
	wear?: WeaponWear | null;
	/** A Gift Wrap present (#1351). */
	wrap?: ItemWrapView | null;
}

/**
 * The API view of each copy's wrap, in order (null where it is no present).
 * The wrapper is named like a gift giver (./item-gifts.ts): hidden when their
 * profile or inventory is private. `self` is true only for the player who
 * wrapped it: everyone else, the owner's visitors too, sees the present.
 */
export async function wrapViews(
	rows: readonly Pick<MarkRead, "wrap">[],
	viewer: HistoryViewer | null
): Promise<(ItemWrapView | null)[]> {
	if (!rows.some((r) => r.wrap)) {
		return rows.map(() => null);
	}
	const givers = await giftViews(
		rows.map((r) =>
			r.wrap
				? { at: r.wrap.at, giverId: String(r.wrap.by), kind: "gift" }
				: null
		),
		viewer
	);
	return rows.map((r, i) =>
		r.wrap
			? {
					at: new Date(r.wrap.at).toISOString(),
					by: givers[i]?.giver ?? null,
					self: viewer !== null && String(r.wrap.by) === String(viewer.id),
				}
			: null
	);
}

/** The API view of a copy's paint (null when it is not painted). */
export const paintView = (
	paint: PaintRead | null | undefined
): ItemPaintView | null =>
	paint?.key && paint.spec
		? {
				at: new Date(paint.at ?? 0).toISOString(),
				key: paint.key,
				spec: paint.spec,
			}
		: null;

/**
 * Gift origin, paint, serial, Unusual effect, weapon wear and Gift Wrap of
 * each copy, in order, as `viewer` sees them. A present someone else wrapped
 * has no serial: its history page names the item inside.
 */
export async function copyMarks(
	rows: readonly MarkRead[],
	viewer: HistoryViewer | null
): Promise<CopyMarks[]> {
	const [gifts, wraps, heads] = await Promise.all([
		giftViews(
			rows.map((r) => r.origin),
			viewer
		),
		wrapViews(rows, viewer),
		bountyHeadViews(rows.map((r) => r.bountyHead)),
	]);
	return rows.map((row, i) => {
		const wrap = wraps[i] ?? null;
		const hidden = wrap !== null && !wrap.self;
		return {
			gift: gifts[i] ?? null,
			head: heads[i] ?? null,
			// A present hides what is inside, its paint and effect too.
			paint: hidden ? null : paintView(row.paint),
			serial: hidden ? null : (row.serial ?? null),
			unusual: hidden ? null : unusualView(row.unusual),
			wear: hidden || !row.weapon ? null : weaponWear(row.weapon),
			wrap,
		};
	});
}

/** Only the marks a copy has: the list leaves the others out. */
export const shownMarks = (marks: CopyMarks | undefined): CopyMarks => ({
	...(marks?.gift ? { gift: marks.gift } : {}),
	...(marks?.head ? { head: marks.head } : {}),
	...(marks?.paint ? { paint: marks.paint } : {}),
	...(marks?.serial ? { serial: marks.serial } : {}),
	...(marks?.unusual ? { unusual: marks.unusual } : {}),
	...(marks?.wear ? { wear: marks.wear } : {}),
	...(marks?.wrap ? { wrap: marks.wrap } : {}),
});

/**
 * The Gift Wrap is used from the item it wraps (the inspect view's Wrap
 * button), not on its own: its inspect view has no main button.
 */
export const isGiftWrap = (view: { function: string }): boolean =>
	view.function === GIFT_WRAP_FUNCTION;
