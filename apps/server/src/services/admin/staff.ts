// Staff roles (legacy manage.php). The core `RoleGrant` (legacy `role` table)
// is the single source of truth: it carries the SourceMod flags game servers
// read, the nickname and the expiry. The site role on `user.role` is derived
// from the flags by `syncRoleGrant` ('z' root, 'b' admin, 'o' mod), and the
// core `core-expire-role-grants` job demotes expired grants — there is no
// second staff store or expiry job.
import type { mongoose, StaffRole } from "@hype/db";
import { RoleGrantModel, STAFF_ROLES, UserModel } from "@hype/db";

import {
	clearGrantExpiryCache,
	parseFlags,
	syncRoleGrant,
} from "../core/roles";
import { AdminError } from "./errors";

type Id = string | mongoose.Types.ObjectId;

/** Legacy manage.php default flags for a new role. */
export const DEFAULT_STAFF_FLAGS = "abcfjkot:80";

/** SourceMod admin flags (a–z) with optional ":immunity" (0–100). */
export const STAFF_FLAGS_RE = /^[a-z]{0,26}(?::\d{1,3})?$/u;

/** The flag letter that grants each site role. */
const ROLE_LETTER: Record<StaffRole, string> = {
	admin: "b",
	mod: "o",
	root: "z",
};

/** Flags that only exist for staff (removed when the role is removed). */
const STAFF_LETTERS_RE = /[^r]/gu;

/**
 * Make a flag string agree with the chosen role: letters that would derive a
 * higher role are dropped and the role's own letter is added. Without this a
 * mod saved with the default flags ("…b…") would be promoted to admin by the
 * next role sync.
 */
export function flagsForRole(
	raw: string,
	role: StaffRole
): { flags: string; immunity: number } {
	const { flags, immunity } = parseFlags(raw);
	const higher = STAFF_ROLES.slice(STAFF_ROLES.indexOf(role) + 1).map(
		(r) => ROLE_LETTER[r]
	);
	let letters = [...new Set(flags)].filter((l) => !higher.includes(l)).join("");
	if (!letters.includes(ROLE_LETTER[role])) {
		letters += ROLE_LETTER[role];
	}
	return { flags: letters, immunity: Math.min(immunity, 100) };
}

/** "abc" + 80 → "abc:80" (manage.php display form). */
export const formatFlags = (flags: string, immunity?: number | null): string =>
	immunity ? `${flags}:${immunity}` : flags;

export interface StaffInput {
	expiresAt: Date | null;
	flags: string;
	nickname: string;
	role: StaffRole;
}

export interface StaffRecord {
	expiresAt: Date | null;
	flags: string;
	nickname: string;
	role: StaffRole;
	steamId: string;
}

/**
 * Add or edit a staff role: writes the RoleGrant and re-derives `user.role`
 * from it. Idempotent (same input → same state).
 */
export async function upsertStaff(
	userId: Id,
	steamId: string | undefined,
	input: StaffInput
): Promise<StaffRecord> {
	if (!steamId) {
		throw new AdminError(400, "NO_STEAM_ID", "This user has no SteamID");
	}
	const { flags, immunity } = flagsForRole(input.flags, input.role);
	const update: Record<string, unknown> = {
		$set: { flags, immunity, nickname: input.nickname, userId },
	};
	if (input.expiresAt) {
		(update.$set as Record<string, unknown>).expiresAt = input.expiresAt;
	} else {
		update.$unset = { expiresAt: 1 };
	}
	await RoleGrantModel.updateOne({ steamId }, update, { upsert: true });
	clearGrantExpiryCache(steamId);
	const { role } = await syncRoleGrant(steamId, new Date(), {
		authoritative: true,
	});
	return {
		expiresAt: input.expiresAt,
		flags: formatFlags(flags, immunity),
		nickname: input.nickname,
		role: role as StaffRole,
		steamId,
	};
}

/**
 * Remove a staff role: staff flags are dropped (a Titan+ 'r' flag survives,
 * otherwise the grant row is deleted — game servers must not keep kick/ban
 * flags) and the user goes back to "user".
 */
export async function removeStaff(userId: Id, steamId: string | undefined) {
	if (steamId) {
		const grant = await RoleGrantModel.findOne({ steamId }).lean();
		if (grant) {
			const rest = grant.flags.replace(STAFF_LETTERS_RE, "");
			if (rest) {
				await RoleGrantModel.updateOne(
					{ _id: grant._id },
					{ $set: { flags: rest, immunity: 0 } }
				);
			} else {
				await RoleGrantModel.deleteOne({ _id: grant._id });
			}
		}
	}
	await UserModel.updateOne(
		{ _id: userId, role: { $in: STAFF_ROLES } },
		{ $set: { role: "user", updatedAt: new Date() } }
	);
}

/** Staff metadata (flags, nickname, expiry) for a set of SteamIDs. */
export async function staffGrantsBySteamId(steamIds: string[]) {
	const grants = await RoleGrantModel.find(
		{ steamId: { $in: steamIds } },
		{ expiresAt: 1, flags: 1, immunity: 1, nickname: 1, steamId: 1 }
	).lean();
	return new Map(
		grants.map((g) => [
			g.steamId,
			{
				expiresAt: g.expiresAt ?? null,
				flags: formatFlags(g.flags, g.immunity),
				nickname: g.nickname,
			},
		])
	);
}
