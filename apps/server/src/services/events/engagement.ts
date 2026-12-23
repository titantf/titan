// Event comments (oldest first, cursor paginated) and deduped page views.

import type { EventComment } from "@hype/contracts/events";
import type { CursorPage } from "@hype/contracts/pagination";
import {
	EventCommentModel,
	EventModel,
	mongoose,
	RateLimitModel,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import {
	cursorFilter,
	cursorPage,
	encodeCursor,
} from "@hype/db/lib/pagination";

import { asShown } from "../../lib/staff-buttons";
import { adminXpForRemoval } from "../admin-xp/hooks-site";
import {
	type Actor,
	canView,
	EventError,
	type EventLean,
	isStaff,
	mustLoad,
	profilesFor,
} from "./access";
import type { ObjectIdT } from "./types";

const { ObjectId } = mongoose.Types;

/* ---------------------------------- views --------------------------------- */

const VIEW_WINDOW_MS = 60 * 60_000;

/**
 * Count a page view, at most once per viewer (user or IP) per event per hour
 * (legacy incremented on every refresh). Returns true when counted.
 */
export async function recordEventView(
	eventId: string,
	subject: string
): Promise<boolean> {
	if (!mongoose.isValidObjectId(eventId)) {
		return false;
	}
	const key = `events.view:${eventId}:${subject}`;
	const now = new Date();
	const live = { $gt: ["$resetAt", now] };
	const doc = await RateLimitModel.findOneAndUpdate(
		{ key },
		[
			{
				$set: {
					count: { $cond: [live, { $add: ["$count", 1] }, 1] },
					resetAt: {
						$cond: [live, "$resetAt", new Date(now.getTime() + VIEW_WINDOW_MS)],
					},
				},
			},
		],
		{ returnDocument: "after", updatePipeline: true, upsert: true }
	).lean<{ count: number }>();
	if (doc?.count !== 1) {
		return false;
	}
	const res = await EventModel.updateOne(
		{ _id: eventId },
		{ $inc: { views: 1 } }
	);
	return res.modifiedCount === 1;
}

/* -------------------------------- comments -------------------------------- */

export async function addComment(
	actor: Actor,
	eventId: string,
	message: string
) {
	const event = await mustLoad(eventId);
	if (!canView(actor, event) || event.deleted) {
		throw new EventError("NOT_FOUND", "Event not found");
	}
	return await EventCommentModel.create({
		authorId: new ObjectId(actor.userId),
		eventId: event._id,
		message,
		steamId: actor.steamId ?? undefined,
	});
}

/**
 * Author or staff may delete a comment (legacy had no deletion). Returns
 * whether staff removed someone else's comment (written to the staff log).
 */
export async function deleteComment(
	actor: Actor,
	commentId: string
): Promise<{ byStaff: boolean }> {
	if (!mongoose.isValidObjectId(commentId)) {
		throw new EventError("NOT_FOUND");
	}
	const filter = isStaff(actor)
		? { _id: commentId }
		: { _id: commentId, authorId: new ObjectId(actor.userId) };
	const removed = await EventCommentModel.findOneAndDelete(filter)
		.select({ authorId: 1, steamId: 1 })
		.lean();
	if (!removed) {
		throw new EventError("NOT_FOUND", "Comment not found");
	}
	const byStaff = String(removed.authorId) !== actor.userId;
	if (byStaff) {
		// Staff removed someone else's comment: admin XP once (#1164).
		await adminXpForRemoval({
			author: { steamId: removed.steamId, userId: removed.authorId },
			id: removed._id,
			kind: "event_comment",
			staffId: actor.userId,
		});
	}
	return { byStaff };
}

/**
 * Comments of a (viewable) event, oldest first: `{ items, nextCursor }`.
 * Every item carries its own `cursor`, so a client polls for newer comments
 * with `?cursor=<cursor of the last comment it has>` even after the last page.
 */
export async function listComments(
	event: EventLean,
	viewer: Actor | null,
	{ cursor, limit }: { cursor?: string; limit: number },
	renderMarkdown: (md: string) => string
): Promise<CursorPage<EventComment>> {
	const docs = await EventCommentModel.find({
		eventId: event._id,
		...cursorFilter(cursor, "createdAt", 1),
	})
		.sort("createdAt _id")
		.limit(limit + 1)
		.lean<
			{
				_id: ObjectIdT;
				authorId: ObjectIdT;
				createdAt: Date;
				message: string;
			}[]
		>();
	const page = cursorPage(docs, limit, (d) => ({ id: d._id, v: d.createdAt }));
	const profiles = await profilesFor(page.items.map((d) => d.authorId));
	const staff = isStaff(asShown(viewer));
	return {
		items: page.items.map((d) => ({
			author: profiles.get(String(d.authorId)) ?? null,
			canDelete: staff || (!!viewer && String(d.authorId) === viewer.userId),
			createdAt: createdIsoOf(d),
			cursor: encodeCursor(d.createdAt, d._id),
			html: renderMarkdown(d.message),
			id: String(d._id),
		})),
		nextCursor: page.nextCursor,
	};
}
