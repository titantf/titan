import { highestRole } from "@hype/auth/role-rank";

const CONSOLE_NAMES = {
	admin: "Admin Console",
	mod: "Moderator Console",
	root: "Owner Console",
	user: "Staff Console",
} as const;

/**
 * What the staff console is called for one staff role (titan#1554): under
 * "TITAN" in its header, on the account menu's link and in the labels screen
 * readers hear, so the name is the same everywhere.
 */
export const consoleName = (role: string | null | undefined): string =>
	CONSOLE_NAMES[highestRole(role)];
