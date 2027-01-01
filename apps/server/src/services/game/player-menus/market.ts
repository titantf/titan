// `!market` (titantf/titan#1954): the Marketplace as a menu: browse, search,
// buy a listing for credits, and take your own listings down. Selling,
// auctions, bundles, buy orders and trades for items stay on the website.
import { formatSpan } from "@hype/contracts/contract-time";
import { typeFilterName } from "@hype/contracts/item-type-filter";
import type { Listing } from "@hype/contracts/market";
import {
	type BrowseGroup,
	type BrowseQueryInput,
	browseQuerySchema,
} from "@hype/contracts/market-browse";
import { fullNumber } from "@hype/contracts/number-format";
import { MarketListingModel } from "@hype/db";
import { InsufficientFunds } from "@hype/db/lib/wallet";

import { badRequest, HttpError, notFound } from "../../../lib/errors";
import { hitMongo } from "../../../lib/rate-limit";
import { getProfileByUserId } from "../../commerce/users";
import { copyDetail } from "../../inventory/copy-words";
import { browseMarket } from "../../market/browse";
import { type Actor, copyLabel, itemLabel } from "../../market/common";
import { toListingViews } from "../../market/listing-views";
import {
	buyListing,
	type ListingLean,
	listingsForItem,
	listingsOfUser,
	removeListing,
	resolveStoreItem,
} from "../../market/listings";
import { marketShelves } from "../../market/shelves";
import { plainCredits } from "../../market/trade-post-text";
import { creditsHeldUntil, holdText } from "../../welcome-boost/hold";
import type { ObjectId } from "../core/types";
import type { MenuPlayer, MenuRow, MenuScreen, PlayerMenu } from "./types";

const TITLE = "Market";
const SITE = "/market";
const FIND = "find:";
const MINE = "mine";
const TYPES = "types";

/** Items on a browse page: with the buttons it stays under the row limit. */
const PAGE_SIZE = 40;
const FIND_SIZE = 60;
const LISTINGS_SIZE = 50;
/** What fits in a page id behind "find:". */
const TYPED_MAX = 58;

/** The website's limit (routes/market.ts), on the same counters. */
const LIMIT = { max: 30, windowMs: 60_000 };
const GONE = "That listing is gone. Nothing was charged.";
const CHANGED = "The price changed. Nothing was charged.";
const TOO_FAST = "You are too fast. Try again in a minute.";

/** Recent or by price, the page number, and one type of item. */
const BROWSE_RE = /^b:([rp]):([1-9]\d?)(?::(\S.{0,47}))?$/;
/** An item, or one listing of it. */
const ITEM_RE = /^([il]):([0-9a-f]{24})$/;
/** Listing, the price in cents on the confirm, and the wear of a kept weapon. */
const BUY_RE = /^buy:([0-9a-f]{24}):([1-9]\d{0,9})(?::(\d{1,3}))?$/;
const TAKE_RE = /^take:([0-9a-f]{24})$/;

type StoredListing = ListingLean & { buyerId?: ObjectId | null };

const pageRow = (id: string, text: string): MenuRow => ({
	id,
	kind: "page",
	text,
});

const below = (
	name: string,
	rows: MenuRow[],
	text: string[],
	site = SITE
): MenuScreen => ({ rows, site, text, title: `${TITLE} -> ${name}` });

const balanceOf = async ({ userId }: MenuPlayer): Promise<number> =>
	(await getProfileByUserId(userId)).credits ?? 0;

/** Only items sold for credits: a menu can not offer items in return. */
const browse = (query: BrowseQueryInput) =>
	browseMarket(browseQuerySchema.parse({ ...query, mode: "credits" }), null);

const itemRow = ({ item, minPrice }: BrowseGroup): MenuRow =>
	pageRow(
		`i:${item.id}`,
		// Never null here: every item has a listing for credits.
		`${plainCredits(minPrice ?? 0)}: ${itemLabel(item)}`
	);

