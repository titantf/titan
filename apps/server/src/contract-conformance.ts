// Compile-time API contract check (docs/CONVENTIONS.md "Contracts & OpenAPI").
//
// The clients type their reads with the response types of @hype/contracts
// (`api.get<CoinflipLobby>("/api/coinflip/coinflips")`), which on its own only
// asserts what the client hopes to receive. Here `check-types` compares those
// types with what each handler actually returns: Hono infers every route's
// JSON output (after serialisation: Date → string, undefined fields dropped)
// from the `c.json(…)` calls, so a handler whose output drifts from its
// contract type fails the build. Add a row when a client starts reading a
// route with a contract type. Type-only: nothing here runs.
import type {
	ActivityResponse,
	AdminUserDetail,
	AdminUserPage,
	SiteAlert,
	SiteAlerts,
	SitePromo,
} from "@hype/contracts/admin";
import type { AdminSearchResult } from "@hype/contracts/admin-search";
import type { ArcadeOverview } from "@hype/contracts/arcade-overview";
import type {
	BulkDrop,
	BulkJob,
	BulkJobList,
	BulkJobStart,
	BulkJobView,
	ChestJobStart,
	EggsJobStart,
} from "@hype/contracts/bulk-jobs";
import type {
	GiveawayDetail,
	GiveawayOptions,
	LotteryBatchResult,
	LotteryView,
	SafeBatchResult,
	SafeView,
	TryCodeResult,
} from "@hype/contracts/casino";
import type {
	ActivationResult,
	FactoryOptions,
	Hub,
} from "@hype/contracts/challenges";
import type {
	ChannelList,
	CreatedEmote,
	EmotesResponse,
	MessagesResponse,
	PostMessageResponse,
} from "@hype/contracts/chat";
import type {
	CoinflipDetail,
	CoinflipLobby,
	JackpotCurrent,
} from "@hype/contracts/coinflip";
import type { AutoSlotPreview } from "@hype/contracts/collection-auto-slot";
import type { CheckoutResponse } from "@hype/contracts/commerce";
import type { CommunityVoteQueueResponse } from "@hype/contracts/community-votes";
import type {
	Connections,
	Me,
	MyGame,
	NotificationSummary,
	SettingsResponse,
	ViewerBrief,
} from "@hype/contracts/core";
import type { LiveAndSoon, RaidsResponse } from "@hype/contracts/events";
import type { FeatureSwitches } from "@hype/contracts/feature-switches";
import type {
	CreateThreadResponse,
	NewThreadsResponse,
	PollView,
	ThreadDetail,
	ToggleReactionResponse,
} from "@hype/contracts/forum";
import type {
	ChestList,
	ChestReel,
	InspectResult,
	LoadoutResponse,
	LoadoutSlotResponse,
	OwnedWearablesResponse,
} from "@hype/contracts/inventory";
import type { ItemDetailsResponse } from "@hype/contracts/item-details";
import type { ItemPlaces } from "@hype/contracts/item-places";
import type {
	LoadoutPresetsResponse,
	LoadoutPresetView,
	PresetUndo,
	SetServerPresetResponse,
} from "@hype/contracts/loadout-presets";
import type { MapDetail, MapList } from "@hype/contracts/maps";
import type {
	CreateListingResult,
	OfferCounts,
	PartnerInventory,
	SteamTradeLink,
	TradeOfferOptions,
	TradeUrl,
} from "@hype/contracts/market";
import type { PageResult } from "@hype/contracts/pagination";
import type {
	DailiesState,
	DailyClaimResponse,
	QuestsResponse,
	SteamGroupStatus,
} from "@hype/contracts/progression";
import type {
	ContributorPlayers,
	LevelTags,
	PlayerCards,
	PlayStreaks,
	ProfileActivity,
	ProfileAnalysis,
} from "@hype/contracts/social";
import type { StaffQueues } from "@hype/contracts/staff-queues";
import type { DisconnectClusters } from "@hype/contracts/stats";
import type { StartupMeta } from "@hype/contracts/support";
import type { AdminTicketList } from "@hype/contracts/support-queues";
import type {
	TopicDetail,
	TopicList,
	TopicState,
} from "@hype/contracts/support-topics";
import type {
	SetWeaponResponse,
	WeaponLoadout,
} from "@hype/contracts/weapon-loadout";
import type {
	CreateVoteResult,
	MyVotesPage,
	VoteBoard,
	VoteDetail,
	WorkshopDetail,
	WorkshopFilters,
	WorkshopList,
} from "@hype/contracts/workshop";
import type { ExtractSchema } from "hono/types";

