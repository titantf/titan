import type { Role } from "@hype/auth";
import { hasRole, highestRole } from "@hype/auth";
import { UserModel } from "@hype/db";
import { z } from "zod";
import type { AppContext } from "../../lib/http";
import {
	currentUser,
	forbidden,
	HttpError,
	notFound,
	objectId,
} from "../../lib/http";
import type { StaffActor } from "../../services/admin/logs";

/** Acting staff member for audit logs. */
export function actorOf(c: AppContext): StaffActor & { role: Role } {
	const user = currentUser(c);
	const profile = c.get("profile");
	return {
		id: user.id,
		name: profile?.name || user.name,
		role: highestRole(user.role),
		steamId: (user.steamId as string | null | undefined) ?? profile?.steamId,
	};
}

export const isRoot = (c: AppContext) => hasRole(currentUser(c).role, "root");

export const idParam = z.object({ id: objectId });

export interface TargetUser {
	_id: unknown;
	name: string;
	role?: string;
	steamId?: string;
}

export async function loadTarget(id: string): Promise<TargetUser> {
	const target = await UserModel.findById(id, {
		name: 1,
		role: 1,
		steamId: 1,
	}).lean<TargetUser>();
	if (!target) {
		throw notFound("User not found");
	}
	return target;
}

/**
 * Staff may only act on users strictly below their own role (root may act on
 * anyone but themselves).
 */
export function assertCanModerate(c: AppContext, target: TargetUser) {
	const me = currentUser(c);
	if (String(target._id) === me.id) {
		throw new HttpError(
			400,
			"CANNOT_MODIFY_SELF",
			"You cannot do this to yourself"
		);
	}
	const mine = highestRole(me.role);
	if (mine !== "root" && hasRole(target.role, mine)) {
		throw forbidden("Target has an equal or higher role");
	}
}

/** Audit-log label for a target ("<steamid>" or the user id). */
export const targetLabel = (target: TargetUser, id: string) =>
	`"${target.steamId ?? id}"`;
