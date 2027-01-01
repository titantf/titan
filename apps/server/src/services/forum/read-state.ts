// What a player has not read yet (#1231). ForumRead keeps when they last
// opened a thread; everything others wrote after that is new. A list asks once
// for all of its threads, and only the ones with activity since the last visit
// count their replies, from the (threadId, deleted, createdAt) index.
import type { ThreadUnread } from "@hype/contracts/forum";
import { FORUM_DELETED, ForumCommentModel, ForumReadModel } from "@hype/db";

import { blockedIdsOf } from "../social/block-checks";
import { isDuplicateKey } from "./errors";
import { type ObjectId, Types } from "./mongo";
import type { ThreadDoc, ThreadListItem, Viewer } from "./shared";

interface Visit {
	readAt: Date;
	threadId: ObjectId;
}

interface NewReplies {
	count: number;
	first: { at: Date; id: ObjectId };
}

/** The player has read the thread up to `now`; never goes back in time. */
export async function markRead(
	threadId: ObjectId,
	userId: string,
	now = new Date()
): Promise<void> {
	const own = { threadId, userId: new Types.ObjectId(userId) };
	const save = () =>
		ForumReadModel.updateOne(own, { $max: { readAt: now } }, { upsert: true });
	try {
		await save();
	} catch (error) {
		// Two tabs opened the thread at once: the other one made the row.
		if (!isDuplicateKey(error)) {
			throw error;
		}
		await save();
	}
}

/** Of these comments, the ones whose replies do not show with them. */
export async function hiddenParents(
	ids: ObjectId[],
	blocked: ObjectId[]
): Promise<Set<string>> {
	if (ids.length === 0) {
		return new Set();
	}
	const rows = await ForumCommentModel.find({
		_id: { $in: ids },
		authorId: { $nin: blocked },
		deleted: FORUM_DELETED.none,
	})
		.select({ _id: 1 })
		.lean();
	// One that went with the account of its author has no row (#6447).
	const shown = new Set(rows.map((row) => String(row._id)));
	return new Set(ids.map(String).filter((id) => !shown.has(id)));
}

/**
 * New replies per thread since each visit: not the player's own, and not what
 * the thread page leaves out (players they blocked, replies under a deleted
 * comment).
 */
async function newRepliesSince(
	visits: Visit[],
	viewer: Viewer
): Promise<Map<string, NewReplies>> {
	const found = new Map<string, NewReplies>();
	if (visits.length === 0) {
		return found;
	}
	const blocked = await blockedIdsOf(viewer.id);
	const authorId = { $nin: [new Types.ObjectId(viewer.id), ...blocked] };
	const rows = await ForumCommentModel.aggregate<
		NewReplies & {
			_id: { parentId?: ObjectId | null; threadId: ObjectId };
		}
	>([
		{
			$match: {
				$or: visits.map(({ readAt, threadId }) => ({
					authorId,
					createdAt: { $gt: readAt },
					deleted: FORUM_DELETED.none,
					threadId,
				})),
			},
		},
		{
			$group: {
				_id: { parentId: "$parentId", threadId: "$threadId" },
				count: { $sum: 1 },
				first: { $min: { at: "$createdAt", id: "$_id" } },
			},
		},
	]);
	const hidden = await hiddenParents(
		rows.flatMap(({ _id }) => _id.parentId ?? []),
		blocked
	);
	for (const { _id, count, first } of rows) {
		if (_id.parentId && hidden.has(String(_id.parentId))) {
			continue;
		}
		const key = String(_id.threadId);
		const known = found.get(key);
		found.set(key, {
			count: count + (known?.count ?? 0),
			first: known && known.first.at <= first.at ? known.first : first,
		});
	}
	return found;
}

/** Thread cards with `newReplies` on the ones the viewer opened before. */
export async function withNewReplies(
	items: ThreadListItem[],
	viewer: Viewer | null | undefined
): Promise<ThreadListItem[]> {
	if (!viewer || items.length === 0) {
		return items;
	}
	const reads = await ForumReadModel.find({
		threadId: { $in: items.map(({ id }) => new Types.ObjectId(id)) },
		userId: new Types.ObjectId(viewer.id),
	})
		.select({ readAt: 1, threadId: 1 })
		.lean();
	const activity = new Map(
		items.map((item) => [item.id, new Date(item.lastActivityAt)])
	);
	const found = await newRepliesSince(
		reads.filter(({ readAt, threadId }) => {
			const last = activity.get(String(threadId));
			return last !== undefined && last > readAt;
		}),
		viewer
	);
	return items.map((item) => {
		const unread = found.get(item.id);
		return unread ? { ...item, newReplies: unread.count } : item;
	});
}

/** New replies of one thread since the last visit; null: none, or a first visit. */
export async function unreadOf(
	thread: ThreadDoc,
	viewer: Viewer
): Promise<ThreadUnread | null> {
	const read = await ForumReadModel.findOne({
		threadId: thread._id,
		userId: new Types.ObjectId(viewer.id),
	})
		.select({ readAt: 1 })
		.lean();
	if (
		!read ||
		(thread.lastActivityAt && thread.lastActivityAt <= read.readAt)
	) {
		return null;
	}
	const found = await newRepliesSince(
		[{ readAt: read.readAt, threadId: thread._id }],
		viewer
	);
	const unread = found.get(String(thread._id));
	return unread
		? { count: unread.count, firstId: String(unread.first.id) }
		: null;
}
