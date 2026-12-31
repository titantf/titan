// What the site shows of tournaments (#108): the one that runs, the next and
// the finished ones, with the viewer's round, and the final placements by
// page. The live order comes from the challenge progress the game servers
// count.
import { roundState } from "@hype/contracts/tournaments";
import type {
	StaffTournament,
	StaffTournaments,
	Tournament,
	TournamentHub,
	TournamentPlaces,
	TournamentRewardTier,
	TournamentRound,
	TournamentStanding,
	TournamentSummary,
	TournamentViewer,
} from "@hype/contracts/tournaments-schemas";
import {
	mongoose,
	TournamentModel,
	TournamentPlayerModel,
	UserChallengeModel,
} from "@hype/db";
import { pageResult, parsePage } from "@hype/db/lib/pagination";

import { rewardViews } from "../challenges/views";
import { taskWords } from "../events/campaign";
import { authorOf, loadAuthors } from "../workshop/common";
import {
	contentVersion,
	currentRoundOf,
	notFound,
	type ObjectId,
	type PlayerDoc,
	type RewardTierDoc,
	type RoundDoc,
	type TournamentDoc,
	tournamentOf,
	windowOf,
} from "./common";
import { inOrder } from "./rank";

type Viewer = string | null;

/** Players in the live order on the page. */
const LEADERS = 10;
/** Read a few more: a player who was taken out is left out after the read. */
const LEADERS_READ = LEADERS * 3;
/** Finished tournaments in the list. */
const PAST = 12;
const PLACES_PER_PAGE = 50;
const STAFF_PER_PAGE = 20;

const isoOf = (at: Date | null | undefined): string | null =>
	at?.toISOString() ?? null;

const roundView = (round: RoundDoc, now: Date): TournamentRound => ({
	advanced: round.advanced ?? null,
	endsAt: round.endsAt.toISOString(),
	entered: round.entered ?? null,
	goal: round.built.goal,
	keep: round.keep,
	name: round.name,
	startsAt: round.startsAt.toISOString(),
	state: roundState(round, now),
	task: taskWords(round.built.data),
});

/** The rewards per place, with their items; one read for many tournaments. */
async function tiersOf(
	tournaments: readonly { rewards: RewardTierDoc[] }[]
): Promise<TournamentRewardTier[][]> {
	const keyed = tournaments.map(({ rewards }) =>
		rewards.map((tier) => ({ key: new mongoose.Types.ObjectId(), tier }))
	);
	const views = await rewardViews(
		keyed.flat().flatMap(({ key, tier }) =>
			tier.items.map(({ itemId, quantity }) => ({
				itemId,
				quantity,
				tierKey: key,
			}))
		),
		"tierKey"
	);
	return keyed.map((tiers) =>
		tiers.map(({ key, tier: { fromPlace, toPlace } }) => ({
			fromPlace,
			items: views.get(String(key)) ?? [],
			toPlace,
		}))
	);
}

/** The best of the round that is on. */
async function leadersOf(
	{ _id, rounds }: TournamentDoc,
	i: number | null,
	viewer: Viewer
): Promise<TournamentStanding[]> {
	const challengeId = i === null ? null : rounds[i]?.challengeId;
	if (i === null || !challengeId) {
		return [];
	}
	const fields = { completedAt: 1, progress: 1, userId: 1 };
	const [done, busy] = await Promise.all([
		UserChallengeModel.find({ challengeId, completedAt: { $ne: null } }, fields)
			.sort({ completedAt: 1 })
			.limit(LEADERS_READ)
			.lean(),
		UserChallengeModel.find(
			{ challengeId, completedAt: null, progress: { $gt: 0 } },
			fields
		)
			.sort({ progress: -1 })
			.limit(LEADERS_READ)
			.lean(),
	]);
	const rows = new Map(
		[...done, ...busy].map((row) => [String(row.userId), row])
	);
	const players = await TournamentPlayerModel.find({
		round: i,
		status: "playing",
		tournamentId: _id,
		userId: { $in: [...rows.values()].map((row) => row.userId) },
	}).lean<PlayerDoc[]>();
	const best = inOrder(
		players.map((player) => {
			const userId = String(player.userId);
			const row = rows.get(userId);
			return {
				completedAt: row?.completedAt ?? null,
				enteredAt: player.enteredAt,
				lastRank:
					player.results.find((result) => result.round === i - 1)?.rank ?? null,
				progress: row?.progress ?? 0,
				userId,
			};
		})
	).slice(0, LEADERS);
	const authors = await loadAuthors(best.map((player) => player.userId));
	return best.map((player, at) => ({
		completedAt: isoOf(player.completedAt),
		mine: player.userId === viewer,
		place: at + 1,
		player: authorOf(authors, player.userId),
		progress: player.progress,
		round: i,
	}));
}

