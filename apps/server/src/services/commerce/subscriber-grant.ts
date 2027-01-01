// Staff give a player Titan+ (admin, the player page): some days, until a
// date, or for life, with a reason. The way back is ./subscriber-end.
//
// Not `grantPlus` (./plus), which records a payment staff took by hand: a gift
// costs nothing, gives no bonus month and makes no "bought Titan+" post. What
// it shares is the time itself (`extendPlus`), so the site, the game servers,
// the Discord role and the title follow the way they do for any Titan+.
//
// Refused, because the gift would not hold or would mislead:
//  - staff: Titan+ comes with the role;
//  - lifetime Titan+: there is nothing to add;
//  - a date before the current end: ending early is the other action;
//  - for life while a subscription renews, or tries a refused payment again:
//    the player would keep paying.
import { hasRole } from "@hype/auth";
import {
	DonationModel,
	PLUS_LIFETIME,
	PLUS_MONTH_MS,
	ProfileModel,
	RoleGrantModel,
	UserModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { isGrantActive, roleFromFlags } from "../core/roles";
import { checkRolesOfUser } from "../discord-bot/role-nudge";
import { syncRoleTitlesSoon } from "../titles/role-sync-soon";
import { CommerceError } from "./errors";
import { extendPlus, isLifetime, notifyPlusGift } from "./plus";
import { hasChargingPlus } from "./staff-perk";
import type { ClientSession, ObjectId } from "./types";

const DAY_MS = 86_400_000;

/** How long the gift lasts. */
export type PlusGift =
	| { days: number; kind: "days" }
	| { kind: "lifetime" }
	| { kind: "until"; until: Date };

export interface GiftPlusInput {
	actor: StaffActor;
	gift: PlusGift;
	reason: string;
	userId: string;
}

interface Target {
	plusUntil?: Date | null;
	steamId: string;
	userId: ObjectId;
}

const conflict = (code: string, message: string) =>
	new CommerceError(409, code, message);

const endText = (until: Date | null) => {
	if (!until) {
		return "none";
	}
	return isLifetime(until) ? "lifetime" : until.toISOString();
};

/** The player, when a gift to them makes sense. */
async function loadTarget(
	{ gift, userId }: GiftPlusInput,
	now: Date
): Promise<Target> {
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
	const [grant, renewing] = await Promise.all([
		RoleGrantModel.findOne(
			{ steamId: target.steamId },
			{ expiresAt: 1, flags: 1 }
		).lean<{ expiresAt?: Date | null; flags: string }>(),
		hasChargingPlus(userId),
	]);
	const staffGrant =
		grant && isGrantActive(grant, now) && roleFromFlags(grant.flags) !== "user";
	if (staffGrant || hasRole(user?.role, "mod")) {
		throw conflict("PLUS_STAFF_PERK", "Staff have Titan+ with their role.");
	}
	const before = target.plusUntil ?? null;
	if (isLifetime(before)) {
		throw conflict(
			"PLUS_ALREADY_LIFETIME",
			"This player already has Titan+ for life."
		);
	}
	if (gift.kind === "lifetime" && renewing) {
		throw conflict(
			"PLUS_SUBSCRIPTION_RENEWS",
			"This player pays for a subscription that renews. Cancel it at the payment provider first, or they keep paying."
		);
	}
	if (
		gift.kind === "until" &&
		gift.until.getTime() <= Math.max(now.getTime(), before?.getTime() ?? 0)
	) {
		throw conflict(
			"PLUS_ENDS_LATER",
			before && before > now
				? "This player's Titan+ already runs longer than that. Pick a later date."
				: "Pick a date in the future."
		);
	}
	return target;
}

/** Moves the end to a fixed moment, unless it moved since it was read. */
async function setEnd(target: Target, until: Date, session: ClientSession) {
	const { matchedCount } = await ProfileModel.updateOne(
		{ plusUntil: target.plusUntil ?? null, userId: target.userId },
		{ $set: { plusUntil: until } },
		{ session }
	);
	if (matchedCount !== 1) {
		throw conflict("PLUS_CHANGED", "Titan+ changed. Reload the page.");
	}
	// extendPlus does both for a gift of days.
	checkRolesOfUser(target.userId, session);
	syncRoleTitlesSoon(target.userId, session);
	return until;
}

/**
 * Gives the Titan+ and tells the player; the free donation row marks it as
 * given by staff on the subscribers page and counts its time for loyalty.
 */
export async function giftPlus(
	input: GiftPlusInput,
	now = new Date()
): Promise<{ plusUntil: Date; previousPlusUntil: Date | null }> {
	const { actor, gift, reason } = input;
	const target = await loadTarget(input, now);
	const before = target.plusUntil ?? null;
	return await withTransaction(async (session) => {
		let plusUntil: Date;
		if (gift.kind === "days") {
			plusUntil = await extendPlus(
				target.userId,
				gift.days * DAY_MS,
				session,
				now
			);
		} else {
			plusUntil = await setEnd(
				target,
				gift.kind === "until" ? gift.until : PLUS_LIFETIME,
				session
			);
		}
		const from = Math.max(now.getTime(), before?.getTime() ?? 0);
		await DonationModel.create(
			[
				{
					amountCents: 0,
					currency: "USD",
					grantedById: actor.id,
					// Part of a month for a gift of days; a lifetime has no length.
					months:
						gift.kind === "lifetime"
							? 0
							: (plusUntil.getTime() - from) / PLUS_MONTH_MS,
					steamId: target.steamId,
					type: "plus",
					userId: target.userId,
				},
			],
			{ session }
		);
		await notifyPlusGift(
			target.userId,
			plusUntil,
			"The Titan team gave you Titan+.",
			session
		);
		await logStaffAction(
			actor,
			`gave Titan Plus to "${target.steamId}" (until ${endText(before)} -> ${endText(plusUntil)}) reason: ${reason}`,
			{ session }
		);
		return { plusUntil, previousPlusUntil: before };
	});
}
