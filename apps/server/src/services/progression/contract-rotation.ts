// Which jobs are on the board today (#853). The pool holds far more jobs than
// the board shows, so jobs and side contracts take turns: each UTC day the
// ones that waited longest are picked, new ones first, and a job that was on
// the board does not come back while others wait.
//
// These stay on the board as before and take no turn: class contracts, event
// contracts (their holiday decides), contracts of a running season (players
// need them for the season's Flair) and rare ones (`chance` under 100 is
// their own odds).
//
// Machine Attacks jobs (#1482) have a share of the job turns of their own,
// picked at random and never the day before's, so the board always has some. A
// contract for an episode that is out of play is not offered at all.
import { SEASON_FLAIR, seasonOpen } from "@hype/contracts/flair-catalog";
import {
	ContractModel,
	ContractTaskModel,
	GameContractMetaModel,
	type mongoose,
} from "@hype/db";
import { shuffle } from "@hype/db/lib/fair";
import type { LawFilter } from "@hype/game-contract";

import { filterOf, type LawSource } from "../game/challenges-contracts/law";
import { episodeInPlay, isEpisodeRule } from "../servers/map-pools/episodes";

type Id = mongoose.Types.ObjectId;
type TurnCategory = "job" | "side";

/** Contracts of each category that get a turn on one UTC day. */
export const TURNS_PER_DAY: Record<TurnCategory, number> = {
	job: 16,
	side: 8,
};
/** Of the job turns, how many go to Machine Attacks jobs. */
export const MACHINE_ATTACKS_TURNS = 3;

const DAY_MS = 86_400_000;

export interface TurnContract {
	_id: Id;
	chance?: number | null;
	event?: string | null;
	lastOfferedAt?: Date | null;
	season?: string | null;
}

const dayStart = (now: Date) =>
	Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

/**
 * The contracts of one category whose turn it is: those already picked today
 * keep it, the rest of `turns` goes to the ones that waited longest. Pure but
 * for the order of ties, which `mix` decides.
 */
export function pickTurns<T extends Pick<TurnContract, "lastOfferedAt">>(
	waiting: readonly T[],
	turns: number,
	now: Date,
	mix: (items: readonly T[]) => T[] = shuffle
): { fresh: T[]; kept: T[] } {
	const today = dayStart(now);
	const at = (c: T) => c.lastOfferedAt?.getTime() ?? 0;
	const kept = waiting.filter((c) => at(c) >= today);
	const fresh = mix(waiting.filter((c) => at(c) < today))
		.sort((a, b) => at(a) - at(b))
		.slice(0, Math.max(0, turns - kept.length));
	return { fresh, kept };
}

/**
 * Like `pickTurns`, but the rest of `turns` goes to any that were not on the
 * board yesterday. Yesterday's come back only when there are too few others.
 */
export function pickAtRandom<T extends Pick<TurnContract, "lastOfferedAt">>(
	waiting: readonly T[],
	turns: number,
	now: Date,
	mix: (items: readonly T[]) => T[] = shuffle
): { fresh: T[]; kept: T[] } {
	const today = dayStart(now);
	const at = (c: T) => c.lastOfferedAt?.getTime() ?? 0;
	const yesterday = (c: T) => Number(at(c) >= today - DAY_MS);
	const kept = waiting.filter((c) => at(c) >= today);
	const fresh = mix(waiting.filter((c) => at(c) < today))
		.sort((a, b) => yesterday(a) - yesterday(b))
		.slice(0, Math.max(0, turns - kept.length));
	return { fresh, kept };
}

/** Marks contracts as offered now, without touching their `updatedAt`. */
export async function markOffered(ids: readonly Id[], now: Date) {
	if (ids.length > 0) {
		// On the board for the first time: a new contract to players (#1559).
		await ContractModel.updateMany(
			{ _id: { $in: ids }, firstOfferedAt: null, lastOfferedAt: null },
			{ $set: { firstOfferedAt: now } },
			{ timestamps: false }
		);
		await ContractModel.updateMany(
			{ _id: { $in: ids } },
			{ $set: { lastOfferedAt: now } },
			{ timestamps: false }
		);
	}
}

/** The contracts of `contracts` that restock may offer today. */
export async function contractsOfTheDay<T extends TurnContract>(
	contracts: readonly T[],
	now: Date
): Promise<T[]> {
	const running = new Set(
		SEASON_FLAIR.filter((item) => seasonOpen(item, now.getTime())).map(
			(item) => item.season?.id
		)
	);
	const ids = contracts.map((c) => c._id);
	const [metas, templates] = await Promise.all([
		GameContractMetaModel.find(
			{ contractId: { $in: ids } },
			{ category: 1, contractId: 1 }
		).lean(),
		ContractTaskModel.find(
			{ contractId: { $in: ids }, runId: null },
			{ contractId: 1, data: 1, filter: 1 }
		).lean(),
	]);
	const categories = new Map(
		metas.map((m) => [String(m.contractId), m.category ?? "job"])
	);
	const filters = new Map<string, LawFilter[]>();
	for (const task of templates) {
		const id = String(task.contractId);
		const source = { ...(task.data as LawSource | null), filter: task.filter };
		filters.set(id, [...(filters.get(id) ?? []), filterOf(source)]);
	}
	const always: T[] = [];
	const episodes: T[] = [];
	const waiting: Record<TurnCategory, T[]> = { job: [], side: [] };
	for (const contract of contracts) {
		const tasks = filters.get(String(contract._id)) ?? [];
		if (!tasks.every(episodeInPlay)) {
			continue;
		}
		const category = categories.get(String(contract._id)) ?? "job";
		const takesTurns =
			(category === "job" || category === "side") &&
			!contract.event &&
			!(contract.season && running.has(contract.season)) &&
			(contract.chance ?? 100) >= 100 &&
			tasks.length > 0;
		if (takesTurns && category === "job" && tasks.some(isEpisodeRule)) {
			episodes.push(contract);
		} else if (takesTurns) {
			waiting[category].push(contract);
		} else {
			always.push(contract);
		}
	}
	const episode = pickAtRandom(episodes, MACHINE_ATTACKS_TURNS, now);
	const job = pickTurns(
		waiting.job,
		TURNS_PER_DAY.job - episode.kept.length - episode.fresh.length,
		now
	);
	const side = pickTurns(waiting.side, TURNS_PER_DAY.side, now);
	// Marked before the offers are written: a run that stops halfway stocks the
	// same contracts when it is tried again.
	await markOffered(
		[...episode.fresh, ...job.fresh, ...side.fresh].map((c) => c._id),
		now
	);
	return [
		...always,
		...[episode, job, side].flatMap((turn) => [...turn.kept, ...turn.fresh]),
	];
}
