// End a player's Titan Plus now (root, /admin/subscribers).
//
// Timed Titan Plus goes through `shortenPlus`, the path refunds and
// revocations use: it only moves `Profile.plusUntil` and never touches a
// payment, an order or a donation. Lifetime is left alone by `shortenPlus`
// on purpose, so ending it is a separate, explicitly confirmed write.
//
// Refused, because ending here would not hold or would mislead:
//  - staff: Titan Plus comes with the role and the role sync gives it back;
//  - a subscription that renews: the next charge would extend it again while
//    the player keeps paying. Cancel or revoke it at the payment provider;
//    the revocation webhook then ends Titan Plus by itself.
import { hasRole } from "@hype/auth";
import {
	PLUS_LIFETIME,
	ProfileModel,
	RoleGrantModel,
	UserModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { PLUS_GAME_FLAGS } from "@hype/game-contract";
import type { StaffActor } from "../admin/logs";
import { logStaffAction } from "../admin/logs";
import { isPlusActive } from "../core/badges";
import { isGrantActive, roleFromFlags } from "../core/roles";
import { CommerceError } from "./errors";
import { isLifetime, shortenPlus } from "./plus";
import { renewingUserIds } from "./staff-perk";
import type { ClientSession, ObjectId } from "./types";

interface Target {
	plusUntil?: Date | null;
	steamId: string;
	userId: ObjectId;
}

interface Grant {
	_id: ObjectId;
	expiresAt?: Date | null;
	flags: string;
}

const conflict = (code: string, message: string) =>
	new CommerceError(409, code, message);

/**
 * The Titan Plus flags (`r`, `t`) on an active RoleGrant (players imported
 * from the old site) give the in-game perks by themselves, whatever
 * `plusUntil` says (services/game/server-admin/roles.ts). Take them off, or
 * the end would only show on the website. Staff grants never get here (staff
 * are refused before). A grant with nothing left is deleted.
 */
async function dropPlusFlags(
	grant: Grant | null,
	now: Date,
	session: ClientSession
): Promise<boolean> {
	if (!(grant?.flags.includes("r") && isGrantActive(grant, now))) {
		return false;
	}
	const rest = [...grant.flags]
		.filter((letter) => !PLUS_GAME_FLAGS.includes(letter))
		.join("");
	if (rest) {
		await RoleGrantModel.updateOne(
			{ _id: grant._id },
			{ $set: { flags: rest } },
			{ session }
		);
	} else {
		await RoleGrantModel.deleteOne({ _id: grant._id }, { session });
	}
	return true;
}

export interface EndPlusInput {
	actor: StaffActor;
	/** Must be true to end a lifetime Titan Plus. */
	lifetime?: boolean | undefined;
	reason: string;
	userId: string;
}

/**
 * Ends Titan Plus of one player now and writes the audit row with the end
 * date before and after. Removes exactly the time the caller saw: time added
 * by a payment that lands at the same moment is kept (and shows in the
 * returned `plusUntil`).
 */
export async function endPlus(
	input: EndPlusInput,
	now = new Date()
): Promise<{ plusUntil: Date; previousPlusUntil: Date | null }> {
	const { userId } = input;
	const [target, user] = await Promise.all([
		ProfileModel.findOne(
			{ userId },
			{ plusUntil: 1, steamId: 1, userId: 1 }
		).lean<Target>(),
		UserModel.findById(userId, { role: 1 }).lean<{ role?: string }>(),
	]);
	if (!target) {
		throw new CommerceError(404, "PROFILE_NOT_FOUND", "Player not found");
	}
	const before = target.plusUntil ?? null;
	if (!(before && isPlusActive(before, now))) {
		throw conflict("PLUS_NOT_ACTIVE", "This player has no active Titan Plus");
	}
	const [grant, renewing] = await Promise.all([
		RoleGrantModel.findOne(
			{ steamId: target.steamId },
			{ expiresAt: 1, flags: 1 }
		).lean<Grant>(),
		renewingUserIds([userId]),
	]);
	const staffGrant =
		grant && isGrantActive(grant, now) && roleFromFlags(grant.flags) !== "user";
	if (staffGrant || hasRole(user?.role, "mod")) {
		throw conflict(
			"PLUS_STAFF_PERK",
			"Staff have Titan Plus with their role. Remove the role on the Team page first."
		);
	}
	if (renewing.size > 0) {
		throw conflict(
			"PLUS_SUBSCRIPTION_RENEWS",
			"This player has a subscription that renews. Cancel it at the payment provider; Titan Plus then ends by itself."
		);
	}
	const lifetime = isLifetime(before);
	if (lifetime && !input.lifetime) {
		throw conflict(
			"PLUS_LIFETIME_CONFIRM",
			"This player has lifetime Titan Plus. Confirm that you want to end it."
		);
	}

	return await withTransaction(async (session) => {
		if (lifetime) {
			const res = await ProfileModel.updateOne(
				{ plusUntil: { $gte: PLUS_LIFETIME }, userId },
				{ $set: { plusUntil: now } },
				{ session }
			);
			if (res.modifiedCount !== 1) {
				throw conflict("PLUS_CHANGED", "Titan Plus changed. Reload the list.");
			}
		} else {
			const removed = await shortenPlus(
				userId,
				before.getTime() - now.getTime(),
				session,
				now
			);
			if (removed <= 0) {
				throw conflict("PLUS_CHANGED", "Titan Plus changed. Reload the list.");
			}
		}
		const droppedFlags = await dropPlusFlags(grant, now, session);
		const after = await ProfileModel.findOne({ userId }, { plusUntil: 1 })
			.session(session)
			.lean<{ plusUntil?: Date | null }>();
		const plusUntil = after?.plusUntil ?? now;
		await logStaffAction(
			input.actor,
			`ended Titan Plus of "${target.steamId}" (until ${lifetime ? "lifetime" : before.toISOString()} -> ${plusUntil.toISOString()}${droppedFlags ? ", in-game Titan Plus flags removed" : ""}) reason: ${input.reason}`,
			{ session }
		);
		return { plusUntil, previousPlusUntil: lifetime ? null : before };
	});
}
