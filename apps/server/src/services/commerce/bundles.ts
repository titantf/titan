// Shop bundles (#314, #1850): several shop items for less than one by one.
// Every profile theme has one (./theme-bundles.ts), staff make the others
// (./bundles-admin.ts). What a player pays is worked out in ./bundle-price.ts,
// on the server only: the page asks for it, and buying works it out again
// inside the purchase, so an item bought in another tab meanwhile is neither
// paid nor given twice.
import { THEME_FLAIR } from "@hype/contracts/flair-catalog";
import type {
	BundleChangedDetails,
	BundleLink,
	BuyBundleRequest,
	MyShopBundle,
	ShopBundle,
} from "@hype/contracts/shop-bundles";
import {
	isSiteLookType,
	type SiteItemSource,
	siteItemOfLegacyId,
} from "@hype/contracts/site-items";
import { ShopBundleModel, StoreItemModel, WardrobeUnlockModel } from "@hype/db";

import { sameValue } from "../../lib/unseen-changes";
import { ownedSoldFlair } from "../flair/ownership";
import { heldSiteItems } from "../inventory/site-items";
import { cached } from "../stats/cache";
import { type BundlePart, type BundleQuote, quoteBundle } from "./bundle-price";
import { CATALOG_CACHE_PREFIX, CATALOG_CACHE_TTL_MS } from "./catalog";
import { assertShownPrice, CommerceError } from "./errors";
import {
	cleanItemName,
	isShopItem,
	type StoreItemLean,
	salePrice,
	serializeItem,
} from "./items";
import {
	executePurchase,
	type Id,
	type PurchaseResult,
	type PurchaseSpec,
	purchaseFingerprint,
	purchaseOnce,
} from "./purchase";
import { assertOnSale, saleStateOf } from "./sale-window";
import type { ClientSession, ObjectId } from "./types";
import { getProfileByUserId } from "./users";

export interface BundleRow {
	_id: ObjectId;
	active: boolean;
	createdAt?: Date;
	description?: string | null;
	items: { itemId: ObjectId; quantity: number }[];
	name: string;
	price: number;
	slug: string;
	theme?: string | null;
}

/** A bundle with its items; a deleted item is missing from `items`. */
export interface LoadedBundle {
	items: { item: StoreItemLean; quantity: number }[];
	row: BundleRow;
}

/** The bundles `filter` matches, with their items. */
export async function loadBundles(
	filter: Record<string, unknown>,
	session?: ClientSession
): Promise<LoadedBundle[]> {
	const rows = await ShopBundleModel.find(filter, null, { session }).lean<
		BundleRow[]
	>();
	const items = await StoreItemModel.find(
		{ _id: { $in: rows.flatMap((row) => row.items.map((i) => i.itemId)) } },
		null,
		{ session }
	).lean<StoreItemLean[]>();
	const byId = new Map(items.map((item) => [String(item._id), item]));
	return rows.map((row) => ({
		items: row.items.flatMap(({ itemId, quantity }) => {
			const item = byId.get(String(itemId));
			return item ? [{ item, quantity }] : [];
		}),
		row,
	}));
}

/** Why the shop cannot sell the bundle as it is, or null. */
export function bundleProblem({ items, row }: LoadedBundle): string | null {
	if (items.length < row.items.length) {
		return "One of its items was deleted";
	}
	const gone = items.find(({ item }) => !isShopItem(item));
	if (gone) {
		return `${cleanItemName(gone.item.name)} is no longer sold in the shop`;
	}
	for (const { item } of items) {
		const state = saleStateOf(item);
		if (state !== "on") {
			return state === "ended"
				? `The sale of ${cleanItemName(item.name)} has ended`
				: `${cleanItemName(item.name)} is not on sale yet`;
		}
	}
	return null;
}

const isOpen = (bundle: LoadedBundle): boolean =>
	bundle.row.active && bundleProblem(bundle) === null;

const partsOf = ({ items }: LoadedBundle): BundlePart[] =>
	items.map(({ item, quantity }) => ({
		id: String(item._id),
		once: isSiteLookType(item.type),
		price: item.price ?? 0,
		quantity,
		salePrice: salePrice(item.price ?? 0, item.sale),
	}));

/** The bundle for a player who has none of it. */
export const plainQuote = (bundle: LoadedBundle): BundleQuote =>
	quoteBundle(partsOf(bundle), bundle.row.price);

function toBundle(bundle: LoadedBundle): ShopBundle {
	const { items, row } = bundle;
	const { fullPrice, price } = plainQuote(bundle);
	return {
		description: row.description ?? "",
		fullPrice,
		id: String(row._id),
		items: items.map(({ item, quantity }) => ({
			...serializeItem(item),
			quantity,
		})),
		name: row.name,
		price,
		slug: row.slug,
		theme: row.theme ?? null,
	};
}

/** Staff bundles first, the newest on top, then the themes in their order. */
export function byShelfOrder(a: BundleRow, b: BundleRow): number {
	const place = ({ theme }: BundleRow) =>
		THEME_FLAIR.findIndex(({ id }) => id === theme);
	return (
		place(a) - place(b) ||
		(b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0)
	);
}

/** GET /shop/bundles: every bundle on sale. */
export const listBundles = (): Promise<ShopBundle[]> =>
	cached(`${CATALOG_CACHE_PREFIX}bundles`, CATALOG_CACHE_TTL_MS, async () =>
		(await loadBundles({ active: true }))
			.filter(isOpen)
			.sort((a, b) => byShelfOrder(a.row, b.row))
			.map(toBundle)
	);

