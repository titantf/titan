/**
 * The one table of the live layer: which queries a live topic refreshes.
 * A hint `{ topic, id? }` from `GET /api/live` invalidates the topic's keys;
 * `id` narrows a key to one record where the topic names one. React-free
 * (bun-tested; `lib/query-policy.ts` reads it to pick poll intervals).
 */
import {
	type LiveHint,
	type LiveScope,
	type LiveTopic,
	liveScopeOf,
} from "@hype/contracts/live";
import { partialMatchKey, type QueryKey } from "@tanstack/react-query";

import {
	ACTIVITIES_AFTER_KEY,
	ADMIN_ACTIVITY_KEY,
	ADMIN_GAME_SYNC_KEY,
	ADMIN_KEY_PAYMENTS_KEY,
	ADMIN_ORDERS_KEY,
	ADMIN_RCON_KEY,
	ADMIN_SEEDS_KEY,
	adminGameSyncKey,
	BIRTHDAY_GIFTS_KEY,
	CHALLENGE_BOARD_KEY,
	CHALLENGES_HUB_KEY,
	COINFLIP_DETAIL_KEY,
	COINFLIP_LOBBY_KEY,
	CONTRACTS_HUB_KEY,
	coinflipDetailKey,
	EVENT_COMMENTS_KEY,
	EVENTS_LIVE_KEY,
	EVENTS_RANGE_KEY,
	EXCHANGE_ORDERS_KEY,
	eventCommentsKey,
	FORUM_NEW_THREADS_KEY,
	GIVEAWAY_DETAIL_KEY,
	GIVEAWAYS_ACTIVE_KEY,
	giveawayDetailKey,
	INVENTORY_QUERIES_KEY,
	JACKPOT_KEY,
	KEY_ORDER_KEY,
	LOTTERY_KEY,
	ME_QUERY_KEY,
	MY_CONTRACTS_KEY,
	MY_GUILD_KEY,
	NEWS_KEY,
	NOTIFICATIONS_KEY,
	POST_COUNTS_KEY,
	postCountsKey,
	REPLY_COUNTS_KEY,
	SAFE_KEY,
	SERVER_BROWSER_KEY,
	SERVER_DETAIL_KEY,
	SOCIAL_FRESH_KEY,
	serverDetailKey,
	TRADE_COUNTS_KEY,
	TRADES_KEY,
} from "./query-keys";
import { type LiveState, liveCovers } from "./status-store";

/**
 * One key a topic refreshes: `key` is a prefix (every query under it), and
 * `byId` narrows it to one record when the hint carries an `id` (null when
 * the id cannot name a record of this key: the whole prefix is refreshed).
 */
export interface LiveKeyRule {
	byId?: (id: string) => QueryKey | null;
	key: QueryKey;
}

/** Coinflip numbers are numbers in the query key; a hint id is a string. */
const coinflipById = (id: string): QueryKey | null => {
	const number = Number(id);
	return Number.isInteger(number) && number > 0
		? coinflipDetailKey(number)
		: null;
};

/** Board ids are `<type>:<id>` (contract). */
const boardById = (id: string): QueryKey | null => {
	const at = id.indexOf(":");
	return at > 0 && at < id.length - 1
		? [...CHALLENGE_BOARD_KEY, id.slice(0, at), id.slice(at + 1)]
		: null;
};

/** Topic -> the query keys it refreshes. Every topic of the contract is here. */
export const LIVE_TOPIC_KEYS: Readonly<
	Record<LiveTopic, readonly LiveKeyRule[]>
