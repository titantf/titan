// The item picture of a Workshop item (#1364). The Workshop thumbnail is the
// submission's card on the Workshop and nothing else: it is never the item's
// picture. When a submission is accepted, its store item gets the picture
// items of its kind already use:
// - "drawn": the shared picture of its type, which the site draws from the
//   item's own name and colour (apps/web/src/components/items/generated-art:
//   a name tag with its words, dye cans, a horn, a record), like every other
//   name tag, dye, call, cry and song in the shop;
// - "text": no picture; text items (./item-effects) are drawn from their own
//   text and colour, like the shop's Chat Bubbles;
// - "own": every other kind (emotes, sprays, weapons, ...) has art of its
//   own, which the creator gives as the submission's item picture.
// An "own" kind with no item picture cannot be generated: the accept is
// refused with `problem` and staff are told, never the thumbnail instead.
import { itemEffectOf } from "./item-effects";

/** The shared picture of each drawn type (the old site's generic pictures). */
export const DRAWN_ITEM_IMAGES: Readonly<Record<string, string>> = {
	"Battle Call": "images/items/battle_cry.png",
	"Chat Dye": "images/items/chat_paint.png",
	"Death Cry": "images/items/death_sound.png",
	"Dispenser Theme": "images/items/dispenser_music_2.png",
	"Limited Name Tag": "images/items/name_tag.png",
	"Medic Cry": "images/items/medic_call.png",
	"Name Dye": "images/items/name_paint.png",
	"Name Tag": "images/items/name_tag.png",
	"Player Title": "images/items/name_tag.png",
	REM: "images/items/rem.png",
	"Signature Name Tag": "images/items/name_tag.png",
	"Spawn Music": "images/items/rem.png",
	"Upgrade Station Music": "images/items/rem.png",
};

export type WorkshopItemImage =
	| { how: "drawn" | "own" | "text"; image: string; problem: null }
	| { how: null; image: null; problem: string };

/**
 * The store item picture of an accepted Workshop item of `type` (pure).
 * `itemImage` is the submission's own item picture; the thumbnail is not an
 * input on purpose.
 */
export function workshopItemImage(
	type: string | null | undefined,
	itemImage: string | null | undefined
): WorkshopItemImage {
	const kind = (type ?? "").trim();
	const drawn = DRAWN_ITEM_IMAGES[kind];
	if (drawn) {
		return { how: "drawn", image: drawn, problem: null };
	}
	if (itemEffectOf(kind)) {
		return { how: "text", image: "", problem: null };
	}
	const own = (itemImage ?? "").trim();
	if (own) {
		return { how: "own", image: own, problem: null };
	}
	return {
		how: null,
		image: null,
		problem: `A ${kind || "item"} needs its own item picture, and the submission has none (the Workshop thumbnail is not used as the item picture).`,
	};
}

/**
 * Whether a store item's picture came from its submission and has to go: the
 * Workshop thumbnail on any kind, and the submission's own item picture on a
 * kind that is drawn or text. A picture staff set by hand is neither.
 */
export function isSubmissionPicture(
	type: string | null | undefined,
	current: string | null | undefined,
	submission: { itemImage?: string | null; thumbnail?: string | null }
): boolean {
	const shown = (current ?? "").trim();
	if (!shown) {
		return false;
	}
	if (shown === (submission.thumbnail ?? "").trim()) {
		return true;
	}
	const { how } = workshopItemImage(type, submission.itemImage);
	return (
		(how === "drawn" || how === "text") &&
		shown === (submission.itemImage ?? "").trim()
	);
}
