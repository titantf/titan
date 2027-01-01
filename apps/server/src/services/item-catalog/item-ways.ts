// The ways to get an item that its definition tells on its own (#1622): the
// shops, the random pools it can drop from, crafting, and the earned items
// the site hands out by key (titles, medals, kept weapons, Site Looks). The
// rules are the ones those features use. No database: ./reward-ways,
// ./stock-ways, ./container-ways and ./history-ways read the rest.

import {
	BLUEPRINT_DROPS,
	blueprintOfItem,
} from "@hype/contracts/blueprint-items";
import { BOUNTY_HEAD_LEGACY_ID } from "@hype/contracts/bounty-head-item";
import { cardCrate } from "@hype/contracts/card-crate";
import {
	CHEMISTRY_RULES,
	CHEMISTRY_SET_TYPE,
} from "@hype/contracts/chemistry-rules";
import { flairListed } from "@hype/contracts/flair-birthday";
import { findFlairItem, seasonOpen } from "@hype/contracts/flair-catalog";
import type { FlairItem } from "@hype/contracts/flair-item";
import { SLEIGH_HAT_FLAIR, sleighEvent } from "@hype/contracts/flair-sleigh";
import { flairSourceText } from "@hype/contracts/flair-source";
import {
	TITAN_BIRTHDAY_FLAIR,
	titanBirthdayNow,
	titanHatFor,
} from "@hype/contracts/flair-titan-birthday";
import { HUNT_CARD_TYPE, HUNT_PATH } from "@hype/contracts/hunt";
import type {
	CatalogItem,
	CatalogWay,
} from "@hype/contracts/item-catalog-schemas";
import { siteItemOfLegacyId } from "@hype/contracts/site-items";
import { sleighSeason } from "@hype/contracts/sleigh-season";
import { titleKeyLabel } from "@hype/contracts/title-keys";
import { WEAPON_KITS } from "@hype/contracts/weapon-kits";
import {
	COMMUNITY_CHALLENGE_REWARD_ITEM_LEGACY_ID,
	VOTING_TICKET_LEGACY_ITEM_ID,
} from "@hype/db";
import { STACK_OF_CHESTS_TABLE } from "@hype/game-contract";

import {
	isCheatCode,
	isExpPack,
	isGiftCard,
	isPlusGift,
	isSoldInShop,
	otherCurrencyOf,
	type StoreItemLean,
	salePrice,
	saleRulesOf,
	shopPriceOf,
} from "../commerce/items";
import { givesRandomItem } from "../commerce/random-items";
import { isOnSaleNow, saleStateOf } from "../commerce/sale-window";
import { LOOKALIKE_FUNCTION } from "../commerce/unsold-looks";
import { isFarmCosmetic } from "../farm/rolls";
import {
	DROP_EXCLUDED_FUNCTION_RE,
	SUPPLY_EXCLUSIVE_RANGE,
} from "../inventory/catalog";
import type { StaffItemDoc } from "../inventory/staff-items/dto";
import { poolRewards } from "../inventory/staff-items/facts";
import { isCraftedVariant, isNeverDropped } from "../inventory/variants";
import { artWays, eggWays, enchantWays, petWays } from "./found-ways";
import { keptWay } from "./kept-ways";
import type { CatalogDoc } from "./view";
import { makeWay } from "./ways";

/** What a definition tells about itself. */
export interface ItemWays {
	/** It will be given out later (a season that has not opened). */
	planned: boolean;
	ways: CatalogWay[];
}

const RANDOM = "Random item";

export const isGemItem = (item: StoreItemLean): boolean =>
	isPlusGift(item) || isExpPack(item) || isCheatCode(item);

/**
 * The page that sells the item, opened on it; null when nothing does, or when
 * its limit is used up (#6705).
 */
export function shopPlace(item: StoreItemLean): string | null {
	const id = String(item._id);
	if (!isOnSaleNow(item) || saleRulesOf(item)?.left === 0) {
		return null;
	}
	if (isSoldInShop(item)) {
		return `/shop?item=${id}`;
	}
	return isGiftCard(item) || isGemItem(item) ? `/gifts?item=${id}` : null;
}

/** The shop that sells the item now; null when none does (#5440). */
export function soldInOf(doc: CatalogDoc): CatalogItem["soldIn"] {
	if (doc.retiredAt || !shopPlace(doc)) {
		return null;
	}
	return isSoldInShop(doc) ? "shop" : "giftShop";
}

