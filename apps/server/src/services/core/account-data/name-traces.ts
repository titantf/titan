// Where a deleted player's name or SteamID stands on something that stays and
// is not theirs, in a place the plans of ./policy.ts do not walk (one
// subdocument, a list of SteamIDs, the payload of a feed post). Each step
// changes only what names this player and gives back how many rows it changed;
// a second run finds nothing left to change.
import {
	GameJackpotRoundModel,
	GameServerModel,
	HuntCardModel,
	HuntModel,
	InventoryItemModel,
	LegendBossModel,
	type mongoose,
	PostModel,
	QuestModel,
	SponsoredMapUploadModel,
	SponsoredPluginUploadModel,
	SponsoredServerModel,
} from "@hype/db";

import {
	forgetGiver,
	forgetHeadVictim,
} from "../../inventory/item-gateway-steam";
import type { Subject } from "./policy";

type Step = (subject: Subject) => Promise<number>;

/** A step that finds its rows by SteamID; an account without one has none. */
const bySteamId =
	(step: (steamId: string) => Promise<number>): Step =>
	async ({ steamId }) =>
		steamId ? await step(steamId) : 0;

/** The Bounty Heads others took of them, and the name in the feed post of each. */
async function clearHeads(steamId: string): Promise<number> {
	const heads = await InventoryItemModel.find(
		{
			// `$type` as in the partial index, so the query can use it.
			"bountyHead.claimEventId": { $type: "string" },
			"bountyHead.victimSteamId": steamId,
		},
		{ _id: 1 }
	).lean<{ _id: mongoose.Types.ObjectId }[]>();
	if (heads.length === 0) {
		return 0;
	}
	const ids = heads.map((head) => String(head._id));
	// The posts first: only the heads say which posts name this player.
	await PostModel.collection.updateMany(
		{ kind: "bounty_head", "payload.things.id": { $in: ids } },
		{ $set: { "payload.things.$[hit].name": "a player" } },
		{ arrayFilters: [{ "hit.id": { $in: ids } }] }
	);
	return await forgetHeadVictim(steamId);
}

/** The hunts they won; the user id stays, it says that the hunt is won. */
async function clearHuntWins({ userId }: Subject): Promise<number> {
	const { modifiedCount } = await HuntModel.collection.updateMany(
		{ "winner.userId": userId },
		{ $set: { "winner.name": "", "winner.steamId": "" } }
	);
	return modifiedCount;
}

/** The hunt cards they found; the user id stays, it says that it is found. */
async function clearHuntCards({ userId }: Subject): Promise<number> {
	const { modifiedCount } = await HuntCardModel.collection.updateMany(
		{ foundBy: userId },
		{ $set: { foundName: null, foundSteamId: null } }
	);
	return modifiedCount;
}

/** The final blow on a Legend; the public page then says "Player". */
async function clearFinalBlows(steamId: string): Promise<number> {
	const { modifiedCount } = await LegendBossModel.collection.updateMany(
		{ "finalBlow.steamId": steamId },
		{ $set: { "finalBlow.steamId": "", "finalBlow.userId": null } }
	);
	return modifiedCount;
}

/** Their name on the jackpot rounds that others were in too. */
async function clearJackpotNames(steamId: string): Promise<number> {
	const { collection } = GameJackpotRoundModel;
	const [names, notices] = await Promise.all([
		collection.updateMany(
			{ "entries.steamId": steamId },
			{ $set: { "entries.$[hit].name": "" } },
			{ arrayFilters: [{ "hit.steamId": steamId }] }
		),
		// A refund notice nobody will read.
		GameJackpotRoundModel.updateMany(
			{ noticeSteamIds: steamId },
			{ $pull: { noticeSteamIds: steamId } },
			{ timestamps: false }
		),
	]);
	return names.modifiedCount + notices.modifiedCount;
}

/** The daily contracts they paid for as a creator: a name and a profile link. */
async function clearQuestSponsor(steamId: string): Promise<number> {
	const { modifiedCount } = await QuestModel.collection.updateMany(
		{ "sponsor.href": `/u/${steamId}` },
		{ $set: { "sponsor.href": "/contracts", "sponsor.name": "a player" } }
	);
	return modifiedCount;
}

