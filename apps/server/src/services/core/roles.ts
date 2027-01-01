import { hasRole, highestRole, type Role } from "@hype/auth";
import { ProfileModel, RoleGrantModel, UserModel } from "@hype/db";

import { checkRolesOfUser } from "../discord-bot/role-nudge";
import { syncRoleTitlesSoon } from "../titles/role-sync-soon";

/** Split a SourceMod flag string "abc:80" → { flags: "abc", immunity: 80 }. */
export function parseFlags(raw: string): { flags: string; immunity: number } {
	const [letters = "", immunity = "0"] = raw.trim().split(":");
	const value = Number.parseInt(immunity, 10);
	return {
		flags: letters.replace(/[^a-z]/gi, "").toLowerCase(),
		immunity: Number.isFinite(value) && value > 0 ? value : 0,
	};
}

/**
 * Site role from flags (layout_session.php): 'z' → root, 'b' → admin,
 * 'o' → mod; everything else → user.
 */
export function roleFromFlags(flags: string): Role {
	if (flags.includes("z")) {
		return "root";
	}
	if (flags.includes("b")) {
		return "admin";
	}
	if (flags.includes("o")) {
		return "mod";
	}
	return "user";
}

/** Titan+ perks: 'r' or any staff flag (b/o/z). */
const PLUS_FLAGS_RE = /[rboz]/;

export const isPlusFlags = (flags: string): boolean =>
	PLUS_FLAGS_RE.test(flags);

export const isGrantActive = (
	grant: { expiresAt?: Date | null },
	now = new Date()
): boolean => !grant.expiresAt || grant.expiresAt.getTime() >= now.getTime();

/** Profile.plusUntil sentinel for a permanent (expire = 0) Titan+ grant. */
export const PERMANENT_PLUS = new Date(Date.UTC(9999, 11, 31));

/**
 * Re-derive User.role from the player's RoleGrant (the single source of truth
 * for staff roles, edited from /admin/staff). Idempotent.
 *
 * With `{ authoritative: true }` (the admin console just wrote the grant) the
 * role is set to exactly what the grant confers. Otherwise (scheduled sync,
 * legacy imports) a grant only ever:
 * - raises the role while active (never lowers a higher role set elsewhere);
 * - demotes to `user` once expired, and only when the current role is still
 *   exactly the one the grant conferred.
 */
export async function syncRoleGrant(
	steamId: string,
	now = new Date(),
	{ authoritative = false }: { authoritative?: boolean } = {}
) {
	const grant = await RoleGrantModel.findOne({ steamId }).lean();
	const active = grant ? isGrantActive(grant, now) : false;
	const granted: Role = grant ? roleFromFlags(grant.flags) : "user";
	const role: Role = active ? granted : "user";
	const user = await UserModel.findOne({ steamId }).select({ role: 1 }).lean();
	let changed = false;
	if (user && grant) {
		const current = highestRole(user.role);
		const raise = active && !hasRole(current, granted);
		const demote = !active && granted !== "user" && current === granted;
		const exact = authoritative && current !== role;
		if (exact || raise || demote) {
			await UserModel.updateOne({ _id: user._id }, { $set: { role } });
			changed = true;
		}
	}
	if (grant && active && isPlusFlags(grant.flags)) {
		const plus = await ProfileModel.updateOne(
			{ steamId },
			{ $max: { plusUntil: grant.expiresAt ?? PERMANENT_PLUS } }
		);
		if (plus.modifiedCount > 0) {
			changed = true;
			if (user?._id) {
				// The Discord Titan+ role follows within a minute or two.
				checkRolesOfUser(user._id);
			}
		}
	}
	// The Admin / Mod and Titan+ titles follow (#945).
	if (changed) {
		syncRoleTitlesSoon(user?._id);
	}
	return { active, role };
}

/* --------------------- per-request staff grant expiry --------------------- */

/** How long a staff member's grant expiry is cached per process. */
export const GRANT_EXPIRY_CACHE_MS = 60_000;

const grantExpiry = new Map<
	string,
	{ checkedAt: number; expiresAt: number | null }
>();

/** Forget cached expiries (tests, and after an admin edits a grant). */
export function clearGrantExpiryCache(steamId?: string): void {
	if (steamId) {
		grantExpiry.delete(steamId);
	} else {
		grantExpiry.clear();
	}
}

/**
 * True when the player's staff grant has expired and the expiry took their
 * staff role away (legacy checked `expire >= now OR expire = 0` on every
 * request). The expiry is cached for GRANT_EXPIRY_CACHE_MS; an expired grant is
 * synced at once (User.role demoted), so the hourly job is only a backstop. No
 * grant → false (roles set without a RoleGrant are permanent), and so is an
 * expired grant below a role set elsewhere (syncRoleGrant keeps that role).
 */
export async function staffGrantExpired(
	steamId: string | null | undefined,
	now = new Date()
): Promise<boolean> {
	if (!steamId) {
		return false;
	}
	let entry = grantExpiry.get(steamId);
	if (!entry || now.getTime() - entry.checkedAt > GRANT_EXPIRY_CACHE_MS) {
		const grant = await RoleGrantModel.findOne({ steamId })
			.select({ expiresAt: 1, flags: 1 })
			.lean();
		const staffGrant = grant && roleFromFlags(grant.flags) !== "user";
		entry = {
			checkedAt: now.getTime(),
			expiresAt:
				staffGrant && grant.expiresAt ? grant.expiresAt.getTime() : null,
		};
		grantExpiry.set(steamId, entry);
	}
	if (entry.expiresAt === null || entry.expiresAt > now.getTime()) {
		return false;
	}
	// The cached expiry may be stale (grant renewed by another process) or the
	// grant may not be what makes this player staff (a higher role set
	// elsewhere is never lowered by syncRoleGrant): refuse only when the sync
	// actually leaves the player without a staff role.
	await syncRoleGrant(steamId, now);
	const user = await UserModel.findOne({ steamId }).select({ role: 1 }).lean();
	if (hasRole(user?.role, "mod")) {
		grantExpiry.set(steamId, { checkedAt: now.getTime(), expiresAt: null });
		return false;
	}
	return true;
}
