/**
 * Real values for dynamic segments. Each kind of value (a player's SteamID,
 * a server id, ...) comes from a list endpoint of the live API: the first
 * value found under one of `keys`. A plain key is searched breadth-first, so
 * `{ items: [{ slug }] }` gives the first row's slug; a dotted key is a path
 * (`lottery.id`, `listings.id`: an array step takes its first element). A
 * `from` may hold `{kind}` holes, filled with that kind's value first (the
 * listings of a real market item). Page and API routes map each of their
 * params to a kind; anything unmapped or without a value is reported.
 */

const HOLE = /\[([^\]]+)\]|\{([^}]+)\}/g;

export interface KindSource {
	/** API path (with query) that lists such values. */
	from: string;
	/** Field names that hold the value, tried in order. */
	keys: string[];
	/** Only resolvable signed in (the list is the viewer's own). */
	signedIn?: boolean;
}

export const KIND_SOURCES: Record<string, KindSource> = {
	adminInvoiceNumber: {
		from: "/api/support/admin/startups/invoices",
		keys: ["number"],
		signedIn: true,
	},
	adminItemId: {
		from: "/api/inventory/admin/items",
		keys: ["id", "_id"],
		signedIn: true,
	},
	adminTicketNumber: {
		from: "/api/support/admin/tickets",
		keys: ["number"],
		signedIn: true,
	},
	adminUserId: {
		from: "/api/admin/users",
		keys: ["id", "_id", "userId"],
		signedIn: true,
	},
	battlepassSlug: { from: "/api/progression/battlepass", keys: ["slug"] },
	blogId: { from: "/api/social/blog", keys: ["id", "_id"] },
	botSlug: { from: "/api/social/bots", keys: ["slug"] },
	calendarId: { from: "/api/events/calendar", keys: ["id", "_id"] },
	candidateId: {
		from: "/api/support/candidates",
		keys: ["id", "_id"],
		signedIn: true,
	},
	chatChannel: { from: "/api/chat/channels", keys: ["key", "id", "slug"] },
	coinflipNumber: { from: "/api/coinflip/coinflips/history", keys: ["number"] },
	collectionId: { from: "/api/workshop/collections", keys: ["id", "_id"] },
	eventId: { from: "/api/events", keys: ["id", "_id"] },
	factionTag: { from: "/api/factions", keys: ["tag"] },
	forumCategoryId: { from: "/api/forum/categories", keys: ["id", "_id"] },
	forumThreadId: { from: "/api/forum/threads/latest", keys: ["id", "_id"] },
	giveawayId: { from: "/api/casino/giveaways/ended", keys: ["id", "_id"] },
	guildTag: { from: "/api/guilds", keys: ["tag"] },
	helpArticle: { from: "/api/support/help", keys: ["number"] },
	invoiceNumber: {
		from: "/api/support/startups/invoices",
		keys: ["number"],
		signedIn: true,
	},
	helpCategory: { from: "/api/support/help", keys: ["categories.id"] },
	itemSerial: { from: "/api/items/drops", keys: ["serial"] },
	jackpotRound: { from: "/api/coinflip/jackpot/history", keys: ["round"] },
	listingId: {
		from: "/api/market/listings/item/{marketItem}",
		keys: ["listings.id"],
	},
	lotteryId: { from: "/api/casino/lottery", keys: ["lottery.id"] },
	mapName: { from: "/api/maps", keys: ["name", "map"] },
	marketItem: { from: "/api/market/browse", keys: ["items.item.id"] },
	marketPost: { from: "/api/market/posts", keys: ["id", "ref", "_id"] },
	mysteryboxId: { from: "/api/market/mysteryboxes", keys: ["items.id"] },
	patchNumber: { from: "/api/social/patches", keys: ["number"] },
	playerContractId: { from: "/api/player-contracts", keys: ["id", "_id"] },
	postId: { from: "/api/social/feed", keys: ["id", "_id"] },
	seasonNumber: { from: "/api/progression/seasons", keys: ["number"] },
	/**
	 * A server's ObjectId (`serverId` in the list; its `id` is the legacy
	 * number, which /servers/<slug> and /api/servers/:id refuse).
	 */
	serverId: { from: "/api/servers", keys: ["servers.serverId"] },
	/** A region of the server list (/servers/<region>). */
	serverRegion: { from: "/api/servers", keys: ["servers.region"] },
	startupServerNumber: {
		from: "/api/support/startups/servers",
		keys: ["number"],
		signedIn: true,
	},
	steamId: {
		from: "/api/stats/leaderboards/overall?limit=1",
		keys: ["steamId"],
	},
	storeItemId: { from: "/api/commerce/shop/items", keys: ["id", "_id"] },
	/** A player's account id (public on their mystery boxes). */
	userId: { from: "/api/market/mysteryboxes", keys: ["items.seller.userId"] },
	communityWeek: { from: "/api/challenges/community", keys: ["recent.week"] },
	ticketNumber: {
		from: "/api/support/tickets",
		keys: ["number"],
		signedIn: true,
	},
	voteId: { from: "/api/workshop/votes", keys: ["id", "_id"] },
	workshopId: { from: "/api/workshop/submissions", keys: ["id", "_id"] },
};

