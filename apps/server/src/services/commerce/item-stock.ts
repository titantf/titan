// The TF2 items a player can withdraw for gems (titantf/titan#524): what the
// trade bot holds, each copy with its price. Two reads must agree on a copy:
// the bot's own report (what it can offer, under Steam's name) and its Steam
// backpack read by the server (what the item is). A copy without a price is
// not offered, and neither is one that another open order holds.
import type {
	ItemDeliveryState,
	WithdrawItem,
	WithdrawStock,
} from "@hype/contracts/item-withdrawals";
import { type ItemSpec, specKey } from "@hype/contracts/tf2-trading/item-spec";
import type {
	CatalogKind,
	DescribedItem,
	OwnedItem,
} from "@hype/contracts/tf2-trading/items";
import {
	ExchangeOrderModel,
	type ExchangeOrderType,
	StockModel,
	type StockType,
	TradeBotStockModel,
} from "@hype/db";

import { logEvent } from "../../lib/request-log";
import { cached } from "../stats/cache";
import { loadSalePrices } from "../tf2/prices/item-prices";
import { presentSpec } from "../tf2/trading/items/present-item";
import { tradingDeps } from "../tf2/trading/live-deps";
import { botWorks } from "../tradebot/bot-status";
import {
	HEARTBEAT_MAX_AGE_MS,
	itemsOpen,
	type TradebotConfig,
} from "../tradebot/config";
import { sendingAllowed } from "../tradebot/payout-order";
import { SCRAP_PER_REFINED, WITHDRAW_GEMS_PER_REFINED } from "./constants";
import { isDuplicateKey } from "./errors";
import type { ClientSession } from "./types";

const TF2_KEY = 5021;
const REFINED_METAL = 5002;
/** Lower craft numbers sell for more than the price list says. */
const PLAIN_CRAFT_NUMBER = 100;
/** How long visitors of the page share one read of the bot's items. */
const SHARED_MS = 10_000;

/** One copy the bot holds, priced. */
export interface StockCopy {
	assetId: string;
	gems: number;
	item: DescribedItem;
	key: string;
	kind: CatalogKind;
	/** Steam's market_hash_name of the copy; empty without a bot report. */
	marketName: string;
	scrap: number;
}

export interface BotItems {
	copies: StockCopy[];
	delivery: ItemDeliveryState;
	/** False when Steam did not answer: `copies` is empty and says nothing. */
	readable: boolean;
}

/** Gems for one copy: the trade value at the withdrawal rate, rounded up. */
export const withdrawPrice = (scrap: number): number =>
	Math.ceil((scrap * WITHDRAW_GEMS_PER_REFINED) / SCRAP_PER_REFINED);

/**
 * The list price is the plain item's: painted and early copies are worth more,
 * and so are ones with a spell, a strange part or the like.
 */
const isPlainCopy = ({ extras, spec }: OwnedItem): boolean =>
	!(extras || spec.paint) &&
	(spec.craftNumber === undefined || spec.craftNumber > PLAIN_CRAFT_NUMBER);

/** What a stock row is grouped by: the item without its craft number. */
const rowSpec = (spec: ItemSpec): ItemSpec =>
	presentSpec({ ...spec, craftNumber: undefined });

/** The names of the bot's last report by asset id; null when it is too old. */
async function reportedNames(now: Date): Promise<Map<string, string> | null> {
	const report = await TradeBotStockModel.findOne({
		_id: "bot",
		at: { $gt: new Date(now.getTime() - HEARTBEAT_MAX_AGE_MS) },
	}).lean<{ items: { assetId: string; name: string }[] }>();
	return report
		? new Map(report.items.map(({ assetId, name }) => [assetId, name]))
		: null;
}

/**
 * Saves the bot's report of everything it can offer, made at `at`. One that
 * arrives after a newer report changes nothing.
 */
export async function recordBotStock(
	items: { assetId: string; name: string }[],
	at = new Date()
): Promise<void> {
	try {
		await TradeBotStockModel.updateOne(
			{ _id: "bot", at: { $lte: at } },
			{ $set: { at, items } },
			{ upsert: true }
		);
	} catch (error) {
		// The stored report is newer, so the upsert tried to add a second one.
		if (!isDuplicateKey(error)) {
			throw error;
		}
	}
}

async function pricedCopies(
	botSteamId: string,
	names: ReadonlyMap<string, string> | null,
	toShow: boolean
): Promise<StockCopy[]> {
	const deps = tradingDeps();
	const [backpack, catalog] = await Promise.all([
		deps.backpack(botSteamId),
		deps.catalog(),
	]);
	const owned = backpack.filter(
		(item) =>
			item.tradable &&
			isPlainCopy(item) &&
			(names === null || names.has(item.assetId))
	);
	const priceOf = await loadSalePrices(
		owned.map((item) => item.spec),
		toShow
	);
	return owned.flatMap((item) => {
		const kind = catalog.item(item.spec.defindex)?.kind;
		const scrap = priceOf(item.spec);
		if (!(kind && scrap)) {
			return [];
		}
		const spec = rowSpec(item.spec);
		return [
			{
				assetId: item.assetId,
				gems: withdrawPrice(scrap),
				item: {
					classes: item.classes,
					iconUrl: item.iconUrl,
					name: item.name,
					spec,
				},
				key: specKey(spec),
				kind,
				marketName: names?.get(item.assetId) ?? "",
				scrap,
			},
		];
	});
}

