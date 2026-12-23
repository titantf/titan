// A Gift Wrap present (#1351) as tiles and the inspect view show it: until
// it is unwrapped, a player who did not wrap it sees the present, not the
// item inside (its name, picture, quality, level, gift mark, Unusual effect,
// wear and the serial of its history page stay hidden).
// The player who wrapped it still sees the item.
import {
	type ItemWrapView,
	PRESENT_IMAGE,
	PRESENT_NAME,
	presentFrom,
} from "@hype/contracts/gift-wrap";
import type { ItemGiftView } from "@hype/contracts/item-origin";
import type { UnusualEffectView } from "@hype/contracts/unusual-effects";
import type { WeaponWear } from "@hype/contracts/weapon-wear";

interface PresentLike {
	description?: string;
	function?: string | null;
	gift?: ItemGiftView | null;
	image: string;
	itemId?: string | null;
	level?: number | null;
	limited?: boolean;
	name: string;
	quality: string;
	serial?: number | null;
	type?: string | null;
	typeExplanation?: string | null;
	unusual?: UnusualEffectView | null;
	wear?: WeaponWear | null;
	wrap?: ItemWrapView | null;
}

/** The copy as shown: the present in place of a hidden item, else itself. */
export function asPresent<T extends PresentLike>(item: T): T {
	if (!item.wrap || item.wrap.self) {
		return item;
	}
	// Same fields, other values: the cast only widens the literal back to T.
	return {
		...item,
		description: `${presentFrom(item.wrap)}. Unwrap it to see what is inside.`,
		function: "",
		gift: null,
		image: PRESENT_IMAGE,
		itemId: "",
		level: null,
		limited: false,
		name: PRESENT_NAME,
		quality: "Uncommon",
		serial: null,
		type: "Present",
		typeExplanation: null,
		unusual: null,
		wear: null,
	} as T;
}
