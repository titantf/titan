// Earned flair: items given for play, not bought (`source` on the catalogue
// entry, `@hype/contracts/flair-catalog`): battle pass level, lifetime numbers
// (achievements) and contracts finished.
//
// Nothing here trusts the request: the goals come from the catalogue (code)
// and the player's numbers are read from the database for the signed-in
// SteamID64. Earned items are given when the player opens their flair or
// equips the item, and kept for good, like season items. The unique index on
// (steamId, itemId) makes two requests at once end with one row. The row then
// becomes a copy in the inventory (#438, ../inventory/site-unlocks.ts).
import type { FlairProgress } from "@hype/contracts/flair";
import {
	FLAIR,
	type FlairItem,
	type FlairSource,
	isEarnedFlairSource,
} from "@hype/contracts/flair-catalog";
import {
	BattlepassProgressModel,
	CampaignModel,
	ContractRunModel,
	FlairUnlockModel,
	type mongoose,
	ProfileModel,
	ServerPlaytimeModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { levelProgress } from "../core/level";
import { workshopContracts } from "../game/challenges-contracts/workshop-runs";
import { contractsCompleted } from "../stats/contracts-done";

const SECONDS_PER_HOUR = 3600;

/** Every item that is earned by a goal, in catalogue order. */
export const EARNED_FLAIR: readonly FlairItem[] = FLAIR.filter((i) =>
	isEarnedFlairSource(i.source)
);

export const emptyFlairProgress = (): FlairProgress => ({
	battlepassLevel: 0,
	contracts: 0,
	playtimeHours: 0,
	stats: {
		assists: 0,
		deaths: 0,
		kills: 0,
		level: 0,
		questsCompleted: 0,
		roundsWon: 0,
	},
});

const whole = (n: unknown): number =>
	typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;

/** Profile fields the goals are measured on (see `FLAIR_PROFILE_FIELDS`). */
export interface ProfileNumbers {
	score?: number;
	stats?: Partial<
		Record<
			"assists" | "deaths" | "kills" | "questsCompleted" | "roundsWon",
			number
		>
	>;
	userId?: mongoose.Types.ObjectId;
}

/** The player's best level in one of these passes. */
async function bestLevelIn(
	userId: mongoose.Types.ObjectId,
	passes: { _id: mongoose.Types.ObjectId }[]
): Promise<number> {
	if (passes.length === 0) {
		return 0;
	}
	const best = await BattlepassProgressModel.findOne(
		{ campaignId: { $in: passes.map((c) => c._id) }, userId },
		{ level: 1 }
	)
		.sort({ level: -1 })
		.lean<{ level?: number }>();
	return whole(best?.level);
}

/** Best level in a battle pass that is running at `now` (0 when none runs). */
export async function runningPassLevel(
	userId: mongoose.Types.ObjectId,
	now: Date
): Promise<number> {
	const running = await CampaignModel.find(
		{ enabled: true, endsAt: { $gt: now }, startsAt: { $lte: now } },
		{ _id: 1 }
	).lean<{ _id: mongoose.Types.ObjectId }[]>();
	return await bestLevelIn(userId, running);
}

/**
 * Best level in a season's own pass that has started, also after it ended: a
 * look earned in a season stays due until the player comes for it (#3963).
 */
async function seasonPassLevel(
	userId: mongoose.Types.ObjectId,
	now: Date
): Promise<number> {
	const seasons = await CampaignModel.find(
		{ seasonNumber: { $gte: 1 }, startsAt: { $lte: now } },
		{ _id: 1 }
	).lean<{ _id: mongoose.Types.ObjectId }[]>();
	return await bestLevelIn(userId, seasons);
}

/** Projection of the profile fields `flairProgress` needs. */
export const FLAIR_PROFILE_FIELDS = { score: 1, stats: 1, userId: 1 } as const;

interface FlairNumbers {
	/** What the goals are measured on: past season passes count too. */
	goals: FlairProgress;
	/** What the player is shown: the pass that is running. */
	progress: FlairProgress;
}

const noNumbers = (): FlairNumbers => ({
	goals: emptyFlairProgress(),
	progress: emptyFlairProgress(),
});

/** Finished contracts that count for flair: every one but the workshop's. */
async function finishedContracts(
	userId: mongoose.Types.ObjectId
): Promise<number> {
	const rows = await ContractRunModel.aggregate<{
		_id: mongoose.Types.ObjectId;
		n: number;
	}>([
		{ $match: { status: { $in: ["complete", "rewarded"] }, userId } },
		{ $group: { _id: "$contractId", n: { $sum: 1 } } },
	]);
	const workshop = await workshopContracts(rows.map((row) => row._id));
	return rows
		.filter((row) => !workshop.has(String(row._id)))
		.reduce((sum, row) => sum + row.n, 0);
}

async function flairNumbers(
	steamId: string,
	now: Date,
	loaded?: ProfileNumbers | null
): Promise<FlairNumbers> {
	if (!steamId) {
		return noNumbers();
	}
	const [profile, playtime] = await Promise.all([
		loaded === undefined
			? ProfileModel.findOne(
					{ steamId },
					FLAIR_PROFILE_FIELDS
				).lean<ProfileNumbers>()
			: loaded,
		ServerPlaytimeModel.findOne({ steamId }, { total: 1 }).lean<{
			total?: number;
		}>(),
	]);
	if (!profile?.userId) {
		return noNumbers();
	}
	const [battlepassLevel, seasonLevel, contracts] = await Promise.all([
		runningPassLevel(profile.userId, now),
		seasonPassLevel(profile.userId, now),
		finishedContracts(profile.userId),
	]);
	const s = profile.stats ?? {};
	const progress: FlairProgress = {
		battlepassLevel,
		contracts: whole(contracts),
		playtimeHours: Math.floor(whole(playtime?.total) / SECONDS_PER_HOUR),
		stats: {
			assists: whole(s.assists),
			deaths: whole(s.deaths),
			kills: whole(s.kills),
			level: levelProgress(whole(profile.score)).level,
			// Quests are retired (#1331): contracts completed, legacy quests included.
			questsCompleted: contractsCompleted(contracts, s.questsCompleted),
			roundsWon: whole(s.roundsWon),
		},
	};
	return {
		goals: {
			...progress,
			battlepassLevel: Math.max(battlepassLevel, seasonLevel),
		},
		progress,
	};
}

/**
 * The player's numbers as the site shows them. A caller that has read the
 * profile already (with `FLAIR_PROFILE_FIELDS`) passes it, so `GET /mine`
 * reads the profile once.
 */
export async function flairProgress(
	steamId: string,
	now: Date = new Date(),
	loaded?: ProfileNumbers | null
): Promise<FlairProgress> {
	return (await flairNumbers(steamId, now, loaded)).progress;
}

/** True when `progress` meets the goal of an earned source. */
export function meetsGoal(
	source: FlairSource,
	progress: FlairProgress
): boolean {
	switch (source.kind) {
		case "playtime":
			return progress.playtimeHours >= source.hours;
		case "battlepass":
			return progress.battlepassLevel >= source.level;
		case "achievement":
			return progress.stats[source.stat] >= source.goal;
		case "contract":
			return progress.contracts >= source.count;
		default:
			// Shop items are bought, season items are paid by the season's
			// campaign, birthday hats are given on the birthday and medals
			// come from the roster: no goal of theirs is met here.
			return false;
	}
}

/** Write one earned unlock (a second writer at once is not an error). */
async function writeUnlock(
	steamId: string,
	item: FlairItem,
	now: Date
): Promise<void> {
	try {
		await FlairUnlockModel.updateOne(
			{ itemId: item.id, steamId },
			{ $setOnInsert: { createdAt: now, source: item.source.kind } },
			{ upsert: true }
		);
	} catch (error) {
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
	}
}

/**
 * Those of `itemIds` whose row is no copy yet, so the row is what the player
 * owns. A row that became a copy gives nothing again: the player deleted it.
 */
async function ownedByRow(
	steamId: string,
	itemIds: readonly string[]
): Promise<string[]> {
	if (itemIds.length === 0) {
		return [];
	}
	const rows = await FlairUnlockModel.find(
		{ itemId: { $in: [...itemIds] }, itemisedAt: null, steamId },
		{ itemId: 1 }
	).lean<{ itemId: string }[]>();
	return rows.map((row) => row.itemId);
}

/**
 * Give the player every earned item whose goal they meet and do not own yet.
 * `owned` is what they own now (the caller has it already). Returns the
 * progress, so `GET /mine` can show it without reading it twice, and the ids
 * given now. `profile` is the caller's read of the profile, if it has one.
 */
export async function grantEarnedFlair(
	steamId: string,
	owned: ReadonlySet<string>,
	now: Date = new Date(),
	profile?: ProfileNumbers | null
): Promise<{ given: string[]; progress: FlairProgress }> {
	const { goals, progress } = await flairNumbers(steamId, now, profile);
	const due = EARNED_FLAIR.filter(
		(i) => !owned.has(i.id) && meetsGoal(i.source, goals)
	);
	for (const item of due) {
		// biome-ignore lint/performance/noAwaitInLoops: a few small upserts, only on the visit that crosses a goal
		await writeUnlock(steamId, item, now);
	}
	const given = await ownedByRow(
		steamId,
		due.map((i) => i.id)
	);
	return { given, progress };
}

/** Give one earned item if its goal is met (equip path). True when given. */
export async function grantEarnedItem(
	steamId: string,
	item: FlairItem,
	now: Date = new Date()
): Promise<boolean> {
	if (!(steamId && isEarnedFlairSource(item.source))) {
		return false;
	}
	const { goals } = await flairNumbers(steamId, now);
	if (!meetsGoal(item.source, goals)) {
		return false;
	}
	await writeUnlock(steamId, item, now);
	return (await ownedByRow(steamId, [item.id])).length > 0;
}
