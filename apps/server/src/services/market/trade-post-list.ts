// Reading trade posts: the public board with its filters, a player's own
// posts, one post with its offers, the catalogue search of the "Wants"
// picker and the one-line summary the game server broadcasts for `!wts`.
import { colouredName } from "@hype/contracts/colour-codes";
import { itemSearchMatcher } from "@hype/contracts/item-search";
import type { MarketItem } from "@hype/contracts/market";
import { TRADE_POST_CATALOG_SHOWN } from "@hype/contracts/trade-post-limits";
import type {
	TradePost,
	TradePostDetail,
	TradePostPage,
	TradePostSort,
	TradePostStatus,
} from "@hype/contracts/trade-posts";
import { InventoryItemModel, TradePostModel, WITH_GUILD_ONLY } from "@hype/db";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";

import { NOT_BROKEN } from "../inventory/broken";
import { storeCatalog } from "../inventory/catalog-cache";
import { NOT_WRAPPED } from "../inventory/wrapped";
import { displayName, type Id, MarketError, toObjectId } from "./common";
import { guildOf, inSightOf, ofGuild, opensPost } from "./guild-posts";
import { offerStateOf, offersOfPost } from "./trade-post-offers";
import { type ItemSearch, withoutHiddenMatches } from "./trade-post-sight";
import { hasSummary, wantsSummary } from "./trade-post-text";
import {
	everyItemGone,
	findPostByRef,
	goneItems,
	type PostLean,
	toPostView,
	toPostViews,
} from "./trade-post-views";

export interface BoardQuery {
	cursor?: string;
	fulfil?: boolean;
	/** Only the posts the viewer's guild shows its own members. */
	guild?: boolean;
	has?: string;
	item?: string;
	limit: number;
	q?: string;
	quality?: string;
	sort: TradePostSort;
	user?: string;
	wants?: string;
}

const EMPTY_PAGE: TradePostPage = { items: [], nextCursor: null };

const sortField = (sort: TradePostSort) =>
	sort === "newest" ? "createdAt" : "bumpedAt";

/**
 * The catalogue items `search` finds (in-memory catalogue, no collection scan).
 * The closest names come first: all of them hold the words, so the shorter the
 * name, the less else is in it, and the plain "Scattergun" is not left out.
 */
export async function searchCatalog(
	search: string | undefined,
	limit = TRADE_POST_CATALOG_SHOWN
): Promise<MarketItem[]> {
	const found = itemSearchMatcher(search);
	const catalog = await storeCatalog();
	const hits: MarketItem[] = [];
	for (const item of catalog.values()) {
		if (!found(item.searchName)) {
			continue;
		}
		hits.push({
			colouredName: colouredName(item),
			description: displayName(item.description ?? ""),
			id: item.id,
			image: item.image ?? "",
			legacyId:
				typeof item.legacyId === "number" || typeof item.legacyId === "string"
					? item.legacyId
					: null,
			name: displayName(item.name),
			price: item.price,
			quality: item.quality,
			type: item.type,
		});
	}
	return hits
		.sort(
			(a, b) =>
				a.name.length - b.name.length ||
				a.name.localeCompare(b.name) ||
				a.quality.localeCompare(b.quality)
		)
		.slice(0, limit);
}

/**
 * Catalogue ids of every item a name search stands for. No cap: "name tag" is
 * hundreds of items, and a post with one left out would not be found.
 */
export async function searchedItemIds(search: string) {
	const found = itemSearchMatcher(search);
	return [...(await storeCatalog()).values()]
		.filter((item) => found(item.searchName))
		.map((item) => toObjectId(item.id));
}

/** Which posts the viewer may find at all; null: none of what they ask for. */
async function sightOf(
	{ guild }: BoardQuery,
	viewerId: Id | null
): Promise<Record<string, unknown> | null> {
	const guildId = await guildOf(viewerId);
	if (guild) {
		return guildId ? ofGuild(guildId) : null;
	}
	return inSightOf(guildId);
}

