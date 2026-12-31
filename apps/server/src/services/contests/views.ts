// What the site shows of art contests (#404): the list, one contest with the
// viewer's own entry and vote, and a page of its entries. Vote counts leave
// the server only once voting is over.
import { CONTEST_LIMITS, contestPhase } from "@hype/contracts/art-contests";
import type {
	Contest,
	ContestDetail,
	ContestEntriesPage,
	ContestEntry,
	ContestsPage,
	ContestWinner,
	MyContestEntry,
} from "@hype/contracts/art-contests-schemas";
import {
	ArtContestEntryModel,
	ArtContestModel,
	ArtContestVoteModel,
} from "@hype/db";
import { pageResult, parsePage } from "@hype/db/lib/pagination";

import { versionOf } from "../../lib/edit-version";
import { authorOf, loadAuthors } from "../workshop/common";
import {
	type ContestDoc,
	contestOf,
	type EntryDoc,
	type ObjectId,
	pictureUrl,
	rankEntries,
	standingEntries,
	votesByEntry,
} from "./common";

type Viewer = string | null;

/** `votes` null: they are not to be shown yet. */
async function entryViews(
	entries: readonly EntryDoc[],
	votes: ReadonlyMap<string, number> | null,
	viewer: Viewer
): Promise<ContestEntry[]> {
	const authors = await loadAuthors(entries.map((entry) => entry.userId));
	return entries.map((entry) => ({
		author: authorOf(authors, entry.userId),
		id: String(entry._id),
		mine: String(entry.userId) === viewer,
		picture: {
			height: entry.height,
			url: pictureUrl(entry.uploadId),
			width: entry.width,
		},
		submittedAt: entry.submittedAt.toISOString(),
		title: entry.title,
		votes: votes && (votes.get(String(entry._id)) ?? 0),
	}));
}

/**
 * The entry staff confirmed. Until they do, the one that leads the vote; a
 * vote that goes away later does not change a confirmed winner.
 */
async function winnerOf(
	contest: ContestDoc,
	entries: readonly EntryDoc[],
	viewer: Viewer
): Promise<ContestWinner | null> {
	const votes = await votesByEntry(contest._id);
	const [leader] = rankEntries(entries, votes);
	const confirmedId = contest.winnerEntryId && String(contest.winnerEntryId);
	const winner =
		entries.find((row) => String(row._id) === confirmedId) ?? leader;
	if (!winner) {
		return null;
	}
	const [entry] = await entryViews([winner], votes, viewer);
	return entry
		? {
				confirmedAt: contest.confirmedAt?.toISOString() ?? null,
				entry,
				itemId: contest.itemId ? String(contest.itemId) : null,
			}
		: null;
}

async function contestView(
	contest: ContestDoc,
	viewer: Viewer
): Promise<Contest> {
	const phase = contestPhase(contest);
	const base = {
		description: contest.description,
		id: String(contest._id),
		phase,
		submissionsStartAt: contest.submissionsStartAt.toISOString(),
		title: contest.title,
		type: contest.type,
		version: versionOf(contest),
		votingEndsAt: contest.votingEndsAt.toISOString(),
		votingStartsAt: contest.votingStartsAt.toISOString(),
	};
	if (phase !== "finished") {
		const entries = await ArtContestEntryModel.countDocuments({
			contestId: contest._id,
			removedAt: null,
		});
		return { ...base, entries, winner: null };
	}
	const entries = await standingEntries(contest._id);
	return {
		...base,
		entries: entries.length,
		winner: await winnerOf(contest, entries, viewer),
	};
}

/** GET /: every contest, the one that ends last first. */
export async function listContests(
	page: number,
	viewer: Viewer
): Promise<ContestsPage> {
	const at = parsePage({ limit: CONTEST_LIMITS.perPage, page });
	const [contests, total] = await Promise.all([
		ArtContestModel.find()
			.sort({ votingEndsAt: -1, _id: -1 })
			.skip(at.skip)
			.limit(at.limit)
			.lean<ContestDoc[]>(),
		ArtContestModel.countDocuments(),
	]);
	const items = await Promise.all(
		contests.map((contest) => contestView(contest, viewer))
	);
	return pageResult(items, total, at);
}

export const myEntryView = (entry: EntryDoc): MyContestEntry => ({
	id: String(entry._id),
	removedReason: entry.removedAt ? entry.removedReason : null,
	title: entry.title,
	uploadId: entry.uploadId,
	url: pictureUrl(entry.uploadId),
});

/** GET /:id: the contest, and what the viewer did in it. */
export async function contestDetail(
	id: string,
	viewer: Viewer
): Promise<ContestDetail> {
	const contest = await contestOf(id);
	const view = await contestView(contest, viewer);
	if (!viewer) {
		return { ...view, myEntry: null, myVote: null };
	}
	const mine = { contestId: contest._id, userId: viewer };
	const [entry, vote] = await Promise.all([
		ArtContestEntryModel.findOne(mine).lean<EntryDoc>(),
		ArtContestVoteModel.findOne(mine).lean<{ entryId: ObjectId }>(),
	]);
	return {
		...view,
		myEntry: entry && myEntryView(entry),
		myVote: vote && String(vote.entryId),
	};
}

/**
 * GET /:id/entries: in the order they were sent in, so no entry gains from
 * its place, and by votes once voting is over.
 */
export async function contestEntries(
	id: string,
	page: number,
	viewer: Viewer
): Promise<ContestEntriesPage> {
	const contest = await contestOf(id);
	const at = parsePage({ limit: CONTEST_LIMITS.entriesPerPage, page });
	const entries = await standingEntries(contest._id);
	const votes =
		contestPhase(contest) === "finished"
			? await votesByEntry(contest._id)
			: null;
	const ordered = votes ? rankEntries(entries, votes) : entries;
	const items = await entryViews(
		ordered.slice(at.skip, at.skip + at.limit),
		votes,
		viewer
	);
	return pageResult(items, entries.length, at);
}
