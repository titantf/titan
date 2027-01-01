// The one table "which change is which live hint" (topics:
// packages/contracts/src/live.ts; the queries each topic refreshes:
// apps/web/src/lib/live/topics.ts). One row per collection a live view reads.
//
// Rules of the table:
// - a public hint carries the id of its record only when every record of
//   the collection is public (a coinflip number, a giveaway), or when the
//   route leaves out those that are not (a post's counts). Game servers
//   can be disabled and events pending or deleted, and whether one is
//   cannot be told from fields that never change, so their public hints
//   name only the topic; the admin hint of a server keeps its id;
// - an own hint names the users the row belongs to and goes to nobody else;
//   a row whose owner cannot be read produces no own hint;
// - updates count only for the fields a live view shows, so heartbeats and
//   counters nobody watches make no traffic.
import { ME_PROFILE_HINT } from "@hype/contracts/live";
import {
	ActivityModel,
	BirthdayGiftModel,
	BulkJobModel,
	CASINO_TABLE_GAMES,
	CasinoTableRoundModel,
	CoinflipItemModel,
	CoinflipModel,
	CommunityChallengeWeekModel,
	ContractRunModel,
	ConversationModel,
	EventModel,
	EventRegistrationModel,
	ExchangeOrderModel,
	ForumThreadModel,
	GameAlertModel,
	GamePresenceModel,
	GameServerModel,
	GiveawayEntryModel,
	GiveawayItemModel,
	GiveawayModel,
	GroupSignalModel,
	GuildEventModel,
	HeartbeatSeedModel,
	JackpotItemModel,
	JackpotModel,
	KeyPaymentOrderModel,
	LiveTradeModel,
	LotteryItemModel,
	LotteryModel,
	LotteryTicketModel,
	NotificationModel,
	PostModel,
	ProfileModel,
	RconCommandModel,
	SafeAttemptModel,
	SafeModel,
	SectionSeenModel,
	ServerLiveModel,
	ServerLogModel,
	TradeOfferModel,
	UserChallengeModel,
	UserModel,
} from "@hype/db";

import type { LiveHintSpec } from "./hub";
import {
	ADDED_OR_REMOVED,
	ANY_CHANGE,
	idOf,
	keyOf,
	type LiveRoute,
} from "./mapper";
import {
	EVENT_LISTING_FIELDS,
	SERVER_LISTING_FIELDS,
	SERVER_STAFF_FIELDS,
	THREAD_LISTING_FIELDS,
	VIEWER_PROFILE_FIELDS,
} from "./topic-fields";

const nameOf = (model: { collection: { collectionName: string } }): string =>
	model.collection.collectionName;

/** `id` as a hint id, or no id (the whole topic) when it is not known. */
const withId = (id: string | null): { id?: string } => (id ? { id } : {});

