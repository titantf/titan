// The one Titan+ / staff badge rule set (pure: no DB, no env). Every surface
// that shows a badge or a "plus" flag goes through these helpers; the
// per-surface differences inherited from legacy pages are explicit options,
// pinned by badges.test.ts:
//
// | surface                                   | staff ⇒ Plus | master hidden |
// |-------------------------------------------|--------------|---------------|
// | /api/core/me, settings, home (`account`)  | yes          | –             |
// | live player list (servers/live)           | yes          | –             |
// | chat emote limit                          | yes          | –             |
// | chat message badge                        | –            | yes           |
// | author cards (forum, social, workshop)    | no           | no            |
// | commerce Plus status (subscription)       | no           | –             |
// | game API (roles, playtime, perks, profile)| no           | –             |
//
// Legacy flags b/o/z implied the Titan+ flag `r` on the account pages and the
// live list; the subscription status and author cards only count a paid
// `plusUntil`.
import { hasRole, highestRole } from "@hype/auth/role-rank";

import { ENV } from "../../env.server";

/**
 * SteamID64 of the owner ("master") account, the legacy hard-coded one: the
 * OWNER_STEAM_ID setting. Empty when unset, and then no account is the owner.
 */
export const MASTER_STEAM_ID: string = ENV.OWNER_STEAM_ID?.trim() ?? "";

export type UserBadge = "root" | "admin" | "mod" | "plus";

/** Legacy badge labels: root 'Chief Admin' > admin 'Admin' > mod 'Mod' > plus 'Titan+'. */
export const USER_BADGE_LABELS: Record<UserBadge, string> = {
	admin: "Admin",
	mod: "Mod",
	plus: "Titan+",
	root: "Chief Admin",
};

type Instant = Date | number;

const ms = (now: Instant): number =>
	typeof now === "number" ? now : now.getTime();

/** A paid/granted Titan+ is active until `plusUntil` (exclusive). */
export const isPlusActive = (
	plusUntil: Date | null | undefined,
	now: Instant = Date.now()
): boolean => Boolean(plusUntil && plusUntil.getTime() > ms(now));

export interface PlusOptions {
	now?: Instant;
	/** Count mod/admin/root as Titan+ (legacy account pages, live list, chat emotes). */
	staffImpliesPlus: boolean;
}

/** Titan+ for a surface: active `plusUntil`, or staff where the surface says so. */
export function hasPlus(
	plusUntil: Date | null | undefined,
	roleRaw: string | null | undefined,
	{ now = Date.now(), staffImpliesPlus }: PlusOptions
): boolean {
	if (staffImpliesPlus && hasRole(roleRaw, "mod")) {
		return true;
	}
	return isPlusActive(plusUntil, now);
}

export interface BadgeOptions {
	/** Chat: the master account shows no badge at all. */
	hideMaster?: boolean;
	now?: Instant;
	/** Needed with `hideMaster`. */
	steamId?: string | null;
}

/**
 * Highest staff role wins, else Titan+ while active. Accepts a raw (possibly
 * multi-role, e.g. "user,admin") role string. `plus` may be a precomputed
 * boolean (a surface that already resolved Titan+).
 */
export function userBadge(
	roleRaw: string | null | undefined,
	plus: Date | boolean | null | undefined,
	options: BadgeOptions | Instant = {}
): UserBadge | null {
	const opts: BadgeOptions =
		typeof options === "number" || options instanceof Date
			? { now: options }
			: options;
	if (
		opts.hideMaster &&
		MASTER_STEAM_ID !== "" &&
		opts.steamId === MASTER_STEAM_ID
	) {
		return null;
	}
	const role = highestRole(roleRaw);
	if (role !== "user") {
		return role;
	}
	const active =
		typeof plus === "boolean"
			? plus
			: isPlusActive(plus, opts.now ?? Date.now());
	return active ? "plus" : null;
}