/** The board's filter, or null when it cannot match anything. */
async function boardFilter(
	query: BoardQuery,
	viewerId: Id | null
): Promise<Record<string, unknown> | null> {
	const sight = await sightOf(query, viewerId);
	if (!sight) {
		return null;
	}
	const and: Record<string, unknown>[] = [{ status: "open" }, sight];
	if (query.user) {
		and.push({ steamId: query.user });
	}
	if (query.has) {
		and.push({ hasItemIds: toObjectId(query.has) });
	}
	if (query.wants) {
		and.push({ wantItemIds: toObjectId(query.wants) });
	}
	if (query.item) {
		and.push({ itemIds: toObjectId(query.item) });
	}
	if (query.quality) {
		and.push({ hasQualities: query.quality });
	}
	if (query.q) {
		const itemIds = await searchedItemIds(query.q);
		if (itemIds.length === 0) {
			return null;
		}
		and.push({ itemIds: { $in: itemIds } });
	}
	if (query.fulfil) {
		if (viewerId === null) {
			throw new MarketError(
				400,
				"SIGN_IN_REQUIRED",
				"Sign in to see the posts you can fulfil."
			);
		}
		const me = toObjectId(viewerId);
		// Distinct catalogue ids of the viewer's inventory ({userId, itemId}
		// index). A broken copy or a present fulfils nothing (#4273).
		const owned = await InventoryItemModel.distinct("itemId", {
			...NOT_BROKEN,
			...NOT_WRAPPED,
			userId: me,
		});
		if (owned.length === 0) {
			return null;
		}
		and.push({ wantItemIds: { $in: owned } }, { userId: { $ne: me } });
	}
	return { $and: and };
}

/** The items the board is searched for: what `boardFilter` finds posts by. */
async function itemSearches(query: BoardQuery): Promise<ItemSearch[]> {
	const searches: ItemSearch[] = [];
	if (query.has) {
		searches.push({ itemIds: [toObjectId(query.has)], wanted: false });
	}
	if (query.item) {
		searches.push({ itemIds: [toObjectId(query.item)], wanted: true });
	}
	if (query.quality) {
		const itemIds = [...(await storeCatalog()).values()]
			.filter((item) => item.quality === query.quality)
			.map((item) => toObjectId(item.id));
		searches.push({ itemIds, wanted: false });
	}
	if (query.q) {
		searches.push({ itemIds: await searchedItemIds(query.q), wanted: true });
	}
	return searches;
}

/**
 * The board: open posts, recently bumped (or newest) first, with the ones the
 * viewer's guild shows its members alone (#6340). A post
 * whose every item has left the poster's inventory is left out (the sweep
 * closes it within minutes), so a page can be a little shorter than `limit`.
 */
export async function listBoard(
	query: BoardQuery,
	viewerId: Id | null
): Promise<TradePostPage> {
	const found = await boardFilter(query, viewerId);
	if (!found) {
		return EMPTY_PAGE;
	}
	const filter =
		query.has || query.item || query.quality || query.q
			? await withoutHiddenMatches(found, () => itemSearches(query), viewerId)
			: found;
	const field = sortField(query.sort);
	const docs = await TradePostModel.find(
		{ $and: [filter, cursorFilter(query.cursor, field, -1)] },
		null,
		WITH_GUILD_ONLY
	)
		.sort([
			[field, -1],
			["_id", -1],
		])
		.limit(query.limit + 1)
		.lean<PostLean[]>();
	const page = cursorPage(docs, query.limit, (d) => ({
		id: d._id,
		v: d[field],
	}));
	const gone = await goneItems(page.items);
	const live = page.items.filter((p) => !everyItemGone(p, gone));
	return {
		items: await toPostViews(live, viewerId),
		nextCursor: page.nextCursor,
	};
}

