// The staff side of art contests (#404): set one up, change it, delete an
// empty one, and take an entry out with a reason. Every change is in the
// staff log, written in the change's own transaction.
import {
	CONTEST_ERROR_CODES as CODES,
	CONTEST_TYPE_LABEL,
	contestPhase,
} from "@hype/contracts/art-contests";
import type { ContestValues } from "@hype/contracts/art-contests-schemas";
import { DomainError } from "@hype/contracts/errors";
import {
	ArtContestEntryModel,
	ArtContestModel,
	ArtContestVoteModel,
	type mongoose,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import {
	changedMeanwhile,
	nextVersion,
	versionFilter,
} from "../../lib/edit-version";
import { logStaffAction, type StaffActor } from "../admin/logs";
import { notify } from "../core/notifications";
import {
	type ContestDoc,
	contestOf,
	contestPath,
	type EntryDoc,
	entryNotFound,
	type ObjectId,
} from "./common";

type Session = mongoose.ClientSession;

const windowOf = (values: ContestValues): string =>
	`submissions ${values.submissionsStartAt.toISOString()}, voting ${values.votingStartsAt.toISOString()} to ${values.votingEndsAt.toISOString()}`;

/** POST /admin. Answers the new contest's id. */
export const createContest = (
	actor: StaffActor,
	{ version: _version, ...values }: ContestValues
): Promise<string> =>
	withTransaction(async (session) => {
		const contest = new ArtContestModel({ ...values, createdById: actor.id });
		await contest.save({ session });
		await logStaffAction(
			actor,
			`set up the art contest "${values.title}" (${CONTEST_TYPE_LABEL[values.type]}, ${windowOf(values)})`,
			{ session }
		);
		return String(contest._id);
	});

const sameMoment = (a: Date, b: Date) => a.getTime() === b.getTime();

/** What may still change, so nobody's entry or vote is undone by an edit. */
async function assertEditable(
	contest: ContestDoc,
	values: ContestValues,
	session: Session
): Promise<void> {
	const phase = contestPhase(contest);
	if (phase === "finished") {
		throw new DomainError(
			409,
			CODES.over,
			"This contest is finished. It stays as it is."
		);
	}
	if (
		phase === "voting" &&
		!(
			sameMoment(contest.submissionsStartAt, values.submissionsStartAt) &&
			sameMoment(contest.votingStartsAt, values.votingStartsAt)
		)
	) {
		throw new DomainError(
			409,
			CODES.votingStarted,
			"Voting has started, so only its end can still move."
		);
	}
	if (
		contest.type !== values.type &&
		(await ArtContestEntryModel.exists({ contestId: contest._id }).session(
			session
		))
	) {
		throw new DomainError(
			409,
			CODES.hasEntries,
			"Players sent in pictures for this type, so it cannot change."
		);
	}
}

/**
 * PUT /admin/:id: the whole contest, while it is not finished; with a
 * `version`, only while nobody changed it since.
 */
export const updateContest = (
	actor: StaffActor,
	id: string,
	{ version, ...values }: ContestValues
): Promise<void> =>
	withTransaction(async (session) => {
		const contest = await contestOf(id);
		await assertEditable(contest, values, session);
		const { matchedCount } = await ArtContestModel.updateOne(
			{ _id: contest._id, ...versionFilter(version) },
			{ $set: { ...values, updatedAt: nextVersion(version) } },
			// The time is set here, so it is always later than the one before.
			{ session, timestamps: false }
		);
		if (matchedCount === 0) {
			throw changedMeanwhile("contest");
		}
		await logStaffAction(
			actor,
			`changed the art contest "${values.title}" (${CONTEST_TYPE_LABEL[values.type]}, ${windowOf(values)})`,
			{ session }
		);
	});

/** DELETE /admin/:id: only one that nobody entered. */
export const deleteContest = (actor: StaffActor, id: string): Promise<void> =>
	withTransaction(async (session) => {
		const contest = await contestOf(id);
		const entered = await ArtContestEntryModel.exists({
			contestId: contest._id,
		}).session(session);
		if (entered) {
			throw new DomainError(
				409,
				CODES.hasEntries,
				"Players entered this contest, so it cannot be deleted."
			);
		}
		await ArtContestModel.deleteOne({ _id: contest._id }, { session });
		await logStaffAction(
			actor,
			`deleted the empty art contest "${contest.title}"`,
			{ session }
		);
	});

/**
 * Take one entry out. Its votes go with it, so while voting is open those
 * players can vote again. A confirmed winner stops being one: the next entry
 * leads and staff can confirm it.
 */
async function takeOut(
	actor: StaffActor,
	entryId: ObjectId | string,
	reason: string,
	session: Session
): Promise<void> {
	const entry = await ArtContestEntryModel.findOneAndUpdate(
		{ _id: entryId, removedAt: null },
		{
			$set: {
				removedAt: new Date(),
				removedById: actor.id,
				removedReason: reason,
			},
		},
		{ returnDocument: "after", session }
	).lean<EntryDoc>();
	if (!entry) {
		throw entryNotFound();
	}
	await ArtContestVoteModel.deleteMany(
		{ contestId: entry.contestId, entryId: entry._id },
		{ session }
	);
	await ArtContestModel.updateOne(
		{ _id: entry.contestId, winnerEntryId: entry._id },
		{
			$set: {
				confirmedAt: null,
				confirmedById: null,
				itemId: null,
				winnerEntryId: null,
			},
		},
		{ session }
	);
	const contest = await contestOf(entry.contestId);
	await notify(
		{
			category: "system",
			href: contestPath(contest._id),
			message: `Staff removed your entry "${entry.title}" from "${contest.title}": "${reason}"`,
			payload: {},
			recipientId: entry.userId,
			title: "Contest entry removed",
			type: "contest.entry_removed",
		},
		session
	);
	await logStaffAction(
		actor,
		`removed the entry "${entry.title}" of user ${String(entry.userId)} from the art contest "${contest.title}": ${reason}`,
		{ session }
	);
}

/** POST /admin/entries/:id/remove. */
export const removeEntry = (
	actor: StaffActor,
	entryId: string,
	reason: string
): Promise<void> =>
	withTransaction((session) => takeOut(actor, entryId, reason, session));

/**
 * Staff removed an uploaded picture (DELETE /api/media/uploads/:id): the
 * entries that show it go too, or the gallery would hold a broken picture.
 */
export async function forgetRemovedContestPicture(
	actor: StaffActor,
	uploadId: string
): Promise<void> {
	const entries = await ArtContestEntryModel.find({ removedAt: null, uploadId })
		.select({ _id: 1 })
		.lean<{ _id: ObjectId }[]>();
	await Promise.all(
		entries.map(({ _id }) =>
			withTransaction((session) =>
				takeOut(actor, _id, "Staff removed the picture.", session)
			)
		)
	);
}
