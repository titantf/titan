// Shared parts of the art contests (#404): the stored rows, the errors, the
// phase check, and who leads the vote.
import {
	CONTEST_ERROR_CODES as CODES,
	type ContestPhase,
	contestPhase,
} from "@hype/contracts/art-contests";
import { DomainError } from "@hype/contracts/errors";
import {
	type ArtContest,
	type ArtContestEntry,
	ArtContestEntryModel,
	ArtContestModel,
	ArtContestVoteModel,
	type mongoose,
} from "@hype/db";

import { mediaBucket, UPLOADS_PREFIX } from "../media/storage";

export type ObjectId = mongoose.Types.ObjectId;
export type ContestDoc = ArtContest & { _id: ObjectId; updatedAt?: Date };
export type EntryDoc = ArtContestEntry & { _id: ObjectId };

export const contestPath = (id: ObjectId | string): string =>
	`/contests/${String(id)}`;

export const entryNotFound = () =>
	new DomainError(
		404,
		CODES.entryNotFound,
		"That entry is not in the contest any more."
	);

/** The contest, or 404. */
export async function contestOf(id: ObjectId | string): Promise<ContestDoc> {
	const contest = await ArtContestModel.findById(id).lean<ContestDoc>();
	if (!contest) {
		throw new DomainError(404, CODES.notFound, "That contest was not found.");
	}
	return contest;
}

const CLOSED: Record<
	"submissions" | "voting",
	{ after: string; before: string; code: string }
> = {
	submissions: {
		after: "Submissions are closed.",
		before: "Submissions are not open yet.",
		code: CODES.submissionsClosed,
	},
	voting: {
		after: "Voting has ended.",
		before: "Voting has not started yet.",
		code: CODES.votingClosed,
	},
};

/** Refuses anything outside its window, by the server's clock. */
export function assertPhase(
	contest: ContestDoc,
	wanted: "submissions" | "voting"
): void {
	const phase: ContestPhase = contestPhase(contest);
	if (phase === wanted) {
		return;
	}
	const { after, before, code } = CLOSED[wanted];
	const early =
		phase === "upcoming" || (wanted === "voting" && phase === "submissions");
	throw new DomainError(409, code, early ? before : after);
}

/** The public address of an entry's picture; empty while uploads are off. */
export const pictureUrl = (uploadId: string): string =>
	mediaBucket()?.publicUrl(`${UPLOADS_PREFIX}${uploadId}.webp`) ?? "";

/** The entries of a contest that staff did not remove, earliest first. */
export const standingEntries = (contestId: ObjectId): Promise<EntryDoc[]> =>
	ArtContestEntryModel.find({ contestId, removedAt: null })
		.sort({ submittedAt: 1, _id: 1 })
		.lean<EntryDoc[]>()
		.exec();

/** Votes per entry id. */
export async function votesByEntry(
	contestId: ObjectId
): Promise<Map<string, number>> {
	const rows = await ArtContestVoteModel.aggregate<{
		_id: ObjectId;
		votes: number;
	}>([
		{ $match: { contestId } },
		{ $group: { _id: "$entryId", votes: { $sum: 1 } } },
	]);
	return new Map(rows.map((row) => [String(row._id), row.votes]));
}

/**
 * Most votes first. A tie goes to the entry sent in first, so the order is
 * always the same one (pure).
 */
export function rankEntries<T extends Pick<EntryDoc, "_id" | "submittedAt">>(
	entries: readonly T[],
	votes: ReadonlyMap<string, number>
): T[] {
	const votesOf = (entry: T) => votes.get(String(entry._id)) ?? 0;
	return [...entries].sort(
		(a, b) =>
			votesOf(b) - votesOf(a) ||
			a.submittedAt.getTime() - b.submittedAt.getTime() ||
			String(a._id).localeCompare(String(b._id))
	);
}