/** The caller's own posts in every state, newest first. */
export async function listOwnPosts(
	userId: Id,
	query: { cursor?: string; limit: number; status?: TradePostStatus }
): Promise<TradePostPage> {
	const docs = await TradePostModel.find(
		{
			$and: [
				{
					userId: toObjectId(userId),
					...(query.status ? { status: query.status } : {}),
				},
				cursorFilter(query.cursor, "createdAt", -1),
			],
		},
		null,
		WITH_GUILD_ONLY
	)
		.sort({ createdAt: -1, _id: -1 })
		.limit(query.limit + 1)
		.lean<PostLean[]>();
	const page = cursorPage(docs, query.limit, (d) => ({
		id: d._id,
		v: d.createdAt,
	}));
	return {
		items: await toPostViews(page.items, userId),
		nextCursor: page.nextCursor,
	};
}

/** Open posts for everyone: the same number for every reader. */
export const countOpenPosts = (): Promise<number> =>
	TradePostModel.countDocuments({ status: "open" });

/**
 * One post by id or share code. A post that staff closed is hidden from
 * everyone but its owner and staff, a guild-only post also from whoever is not
 * in its guild. Offers are listed for the owner only.
 */
export async function getPostDetail(
	ref: string,
	viewer: { id: Id; isStaff: boolean } | null
): Promise<TradePostDetail> {
	const found = await findPostByRef(ref, WITH_GUILD_ONLY);
	const post = found && (await opensPost(found, viewer)) ? found : null;
	const isOwner = Boolean(
		post && viewer && String(post.userId) === String(viewer.id)
	);
	const isStaff = Boolean(viewer?.isStaff);
	if (!post || (post.closedReason === "staff" && !(isOwner || isStaff))) {
		throw new MarketError(404, "NOT_FOUND", "This trade post does not exist.");
	}
	const viewerId = viewer?.id ?? null;
	const [view, offerState, offers] = await Promise.all([
		toPostView(post, viewerId),
		offerStateOf(post, viewerId),
		isOwner ? offersOfPost(post._id) : null,
	]);
	return {
		canModerate: isStaff && post.status === "open",
		offerState,
		offers,
		post: view,
		staffReason:
			post.closedReason === "staff" && (isOwner || isStaff)
				? (post.staffReason ?? null)
				: null,
	};
}

/** The post behind an id or code, for a player who makes an offer from it. */
export async function requirePost(
	ref: string,
	viewerId: Id | null = null
): Promise<PostLean> {
	const post = await findPostByRef(ref, WITH_GUILD_ONLY);
	const viewer = viewerId === null ? null : { id: viewerId, isStaff: false };
	if (!(post && (await opensPost(post, viewer)))) {
		throw new MarketError(404, "NOT_FOUND", "This trade post does not exist.");
	}
	return post;
}

/* ------------------------------ game broadcast ---------------------------- */

export interface PostBroadcast {
	code: string;
	id: string;
	/** "titan.tf/market/posts/<code>": text for chat, not a clickable link. */
	link: string;
	selling: string;
	wants: string;
}

const itemNameOf = (view: TradePost["has"]["items"][number]): string[] =>
	view.item && !(view.gone || view.stopped)
		? [`${view.item.quality} ${view.item.name}`]
		: [];

/**
 * The player's top open post (most recently posted or bumped) as short
 * phrases for the in-game `!wts` line; null when they have none. Items that
 * left the inventory are not named.
 */
export async function postBroadcastOf(
	steamId: string,
	siteHost: string
): Promise<PostBroadcast | null> {
	const posts = await TradePostModel.find({ status: "open", steamId })
		.sort({ bumpedAt: -1, _id: -1 })
		.limit(3)
		.lean<PostLean[]>();
	const views = await toPostViews(posts, null);
	const view = views.find(
		(v) =>
			v.has.items.some((i) => !(i.gone || i.stopped)) ||
			v.has.credits > 0 ||
			v.has.gems > 0
	);
	if (!view) {
		return null;
	}
	return {
		code: view.code,
		id: view.id,
		link: `${siteHost}/market/posts/${view.code}`,
		selling: hasSummary(
			view.has.items.flatMap(itemNameOf),
			view.has.credits,
			view.has.gems
		),
		wants: wantsSummary(
			view.wants.map((w) => ({
				amount: w.amount,
				kind: w.kind,
				name: w.item ? `${w.item.quality} ${w.item.name}` : null,
			}))
		),
	};
}
