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
import {
	ActivityModel,
	BirthdayGiftModel,
	CoinflipItemModel,
	CoinflipModel,
	CommunityChallengeWeekModel,
	ContractRunModel,
	CURRENCY_FIELDS,
	EventCommentModel,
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
	GuildEventModel,
	HeartbeatSeedModel,
	JackpotItemModel,
	JackpotModel,
	KeyPaymentOrderModel,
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

const nameOf = (model: { collection: { collectionName: string } }): string =>
	model.collection.collectionName;

/** `id` as a hint id, or no id (the whole topic) when it is not known. */
const withId = (id: string | null): { id?: string } => (id ? { id } : {});

/** Fields of a game server the server browser shows. */
const SERVER_LISTING_FIELDS = [
	"address",
	"alias",
	"countryId",
	"enabled",
	"featured",
	"flagId",
	"host",
	"locked",
	"nodeId",
	"region",
	"suspendedAt",
	"tags",
] as const;

/** Fields of a game server only the staff sync page shows. */
const SERVER_STAFF_FIELDS = [
	"budgets",
	"capabilities",
	"devSteamIds",
	"suspendReason",
	"trust",
] as const;

/** Profile fields of the viewer summary (`GET /api/core/viewer`). */
const VIEWER_PROFILE_FIELDS = [
	...CURRENCY_FIELDS,
	"activityStreak",
	"avatar",
	"daily",
	// The account button wears it, in the launcher and other open pages (#1604).
	"flair",
	"name",
	"nameColor",
	// The launcher and other open pages follow these switches (#1532).
	"notificationPrefs",
	"plusUntil",
	"score",
	// Set on joining a game server, cleared on leaving: `Me.playing` (#758).
	"status",
	"username",
] as const;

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
		collection: nameOf(GiveawayModel),
		hints: (_doc, change) => [{ topic: "giveaways", ...withId(keyOf(change)) }],
		name: "giveaways",
		operations: ANY_CHANGE,
	},
	...[GiveawayEntryModel, GiveawayItemModel].map(
		(model): LiveRoute => ({
			collection: nameOf(model),
			hints: (doc) => [
				{ topic: "giveaways", ...withId(idOf(doc, "giveawayId")) },
			],
			name: `giveaways:${nameOf(model)}`,
			needs: ["giveawayId"],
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
			idOf(doc, "guestbookOfId")
				? []
				: [{ topic: "social" }],
		name: "social",
		needs: ["guestbookOfId", "guildOnly", "postId"],
		operations: ANY_CHANGE,
	},
	{
		collection: nameOf(PostModel),
		fields: ["commentCount", "likeCount"],
		// Only a post known to be for everyone is named. A reply may be under a
		// guild-only post, so both only say "one of them moved", and a
		// guestbook post tells nobody.
		hints: (doc, change) => {
			if (!doc || idOf(doc, "guestbookOfId")) {
				return [];
			}
			return idOf(doc, "postId") || idOf(doc, "guildOnly") === "true"
				? [{ everyone: true, topic: "reply-counts" }]
				: [{ topic: "post-counts", ...withId(keyOf(change)) }];
		},
		name: "social:counts",
		needs: ["guestbookOfId", "guildOnly", "postId"],
		operations: ["update", "replace"],
	},
	{
		collection: nameOf(ForumThreadModel),
		fields: ["deleted", "locked", "pinned", "tagIds", "title"],
		hints: () => [{ topic: "forum" }],
		name: "forum",
		operations: ANY_CHANGE,
	},
	...[EventModel, EventCommentModel, EventRegistrationModel].map(
		(model): LiveRoute => ({
			collection: nameOf(model),
			hints: () => [{ topic: "events" }],
			name: model === EventModel ? "events" : `events:${nameOf(model)}`,
			operations: ANY_CHANGE,
		})
	),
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
		hints: (doc) => [{ topic: "me", users: [idOf(doc, "userId")] }],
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