/** Where the viewer stands. */
async function viewerOf(
	{ _id, rounds }: TournamentDoc,
	viewer: Viewer
): Promise<TournamentViewer | null> {
	const player = viewer
		? await TournamentPlayerModel.findOne({
				tournamentId: _id,
				userId: viewer,
			}).lean<PlayerDoc>()
		: null;
	if (!player) {
		return null;
	}
	const { place, results, round, status } = player;
	const counted = results.find((result) => result.round === round);
	const challengeId = rounds[round]?.challengeId;
	const row =
		!counted && challengeId
			? await UserChallengeModel.findOne(
					{ challengeId, userId: player.userId },
					{ completedAt: 1, progress: 1 }
				).lean()
			: counted;
	return {
		completedAt: isoOf(row?.completedAt),
		place: place ?? null,
		progress: row?.progress ?? 0,
		round,
		status,
	};
}

async function tournamentView(
	doc: TournamentDoc,
	viewer: Viewer,
	now: Date
): Promise<Tournament> {
	const currentRound = currentRoundOf(doc);
	const { endsAt, startsAt } = windowOf(doc.rounds);
	const [leaders, me, players, tiers, authors] = await Promise.all([
		leadersOf(doc, currentRound, viewer),
		viewerOf(doc, viewer),
		TournamentPlayerModel.countDocuments({ tournamentId: doc._id }),
		tiersOf([doc]),
		loadAuthors(doc.winnerId ? [doc.winnerId] : []),
	]);
	return {
		currentRound,
		description: doc.description,
		// It ends early when one player is left (#4451).
		endsAt: (doc.endedAt ?? endsAt).toISOString(),
		id: String(doc._id),
		leaders,
		me,
		name: doc.name,
		players,
		rewards: tiers[0] ?? [],
		rewardsPaid: !!doc.rewardsPaidAt,
		rounds: doc.rounds.map((round) => roundView(round, now)),
		startsAt: startsAt.toISOString(),
		status: doc.status,
		winner: doc.winnerId ? authorOf(authors, doc.winnerId) : null,
	};
}

interface Counts {
	paid: number;
	players: number;
	skipped: number;
}

/** Players, rewards given and rewards left out, per tournament. */
async function countsOf(
	ids: readonly ObjectId[]
): Promise<Map<string, Counts>> {
	const rows = await TournamentPlayerModel.aggregate<
		Counts & { _id: ObjectId }
	>([
		{ $match: { tournamentId: { $in: [...ids] } } },
		{
			$group: {
				_id: "$tournamentId",
				paid: { $sum: { $cond: [{ $gt: ["$paidAt", null] }, 1, 0] } },
				players: { $sum: 1 },
				skipped: { $sum: { $cond: [{ $gt: ["$skip", null] }, 1, 0] } },
			},
		},
	]);
	return new Map(rows.map((row) => [String(row._id), row]));
}

/** GET /: the one that runs, the next, the last and the older ones. */
export async function tournamentHub(
	viewer: Viewer,
	now = new Date()
): Promise<TournamentHub> {
	const [running, scheduled, ended] = await Promise.all([
		TournamentModel.findOne({ status: "running" })
			.sort({ "rounds.0.startsAt": -1 })
			.lean<TournamentDoc>(),
		TournamentModel.findOne({ status: "scheduled" })
			.sort({ "rounds.0.startsAt": 1 })
			.lean<TournamentDoc>(),
		TournamentModel.find({ status: "ended" })
			.sort({ endedAt: -1 })
			.limit(PAST)
			.lean<TournamentDoc[]>(),
	]);
	const show = (doc: TournamentDoc | null | undefined) =>
		doc ? tournamentView(doc, viewer, now) : null;
	const [current, next, last, counts, authors] = await Promise.all([
		show(running),
		show(scheduled),
		show(ended[0]),
		countsOf(ended.map((doc) => doc._id)),
		loadAuthors(ended.flatMap((doc) => doc.winnerId ?? [])),
	]);
	return {
		current,
		last,
		next,
		past: ended.map(
			(doc): TournamentSummary => ({
				endedAt: (doc.endedAt ?? windowOf(doc.rounds).endsAt).toISOString(),
				id: String(doc._id),
				name: doc.name,
				players: counts.get(String(doc._id))?.players ?? 0,
				winner: doc.winnerId ? authorOf(authors, doc.winnerId) : null,
			})
		),
	};
}

