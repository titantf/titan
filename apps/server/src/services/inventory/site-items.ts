// Site items (#933, #1335, #438): the Flair and Wardrobe looks, as ordinary
// items (@hype/contracts/site-items says which store item is
// which look). The ensure job writes them to the item list at their
// catalogue's price; existing rows, and staff edits, stay. From there on the
// shop, the inventory, the Marketplace and gifts treat them like any item.
// What makes one special is only this: a player may wear the look while they
// hold a copy (../flair/ownership.ts, ../wardrobe/wardrobe.ts).
//
// An earned look (season, battle pass, achievement, birthday, event) is one
// too, without a price: no shop, chest or drop has it, and it stays with its
// player. One that is still a surprise is not added yet (`secretLooks`).
//
// A nameplate, avatar frame or name style accepted in the Workshop (#1630) is a
// Site Look nobody lists here: staff made its item from the submission, it has
// no legacy id, and its function holds the whole look.
import { plainText } from "@hype/contracts/colour-codes";
import { flairListed } from "@hype/contracts/flair-birthday";
import {
	FLAIR,
	FLAIR_KIND_LABEL,
	type FlairItem,
	type FlairKind,
	findFlairItem,
	flairPriceCents,
	flairTradeable,
} from "@hype/contracts/flair-catalog";
import { isMadePieceId, PIECE_KINDS } from "@hype/contracts/flair-piece-id";
import { flairBlurb } from "@hype/contracts/flair-words";
import {
	madeFunctionPrefix,
	SITE_FLAIR_IDS,
	SITE_ITEM_TYPE,
	SITE_THEME_TYPE,
	SITE_WARDROBE_IDS,
	type SiteItemKind,
	type SiteItemSource,
	siteFlairImage,
	siteItemFunction,
	siteItemIds,
	siteItemLegacyId,
	siteItemOfFunction,
	siteItemOfLegacyId,
	WEBSITE_THEME_TYPE,
} from "@hype/contracts/site-items";
import {
	findWardrobeItem,
	KIND_LABEL,
	priceCents,
} from "@hype/contracts/wardrobe-catalog";
import {
	FlairUnlockModel,
	InventoryItemModel,
	type mongoose,
	StoreItemModel,
} from "@hype/db";

import { type CatalogItemDef, ensureReleasedItems } from "./released-items";
import { tf2LookItems } from "./tf2-look-items";
import { WARDROBE_QUALITY } from "./wardrobe-quality";
import { NOT_WRAPPED } from "./wrapped";

type ObjectId = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

/** Whole looks have a stored type of their own (#1616, #1784). */
const TYPE_OF_KIND: Partial<Record<FlairKind, string>> = {
	siteTheme: WEBSITE_THEME_TYPE,
	theme: SITE_THEME_TYPE,
};

function flairDef(id: string): CatalogItemDef[] {
	const item = findFlairItem(id);
	const earned = item !== undefined && !flairTradeable(item);
	const price = item && !earned ? flairPriceCents(item) : 0;
	const legacyId = siteItemLegacyId({ id, source: "flair" });
	if (!item || price === null || legacyId === null) {
		return [];
	}
	return [
		{
			description: `${FLAIR_KIND_LABEL[item.kind]}. ${flairBlurb(item)}`,
			function: siteItemFunction({ id, source: "flair" }),
			image: siteFlairImage(id),
			legacyId,
			...(earned ? { locked: true } : {}),
			name: plainText(item.name),
			price,
			quality: item.quality as CatalogItemDef["quality"],
			type: TYPE_OF_KIND[item.kind] ?? SITE_ITEM_TYPE,
		},
	];
}

function wardrobeDef(id: string): CatalogItemDef[] {
	const item = findWardrobeItem(id);
	const legacyId = siteItemLegacyId({ id, source: "wardrobe" });
	if (!item || legacyId === null) {
		return [];
	}
	return [
		{
			description: `${KIND_LABEL[item.kind]}. ${item.blurb}`,
			function: siteItemFunction({ id, source: "wardrobe" }),
			image: item.image,
			legacyId,
			name: item.name,
			price: priceCents(item),
			quality: WARDROBE_QUALITY[item.kind],
			type: SITE_ITEM_TYPE,
		},
	];
}

/** The items to sell, and the ones players earn. */
export const siteItemDefs = (): CatalogItemDef[] => [
	...SITE_FLAIR_IDS.flatMap(flairDef),
	...SITE_WARDROBE_IDS.flatMap(wardrobeDef),
];

const EVENT_LOOKS: readonly string[] = FLAIR.filter(
	(item) => item.event !== undefined
).map((item) => item.id);

/**
 * Looks nobody may see yet, by the rule of every flair list
 * (@hype/contracts/flair-listing): a birthday hat of a later year, and an
 * event look before the first player has it. A row given in the meantime
 * counts as owned, and becomes a copy once the item is there.
 */
async function secretLooks(now: Date): Promise<ReadonlySet<string>> {
	const given = new Set<string>(
		await FlairUnlockModel.distinct("itemId", {
			itemId: { $in: [...EVENT_LOOKS] },
		})
	);
	return new Set(
		FLAIR.filter(
			(item) =>
				!flairListed(item, now.getTime()) ||
				(item.event !== undefined && !given.has(item.id))
		).map((item) => item.id)
	);
}

