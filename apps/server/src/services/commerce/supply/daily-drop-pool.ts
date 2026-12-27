// Supply Store daily rotation: what each shelf may pick. The drop picks from
// a pool of items players cannot buy anywhere on the site (drop, chest, event
// or retired items); staff add and remove them and may give one its own
// weight. The deals pick from the shop itself (dealBlock).
import {
	SUPPLY_DROP_LIMITS,
	SUPPLY_DROP_MIN_SALES,
	SUPPLY_DROP_QUALITIES,
	type SupplyDropItemSearch,
	type SupplyDropSettings,
} from "@hype/contracts/supply-drop";
import type { SupplyCurrency } from "@hype/contracts/supply-limits";
import {
	itemSearchFilter,
	MarketSaleModel,
	StoreItemModel,
	SupplyDropPoolEntryModel,
} from "@hype/db";

import { logStaffAction, type StaffActor } from "../../admin/logs";
import { CommerceError } from "../errors";
import {
	cleanItemName,
	isShopItem,
	isSoldInShop,
	NO_DEAL_FUNCTION,
	type StoreItemLean,
	shopCatalogFilter,
} from "../items";
import { givesRandomItem } from "../random-items";
import { sortBy } from "../sort";
import type { ClientSession, ObjectId } from "../types";
import { dropPrice, medianOf } from "./daily-drop-pick";
import { getDropSettings } from "./daily-drop-settings";
import { dropSalePrice } from "./delivery-times";
import { isValueItem } from "./offer-items";

const DAY_MS = 86_400_000;
/** Marketplace sales this recent set an item's market value. */
const MARKET_DAYS = 30;
export const ITEM_FIELDS =
	"name quality type image function price currency currencyPrice sale retiredAt parentId" as const;

const DROP_QUALITIES: ReadonlySet<string> = new Set(SUPPLY_DROP_QUALITIES);

/**
 * Why an item cannot be in the daily drop, or null when it can. The same
 * rule for adding it to the pool and for every day's pick, so an item that
 * staff put in the shop later drops out on its own.
 */
export function dropBlock(item: StoreItemLean | undefined): string | null {
	if (!item) {
		return "The item was deleted";
	}
	if (givesRandomItem(item)) {
		return "It gives a random item, so it is never sold";
	}
	if (isSoldInShop(item)) {
		return "Players can buy it in the shop";
	}
	if (isValueItem(item)) {
		return "Gift cards, Titan+ passes and EXP packs are not dropped";
	}
	if (!DROP_QUALITIES.has(item.quality ?? "")) {
		return `${item.quality || "Common"} items are not dropped`;
	}
	if (!item.image) {
		return "The item has no picture";
	}
	return null;
}

/** No shop discount at all: 0, null or a missing field. */
const NOT_ON_SALE = { $not: { $gt: 0 } };

/**
 * Why an item cannot be a daily deal, or null when it can: the shop sells it
 * for credits, it does not stand in for money, it is not on sale already and
 * it is not dearer than the deals allow. Being among the priciest of the shop
 * (the tier) only matters for random picks, not for pins.
 */
export function dealBlock(
	item: StoreItemLean | undefined,
	maxItemPrice: number
): string | null {
	if (!item) {
		return "The item was deleted";
	}
	if (!isShopItem(item)) {
		return "The shop does not sell it";
	}
	if (NO_DEAL_FUNCTION.test(item.function ?? "")) {
		return "Gift cards, Titan+ passes, EXP packs and refund tickets are never deals";
	}
	if (item.quality === "Titanium") {
		return "Titanium items are not sold";
	}
	if ((item.sale ?? 0) > 0) {
		return "It is on sale in the shop already";
	}
	if ((item.price ?? 0) > maxItemPrice) {
		return "It costs more than the dearest deal allowed";
	}
	return null;
}

/** Every shop item that can be a deal today (dealBlock). */
export async function dealCandidates(
	maxItemPrice: number,
	session?: ClientSession | null
): Promise<StoreItemLean[]> {
	const rows = await StoreItemModel.find(
		{
			...shopCatalogFilter,
			// Titan+ only, dated and limited items (#1811) are no random deal.
			plusOnly: { $ne: true },
			price: { $gt: 0, $lte: maxItemPrice },
			quality: { $ne: "Titanium" },
			sale: NOT_ON_SALE,
			saleEndsAt: { $not: { $gt: 0 } },
			saleStartsAt: { $not: { $gt: 0 } },
			shopLimit: { $not: { $gt: 0 } },
		},
		ITEM_FIELDS,
		{ session }
	).lean<StoreItemLean[]>();
	return rows.filter((item) => dealBlock(item, maxItemPrice) === null);
}

/* ------------------------------ starting pool ----------------------------- */