/** Page route → param → kind. */
export const PAGE_PARAM_KINDS: Record<string, Record<string, string>> = {
	"/admin/commerce/orders/[userId]": { userId: "adminUserId" },
	"/admin/items/[id]": { id: "adminItemId" },
	"/admin/support/invoices/[number]": { number: "adminInvoiceNumber" },
	"/admin/support/servers/[number]": { number: "startupServerNumber" },
	"/admin/support/tickets/[number]": { number: "adminTicketNumber" },
	"/admin/users/[id]": { id: "adminUserId" },
	"/activity/[id]": { id: "postId" },
	"/apply/candidates/[id]": { id: "candidateId" },
	"/arcade/coinflips/[number]": { number: "coinflipNumber" },
	"/arcade/giveaways/[id]": { id: "giveawayId" },
	"/battlepass/[slug]": { slug: "battlepassSlug" },
	"/blog/[id]": { id: "blogId" },
	"/blog/[id]/edit": { id: "blogId" },
	"/bots/[slug]": { slug: "botSlug" },
	"/calendar/[id]": { id: "calendarId" },
	"/calendar/[id]/edit": { id: "calendarId" },
	"/collection/[user]": { user: "steamId" },
	"/events/[id]": { id: "eventId" },
	"/events/[id]/edit": { id: "eventId" },
	"/factions/[tag]": { tag: "factionTag" },
	"/forum/category/[id]": { id: "forumCategoryId" },
	"/forum/thread/[id]": { id: "forumThreadId" },
	"/forum/thread/[id]/edit": { id: "forumThreadId" },
	"/guilds/[tag]": { tag: "guildTag" },
	"/guilds/[tag]/manage": { tag: "guildTag" },
	"/help/article/[number]": { number: "helpArticle" },
	"/help/article/[number]/edit": { number: "helpArticle" },
	"/help/topics/[topic]": { topic: "helpCategory" },
	"/inventory/[user]": { user: "steamId" },
	"/item/[serial]": { serial: "itemSerial" },
	"/maps/[map]": { map: "mapName" },
	"/market/[item]": { item: "marketItem" },
	"/market/posts/[id]": { id: "marketPost" },
	"/market/posts/[id]/edit": { id: "marketPost" },
	"/patches/[number]": { number: "patchNumber" },
	"/patches/[number]/edit": { number: "patchNumber" },
	"/profiles/[key]": { key: "steamId" },
	"/servers/[slug]": { slug: "serverId" },
	"/startups/invoices/[number]": { number: "invoiceNumber" },
	"/startups/invoices/[number]/print": { number: "invoiceNumber" },
	"/startups/servers/[number]": { number: "startupServerNumber" },
	"/tickets/[number]": { number: "ticketNumber" },
	"/u/[steamId]": { steamId: "steamId" },
	"/votes/[id]": { id: "voteId" },
	"/votes/[id]/edit": { id: "voteId" },
	"/workshop/[id]": { id: "workshopId" },
	"/workshop/[id]/edit": { id: "workshopId" },
	"/workshop/collections/[id]": { id: "collectionId" },
	"/workshop/collections/[id]/edit": { id: "collectionId" },
	"/workshop/contracts/[id]": { id: "playerContractId" },
};

/**
 * API path prefix → param → kind. The longest matching prefix wins, so
 * `/api/social/profiles/` covers every per-player read under it.
 */
