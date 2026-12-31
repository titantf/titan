// The season XP hook. Every place that adds profile XP (`Profile.score`) calls
// `addSeasonXp` in the same transaction, with the same XP after boosts but
// without the rebirth boost (#675), which is for career XP only:
// - the game reward kernel (`services/game/core/rewards.ts` grantXp), which
//   every game XP source goes through (xp counters, playtime, loot, quests,
//   missions, contracts and challenges, seasonal boss, EXP packs used in game);
// - EXP packs used on the website (`services/inventory/use.ts`);
// - the collection book (`services/inventory/collection.ts`).
// Season XP is only a number: it never credits a wallet and never runs the
// profile level-up rewards. Battle pass XP is its own track and is not added.
import { seasonMedalReached } from "@hype/contracts/medal-items";
import {
	mongoose,
	ProfileModel,
	SEASON_STAT_KEYS,
	SeasonPlayerModel,
	type SeasonStatKey,
} from "@hype/db";
import { levelFromXp } from "@hype/game-contract";

import { syncMedalsSoon } from "../../medals/sync-soon";
import { countryCode } from "../../stats/countries";
import {
	type ClientSession,
	ensureSeasons,
	latestSeason,
	seasonAtTime,
} from "./seasons";

/**
 * How late XP may arrive and still count for the season it was earned in: half
 * of the wait before the final standings are fixed (`FREEZE_GRACE_MS`).
 */
export const LATE_XP_MS = 5 * 60_000;

/**
 * The time that decides the season of XP a game server sent: when it was
 * earned, or when it arrived if that is more than `LATE_XP_MS` later.
 */
export const seasonXpTime = (earnedAt: Date, receivedAt: Date): Date => {
	const late = receivedAt.getTime() - earnedAt.getTime();
	return late > 0 && late <= LATE_XP_MS ? earnedAt : receivedAt;
};

export interface SeasonXpInput {
	/**
	 * Raw `Profile.country` (legacy name or ISO2). `undefined`: read from the
	 * profile. Stored as the ISO2 code the country leaderboard uses.
	 */
	country?: string | null;
	/** When the XP was earned (decides the season). */
	now: Date;
	session?: ClientSession;
	/** Stats of the same season to save in the same write (`addSeasonStats`). */
	stats?: SeasonStatsInput["inc"];
	steamId: string;
	userId: mongoose.Types.ObjectId | string;
	/** Whole XP, what was added to the profile score before the rebirth boost. */
	xp: number;
}

export interface SeasonXpResult {
	endsAt: Date;
	number: number;
	/** The player's season XP after this grant. */
	xp: number;
}

const opts = (session?: ClientSession) => (session ? { session } : {});

/**
 * The season each open transaction read (#4611). One game report adds XP, stats
 * and play time to the same season, and its transaction reads the same row
 * every time, so once is enough.
 */
const seasonsRead = new WeakMap<
	object,
	{ endsAt: Date; number: number; startsAt: Date }
>();

/**
 * The open transaction of a session, null without one. The driver makes a new
 * object for every try, so a repeated transaction reads its season again.
 */
function openTransaction(session?: ClientSession): object | null {
	if (!(session && "transaction" in session && session.inTransaction())) {
		return null;
	}
	const { transaction } = session;
	return typeof transaction === "object" ? transaction : null;
}

/** Season number and end at `now`, opening it when this is its first XP. */
async function seasonAt(
	now: Date,
	session?: ClientSession
): Promise<{ endsAt: Date; number: number }> {
	const transaction = openTransaction(session);
	const known = transaction ? seasonsRead.get(transaction) : undefined;
	if (known && now >= known.startsAt && now < known.endsAt) {
		return { endsAt: known.endsAt, number: known.number };
	}
	const latest = await latestSeason(session);
	if (latest && now < latest.endsAt) {
		// The hot path: XP of the latest season, read from its own (stored) end.
		if (now >= latest.startsAt) {
			if (transaction) {
				seasonsRead.set(transaction, latest);
			}
			return { endsAt: latest.endsAt, number: latest.number };
		}
		const earlier = await seasonAtTime(now, session);
		return earlier
			? { endsAt: earlier.endsAt, number: earlier.number }
			: { endsAt: latest.startsAt, number: 0 };
	}
	const { number, season } = await ensureSeasons(now, session);
	return { endsAt: season?.endsAt ?? now, number };
}