async function firstPage(player: MenuPlayer): Promise<MenuScreen> {
	const [{ items, pages, total }, credits] = await Promise.all([
		browse({ limit: PAGE_SIZE }),
		balanceOf(player),
	]);
	return {
		page: "",
		rows: [
			pageRow(MINE, "Your listings"),
			{
				confirm: "Type the name of an item in chat.",
				id: "search",
				kind: "say",
				text: "Search by name",
			},
			pageRow("b:p:1", "Cheapest first"),
			{ ...pageRow(TYPES, "By type"), gap: true },
			...items.map(itemRow),
			...(pages > 1 ? [pageRow("b:r:2", "More")] : []),
		],
		site: SITE,
		text: [
			`You have ${plainCredits(credits)}.`,
			total === 0
				? "Nothing is for sale right now."
				: `${fullNumber(total)} different items for sale, newest first.`,
		],
		title: TITLE,
	};
}

async function browsePage(order: string, page: number, type?: string) {
	const cheap = order === "p";
	const { items, pages, total } = await browse({
		limit: PAGE_SIZE,
		page,
		sort: cheap ? "price_asc" : "recent",
		type,
	});
	const next = `b:${order}:${page + 1}${type ? `:${type}` : ""}`;
	const name = cheap ? "Cheapest first" : "Newest first";
	const rows = items.map(itemRow);
	return below(
		type ? typeFilterName(type) : name,
		page < pages ? [...rows, pageRow(next, "More")] : rows,
		[
			total === 0
				? "Nothing here is for sale right now."
				: `Page ${page} of ${pages}, ${fullNumber(total)} items.`,
		]
	);
}

async function typesPage(): Promise<MenuScreen> {
	const { facets } = await browse({ limit: 1 });
	const rows = facets.types.map(({ value }) =>
		pageRow(`b:p:1:${value}`, typeFilterName(value))
	);
	return below("By type", rows, []);
}

async function findPage(q: string): Promise<MenuScreen> {
	const query = { limit: FIND_SIZE, q, sort: "price_asc" } as const;
	const { items, total } = await browse(query);
	return below("Search", items.map(itemRow), [
		`You typed: ${q}`,
		total === 0 ? "Nothing with this name is for sale." : "",
		total > FIND_SIZE
			? `First ${FIND_SIZE} of ${fullNumber(total)} items. Type more of the name.`
			: "",
	]);
}

const isOwn = ({ seller }: Listing, { userId }: MenuPlayer) =>
	seller.userId === String(userId);

function offerRow(listing: Listing, player: MenuPlayer): MenuRow {
	const { id, item, price, seller } = listing;
	const about = (item && copyDetail(item)) ?? `from ${seller.name}`;
	return pageRow(
		`l:${id}`,
		`${plainCredits(price)}: ${isOwn(listing, player) ? "Yours" : about}`
	);
}

async function itemPage(player: MenuPlayer, id: string): Promise<MenuScreen> {
	const [item, { items, nextCursor }, credits] = await Promise.all([
		resolveStoreItem(id),
		listingsForItem(id, undefined, LISTINGS_SIZE, { viewerId: player.userId }),
		balanceOf(player),
	]);
	if (!item) {
		throw notFound("That item is no longer there.");
	}
	// Switched off since: only the seller has something to do here.
	const stopped = items[0]?.stopped;
	const shown = stopped ? items.filter((one) => isOwn(one, player)) : items;
	const rows = shown.map((listing) => offerRow(listing, player));
	const text = [
		itemLabel(item),
		`You have ${plainCredits(credits)}.`,
		stopped ?? "",
		items.length === 0 ? "Nobody sells this for credits right now." : "",
		nextCursor ? `The ${LISTINGS_SIZE} cheapest. More on the website.` : "",
	];
	return below(item.name, rows, text, `${SITE}/${id}`);
}

const listingOf = (id: string) =>
	MarketListingModel.findById(id).lean<StoredListing>();

/** Null: for items, or one of the five of the old site without a price. */
const creditPrice = ({ forItems, price }: Listing): number | null =>
	!forItems && typeof price === "number" ? price : null;

function priceText(listing: Listing): string {
	const other = listing.forItems ? "Items" : "No price";
	const price = creditPrice(listing);
	return price === null ? other : plainCredits(price);
}