const publicRoutes: LiveRoute[] = [
	{
		collection: nameOf(ServerLiveModel),
		// `revision` moves on every change a reader can see, and only then.
		fields: ["revision"],
		hints: () => [{ topic: "servers" }],
		name: "servers:live",
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(GameServerModel),
		fields: SERVER_LISTING_FIELDS,
		hints: (_doc, change) => [
			{ topic: "servers" },
			{ topic: "admin-game-sync", ...withId(keyOf(change)) },
		],
		name: "servers:registry",
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(CoinflipModel),
		hints: (doc) => [{ topic: "coinflips", ...withId(idOf(doc, "number")) }],
		name: "coinflips",
		needs: ["number"],
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(CoinflipItemModel),
		hints: () => [{ topic: "coinflips" }],
		name: "coinflips:items",
		operations: ADDED_OR_REMOVED,
	},
	{
		collection: nameOf(JackpotModel),
		hints: () => [{ topic: "jackpot" }],
		name: "jackpot",
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(JackpotItemModel),
		hints: () => [{ topic: "jackpot" }],
		name: "jackpot:items",
		operations: ADDED_OR_REMOVED,
	},
	{
		collection: nameOf(CasinoTableRoundModel),
		// Which game, nothing else: never a card and never a result.
		hints: (doc) =>
			doc
				? CASINO_TABLE_GAMES.filter((game) => game === doc.game).map(
						(topic) => ({ topic })
					)
				: CASINO_TABLE_GAMES.map((topic) => ({ topic })),
		name: "casino:tables",
		needs: ["game"],
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(GiveawayModel),
		// A guild-only one (#6337) is not named to the others who listen.
		hints: (doc, change) => [
			{
				topic: "giveaways",
				...(doc?.guildOnly ? {} : withId(keyOf(change))),
			},
		],
		name: "giveaways",
		needs: ["guildOnly"],
		operations: ANY_CHANGE,
	},
	...[GiveawayEntryModel, GiveawayItemModel].map(
		(model): LiveRoute => ({
			collection: nameOf(model),
			hints: (doc) => [
				{
					topic: "giveaways",
					...(doc?.guildOnly ? {} : withId(idOf(doc, "giveawayId"))),
				},
			],
			name: `giveaways:${nameOf(model)}`,
			needs: ["giveawayId", "guildOnly"],
			operations: ADDED_OR_REMOVED,
		})
	),
	{
		collection: nameOf(LotteryModel),
		hints: () => [{ topic: "lottery" }],
		name: "lottery",
		operations: ANY_CHANGE,
	},
	...[LotteryTicketModel, LotteryItemModel].map(
		(model): LiveRoute => ({
			collection: nameOf(model),
			hints: () => [{ topic: "lottery" }],
			name: `lottery:${nameOf(model)}`,
			operations: ADDED_OR_REMOVED,
		})
	),
	{
		collection: nameOf(SafeModel),
		hints: () => [{ topic: "safe" }],
		name: "safe",
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(SafeAttemptModel),
		hints: () => [{ topic: "safe" }],
		name: "safe:attempts",
		operations: ADDED_OR_REMOVED,
	},
	{
		collection: nameOf(ActivityModel),
		// A private entry is not on the public feed: no hint for it.
		hints: (doc) =>
			idOf(doc, "visibility") === "private" ? [] : [{ topic: "activity" }],
		name: "activity",
		needs: ["visibility"],
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(PostModel),
		fields: ["deleted", "editedAt", "message"],
		// A guild-only post, a reply or a guestbook post tells nobody.
		hints: (doc) =>
			idOf(doc, "guildOnly") === "true" ||
			idOf(doc, "postId") ||
			idOf(doc, "guestbookOfId") ||
			idOf(doc, "pageType")
				? []
				: [{ topic: "social" }],
		name: "social",
		needs: ["guestbookOfId", "guildOnly", "pageType", "postId"],
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(PostModel),
		fields: ["commentCount", "likeCount", "reactionCount"],
		// Only a post known to be for everyone is named. A reply may be under a
		// guild-only post, and a page's comments (#1636) may be for a few, so
		// all of these only say "one of them moved". A guestbook post tells
		// nobody.
		hints: (doc, change) => {
			if (!doc || idOf(doc, "guestbookOfId")) {
				return [];
			}
			return idOf(doc, "postId") ||
				idOf(doc, "pageType") ||
				idOf(doc, "guildOnly") === "true"
				? [{ everyone: true, topic: "reply-counts" }]
				: [{ topic: "post-counts", ...withId(keyOf(change)) }];
		},
		name: "social:counts",
		needs: ["guestbookOfId", "guildOnly", "pageType", "postId"],
		operations: ["update", "replace"],
	},
	{
		collection: nameOf(ForumThreadModel),
		fields: THREAD_LISTING_FIELDS,
		hints: () => [{ topic: "forum" }],
		name: "forum",
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(EventModel),
		fields: EVENT_LISTING_FIELDS,
		hints: () => [{ topic: "events" }],
		name: "events",
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(EventRegistrationModel),
		hints: () => [{ topic: "events" }],
		name: "events:answers",
		operations: ANY_CHANGE,
	},
];

/** Board hints of one challenge row: its challenge's board and its set's board. */
const boardHints = (
	doc: Parameters<NonNullable<LiveRoute["hints"]>>[0]
): LiveHintSpec[] => {
	const challenge = idOf(doc, "challengeId");
	const set = idOf(doc, "setId");
	if (!(challenge || set)) {
		return [{ topic: "challenge-boards" }];
	}
	return [
		...(challenge
			? [{ id: `challenge:${challenge}`, topic: "challenge-boards" } as const]
			: []),
		...(set ? [{ id: `set:${set}`, topic: "challenge-boards" } as const] : []),
	];
};

