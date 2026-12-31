// Live updates: one Server-Sent Events stream per browser (`GET /api/live`)
// replaces the timers that asked the server again and again whether
// something changed.
//
// The stream sends hints, not data: a hint names a topic (and optionally one
// record) that changed, and the client refetches that topic's queries through
// the normal, authorised GET routes. So a frame never carries more than the
// viewer could already read, and a missed hint costs at most one refetch.
//
// Who receives a hint is decided on the server by the topic's scope:
// - public: every connection, signed in or not;
// - own: only the connections of the user the change belongs to;
// - admin: only connections of staff with the admin role.
//
// The server watches MongoDB change streams (one per API process) and maps
// each change to hints; nothing else publishes. Hints of one topic are
// coalesced on each connection, so a burst becomes one refetch.

/** Topics everyone may see. `id` narrows a hint to one record where noted. */
export const LIVE_PUBLIC_TOPICS = [
	/** Server browser and player counts. `id`: server id for one server. */
	"servers",
	/** Coinflip lobby. `id`: coinflip number for one coinflip. */
	"coinflips",
	/** Current jackpot round. */
	"jackpot",
	/** Giveaways lobby. `id`: giveaway id for one giveaway. */
	"giveaways",
	/** Lottery round, ticket totals. */
	"lottery",
	/** The safe and its attempts. */
	"safe",
	/** The bingo draw. */
	"bingo",
	/** The roulette tables. */
	"roulette",
	/** The blackjack tables. */
	"blackjack",
	/** The poker tables. */
	"poker",
	/** The crash tables. */
	"crash",
	/** Site activity feed. */
	"activity",
	/** Social feed posts. */
	"social",
	/**
	 * Likes and comment counts of a post everyone may read. `id`: post id.
	 * Guild-only posts and replies: `reply-counts`.
	 */
	"post-counts",
	/** Forum new threads. */
	"forum",
	/** Events list. `id`: event id, also for that event's comments. */
	"events",
	/** Challenge leaderboards. `id`: `<type>:<id>` of one board. */
	"challenge-boards",
] as const;

/** Topics about the signed-in viewer's own data. */
export const LIVE_OWN_TOPICS = [
	/**
	 * Viewer summary: balances, unread notifications (`GET /api/core/viewer`).
	 * `id`: ME_PROFILE_HINT when only the viewer's profile changed.
	 */
	"me",
	/** What the viewer saw or turned off among the "new" counters (#1559). */
	"news",
	/** A private conversation of the viewer: a new message, or read (#249). */
	"messages",
	/**
	 * A guild or group chat of the viewer: a message, a read, a member (#1964).
	 * `id`: the chat. Also sent once to a player who was taken out, so their
	 * open page asks again and is refused.
	 */
	"group-chats",
	/** Somebody types in a chat of the viewer. `id`: the chat. */
	"group-typing",
	/** A live trade of the viewer: an invite, or a change of the table (#535). */
	"live-trades",
	/** The viewer's trade offers and their counts. */
	"trades",
	/** The viewer's exchange orders. */
	"orders",
	/** The viewer's contract runs. */
	"contracts",
	/** The viewer's challenges hub. */
	"challenges",
	/** The viewer's current key payment order. */
	"key-order",
	/** Birthday gifts the viewer sent or received (sent, opened, returned). */
	"birthday-gifts",
	/** The viewer's bulk jobs: progress, the end, seen (#1721). */
	"bulk-jobs",
	/**
	 * A guild log got a line: the viewer's own guild card refetches. Sent to
	 * every signed-in viewer without an id (some lines are for members only,
	 * so not even which guild moved is told).
	 */
	"guild-log",
	/**
	 * Likes and reply counts of a comment, or of a guild-only post. Sent to
	 * every signed-in viewer without an id (some are for members only, so not
	 * even which one moved is told).
	 */
	"reply-counts",
] as const;

/**
 * The id of a `me` hint that tells of the viewer's profile only (a balance,
 * the score, the server they are on), so of no notification. Without an id it
 * may be either.
 */
export const ME_PROFILE_HINT = "profile";

/** Topics for staff with the admin role. */
export const LIVE_ADMIN_TOPICS = [
	"admin-activity",
	"admin-orders",
	"admin-key-payments",
	/** `id`: server id. */
	"admin-game-sync",
	"admin-seeds",
	"admin-rcon",
] as const;

export type LivePublicTopic = (typeof LIVE_PUBLIC_TOPICS)[number];
export type LiveOwnTopic = (typeof LIVE_OWN_TOPICS)[number];
export type LiveAdminTopic = (typeof LIVE_ADMIN_TOPICS)[number];
export type LiveTopic = LivePublicTopic | LiveOwnTopic | LiveAdminTopic;
export type LiveScope = "public" | "own" | "admin";

export const LIVE_TOPICS: readonly LiveTopic[] = [
	...LIVE_PUBLIC_TOPICS,
	...LIVE_OWN_TOPICS,
	...LIVE_ADMIN_TOPICS,
];

const scopeByTopic = new Map<string, LiveScope>([
	...LIVE_PUBLIC_TOPICS.map((t) => [t, "public"] as const),
	...LIVE_OWN_TOPICS.map((t) => [t, "own"] as const),
	...LIVE_ADMIN_TOPICS.map((t) => [t, "admin"] as const),
]);

/** Scope of a topic, or null for a name that is not a topic. */
export const liveScopeOf = (topic: string): LiveScope | null =>
	scopeByTopic.get(topic) ?? null;

export const isLiveTopic = (topic: string): topic is LiveTopic =>
	scopeByTopic.has(topic);

/** One change: `topic` changed, or only record `id` of it. */
export interface LiveHint {
	id?: string;
	topic: LiveTopic;
}

/**
 * Events of `GET /api/live` (Server-Sent Events). The SSE `event:` field is
 * the key, `data:` is the JSON value; the SSE `id:` is the stream cursor, so
 * a browser that reconnects sends `Last-Event-ID` and gets what it missed.
 *
 * - `ready`: first event of every connection. `resumed: false` means hints
 *   since the client's cursor could not be replayed: refetch everything live.
 *   `scopes` says which scopes this connection receives.
 * - `hints`: one or more changes, coalesced per topic.
 * - `reset`: the server lost its place (change stream reopened): refetch
 *   everything live.
 * - `ping`: nothing changed. It comes every LIVE_HEARTBEAT_MS, so a client
 *   that hears nothing for longer knows that its connection is dead.
 */
export interface LiveStreamEvents {
	hints: { hints: LiveHint[] };
	ping: Record<string, never>;
	ready: { live: string; resumed: boolean; scopes: LiveScope[] };
	reset: { live: string };
}
export type LiveStreamEventName = keyof LiveStreamEvents;

/** `ping` interval; it also keeps every proxy hop open (Next 30 s, Cloudflare 100 s). */
export const LIVE_HEARTBEAT_MS = 15_000;
/** Hints of one topic within this window go out as one. */
export const LIVE_COALESCE_MS = 250;
/**
 * While the stream is open, polled queries keep only this slow safety net
 * (a hint lost to a bug is repaired within this time).
 */
export const LIVE_SAFETY_POLL_MS = 5 * 60_000;
