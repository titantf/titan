// The trades of a "posted a trade" post (#1369): what the trader has and
// wants, and whether the trade is still open. The payload only names the
// trades; they are read here with the page of posts, so an edit shows and a
// closed or deleted trade says so. Both boards: titan's trade posts and the
// TF2 listings of the Outpost (things marked `tf2`).
//
// Everything here is on the trade's own public page. A Gift Wrap present stays
// a present, also when it has left the inventory.
import { itemTargetHref } from "@hype/contracts/item-mentions";
import { QUALITY_COLOR } from "@hype/contracts/tf2-trading/naming";
import { LIVE_STATUSES } from "@hype/contracts/tf2-trading/posts";
import { formatPrice } from "@hype/contracts/tf2-trading/price";
import {
	DELETED,
	type Tf2ListingDoc,
	Tf2ListingModel,
	TradePostModel,
} from "@hype/db";

import { type LinkedItem, loadDefinitions, PRESENT } from "../core/item-links";
import { inventoryCopies } from "../inventory/item-copies";
import { hidesItem } from "../inventory/present-view";
import type { PostLean } from "../market/trade-post-views";
import type { StoredWant } from "../tf2/trading/listings/present-listing";
import { isObjectIdString } from "./ids";
import { groupTiles, type PostItem, tile } from "./post-items";
import { fmt, price, TRADE_BOARDS } from "./post-words";
import type { NamedThing } from "./system-posts";

/** Trades one post shows, the newest first; its headline has the number. */
const TRADES_SHOWN = 3;
/** Things a side shows; the rest are counted. */
const SIDE_SHOWN = 5;

/** One thing of a trade: an item of titan, a TF2 item, or words. */
export interface TradeThing {
	/** How many of it, when several. */
	count?: number;
	/** The picture of a TF2 item. */
	image?: string;
	/** An item of titan, as its tile. */
	item?: PostItem;
	name: string;
	/** The quality colour of a TF2 item. */
	tone?: string;
}

export interface TradeSide {
	list: TradeThing[];
	more: number;
}

export interface PostTrade {
	closed: boolean;
	has: TradeSide;
	/** Its own page; the board when it is gone. */
	href: string;
	id: string;
	wants: TradeSide;
}

type TitanTrade = Pick<
	PostLean,
	"_id" | "expiresAt" | "has" | "hasCredits" | "hasGems" | "status" | "wants"
>;
type Tf2Trade = Pick<
	Tf2ListingDoc,
	"_id" | "haves" | "hidden" | "status" | "wants"
>;

/** A trade a post names, with the items the post named of it. */
interface TradeRef {
	id: string;
	items: Set<string>;
	tf2: boolean;
}

interface StoredPost {
	_id: unknown;
	deleted?: number;
	kind?: unknown;
	payload?: unknown;
}

function tradesOf({ deleted, kind, payload }: StoredPost): TradeRef[] {
	const { things } = (payload ?? {}) as { things?: unknown };
	if (
		kind !== "trade_posted" ||
		(deleted ?? 0) !== DELETED.visible ||
		!Array.isArray(things)
	) {
		return [];
	}
	const found = new Map<string, TradeRef>();
	for (const thing of things as (Partial<NamedThing> | null)[]) {
		const id = thing?.id;
		if (typeof id !== "string" || !isObjectIdString(id)) {
			continue;
		}
		const trade = found.get(id) ?? {
			id,
			items: new Set<string>(),
			tf2: thing?.tf2 === true,
		};
		if (thing?.itemId) {
			trade.items.add(String(thing.itemId));
		}
		found.set(id, trade);
	}
	return [...found.values()].slice(0, TRADES_SHOWN);
}

const sideOf = (things: readonly TradeThing[], unseen = 0): TradeSide => ({
	list: things.slice(0, SIDE_SHOWN),
	more: Math.max(0, things.length - SIDE_SHOWN) + unseen,
});

const NOTHING: TradeSide = { list: [], more: 0 };

/** A trade that was deleted, or that a moderator hid. */
const goneTrade = ({ id, tf2 }: TradeRef): PostTrade => ({
	closed: true,
	has: NOTHING,
	href: tf2 ? TRADE_BOARDS.tf2 : TRADE_BOARDS.titan,
	id,
	wants: NOTHING,
});

/* ------------------------------ titan's items ----------------------------- */

interface TitanLookup {
	copies: Awaited<ReturnType<typeof inventoryCopies>>;
	definitions: ReadonlyMap<string, LinkedItem>;
}

/** The tile of a posted copy; null when it is not known what it may show. */
function copyTile(
	{ inventoryItemId, itemId }: TitanTrade["has"][number],
	{ copies, definitions }: TitanLookup,
	{ id, items }: TradeRef
): PostItem | null {
	const copy = copies.get(String(inventoryItemId));
	const page =
		copy?.serial && itemTargetHref({ place: "copy", ref: String(copy.serial) });
	if (copy && hidesItem(copy.wrap)) {
		return tile(PRESENT, page || `/market/posts/${id}`);
	}
	const item = definitions.get(String(itemId));
	// A copy that is gone may have been a present; the post named the others.
	if (!(item && (copy || items.has(String(itemId))))) {
		return null;
	}
	return tile(
		item,
		page || itemTargetHref({ place: "catalog", ref: item.id }),
		1,
		copy
	);
}

const itemThing = (item: PostItem): TradeThing => ({ item, name: item.name });

