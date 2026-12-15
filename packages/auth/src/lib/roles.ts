import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/admin/access";

export {
	ADMIN_ROLE_PATTERN,
	adminRoleQuery,
	hasRole,
	highestRole,
	outranks,
	ROLES,
	type Role,
	STAFF_ROLE_PATTERN,
	staffRoleQuery,
} from "../role-rank";

export const ac = createAccessControl(defaultStatements);

/**
 * Permission statements for the Better Auth admin plugin. Its HTTP routes are
 * blocked (see `isBlockedAuthPath`); these only gate the server-side
 * `auth.api.*` calls the app makes after its own rank checks:
 * - mod: ban/unban (the routes write Ban rows + the user mirror directly;
 *   the statement stays for scripts using `auth.api.banUser`)
 * - admin: + revoke sessions (`/api/admin/users/:id/revoke-sessions`)
 * - root: everything (staff role changes use `setRole`).
 * Keep these minimal: anything granted here is what a compromised mod/admin
 * session could do if a route were ever exposed again. The full staff tool
 * matrix (which role may use which console page) is docs/staff-roles.md.
 */
export const roles = {
	admin: ac.newRole({
		session: ["revoke"],
		user: ["ban"],
	}),
	mod: ac.newRole({
		session: [],
		user: ["ban"],
	}),
	root: ac.newRole({
		session: [...defaultStatements.session],
		user: [...defaultStatements.user],
	}),
	user: ac.newRole({ session: [], user: [] }),
};
