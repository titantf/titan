// The Outpost for the game servers (#1372, #1379): titan trade posts and TF2
// listings read from their two collections and merged into one list, newest or
// bumped first. Both sort on (bumpedAt, _id) and both have an index for it, so
// a page reads at most `limit + 1` rows of each however long the list is.
import type { Listing } from "@hype/contracts/tf2-trading/listing";
import type { TradePost } from "@hype/contracts/trade-posts";
import {
	GamePresenceModel,
	ProfileModel,
	type Tf2ListingDoc,
	Tf2ListingModel,
	TradePostModel,
} from "@hype/db";
import { cursorFilter, cursorPage, cursorRange } from "@hype/db/lib/pagination";
import type {
	OutpostListItem,
	OutpostListQuery,
	OutpostListResponse,
} from "@hype/game-contract";

import { chatName } from "../../chat/mention-look";
import { type PostLean, toPostViews } from "../../market/trade-post-views";
import { presentListing } from "../../tf2/trading/listings/present-listing";
import { asFilter, LIVE_FILTER } from "../../tf2/trading/posts/post-store";
import { presentAll } from "../../tf2/trading/posts/present";
import type { ObjectId } from "../core/types";
import { tf2ItemFilter, titanItemFilter } from "./item-search";
import { oneLine, type Sides, sideText, tf2Sides, titanSides } from "./side";

/** How much of the Has text's length the Wants text gets. */
const WANTS_SHARE = 0.6;
const NEWEST = [
	["bumpedAt", -1],
	["_id", -1],
] as [string, -1][];

const OPEN_POST = { status: "open" } as const;
const OPEN_LISTING = {
	hidden: false,
	kind: "listing",
	status: LIVE_FILTER,
} as const;

type Row =
	{ doc: PostLean; kind: "titan" } | { doc: Tf2ListingDoc; kind: "tf2" };

/** An ISO time as the unix seconds the game reads. */
export const seconds = (iso: string): number =>
	Math.floor(Date.parse(iso) / 1000);

/** The fields both answers start with. */
export const titanHead = (post: TradePost) => ({
	bumpedAt: seconds(post.bumpedAt),
	id: post.id,
	kind: "titan" as const,
	link: `/market/posts/${post.code}`,
	// The poster's Steam link is theirs to share: an offer goes through the post.
	steamOfferUrl: "",
	trader: { name: oneLine(post.user.name), steamId: post.user.steamId },
});

export const tf2Head = (listing: Listing) => ({
	bumpedAt: seconds(listing.bumpedAt),
	id: listing.id,
	kind: "tf2" as const,
	link: `/outpost/${listing.id}`,
	steamOfferUrl: listing.tradeOfferUrl,
	trader: { name: oneLine(listing.owner.name), steamId: listing.owner.steamId },
});

/**
 * Every item it listed was sold since (its sweep closes it within minutes), or
 * none can be traded any more and it offers no credits or gems next to them.
 */
export const soldOut = ({ has }: TradePost): boolean => {
	const { credits, gems, items } = has;
	if (items.length === 0) {
		return false;
	}
	return (
		items.every(({ gone }) => gone) ||
		(credits === 0 &&
			gems === 0 &&
			items.every(({ gone, stopped }) => gone || Boolean(stopped)))
	);
};

/** SteamID64s of the players with an open session on this server. */
export async function playersOn(serverId: ObjectId): Promise<string[]> {
	const rows = await GamePresenceModel.find(
		{ endedAt: null, serverId },
		{ steamId: 1 }
	).lean<{ steamId: string }[]>();
	return [...new Set(rows.map((row) => row.steamId))];
}

/** SteamID64s of everyone with an open listing, on a server or not. */
export async function openTraders(): Promise<string[]> {
	const [titan, tf2] = await Promise.all([
		TradePostModel.distinct("steamId", OPEN_POST),
		Tf2ListingModel.distinct(
			"ownerSteamId",
			asFilter<Tf2ListingDoc>(OPEN_LISTING)
		),
	]);
	return [...new Set([...titan, ...tf2].map((id) => String(id ?? "")))].filter(
		Boolean
	);
}

/** The open traders whose name fits best: all of it, its start, or a part. */
async function tradersNamed(name: string): Promise<string[]> {
	const wanted = chatName(name).toLowerCase();
	if (!wanted) {
		return [];
	}
	const rows = await ProfileModel.find(
		{ steamId: { $in: await openTraders() } },
		{ name: 1, steamId: 1 }
	).lean<{ name?: string | null; steamId: string }[]>();
	const known = rows.map((row) => ({
		name: chatName(row.name).toLowerCase(),
		steamId: row.steamId,
	}));
	const fits = [
		known.filter((row) => row.name === wanted),
		known.filter((row) => row.name.startsWith(wanted)),
		known.filter((row) => row.name.includes(wanted)),
	].find((found) => found.length > 0);
	return (fits ?? []).map((row) => row.steamId);
}

