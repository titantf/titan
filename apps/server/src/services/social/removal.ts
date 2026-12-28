// Deleting activity posts, and what every social delete shares: the option
// that marks a staff console removal and the staff log line. Comments delete
// in ./comments with the same options, guestbook posts (#1552) here.
import type { StaffContentKind } from "@hype/contracts/staff-content";
import {
	DELETED,
	mongoose,
	NotificationModel,
	PostModel,
	ProfileModel,
	WITH_GUESTBOOK,
	WITH_GUILD_ONLY,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { adminXpForRemoval } from "../admin-xp/hooks-site";
import { guildPostAccess } from "../guilds/post-access";
import { SocialError, socialForbidden, socialNotFound } from "./errors";
import { isObjectIdString } from "./ids";
import { isModerator, type Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;

export interface DeleteOptions {
	/**
	 * Given by the staff console (`/api/social/staff`): the delete is a staff
	 * removal (deleted = 2) whoever the viewer is, and the reason is stored on
	 * the row and in the staff log.
	 */
	reason?: string;
	/** The staff member as named in the staff log (name and SteamID). */
	staff?: StaffActor;
}

/** A reason marks a staff console removal; only staff may send one. */
export function isStaffRemoval(viewer: Viewer, options: DeleteOptions) {
	if (options.reason === undefined) {
		return false;
	}
	if (!isModerator(viewer)) {
		throw socialForbidden("Only staff can remove content with a reason");
	}
	return true;
}

/** Fields set on a row when it is deleted. */
export function deletedFields(
	viewer: Viewer,
	state: number,
	options: DeleteOptions
) {
	return {
		deleted: state,
		deletedAt: new Date(),
		deletedById: new ObjectId(viewer.id),
		...(state === DELETED.admin && options.reason
			? { deletedReason: options.reason }
			: {}),
	};
}

/**
 * Takes the notifications of a deleted post, or of one comment on it, out of
 * every inbox (#4427): their link is dead and they quote what is gone. An award
 * stays, it is what the player got.
 */
export async function dropNotices(
	{ commentId, postId }: { commentId?: unknown; postId: unknown },
	session: mongoose.ClientSession
) {
	const id = String(commentId);
	await NotificationModel.deleteMany(
		{
			"payload.postId": String(postId),
			type: { $ne: "social.award" },
			...(commentId
				? { $or: [{ "payload.commentId": id }, { "payload.targetId": id }] }
				: {}),
		},
		{ session }
	);
}

/**
 * Staff log line of a staff delete. Every delete that ends in deleted = 2
 * writes one, also the ones made with the delete buttons on the site (they
 * carry no reason).
 */
export async function logStaffDelete(
	viewer: Viewer,
	what: string,
	options: DeleteOptions,
	{
		content,
		id,
		session,
	}: {
		content: StaffContentKind;
		id: string;
		session?: mongoose.ClientSession;
	}
) {
	await logStaffAction(
		options.staff ?? { id: viewer.id, name: viewer.name },
		options.reason
			? `removed ${what} (visible -> removed by staff) reason: ${options.reason}`
			: `deleted ${what}`,
		{
			on: {
				target: `${content}:${id}`,
				undo: { content, id, kind: "content" },
			},
			session,
		}
	);
}

/** `"<SteamID64>"` of an author for the staff log (the user id as fallback). */
export const authorLabel = (
	steamId: string | null | undefined,
	authorId: unknown
) => `"${steamId || (authorId ? String(authorId) : "system")}"`;

/** What the staff log calls a post; one in a guestbook with whose it is. */
async function loggedPost(post: {
	_id: unknown;
	authorId?: unknown;
	authorSteamId?: string | null;
	guestbookOfId?: mongoose.Types.ObjectId | null;
}): Promise<string> {
	const by = `${String(post._id)} by ${authorLabel(post.authorSteamId, post.authorId)}`;
	if (!post.guestbookOfId) {
		return `feed post ${by}`;
	}
	const owner = await ProfileModel.findOne(
		{ userId: post.guestbookOfId },
		"steamId"
	).lean();
	return `profile comment ${by} on the profile of ${authorLabel(owner?.steamId, post.guestbookOfId)}`;
}

/**
 * delete_post.php (author → deleted=1) + staff removal (deleted=2, logged).
 * Players also delete what others wrote in their own guestbook (#1552).
 */
export async function deletePost(
	viewer: Viewer,
	postId: string,
	options: DeleteOptions = {}
): Promise<number> {
	const post = isObjectIdString(postId)
		? await PostModel.findOne(
				{ _id: postId, deleted: DELETED.visible },
				"authorId authorSteamId guestbookOfId guildId guildOnly",
				{ ...WITH_GUILD_ONLY, ...WITH_GUESTBOOK }
			).lean()
		: null;
	if (!post) {
		throw socialNotFound("Post not found");
	}
	const asStaff = isStaffRemoval(viewer, options);
	const isOwner = [post.authorId, post.guestbookOfId].some(
		(id) => id && String(id) === viewer.id
	);
	if (!(isOwner || isModerator(viewer))) {
		if ((await guildPostAccess(post, viewer)) === "none") {
			throw socialNotFound("Post not found");
		}
		throw new SocialError(
			403,
			"PERMISSION",
			"You can only delete your own posts"
		);
	}
	const state = isOwner && !asStaff ? DELETED.author : DELETED.admin;
	const what = await loggedPost(post);
	const content = post.guestbookOfId ? "wall" : "post";
	const removed = await withTransaction(async (session) => {
		const res = await PostModel.updateOne(
			{ _id: post._id, deleted: DELETED.visible },
			{
				$set: deletedFields(viewer, state, options),
				// Off the home feed's pins too, also once restored (#811).
				$unset: { homePinnedAt: 1, homePinnedById: 1 },
			},
			{ session }
		);
		if (res.modifiedCount !== 1) {
			return false;
		}
		await dropNotices({ postId: post._id }, session);
		if (state !== DELETED.admin) {
			return false;
		}
		await logStaffDelete(viewer, what, options, {
			content,
			id: String(post._id),
			session,
		});
		return true;
	});
	if (removed) {
		await removalXp(viewer, content, post._id, post);
	}
	return state;
}

/**
 * A staff removal (deleted = 2) pays the staff member admin XP once, after
 * the delete commits (#1164, services/admin-xp/hooks-site.ts).
 */
export const removalXp = (
	viewer: Viewer,
	kind: "comment" | "post" | "wall",
	id: unknown,
	author: { authorId?: unknown; authorSteamId?: string | null }
) =>
	adminXpForRemoval({
		author: {
			steamId: author.authorSteamId ?? null,
			userId: author.authorId ? String(author.authorId) : null,
		},
		id: String(id),
		kind,
		staffId: viewer.id,
	});
