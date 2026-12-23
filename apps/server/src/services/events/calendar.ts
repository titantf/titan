// "Townhall" calendar posts (legacy calendar.php): blog-like announcements
// with a linked patch, unique-viewer counting and a feed entry on publish.
import {
	ActivityModel,
	CalendarPostModel,
	CalendarViewModel,
	mongoose,
} from "@hype/db";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";
import { withTransaction } from "@hype/db/lib/tx";

import { asShown } from "../../lib/staff-buttons";
import { type Actor, isAdmin, profilesFor } from "./access";
import { integrations, safely } from "./integrations";
import type { ObjectIdT, Session } from "./types";
import type { CalendarInput } from "./validation";

const { ObjectId } = mongoose.Types;

interface CalendarLean {
	_id: ObjectIdT;
	authorId?: ObjectIdT | null;
	banner: string;
	content: string;
	patchId?: ObjectIdT | null;
	pinned: boolean;
	publishedAt: Date;
	title: string;
	views: number;
	visible: boolean;
}

const URL_RE = /https?:\/\/\S+/g;
const WORD_RE = /[A-Za-z'-]+/g;
const TAG_RE = /<[^>]*>/g;

/** Legacy estimate_reading_time: 200 wpm → "N sec" under a minute else "Nm". */
export function readingTime(content: string): string {
	const words =
		content
			.replace(TAG_RE, " ")
			.replace(URL_RE, "")
			.replaceAll("#", "")
			.match(WORD_RE)?.length ?? 0;
	const minutes = Math.floor(words / 200);
	if (minutes === 0) {
		return `${Math.floor((words % 200) / (200 / 60))} sec`;
	}
	return `${minutes}m`;
}

const toListItem = (p: CalendarLean) => ({
	banner: p.banner,
	id: String(p._id),
	pinned: p.pinned,
	publishedAt: p.publishedAt.toISOString(),
	title: p.title,
	views: p.views,
	visible: p.visible,
});

/** Visible posts, newest first (cursor). Admins can include hidden drafts. */
export async function listCalendar(
	viewer: Actor | null,
	drafts: boolean,
	{ cursor, limit }: { cursor?: string; limit: number }
) {
	const filter = drafts && isAdmin(viewer) ? {} : { visible: true };
	const posts = await CalendarPostModel.find({
		...filter,
		...cursorFilter(cursor, "publishedAt", -1),
	})
		.sort("-publishedAt -_id")
		.limit(limit + 1)
		.lean<CalendarLean[]>();
	const page = cursorPage(posts, limit, (p) => ({
		id: p._id,
		v: p.publishedAt,
	}));
	return { items: page.items.map(toListItem), nextCursor: page.nextCursor };
}

/** Pinned visible posts (home page news section). */
export async function pinnedCalendar(limit = 5) {
	const posts = await CalendarPostModel.find({ pinned: true, visible: true })
		.sort({ publishedAt: -1 })
		.limit(limit)
		.lean<CalendarLean[]>();
	return posts.map(toListItem);
}

/**
 * Record a unique view (one per signed-in user, like legacy calendar_view).
 * The counter only moves when the view row is new.
 */
export async function recordCalendarView(
	postId: ObjectIdT,
	viewer: Actor
): Promise<boolean> {
	const res = await CalendarViewModel.updateOne(
		{ calendarPostId: postId, userId: new ObjectId(viewer.userId) },
		{
			$setOnInsert: {
				createdAt: new Date(),
				steamId: viewer.steamId ?? undefined,
			},
		},
		{ upsert: true }
	).catch((error: { code?: number }) => {
		if (error.code === 11_000) {
			return { upsertedCount: 0 };
		}
		throw error;
	});
	if (res.upsertedCount !== 1) {
		return false;
	}
	await CalendarPostModel.updateOne({ _id: postId }, { $inc: { views: 1 } });
	return true;
}

export async function calendarDetail(
	id: string,
	viewer: Actor | null,
	renderMarkdown: (md: string) => string
) {
	if (!mongoose.isValidObjectId(id)) {
		return null;
	}
	const post = await CalendarPostModel.findById(id).lean<CalendarLean>();
	const admin = isAdmin(viewer);
	if (!(post && (post.visible || admin))) {
		return null;
	}
	if (viewer) {
		const counted = await recordCalendarView(post._id, viewer);
		if (counted) {
			post.views += 1;
		}
	}
	const [authors, previous, patch] = await Promise.all([
		profilesFor([post.authorId]),
		CalendarPostModel.findOne({
			publishedAt: { $lt: post.publishedAt },
			visible: true,
		})
			.sort({ publishedAt: -1 })
			.select({ _id: 1, title: 1 })
			.lean<{ _id: ObjectIdT; title: string }>(),
		post.patchId
			? safely(() => integrations().patch(String(post.patchId), admin), null)
			: Promise.resolve(null),
	]);
	return {
		author: post.authorId ? (authors.get(String(post.authorId)) ?? null) : null,
		canEdit: isAdmin(asShown(viewer)),
		patch,
		post: {
			...toListItem(post),
			content: post.content,
			contentHtml: renderMarkdown(post.content),
			patchId: post.patchId ? String(post.patchId) : null,
			readingTime: readingTime(post.content),
		},
		previous: previous
			? { id: String(previous._id), title: previous.title }
			: null,
	};
}

async function publishActivity(
	post: { _id: ObjectIdT; title: string },
	actorId: string,
	session: Session
) {
	// Legacy inserted post type 9 (colliding with blog); now a typed feed entry.
	await ActivityModel.create(
		[
			{
				actorId: new ObjectId(actorId),
				payload: { href: `/calendar/${post._id}`, title: post.title },
				refId: String(post._id),
				refType: "CalendarPost",
				type: "calendar.published",
			},
		],
		{ session }
	);
}

/** Admin only (legacy "master"; create had no auth check at all). */
export async function createCalendarPost(actor: Actor, input: CalendarInput) {
	return await withTransaction(async (session) => {
		const [post] = await CalendarPostModel.create(
			[
				{
					authorId: new ObjectId(actor.userId),
					authorSteamId: actor.steamId ?? undefined,
					banner: input.banner,
					content: input.content,
					patchId: input.patchId ? new ObjectId(input.patchId) : null,
					pinned: input.pinned,
					publishedAt: new Date(),
					title: input.title,
					visible: input.visible,
				},
			],
			{ session }
		);
		if (!post) {
			throw new Error("Calendar insert failed");
		}
		if (input.visible) {
			await publishActivity(post, actor.userId, session);
		}
		return { id: String(post._id) };
	});
}

/** Update; hidden → visible bumps the publish date and posts to the feed. */
export async function updateCalendarPost(
	actor: Actor,
	id: string,
	input: CalendarInput
) {
	return await withTransaction(async (session) => {
		const before = await CalendarPostModel.findById(id)
			.session(session)
			.lean<CalendarLean>();
		if (!before) {
			return null;
		}
		const becameVisible = !before.visible && input.visible;
		const post = await CalendarPostModel.findOneAndUpdate(
			{ _id: before._id },
			{
				$set: {
					banner: input.banner,
					content: input.content,
					patchId: input.patchId ? new ObjectId(input.patchId) : null,
					pinned: input.pinned,
					title: input.title,
					visible: input.visible,
					...(becameVisible ? { publishedAt: new Date() } : {}),
				},
			},
			{ returnDocument: "after", session }
		).lean<CalendarLean>();
		if (post && becameVisible) {
			await publishActivity(post, actor.userId, session);
		}
		return post ? { id: String(post._id) } : null;
	});
}