> = {
	activity: [{ key: ACTIVITIES_AFTER_KEY }],
	"admin-activity": [{ key: ADMIN_ACTIVITY_KEY }],
	"admin-game-sync": [{ byId: adminGameSyncKey, key: ADMIN_GAME_SYNC_KEY }],
	"admin-key-payments": [{ key: ADMIN_KEY_PAYMENTS_KEY }],
	"admin-orders": [{ key: ADMIN_ORDERS_KEY }],
	"admin-rcon": [{ key: ADMIN_RCON_KEY }],
	"admin-seeds": [{ key: ADMIN_SEEDS_KEY }],
	// Sent, opened or returned: both sides' lists, the friends' "sent" marks
	// and the inventory the items left or reached.
	"birthday-gifts": [
		{ key: BIRTHDAY_GIFTS_KEY },
		{ key: INVENTORY_QUERIES_KEY },
	],
	"challenge-boards": [{ byId: boardById, key: CHALLENGE_BOARD_KEY }],
	challenges: [{ key: CHALLENGES_HUB_KEY }],
	coinflips: [
		{ key: COINFLIP_LOBBY_KEY },
		{ byId: coinflipById, key: COINFLIP_DETAIL_KEY },
	],
	// A finished contract also puts a "!" on the sidebar.
	contracts: [
		{ key: MY_CONTRACTS_KEY },
		{ key: CONTRACTS_HUB_KEY },
		{ key: NEWS_KEY },
	],
	events: [
		{ key: EVENTS_LIVE_KEY },
		{ key: EVENTS_RANGE_KEY },
		{ byId: eventCommentsKey, key: EVENT_COMMENTS_KEY },
	],
	forum: [{ key: FORUM_NEW_THREADS_KEY }],
	giveaways: [
		{ key: GIVEAWAYS_ACTIVE_KEY },
		{ byId: giveawayDetailKey, key: GIVEAWAY_DETAIL_KEY },
	],
	// Some guild's log got a line: the viewer's guild and its home card.
	"guild-log": [{ key: MY_GUILD_KEY }],
	jackpot: [{ key: JACKPOT_KEY }],
	"key-order": [{ key: KEY_ORDER_KEY }],
	lottery: [{ key: LOTTERY_KEY }],
	// A notification row changed: the badge and any open notification list.
	me: [{ key: ME_QUERY_KEY }, { key: NOTIFICATIONS_KEY }],
	news: [{ key: NEWS_KEY }],
	orders: [{ key: EXCHANGE_ORDERS_KEY }],
	"post-counts": [{ byId: postCountsKey, key: POST_COUNTS_KEY }],
	"reply-counts": [{ key: REPLY_COUNTS_KEY }],
	safe: [{ key: SAFE_KEY }],
	servers: [
		{ key: SERVER_BROWSER_KEY },
		{ byId: serverDetailKey, key: SERVER_DETAIL_KEY },
	],
	social: [{ key: SOCIAL_FRESH_KEY }],
	trades: [{ key: TRADE_COUNTS_KEY }, { key: TRADES_KEY }, { key: NEWS_KEY }],
};

/** The query keys (prefixes) one hint refreshes. */
export function keysForHint(hint: LiveHint): QueryKey[] {
	return LIVE_TOPIC_KEYS[hint.topic].map((rule) =>
		hint.id !== undefined && rule.byId
			? (rule.byId(hint.id) ?? rule.key)
			: rule.key
	);
}

const ALL_RULES = Object.entries(LIVE_TOPIC_KEYS) as [
	LiveTopic,
	readonly LiveKeyRule[],
][];

/** Topics whose hints refresh the query `queryKey`. */
export function liveTopicsOfKey(queryKey: QueryKey): LiveTopic[] {
	return ALL_RULES.filter(([, rules]) =>
		rules.some((rule) => partialMatchKey(queryKey, rule.key))
	).map(([topic]) => topic);
}

/** True when some topic refreshes the query `queryKey`. */
export const isLiveKey = (queryKey: QueryKey): boolean =>
	liveTopicsOfKey(queryKey).length > 0;

/** Scopes whose hints refresh the query `queryKey`. */
export function liveScopesOfKey(queryKey: QueryKey): LiveScope[] {
	const scopes = new Set<LiveScope>();
	for (const topic of liveTopicsOfKey(queryKey)) {
		const scope = liveScopeOf(topic);
		if (scope) {
			scopes.add(scope);
		}
	}
	return [...scopes];
}

/** True when hints for the query `queryKey` reach this tab in `state`. */
export const liveCoversKey = (state: LiveState, queryKey: QueryKey): boolean =>
	liveScopesOfKey(queryKey).some((scope) => liveCovers(state, scope));

/**
 * Query `meta` of a view the user paused (a board with live refresh off):
 * hints and catch-ups leave it alone.
 */
export const LIVE_PAUSED_META = { liveHints: false } as const;

/** True for a query whose view is paused (see {@link LIVE_PAUSED_META}). */
export const isLivePaused = (query: {
	meta?: Record<string, unknown>;
}): boolean => query.meta?.liveHints === false;
