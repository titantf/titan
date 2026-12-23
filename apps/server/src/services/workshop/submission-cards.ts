// Submission cards (the list item DTO) with the viewer's vote and favourite.
// Used by the workshop list, the favourites page and collections: one lookup
// of votes and one of favourites per page, never per row.
import type { WorkshopListItem } from "@hype/contracts/workshop";
import type {
	SubmissionSocial,
	VoteValue,
} from "@hype/contracts/workshop-social";
import {
	type ReviewResult,
	type WorkshopFavouriteKind,
	WorkshopFavouriteModel,
	WorkshopRatingModel,
	type WorkshopSubmission,
} from "@hype/db";

import {
	type Actor,
	type AuthorView,
	authorOf,
	loadAuthors,
	type ObjectId,
	toObjectId,
} from "./common";
import { missionOf, missionSubtitle } from "./mission-rules";
import { voteOfResponse, WORKSHOP_FAVOURITES_MAX } from "./social-rules";
import { ratingSummary } from "./submission-rules";

export type SubmissionDoc = WorkshopSubmission & { _id: ObjectId };

/** What the viewer did to a page of submissions. */
export interface ViewerMarks {
	favourites: Set<string>;
	votes: Map<string, VoteValue>;
}

const NO_MARKS: ViewerMarks = { favourites: new Set(), votes: new Map() };

/** The viewer's favourites among `ids` (one query). */
export async function favouritesAmong(
	actor: Actor | null,
	kind: WorkshopFavouriteKind,
	ids: readonly ObjectId[]
): Promise<Set<string>> {
	if (!actor || ids.length === 0) {
		return new Set();
	}
	const rows = await WorkshopFavouriteModel.find({
		kind,
		targetId: { $in: [...ids] },
		userId: toObjectId(actor.id),
	})
		.select({ targetId: 1 })
		.lean();
	return new Set(rows.map((r) => String(r.targetId)));
}

/** A player's favourite ids of one kind, newest favourite first (≤ the cap). */
export async function favouriteIds(
	actor: Actor,
	kind: WorkshopFavouriteKind
): Promise<ObjectId[]> {
	const rows = await WorkshopFavouriteModel.find({
		kind,
		userId: toObjectId(actor.id),
	})
		.select({ targetId: 1 })
		.sort({ createdAt: -1, _id: -1 })
		.limit(WORKSHOP_FAVOURITES_MAX)
		.lean();
	return rows.map((row) => row.targetId);
}

/** The viewer's votes and favourites among `ids` (two queries per page). */
export async function loadViewerMarks(
	actor: Actor | null,
	ids: readonly ObjectId[]
): Promise<ViewerMarks> {
	if (!actor || ids.length === 0) {
		return NO_MARKS;
	}
	const [ratings, favourites] = await Promise.all([
		WorkshopRatingModel.find({
			userId: toObjectId(actor.id),
			workshopId: { $in: [...ids] },
		})
			.select({ response: 1, workshopId: 1 })
			.lean(),
		favouritesAmong(actor, "submission", ids),
	]);
	return {
		favourites,
		votes: new Map<string, VoteValue>(
			ratings.map((r) => [String(r.workshopId), voteOfResponse(r.response)])
		),
	};
}

const count = (value: unknown): number =>
	typeof value === "number" && value > 0 ? value : 0;

/** Counters of a submission plus the viewer's own vote and favourite. */
export function socialOf(
	doc: Pick<SubmissionDoc, "_id" | "favouriteCount" | "ratingNo" | "ratingYes">,
	marks: ViewerMarks
): SubmissionSocial {
	const id = String(doc._id);
	const upvotes = count(doc.ratingYes);
	const downvotes = count(doc.ratingNo);
	return {
		downvotes,
		favouriteCount: count(doc.favouriteCount),
		myFavourite: marks.favourites.has(id),
		myVote: marks.votes.get(id) ?? 0,
		score: upvotes - downvotes,
		upvotes,
	};
}

/** The line under the title: a mission says map, waves and difficulty. */
function subtitleOf(doc: SubmissionDoc): string {
	const mission = missionOf(doc);
	if (mission) {
		return missionSubtitle(mission);
	}
	return doc.type === "Map" || doc.type === "Mission"
		? [...(doc.mapTypes ?? []), ...(doc.missionTypes ?? [])].join(", ")
		: doc.itemType || doc.weaponSlot || "";
}

export function toSubmissionCard(
	doc: SubmissionDoc,
	authors: Map<string, AuthorView>,
	marks: ViewerMarks
): WorkshopListItem {
	return {
		...socialOf(doc, marks),
		author: authorOf(authors, doc.userId),
		deleted: Boolean(doc.deleted),
		id: String(doc._id),
		rating: ratingSummary(doc.ratingYes ?? 0, doc.ratingNo ?? 0),
		result: (doc.result ?? "pending") as ReviewResult,
		subtitle: subtitleOf(doc),
		thumbnail: doc.thumbnail ?? "",
		title: doc.title,
		type: doc.type,
	};
}

/** Cards for a page of submission documents, in the given order. */
export async function submissionCards(
	docs: readonly SubmissionDoc[],
	actor: Actor | null
): Promise<WorkshopListItem[]> {
	const [authors, marks] = await Promise.all([
		loadAuthors(docs.map((d) => d.userId)),
		loadViewerMarks(
			actor,
			docs.map((d) => d._id)
		),
	]);
	return docs.map((d) => toSubmissionCard(d, authors, marks));
}
