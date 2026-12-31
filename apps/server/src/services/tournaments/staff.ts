// The staff side of tournaments (#108): set one up, change it, start it,
// cancel it. Nothing runs until staff start one. A round that opened stays as
// its players got it. Every change is in the staff log, written in the
// change's own transaction.
import { DomainError } from "@hype/contracts/errors";
import type { PlayerContractTaskInput } from "@hype/contracts/player-contracts";
import {
	TOURNAMENT_ERROR_CODES as CODES,
	placesWords,
	scheduleProblem,
	TOURNAMENT_GRACE_MS,
} from "@hype/contracts/tournaments";
import type { TournamentValues } from "@hype/contracts/tournaments-schemas";
import { ChallengeSetModel, mongoose, TournamentModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { changedMeanwhile } from "../../lib/edit-version";
import { logStaffAction, type StaffActor } from "../admin/logs";
import {
	assertRewardPlaces,
	describeRewards,
} from "../challenges/factory-rewards";
import { refreshPlayers } from "../events/campaign-dates";
import { type BuiltTask, buildTasks } from "../player-contracts/law";
import {
	contentVersion,
	type RoundDoc,
	type Session,
	type TournamentDoc,
	tournamentOf,
	windowOf,
} from "./common";

/** `isRoot`: may give more of an item, and the items only root may give. */
export type TournamentStaff = StaffActor & { isRoot: boolean };

const HOUR_MS = 3_600_000;

const fail = (code: string, message: string) =>
	new DomainError(409, code, message);

const day = (at: Date) => at.toISOString().slice(0, 16).replace("T", " ");

const scheduleWords = (rounds: readonly { endsAt: Date; startsAt: Date }[]) => {
	const { endsAt, startsAt } = windowOf(rounds);
	return `${rounds.length} rounds, ${day(startsAt)} to ${day(endsAt)} UTC`;
};

type RoundValues = TournamentValues["rounds"][number];

/** The task of a round as the game counts it, checked against its length. */
async function buildRound({
	endsAt,
	name,
	startsAt,
	task,
}: RoundValues): Promise<BuiltTask> {
	const [built] = await buildTasks(
		// Everyone plays on their own server, so a round is never tied to one.
		[{ ...task, servers: undefined }],
		(endsAt.getTime() - startsAt.getTime()) / HOUR_MS,
		`${name}, task`
	);
	if (!built) {
		throw new Error("no task was built");
	}
	return built;
}

/** Without the keys that hold nothing, which the database would keep as null. */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const roundDoc = (
	{ endsAt, keep, name, startsAt, task }: RoundValues,
	built: BuiltTask,
	last: boolean
): RoundDoc => ({
	advanced: null,
	built: { ...built, data: plain(built.data), filter: plain(built.filter) },
	challengeId: null,
	challengeSetId: null,
	checkedAt: null,
	cutAt: null,
	endsAt,
	entered: null,
	keep: last ? 1 : keep,
	name,
	openedAt: null,
	startsAt,
	task: plain<PlayerContractTaskInput>({ ...task, servers: undefined }),
});

/** Rewards as they are stored, and in words for the log. */
async function prepareRewards(
	{ isRoot }: TournamentStaff,
	rewards: TournamentValues["rewards"]
) {
	const lines = await assertRewardPlaces(
		rewards.map((tier) => tier.items),
		{ isRoot }
	);
	const names = new Map(lines.map((l) => [l.itemId, l.name]));
	return {
		stored: rewards.map(({ fromPlace, items, toPlace }) => ({
			fromPlace,
			items: items.map(({ itemId, quantity }) => ({
				itemId: new mongoose.Types.ObjectId(itemId),
				quantity,
			})),
			toPlace,
		})),
		words:
			rewards
				.map(
					(tier) =>
						`${placesWords(tier)}: ${describeRewards(
							tier.items.map((item) => ({
								...item,
								name: names.get(item.itemId) ?? item.itemId,
							}))
						)}`
				)
				.join("; ") || "no rewards",
	};
}

/**
 * Take the calendar: two changes at the same moment meet here, so one of them
 * runs again and sees the other. Then no other tournament may be on in the
 * same time, with the minutes a round needs to be counted.
 */
async function assertFree(
	id: mongoose.Types.ObjectId,
	rounds: readonly { endsAt: Date; startsAt: Date }[],
	session: Session
): Promise<void> {
	const live = { status: { $in: ["scheduled" as const, "running" as const] } };
	await TournamentModel.updateMany(
		{ $or: [{ _id: id }, live] },
		{ $inc: { revision: 1 } },
		{ session }
	);
	const others = await TournamentModel.find(
		{ ...live, _id: { $ne: id } },
		{ name: 1, rounds: 1 },
		{ session }
	).lean<Pick<TournamentDoc, "_id" | "name" | "rounds">[]>();
	const mine = windowOf(rounds);
	const clash = others.find((other) => {
		const window = windowOf(other.rounds);
		return (
			mine.startsAt.getTime() < window.endsAt.getTime() + TOURNAMENT_GRACE_MS &&
			window.startsAt.getTime() < mine.endsAt.getTime() + TOURNAMENT_GRACE_MS
		);
	});
	if (clash) {
		throw fail(
			CODES.overlap,
			`"${clash.name}" runs at the same time. Leave at least 10 minutes between two tournaments.`
		);
	}
}

/** POST /admin: a draft. Answers its id. */
export async function createTournament(
	actor: TournamentStaff,
	values: TournamentValues
): Promise<string> {
	const [built, rewards] = await Promise.all([
		Promise.all(values.rounds.map(buildRound)),
		prepareRewards(actor, values.rewards),
	]);
	const rounds = values.rounds.map((round, i) =>
		roundDoc(round, built[i] as BuiltTask, i === values.rounds.length - 1)
	);
	return await withTransaction(async (session) => {
		const doc = new TournamentModel({
			createdById: actor.id,
			description: values.description,
			name: values.name,
			rewards: rewards.stored,
			rounds,
		});
		await doc.save({ session });
		await logStaffAction(
			actor,
			`set up the tournament "${values.name}" (${scheduleWords(rounds)}; ${rewards.words})`,
			{ session }
		);
		return String(doc._id);
	});
}

const openedCount = (rounds: readonly RoundDoc[]) =>
	rounds.filter((round) => round.openedAt).length;

/**
 * The rounds after a change: those that opened as they are stored, the others
 * as the form has them.
 */
function mergeRounds(
	doc: TournamentDoc,
	values: TournamentValues,
	built: ReadonlyMap<number, BuiltTask>,
	now: Date
): RoundDoc[] {
	const opened = openedCount(doc.rounds);
	const waits = doc.status === "running" && doc.rounds.length > opened;
	if (
		values.rounds.length < opened ||
		(waits && values.rounds.length === opened)
	) {
		throw fail(
			CODES.roundOpened,
			"A tournament that runs needs a round after the ones that opened."
		);
	}
	if (doc.rounds.length === opened && values.rounds.length > opened) {
		throw fail(
			CODES.roundOpened,
			"The final has opened, so no round can be added."
		);
	}
	const rounds = values.rounds.map((round, i) => {
		const stored = i < opened ? doc.rounds[i] : undefined;
		return (
			stored ??
			roundDoc(round, built.get(i) as BuiltTask, i === values.rounds.length - 1)
		);
	});
	const problem = scheduleProblem(rounds);
	if (problem) {
		throw new DomainError(400, "INVALID_BODY", problem);
	}
	if (
		doc.status === "running" &&
		rounds.some((r, i) => i >= opened && r.endsAt <= now)
	) {
		throw fail(
			CODES.started,
			"The end of a round that did not open yet has passed."
		);
	}
	return rounds;
}

const assertStartsLater = (rounds: readonly RoundDoc[], now: Date) => {
	if (windowOf(rounds).startsAt <= now) {
		throw fail(
			CODES.started,
			"The first round must start in the future. Move the dates, then try again."
		);
	}
};

/**
 * PUT /admin/:id: change one that is not over; with a `version`, only while
 * nobody changed it since.
 */
export async function updateTournament(
	actor: TournamentStaff,
	id: string,
	values: TournamentValues,
	now = new Date()
): Promise<void> {
	const before = await tournamentOf(id);
	const opened = openedCount(before.rounds);
	const [built, rewards] = await Promise.all([
		Promise.all(
			values.rounds
				.slice(opened)
				.map(async (round, i) => [opened + i, await buildRound(round)] as const)
		),
		prepareRewards(actor, values.rewards),
	]);
	await withTransaction(async (session) => {
		const doc = await tournamentOf(id, session);
		if (doc.status === "ended" || doc.status === "cancelled") {
			throw fail(CODES.notNow, "This tournament is over. It stays as it is.");
		}
		if (
			values.version !== undefined &&
			values.version !== contentVersion(doc)
		) {
			throw changedMeanwhile("tournament");
		}
		const rounds = mergeRounds(doc, values, new Map(built), now);
		if (doc.status === "scheduled") {
			assertStartsLater(rounds, now);
		}
		if (doc.status !== "draft") {
			await assertFree(doc._id, rounds, session);
		}
		await TournamentModel.updateOne(
			{ _id: doc._id },
			{
				$set: {
					description: values.description,
					name: values.name,
					rewards: rewards.stored,
					rounds,
				},
			},
			{ session }
		);
		await logStaffAction(
			actor,
			`changed the tournament "${values.name}" (${scheduleWords(rounds)}; ${rewards.words})`,
			{ session }
		);
	});
}

/** POST /admin/:id/start: it is on the calendar and starts at its date. */
export const startTournament = (
	actor: StaffActor,
	id: string,
	now = new Date()
): Promise<void> =>
	withTransaction(async (session) => {
		const doc = await tournamentOf(id, session);
		if (doc.status !== "draft") {
			throw fail(CODES.notNow, "This tournament was started before.");
		}
		assertStartsLater(doc.rounds, now);
		await assertFree(doc._id, doc.rounds, session);
		await TournamentModel.updateOne(
			{ _id: doc._id },
			{ $set: { status: "scheduled" } },
			{ session }
		);
		await logStaffAction(
			actor,
			`started the tournament "${doc.name}" (${scheduleWords(doc.rounds)})`,
			{ session }
		);
	});

/**
 * POST /admin/:id/cancel: stop one before its end. Its round closes now, no
 * reward is given, and the job tells the players who were still in it.
 */
export const cancelTournament = (
	actor: StaffActor,
	id: string,
	reason: string,
	now = new Date()
): Promise<void> =>
	withTransaction(async (session) => {
		const doc = await tournamentOf(id, session);
		if (!(doc.status === "scheduled" || doc.status === "running")) {
			throw fail(
				CODES.notNow,
				"Only a tournament that is on can be cancelled."
			);
		}
		await TournamentModel.updateOne(
			{ _id: doc._id },
			{ $set: { cancelledAt: now, status: "cancelled" } },
			{ session }
		);
		const open = doc.rounds.find((round) => round.openedAt && !round.cutAt);
		if (open?.challengeSetId && open.endsAt > now) {
			await ChallengeSetModel.updateOne(
				{ _id: open.challengeSetId },
				{ $set: { expiresAt: now } },
				{ session }
			);
			await refreshPlayers(open.challengeSetId, now, session);
		}
		await logStaffAction(
			actor,
			`cancelled the tournament "${doc.name}": ${reason}`,
			{ session }
		);
	});

/** DELETE /admin/:id: only a draft, which nobody has seen. */
export const deleteTournament = (
	actor: StaffActor,
	id: string
): Promise<void> =>
	withTransaction(async (session) => {
		const doc = await tournamentOf(id, session);
		const { deletedCount } = await TournamentModel.deleteOne(
			{ _id: doc._id, status: "draft" },
			{ session }
		);
		if (deletedCount === 0) {
			throw fail(
				CODES.notNow,
				"Only a draft can be deleted. Cancel this tournament instead."
			);
		}
		await logStaffAction(actor, `deleted the draft tournament "${doc.name}"`, {
			session,
		});
	});