/** Kinds of the starting pool: cosmetics players collect. */
const SEED_TYPES = [
	"Battle Call",
	"Death Cry",
	"Dispenser Theme",
	"Emote",
	"Medic Cry",
	"REM",
	"Trading Card",
];
const SEED_QUALITIES = ["Rare", "Epic", "Legendary", "Mythic"];
/** Tags that say who someone is, not what they collected: never sold. */
const ROLE_TAG_RE =
	/supporter|youtube|twitch|early bird|staff|admin|moderator|developer|partner|tester|donator|booster|verified/iu;

/**
 * Fill an empty pool with the starting set (the first run only): collected
 * cosmetics of Rare to Mythic that the shop does not sell, and the Legendary
 * event name tags. Returns how many joined.
 */
export async function seedPool(session: ClientSession): Promise<number> {
	if (await SupplyDropPoolEntryModel.exists({}).session(session)) {
		return 0;
	}
	const rows = await StoreItemModel.find(
		{
			$or: [
				{ quality: { $in: SEED_QUALITIES }, type: { $in: SEED_TYPES } },
				{ quality: "Legendary", type: "Limited Name Tag" },
			],
			parentId: null,
		},
		ITEM_FIELDS,
		{ session }
	).lean<StoreItemLean[]>();
	const picked = rows.filter(
		(item) => dropBlock(item) === null && !ROLE_TAG_RE.test(item.name)
	);
	if (picked.length > 0) {
		await SupplyDropPoolEntryModel.insertMany(
			picked
				.slice(0, SUPPLY_DROP_LIMITS.pool)
				.map((item) => ({ itemId: item._id })),
			{ session }
		);
	}
	return Math.min(picked.length, SUPPLY_DROP_LIMITS.pool);
}

/* ------------------------------ market values ----------------------------- */

/** Marketplace median of the last 30 days per item, for items with enough sales. */
export async function marketValues(
	itemIds: ObjectId[],
	now: Date,
	session?: ClientSession | null
): Promise<Map<string, number>> {
	if (itemIds.length === 0) {
		return new Map();
	}
	const rows = await MarketSaleModel.aggregate<{
		_id: ObjectId;
		prices: number[];
	}>([
		{
			$match: {
				excluded: null,
				itemId: { $in: itemIds },
				price: { $gt: 0 },
				soldAt: { $gte: new Date(now.getTime() - MARKET_DAYS * DAY_MS) },
			},
		},
		{ $group: { _id: "$itemId", prices: { $push: "$price" } } },
	]).session(session ?? null);
	const out = new Map<string, number>();
	for (const row of rows) {
		const median =
			row.prices.length >= SUPPLY_DROP_MIN_SALES ? medianOf(row.prices) : null;
		if (median) {
			out.set(String(row._id), median);
		}
	}
	return out;
}

/* ---------------------------------- pool ---------------------------------- */

export interface PoolRow {
	addedAt: Date;
	blocked: string | null;
	/** Currency of `price`: gems for rarities with a gem floor. */
	currency: SupplyCurrency;
	item: StoreItemLean | undefined;
	itemId: ObjectId;
	marketValue: number | null;
	/** Credit cents or gems (`currency`); null when blocked. */
	price: number | null;
	/** The weight the pick uses (own or the rarity's). */
	usedWeight: number;
	weight: number | null;
}

/** Every pool entry with its item, block reason, market value and price today. */
export async function loadPool(
	settings: SupplyDropSettings,
	now: Date,
	session?: ClientSession | null
): Promise<PoolRow[]> {
	const entries = await SupplyDropPoolEntryModel.find({}, null, { session })
		.sort(sortBy(["createdAt", 1], ["_id", 1]))
		.lean<
			{
				createdAt?: Date;
				itemId: ObjectId;
				weight?: number | null;
			}[]
		>();
	const ids = entries.map((e) => e.itemId);
	const [items, market] = await Promise.all([
		StoreItemModel.find({ _id: { $in: ids } }, ITEM_FIELDS, {
			session,
		}).lean<StoreItemLean[]>(),
		marketValues(ids, now, session),
	]);
	const byId = new Map(items.map((i) => [String(i._id), i]));
	const rarities = settings.rarities as Partial<
		Record<string, SupplyDropSettings["rarities"]["Rare"]>
	>;
	return entries.map((entry) => {
		const item = byId.get(String(entry.itemId));
		const blocked = dropBlock(item);
		const rarity = rarities[item?.quality ?? ""];
		const marketValue = market.get(String(entry.itemId)) ?? null;
		const weight = entry.weight ?? null;
		const sale =
			blocked || !rarity
				? null
				: dropSalePrice(
						dropPrice(rarity.floorPrice, marketValue, settings.markupPercent),
						rarity
					);
		return {
			addedAt: entry.createdAt ?? now,
			blocked,
			currency: sale?.currency ?? (rarity?.gemFloor ? "gems" : "credits"),
			item,
			itemId: entry.itemId,
			marketValue,
			price: sale?.price ?? null,
			usedWeight: weight ?? rarity?.weight ?? 0,
			weight,
		};
	});
}

