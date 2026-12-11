// Pure rules for workshop submissions (no DB access).
import {
	designerKindForItemType,
	designFunction,
} from "@hype/contracts/workshop-designer";

/** Gems needed to open the submission form (legacy: checked, never charged). */
export const SUBMISSION_GEMS_REQUIRED = 10;
/** Legacy page size. */
export const WORKSHOP_PAGE_SIZE = 30;

/* ------------------------------- pure rules ------------------------------- */

/** Legacy star rating: pct only counts when total > 5; stars at >0/20/40/60/80. */
export function ratingSummary(yes: number, no: number) {
	const total = yes + no;
	const pct = total > 5 ? (yes / total) * 100 : 0;
	const stars = [0, 20, 40, 60, 80].filter((t) => pct > t).length;
	return {
		enough: total > 5,
		no,
		percentage: Math.round(pct * 100) / 100,
		stars,
		total,
		yes,
	};
}

/**
 * The store item's `function` (legacy item_function), what staff copy into
 * the item: Name Tag / Chat Dye `<hex>`, Name Dye `<red>,<blu>` (the game
 * reads RED first; this wrote `blu,red` until 1 Dec 2026), the eight text
 * kinds `<hex>|<text>`, a sound `<sound>`, a Dispenser Theme
 * `<sound>,<loop seconds>`, anything else ''. One format per kind, defined
 * by `designFunction` (@hype/contracts/workshop-designer).
 */
export function deriveItemFunction(
	itemType: string,
	designer: {
		chatdyeColor?: string;
		/** The colour of a text kind. */
		color?: string;
		durationMs?: number;
		namedyeBlu?: string;
		namedyeRed?: string;
		nametagColor?: string;
		soundName?: string;
		text?: string;
	}
): string {
	const kind = designerKindForItemType(itemType);
	if (!kind) {
		return "";
	}
	// The old colour fields of the two one-colour kinds.
	const legacy = { color: designer.chatdyeColor, tag: designer.nametagColor };
	const own = legacy[kind.needs as keyof typeof legacy];
	return designFunction(kind, {
		color: designer.color ?? own,
		durationMs: designer.durationMs,
		dyeBlu: designer.namedyeBlu,
		dyeRed: designer.namedyeRed,
		soundName: designer.soundName,
		text: designer.text,
	});
}

/**
 * List sorts, each served by a `{ deleted, <key>, _id }` index. top = net
 * score (upvotes minus downvotes); best = the lower bound of the Wilson
 * interval of the upvote share (./social-rules), so 3 of 3 does not beat 90
 * of 100; favourites = most favourited. worst and unpopular are no longer
 * offered by the site and stay for old links (worst = lowest net score).
 */
export const SORTS = {
	"A-Z": "title",
	best: "-voteBest",
	favourites: "-favouriteCount",
	new: "-createdAt",
	old: "createdAt",
	popular: "-views",
	top: "-voteScore",
	unpopular: "views", // legacy bug (DESC) fixed
	worst: "voteScore",
	"Z-A": "-title",
} as const;
export type WorkshopSort = keyof typeof SORTS;
