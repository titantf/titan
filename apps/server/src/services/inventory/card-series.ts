// Trading card sets released after the legacy import (#350). The old site only
// ever shipped Series 1 (legacy ids 3201-3209); later sets are defined here and
// written to the catalog by the ensure-card-series job, so a release goes live
// with the API deploy. Each card keeps a legacy id in its set's range because
// every card path (set list, craft, collection book) selects a set by legacy id.
import { StoreItemModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { SERIES_4_CARDS } from "./card-series-4";
import { SERIES_6_CARDS } from "./card-series-6";
import { invalidateStoreCatalog } from "./catalog-cache";

export interface CardDef {
	description: string;
	/**
	 * Who drew the art (#897), shown as "Designed by X" on the card. Only for
	 * art a player made for titan.tf; screenshots and in-house art leave it out.
	 */
	designer?: string;
	/** Framed 512x512 tile; the full art is the same path with `_full.jpg`. */
	image: string;
	legacyId: number;
	name: string;
	quality: "Common" | "Epic" | "Legendary" | "Mythic" | "Rare" | "Uncommon";
}

const S2_ART = "https://media.titan.tf/cards/series2";

const mapCard = (
	legacyId: number,
	slug: string,
	map: string,
	quality: CardDef["quality"],
	rank: number,
	hours: string,
	mode: string
): CardDef => ({
	description: `Titan's #${rank} most played map: ${hours} hours on Titan servers from 2020 to 2025. ${mode}. Art from an in-game screenshot.`,
	image: `${S2_ART}/${slug}.png`,
	legacyId,
	name: `Trading Card Series 2: ${map}`,
	quality,
});

/**
 * Series 2: Titan Maps, the 8 maps played the most hours on Titan (every
 * session from Jan 2020 to Mar 2025), as shown in the Return of the Legends
 * trailer. Rarer cards for the most played maps.
 */
export const SERIES_2_CARDS: CardDef[] = [
	mapCard(
		3801,
		"orange_plaza",
		"Orange Plaza",
		"Legendary",
		1,
		"39,420",
		"Control Point"
	),
	mapCard(
		3802,
		"orange_transport",
		"Orange Transport",
		"Epic",
		2,
		"21,132",
		"Control Point"
	),
	mapCard(
		3803,
		"the_waves",
		"The Waves",
		"Epic",
		3,
		"16,944",
		"Machine Attacks 8"
	),
	mapCard(
		3804,
		"main_base",
		"Main Base",
		"Rare",
		4,
		"9,365",
		"Machine Attacks 15"
	),
	mapCard(
		3805,
		"mann_city",
		"Mann City",
		"Uncommon",
		5,
		"8,307",
		"Machine Attacks 14"
	),
	mapCard(
		3806,
		"the_trial",
		"The Trial",
		"Uncommon",
		6,
		"8,227",
		"Machine Attacks 7"
	),
	mapCard(
		3807,
		"orange_x7",
		"Orange X7",
		"Common",
		7,
		"8,197",
		"Control Point"
	),
	mapCard(3808, "dust", "Dust", "Common", 8, "7,798", "Machine Attacks 13"),
];

const S3_ART = "https://titan.tf/art/cards/series3";

/** Legacy id of the Series 3 card of the legend in `slot` (1-7). */
export const SERIES_3_FIRST_ID = 3821;
export const series3CardId = (slot: number): number =>
	SERIES_3_FIRST_ID + slot - 1;

const legendCard = (
	slot: number,
	slug: string,
	name: string,
	numeral: string,
	className: string,
	signature: string,
	line: string
): CardDef => ({
	description: `Legend ${numeral} of Return of the Legends: ${name}, the ${className}. Signature skill: ${signature}. ${line} Drops when ${name} or one of ${name}'s robots falls. Art from ${name}'s Return of the Legends poster.`,
	image: `${S3_ART}/${slug}.png`,
	legacyId: series3CardId(slot),
	name: `Trading Card Series 3: ${name}`,
	quality: "Legendary",
});

/**
 * Series 3: The Legends, one card per boss of Return of the Legends (#903), in
 * the in-game look of the legend roster (#860), with their signature skill
 * (#867) and one real line about them. A legend and its robots drop its own
 * card (#863). Every legend card is Legendary (#1053).
 */
export const SERIES_3_CARDS: CardDef[] = [
	legendCard(
		1,
		"jun",
		"Jun",
		"I",
		"Medic",
		"Nuclear Option",
		"Admin since 2019. 4,243 hours on Titan."
	),
	legendCard(
		2,
		"poot-man",
		"Poot Man",
		"II",
		"Heavy",
		"Wall of Text",
		"64,791 chat lines. The most on Titan."
	),
	legendCard(
		3,
		"lecubon",
		"Lecubon",
		"III",
		"Soldier",
		"The Larper",
		"270,767 kills. The most on Titan."
	),
	legendCard(
		4,
		"eightsheer",
		"Eightsheer",
		"IV",
		"Pyro",
		"Purple Inferno",
		"Admin since 2020. 1,950 hours on Titan."
	),
	legendCard(
		5,
		"leeroy",
		"Leeroy",
		"V",
		"Sniper",
		"Hunter's Mark",
		"On staff since February 2019."
	),
	legendCard(
		6,
		"dude",
		"dude",
		"VI",
		"Engineer",
		"Thread Lock",
		"70 forum threads. The most on Titan."
	),
	legendCard(
		7,
		"fk456",
		"fk456",
		"VII",
		"Spy",
		"Backstab Tour",
		"147,520 kills."
	),
];

const S5_ART = "https://titan.tf/art/cards/series5";

/** Legacy id of the Series 5 SFM edition of the legend in `slot` (1-7). */
export const SERIES_5_FIRST_ID = 3841;
export const series5LegendCardId = (slot: number): number =>
	SERIES_5_FIRST_ID + slot - 1;

/** One rarity above the base card; Legendary steps up to Mythic. */
const STEP_UP: Record<CardDef["quality"], CardDef["quality"]> = {
	Common: "Uncommon",
	Epic: "Legendary",
	Legendary: "Mythic",
	Mythic: "Mythic",
	Rare: "Epic",
	Uncommon: "Rare",
};

const SERIES_PREFIX = /^Trading Card Series \d+: /;

/** The base card's name without its series ("Orange Plaza", "Jun"). */
const baseName = (base: CardDef): string =>
	base.name.replace(SERIES_PREFIX, "");

const sfmCard = (
	legacyId: number,
	slug: string,
	base: CardDef,
	scene: string
): CardDef => ({
	// No "SFM edition" wording on the card (#1222): the scene, then its base card.
	description: `${scene} Based on ${base.name.replace("Trading Card ", "")}.`,
	image: `${S5_ART}/${slug}.png`,
	legacyId,
	name: `Trading Card Series 5: ${baseName(base)}`,
	quality: STEP_UP[base.quality],
});

const s3 = (slot: number): CardDef => SERIES_3_CARDS[slot - 1] as CardDef;
const s2 = (legacyId: number): CardDef =>
	SERIES_2_CARDS.find((c) => c.legacyId === legacyId) as CardDef;

/**
 * Series 5: Return of the Legends (#904, numbered Series 4 "SFM Art" until
 * #1053), the SFM edition of every Series 3 legend and every Series 2 map: a
 * posed scene, one rarity above its base card, so the Legendary legends' are
 * Mythic. The legends first, in roster order (3841-3847), then the maps in
 * Series 2 order (3848-3855). Each card names its base card in SFM_BASE.
 */
export const SERIES_5_CARDS: CardDef[] = [
	sfmCard(
		3841,
		"jun",
		s3(1),
		"Jun calls for the push in RED's yard on Harvest, Vaccinator in hand."
	),
	sfmCard(
		3842,
		"poot-man",
		s3(2),
		"Poot Man charges down the mine tunnel by BLU's spawn on Dustbowl with the Gloves of Running Urgently."
	),
	sfmCard(
		3843,
		"lecubon",
		s3(3),
		"Lecubon rocket jumps through the bridge of 2Fort with the Direct Hit."
	),
	sfmCard(
		3844,
		"eightsheer",
		s3(4),
		"Eightsheer runs past the cart on Upward with the Rainblower."
	),
	sfmCard(
		3845,
		"leeroy",
		s3(5),
		"Leeroy crouches in the snow on Viaduct with the Festive Huntsman."
	),
	sfmCard(
		3846,
		"dude",
		s3(6),
		"dude crouches by the cart on Badwater Basin with the Rescue Ranger."
	),
	sfmCard(
		3847,
		"fk456",
		s3(7),
		"fk456 slips into RED's intelligence room on Turbine with the Ambassador."
	),
	sfmCard(
		3848,
		"orange_plaza",
		s2(3801),
		"A RED Soldier and a BLU Heavy hold Orange Plaza, posed in front of a real in-game screenshot of the map, since the map itself cannot be loaded into the stage."
	),
	sfmCard(
		3849,
		"orange_transport",
		s2(3802),
		"A BLU Scout runs past a RED Heavy on Orange Transport, posed in front of a real in-game screenshot of the map, since the map itself cannot be loaded into the stage."
	),
	sfmCard(
		3850,
		"the_waves",
		s2(3803),
		"A RED Engineer and Pyro hold The Waves, posed in front of a real in-game screenshot of the map, since the map itself cannot be loaded into the stage."
	),
	sfmCard(
		3851,
		"main_base",
		s2(3804),
		"A BLU Engineer and Soldier hold Main Base at dusk, posed in front of a real in-game screenshot of the map, since the map itself cannot be loaded into the stage."
	),
	sfmCard(
		3852,
		"mann_city",
		s2(3805),
		"A BLU Sniper takes aim over Mann City at night, posed in front of a real in-game screenshot of the map, since the map itself cannot be loaded into the stage."
	),
	sfmCard(
		3853,
		"the_trial",
		s2(3806),
		"A RED Demoman and Medic charge on The Trial, posed in front of a real in-game screenshot of the map, since the map itself cannot be loaded into the stage."
	),
	sfmCard(
		3854,
		"orange_x7",
		s2(3807),
		"A BLU Pyro dances the Kazotsky Kick on Orange X7, posed in front of a real in-game screenshot of the map, since the map itself cannot be loaded into the stage."
	),
	sfmCard(
		3855,
		"dust",
		s2(3808),
		"A RED Spy creeps up behind a BLU Heavy on Dust, posed in front of a real in-game screenshot of the map, since the map itself cannot be loaded into the stage."
	),
];

/**
 * The base card of each Series 5 SFM card, by legacy id: the legends'
 * Series 3 cards, then the Series 2 maps. Static, so no migration.
 */
export const SFM_BASE: ReadonlyMap<number, number> = new Map([
	...SERIES_3_CARDS.map(
		(c, i) => [series5LegendCardId(i + 1), c.legacyId] as const
	),
	...SERIES_2_CARDS.map((c, i) => [3848 + i, c.legacyId] as const),
]);

/** Every card defined here, for all released sets. */
export const RELEASED_CARDS: CardDef[] = [
	...SERIES_2_CARDS,
	...SERIES_3_CARDS,
	...SERIES_4_CARDS,
	...SERIES_5_CARDS,
	...SERIES_6_CARDS,
];

/** Who drew each released card, by legacy id (cards with a designer only). */
export const CARD_DESIGNERS: ReadonlyMap<number, string> = new Map(
	RELEASED_CARDS.flatMap((c) =>
		c.designer ? [[c.legacyId, c.designer] as const] : []
	)
);

/** The fields a card's definition decides; the job keeps the catalog on them. */
const SYNCED = ["description", "image", "name", "quality"] as const;

/**
 * Keeps every released card in the catalog as defined here: adds a missing
 * card, and brings an existing card's name, rarity, description and art back
 * to its definition, so a renamed or re-graded set (#1053) goes live with the
 * API deploy and owned copies, which read these from the catalog, follow. The
 * definition wins over hand edits to those four fields; price and flags stay.
 * Safe to run often and on several API instances: when nothing differs it is
 * one indexed read, and the unique legacy id turns an insert race into a
 * no-op. Returns how many cards it added or changed.
 */
export async function ensureCardSeries(
	cards: CardDef[] = RELEASED_CARDS
): Promise<number> {
	const have = new Map(
		(
			await StoreItemModel.find({
				legacyId: { $in: cards.map((c) => c.legacyId) },
			})
		).map((d) => [d.legacyId, d] as const)
	);
	let changed = 0;
	for (const card of cards) {
		const { designer: _designer, ...fields } = card;
		const doc = have.get(card.legacyId);
		if (doc) {
			if (SYNCED.every((k) => doc.get(k) === card[k])) {
				continue;
			}
			for (const k of SYNCED) {
				doc.set(k, card[k]);
			}
			// biome-ignore lint/performance/noAwaitInLoops: a few rows, only when a definition changed; save() keeps searchName in step
			await doc.save();
			changed += 1;
			continue;
		}
		try {
			await StoreItemModel.create({
				...fields,
				isGiftable: true,
				isMarketable: true,
				isTradable: true,
				maxLevel: 100,
				minLevel: 1,
				price: 0,
				type: "Trading Card",
			});
			changed += 1;
		} catch (err) {
			if (!isDuplicateKeyError(err)) {
				throw err;
			}
		}
	}
	if (changed > 0) {
		invalidateStoreCatalog();
	}
	return changed;
}
