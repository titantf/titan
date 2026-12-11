// The flair catalogue without zod, for client bundles
// (`@hype/contracts/flair` re-exports it next to its schemas).
//
// Flair is the profile cosmetics a player wears on the site: an avatar hat,
// an avatar frame, an avatar backdrop, a nameplate behind the name in lists, a
// profile effect, a profile banner, a name style and a medal next to the name.
// All art is drawn in CSS and inline SVG by the web app
// (apps/web/src/components/flair); this list holds ids, names and how to get
// each one (`source`). Some items are sold for credits in the shop; the rest
// are earned: by hours played, battle pass levels, achievements and
// contracts, by a season's contracts, on a birthday, or from the legacy
// roster.
//
// A season item is not sold or given away: it is earned by turning in that
// season's contracts while the season is open (`contracts` on the season),
// and it is kept afterwards. Only the contract turn-in on the server may write
// that unlock (apps/server/src/services/flair/season.ts).
//
// A medal (kind `badge`) is not sold either: it is a legacy medal of a Titan 2
// player, read from the legacy roster (./flair-legacy). Birthday hats:
// ./flair-birthday.
//
// Split by responsibility: ./flair-source (how an item is got, prices, the
// earned table), ./flair-item (kinds, seasons, the item builder),
// ./flair-items-avatar and ./flair-items-profile (the lists), ./flair-legacy
// (the medals' rules). This file joins them and answers lookups; import from
// here.
import { BIRTHDAY_FLAIR } from "./flair-birthday";
import type { FlairItem, FlairKind } from "./flair-item";
import { FLAIR_KINDS } from "./flair-item";
import { AVATAR_FLAIR } from "./flair-items-avatar";
import { PROFILE_FLAIR } from "./flair-items-profile";
import { cleanBadgeYear, LEGACY_BADGE_TITAN2 } from "./flair-legacy";
import type { FlairSourceKind } from "./flair-source";

export * from "./flair-item";
export * from "./flair-legacy";
export * from "./flair-source";

export const FLAIR: readonly FlairItem[] = [
	...AVATAR_FLAIR,
	...PROFILE_FLAIR,
	...BIRTHDAY_FLAIR,
];

/** Longest item id (request validation). */
export const FLAIR_ITEM_ID_MAX = 64;

/**
 * What a player wears: one item id per kind, or none. `badgeYear` is the
 * year on a worn Titan 2 Legacy medal; only the server writes it, from the
 * legacy roster, and it is dropped with any other badge.
 */
export type FlairLoadout = Partial<Record<FlairKind, string>> & {
	badgeYear?: number;
};

const BY_ID = new Map(FLAIR.map((i) => [i.id, i]));

/** The catalogue entry for `id`, if any. */
export const findFlairItem = (id: string): FlairItem | undefined =>
	BY_ID.get(id);

/** Items of one kind, in catalogue order. */
export const flairOfKind = (kind: FlairKind): FlairItem[] =>
	FLAIR.filter((i) => i.kind === kind);

/** True for a season item: earned with its season's contracts, never sold. */
export const isSeasonFlair = (i: Pick<FlairItem, "season">): boolean =>
	i.season !== undefined;

/** Season items, in catalogue order. */
export const SEASON_FLAIR: readonly FlairItem[] = FLAIR.filter(isSeasonFlair);

/** Ids of the seasons that have a Flair reward; a contract may name one. */
export const SEASON_IDS: readonly string[] = [
	...new Set(FLAIR.flatMap((i) => (i.season ? [i.season.id] : []))),
];

/** True while the item's season is open at `now` (UTC milliseconds). */
export const seasonOpen = (
	i: Pick<FlairItem, "season">,
	now: number
): boolean =>
	i.season !== undefined && now >= i.season.from && now < i.season.until;

/** Shop price in credit cents, or null for an item that is not sold. */
export const flairPriceCents = (i: Pick<FlairItem, "source">): number | null =>
	i.source.kind === "shop" ? i.source.cents : null;

/**
 * True only for a shop item: the one kind that may ever be traded, listed on
 * the Marketplace or refunded for credits. Earned and season items can be
 * farmed (idle play time, kills with a second account), so letting them turn
 * into credits would make farming pay; medals and birthday hats are never
 * sold. Every trade, listing or refund path must ask this first (Security
 * review of Flair sources, 30 Nov 2026).
 */
export const flairTradeable = (i: Pick<FlairItem, "source">): boolean =>
	i.source.kind === "shop";

/** Items of one source, in catalogue order. */
export const flairOfSource = (kind: FlairSourceKind): FlairItem[] =>
	FLAIR.filter((i) => i.source.kind === kind);

/**
 * A stored or sent loadout cleaned to known ids of the right kind. Anything
 * else (an id that left the catalogue, a hat id in the frame slot, a non
 * string) is dropped, so the clients only ever draw known art. `badgeYear`
 * stays only next to a worn Titan 2 Legacy medal and only as a real year.
 */
export function cleanLoadout(raw: unknown): FlairLoadout {
	const out: FlairLoadout = {};
	if (!raw || typeof raw !== "object") {
		return out;
	}
	const record = raw as Record<string, unknown>;
	for (const kind of FLAIR_KINDS) {
		const id = record[kind];
		if (typeof id === "string" && BY_ID.get(id)?.kind === kind) {
			out[kind] = id;
		}
	}
	const year = cleanBadgeYear(record.badgeYear);
	if (out.badge === LEGACY_BADGE_TITAN2 && year !== undefined) {
		out.badgeYear = year;
	}
	return out;
}

/** True when nothing is equipped. */
export const isEmptyLoadout = (loadout: FlairLoadout | null | undefined) =>
	!loadout || FLAIR_KINDS.every((kind) => loadout[kind] === undefined);
