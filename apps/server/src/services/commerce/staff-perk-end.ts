// The Titan Plus of a staff role ends with the role (/admin/staff and the
// strike limit both go through services/admin/staff.ts removeStaff).
//
// `syncRoleGrant` (services/core/roles.ts) raises `Profile.plusUntil` to the
// end of the role, the lifetime date for a permanent one, and removing the role
// does not lower it by itself.
//
// Only a perk with nothing of the player's own behind it is taken back. How much
// of their own time was left is not stored, so a player with any on record keeps
// `plusUntil`; root can end it by hand (/admin/subscribers).
import {
	DonationModel,
	PLUS_TRIAL_MS,
	ProfileModel,
	PromotionClaimModel,
	RoleGrantModel,
} from "@hype/db";

import { checkRolesOfUser } from "../discord-bot/role-nudge";
import { PROMOTION_FREE_TRIAL } from "./constants";
import { loadLoyaltyRecords } from "./plus-loyalty";
import { hasRenewingPlus, staffPerkUntil } from "./staff-perk";
import type { ObjectId } from "./types";

type Id = string | ObjectId;

/**
 * An imported grant may have been a Titan Plus grant before it became a staff
 * role on this site: the new flags replace the old ones, so nobody can tell.
 */
const hadImportedGrant = (userId: Id) =>
	RoleGrantModel.exists({ legacyId: { $ne: null }, userId });

/** Any Titan Plus of their own on record; a free trial counts while it runs. */
async function hasOwnPlus(
	userId: Id,
	plusUntil: Date,
	now: Date
): Promise<boolean> {
	const [donation, promotion, renewing, imported, records] = await Promise.all([
		DonationModel.exists({ userId }),
		PromotionClaimModel.exists({
			$or: [
				{ promotionId: { $ne: PROMOTION_FREE_TRIAL } },
				{ date: { $gt: new Date(now.getTime() - PLUS_TRIAL_MS) } },
			],
			userId,
		}),
		hasRenewingPlus(userId),
		hadImportedGrant(userId),
		loadLoyaltyRecords(userId, plusUntil, now),
	]);
	return Boolean(
		donation || promotion || renewing || imported || records.grantedMs > 0
	);
}

/**
 * End the Titan Plus this player has only through their staff role. Call it
 * while the staff grant still exists. True when it ended.
 */
export async function endStaffPerk(
	userId: Id,
	now = new Date()
): Promise<boolean> {
	if ((await staffPerkUntil(userId, now)) === null) {
		return false;
	}
	const profile = await ProfileModel.findOne(
		{ userId },
		{ plusUntil: 1 }
	).lean<{ plusUntil?: Date | null }>();
	const plusUntil = profile?.plusUntil;
	if (!plusUntil || (await hasOwnPlus(userId, plusUntil, now))) {
		return false;
	}
	// The value read above: Titan Plus that changed meanwhile is left alone.
	const res = await ProfileModel.updateOne(
		{ plusUntil, userId },
		{ $set: { plusUntil: now } }
	);
	if (res.modifiedCount === 0) {
		return false;
	}
	checkRolesOfUser(userId);
	return true;
}
