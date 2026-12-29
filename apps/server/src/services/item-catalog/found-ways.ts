// The ways to get an item that players find while they play: art pieces (#301),
// pet eggs (#2001), the pets that hatch from them (#1608) and the items they
// enchant (#298). ./item-ways puts them with the other ways.

import {
	ART_DROPS,
	ART_PATH,
	ART_PIECES_EACH,
	artOfItem,
} from "@hype/contracts/art-pieces";
import type { CatalogWay } from "@hype/contracts/item-catalog-schemas";
import { PET_EGG_ITEM_TYPE, PET_ITEM_TYPE } from "@hype/contracts/pets";
import {
	EGG_SOURCE_WORDS,
	EGG_SOURCES,
	eggOneIn,
} from "@hype/contracts/pets/egg-drops";
import { petEggOf } from "@hype/contracts/pets/eggs";

import type { CatalogDoc } from "./view";
import { makeWay } from "./ways";

/** Art pieces drop, a finished artwork is made of its pieces (#301). */
export function artWays(id: unknown): CatalogWay[] {
	const art = artOfItem(id);
	if (!art) {
		return [];
	}
	if (art.piece === null) {
		return [
			makeWay("craft", "Art pieces", {
				detail: `Made from its ${ART_PIECES_EACH} pieces, one of each`,
				href: ART_PATH,
			}),
		];
	}
	return [
		makeWay("drop", "Rounds played to the end", {
			detail: `About one random piece every ${ART_DROPS.minutesPerPiece} minutes of play`,
			href: "/drops",
		}),
		makeWay("drop", "Finished MvM missions", {
			detail: `A random piece 1 time in ${ART_DROPS.mission} with the bonus XP`,
			href: "/drops",
		}),
	];
}

/** A rarity that only exists because a player enchanted a copy up to it (#298). */
export function enchantWays(doc: CatalogDoc): CatalogWay[] {
	if (!doc.enchanted) {
		return [];
	}
	return [
		doc.retiredAt
			? makeWay("craft", "Was made by enchanting", { state: "past" })
			: makeWay("craft", "Enchanting", {
					detail: "From a copy one rarity lower",
					href: "/docs/economy/upgrades#enchanting",
				}),
	];
}

/** Pet eggs found while playing (#2001): how often each source gives this one. */
export function eggWays(doc: CatalogDoc): CatalogWay[] {
	const key = doc.type === PET_EGG_ITEM_TYPE ? petEggOf(doc.function) : null;
	return EGG_SOURCES.flatMap((source) => {
		const oneIn = key && eggOneIn(source, key);
		const { title, when } = EGG_SOURCE_WORDS[source];
		return oneIn
			? [
					makeWay("drop", title, {
						detail: `This egg 1 time in ${oneIn.toLocaleString("en-US")}, ${when}`,
						href: "/drops",
					}),
				]
			: [];
	});
}

/**
 * A pet hatches from an egg or is the young of two pets; no chest holds one
 * (`isNeverDropped`). One that stays with its owner was adopted before pets
 * were items (#2012).
 */
export function petWays(doc: CatalogDoc): CatalogWay[] {
	if (doc.type !== PET_ITEM_TYPE) {
		return [];
	}
	if (doc.isTradable === false) {
		return [makeWay("reward", "Was adopted", { state: "past" })];
	}
	return [
		makeWay("drop", "Pet Eggs", {
			detail: "Hatches from an egg",
			href: "/docs/economy/pets",
		}),
		makeWay("reward", "Pet breeding", {
			detail: "The young of two pets",
			href: "/pets/breeding",
		}),
	];
}