const takeRow = ({ id, item }: Listing): MenuRow => ({
	confirm: `It comes off the market and goes back to your inventory. Take down ${copyLabel(item)}?`,
	id: `take:${id}`,
	kind: "act",
	text: "Take it down",
	yes: "Take it down",
});

/**
 * The price and the wear are in the id: `buy` refuses another price than the
 * one confirmed, and a weapon that is far more worn by then.
 */
async function buyPart(player: MenuPlayer, listing: Listing, price: number) {
	const credits = await balanceOf(player);
	const [heldUntil] = await creditsHeldUntil([player], new Date());
	const hold = heldUntil ? holdText(heldUntil) : "";
	const more = `You need ${plainCredits(price - credits)} more.`;
	const refusal = credits < price ? more : hold;
	const cost = plainCredits(price);
	const wear = listing.item?.wear;
	const confirm = [
		`You pay ${cost} now.`,
		`Your balance after that: ${plainCredits(credits - price)}.`,
		"The item goes to your inventory.",
		// Last: only a long name may be cut, never the money.
		`Buy ${copyLabel(listing.item)}?`,
	].join(" ");
	const row: MenuRow = {
		confirm: refusal ? "" : confirm,
		id: `buy:${listing.id}:${price}${wear ? `:${wear.percent}` : ""}`,
		kind: "act",
		off: refusal !== "",
		text: `Buy for ${cost}`,
		yes: `Pay ${cost}`,
	};
	return { row, text: `You have ${plainCredits(credits)}. ${refusal}`.trim() };
}

/** What the player can do with a listing: take their own down, or buy it. */
async function listingPart(
	player: MenuPlayer,
	listing: Listing
): Promise<{ rows: MenuRow[]; text: string }> {
	const { stopped = "" } = listing;
	const price = creditPrice(listing);
	if (price === null || isOwn(listing, player)) {
		const text = `This is your listing. ${stopped}`.trim();
		return { rows: [takeRow(listing)], text };
	}
	if (stopped) {
		return { rows: [], text: stopped };
	}
	const { row, text } = await buyPart(player, listing, price);
	return { rows: [row], text };
}

async function listingPage(player: MenuPlayer, id: string) {
	const stored = await listingOf(id);
	const active = stored?.status === "active" ? [stored] : [];
	const [listing] = await toListingViews(active, player.userId);
	const price = listing ? creditPrice(listing) : null;
	const own = listing ? isOwn(listing, player) : false;
	if (!(listing && (own || price !== null))) {
		throw notFound("That listing is gone.");
	}
	const { rows, text } = await listingPart(player, listing);
	const quantity = listing.attributes?.quantity ?? 1;
	const listed = formatSpan(Date.now() - Date.parse(listing.createdAt));
	return below(
		listing.item?.name ?? "Listing",
		rows,
		[
			copyLabel(listing.item),
			quantity > 1 ? `A stack of ${fullNumber(quantity)}.` : "",
			listing.stopped && !own ? "" : `Price: ${priceText(listing)}`,
			text,
			own ? "" : `Seller: ${listing.seller.name}`,
			`Listed ${listed} ago.`,
		],
		listing.item ? `${SITE}/${listing.item.id}` : SITE
	);
}

async function minePage({ userId }: MenuPlayer): Promise<MenuScreen> {
	const [{ items, nextCursor }, { total, used }] = await Promise.all([
		listingsOfUser(userId, undefined, LISTINGS_SIZE),
		marketShelves(userId),
	]);
	const rows = items.map((listing) =>
		pageRow(
			`l:${listing.id}`,
			`${priceText(listing)}: ${itemLabel(listing.item)}`
		)
	);
	const text = [
		items.length === 0 ? "You have no items listed." : "",
		`${used} of ${total} shelves in use.`,
		nextCursor ? `The newest ${LISTINGS_SIZE}. More on the website.` : "",
		"Sell items and see your auctions on the website.",
	];
	return below("Your listings", rows, text, `${SITE}/mine`);
}

