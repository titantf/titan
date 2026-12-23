// Medals the moment they are earned (#226): every collection a medal rule
// reads (services/medals/progress.ts, items.ts) has a route here, and a row
// that can earn a medal syncs its player's medal items in the background
// (services/medals/sync-soon.ts). Career and season levels come from the XP
// code itself: those rows change all the time, a medal's mark is crossed
// rarely. A sign-in and a server join sync too, which covers the years with
// Titan and players who were away.
import {
	AccountModel,
	AdventClaimModel,
	BattlepassProgressModel,
	CollectionSlotModel,
	ContractRunModel,
	DonationModel,
	GamePresenceModel,
	ItemHistoryModel,
	mongoose,
	ProfileModel,
	RebirthModel,
	SeasonBadgeModel,
	SeasonRewardModel,
	SecretSantaEntryModel,
	SecretSantaParcelModel,
	SessionModel,
	StoreItemModel,
	TradeBotDonationModel,
	UserChallengeModel,
} from "@hype/db";

import type { ChangeEvent } from "../../lib/change-stream";
import { CARD_SERIES, legacyIdFilter } from "../../services/inventory/catalog";
import { medalSyncOn, syncMedalsSoon } from "../../services/medals/sync-soon";
import type { StreamRoute } from "./watcher";

interface MedalSource extends Pick<StreamRoute, "fields" | "match"> {
	model: { collection: { collectionName: string } };
	/** Inserts only when absent. */
	operations?: StreamRoute["operations"];
	/** The row's fields that name the player by Steam id… */
	steamIds?: readonly string[];
	/** …or by user id. `userId` when neither is given. */
	userIds?: readonly string[];
	/** Rows that count, read as they are now. */
	where?: Record<string, unknown>;
}

const CHANGED = ["insert", "update"] as const;

const SOURCES: readonly MedalSource[] = [
	// Donor
	{ model: DonationModel },
	{
		fields: ["state"],
		model: TradeBotDonationModel,
		operations: CHANGED,
		steamIds: ["steamId"],
		where: { state: "received" },
	},
	// Advent calendar and Secret Santa
	{ model: AdventClaimModel },
	{ model: SecretSantaEntryModel },
	{
		fields: ["state"],
		model: SecretSantaParcelModel,
		operations: CHANGED,
		userIds: ["santaId", "recipientId"],
		where: { state: "opened" },
	},
	// Challenges and contracts
	{
		fields: ["status"],
		match: { "updateDescription.updatedFields.status": "completed" },
		model: UserChallengeModel,
		operations: ["update"],
	},
	{
		fields: ["completedAt"],
		model: ContractRunModel,
		operations: CHANGED,
		where: { completedAt: { $ne: null } },
	},
	// Battle pass, season ends, rebirths and the collection book
	{
		fields: ["level"],
		model: BattlepassProgressModel,
		operations: CHANGED,
		where: { level: { $gt: 0 } },
	},
	{ model: SeasonBadgeModel },
	{ model: SeasonRewardModel },
	{ model: RebirthModel },
	{ model: CollectionSlotModel },
	// GitHub commits
	{
		fields: ["contributions"],
		model: AccountModel,
		operations: CHANGED,
		where: { providerId: "github" },
	},
	// The first level, years with Titan, and whoever was away
	{ model: ProfileModel },
	{ model: SessionModel },
	{ model: GamePresenceModel, steamIds: ["steamId"] },
];

/** The user ids of the players the changed rows name, once each. */
async function playersOf(
	source: MedalSource,
	changes: readonly ChangeEvent[]
): Promise<Set<string>> {
	const ids = changes.map((change) => change.documentKey?._id);
	const steam = source.steamIds ?? [];
	const users = source.userIds ?? (source.steamIds ? [] : ["userId"]);
	const rows = await mongoose.connection
		.collection(source.model.collection.collectionName)
		.find(
			{ $and: [{ _id: { $in: ids as never[] } }, source.where ?? {}] },
			{
				projection: Object.fromEntries([...steam, ...users].map((f) => [f, 1])),
			}
		)
		.toArray();
	const values = (fields: readonly string[]): string[] =>
		rows.flatMap((row) =>
			fields.flatMap((field) => (row[field] ? [String(row[field])] : []))
		);
	const players = new Set(values(users));
	const steamIds = [...new Set(values(steam))];
	if (steamIds.length > 0) {
		const profiles = await ProfileModel.find(
			{ steamId: { $in: steamIds } },
			{ userId: 1 }
		).lean<{ userId?: mongoose.Types.ObjectId | null }[]>();
		for (const { userId } of profiles) {
			if (userId) {
				players.add(String(userId));
			}
		}
	}
	return players;
}

function medalRoute(source: MedalSource): StreamRoute {
	const collection = source.model.collection.collectionName;
	return {
		collection,
		...(source.fields ? { fields: source.fields } : {}),
		...(source.match ? { match: source.match } : {}),
		name: `medals:${collection}`,
		onChanges: async (changes) => {
			for (const userId of await playersOf(source, changes)) {
				syncMedalsSoon(userId);
			}
		},
		operations: source.operations ?? ["insert"],
	};
}

/**
 * The medal routes of the job stream; none while the medal sync is off. A
 * trading card that comes to a player can finish a card level, whichever way
 * it came: the item history has a row for each.
 */
export async function medalRoutes(): Promise<StreamRoute[]> {
	if (!medalSyncOn()) {
		return [];
	}
	const cards = await StoreItemModel.find(
		{ $or: CARD_SERIES.map(({ set }) => legacyIdFilter(set)) },
		{ _id: 1 }
	)
		.sort({ _id: 1 })
		.lean<{ _id: mongoose.Types.ObjectId }[]>();
	const cardSource: MedalSource = {
		match: { "fullDocument.itemId": { $in: cards.map((card) => card._id) } },
		model: ItemHistoryModel,
		userIds: ["holderId"],
	};
	return [...SOURCES, ...(cards.length > 0 ? [cardSource] : [])].map(
		medalRoute
	);
}
