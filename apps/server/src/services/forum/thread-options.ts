// What the author of a thread changes in its menu, without an edit (#6345),
// and who may change a thread at all.
import type { ThreadOptions } from "@hype/contracts/reactions";
import { ForumThreadModel } from "@hype/db";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { assertNotArchived } from "./archive";
import { ForumError } from "./errors";
import { findThread, isAdmin, type ThreadDoc, type Viewer } from "./shared";

/**
 * Admins edit any thread from its page (#1172); the staff log records it. The
 * author edits their own until it is locked, as replies (#4219).
 */
export function assertMayEdit(thread: ThreadDoc, viewer: Viewer) {
	if (isAdmin(viewer)) {
		return;
	}
	if (String(thread.authorId) !== viewer.id) {
		throw new ForumError(
			403,
			"FORBIDDEN",
			"You can only edit your own threads."
		);
	}
	if (thread.locked) {
		throw new ForumError(
			403,
			"THREAD_LOCKED",
			"This thread is locked. It can no longer be edited."
		);
	}
}

/** Reactions are on for a thread that says nothing about them (#6345). */
export const reactionsUnset = (allow: boolean | undefined) =>
	allow === true ? { $unset: { allowReactions: "" as const } } : {};

/**
 * The author, or an admin, turns the thread's reactions off or on again from
 * its menu (#6345). Off hides the ones that are there, on shows them again.
 */
export async function setThreadOptions(
	viewer: Viewer,
	param: string,
	{ allowReactions }: ThreadOptions,
	staff?: StaffActor
): Promise<ThreadOptions> {
	const thread = await findThread(param);
	assertNotArchived(thread);
	assertMayEdit(thread, viewer);
	await ForumThreadModel.updateOne(
		{ _id: thread._id },
		allowReactions ? reactionsUnset(true) : { $set: { allowReactions: false } }
	);
	if (staff && String(thread.authorId) !== viewer.id) {
		await logStaffAction(
			staff,
			`turned reactions ${allowReactions ? "on" : "off"} on forum thread ${String(thread._id)}`
		);
	}
	return { allowReactions };
}