/** One players may see: a draft and a cancelled one are 404. */
async function shownTournament(id: string): Promise<TournamentDoc> {
	const doc = await tournamentOf(id);
	if (doc.status === "draft" || doc.status === "cancelled") {
		throw notFound();
	}
	return doc;
}

/** GET /:id. */
export const tournamentDetail = async (
	id: string,
	viewer: Viewer,
	now = new Date()
): Promise<Tournament> =>
	tournamentView(await shownTournament(id), viewer, now);

/** GET /:id/places: the final placements so far, best first. */
export async function tournamentPlaces(
	id: string,
	page: number,
	viewer: Viewer
): Promise<TournamentPlaces> {
	const { _id } = await shownTournament(id);
	const params = parsePage(
		{ limit: PLACES_PER_PAGE, page },
		{ maxLimit: PLACES_PER_PAGE }
	);
	const filter = { place: { $gte: 1 }, tournamentId: _id };
	const [players, total] = await Promise.all([
		TournamentPlayerModel.find(filter)
			.sort({ place: 1, _id: 1 })
			.skip(params.skip)
			.limit(params.limit)
			.lean<PlayerDoc[]>(),
		TournamentPlayerModel.countDocuments(filter),
	]);
	const authors = await loadAuthors(players.map((player) => player.userId));
	const { limit, ...result } = pageResult(
		players.map(({ place, results, round, userId }): TournamentStanding => {
			const last = results.at(-1);
			return {
				completedAt: isoOf(last?.completedAt),
				mine: String(userId) === viewer,
				place: place ?? 0,
				player: authorOf(authors, userId),
				progress: last?.progress ?? 0,
				round,
			};
		}),
		total,
		params
	);
	return { ...result, perPage: limit };
}

async function staffViews(
	docs: readonly TournamentDoc[],
	now: Date
): Promise<StaffTournament[]> {
	const [tiers, counts, authors] = await Promise.all([
		tiersOf(docs),
		countsOf(docs.map((doc) => doc._id)),
		loadAuthors(docs.flatMap((doc) => doc.winnerId ?? [])),
	]);
	return docs.map((doc, at) => {
		const count = counts.get(String(doc._id));
		return {
			description: doc.description,
			id: String(doc._id),
			name: doc.name,
			paid: count?.paid ?? 0,
			players: count?.players ?? 0,
			rewards: tiers[at] ?? [],
			rewardsPaid: !!doc.rewardsPaidAt,
			rounds: doc.rounds.map((round) => ({
				...roundView(round, now),
				input: round.task,
			})),
			skipped: count?.skipped ?? 0,
			status: doc.status,
			version: contentVersion(doc),
			winner: doc.winnerId ? authorOf(authors, doc.winnerId) : null,
		};
	});
}

/** GET /admin: every tournament, newest first. */
export async function staffTournaments(
	page: number,
	now = new Date()
): Promise<StaffTournaments> {
	const params = parsePage(
		{ limit: STAFF_PER_PAGE, page },
		{ maxLimit: STAFF_PER_PAGE }
	);
	const [docs, total] = await Promise.all([
		TournamentModel.find()
			.sort({ createdAt: -1, _id: -1 })
			.skip(params.skip)
			.limit(params.limit)
			.lean<TournamentDoc[]>(),
		TournamentModel.countDocuments(),
	]);
	const { limit, ...result } = pageResult(
		await staffViews(docs, now),
		total,
		params
	);
	return { ...result, perPage: limit };
}

/** One tournament as the staff list has it. */
export async function staffTournament(
	id: string,
	now = new Date()
): Promise<StaffTournament> {
	const [view] = await staffViews([await tournamentOf(id)], now);
	if (!view) {
		throw notFound();
	}
	return view;
}