/** The shop that sells the item now, with its price there. */
function onSaleWay(doc: CatalogDoc, href: string): CatalogWay {
	if (isSoldInShop(doc)) {
		const own = shopPriceOf(doc);
		return makeWay("shop", "Shop", {
			href,
			price: { amount: own.price, currency: own.currency },
		});
	}
	const price = doc.price ?? 0;
	return makeWay("giftShop", "Gift shop", {
		href,
		price: {
			// A gift card costs what it is worth: a sale does not count.
			amount: isGiftCard(doc) ? price : salePrice(price, doc.sale),
			currency: isGemItem(doc) ? "gems" : "credits",
		},
	});
}

function shopWays(doc: CatalogDoc): CatalogWay[] {
	const href = doc.retiredAt ? null : shopPlace(doc);
	if (href) {
		return [onSaleWay(doc, href)];
	}
	const price = doc.price ?? 0;
	// Priced, but not sold since #1968.
	const lookalike = LOOKALIKE_FUNCTION.test(doc.function ?? "");
	const over = doc.retiredAt || lookalike || saleStateOf(doc) === "ended";
	const priced = price > 0 || otherCurrencyOf(doc) !== null;
	// A limit that is used up was sold, whatever `sold` says (#6705).
	const wasSold =
		(doc.sold ?? 0) > 0 || saleRulesOf(doc)?.left === 0 || (over && priced);
	if (!wasSold) {
		return [];
	}
	// The same rules, had it still been on sale: which shop it was.
	// The items no shop sells any more (#1770) were on the item shop's shelf.
	const inShop =
		givesRandomItem(doc) ||
		lookalike ||
		isSoldInShop({ ...doc, price: price || 1, retiredAt: null });
	return [
		makeWay(
			inShop ? "shop" : "giftShop",
			inShop ? "Was sold in the Shop" : "Was sold in the Gift shop",
			{ state: "past" }
		),
	];
}

const isExclusive = (legacyId: unknown): boolean =>
	typeof legacyId === "number" &&
	legacyId >= SUPPLY_EXCLUSIVE_RANGE[0] &&
	legacyId <= SUPPLY_EXCLUSIVE_RANGE[1];

/** The same for a set of any size. */
const CRATE_RARITIES = new Set<string>(
	cardCrate(1).map(({ rarity }) => rarity)
);
/** What poolRewards calls the plain chests: ./container-ways names each one. */
const PLAIN_CHESTS = /^Plain /;
/** The note a pool's label ends with ("(priced items)"). */
const POOL_NOTE = / \([^)]*\)$/;

/** Random pools. A card is used up by its set's craft, not given by it. */
function dropWays(doc: CatalogDoc): CatalogWay[] {
	if (doc.retiredAt || isNeverDropped(doc)) {
		return [];
	}
	const ways: CatalogWay[] = [];
	const exclusive = isExclusive(doc.legacyId);
	const priced =
		(doc.price ?? 0) > 0 && !DROP_EXCLUDED_FUNCTION_RE.test(doc.function ?? "");
	if ((priced || exclusive) && CRATE_RARITIES.has(doc.quality ?? "Common")) {
		ways.push(
			makeWay("craft", "Supply crate of a full trading card set", {
				detail: RANDOM,
				href: "/inventory/cards",
			})
		);
	}
	if (exclusive) {
		ways.push(
			makeWay("drop", "Supply fragments", { detail: RANDOM, href: "/drops" })
		);
	}
	if (isFarmCosmetic(doc)) {
		ways.push(
			makeWay("drop", "Farm harvests", { detail: RANDOM, href: "/arcade/farm" })
		);
	}
	for (const pool of poolRewards(doc as unknown as StaffItemDoc)) {
		if (!PLAIN_CHESTS.test(pool.label)) {
			ways.push(
				makeWay("drop", pool.label.replace(POOL_NOTE, ""), {
					detail: RANDOM,
					href: "/drops",
				})
			);
		}
	}
	return ways;
}