const ownRoutes: LiveRoute[] = [
	{
		collection: nameOf(NotificationModel),
		fields: ["read", "viewed"],
		hints: (doc, change) => [
			{ topic: "me", users: [idOf(doc, "recipientId")] },
			...(change.operationType === "insert"
				? [{ topic: "admin-activity" } as const]
				: []),
		],
		name: "me:notifications",
		needs: ["recipientId"],
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(UserModel),
		fields: ["image", "name", "role"],
		hints: (_doc, change) => [{ topic: "me", users: [keyOf(change)] }],
		name: "me:user",
		operations: ["update", "replace"],
	},
	{
		collection: nameOf(ProfileModel),
		fields: VIEWER_PROFILE_FIELDS,
		hints: (doc) => [
			{ id: ME_PROFILE_HINT, topic: "me", users: [idOf(doc, "userId")] },
		],
		name: "me:profile",
		needs: ["userId"],
		operations: ["update", "replace"],
	},
	{
		collection: nameOf(SectionSeenModel),
		hints: (doc) => [{ topic: "news", users: [idOf(doc, "userId")] }],
		name: "news",
		needs: ["userId"],
		operations: ANY_CHANGE,
	},
	{
		// One row per player and conversation; a message changes both.
		collection: nameOf(ConversationModel),
		hints: (doc) => [{ topic: "messages", users: [idOf(doc, "userId")] }],
		name: "messages",
		needs: ["userId"],
		operations: ANY_CHANGE,
	},
	{
		// A guild or group chat (#1964): each change writes one row that names
		// who was in at that moment, so nobody who is out hears of it.
		collection: nameOf(GroupSignalModel),
		hints: (doc) => [
			{
				...withId(idOf(doc, "chatId")),
				topic: idOf(doc, "kind") === "typing" ? "group-typing" : "group-chats",
				users: Array.isArray(doc?.audience) ? doc.audience.map(String) : [],
			},
		],
		name: "group-chats",
		needs: ["audience", "chatId", "kind"],
		operations: ["insert"],
	},
	{
		collection: nameOf(TradeOfferModel),
		hints: (doc) => [
			{
				topic: "trades",
				users: [idOf(doc, "senderId"), idOf(doc, "partnerId")],
			},
		],
		name: "trades",
		needs: ["partnerId", "senderId"],
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(LiveTradeModel),
		// `rev` moves on every change the players can see, and only then.
		fields: ["rev"],
		hints: (doc) => [
			{
				...withId(idOf(doc, "_id")),
				topic: "live-trades",
				users: [idOf(doc, "redId"), idOf(doc, "bluId")],
			},
		],
		name: "live-trades",
		needs: ["bluId", "redId"],
		operations: ["insert", "update"],
	},
	{
		collection: nameOf(ExchangeOrderModel),
		hints: (doc) => [
			{ topic: "orders", users: [idOf(doc, "userId")] },
			{ topic: "admin-orders" },
		],
		name: "orders",
		needs: ["userId"],
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(ContractRunModel),
		hints: (doc) => [{ topic: "contracts", users: [idOf(doc, "userId")] }],
		name: "contracts",
		needs: ["userId"],
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(KeyPaymentOrderModel),
		hints: (doc) => [
			{ topic: "key-order", users: [idOf(doc, "userId")] },
			{ topic: "admin-key-payments" },
		],
		name: "key-order",
		needs: ["userId"],
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(BirthdayGiftModel),
		fields: ["state"],
		hints: (doc) => [
			{
				topic: "birthday-gifts",
				users: [idOf(doc, "senderId"), idOf(doc, "receiverId")],
			},
		],
		name: "birthday-gifts",
		needs: ["receiverId", "senderId"],
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(BulkJobModel),
		fields: ["done", "failed", "seen", "status", "stopping", "tries"],
		hints: (doc) => [{ topic: "bulk-jobs", users: [idOf(doc, "userId")] }],
		name: "bulk-jobs",
		needs: ["userId"],
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(UserChallengeModel),
		fields: ["completedAt", "pinned", "progress", "status"],
		hints: (doc) => [
			{ topic: "challenges", users: [idOf(doc, "userId")] },
			...boardHints(doc),
		],
		name: "challenges",
		needs: ["challengeId", "setId", "userId"],
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(CommunityChallengeWeekModel),
		// The week's shared challenge belongs to nobody: every signed-in hub
		// shows it.
		hints: () => [{ everyone: true, topic: "challenges" }],
		name: "challenges:community",
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(GuildEventModel),
		// A new log line of any guild: every signed-in home card of a guild
		// refetches its own log. No id: member-only lines must not tell
		// which guild moved.
		hints: () => [{ everyone: true, topic: "guild-log" }],
		name: "guild-log",
		operations: ["insert"],
	},
];

const adminRoutes: LiveRoute[] = [
	{
		collection: nameOf(ServerLogModel),
		hints: () => [{ topic: "admin-activity" }],
		name: "admin-activity",
		operations: ["insert"],
	},
	{
		collection: nameOf(HeartbeatSeedModel),
		hints: () => [{ topic: "admin-seeds" }],
		name: "admin-seeds",
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(RconCommandModel),
		hints: () => [{ topic: "admin-rcon" }],
		name: "admin-rcon",
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(GameServerModel),
		fields: SERVER_STAFF_FIELDS,
		hints: (_doc, change) => [
			{ topic: "admin-game-sync", ...withId(keyOf(change)) },
		],
		name: "admin-game-sync:registry",
		operations: ["update", "replace"],
	},
	{
		collection: nameOf(GamePresenceModel),
		// Sessions opening and closing; `lastSeenAt` refreshes do not count.
		fields: ["endedAt"],
		hints: (doc) => [
			{ topic: "admin-game-sync", ...withId(idOf(doc, "serverId")) },
		],
		name: "admin-game-sync:presence",
		needs: ["serverId"],
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(GameAlertModel),
		hints: (doc) => [
			{ topic: "admin-game-sync", ...withId(idOf(doc, "serverId")) },
		],
		name: "admin-game-sync:alerts",
		needs: ["serverId"],
		operations: ANY_CHANGE,
	},
];

/** Every hint route of the live feed. */
export const liveTopicRoutes = (): LiveRoute[] => [
	...publicRoutes,
	...ownRoutes,
	...adminRoutes,
];
