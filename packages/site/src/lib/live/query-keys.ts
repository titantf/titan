/**
 * Query keys of every query a live topic refreshes (see `topics.ts`). Each
 * key is defined here once: the component that reads the query and the live
 * topic table both import it, so a hint always reaches the query it names.
 * React-free (bun-tested, imported by `lib/query-policy.ts`).
 */

// Viewer.
/** Viewer summary of `GET /api/core/viewer` (user, profile, balances, unread count). */
export const ME_QUERY_KEY = ["core", "me"] as const;
/**
 * Every notification list (the centre, its summary, the bell popover): a new,
 * read or viewed notification refreshes them with the viewer summary.
 */
export const NOTIFICATIONS_KEY = ["core", "notifications"] as const;
/** What is new per section of the site (hooks/use-news.ts, #1559). */
export const NEWS_KEY = ["core", "news"] as const;

// Servers.
export const SERVER_BROWSER_KEY = ["servers", "browser"] as const;
export const serverBrowserKey = (region: string) =>
	[...SERVER_BROWSER_KEY, region] as const;
export const SERVER_DETAIL_KEY = ["servers", "detail"] as const;
export const serverDetailKey = (serverId: string) =>
	[...SERVER_DETAIL_KEY, serverId] as const;

// Coinflip and jackpot.
export const COINFLIP_LOBBY_KEY = ["coinflip", "lobby"] as const;
export const COINFLIP_DETAIL_KEY = ["coinflip", "detail"] as const;
export const coinflipDetailKey = (number: number) =>
	[...COINFLIP_DETAIL_KEY, number] as const;
export const JACKPOT_KEY = ["coinflip", "jackpot", "current"] as const;

// Casino.
/** Every giveaway query (lists, detail, options): mutations invalidate it whole. */
export const GIVEAWAYS_KEY = ["casino", "giveaways"] as const;
export const GIVEAWAYS_ACTIVE_KEY = [...GIVEAWAYS_KEY, "active"] as const;
export const GIVEAWAY_DETAIL_KEY = [...GIVEAWAYS_KEY, "detail"] as const;
export const giveawayDetailKey = (id: string) =>
	[...GIVEAWAY_DETAIL_KEY, id] as const;
export const LOTTERY_KEY = ["casino", "lottery"] as const;
/** The safe view; its attempts feed sits under it. */
export const SAFE_KEY = ["casino", "safe"] as const;
export const safeAttemptsKey = (
	safeId: string | undefined,
	after: string | undefined
) => [...SAFE_KEY, "attempts", safeId, after] as const;

// Feeds.
/** New site activity after the newest entry shown. */
export const ACTIVITIES_AFTER_KEY = ["core", "activities", "after"] as const;
export const activitiesAfterKey = (newest: string | undefined) =>
	[...ACTIVITIES_AFTER_KEY, newest ?? "none"] as const;
/**
 * New social posts after the newest one shown (the "N new posts" banner).
 * Not under the feed's own key, so a hint asks only for what is new and
 * leaves the pages already loaded alone.
 */
export const SOCIAL_FRESH_KEY = ["social", "fresh"] as const;
export const socialFreshKey = (
	author: string,
	scope: string,
	newest: string | undefined
) => [...SOCIAL_FRESH_KEY, author, scope, newest] as const;
/** Likes and comments of one post everyone may read (use-live-counts.ts). */
export const POST_COUNTS_KEY = ["social", "post-counts"] as const;
export const postCountsKey = (id: string) => [...POST_COUNTS_KEY, id] as const;
/** The same for a comment or a guild-only post: their hints name no id. */
export const REPLY_COUNTS_KEY = ["social", "reply-counts"] as const;
export const replyCountsKey = (id: string) =>
	[...REPLY_COUNTS_KEY, id] as const;
export const FORUM_NEW_THREADS_KEY = ["forum", "threads", "new"] as const;
export const forumNewThreadsKey = (
	feed: string,
	category: string | null,
	after: string | null
) => [...FORUM_NEW_THREADS_KEY, feed, category, after] as const;

// Events.
/** Live now and starting soon (`GET /api/events`). */
export const EVENTS_LIVE_KEY = ["events", "live"] as const;
export const EVENTS_RANGE_KEY = ["events", "range"] as const;
export const eventsRangeKey = (range: string, filter: string, from: string) =>
	[...EVENTS_RANGE_KEY, range, filter, from] as const;
