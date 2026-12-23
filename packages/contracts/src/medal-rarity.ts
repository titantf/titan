// The rarity of every medal (titantf/titan#1478). The website, the launcher,
// the server and the game all read this one table: it is on each medal of
// medal-items.ts (`quality`) and on the medal's store item, which the server
// keeps the same (apps/server services/medals/rarity.ts).
//
// Rarer means harder to get. No medal is Common: every one has to be earned.
// Rarity only sets the colour, the label and the sorting. A medal has no
// price and never changes hands, so it pays nothing.
import type { ItemQuality } from "./items";

/**
 * Medals by rarity. A career or prestige medal counts by its tier or metal
 * alone ("career-3" is every grade of tier III, "prestige-0" every Bronze
 * step), and the item and card collectors share their ranks.
 */
const TABLE: readonly (readonly [ItemQuality, readonly string[]])[] = [
	[
		"Uncommon",
		[
			"career-1",
			"season-plain-0",
			"season-bronze-0",
			"season-end-level5",
			"collector-0",
			"collector-1",
			"contributor-1",
			"donor-1",
			"challenges-1",
			"smissmas-1",
			"secret-santa-joined",
			"legacy-3",
		],
	],
	[
		"Rare",
		[
			"career-2",
			"career-3",
			"season-silver-0",
			"season-end-level15",
			"season-rank-tin",
			"pass-number",
			"collector-2",
			"collector-3",
			"rebirth-1",
			"years-1",
			"contributor-2",
			"donor-2",
			"challenges-5",
			"contracts-s",
			"smissmas-12",
			"secret-santa-opened",
		],
	],
	[
		"Epic",
		[
			"career-4",
			"career-5",
			"prestige-0",
			"prestige-1",
			"season-gold-0",
			"season-end-level30",
			"season-end-top100",
			"season-rank-steel",
			"season-rank-bronze",
			"collector-4",
			"rebirth-2",
			"rebirth-3",
			"rebirth-4",
			"rebirth-5",
			"years-3",
			"contributor-3",
			"donor-3",
			"donor-4",
			"challenges-10",
			"contracts-ss",
			"contracts-sss",
			"smissmas-25",
			"secret-santa-gave",
		],
	],
	[
		"Legendary",
		[
			"career-6",
			"career-7",
			"prestige-2",
			"prestige-3",
			"season-spectrum-0",
			"season-spectrum-1",
			"season-spectrum-2",
			"season-spectrum-3",
			"season-end-level50",
			"season-end-top10",
			"season-rank-silver",
			"season-rank-gold",
			"collector-5",
			"rebirth-10",
			"rebirth-25",
			"years-5",
			"years-7",
			"contributor-4",
			"donor-5",
			"challenges-25",
			"contracts-grand",
			"contracts-year10",
		],
	],
	[
		"Mythic",
		[
			"career-8",
			"prestige-4",
			"season-spectrum-4",
			"season-spectrum-5",
			"season-end-top1",
			"season-rank-australium",
			"collector-complete",
			"rebirth-50",
			"years-10",
			"contributor-5",
			"donor-6",
			"challenges-50",
			"contracts-year100",
			// Nobody can earn these any more.
			"legacy-1",
			"legacy-2",
		],
	],
];

/** The rarities a medal can have, lowest first. */
export const MEDAL_RARITIES: readonly ItemQuality[] = TABLE.map(
	([quality]) => quality
);

const BY_KEY = new Map(
	TABLE.flatMap(([quality, keys]) => keys.map((key) => [key, quality] as const))
);

const CAREER_ID = /^career-\d+-(\d+)$/;
const PRESTIGE_ID = /^prestige-(\d+)-\d+$/;
const COLLECTOR_ID = /^collector-(?:items|cards)-(\w+)$/;

/** The table's key of a medal id. */
const keyOf = (id: string): string =>
	id
		.replace(CAREER_ID, "career-$1")
		.replace(PRESTIGE_ID, "prestige-$1")
		.replace(COLLECTOR_ID, "collector-$1");

/**
 * The rarity of a medal id. Throws for a medal the table does not have, so a
 * new medal cannot be added without one.
 */
export function medalRarity(id: string): ItemQuality {
	const quality = BY_KEY.get(keyOf(id));
	if (!quality) {
		throw new Error(`Medal ${id} has no rarity: add it to medal-rarity.ts`);
	}
	return quality;
}
