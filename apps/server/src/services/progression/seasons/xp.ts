// The season XP hook. Every place that adds profile XP (`Profile.score`) calls
// `addSeasonXp` with the same whole XP, after boosts, in the same transaction:
// - the game reward kernel (`services/game/core/rewards.ts` grantXp), which
//   every game XP source goes through (xp counters, playtime, loot, quests,
//   missions, contracts and challenges, seasonal boss, EXP packs used in game);
// - EXP packs used on the website (`services/inventory/use.ts`);
// - the collection book (`services/inventory/collection.ts`).
// Season XP is only a number: it never credits a wallet and never runs the
// profile level-up rewards. Battle pass XP is its own track and is not added.
import { mongoose, ProfileModel, SeasonPlayerModel } from "@hype/db";

import { countryCode } from "../../stats/countries";
import {
	monthIndex,
	monthStartOfIndex,
	seasonNumberAt,
	seasonWindow,
} from "./clock";
import type { ClientSession } from "./seasons";
import { ensureSeasons, latestSeason } from "./seasons";

export interface SeasonXpInput {
	/**
	 * Raw `Profile.country` (legacy name or ISO2). `undefined`: read from the
	 * profile. Stored as the ISO2 code the country leaderboard uses.
	 */
	country?: string | null;
	/** When the XP was earned (decides the season). */
	now: Date;
	session?: ClientSession;
	steamId: string;
	userId: mongoose.Types.ObjectId | string;
	/** Whole XP, exactly what was added to the profile score. */
	xp: number;
}

export interface SeasonXpResult {
	endsAt: Date;
	number: number;
	/** The player's season XP after this grant. */
	xp: number;
}

const opts = (session?: ClientSession) => (session ? { session } : {});

/** Season number and end at `now`, opening it when this is its first XP. */
async function seasonAt(
	now: Date,
	session?: ClientSession
): Promise<{ endsAt: Date; number: number }> {
	const latest = await latestSeason(session);
	if (latest) {
		// Seasons are contiguous months: Season 1's start follows from any season.
		const firstStartsAt = monthStartOfIndex(
			monthIndex(latest.startsAt) - (latest.number - 1)
		);
		const number = seasonNumberAt(firstStartsAt, now);
		if (number <= latest.number) {
			return { endsAt: seasonWindow(firstStartsAt, number).endsAt, number };
		}
	}
	const { firstStartsAt, number } = await ensureSeasons(now, session);
	return { endsAt: seasonWindow(firstStartsAt, number).endsAt, number };
}

/** Add `xp` to the player's XP of the season running at `now`. */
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
			$inc: { xp: input.xp },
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
	return {
		endsAt: season.endsAt,
		number: season.number,
		xp: after?.xp ?? input.xp,
	};
}
