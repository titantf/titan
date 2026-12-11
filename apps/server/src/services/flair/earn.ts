// Earned flair: items given for play, not bought (`source` on the catalogue
// entry, `@hype/contracts/flair-catalog`): hours played on titan servers,
// battle pass level, lifetime numbers (achievements) and contracts finished.
//
// Nothing here trusts the request: the goals come from the catalogue (code)
// and the player's numbers are read from the database for the signed-in
// SteamID64. Earned items are given when the player opens their flair or
// equips the item, and kept for good, like season items. The unique index on
// (steamId, itemId) makes two requests at once end with one row.
import type { FlairProgress } from "@hype/contracts/flair";
import type { FlairItem, FlairSource } from "@hype/contracts/flair-catalog";
import { FLAIR, isEarnedFlairSource } from "@hype/contracts/flair-catalog";
import type { mongoose } from "@hype/db";
import {
	BattlepassProgressModel,
	CampaignModel,
	ContractRunModel,
	FlairUnlockModel,
	ProfileModel,
	ServerPlaytimeModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import { levelProgress } from "../core/level";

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

/** Best level in a battle pass that is running at `now` (0 when none runs). */
async function runningPassLevel(
	userId: mongoose.Types.ObjectId,
	now: Date
): Promise<number> {
	const running = await CampaignModel.find(
		{ enabled: true, endsAt: { $gt: now }, startsAt: { $lte: now } },
		{ _id: 1 }
	).lean<{ _id: mongoose.Types.ObjectId }[]>();
	if (running.length === 0) {
		return 0;
	}
	const best = await BattlepassProgressModel.findOne(
		{ campaignId: { $in: running.map((c) => c._id) }, userId },
		{ level: 1 }
	)
		.sort({ level: -1 })
		.lean<{ level?: number }>();
	return whole(best?.level);
}

/** Projection of the profile fields `flairProgress` needs. */
export const FLAIR_PROFILE_FIELDS = { score: 1, stats: 1, userId: 1 } as const;

/**
 * The player's numbers that earned items are measured against. A caller that
 * has read the profile already (with `FLAIR_PROFILE_FIELDS`) passes it, so
 * `GET /mine` reads the profile once.
 */
export async function flairProgress(
	steamId: string,
	now: Date = new Date(),
	loaded?: ProfileNumbers | null
): Promise<FlairProgress> {
	if (!steamId) {
		return emptyFlairProgress();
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
		return emptyFlairProgress();
	}
	const [battlepassLevel, contracts] = await Promise.all([
		runningPassLevel(profile.userId, now),
		ContractRunModel.countDocuments({
			status: { $in: ["complete", "rewarded"] },
			userId: profile.userId,
		}),
	]);
	const s = profile.stats ?? {};
	return {
		battlepassLevel,
		contracts: whole(contracts),
		playtimeHours: Math.floor(whole(playtime?.total) / SECONDS_PER_HOUR),
		stats: {
			assists: whole(s.assists),
			deaths: whole(s.deaths),
			kills: whole(s.kills),
			level: levelProgress(whole(profile.score)).level,
			questsCompleted: whole(s.questsCompleted),
			roundsWon: whole(s.roundsWon),
		},
	};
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
			// Shop items are bought, season items are contract rewards
			// (./season.ts), birthday hats are given on the birthday and medals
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
	const progress = await flairProgress(steamId, now, profile);
	const due = EARNED_FLAIR.filter(
		(i) => !owned.has(i.id) && meetsGoal(i.source, progress)
	);
	for (const item of due) {
		// biome-ignore lint/performance/noAwaitInLoops: a few small upserts, only on the visit that crosses a goal
		await writeUnlock(steamId, item, now);
	}
	return { given: due.map((i) => i.id), progress };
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
	const progress = await flairProgress(steamId, now);
	if (!meetsGoal(item.source, progress)) {
		return false;
	}
	await writeUnlock(steamId, item, now);
	return true;
}
