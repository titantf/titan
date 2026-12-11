// server-admin: the `roles` snapshot section (legacy role.sp `SELECT flags,
// expire FROM role`) and the staff rights of in-game actors (§9.3 item 7).
//
// Flags are merged from every source the website keeps:
// - `RoleGrant` (legacy `role` table): the single source of truth for staff
//   (written by /admin/staff, `User.role` is derived from it by core
//   `syncRoleGrant`): raw SourceMod flags + immunity;
// - the site role when the grant has no flags (mod/admin → the manage.php
//   default flags, root → `z`);
// - Titan+ (`Profile.plusUntil` in the future → custom4 + custom6, `rt`).
// Expired grants contribute nothing (legacy `isActive(expire)`; the core
// `core-expire-role-grants` job demotes `User.role` once they expire).
import type { Role } from "@hype/auth/lib/roles";
import { hasRole, highestRole, outranks } from "@hype/auth/lib/roles";
import type { mongoose } from "@hype/db";
import { ProfileModel, RoleGrantModel, UserModel } from "@hype/db";
import type { RolesSection } from "@hype/game-contract";
import { PLUS_GAME_FLAGS } from "@hype/game-contract";
import type { z } from "zod";
import { DEFAULT_STAFF_FLAGS } from "../../admin/staff";
import { isPlusActive } from "../../core/badges";
import { isGrantActive, parseFlags } from "../../core/roles";
import { toUnix } from "./util";

type RolesBody = z.infer<typeof RolesSection>;

/** Union of flag letters, alphabetical (deterministic). */
function mergeLetters(...sets: string[]): string {
	const letters = new Set<string>();
	for (const set of sets) {
		for (const ch of set) {
			if (ch >= "a" && ch <= "z") {
				letters.add(ch);
			}
		}
	}
	return [...letters].sort().join("");
}

function earliest(a: Date | null, b: Date | null | undefined): Date | null {
	if (!b) {
		return a;
	}
	return !a || b.getTime() < a.getTime() ? b : a;
}

/** Fallback flags of a site role whose RoleGrant has no flags. */
function siteRoleFlags(role: Role): string {
	if (role === "root") {
		return "z";
	}
	return role === "user" ? "" : DEFAULT_STAFF_FLAGS;
}

export interface RolesInput {
	profile?: { plusUntil?: Date | null; userId?: unknown } | null;
	steamId: string;
	userId?: mongoose.Types.ObjectId | string | null;
}

/** Compute the `roles` section of a player (also used for actor rights). */
export async function loadRoles(
	input: RolesInput,
	now = new Date()
): Promise<RolesBody> {
	const userId =
		input.userId ??
		(input.profile?.userId as mongoose.Types.ObjectId | undefined) ??
		null;
	const [grant, user, profile] = await Promise.all([
		RoleGrantModel.findOne({ steamId: input.steamId }).lean(),
		userId
			? UserModel.findById(userId).select({ role: 1 }).lean()
			: UserModel.findOne({ steamId: input.steamId })
					.select({ role: 1 })
					.lean(),
		input.profile === undefined
			? ProfileModel.findOne({ steamId: input.steamId })
					.select({ plusUntil: 1 })
					.lean()
			: input.profile,
	]);
	const siteRole = highestRole(user?.role);
	let letters = "";
	let immunity = 0;
	let group = "";
	let expiresAt: Date | null = null;

	if (grant && isGrantActive(grant, now)) {
		const parsed = parseFlags(grant.flags);
		letters = mergeLetters(letters, parsed.flags);
		immunity = Math.max(immunity, grant.immunity ?? 0, parsed.immunity);
		group = parsed.flags;
		expiresAt = earliest(expiresAt, grant.expiresAt);
	}
	if (!letters && siteRole !== "user") {
		const parsed = parseFlags(siteRoleFlags(siteRole));
		letters = parsed.flags;
		immunity = Math.max(immunity, parsed.immunity);
	}
	const plusUntil = profile?.plusUntil ?? null;
	if (isPlusActive(plusUntil, now)) {
		letters = mergeLetters(letters, PLUS_GAME_FLAGS);
		expiresAt = letters === PLUS_GAME_FLAGS ? plusUntil : expiresAt;
	}
	return {
		expiresAt: toUnix(expiresAt),
		flags: letters,
		// Legacy role.sp looked up an admin group named like the raw flags; only
		// meaningful while the grant is the only source.
		group: group === letters ? group : "",
		immunity: Math.min(immunity, 100),
		siteRole,
	};
}

export interface StaffRights {
	ban: boolean;
	flags: string;
	immunity: number;
	root: boolean;
	siteRole: Role;
	unban: boolean;
}

/** In-game staff rights (SourceMod: `d` ban, `e` unban, `z` root; or the site role). */
export async function staffRights(
	steamId: string,
	userId: mongoose.Types.ObjectId | string | null,
	now = new Date()
): Promise<StaffRights> {
	const roles = await loadRoles({ steamId, userId }, now);
	const siteRole = highestRole(roles.siteRole);
	const root = roles.flags.includes("z") || hasRole(siteRole, "root");
	return {
		ban: root || roles.flags.includes("d") || hasRole(siteRole, "mod"),
		flags: roles.flags,
		immunity: roles.immunity,
		root,
		siteRole,
		unban: root || roles.flags.includes("e") || hasRole(siteRole, "admin"),
	};
}

/**
 * True when `actor` may act on `target` (SourceMod `CanAdminTarget`): root
 * always; otherwise the target's immunity and site rank must be below the actor's.
 */
export function canTarget(actor: StaffRights, target: StaffRights): boolean {
	if (actor.root) {
		return true;
	}
	if (target.root) {
		return false;
	}
	if (target.immunity > actor.immunity) {
		return false;
	}
	return (
		!hasRole(target.siteRole, "mod") ||
		outranks(actor.siteRole, target.siteRole)
	);
}
