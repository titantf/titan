// Browser-safe entry: client plugins + role helpers shared by web / native / extension.
export {
	ADMIN_ROLE_PATTERN,
	ac,
	hasRole,
	highestRole,
	outranks,
	ROLES,
	type Role,
	roles,
	STAFF_ROLE_PATTERN,
} from "./lib/roles";
export { steamClient } from "./plugins/steam-client";

/** Additional user fields for `inferAdditionalFields(...)` in auth clients. */
export const userAdditionalFields = {
	user: { steamId: { required: false, type: "string" } },
} as const;