export const API_PARAM_KINDS: [
	prefix: string,
	kinds: Record<string, string>,
][] = [
	["/api/admin/users/", { id: "adminUserId" }],
	["/api/casino/giveaways/", { id: "giveawayId" }],
	["/api/casino/lottery/", { id: "lotteryId" }],
	["/api/challenges/community/weeks/", { week: "communityWeek" }],
	["/api/coinflip/jackpot/rounds/", { round: "jackpotRound" }],
	["/api/commerce/gift-setting/", { userId: "userId" }],
	["/api/game/v1/players/", { steamId64: "steamId" }],
	["/api/inventory/catalog/", { id: "storeItemId" }],
	["/api/market/listings/", { id: "listingId" }],
	["/api/market/mysteryboxes/", { id: "mysteryboxId" }],
	["/api/servers/maps/info/", { map: "mapName" }],
	["/api/commerce/admin/orders/", { userId: "adminUserId" }],
	["/api/inventory/admin/items/", { id: "adminItemId" }],
	["/api/support/admin/startups/invoices/", { number: "adminInvoiceNumber" }],
	["/api/support/admin/startups/servers/", { number: "startupServerNumber" }],
	["/api/support/admin/tickets/", { number: "adminTicketNumber" }],
	["/api/chat/channels/", { channel: "chatChannel" }],
	["/api/chat/couples/", { steamId: "steamId" }],
	["/api/coinflip/coinflips/", { number: "coinflipNumber" }],
	["/api/commerce/shop/items/", { id: "storeItemId" }],
	["/api/events/calendar/", { id: "calendarId" }],
	["/api/events/", { id: "eventId" }],
	["/api/factions/", { tag: "factionTag" }],
	["/api/forum/categories/", { id: "forumCategoryId" }],
	["/api/forum/threads/", { id: "forumThreadId" }],
	["/api/guilds/", { tag: "guildTag" }],
	["/api/inventory/collection/", { user: "steamId" }],
	["/api/inventory/users/", { user: "steamId" }],
	["/api/items/", { serial: "itemSerial", storeItemId: "storeItemId" }],
	["/api/maps/", { name: "mapName" }],
	["/api/market/items/", { ref: "marketItem" }],
	["/api/market/listings/item/", { ref: "marketItem" }],
	["/api/market/posts/", { ref: "marketPost" }],
	["/api/player-contracts/", { id: "playerContractId" }],
	["/api/progression/battlepass/", { slug: "battlepassSlug" }],
	["/api/progression/seasons/", { number: "seasonNumber", steamId: "steamId" }],
	["/api/servers/", { id: "serverId" }],
	["/api/social/blog/", { id: "blogId" }],
	["/api/social/bots/", { slug: "botSlug" }],
	["/api/social/follows/", { steamId: "steamId" }],
	["/api/social/patches/", { number: "patchNumber" }],
	["/api/social/posts/", { id: "postId" }],
	["/api/social/profiles/", { steamId: "steamId" }],
	["/api/support/candidates/", { id: "candidateId" }],
	["/api/support/help/articles/", { number: "helpArticle" }],
	["/api/support/help/topics/", { topic: "helpCategory" }],
	["/api/support/startups/invoices/", { number: "invoiceNumber" }],
	["/api/support/startups/servers/", { number: "startupServerNumber" }],
	["/api/support/tickets/", { number: "ticketNumber" }],
	["/api/titles/players/", { steamId: "steamId" }],
	["/api/workshop/collections/", { id: "collectionId" }],
	["/api/workshop/submissions/", { id: "workshopId" }],
	["/api/workshop/votes/", { id: "voteId" }],
];

/** The kind of one API param, by the longest matching prefix. */
export function apiParamKind(path: string, param: string): string | undefined {
	let best: [string, Record<string, string>] | undefined;
	for (const entry of API_PARAM_KINDS) {
		if (
			path.startsWith(entry[0]) &&
			(!best || entry[0].length > best[0].length) &&
			entry[1][param]
		) {
			best = entry;
		}
	}
	return best?.[1][param];
}

const primitive = (value: unknown): string | undefined =>
	(typeof value === "string" && value !== "") || typeof value === "number"
		? String(value)
		: undefined;

/** The value at a dotted path; an array step takes its first element. */
const firstOf = (node: unknown): unknown =>
	Array.isArray(node) ? firstOf(node.at(0)) : node;

export function valueAt(data: unknown, path: string): string | undefined {
	let node = firstOf(data);
	for (const step of path.split(".")) {
		if (!node || typeof node !== "object") {
			return;
		}
		node = firstOf((node as Record<string, unknown>)[step]);
	}
	return primitive(node);
}

/** First primitive under `key`, searched breadth-first. */
function searchKey(data: unknown, key: string): string | undefined {
	const queue: unknown[] = [data];
	while (queue.length > 0) {
		const node = queue.shift();
		if (Array.isArray(node)) {
			queue.push(...node);
		} else if (node && typeof node === "object") {
			const value = (node as Record<string, unknown>)[key];
			if (
				(typeof value === "string" && value !== "") ||
				typeof value === "number"
			) {
				return String(value);
			}
			queue.push(...Object.values(node));
		}
	}
}

/**
 * First primitive value under one of `keys`: a dotted key is a path, a plain
 * key is searched breadth-first.
 */
export function findValue(data: unknown, keys: string[]): string | undefined {
	for (const key of keys) {
		const value = key.includes(".") ? valueAt(data, key) : searchKey(data, key);
		if (value !== undefined) {
			return value;
		}
	}
}

/** Fill `[name]` (page) or `{name}` (API) holes; null when one has no value. */
export function fillPattern(
	pattern: string,
	lookup: (param: string) => string | undefined
): string | null {
	let missing = false;
	const filled = pattern.replace(HOLE, (_hole, page?: string, api?: string) => {
		const value = lookup(page ?? api ?? "");
		if (value === undefined) {
			missing = true;
			return "";
		}
		return encodeURIComponent(value);
	});
	return missing ? null : filled;
}
