// Staff roles (legacy manage.php). The core `RoleGrant` (legacy `role` table)
// is the single source of truth: it carries the SourceMod flags game servers
// read, the nickname and the expiry. The site role on `user.role` is derived
// from the flags by `syncRoleGrant` ('z' root, 'b' admin, 'o' mod), and the
// core `core-expire-role-grants` job demotes expired grants — there is no
// second staff store or expiry job. `RoleGrant.servers` limits where the
// in-game flags apply (docs/game/STAFF-SYNC.md); root is always every server.
// In game, admins and root get ADMIN_GAME_FLAGS instead of their letters and
// `z` never leaves the website (game/server-admin/roles.ts, #1312).
import {
	type mongoose,
	RoleGrantModel,
	STAFF_ROLES,
	type StaffRole,
	UserModel,
} from "@hype/db";
import { isAllServers, normalizeServers } from "@hype/db/lib/server-scope";

import { sameValue } from "../../lib/unseen-changes";
import { endStaffPerk } from "../commerce/staff-perk-end";
import {
	clearGrantExpiryCache,
	parseFlags,
	syncRoleGrant,
} from "../core/roles";
import { syncRoleTitlesSoon } from "../titles/role-sync-soon";
import { assertScopeExists } from "./ban-scope";
import { AdminError } from "./errors";

type Id = string | mongoose.Types.ObjectId;

/** Legacy manage.php default flags for a new role. */
export const DEFAULT_STAFF_FLAGS = "abcfjkot:80";

/**
 * What admins and root hold on the game servers: every SourceMod flag but
 * root (a–t, no `z`), so every admin level reaches every command (#1312).
 * The site role (mod/admin/root) stays for display and the website only.
 */
export const ADMIN_GAME_FLAGS = "abcdefghijklmnopqrst";

/** SourceMod admin flags (a–z) with optional ":immunity" (0–100). */
export const STAFF_FLAGS_RE = /^[a-z]{0,26}(?::\d{1,3})?$/;

/** The flag letter that grants each site role. */
const ROLE_LETTER: Record<StaffRole, string> = {
	admin: "b",
	mod: "o",
	root: "z",
};

/** Flags that only exist for staff (removed when the role is removed). */
const STAFF_LETTERS_RE = /[^r]/g;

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
	/** Where the in-game flags apply; undefined keeps the current scope. */
	servers?: string[];
}

export interface StaffRecord {
	expiresAt: Date | null;
	flags: string;
	nickname: string;
	/**
	 * Where the player had staff flags before the change (refresh those
	 * servers too): the old grant's scope, every server for a site role
	 * without one, empty for a player who was not staff.
	 */
	previousServers: string[];
	role: StaffRole;
	servers: string[];
	steamId: string;
}

/** The settings of a role that a form started from. */
export interface SeenRole {
	expiresAt: Date | null;
	flags: string;
	servers: string[];
}

/**
 * Refuses an edit that would undo what another owner set while the form was
 * open. A role without a grant has no flags, no end and every server.
 */
export async function assertRoleSeen(
	steamId: string | undefined,
	seen: SeenRole
): Promise<void> {
	const grant = steamId
		? (await staffGrantsBySteamId([steamId])).get(steamId)
		: undefined;
	const now = { expiresAt: null, flags: "", servers: ["*"], ...grant };
	if (
		now.flags !== seen.flags ||
		!sameValue(now.expiresAt, seen.expiresAt) ||
		!sameValue(now.servers, normalizeServers(seen.servers))
	) {
		throw new AdminError(
			409,
			"CHANGED_MEANWHILE",
			"Another owner changed this role after you opened it. Nothing was saved. Close this window and open it again."
		);
	}
}

