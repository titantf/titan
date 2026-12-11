// Read endpoints of the economy domain (ARCHITECTURE.md §13):
// - net worth of a player (legacy `sm_networth`, `titan/item/function/credit.sp:33`), cached 60 s;
// - economy summary (legacy `sm_economy`, credit.sp:69: two full-table scans), cached 5 min;
// - oddity spawns of a map (legacy `law_spawn`, `titan/law/oddity.sp:15`);
// - faucet roll tickets (server-side faucet tier roll, `titan/loot/supply/faucet.sp`).
import {
	GameOdditySpawnModel,
	GameSupplyRollModel,
	InventoryItemModel,
	mongoose,
	ProfileModel,
} from "@hype/db";
import { pickWeighted } from "@hype/db/lib/fair";
import type {
	EconomySummary,
	FaucetRoll,
	NetWorth,
	OdditiesResponse,
} from "@hype/game-contract";
import { FAUCET_SPECIAL_TIER, FAUCET_TIERS } from "@hype/game-contract";

import type { GameServerCtx } from "../core/types";

const NETWORTH_TTL_MS = 60_000;
const SUMMARY_TTL_MS = 5 * 60_000;
/** A faucet ticket lives as long as the faucet in game (300 s) plus looting time. */
const FAUCET_TTL_MS = 10 * 60_000;
/** Legacy spawns a faucet every 20–30 min with 1/5 odds; admins can force more. */
export const FAUCET_ROLLS_PER_HOUR = 6;

const unix = (ms: number) => Math.floor(ms / 1000);
const dollars = (cents: number) => Math.floor(cents / 100);

interface Cached<T> {
	at: number;
	value: T;
}
const netWorthCache = new Map<string, Cached<NetWorth>>();
let summaryCache: Cached<EconomySummary> | null = null;

/** Tests: forget cached reads. */
export function clearReadCaches(): void {
	netWorthCache.clear();
	summaryCache = null;
}

/** Σ price × quantity of inventory rows matching `match` (cents). */
async function inventoryValueCents(
	match: Record<string, unknown>
): Promise<number> {
	const [row] = await InventoryItemModel.aggregate<{ total: number }>([
		{ $match: match },
		{ $group: { _id: "$itemId", quantity: { $sum: "$quantity" } } },
		{
			$lookup: {
				as: "item",
				foreignField: "_id",
				from: "store_items",
				localField: "_id",
			},
		},
		{ $unwind: "$item" },
		{
			$group: {
				_id: null,
				total: {
					$sum: { $multiply: ["$quantity", { $ifNull: ["$item.price", 0] }] },
				},
			},
		},
	]);
	return Math.round(row?.total ?? 0);
}

export async function netWorth(
	steamId: string,
	now = Date.now()
): Promise<NetWorth | null> {
	const hit = netWorthCache.get(steamId);
	if (hit && now - hit.at < NETWORTH_TTL_MS) {
		return hit.value;
	}
	const profile = await ProfileModel.findOne(
		{ steamId },
		{ credits: 1, userId: 1 }
	).lean();
	if (!profile) {
		return null;
	}
	const itemsCents = await inventoryValueCents({
		userId: new mongoose.Types.ObjectId(String(profile.userId)),
	});
	const creditsCents = profile.credits ?? 0;
	const value: NetWorth = {
		computedAt: unix(now),
		creditsCents,
		itemsCents,
		steamId,
		totalCents: creditsCents + itemsCents,
		totalDollars: dollars(creditsCents + itemsCents),
	};
	netWorthCache.set(steamId, { at: now, value });
	return value;
}

export async function economySummary(
	now = Date.now()
): Promise<EconomySummary> {
	if (summaryCache && now - summaryCache.at < SUMMARY_TTL_MS) {
		return summaryCache.value;
	}
	const [itemsCents, currency] = await Promise.all([
		inventoryValueCents({}),
		ProfileModel.aggregate<{ total: number }>([
			{ $group: { _id: null, total: { $sum: "$credits" } } },
		]),
	]);
	const currencyCents = Math.round(currency[0]?.total ?? 0);
	const value: EconomySummary = {
		computedAt: unix(now),
		currencyCents,
		currencyDollars: dollars(currencyCents),
		itemsCents,
		itemsDollars: dollars(itemsCents),
		totalCents: currencyCents + itemsCents,
		totalDollars: dollars(currencyCents + itemsCents),
	};
	summaryCache = { at: now, value };
	return value;
}

/** Legacy match: a `law_spawn.map` row applies when it is a substring of the current map. */
export async function odditySpawns(map: string): Promise<OdditiesResponse> {
	const docs = await GameOdditySpawnModel.find({})
		.select("map model x y z")
		.sort({ _id: 1 })
		.lean();
	return {
		items: docs
			.filter((d) => d.map && map.includes(d.map))
			.map((d) => ({ model: d.model, x: d.x, y: d.y, z: d.z })),
		map,
	};
}

/**
 * Roll a faucet tier for the calling server (legacy weights); `tier` is
 * honoured on dev servers only. `null` = the hourly roll limit is reached.
 */
export async function rollFaucet(
	server: GameServerCtx,
	options: { now?: Date; tier?: number } = {}
): Promise<FaucetRoll | null> {
	const now = options.now ?? new Date();
	const recent = await GameSupplyRollModel.countDocuments({
		createdAt: { $gte: new Date(now.getTime() - 3_600_000) },
		kind: "faucet",
		serverId: server._id,
	});
	if (recent >= FAUCET_ROLLS_PER_HOUR) {
		return null;
	}
	const indexed = FAUCET_TIERS.map((t, index) => ({ ...t, index }));
	const forced =
		server.trust === "dev" && options.tier !== undefined
			? indexed[options.tier]
			: undefined;
	const tier = forced ?? pickWeighted(indexed, (t) => t.weight);
	const expiresAt = new Date(now.getTime() + FAUCET_TTL_MS);
	const doc = await GameSupplyRollModel.create({
		expiresAt,
		kind: "faucet",
		serverId: server._id,
		tier: tier.index,
	});
	return {
		expiresAt: unix(expiresAt.getTime()),
		lootSeconds: tier.lootSeconds,
		name: tier.name,
		rollId: String(doc._id),
		special: tier.index >= FAUCET_SPECIAL_TIER,
		tier: tier.index,
		xp: tier.xp,
	};
}