async function openBundle(
	slug: string,
	session?: ClientSession
): Promise<LoadedBundle> {
	const [bundle] = await loadBundles({ active: true, slug }, session);
	if (session && bundle) {
		// A buyer who still had the page open reads which sale ended (#312).
		assertOnSale(bundle.items.map(({ item }) => item));
	}
	if (!(bundle && isOpen(bundle))) {
		throw new CommerceError(
			404,
			"BUNDLE_NOT_FOUND",
			"This bundle is not in the shop"
		);
	}
	return bundle;
}

/** GET /shop/bundles/:slug. */
export const getBundle = async (slug: string): Promise<ShopBundle> =>
	toBundle(await openBundle(slug));

/** The bundles on sale that hold an item, for the links on its page. */
export async function bundlesOfItem(itemId: string): Promise<BundleLink[]> {
	return (await listBundles())
		.filter(({ items }) => items.some(({ id }) => id === itemId))
		.map(({ name, price, slug }) => ({ name, price, slug }));
}

/** Store ids of the looks in the bundle the player already has. */
async function ownedLooks(
	{ steamId, userId }: { steamId: string; userId: Id },
	{ items }: LoadedBundle,
	session?: ClientSession
): Promise<Set<string>> {
	const looks = items.flatMap(({ item }) => {
		const look =
			isSiteLookType(item.type) && typeof item.legacyId === "number"
				? siteItemOfLegacyId(item.legacyId)
				: null;
		return look ? [{ ...look, itemId: String(item._id) }] : [];
	});
	const idsOf = (source: SiteItemSource) =>
		looks.filter((look) => look.source === source).map(({ id }) => id);
	const flair = idsOf("flair");
	const wardrobe = idsOf("wardrobe");
	const owned: Record<SiteItemSource, Set<string>> = {
		flair: new Set(),
		wardrobe: new Set(),
	};
	// One after the other: they may share a transaction.
	if (flair.length > 0) {
		owned.flair = await ownedSoldFlair({ steamId, userId }, flair, session);
	}
	if (wardrobe.length > 0) {
		const ids = wardrobe;
		owned.wardrobe = await heldSiteItems(userId, "wardrobe", { ids, session });
		// Bought before the Wardrobe became items, and not a copy yet.
		const rows = await WardrobeUnlockModel.find(
			{ itemId: { $in: ids }, itemisedAt: null, userId },
			{ itemId: 1 },
			{ session }
		).lean<{ itemId: string }[]>();
		for (const { itemId } of rows) {
			owned.wardrobe.add(itemId);
		}
	}
	return new Set(
		looks
			.filter(({ id, source }) => owned[source].has(id))
			.map(({ itemId }) => itemId)
	);
}

async function quoteFor(
	owner: { steamId: string; userId: Id },
	bundle: LoadedBundle,
	session?: ClientSession
): Promise<BundleQuote> {
	const owned = await ownedLooks(owner, bundle, session);
	return quoteBundle(partsOf(bundle), bundle.row.price, (id) => owned.has(id));
}

/** GET /shop/bundles/:slug/mine: what it costs this player, and why. */
export async function myBundle(
	owner: { steamId: string; userId: Id },
	slug: string
): Promise<MyShopBundle> {
	const { owned, price } = await quoteFor(owner, await openBundle(slug));
	return { owned, price };
}

/**
 * Refuse to sell other items than the buyer saw (#5848), whatever they cost.
 * The answer holds the bundle as it is now, for the page to show.
 */
function assertShownItems(
	bundle: LoadedBundle,
	{ owned, price }: BundleQuote,
	shown: BuyBundleRequest["expectedItems"]
): void {
	const items = bundle.items.map(({ item, quantity }) => ({
		itemId: String(item._id),
		quantity,
	}));
	if (!shown || sameValue(shown, items)) {
		return;
	}
	throw new CommerceError(
		409,
		"BUNDLE_CHANGED",
		"The items in this bundle changed. Nothing was charged. Look at what is in it now before you buy it.",
		{
			details: {
				bundle: toBundle(bundle),
				mine: { owned, price },
			} satisfies BundleChangedDetails,
		}
	);
}

/**
 * POST /shop/bundles/:slug/buy: everything the player does not have yet, in
 * one transaction. Everything arrives or nothing is charged, and a retry of
 * the same request answers the first purchase. 409 BUNDLE_OWNED when nothing
 * is left to buy, 409 PRICE_CHANGED when it costs more than `expectedPrice`,
 * 409 BUNDLE_CHANGED when it holds other items than `expectedItems`.
 */
export function buyBundle(
	userId: Id,
	slug: string,
	requestId: string,
	expectedPrice?: number,
	expectedItems?: BuyBundleRequest["expectedItems"]
): Promise<PurchaseResult> {
	const req = {
		fingerprint: purchaseFingerprint({ items: [slug], kind: "bundle" }),
		requestId,
	};
	return purchaseOnce(userId, req, async () => {
		const buyer = await getProfileByUserId(userId);
		const spec: PurchaseSpec = {
			currency: "credits",
			kind: "bundle",
			lines: [],
			// Read inside the purchase: a set bought in two tabs at once is one
			// purchase and one refusal, never the same look twice.
			prepare: async (session) => {
				const bundle = await openBundle(slug, session);
				const quote = await quoteFor(buyer, bundle, session);
				assertShownItems(bundle, quote, expectedItems);
				if (quote.lines.length === 0) {
					throw new CommerceError(
						409,
						"BUNDLE_OWNED",
						"You already have everything in this bundle"
					);
				}
				assertShownPrice(quote.price, expectedPrice);
				const byId = new Map(
					bundle.items.map(({ item }) => [String(item._id), item])
				);
				spec.lines = quote.lines.flatMap(({ id, price }) => {
					const item = byId.get(id);
					return item ? [{ item, price }] : [];
				});
			},
			reason: "shop.bundle",
			recipient: null,
		};
		return executePurchase(buyer, req, spec);
	});
}