/** Chemistry Sets, and the items they make. */
function chemistryWays(doc: CatalogDoc): CatalogWay[] {
	if (isCraftedVariant(doc)) {
		return [
			doc.retiredAt
				? makeWay("craft", "Was made with a Chemistry Set", { state: "past" })
				: makeWay("craft", "Chemistry Set", {
						detail: "Made from copies of the base item",
						href: "/chemistry",
					}),
		];
	}
	if (doc.type !== CHEMISTRY_SET_TYPE || doc.retiredAt) {
		return [];
	}
	const { chestDrop, shop } = CHEMISTRY_RULES;
	const ways: CatalogWay[] = [];
	if (doc.quality === shop.rarity) {
		ways.push(
			makeWay("shop", "Chemistry page", {
				href: "/chemistry",
				price: { amount: shop.gems, currency: "gems" },
			})
		);
	}
	if (Object.hasOwn(chestDrop.perMillion, doc.quality ?? "")) {
		ways.push(
			makeWay("chest", `Rare bonus of ${chestDrop.chestQuality} chests`, {
				detail: "For a random item",
				href: "/chemistry",
			})
		);
	}
	return ways;
}

/** Items one feature of the site gives by their legacy id. */
function fixedWays(doc: CatalogDoc): CatalogWay[] {
	const id = doc.legacyId;
	const ways: CatalogWay[] = [];
	if (STACK_OF_CHESTS_TABLE.some((row) => row.legacyId === id)) {
		ways.push(
			makeWay("reward", "Level-up rewards", {
				href: "/docs/getting-started/levels",
			})
		);
	}
	if (id === COMMUNITY_CHALLENGE_REWARD_ITEM_LEGACY_ID) {
		ways.push(
			makeWay("contract", "Community goal", {
				href: "/contracts/community",
			})
		);
	}
	if (id === VOTING_TICKET_LEGACY_ITEM_ID) {
		ways.push(makeWay("reward", "Community votes", { href: "/forum/votes" }));
	}
	const kit = Object.values(WEAPON_KITS).find((one) => one.legacyId === id);
	if (kit) {
		ways.push(
			makeWay("craft", "Blueprints", {
				detail: `Made from its blueprint and ${kit.craftedFrom} custom weapons`,
				href: "/blueprints",
			})
		);
	}
	if (typeof id === "number" && blueprintOfItem(id)) {
		ways.push(
			makeWay("drop", "Found while playing", {
				detail: `A blueprint 1 time in ${BLUEPRINT_DROPS.timer.weekday} every 20 minutes, 1 in ${BLUEPRINT_DROPS.timer.weekend} on weekends`,
				href: "/drops",
			}),
			makeWay("drop", "Finished MvM missions", {
				detail: `A blueprint 1 time in ${BLUEPRINT_DROPS.mission} with the bonus XP`,
				href: "/drops",
			})
		);
	}
	ways.push(...artWays(id), ...eggWays(doc), ...petWays(doc));
	if (doc.type === HUNT_CARD_TYPE) {
		ways.push(
			makeWay("drop", "The Hunt", {
				detail: "Hidden once on one of Titan's game servers",
				href: HUNT_PATH,
			})
		);
	}
	if (id === BOUNTY_HEAD_LEGACY_ID) {
		ways.push(
			makeWay("contract", "Claimed bounties", { href: "/contracts/market" })
		);
	}
	return ways;
}

/** How the `weaponKey` of a weapon with random stats starts (#1838). */
const RANDOM_WEAPON_KEY = "random:";

/** Items given with something a player earned, by the key they carry. */
function earnedWays(doc: CatalogDoc, page: string | null): CatalogWay[] {
	const ways: CatalogWay[] = [];
	if (doc.titleKey) {
		ways.push(
			makeWay("title", "Given with its title", {
				detail: titleKeyLabel(doc.titleKey) ?? "",
				href: "/titles",
			})
		);
	}
	if (doc.medalKey) {
		ways.push(
			makeWay("reward", "Earned in the medal collection", {
				href: "/inventory/medals",
			})
		);
	}
	if (doc.weaponKey?.startsWith(RANDOM_WEAPON_KEY)) {
		// Its page has the chances (#4586).
		const detail = page ? "Chances in the Weapondex" : RANDOM;
		ways.push(
			makeWay("drop", "Found while playing", {
				detail,
				href: page ?? "/drops",
			}),
			makeWay("chest", "Unboxed from any plain chest", { detail, href: page })
		);
	} else if (doc.weaponKey) {
		ways.push(keptWay(doc.weaponKey, doc.description, page));
	}
	return ways;
}

const NOTHING: ItemWays = { planned: false, ways: [] };

const given = (way: CatalogWay): ItemWays => ({ planned: false, ways: [way] });

function seasonWays(item: FlairItem, now: Date): ItemWays {
	const { season } = item;
	if (!season) {
		return NOTHING;
	}
	if (now.getTime() < season.from) {
		return { planned: true, ways: [] };
	}
	return given(
		seasonOpen(item, now.getTime())
			? makeWay("campaign", `${season.label} campaign contract`, {
					detail: flairSourceText(item.source),
					href: "/contracts/campaign",
				})
			: makeWay("campaign", `Was a ${season.label} season reward`, {
					state: "past",
				})
	);
}

