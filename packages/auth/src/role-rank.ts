// Dependency-free role helpers (no better-auth): safe for every client bundle.
// Web/native/extension shells import these from `@hype/auth/role-rank`, so a
// role check never pulls Better Auth's access-control code into first-load JS.
// `role-rank.test.ts` keeps this file import-free.

/**
 * Site roles (stored on `user.role` by the Better Auth admin plugin).
 * Legacy mapping (`role.flags`): 'o' → mod, 'b' → admin, 'z' → root.
 */
export const ROLES = ["user", "mod", "admin", "root"] as const;
export type Role = (typeof ROLES)[number];

const ROLE_RANK: Record<Role, number> = { admin: 2, mod: 1, root: 3, user: 0 };

/** Normalise an unknown role string ("admin,mod" lists allowed) to the highest known role. */
export function highestRole(role: string | null | undefined): Role {
	let best: Role = "user";
	for (const part of (role ?? "").split(",")) {
		const r = part.trim() as Role;
		if (r in ROLE_RANK && ROLE_RANK[r] > ROLE_RANK[best]) {
			best = r;
		}
	}
	return best;
}

/** True when `role` is at least `min` (user < mod < admin < root). */
export const hasRole = (role: string | null | undefined, min: Role): boolean =>
	ROLE_RANK[highestRole(role)] >= ROLE_RANK[min];

/** True when `role` ranks strictly above `other` (e.g. may moderate them). */
export const outranks = (
	role: string | null | undefined,
	other: string | null | undefined
): boolean => ROLE_RANK[highestRole(role)] > ROLE_RANK[highestRole(other)];

/**
 * Matches a stored `user.role` that contains a staff role (mod+), including
 * comma lists like "user,mod". For Mongo `{ role: { $regex } }` counts/lists.
 */
export const STAFF_ROLE_PATTERN = /(^|,)\s*(mod|admin|root)\s*(,|$)/;

/** Like `STAFF_ROLE_PATTERN`, for admin+ (admin or root). */
export const ADMIN_ROLE_PATTERN = /(^|,)\s*(admin|root)\s*(,|$)/;

/** Stored roles that never hold a staff role. */
const PLAIN_ROLES = [null, "", "user"];

/**
 * Mongo condition on `user.role` for staff (mod+): `{ role: staffRoleQuery() }`.
 * The regex has no fixed prefix, so on its own it read every key of the
 * `role` index (about 470k plain players on prod); the `$nin` keeps the scan
 * to the few other keys. A fresh object per call, because Mongoose casts
 * filters in place.
 */
export const staffRoleQuery = () => ({
	$nin: PLAIN_ROLES,
	$regex: STAFF_ROLE_PATTERN,
});

/** Like `staffRoleQuery`, for admin+ (admin or root). */
export const adminRoleQuery = () => ({
	$nin: PLAIN_ROLES,
	$regex: ADMIN_ROLE_PATTERN,
});