/** Whether an amount of a stat is added: whole and positive. */
export const countsForSeason = (value: number | undefined): value is number =>
	value !== undefined && Number.isSafeInteger(value) && value > 0;

/** The `$inc` of the stats that count, by path. */
function statsInc(stats: SeasonStatsInput["inc"]): Record<string, number> {
	const inc: Record<string, number> = {};
	for (const key of SEASON_STAT_KEYS) {
		const value = stats[key];
		if (countsForSeason(value)) {
			inc[`stats.${key}`] = value;
		}
	}
	return inc;
}

/**
 * Add `xp` to the player's XP of the season running at `now`, and `stats` in
 * the same write. Null when nothing was added, the stats included.
 */
export async function addSeasonXp(
	input: SeasonXpInput
): Promise<SeasonXpResult | null> {
	if (!(Number.isSafeInteger(input.xp) && input.xp > 0)) {
		return null;
	}
	const { session } = input;
	const season = await seasonAt(input.now, session);
	if (season.number < 1) {
		return null;
	}
	const userId = new mongoose.Types.ObjectId(String(input.userId));
	let rawCountry = input.country;
	if (rawCountry === undefined) {
		const profile = await ProfileModel.findOne(
			{ userId },
			{ _id: 0, country: 1 },
			opts(session)
		).lean<{ country?: string }>();
		rawCountry = profile?.country ?? null;
	}
	const country = countryCode(rawCountry);
	const after = await SeasonPlayerModel.findOneAndUpdate(
		{ season: season.number, userId },
		{
			$inc: { ...statsInc(input.stats ?? {}), xp: input.xp },
			$set: { steamId: input.steamId, ...(country ? { country } : {}) },
			...(country ? {} : { $unset: { country: 1 } }),
		},
		{
			...opts(session),
			projection: { xp: 1 },
			returnDocument: "after",
			upsert: true,
		}
	).lean<{ xp: number }>();
	const xp = after?.xp ?? input.xp;
	// A player without season XP has no season level yet.
	const before = xp > input.xp ? levelFromXp(xp - input.xp) : 0;
	if (seasonMedalReached(before, levelFromXp(xp))) {
		syncMedalsSoon(userId, session);
	}
	return {
		endsAt: season.endsAt,
		number: season.number,
		xp,
	};
}

export interface SeasonStatsInput {
	/** Whole positive amounts per stat key (others are skipped). */
	inc: Partial<Record<SeasonStatKey, number>>;
	/** When the stats were earned (decides the season). */
	now: Date;
	session?: ClientSession;
	steamId: string;
	userId: mongoose.Types.ObjectId | string;
}

/**
 * Add game stats to the player's stats of the season running at `now` (#472),
 * in the caller's transaction. A row made here has no XP yet: the XP board
 * and the freeze skip it until the first XP grant (which also sets the country).
 * Returns the season number, or null when nothing was added.
 */
export async function addSeasonStats(
	input: SeasonStatsInput
): Promise<number | null> {
	const inc = statsInc(input.inc);
	if (Object.keys(inc).length === 0) {
		return null;
	}
	const { session } = input;
	const season = await seasonAt(input.now, session);
	if (season.number < 1) {
		return null;
	}
	const userId = new mongoose.Types.ObjectId(String(input.userId));
	await SeasonPlayerModel.updateOne(
		{ season: season.number, userId },
		{ $inc: inc, $set: { steamId: input.steamId } },
		{ ...opts(session), upsert: true }
	);
	return season.number;
}
