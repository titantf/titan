// Season documents: Season 1 opens for the current month when no season
// exists (so it is visible at launch), the next ones are opened as months
// pass (rollover job, or the XP hook when it is the first to see a month).
import type { SeasonDto } from "@hype/contracts/progression";
import type { mongoose, SeasonStatus } from "@hype/db";
import { SeasonModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { ambientSession } from "@hype/db/lib/tx";

import { monthStart, seasonName, seasonNumberAt, seasonWindow } from "./clock";

export type ClientSession = mongoose.ClientSession;

export interface SeasonLean {
	endsAt: Date;
	frozenAt?: Date | null;
	name: string;
	number: number;
	players?: number;
	startsAt: Date;
	status: SeasonStatus;
}

const SEASON_FIELDS = {
	_id: 0,
	endsAt: 1,
	frozenAt: 1,
	name: 1,
	number: 1,
	players: 1,
	startsAt: 1,
	status: 1,
} as const;

const opts = (session?: ClientSession) => (session ? { session } : {});

export function toSeasonDto(s: SeasonLean): SeasonDto {
	return {
		endsAt: s.endsAt.toISOString(),
		frozenAt: s.frozenAt ? s.frozenAt.toISOString() : null,
		name: s.name,
		number: s.number,
		players: s.players ?? 0,
		startsAt: s.startsAt.toISOString(),
		status: s.status,
	};
}

/** Season 1's start, or null before any season exists. */
export async function firstSeasonStart(
	session?: ClientSession
): Promise<Date | null> {
	const first = await SeasonModel.findOne(
		{ number: 1 },
		{ _id: 0, startsAt: 1 },
		opts(session)
	).lean<{ startsAt: Date }>();
	return first?.startsAt ?? null;
}

/** Create season `number` (idempotent: an existing document is kept as is). */
async function openSeason(
	firstStartsAt: Date,
	number: number,
	session?: ClientSession
): Promise<void> {
	const window = seasonWindow(firstStartsAt, number);
	try {
		await SeasonModel.updateOne(
			{ number },
			{
				$setOnInsert: {
					endsAt: window.endsAt,
					name: seasonName(number),
					players: 0,
					startsAt: window.startsAt,
					status: "active",
				},
			},
			{ ...opts(session), upsert: true }
		);
	} catch (error) {
		// A concurrent opener won the race: the season exists, which is all we
		// need. Inside a transaction the error aborted it: let it retry.
		const inTransaction =
			session?.inTransaction() === true || ambientSession() !== null;
		if (!isDuplicateKeyError(error) || inTransaction) {
			throw error;
		}
	}
}

/**
 * Make sure the season running at `now` has its document (and every season
 * before it, so numbers stay contiguous). With no season at all, the current
 * month becomes Season 1. Returns Season 1's start and the number at `now`.
 */
export async function ensureSeasons(
	now: Date,
	session?: ClientSession
): Promise<{ firstStartsAt: Date; number: number }> {
	let firstStartsAt = await firstSeasonStart(session);
	if (!firstStartsAt) {
		await openSeasonOne(now, session);
		firstStartsAt = (await firstSeasonStart(session)) ?? monthStart(now);
	}
	const number = seasonNumberAt(firstStartsAt, now);
	const latest = await SeasonModel.findOne(
		{},
		{ _id: 0, number: 1 },
		opts(session)
	)
		.sort({ number: -1 })
		.lean<{ number: number }>();
	for (let n = (latest?.number ?? 0) + 1; n <= number; n += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: seasons open in order
		await openSeason(firstStartsAt, n, session);
	}
	return { firstStartsAt, number };
}

function openSeasonOne(now: Date, session?: ClientSession): Promise<void> {
	return openSeason(monthStart(now), 1, session);
}

/** The latest season (active, or frozen until the next opens); null before Season 1. */
export async function latestSeason(
	session?: ClientSession
): Promise<SeasonLean | null> {
	return await SeasonModel.findOne({}, SEASON_FIELDS, opts(session))
		.sort({ number: -1 })
		.lean<SeasonLean>();
}

export async function seasonByNumber(
	number: number,
	session?: ClientSession
): Promise<SeasonLean | null> {
	return await SeasonModel.findOne(
		{ number },
		SEASON_FIELDS,
		opts(session)
	).lean<SeasonLean>();
}

/** Every season, newest first (four a year: bounded). */
export async function listSeasons(): Promise<SeasonLean[]> {
	return await SeasonModel.find({}, SEASON_FIELDS)
		.sort({ number: -1 })
		.lean<SeasonLean[]>();
}