import type { ApiRoutes } from "./routes";

type Schema = ExtractSchema<ApiRoutes>;

type ErrorStatus =
	400 | 401 | 402 | 403 | 404 | 409 | 410 | 422 | 429 | 500 | 503;

/** JSON body of a route's non-error responses (Hono's serialised output). */
type SuccessJson<R> = R extends {
	output: infer O;
	outputFormat: "json";
	status: infer S;
}
	? S extends ErrorStatus
		? never
		: O
	: never;

/** JSON body of route `P`, method `M` (non-error statuses). */
type Json<P extends keyof Schema, M extends keyof Schema[P]> = SuccessJson<
	Schema[P][M]
>;

/**
 * `Check<Json<path, method>, ContractType>`: a body that drifted from the
 * contract type fails the `A extends Wire<T>` constraint; a route without an
 * inferable JSON body (never) or an `any` body fails `Expect`.
 */
type Check<A extends Wire<T>, T> = [A] extends [never]
	? "no JSON output"
	: 0 extends 1 & A
		? "any output"
		: true;

/**
 * A contract type as it travels: parsed JSON has no `readonly`, so the
 * handler's `as const` tuples (Hono keeps them readonly) still conform.
 */
type Wire<T> = T extends readonly (infer E)[]
	? readonly Wire<E>[]
	: T extends object
		? { readonly [K in keyof T]: Wire<T[K]> }
		: T;
type Expect<_ extends true> = true;

