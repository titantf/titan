// An account that is being erased places no new order that takes gems: its
// refund and its delivery need the profile (titantf/titan#6529).
import { isBeingErased } from "../core/account-data/erasing";
import { CommerceError } from "./errors";
import type { ClientSession, ObjectId } from "./types";

/**
 * 409 while a deletion run has the account. Call it in the transaction that
 * takes the gems: that profile write makes it conflict with the run, so it
 * starts again and sees it (../core/account-data/erasing.ts).
 */
export async function assertNotErased(
	userId: string | ObjectId,
	session: ClientSession
): Promise<void> {
	if (await isBeingErased(userId, session)) {
		throw new CommerceError(
			409,
			"DELETION_STARTED",
			"Your account is being deleted."
		);
	}
}
