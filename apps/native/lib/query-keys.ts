// TanStack Query keys for every API read. A key is `["api", path, query?]`, so
// invalidating `apiKey(path)` also hits every query variant of that path.
// Platform-free (bun-tested).
import type { QueryValue } from "./request";

export type ApiQuery = Record<string, QueryValue>;
export type ApiKey =
	| readonly ["api", string]
	| readonly [
			"api",
			string,
			Readonly<Record<string, string | number | boolean>>,
	  ];

/** Query values that change the request (empty ones are dropped, keys sorted). */
export function normalizeQuery(
	query?: ApiQuery
): Record<string, string | number | boolean> | null {
	if (!query) {
		return null;
	}
	const entries = Object.entries(query)
		.filter(
			(entry): entry is [string, string | number | boolean] =>
				entry[1] !== undefined && entry[1] !== null && entry[1] !== ""
		)
		.sort(([a], [b]) => (a < b ? -1 : Number(a > b)));
	return entries.length > 0 ? Object.fromEntries(entries) : null;
}

/** Stable key for `GET path?query`. */
export function apiKey(path: string, query?: ApiQuery): ApiKey {
	const normalized = normalizeQuery(query);
	return normalized ? ["api", path, normalized] : ["api", path];
}

/** Infinite (cursor) lists live under their own suffix so `setQueryData` shapes never mix. */
export const infiniteKey = (path: string, query?: ApiQuery) =>
	[...apiKey(path, query), "infinite"] as const;

const enc = encodeURIComponent;

/** API paths the app reads or writes, in one place. */
export const paths = {
	battlepass: (slug: string) => `/api/progression/battlepass/${enc(slug)}`,
	battlepasses: "/api/progression/battlepass",
	browse: "/api/market/browse",
	contractsMine: "/api/progression/contracts/mine",
	dailies: "/api/progression/dailies",
	dailyClaim: (task: string) => `/api/progression/dailies/${enc(task)}/claim`,
	emotes: "/api/chat/emotes",
	event: (id: string) => `/api/events/${enc(id)}`,
	eventRsvp: (id: string) => `/api/events/${enc(id)}/rsvp`,
	events: "/api/events",
	eventsRange: "/api/events/range",
	favoriteServer: (id: string) => `/api/servers/${enc(id)}/favorite`,
	favoriteServers: "/api/servers/favorites",
	forumCategories: "/api/forum/categories",
	forumCommentLike: (id: string) => `/api/forum/comments/${enc(id)}/like`,
	forumCommentReactions: (id: string) =>
		`/api/forum/comments/${enc(id)}/reactions`,
	forumComments: (id: string) => `/api/forum/threads/${enc(id)}/comments`,
	forumPinned: "/api/forum/threads/pinned",
	forumPollVote: (id: string) => `/api/forum/threads/${enc(id)}/poll/vote`,
	forumThread: (id: string) => `/api/forum/threads/${enc(id)}`,
	forumThreadOptions: (id: string) => `/api/forum/threads/${enc(id)}/options`,
	forumThreadReactions: (id: string) =>
		`/api/forum/threads/${enc(id)}/reactions`,
	forumThreads: "/api/forum/threads",
	giveaway: (id: string) => `/api/casino/giveaways/${enc(id)}`,
	giveawayJoin: (id: string) => `/api/casino/giveaways/${enc(id)}/join`,
	giveaways: "/api/casino/giveaways",
	inventory: "/api/inventory/users/me/items",
	inventoryFavourite: (id: string) =>
		`/api/inventory/items/${enc(id)}/favourite`,
	inventoryItem: (id: string) => `/api/inventory/items/${enc(id)}`,
	/** Takes the "new" mark off the copies in `ids`. */
	inventorySeen: "/api/inventory/items/seen",
	inventorySell: (id: string) => `/api/inventory/items/${enc(id)}/sell`,
	itemListings: (ref: string) => `/api/market/listings/item/${enc(ref)}`,
	/** The sellers of one item for credits, page by page. */
	itemSellers: (ref: string) => `/api/market/items/${enc(ref)}/listings`,
	listing: (id: string) => `/api/market/listings/${enc(id)}`,
	listingBuy: (id: string) => `/api/market/listings/${enc(id)}/buy`,
	listings: "/api/market/listings",
	loadout: "/api/inventory/loadout",
	loadoutSlot: (preset: number, slot: number) =>
		`/api/inventory/loadout/${preset}/${slot}`,
	lottery: "/api/casino/lottery",
	lotteryMine: (id: string) => `/api/casino/lottery/${enc(id)}/mine`,
	lotteryTickets: (id: string) => `/api/casino/lottery/${enc(id)}/tickets`,
	marketInventory: "/api/market/inventory",
	me: "/api/core/me",
	myListings: "/api/market/listings/mine",
	notificationPrefs: "/api/core/settings/notifications",
	notifications: "/api/core/notifications",
	notificationsRead: "/api/core/notifications/read",
	playerCount: "/api/servers/playercount",
	pushToken: (tokenOrId: string) => `/api/core/push-tokens/${enc(tokenOrId)}`,
	pushTokens: "/api/core/push-tokens",
	quests: "/api/progression/quests",
	server: (id: string) => `/api/servers/${enc(id)}`,
	servers: "/api/servers",
	/** Is the player in our Steam group? Asks Steam: 10 a minute. */
	steamGroup: "/api/progression/dailies/steam-group",
	trade: (id: string) => `/api/market/trades/${enc(id)}`,
	tradeAction: (id: string, action: "accept" | "decline" | "cancel") =>
		`/api/market/trades/${enc(id)}/${action}`,
	tradeCounts: "/api/market/trades/counts",
	trades: "/api/market/trades",
} as const;