export type ContractConformance = [
	// admin
	Expect<Check<Json<"/admin/activity", "$get">, ActivityResponse>>,
	Expect<Check<Json<"/admin/queues", "$get">, StaffQueues>>,
	Expect<
		Check<Json<"/admin/community-votes", "$get">, CommunityVoteQueueResponse>
	>,
	Expect<Check<Json<"/admin/users", "$get">, AdminUserPage>>,
	Expect<Check<Json<"/admin/users/:id", "$get">, AdminUserDetail>>,
	Expect<Check<Json<"/admin/search", "$get">, AdminSearchResult>>,
	Expect<Check<Json<"/admin/alerts", "$get">, SiteAlerts>>,
	Expect<Check<Json<"/admin/alerts/:key", "$put">, SiteAlert>>,
	Expect<Check<Json<"/admin/promos/:key", "$put">, SitePromo>>,
	// bulk jobs
	Expect<Check<Json<"/bulk-jobs", "$get">, BulkJobList>>,
	Expect<Check<Json<"/bulk-jobs/:id", "$get">, BulkJobView>>,
	Expect<Check<Json<"/bulk-jobs/:id/drops", "$get">, PageResult<BulkDrop>>>,
	Expect<Check<Json<"/bulk-jobs/:id/seen", "$post">, BulkJob>>,
	Expect<Check<Json<"/bulk-jobs/:id/stop", "$post">, BulkJob>>,
	Expect<Check<Json<"/inventory/cards/jobs", "$post">, BulkJobStart>>,
	Expect<Check<Json<"/inventory/chests/jobs", "$post">, ChestJobStart>>,
	Expect<Check<Json<"/pets/hatch/jobs", "$post">, EggsJobStart>>,
	Expect<
		Check<Json<"/inventory/collection/auto-slot/jobs", "$post">, BulkJobStart>
	>,
	Expect<
		Check<
			Json<"/inventory/collection/auto-slot/preview", "$get">,
			AutoSlotPreview
		>
	>,
	Expect<
		Check<Json<"/inventory/collection/take-out/jobs", "$post">, BulkJobStart>
	>,
	Expect<
		Check<Json<"/progression/hub/contracts/claim-jobs", "$post">, BulkJobStart>
	>,
	// casino
	Expect<Check<Json<"/casino/overview", "$get">, ArcadeOverview>>,
	Expect<Check<Json<"/casino/giveaways/:id", "$get">, GiveawayDetail>>,
	Expect<Check<Json<"/casino/giveaways/options", "$get">, GiveawayOptions>>,
	Expect<Check<Json<"/casino/lottery", "$get">, LotteryView>>,
	Expect<
		Check<
			Json<"/casino/lottery/:id/tickets/random", "$post">,
			LotteryBatchResult
		>
	>,
	Expect<Check<Json<"/casino/safe", "$get">, SafeView>>,
	Expect<Check<Json<"/casino/safe/try", "$post">, TryCodeResult>>,
	Expect<Check<Json<"/casino/safe/try-batch", "$post">, SafeBatchResult>>,
	// challenges
	Expect<Check<Json<"/challenges/hub", "$get">, Hub>>,
	Expect<Check<Json<"/challenges/factory", "$get">, FactoryOptions>>,
	Expect<Check<Json<"/challenges/redeem", "$post">, ActivationResult>>,
	Expect<Check<Json<"/challenges/sets/:id/accept", "$post">, ActivationResult>>,
	Expect<
		Check<Json<"/challenges/sets/:id/disable", "$post">, ActivationResult>
	>,
	Expect<Check<Json<"/challenges/sets/:id/unlock", "$post">, ActivationResult>>,
	// chat
	Expect<Check<Json<"/chat/channels", "$get">, ChannelList>>,
	Expect<Check<Json<"/chat/messages", "$get">, MessagesResponse>>,
	Expect<Check<Json<"/chat/messages", "$post">, PostMessageResponse>>,
	Expect<Check<Json<"/chat/emotes", "$get">, EmotesResponse>>,
	Expect<Check<Json<"/chat/emotes", "$post">, CreatedEmote>>,
	// coinflip
	Expect<Check<Json<"/coinflip/coinflips", "$get">, CoinflipLobby>>,
	Expect<Check<Json<"/coinflip/coinflips/:number", "$get">, CoinflipDetail>>,
	Expect<Check<Json<"/coinflip/jackpot/current", "$get">, JackpotCurrent>>,
	// commerce
	Expect<Check<Json<"/commerce/checkout", "$post">, CheckoutResponse>>,
	// core
	Expect<Check<Json<"/core/viewer", "$get">, Me | null>>,
	Expect<Check<Json<"/core/viewer/brief", "$get">, ViewerBrief | null>>,
	Expect<Check<Json<"/core/me/game", "$get">, MyGame>>,
	Expect<Check<Json<"/core/settings", "$get">, SettingsResponse>>,
	Expect<Check<Json<"/core/flags/switches", "$get">, FeatureSwitches>>,
	Expect<Check<Json<"/core/settings/connections", "$get">, Connections>>,
	Expect<
		Check<Json<"/core/notifications/summary", "$get">, NotificationSummary>
	>,
	// events
	Expect<Check<Json<"/events", "$get">, LiveAndSoon>>,
	Expect<Check<Json<"/events/raids", "$get">, RaidsResponse>>,
	// forum
	Expect<Check<Json<"/forum/threads", "$post">, CreateThreadResponse>>,
	Expect<Check<Json<"/forum/threads/new", "$get">, NewThreadsResponse>>,
	Expect<Check<Json<"/forum/threads/:id", "$get">, ThreadDetail>>,
	Expect<
		Check<Json<"/forum/threads/:id/reactions", "$put">, ToggleReactionResponse>
	>,
	Expect<
		Check<Json<"/forum/comments/:id/reactions", "$put">, ToggleReactionResponse>
	>,
	Expect<Check<Json<"/forum/threads/:id/poll/vote", "$post">, PollView>>,
	// inventory
	Expect<Check<Json<"/inventory/items/:id", "$get">, InspectResult>>,
	Expect<
		Check<Json<"/items/history/:serial/details", "$get">, ItemDetailsResponse>
	>,
	Expect<Check<Json<"/inventory/places/:itemId", "$get">, ItemPlaces>>,
	Expect<Check<Json<"/inventory/chests", "$get">, ChestList>>,
	Expect<Check<Json<"/inventory/chests/:id/reel", "$get">, ChestReel>>,
	Expect<Check<Json<"/inventory/loadout", "$get">, LoadoutResponse>>,
	Expect<
		Check<Json<"/inventory/loadout/owned", "$get">, OwnedWearablesResponse>
	>,
	Expect<
		Check<Json<"/inventory/loadout/presets", "$get">, LoadoutPresetsResponse>
	>,
	Expect<Check<Json<"/inventory/loadout/presets", "$post">, LoadoutPresetView>>,
	Expect<
		Check<
			Json<"/inventory/loadout/presets/:preset", "$patch">,
			LoadoutPresetView
		>
	>,
	Expect<Check<Json<"/inventory/loadout/presets/copy", "$post">, PresetUndo>>,
	Expect<Check<Json<"/inventory/loadout/presets/slot", "$post">, PresetUndo>>,
	Expect<
		Check<Json<"/inventory/loadout/:preset/:slot", "$put">, LoadoutSlotResponse>
	>,
	Expect<
		Check<
			Json<"/inventory/loadout/:preset/:slot", "$delete">,
			LoadoutSlotResponse
		>
	>,
	Expect<
		Check<
			Json<"/inventory/loadout/servers/:serverId", "$put">,
			SetServerPresetResponse
		>
	>,
	Expect<Check<Json<"/inventory/loadout/weapons", "$get">, WeaponLoadout>>,
	Expect<
		Check<
			Json<"/inventory/loadout/:preset/weapons/:classType/:slot", "$put">,
			SetWeaponResponse
		>
	>,
	// market
	Expect<Check<Json<"/market/listings", "$post">, CreateListingResult>>,
	Expect<Check<Json<"/market/trades/counts", "$get">, OfferCounts>>,
	Expect<
		Check<Json<"/market/trades/options/:steamId", "$get">, TradeOfferOptions>
	>,
	Expect<
		Check<Json<"/market/trades/partner/inventory", "$get">, PartnerInventory>
	>,
	Expect<Check<Json<"/market/trades/steam/:steamId", "$get">, SteamTradeLink>>,
	Expect<Check<Json<"/market/trades/url", "$get">, TradeUrl>>,
	// maps
	Expect<Check<Json<"/maps", "$get">, MapList>>,
	Expect<Check<Json<"/maps/:name", "$get">, MapDetail>>,
	// progression
	Expect<Check<Json<"/progression/dailies", "$get">, DailiesState>>,
	Expect<
		Check<Json<"/progression/dailies/steam-group", "$get">, SteamGroupStatus>
	>,
	Expect<
		Check<Json<"/progression/dailies/:task/claim", "$post">, DailyClaimResponse>
	>,
	Expect<Check<Json<"/progression/quests", "$get">, QuestsResponse>>,
	// social
	Expect<
		Check<Json<"/social/profiles/:steamId/analysis", "$get">, ProfileAnalysis>
	>,
	Expect<
		Check<Json<"/social/profiles/:steamId/activity", "$get">, ProfileActivity>
	>,
	Expect<Check<Json<"/social/levels", "$get">, LevelTags>>,
	Expect<Check<Json<"/social/posts/:id/poll/vote", "$post">, PollView>>,
	Expect<Check<Json<"/social/players", "$get">, PlayerCards>>,
	Expect<Check<Json<"/social/contributors", "$get">, ContributorPlayers>>,
	Expect<Check<Json<"/social/streaks", "$get">, PlayStreaks>>,
	// stats
	Expect<
		Check<Json<"/stats/statistics/disconnects", "$get">, DisconnectClusters>
	>,
	// support
	Expect<Check<Json<"/support/startups/meta", "$get">, StartupMeta>>,
	Expect<Check<Json<"/support/admin/tickets", "$get">, AdminTicketList>>,
	Expect<Check<Json<"/support/admin/topics/:number", "$patch">, TopicState>>,
	Expect<Check<Json<"/support/tickets/:number/topic", "$put">, TopicState>>,
	Expect<Check<Json<"/support/topics", "$get">, TopicList>>,
	Expect<Check<Json<"/support/topics/:number", "$get">, TopicDetail>>,
	// workshop
	Expect<Check<Json<"/workshop/filters", "$get">, WorkshopFilters>>,
	Expect<Check<Json<"/workshop/submissions", "$get">, WorkshopList>>,
	Expect<Check<Json<"/workshop/submissions/:id", "$get">, WorkshopDetail>>,
	Expect<Check<Json<"/workshop/votes", "$get">, VoteBoard>>,
	Expect<Check<Json<"/workshop/votes", "$post">, CreateVoteResult>>,
	Expect<Check<Json<"/workshop/votes/mine", "$get">, MyVotesPage>>,
	Expect<Check<Json<"/workshop/votes/:id", "$get">, VoteDetail>>,
];