/** A year ends in its last time zone, UTC-12, this long after it does in UTC. */
const LAST_ZONE_MS = 12 * 3_600_000;

/**
 * A birthday hat: given on birthdays in its own year, by the player's own date.
 * Around New Year two hats are given at once: the new one from the first time
 * zone on (flairListed), the old one until the last (#3296).
 */
function birthdayWays(year: number, now: Date): ItemWays {
	if (!flairListed({ birthday: year }, now.getTime())) {
		return { planned: true, ways: [] };
	}
	return given(
		year >= new Date(now.getTime() - LAST_ZONE_MS).getUTCFullYear()
			? makeWay("event", `Given on your birthday in ${year}`)
			: makeWay("event", `Was a birthday gift in ${year}`, { state: "past" })
	);
}

/** A cap of Smissmas Sleigh Run: the campaign contract of its December. */
function sleighWays(item: FlairItem, now: Date): ItemWays {
	const { open, year } = sleighSeason(now);
	return given(
		open && item.event === sleighEvent(year)
			? makeWay("campaign", `${item.event} campaign contract`, {
					detail: flairSourceText(item.source),
					href: "/contracts/campaign",
				})
			: makeWay("campaign", `Was a ${item.event} reward`, { state: "past" })
	);
}

/**
 * A look from a site event. It is in the item list only once a player has it
 * (../inventory/site-items.ts), so its page tells nobody about a later event.
 */
function eventWays(item: FlairItem, now: Date): ItemWays {
	const name = item.event ?? "a site event";
	const detail = flairSourceText(item.source);
	if (SLEIGH_HAT_FLAIR.some(({ id }) => id === item.id)) {
		return sleighWays(item, now);
	}
	if (!TITAN_BIRTHDAY_FLAIR.some(({ id }) => id === item.id)) {
		return given(
			makeWay("event", name, { detail, href: "/return-of-the-legends" })
		);
	}
	const week = titanBirthdayNow(now.getTime());
	return given(
		week && titanHatFor(week.year) === item.id
			? makeWay("event", `Given to every player in ${name}`, {
					detail,
					href: "/loadout/website",
				})
			: makeWay("event", `Was given in ${name}`, { state: "past" })
	);
}

/** Site Looks that are earned (a sold one has a price: shopWays). */
function lookWays(doc: CatalogDoc, now: Date): ItemWays {
	const ref =
		typeof doc.legacyId === "number" ? siteItemOfLegacyId(doc.legacyId) : null;
	const item = ref?.source === "flair" ? findFlairItem(ref.id) : undefined;
	if (!item) {
		return NOTHING;
	}
	const { source } = item;
	const detail = flairSourceText(source);
	switch (source.kind) {
		case "season":
			return seasonWays(item, now);
		case "birthday":
			return birthdayWays(source.year, now);
		case "event":
			return eventWays(item, now);
		case "playtime":
		case "achievement":
			return given(
				makeWay("reward", "Earned by playing", {
					detail,
					href: "/loadout/website",
				})
			);
		case "battlepass":
			return given(
				makeWay("battlePass", "Battle pass levels", {
					detail,
					href: "/battlepass",
				})
			);
		case "contract":
			return given(
				makeWay("contract", "Finished contracts", {
					detail,
					href: "/contracts",
				})
			);
		default:
			return NOTHING;
	}
}

const retiredWay = (way: CatalogWay): CatalogWay => ({
	...way,
	label: `${way.label} (before it was retired)`,
	state: "past",
});

/**
 * Every way the definition itself tells. A retired item is given by none.
 * `weaponPage`: the page of a weapon in the Weapondex (./weapon-pages).
 */
export function itemWays(
	doc: CatalogDoc,
	now: Date,
	weaponPage: string | null = null
): ItemWays {
	const look = lookWays(doc, now);
	const byKey = [...fixedWays(doc), ...earnedWays(doc, weaponPage)];
	return {
		// Its first sale is still to come (#312).
		planned: look.planned || saleStateOf(doc, now.getTime()) === "soon",
		ways: [
			...shopWays(doc),
			...chemistryWays(doc),
			...enchantWays(doc),
			...dropWays(doc),
			...(doc.retiredAt ? byKey.map(retiredWay) : byKey),
			...look.ways,
		],
	};
}
