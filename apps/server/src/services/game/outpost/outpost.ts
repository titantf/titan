// The Outpost for the game servers (#1372, #1379): titan trade posts and TF2
// listings read from their two collections and merged into one list, newest or
// bumped first. Both sort on (bumpedAt, _id) and both have an index for it, so
// a page reads at most `limit + 1` rows of each however long the list is.
import type { Listing } from "@hype/contracts/tf2-trading/listing";
import type { TradePost } from "@hype/contracts/trade-posts";
import {
	GamePresenceModel,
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

import { type PostLean, toPostViews } from "../../market/trade-post-views";
import { presentListing } from "../../tf2/trading/listings/present-listing";
import { asFilter, LIVE_FILTER } from "../../tf2/trading/posts/post-store";
import { presentAll } from "../../tf2/trading/posts/present";
import type { ObjectId } from "../core/types";
import { oneLine, type Sides, sideText, tf2Sides, titanSides } from "./side";

/** How much of the Has text's length the Wants text gets. */
const WANTS_SHARE = 0.6;
const NEWEST = [
	["bumpedAt", -1],
	["_id", -1],
] as [string, -1][];

type Row =
	| { doc: PostLean; kind: "titan" }
	| { doc: Tf2ListingDoc; kind: "tf2" };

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
	link: `/market?tab=tf2&trade=${listing.id}`,
	steamOfferUrl: listing.tradeOfferUrl,
	trader: { name: oneLine(listing.owner.name), steamId: listing.owner.steamId },
});

/** Every item it listed was sold since: its sweep closes it within minutes. */
export const soldOut = ({ has }: TradePost): boolean =>
	has.items.length > 0 && has.items.every(({ gone }) => gone);

/** SteamID64s of the players with an open session on this server. */
async function playersOn(serverId: ObjectId): Promise<string[]> {
	const rows = await GamePresenceModel.find(
		{ endedAt: null, serverId },
		{ steamId: 1 }
	).lean<{ steamId: string }[]>();
	return [...new Set(rows.map((row) => row.steamId))];
}

/** Whose listings to read: null for everyone's. */
async function tradersOf(
	{ here, trader }: OutpostListQuery,
	serverId: ObjectId
): Promise<string[] | null> {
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

/** The next rows of both collections, one more than a page needs of each. */
async function readRows(
	{ cursor, kind, limit }: OutpostListQuery,
	traders: string[] | null
): Promise<Row[]> {
	const after = {
		...cursorRange(cursor, "bumpedAt"),
		...cursorFilter(cursor, "bumpedAt"),
	};
	const of = (field: string) =>
		traders ? { [field]: { $in: traders } } : undefined;
	const [titan, tf2] = await Promise.all([
		kind === "tf2"
			? []
			: TradePostModel.find({ ...after, ...of("steamId"), status: "open" })
					.sort(NEWEST)
					.limit(limit + 1)
					.lean<PostLean[]>(),
		kind === "titan"
			? []
			: Tf2ListingModel.find(
					asFilter<Tf2ListingDoc>({
						...after,
						...of("ownerSteamId"),
						hidden: false,
						kind: "listing",
						status: LIVE_FILTER,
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

/**
 * One page of the Outpost. A sold out post is left out, as on the website's
 * board, so a page can be shorter than asked for.
 */
export async function listOutpost(
	query: OutpostListQuery,
	serverId: ObjectId
): Promise<OutpostListResponse> {
	const traders = await tradersOf(query, serverId);
	if (traders?.length === 0) {
		return { items: [], nextCursor: null };
	}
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
	const text = ({ has, wants }: Sides) => ({
		has: sideText(has, query.width),
		wants: sideText(wants, Math.floor(query.width * WANTS_SHARE)),
	});
	const items = new Map<string, OutpostListItem>([
		...titan
			.filter((post) => !soldOut(post))
			.map(
				(post) =>
					[post.id, { ...titanHead(post), ...text(titanSides(post)) }] as const
			),
		...tf2.map(
			(post) =>
				[post.id, { ...tf2Head(post), ...text(tf2Sides(post)) }] as const
		),
	]);
	return {
		items: page.items.flatMap(({ doc }) => items.get(String(doc._id)) ?? []),
		nextCursor: page.nextCursor,
	};
}