/** Keys of the reads that mutations update or invalidate. */
export const keys = {
	all: ["api"] as const,
	/** Every page, sort and search of the market list. */
	browse: () => apiKey(paths.browse),
	dailies: () => apiKey(paths.dailies),
	event: (id: string) => apiKey(paths.event(id)),
	events: () => apiKey(paths.events),
	eventsRange: () => apiKey(paths.eventsRange),
	favoriteServers: () => apiKey(paths.favoriteServers),
	/** Also every loaded page and the one-conversation view of the thread. */
	forumComments: (id: string) => apiKey(paths.forumComments(id)),
	forumThread: (id: string) => apiKey(paths.forumThread(id)),
	forumThreads: () => apiKey(paths.forumThreads),
	giveaway: (id: string) => apiKey(paths.giveaway(id)),
	giveaways: () => apiKey(paths.giveaways),
	inventory: () => apiKey(paths.inventory),
	inventoryItem: (id: string) => apiKey(paths.inventoryItem(id)),
	itemListings: (ref: string) => apiKey(paths.itemListings(ref)),
	/** Every loaded page of the sellers. */
	itemSellers: (ref: string) => apiKey(paths.itemSellers(ref)),
	lottery: () => apiKey(paths.lottery),
	marketInventory: () => apiKey(paths.marketInventory),
	me: () => apiKey(paths.me),
	myListings: () => infiniteKey(paths.myListings),
	notificationPrefs: () => apiKey(paths.notificationPrefs),
	notifications: () => infiniteKey(paths.notifications),
	pushTokens: () => apiKey(paths.pushTokens),
	server: (id: string) => apiKey(paths.server(id)),
	servers: () => apiKey(paths.servers),
	steamGroup: () => apiKey(paths.steamGroup),
	trade: (id: string) => apiKey(paths.trade(id)),
	tradeCounts: () => apiKey(paths.tradeCounts),
	trades: (box: string) => infiniteKey(paths.trades, { box }),
	tradesAll: () => apiKey(paths.trades),
} as const;
