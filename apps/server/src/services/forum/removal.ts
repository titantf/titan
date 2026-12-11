// What the thread and comment deletes share: the fields written on the row
// and the staff log line. A `reason` comes from the staff console only.
import { FORUM_DELETED } from "@hype/db";

import type { Viewer } from "./shared";

/**
 * `$set` of a soft delete. The date is kept for every delete; the staff
 * member and the reason only for a staff removal (deleted = 2).
 */
export function forumDeletedFields(
	viewer: Viewer,
	deleted: number,
	reason?: string
) {
	const deletedAt = new Date();
	if (deleted !== FORUM_DELETED.admin) {
		return { deleted, deletedAt };
	}
	return {
		deleted,
		deletedAt,
		deletedById: viewer.id,
		...(reason ? { deletedReason: reason } : {}),
	};
}

/**
 * Staff log line of a staff delete: with a reason it came from the staff
 * console, without one from the delete button on the site.
 */
export const forumDeleteAction = (what: string, reason?: string) =>
	reason
		? `removed ${what} (visible -> removed by staff) reason: ${reason}`
		: `deleted ${what}`;