/** Adds the site items the catalogue is missing. */
export async function ensureSiteItems(now = new Date()): Promise<number> {
	const secret = await secretLooks(now);
	return await ensureReleasedItems(
		siteItemDefs().filter(
			({ legacyId }) => !secret.has(siteItemOfLegacyId(legacyId)?.id ?? "")
		)
	);
}

/**
 * Adds one flair look to the item list before anyone has it: a campaign that
 * pays an event look needs its item (../challenges/sleigh-pack.ts).
 */
export const ensureSiteLook = async (id: string): Promise<number> =>
	await ensureReleasedItems(flairDef(id));

/** Matches the functions of the Workshop's looks of one kind. */
const madeFunctions = (kind: SiteItemKind): RegExp[] => {
	const prefix = madeFunctionPrefix(kind);
	return prefix ? [new RegExp(`^${prefix}`)] : [];
};

/** Functions of the site items of one kind (the shop's kind chips), for `$in`. */
export const siteItemFunctionsOfKind = (
	kind: SiteItemKind
): (RegExp | string)[] => [
	...madeFunctions(kind),
	...SITE_FLAIR_IDS.filter((id) => findFlairItem(id)?.kind === kind).map((id) =>
		siteItemFunction({ id, source: "flair" })
	),
	...SITE_WARDROBE_IDS.filter((id) => findWardrobeItem(id)?.kind === kind).map(
		(id) => siteItemFunction({ id, source: "wardrobe" })
	),
];

interface MadeRow {
	_id: ObjectId;
	function: string;
	name: string;
	quality: string;
}

/**
 * The store items of looks from the Workshop: those of `ids`, or every one. Two
 * players can send in the same look, so one look can have more than one item.
 */
async function madeStoreItems(
	ids: readonly string[] | undefined,
	session?: Session
): Promise<MadeRow[]> {
	const wanted = ids
		?.filter(isMadePieceId)
		.map((id) => siteItemFunction({ id, source: "flair" }));
	if (wanted?.length === 0) {
		return [];
	}
	return await StoreItemModel.find(
		{
			function: { $in: wanted ?? PIECE_KINDS.flatMap(madeFunctions) },
			type: SITE_ITEM_TYPE,
		},
		{ function: 1, name: 1, quality: 1 },
		{ session }
	).lean<MadeRow[]>();
}

/** The Flair items of the Workshop's looks among `ids`, as their items are called. */
export async function heldMadeFlair(
	ids: ReadonlySet<string>
): Promise<FlairItem[]> {
	const rows = await madeStoreItems([...ids]);
	const byFunction = new Map(rows.map((row) => [row.function, row]));
	return [...byFunction.values()].flatMap((row) => {
		const item = findFlairItem(siteItemOfFunction(row.function)?.id ?? "");
		return item
			? [
					{
						...item,
						name: plainText(row.name),
						quality: row.quality as FlairItem["quality"],
					},
				]
			: [];
	});
}

/** Store item id of each site item the catalogue has, by its own id; TF2's
 * own looks (./tf2-look-items) among them. */
export async function siteStoreItems(
	source: SiteItemSource,
	ids?: readonly string[],
	session?: Session
): Promise<Map<string, ObjectId>> {
	// One after the other: a transaction cannot start with two reads at once.
	const listed = await listedStoreItems(
		source,
		ids ?? siteItemIds(source),
		session
	);
	const tf2 = source === "wardrobe" ? await tf2LookItems(ids, session) : [];
	return new Map([...listed, ...tf2]);
}

async function listedStoreItems(
	source: SiteItemSource,
	ids: readonly string[],
	session?: Session
): Promise<Map<string, ObjectId>> {
	const legacyIds = ids
		.map((id) => siteItemLegacyId({ id, source }))
		.filter((id) => id !== null);
	if (legacyIds.length === 0) {
		return new Map();
	}
	const docs = await StoreItemModel.find(
		{ legacyId: { $in: legacyIds } },
		{ legacyId: 1 },
		{ session }
	).lean<{ _id: ObjectId; legacyId: number }[]>();
	return new Map(
		docs.map((doc) => [siteItemOfLegacyId(doc.legacyId)?.id ?? "", doc._id])
	);
}

/** The store items of these looks with the look each one is: the catalogue's
 * and the Workshop's. */
export async function lookStoreItems(
	source: SiteItemSource,
	ids?: readonly string[],
	session?: Session
): Promise<(readonly [string, ObjectId])[]> {
	const listed = await siteStoreItems(source, ids, session);
	const made = source === "flair" ? await madeStoreItems(ids, session) : [];
	return [
		...listed,
		...made.map(
			(row) => [siteItemOfFunction(row.function)?.id ?? "", row._id] as const
		),
	];
}

/**
 * Ids of the site items the player holds a copy of. A present still wrapped
 * is not held yet, and neither is a copy on the Marketplace or in a game.
 */
export async function heldSiteItems(
	userId: string | ObjectId,
	source: SiteItemSource,
	{ ids, session }: { ids?: readonly string[]; session?: Session } = {}
): Promise<Set<string>> {
	const items = await lookStoreItems(source, ids, session);
	if (items.length === 0) {
		return new Set();
	}
	const held = new Set(
		(
			await InventoryItemModel.distinct(
				"itemId",
				{
					itemId: { $in: items.map(([, _id]) => _id) },
					quantity: { $gt: 0 },
					userId,
					...NOT_WRAPPED,
				},
				{ session }
			)
		).map(String)
	);
	return new Set(
		items.filter(([, _id]) => held.has(String(_id))).map(([id]) => id)
	);
}
