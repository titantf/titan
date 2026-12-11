// Season rollover (job `season-rollover`): opens the season of the current
// month and freezes every active season that ended at least FREEZE_GRACE_MS
// ago: final standings (rank, country rank, level) of every player are
// written to `season_standings`, the season badges are granted, then the
// season is marked frozen. Every step is an idempotent upsert, so a run that
// stopped halfway is finished by the next one.
import type { SeasonBadgeKind } from "@hype/contracts/progression";
import type { mongoose } from "@hype/db";
import {
	SeasonBadgeModel,
	SeasonModel,
	SeasonPlayerModel,
	SeasonStandingModel,
} from "@hype/db";
import { levelFromXp, SEASON_LEVEL_MILESTONES } from "@hype/game-contract";

import { clearCache } from "../../stats/cache";
import { ensureSeasons } from "./seasons";

/** XP written just before the end (transactions in flight) lands before the freeze. */
export const FREEZE_GRACE_MS = 10 * 60_000;

/** Placement badges: the best one a player reached (global rank). */
export const PLACEMENT_BADGES: readonly {
	kind: SeasonBadgeKind;
	top: number;
}[] = [
	{ kind: "top1", top: 1 },
	{ kind: "top10", top: 10 },
	{ kind: "top100", top: 100 },
];

/**
 * Level milestone badges (levels 5, 15, 30 and 50, from the curve module),
 * highest first: a player gets the highest one reached.
 */
export const LEVEL_BADGES: readonly { kind: SeasonBadgeKind; level: number }[] =
	[...SEASON_LEVEL_MILESTONES]
		.sort((a, b) => b - a)
		.map((level) => ({ kind: `level${level}` as const, level }));

const BATCH = 500;

/** Badges of one final standing: best placement and highest level milestone. */
export function badgesFor(
	season: number,
	standing: { level: number; rank: number }
): { kind: SeasonBadgeKind; label: string }[] {
	const out: { kind: SeasonBadgeKind; label: string }[] = [];
	const placement = PLACEMENT_BADGES.find((b) => standing.rank <= b.top);
	if (placement) {
		out.push({
			kind: placement.kind,
			label: `Season ${season} top ${placement.top}`,
		});
	}
	const milestone = LEVEL_BADGES.find((b) => standing.level >= b.level);
	if (milestone) {
		out.push({
			kind: milestone.kind,
			label: `Season ${season} level ${milestone.level}`,
		});
	}
	return out;
}

interface PlayerRow {
	_id: mongoose.Types.ObjectId;
	country?: string;
	steamId: string;
	userId: mongoose.Types.ObjectId;
	xp: number;
}

/** Competition ranking over rows sorted by XP (ties share the rank). */
class Ranker {
	private seen = 0;
	private lastXp = Number.NaN;
	private lastRank = 0;

	next(xp: number): number {
		this.seen += 1;
		if (xp !== this.lastXp) {
			this.lastRank = this.seen;
			this.lastXp = xp;
		}
		return this.lastRank;
	}
}

async function flush(
	season: number,
	rows: (PlayerRow & { countryRank: number | null; rank: number })[]
): Promise<number> {
	if (rows.length === 0) {
		return 0;
	}
	await SeasonStandingModel.bulkWrite(
		rows.map((r) => {
			const level = levelFromXp(r.xp);
			return {
				updateOne: {
					filter: { season, userId: r.userId },
					update: {
						$set: {
							level,
							rank: r.rank,
							steamId: r.steamId,
							xp: r.xp,
							...(r.country && r.countryRank
								? { country: r.country, countryRank: r.countryRank }
								: {}),
						},
						...(r.country ? {} : { $unset: { country: 1, countryRank: 1 } }),
					},
					upsert: true,
				},
			};
		}),
		{ ordered: false }
	);
	const badges = rows.flatMap((r) =>
		badgesFor(season, { level: levelFromXp(r.xp), rank: r.rank }).map((b) => ({
			updateOne: {
				filter: { kind: b.kind, season, userId: r.userId },
				update: { $setOnInsert: { label: b.label, steamId: r.steamId } },
				upsert: true,
			},
		}))
	);
	if (badges.length > 0) {
		await SeasonBadgeModel.bulkWrite(badges, { ordered: false });
	}
	return badges.length;
}

export interface FreezeResult {
	badges: number;
	players: number;
	season: number;
}

/** Write the final standings and badges of season `number`, then mark it frozen. */
export async function freezeSeason(
	number: number,
	opts: { now?: Date; signal?: AbortSignal } = {}
): Promise<FreezeResult> {
	const cursor = SeasonPlayerModel.find(
		{ season: number },
		{ country: 1, steamId: 1, userId: 1, xp: 1 }
	)
		.sort([
			["xp", -1],
			["_id", 1],
		])
		.lean()
		.cursor({ batchSize: BATCH });
	const global = new Ranker();
	const byCountry = new Map<string, Ranker>();
	let batch: (PlayerRow & { countryRank: number | null; rank: number })[] = [];
	let players = 0;
	let badges = 0;
	for await (const doc of cursor) {
		opts.signal?.throwIfAborted();
		const row = doc as unknown as PlayerRow;
		const rank = global.next(row.xp);
		let countryRank: number | null = null;
		if (row.country) {
			const ranker = byCountry.get(row.country) ?? new Ranker();
			byCountry.set(row.country, ranker);
			countryRank = ranker.next(row.xp);
		}
		batch.push({ ...row, countryRank, rank });
		players += 1;
		if (batch.length >= BATCH) {
			badges += await flush(number, batch);
			batch = [];
		}
	}
	badges += await flush(number, batch);
	await SeasonModel.updateOne(
		{ number, status: "active" },
		{ $set: { frozenAt: opts.now ?? new Date(), players, status: "frozen" } }
	);
	clearCache("seasons:");
	return { badges, players, season: number };
}

export interface RolloverResult {
	current: number;
	frozen: FreezeResult[];
}

/**
 * Open the season running at `now` (Season 1 = the current month when none
 * exists) and freeze every active season that ended FREEZE_GRACE_MS ago.
 */
export async function runSeasonRollover(
	now: Date,
	opts: { signal?: AbortSignal } = {}
): Promise<RolloverResult> {
	const before = await SeasonModel.countDocuments({});
	const { number } = await ensureSeasons(now);
	const due = await SeasonModel.find(
		{
			endsAt: { $lte: new Date(now.getTime() - FREEZE_GRACE_MS) },
			status: "active",
		},
		{ _id: 0, number: 1 }
	)
		.sort({ number: 1 })
		.lean<{ number: number }[]>();
	const frozen: FreezeResult[] = [];
	for (const s of due) {
		// biome-ignore lint/performance/noAwaitInLoops: seasons freeze in order
		frozen.push(await freezeSeason(s.number, { now, signal: opts.signal }));
	}
	if (before !== (await SeasonModel.countDocuments({}))) {
		clearCache("seasons:");
	}
	return { current: number, frozen };
}