/** Whose listings to read: null for everyone's. */
async function tradersOf(
	{ here, name, trader }: OutpostListQuery,
	serverId: ObjectId
): Promise<string[] | null> {
	if (name) {
		return tradersNamed(name);
	}
	if (here !== "1") {
		return trader ? [trader] : null;
	}
	const present = await playersOn(serverId);
	return trader ? present.filter((id) => id === trader) : present;
}

function newestFirst(a: Row, b: Row): number {
	return (
		b.doc.bumpedAt.getTime() - a.doc.bumpedAt.getTime() ||
		(String(b.doc._id) > String(a.doc._id) ? 1 : -1)
	);
}

type PageQuery = Pick<OutpostListQuery, "cursor" | "item" | "kind" | "limit">;

/** The next rows of both collections, one more than a page needs of each. */
async function readRows(
	{ cursor, item, kind, limit }: PageQuery,
	traders: string[] | null
): Promise<Row[]> {
	const after = {
		...cursorRange(cursor, "bumpedAt"),
		...cursorFilter(cursor, "bumpedAt"),
	};
	const of = (field: string) =>
		traders ? { [field]: { $in: traders } } : undefined;
	const [titanItems, tf2Items] = await Promise.all([
		item && kind !== "tf2" ? titanItemFilter(item) : {},
		item && kind !== "titan" ? tf2ItemFilter(item) : {},
	]);
	const [titan, tf2] = await Promise.all([
		kind === "tf2" || titanItems === null
			? []
			: TradePostModel.find({
					...after,
					...of("steamId"),
					...OPEN_POST,
					...titanItems,
				})
					.sort(NEWEST)
					.limit(limit + 1)
					.lean<PostLean[]>(),
		kind === "titan" || tf2Items === null
			? []
			: Tf2ListingModel.find(
					asFilter<Tf2ListingDoc>({
						...after,
						...of("ownerSteamId"),
						...OPEN_LISTING,
						// Next to the cursor: both bring an $or of their own.
						$and: [tf2Items],
					})
				)
					.sort(NEWEST)
					.limit(limit + 1)
					.lean<Tf2ListingDoc[]>(),
	]);
	return [
		...titan.map((doc) => ({ doc, kind: "titan" as const })),
		...tf2.map((doc) => ({ doc, kind: "tf2" as const })),
	].sort(newestFirst);
}

/** A listing with both sides in full, before its texts are cut to a width. */
interface OutpostView {
	head: ReturnType<typeof tf2Head> | ReturnType<typeof titanHead>;
	sides: Sides;
}

/** A listing as the menus and the chat ads show it. */
export const listItem = (
	{ head, sides }: OutpostView,
	width: number
): OutpostListItem => ({
	...head,
	has: sideText(sides.has, width),
	wants: sideText(sides.wants, Math.floor(width * WANTS_SHARE)),
});

/**
 * One page of the listings of `traders` (null for everyone's). A sold out post
 * is left out, as on the website's board, so a page can be shorter than asked for.
 */
export async function outpostViews(
	query: PageQuery,
	traders: string[] | null
): Promise<{ nextCursor: string | null; views: OutpostView[] }> {
	const page = cursorPage(
		await readRows(query, traders),
		query.limit,
		({ doc }) => ({ id: doc._id, v: doc.bumpedAt })
	);
	const [titan, tf2] = await Promise.all([
		toPostViews(
			page.items.flatMap((row) => (row.kind === "titan" ? [row.doc] : [])),
			null
		),
		presentAll(
			page.items.flatMap((row) => (row.kind === "tf2" ? [row.doc] : [])),
			presentListing,
			null
		),
	]);
	const views = new Map<string, OutpostView>([
		...titan
			.filter((post) => !soldOut(post))
			.map(
				(post) =>
					[post.id, { head: titanHead(post), sides: titanSides(post) }] as const
			),
		...tf2.map(
			(post) =>
				[post.id, { head: tf2Head(post), sides: tf2Sides(post) }] as const
		),
	]);
	return {
		nextCursor: page.nextCursor,
		views: page.items.flatMap(({ doc }) => views.get(String(doc._id)) ?? []),
	};
}

/** One page of the Outpost (GET /outpost). */
export async function listOutpost(
	query: OutpostListQuery,
	serverId: ObjectId
): Promise<OutpostListResponse> {
	const traders = await tradersOf(query, serverId);
	if (traders?.length === 0) {
		return { items: [], nextCursor: null };
	}
	const { nextCursor, views } = await outpostViews(query, traders);
	return {
		items: views.map((view) => listItem(view, query.width)),
		nextCursor,
	};
}