export const EVENT_COMMENTS_KEY = ["events", "comments"] as const;
export const eventCommentsKey = (eventId: string) =>
	[...EVENT_COMMENTS_KEY, eventId] as const;

// Challenges.
export const CHALLENGES_HUB_KEY = ["challenges", "hub"] as const;
export const CHALLENGE_BOARD_KEY = ["challenges", "leaderboard"] as const;
export const challengeBoardKey = (
	type: string | undefined,
	id: string | undefined
) => [...CHALLENGE_BOARD_KEY, type, id] as const;

// The viewer's own lists. Trades sit under `["market"]` and orders under
// `["commerce"]`, so an economy refresh (`ECONOMY_QUERY_KEYS`) covers them.
export const TRADE_COUNTS_KEY = ["market", "trade-counts"] as const;
export const TRADES_KEY = ["market", "trades"] as const;
export const tradesKey = (box: string) => [...TRADES_KEY, box] as const;
export const EXCHANGE_ORDERS_KEY = ["commerce", "orders"] as const;
export const exchangeOrdersKey = (view: string, page: number) =>
	[...EXCHANGE_ORDERS_KEY, view, page] as const;
export const MY_CONTRACTS_KEY = ["progression", "contracts", "mine"] as const;
/** The contracts hub (/contracts): board, active contracts and history. */
export const CONTRACTS_HUB_KEY = ["progression", "hub"] as const;
/** The viewer's guild (`GET /api/guilds/me`) and its home card's reads below it. */
export const MY_GUILD_KEY = ["guilds", "me"] as const;
/** One read of the home guild card (#912): "activity", "contracts" or "detail". */
export const myGuildPartKey = (tag: string, part: string) =>
	[...MY_GUILD_KEY, tag, part] as const;
export const KEY_ORDER_KEY = ["tradebot", "order"] as const;
/** Every inventory query (lists, counts, found items): gifts move copies. */
export const INVENTORY_QUERIES_KEY = ["inventory"] as const;

// Birthday gifts (components/birthday/gifts/use-birthday-gifts.ts).
/** Every birthday gift query: a send or an unwrap refreshes them all. */
export const BIRTHDAY_GIFTS_KEY = ["birthday-gifts"] as const;
export const BIRTHDAY_FRIENDS_KEY = [...BIRTHDAY_GIFTS_KEY, "friends"] as const;
export const BIRTHDAY_GIFTABLE_KEY = [
	...BIRTHDAY_GIFTS_KEY,
	"giftable",
] as const;
export const birthdayGiftableKey = (page: number) =>
	[...BIRTHDAY_GIFTABLE_KEY, page] as const;
export const BIRTHDAY_RECEIVED_KEY = [
	...BIRTHDAY_GIFTS_KEY,
	"received",
] as const;
export const BIRTHDAY_SENT_KEY = [...BIRTHDAY_GIFTS_KEY, "sent"] as const;
/**
 * First page of presents the profile slot watches while it shows none, so a
 * present that arrives (live hint) loads the presents chunk then.
 */
export const BIRTHDAY_PRESENTS_WATCH_KEY = [
	...BIRTHDAY_GIFTS_KEY,
	"presents-watch",
] as const;

// Staff.
export const ADMIN_ACTIVITY_KEY = ["admin", "activity"] as const;
export const adminActivityKey = (view: string) =>
	[...ADMIN_ACTIVITY_KEY, view] as const;
/** The exchange order queue; per-user order lists sit under it. */
export const ADMIN_ORDERS_KEY = ["commerce", "admin", "orders"] as const;
export const ADMIN_KEY_PAYMENTS_KEY = ["tradebot", "admin", "orders"] as const;
export const ADMIN_GAME_SYNC_KEY = ["game", "admin", "sync"] as const;
export const adminGameSyncKey = (serverId: string) =>
	[...ADMIN_GAME_SYNC_KEY, serverId] as const;
export const ADMIN_SEEDS_KEY = ["servers", "admin", "seeds"] as const;
export const ADMIN_RCON_KEY = ["servers", "admin", "rcon"] as const;
/** Who is on a server and what was run before, for the console box. */
export const adminRconContextKey = (serverId: string) =>
	[...ADMIN_RCON_KEY, "context", serverId] as const;