const poolItemName = (item: StoreItemLean | undefined) =>
	cleanItemName(item?.name ?? "(deleted item)");

/** POST pool: add items; refuses the whole call when one cannot join. */
export async function addToPool(actor: StaffActor, itemIds: string[]) {
	const ids = [...new Set(itemIds.map((id) => id.toLowerCase()))];
	const items = await StoreItemModel.find(
		{ _id: { $in: ids } },
		ITEM_FIELDS
	).lean<StoreItemLean[]>();
	const byId = new Map(items.map((i) => [String(i._id), i]));
	for (const id of ids) {
		const block = dropBlock(byId.get(id));
		if (block) {
			const name = poolItemName(byId.get(id));
			throw new CommerceError(400, "NOT_DROPPABLE", `${name}: ${block}`);
		}
	}
	const size = await SupplyDropPoolEntryModel.countDocuments({});
	if (size + ids.length > SUPPLY_DROP_LIMITS.pool) {
		throw new CommerceError(
			409,
			"POOL_FULL",
			`The pool holds at most ${SUPPLY_DROP_LIMITS.pool} items`
		);
	}
	const result = await SupplyDropPoolEntryModel.bulkWrite(
		ids.map((id) => ({
			updateOne: {
				filter: { itemId: id },
				update: { $setOnInsert: { addedById: actor.id, itemId: id } },
				upsert: true,
			},
		}))
	);
	const added = result.upsertedCount;
	if (added > 0) {
		await logStaffAction(
			actor,
			`added to the daily drop pool: ${ids.map((id) => poolItemName(byId.get(id))).join(", ")}`
		);
	}
	return added;
}

async function poolItem(itemId: string) {
	const entry = await SupplyDropPoolEntryModel.findOne({
		itemId: itemId.toLowerCase(),
	}).lean<{ _id: ObjectId; weight?: number | null }>();
	if (!entry) {
		throw new CommerceError(404, "NOT_IN_POOL", "The item is not in the pool");
	}
	const item = await StoreItemModel.findById(itemId, "name").lean<
		Pick<StoreItemLean, "name">
	>();
	return { entry, name: cleanItemName(item?.name ?? "(deleted item)") };
}

/** PATCH pool/:itemId: own weight, or null for the rarity's. */
export async function setPoolWeight(
	actor: StaffActor,
	itemId: string,
	weight: number | null
) {
	const { entry, name } = await poolItem(itemId);
	await SupplyDropPoolEntryModel.updateOne(
		{ _id: entry._id },
		{ $set: { weight } }
	);
	await logStaffAction(
		actor,
		`set the daily drop weight of ${name}: ${entry.weight ?? "rarity"} → ${weight ?? "rarity"}`
	);
}

/** DELETE pool/:itemId */
export async function removeFromPool(actor: StaffActor, itemId: string) {
	const { entry, name } = await poolItem(itemId);
	await SupplyDropPoolEntryModel.deleteOne({ _id: entry._id });
	await logStaffAction(actor, `removed ${name} from the daily drop pool`);
}

/**
 * Item search of the rotation editor (3+ characters): whether each item can
 * join the drop pool and whether it can be pinned as a deal.
 */
export async function searchDropItems(
	query: string
): Promise<SupplyDropItemSearch> {
	const q = query.trim();
	if (q.length < 3) {
		return { items: [] };
	}
	const settings = await getDropSettings();
	const rows = await StoreItemModel.find(itemSearchFilter(q), ITEM_FIELDS)
		.sort(sortBy(["name", 1], ["_id", 1]))
		.limit(30)
		.lean<StoreItemLean[]>();
	const inPool = new Set(
		(
			await SupplyDropPoolEntryModel.find(
				{ itemId: { $in: rows.map((r) => r._id) } },
				"itemId"
			).lean<{ itemId: ObjectId }[]>()
		).map((e) => String(e.itemId))
	);
	return {
		items: rows.map((item) => ({
			blocked: dropBlock(item),
			dealBlock: dealBlock(item, settings.deals.maxItemPrice),
			id: String(item._id),
			image: item.image ?? "",
			inPool: inPool.has(String(item._id)),
			name: cleanItemName(item.name),
			price: isShopItem(item) ? (item.price ?? null) : null,
			quality: item.quality ?? "Common",
			type: item.type ?? "",
		})),
	};
}