async function countHit({ actor }: MenuPlayer, key: string): Promise<void> {
	const { count } = await hitMongo(`${key}:u:${actor.id}`, LIMIT.windowMs);
	if (count > LIMIT.max) {
		throw new HttpError(429, "RATE_LIMITED", TOO_FAST);
	}
}

/** The seller reads this name in "sold to ...". */
async function marketActor({ steamId, userId }: MenuPlayer): Promise<Actor> {
	const { name } = await getProfileByUserId(userId);
	return { name: name || "a player", steamId, userId };
}

/** What the player confirmed: cents, and percent of durability left. */
interface Confirmed {
	price: number;
	wear?: number;
}

async function charge(
	player: MenuPlayer,
	id: string,
	{ price, wear }: Confirmed
) {
	try {
		return await buyListing(await marketActor(player), id, wear);
	} catch (error) {
		// The wallet's own sentence counts credits in cents.
		if (error instanceof InsufficientFunds) {
			const message = `You do not have ${plainCredits(price)}. Nothing was charged.`;
			// biome-ignore lint/style/useErrorCause: a refusal of its own, nothing broke
			throw new HttpError(400, "INSUFFICIENT_FUNDS", message);
		}
		throw error;
	}
}

async function buy(player: MenuPlayer, id: string, confirmed: Confirmed) {
	await countHit(player, "market.buy");
	const listing = await listingOf(id);
	const mine = String(listing?.buyerId) === String(player.userId);
	const page = `i:${String(listing?.itemId)}`;
	if (listing?.status === "sold" && mine) {
		const message = "You bought this already. Nothing more was charged.";
		return { message, page };
	}
	if (listing?.status !== "active") {
		throw new HttpError(409, "SOLD", GONE);
	}
	if (listing.price !== confirmed.price) {
		throw new HttpError(409, "PRICE_CHANGED", CHANGED);
	}
	const { label, price } = await charge(player, id, confirmed);
	const left = plainCredits(await balanceOf(player));
	const message = `Bought for ${plainCredits(price)}, you have ${left} left: ${label}`;
	return { message, page };
}

async function takeDown(player: MenuPlayer, id: string) {
	await countHit(player, "market.write");
	const listing = await listingOf(id);
	const mine = String(listing?.sellerId) === String(player.userId);
	if (mine && listing?.status === "removed") {
		return { message: "This listing is down already.", page: MINE };
	}
	if (mine && listing?.status === "sold") {
		throw new HttpError(409, "SOLD", "Too late: this item was sold.");
	}
	const { label } = await removeListing(await marketActor(player), id);
	return { message: `Back in your inventory: ${label}`, page: MINE };
}

const act: PlayerMenu["act"] = async (player, { action, text }) => {
	if (action === "search") {
		const name = text.trim().slice(0, TYPED_MAX);
		if (!name) {
			throw badRequest("Type a part of the name.");
		}
		return { message: `Search: ${name}`, page: `${FIND}${name}` };
	}
	const [, buyId, cents, percent] = BUY_RE.exec(action) ?? [];
	if (buyId) {
		const wear = percent ? Number(percent) : undefined;
		return await buy(player, buyId, { price: Number(cents), wear });
	}
	const [, takeId] = TAKE_RE.exec(action) ?? [];
	if (takeId) {
		return await takeDown(player, takeId);
	}
	throw notFound("That is no longer there.");
};

const screen: PlayerMenu["screen"] = async (player, page) => {
	const name = page.startsWith(FIND) ? page.slice(FIND.length).trim() : "";
	if (name) {
		return await findPage(name);
	}
	if (page === "" || page.startsWith(FIND)) {
		return await firstPage(player);
	}
	if (page === MINE) {
		return await minePage(player);
	}
	if (page === TYPES) {
		return await typesPage();
	}
	const [, kind, id] = ITEM_RE.exec(page) ?? [];
	if (id) {
		return await (kind === "i" ? itemPage : listingPage)(player, id);
	}
	const [, order, at, type] = BROWSE_RE.exec(page) ?? [];
	if (order) {
		return await browsePage(order, Number(at), type);
	}
	throw notFound();
};

export const marketMenu: PlayerMenu = { act, finds: true, screen };