/** The maps or plugins they sent in for a sponsored server. */
const clearUploader =
	(
		model: typeof SponsoredMapUploadModel | typeof SponsoredPluginUploadModel
	): Step =>
	async ({ userId }) => {
		const { modifiedCount } = await model.collection.updateMany(
			{ "uploader.id": String(userId) },
			{ $set: { "uploader.name": "Unknown player", "uploader.steamId": "" } }
		);
		return modifiedCount;
	};

/** The sponsored servers of others they run too. */
async function leaveCoAdmin(steamId: string): Promise<number> {
	const { modifiedCount } = await SponsoredServerModel.updateMany(
		{ coAdminSteamIds: steamId },
		{ $pull: { coAdminSteamIds: steamId } },
		{ timestamps: false }
	);
	return modifiedCount;
}

/** The dev servers that let them in. */
async function leaveDevLists(steamId: string): Promise<number> {
	const { modifiedCount } = await GameServerModel.updateMany(
		{ devSteamIds: steamId },
		{ $pull: { devSteamIds: steamId } },
		{ timestamps: false }
	);
	return modifiedCount;
}

/**
 * Feed posts of the site, or of another player, that name one player: the
 * field with the SteamID and what the payload says from then on.
 */
const FEED_NAMES: {
	kinds: string[];
	set: Record<string, unknown>;
	steamId: string;
}[] = [
	{
		kinds: ["legend_defeated", "safe_unlocked"],
		set: { "payload.winnerName": "" },
		steamId: "payload.winnerSteamId",
	},
	{
		// Without `won` a post with no winner reads as "Nobody has won".
		kinds: ["lottery_winner"],
		set: { "payload.winnerName": "", "payload.won": true },
		steamId: "payload.winnerSteamId",
	},
	{
		// The feed leaves out a marriage post with no accepter at all.
		kinds: ["marriage"],
		set: { "payload.accepterName": "Someone" },
		steamId: "payload.accepterSteamId",
	},
	{
		kinds: ["marriage"],
		set: { "payload.proposerName": "" },
		steamId: "payload.proposerSteamId",
	},
	{
		kinds: ["anniversary"],
		set: { "payload.partnerName": "" },
		steamId: "payload.partnerSteamId",
	},
];

async function clearFeedNames(steamId: string): Promise<number> {
	const { collection } = PostModel;
	const results = await Promise.all([
		...FEED_NAMES.map((names) =>
			collection.updateMany(
				{ kind: { $in: names.kinds }, [names.steamId]: steamId },
				{ $set: { ...names.set, [names.steamId]: "" } }
			)
		),
		// The top 3 of a season or a tournament.
		collection.updateMany(
			{
				kind: { $in: ["season_top", "tournament_top"] },
				"payload.top.steamId": steamId,
			},
			{
				$set: {
					"payload.top.$[hit].name": "a player",
					"payload.top.$[hit].steamId": "",
				},
			},
			{ arrayFilters: [{ "hit.steamId": steamId }] }
		),
	]);
	return results.reduce((sum, { modifiedCount }) => sum + modifiedCount, 0);
}

/** Every step, by the collection it changes. */
export const NAME_TRACES: readonly (readonly [string, Step])[] = [
	["bank", ({ userId }) => forgetGiver(userId)],
	["store_inventory", bySteamId(clearHeads)],
	["hunts", clearHuntWins],
	["hunt_cards", clearHuntCards],
	["sponsored_servers", bySteamId(leaveCoAdmin)],
	["game_servers", bySteamId(leaveDevLists)],
	["social_posts", bySteamId(clearFeedNames)],
	["legends_bosses", bySteamId(clearFinalBlows)],
	["game_jackpot_rounds", bySteamId(clearJackpotNames)],
	["quests", bySteamId(clearQuestSponsor)],
	["sponsored_map_uploads", clearUploader(SponsoredMapUploadModel)],
	["sponsored_plugin_uploads", clearUploader(SponsoredPluginUploadModel)],
];
