// The Wardrobe catalogue without zod, for client bundles
// (`@hype/contracts/wardrobe` re-exports it next to its schemas).
//
// Avatar cosmetics bought with credits, which come from play time. Prices are
// set in hours of play (the agreed ladder) and turned into credits by one
// rate, so changing the rate reprices everything. The server is the single
// source: it charges `priceCents(item)` and serves this list from
// `GET /api/wardrobe`.

import { compactNumber, fullNumber, isCompact } from "./number-format";

/** Base earn rate: 1 gem per 3 active minutes at $0.30 a gem. Credits are cents. */
export const CREDIT_CENTS_PER_HOUR = 600;

export const WARDROBE_KINDS = ["stance", "taunt", "avatar", "unusual"] as const;
export type WardrobeKind = (typeof WARDROBE_KINDS)[number];

/** The price ladder, in hours of play. */
export const HOURS: Record<WardrobeKind, number> = {
	avatar: 25,
	stance: 3,
	taunt: 10,
	unusual: 60,
};

export const KIND_LABEL: Record<WardrobeKind, string> = {
	avatar: "Animated avatar",
	stance: "Stance",
	taunt: "Taunt loop",
	unusual: "Unusual effect",
};

export interface WardrobeItem {
	blurb: string;
	/** Loop the preview plays, when there is one. */
	clip?: string;
	id: string;
	/** Still for the tile (apps/web/public/wardrobe). */
	image: string;
	kind: WardrobeKind;
	name: string;
}

const stance = (n: number, name: string, blurb: string): WardrobeItem => ({
	blurb,
	id: `stance-${n}`,
	image: `/wardrobe/pose-${n}.webp`,
	kind: "stance",
	name,
});

export const WARDROBE: readonly WardrobeItem[] = [
	stance(1, "At Ease", "Weight on one leg, hands loose. The calm default."),
	stance(2, "Hunker Down", "Low and coiled, ready to bolt."),
	stance(3, "Strut", "Mid-step, all swagger."),
	stance(4, "Kick Step", "Arms crossed, one knee up."),
	stance(5, "Applause", "For when somebody earned it."),
	stance(6, "Open Arms", "Come at me."),
	stance(7, "Lunge", "Leaning in for the next fight."),
	stance(8, "Wave", "A friendly hello on your profile."),
	{
		blurb: "Your avatar dances the Kazotsky Kick on a loop.",
		clip: "/wardrobe/taunt-kazotsky.webm",
		id: "taunt-kazotsky",
		image: "/wardrobe/taunt-kazotsky.webp",
		kind: "taunt",
		name: "Kazotsky Kick",
	},
	{
		blurb: "Your avatar laughs every time someone opens your profile.",
		clip: "/wardrobe/avatar-laugh.webm",
		id: "avatar-laugh",
		image: "/wardrobe/avatar-laugh.webp",
		kind: "avatar",
		name: "Last Laugh",
	},
	{
		blurb: "Flames lick up from your hat, everywhere your avatar shows.",
		clip: "/wardrobe/unusual-burning-flames.webm",
		id: "unusual-burning-flames",
		image: "/wardrobe/unusual-burning-flames.webp",
		kind: "unusual",
		name: "Burning Flames",
	},
	{
		blurb: "A heart circles your head.",
		id: "unusual-circling-heart",
		image: "/wardrobe/unusual-circling-heart.webp",
		kind: "unusual",
		name: "Circling Heart",
	},
	{
		blurb: "A small storm follows you around.",
		id: "unusual-blizzardy-storm",
		image: "/wardrobe/unusual-blizzardy-storm.webp",
		kind: "unusual",
		name: "Blizzardy Storm",
	},
];

/** Longest item id (request validation). */
export const WARDROBE_ITEM_ID_MAX = 64;

export const priceCents = (item: Pick<WardrobeItem, "kind">): number =>
	HOURS[item.kind] * CREDIT_CENTS_PER_HOUR;

/** The catalogue entry for `id`, if any. */
export const findWardrobeItem = (id: string): WardrobeItem | undefined =>
	WARDROBE.find((item) => item.id === id);

/** "6 h 40 m", "45 m", "3 h", "1,250 h 5 m", "162.7M h" (no minutes from 10K h). */
export function formatPlay(hours: number): string {
	const total = Math.max(0, Math.ceil(hours * 60));
	const h = Math.floor(total / 60);
	const m = total % 60;
	if (h === 0) {
		return `${m} m`;
	}
	if (isCompact(h)) {
		return `${compactNumber(h)} h`;
	}
	return m === 0 ? `${fullNumber(h)} h` : `${fullNumber(h)} h ${m} m`;
}

/** How far the balance is toward an item, and the play left. */
export function progressToward(
	item: Pick<WardrobeItem, "kind">,
	balanceCents: number
) {
	const price = priceCents(item);
	const left = Math.max(0, price - balanceCents);
	return {
		hoursLeft: left / CREDIT_CENTS_PER_HOUR,
		percent: Math.min(100, (balanceCents / price) * 100),
		ready: left === 0,
	};
}