/** Everything the bot holds that has a price, held copies included. */
export async function readBotItems(
	config: TradebotConfig,
	now = new Date()
): Promise<BotItems> {
	const [sending, works, names] = await Promise.all([
		sendingAllowed(config, now),
		botWorks(config, now),
		reportedNames(now),
	]);
	let delivery: ItemDeliveryState = "off";
	if (sending && itemsOpen(config)) {
		delivery = works && names ? "open" : "offline";
	}
	if (!config.botSteamId) {
		return { copies: [], delivery: "off", readable: false };
	}
	try {
		return {
			copies: await pricedCopies(config.botSteamId, names, delivery !== "open"),
			delivery,
			readable: true,
		};
	} catch (error) {
		logEvent("warn", { action: "exchange.item-stock.unreadable" }, error);
		return { copies: [], delivery, readable: false };
	}
}

/**
 * Keys and Refined Metal the bot still owes, by defindex: to withdrawals of
 * metal, and to orders by card, paid or with the payment page still open
 * (then what the order holds). None of them names its copies.
 * A failed order still counts: staff can deliver it later.
 */
async function owedCopies(
	session?: ClientSession
): Promise<Map<number, number>> {
	const rows = await ExchangeOrderModel.aggregate<{
		_id: ExchangeOrderType;
		amount: number;
	}>([
		{
			$match: {
				"items.assetId": { $exists: false },
				status: { $in: ["awaiting_payment", "pending", "failed"] },
				type: { $in: ["Withdraw Gems", "Buy Refined", "Buy Keys"] },
			},
		},
		{
			$group: {
				_id: "$type",
				amount: {
					$sum: {
						$cond: [
							{ $eq: ["$status", "awaiting_payment"] },
							{ $ifNull: ["$stockReserved", 0] },
							"$amount",
						],
					},
				},
			},
		},
	]).session(session ?? null);
	const amountOf = (type: ExchangeOrderType) =>
		rows.find((row) => row._id === type)?.amount ?? 0;
	return new Map([
		[TF2_KEY, amountOf("Buy Keys")],
		[
			REFINED_METAL,
			amountOf("Buy Refined") +
				Math.ceil(amountOf("Withdraw Gems") / SCRAP_PER_REFINED),
		],
	]);
}

/**
 * The copies nobody else gets: not in an order that is open, being looked at
 * or already delivered, and not owed to an order of keys or metal.
 */
export async function freeCopies(
	copies: StockCopy[],
	session?: ClientSession
): Promise<StockCopy[]> {
	if (copies.length === 0) {
		return [];
	}
	const taken = await ExchangeOrderModel.find(
		{
			"items.assetId": { $in: copies.map((copy) => copy.assetId) },
			status: { $in: ["pending", "failed", "delivered"] },
		},
		{ "items.assetId": 1 },
		session ? { session } : {}
	).lean<{ items: { assetId: string }[] }[]>();
	const held = new Set(
		taken.flatMap((order) => order.items.map((item) => item.assetId))
	);
	const owed = await owedCopies(session);
	return copies.filter((copy) => {
		if (held.has(copy.assetId)) {
			return false;
		}
		const { defindex } = copy.item.spec;
		const due = owed.get(defindex) ?? 0;
		if (due > 0) {
			owed.set(defindex, due - 1);
		}
		return due <= 0;
	});
}

/** What a copy is sold as by card: a key, refined metal, or not at all. */
export function stockTypeOf({ item }: StockCopy): StockType | null {
	if (item.spec.defindex === TF2_KEY) {
		return "key";
	}
	return item.spec.defindex === REFINED_METAL ? "refined" : null;
}

/**
 * Card orders hold keys and metal by number, item orders hold exact copies.
 * Both write the stock row, so of two at the same moment one waits for the
 * other and counts again.
 */
export async function lockCardStock(
	copies: readonly StockCopy[],
	session: ClientSession
): Promise<void> {
	const types = new Set(
		copies.map(stockTypeOf).filter((type) => type !== null)
	);
	if (types.size > 0) {
		await StockModel.updateMany(
			{ type: { $in: [...types] } },
			{ $inc: { __v: 1 } },
			{ session }
		);
	}
}

/** Copies of one key as one row, in the order they are held. */
export function stockRows(copies: readonly StockCopy[]): WithdrawItem[] {
	const rows = new Map<string, WithdrawItem>();
	for (const { gems, item, key, kind, scrap } of copies) {
		const row = rows.get(key);
		if (row) {
			row.available += 1;
		} else {
			rows.set(key, {
				available: 1,
				classes: item.classes,
				gems,
				iconUrl: item.iconUrl,
				key,
				kind,
				name: item.name,
				scrap,
				spec: item.spec,
			});
		}
	}
	return [...rows.values()];
}

/** One read for everybody who looks at the page. An order reads its own. */
export const sharedBotItems = (config: TradebotConfig): Promise<BotItems> =>
	cached("exchange:bot-items", SHARED_MS, () => readBotItems(config));

/** GET /exchange/items: what can be withdrawn now, and whether it can. */
export async function withdrawStock(
	config: TradebotConfig,
	read: (config: TradebotConfig) => Promise<BotItems> = readBotItems
): Promise<WithdrawStock> {
	const { copies, delivery, readable } = await read(config);
	return {
		delivery,
		items: stockRows(await freeCopies(copies)),
		maxRefined: config.payouts.maxRefined,
		readable,
	};
}
