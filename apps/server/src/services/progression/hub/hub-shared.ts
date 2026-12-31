// What several parts of the contracts hub need of one player, read once for the
// whole request (#3182): the board, the runs, the daily and the group contracts
// each asked for it on their own. A read starts when the first part asks. Make
// a new one for every request: nothing here may outlive the answer.
import type { RankRules } from "@hype/contracts/contract-ranks";
import type { mongoose } from "@hype/db";

import { authorFor } from "../../game/challenges-contracts/guild-author";
import { rankRules } from "../../game/challenges-contracts/ranks";
import { SIDE_CONTRACT_AUTHOR } from "../../game/challenges-contracts/side-contracts-data";
import {
	activeCampaign,
	type BattlepassStatus,
	battlepassStatus,
} from "../../game/quests-law/battlepass";
import { type GuildPick, guildPicksOf } from "../../guilds/guild-picks";

export interface HubShared {
	/** The player's side-contract author: their own guild (#980). */
	guildAuthor: () => Promise<string>;
	/** The running battle pass, and how far the player is in it. */
	pass: () => Promise<BattlepassStatus>;
	/** What the player's guild picked this week (#797). */
	picks: () => Promise<GuildPick[]>;
	/** The ladder of the class contracts. */
	rules: () => Promise<RankRules>;
}

/** `read`, made when it is first asked for and never again. */
function once<T>(read: () => Promise<T>): () => Promise<T> {
	let reading: Promise<T> | undefined;
	return () => {
		reading ??= read();
		return reading;
	};
}

/** The pass as a visitor sees it: at its start. */
export const visitorPass = async (now: Date): Promise<BattlepassStatus> => ({
	campaign: await activeCampaign(now),
	level: 0,
	xp: 0,
});

/** `userId` null: a visitor. */
export const hubShared = (
	userId: mongoose.Types.ObjectId | null,
	now: Date
): HubShared => ({
	guildAuthor: once(() => authorFor(SIDE_CONTRACT_AUTHOR, userId)),
	pass: once(() => (userId ? battlepassStatus(userId, now) : visitorPass(now))),
	picks: once(async () => (userId ? await guildPicksOf(userId, now) : [])),
	rules: once(() => rankRules()),
});