/** Credits (in cents) and gems, as words. */
const moneyThings = (credits: number, gems: number): TradeThing[] => [
	...(credits > 0 ? [{ name: `${price(credits)} credits` }] : []),
	...(gems > 0 ? [{ name: `${fmt(gems)} gems` }] : []),
];

function wantedThing(
	{ amount, itemId, kind }: TitanTrade["wants"][number],
	{ definitions }: TitanLookup
): TradeThing[] {
	if (kind === "credits") {
		return moneyThings(amount ?? 0, 0);
	}
	if (kind === "gems") {
		return moneyThings(0, amount ?? 0);
	}
	if (kind === "offers") {
		return [{ name: "Open to offers" }];
	}
	const item = definitions.get(String(itemId));
	return item
		? [
				itemThing(
					tile(item, itemTargetHref({ place: "catalog", ref: item.id }))
				),
			]
		: [];
}

function titanTrade(
	trade: TitanTrade,
	ref: TradeRef,
	lookup: TitanLookup
): PostTrade {
	const tiles = trade.has.flatMap((row) => copyTile(row, lookup, ref) ?? []);
	return {
		closed: trade.status !== "open" || trade.expiresAt.getTime() <= Date.now(),
		has: sideOf(
			[
				...groupTiles(tiles).map(itemThing),
				...moneyThings(trade.hasCredits, trade.hasGems),
			],
			trade.has.length - tiles.length
		),
		href: `/market/posts/${ref.id}`,
		id: ref.id,
		wants: sideOf(trade.wants.flatMap((want) => wantedThing(want, lookup))),
	};
}

async function titanLookup(
	trades: readonly TitanTrade[]
): Promise<TitanLookup> {
	const [copies, definitions] = await Promise.all([
		// As a visitor who is nobody in the trade sees them.
		inventoryCopies(
			trades.flatMap(({ has }) => has.map((row) => row.inventoryItemId)),
			null
		),
		loadDefinitions(
			new Set(
				trades.flatMap(({ has, wants }) =>
					[...has, ...wants].flatMap(({ itemId }) =>
						itemId ? String(itemId) : []
					)
				)
			)
		),
	]);
	return { copies, definitions };
}

/* -------------------------------- TF2 items ------------------------------- */

const tf2Thing = (
	{ iconUrl, name, spec }: Tf2Trade["haves"][number] | Tf2WantItem,
	count: number
): TradeThing => ({
	...(count > 1 && { count }),
	...(iconUrl && { image: iconUrl }),
	name,
	tone: QUALITY_COLOR[spec.quality ?? "unique"],
});

type Tf2WantItem = NonNullable<StoredWant["item"]>;

function tf2Want({ item, kind, price: asked, quantity, text }: StoredWant) {
	if (kind === "item" && item) {
		return tf2Thing(item, quantity ?? 1);
	}
	return { name: (asked ? formatPrice(asked) : text) || "Offers" };
}

function tf2Trade(trade: Tf2Trade, ref: TradeRef): PostTrade {
	const { haves, hidden, status, wants } = trade;
	if (hidden) {
		return goneTrade(ref);
	}
	const same = Map.groupBy(
		haves,
		({ iconUrl, name, spec }) => `${name} ${spec.quality ?? ""} ${iconUrl}`
	);
	return {
		closed: !LIVE_STATUSES.includes(status),
		has: sideOf(
			[...same.values()].flatMap(([one, ...others]) =>
				one ? [tf2Thing(one, others.length + 1)] : []
			)
		),
		href: `${TRADE_BOARDS.tf2}/${ref.id}`,
		id: ref.id,
		wants: sideOf((wants as StoredWant[]).map(tf2Want)),
	};
}

/* ---------------------------------- posts --------------------------------- */

/** The rows with these ids by id; no query for none. */
async function byId<T extends { _id: unknown }>(
	ids: string[],
	read: (ids: string[]) => Promise<T[]>
): Promise<Map<string, T>> {
	const rows = ids.length > 0 ? await read(ids) : [];
	return new Map(rows.map((row) => [String(row._id), row]));
}

/** The trades of a page of posts, by post id; none for a removed post. */
export async function loadPostTrades(
	posts: readonly StoredPost[]
): Promise<Map<string, PostTrade[]>> {
	const asked = new Map(
		posts.flatMap((post) => {
			const trades = tradesOf(post);
			return trades.length > 0 ? [[String(post._id), trades] as const] : [];
		})
	);
	const refs = [...asked.values()].flat();
	const idsOf = (tf2: boolean) =>
		refs.flatMap((ref) => (ref.tf2 === tf2 ? ref.id : []));
	const [titanTrades, tf2Trades] = await Promise.all([
		byId(idsOf(false), (ids) =>
			TradePostModel.find({ _id: { $in: ids } })
				.select("expiresAt has hasCredits hasGems status wants")
				.lean<TitanTrade[]>()
		),
		byId(idsOf(true), (ids) =>
			Tf2ListingModel.find({ _id: { $in: ids } })
				.select("haves hidden status wants")
				.lean<Tf2Trade[]>()
		),
	]);
	const lookup = await titanLookup([...titanTrades.values()]);
	const shown = (ref: TradeRef): PostTrade => {
		const [own, other] = [titanTrades.get(ref.id), tf2Trades.get(ref.id)];
		if (own) {
			return titanTrade(own, ref, lookup);
		}
		return other ? tf2Trade(other, ref) : goneTrade(ref);
	};
	return new Map([...asked].map(([id, trades]) => [id, trades.map(shown)]));
}