/** The servers where `steamId` has staff flags now (see StaffRecord.previousServers). */
async function staffScopeBefore(userId: Id, steamId: string) {
	const [grant, user] = await Promise.all([
		RoleGrantModel.findOne({ steamId })
			.select({ expiresAt: 1, flags: 1, servers: 1 })
			.lean(),
		UserModel.findById(userId).select({ role: 1 }).lean(),
	]);
	// STAFF_LETTERS_RE strips everything but Titan+ 'r': a change means staff flags.
	if (grant && grant.flags.replace(STAFF_LETTERS_RE, "") !== grant.flags) {
		return { grant, servers: normalizeServers(grant.servers) };
	}
	const staff = !!user?.role && user.role !== "user";
	return { grant, servers: staff ? normalizeServers([]) : [] };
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
	const before = await staffScopeBefore(userId, steamId);
	const prev = before.grant;
	if (input.role !== "root") {
		// A server deleted since stays in the grant, and the form sends it back:
		// only what is new has to exist.
		const had = new Set(prev?.servers);
		await assertScopeExists(input.servers?.filter((entry) => !had.has(entry)));
	}
	const { flags, immunity } = flagsForRole(input.flags, input.role);
	const previousServers = before.servers;
	const servers =
		input.role === "root"
			? normalizeServers([])
			: normalizeServers(input.servers ?? prev?.servers);
	// Every server is stored as no field.
	const set: Record<string, unknown> = {
		flags,
		immunity,
		nickname: input.nickname,
		userId,
	};
	const unset: Record<string, 1> = {};
	// The day a new staff member starts; an edit or a promotion keeps it. A role
	// that ran out does not count, so coming back starts again.
	const ranOut = prev?.expiresAt ? prev.expiresAt <= new Date() : false;
	if (previousServers.length === 0 || ranOut) {
		set.staffSince = new Date();
	}
	if (isAllServers(servers)) {
		unset.servers = 1;
	} else {
		set.servers = servers;
	}
	if (input.expiresAt) {
		set.expiresAt = input.expiresAt;
	} else {
		unset.expiresAt = 1;
	}
	await RoleGrantModel.updateOne(
		{ steamId },
		{ $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) },
		{ upsert: true }
	);
	clearGrantExpiryCache(steamId);
	const { role } = await syncRoleGrant(steamId, new Date(), {
		authoritative: true,
	});
	return {
		expiresAt: input.expiresAt,
		flags: formatFlags(flags, immunity),
		nickname: input.nickname,
		previousServers,
		role: role as StaffRole,
		servers,
		steamId,
	};
}

/**
 * Remove a staff role: staff flags are dropped (a Titan+ 'r' flag survives,
 * otherwise the grant row is deleted — game servers must not keep kick/ban
 * flags), the Titan+ that only came with the role ends and the user goes back
 * to "user". Returns the removed grant's server scope (null without a grant) so
 * those servers can be refreshed.
 */
export async function removeStaff(
	userId: Id,
	steamId: string | undefined
): Promise<string[] | null> {
	let servers: string[] | null = null;
	if (steamId) {
		const grant = await RoleGrantModel.findOne({ steamId }).lean();
		if (grant) {
			// First: its rule reads the grant, and a retry still finds it.
			await endStaffPerk(userId);
			servers = normalizeServers(grant.servers);
			const rest = grant.flags.replace(STAFF_LETTERS_RE, "");
			if (rest) {
				await RoleGrantModel.updateOne(
					{ _id: grant._id },
					{
						$set: { flags: rest, immunity: 0 },
						$unset: { servers: 1, staffSince: 1 },
					}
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
	// The Admin / Mod title goes with the role (#945).
	syncRoleTitlesSoon(userId);
	return servers;
}

/** Staff metadata (flags, nickname, expiry) for a set of SteamIDs. */
export async function staffGrantsBySteamId(steamIds: string[]) {
	const grants = await RoleGrantModel.find(
		{ steamId: { $in: steamIds } },
		{
			expiresAt: 1,
			flags: 1,
			immunity: 1,
			nickname: 1,
			servers: 1,
			steamId: 1,
		}
	).lean();
	return new Map(
		grants.map((g) => [
			g.steamId,
			{
				expiresAt: g.expiresAt ?? null,
				flags: formatFlags(g.flags, g.immunity),
				nickname: g.nickname,
				servers: normalizeServers(g.servers),
			},
		])
	);
}
