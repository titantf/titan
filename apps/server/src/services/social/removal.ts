// Deleting activity posts, and what every social delete shares: the option
// that marks a staff console removal and the staff log line. Comments and
// wall comments delete in ./comments and ./wall with the same options.
import { DELETED, mongoose, PostModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import type { StaffActor } from "../admin/logs";
import { logStaffAction } from "../admin/logs";
import { SocialError, socialForbidden, socialNotFound } from "./errors";
import { isObjectIdString } from "./ids";
import type { Viewer } from "./viewer";
import { isModerator } from "./viewer";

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
 * Staff log line of a staff delete. Every delete that ends in deleted = 2
 * writes one, also the ones made with the delete buttons on the site (they
 * carry no reason).
 */
export async function logStaffDelete(
	viewer: Viewer,
	what: string,
	options: DeleteOptions,
	session?: mongoose.ClientSession
) {
	await logStaffAction(
		options.staff ?? { id: viewer.id, name: viewer.name },
		options.reason
			? `removed ${what} (visible -> removed by staff) reason: ${options.reason}`
			: `deleted ${what}`,
		{ session }
	);
}

/** `"<SteamID64>"` of an author for the staff log (the user id as fallback). */
export const authorLabel = (
	steamId: string | null | undefined,
	authorId: unknown
) => `"${steamId || (authorId ? String(authorId) : "system")}"`;

/** delete_post.php (author → deleted=1) + staff removal (deleted=2, logged). */
export async function deletePost(
	viewer: Viewer,
	postId: string,
	options: DeleteOptions = {}
): Promise<number> {
	const post = isObjectIdString(postId)
		? await PostModel.findOne({ _id: postId, deleted: DELETED.visible })
				.select("authorId authorSteamId")
				.lean()
		: null;
	if (!post) {
		throw socialNotFound("Post not found");
	}
	const asStaff = isStaffRemoval(viewer, options);
	const isOwner = Boolean(post.authorId && String(post.authorId) === viewer.id);
	if (!(isOwner || isModerator(viewer))) {
		throw new SocialError(
			403,
			"PERMISSION",
			"You can only delete your own posts"
		);
	}
	const state = isOwner && !asStaff ? DELETED.author : DELETED.admin;
	await withTransaction(async (session) => {
		const res = await PostModel.updateOne(
			{ _id: post._id, deleted: DELETED.visible },
			{ $set: deletedFields(viewer, state, options) },
			{ session }
		);
		if (res.modifiedCount === 1 && state === DELETED.admin) {
			await logStaffDelete(
				viewer,
				`feed post ${String(post._id)} by ${authorLabel(post.authorSteamId, post.authorId)}`,
				options,
				session
			);
		}
	});
	return state;
}
