// On its own, away from the old addresses in legacy-redirects.ts: the menus use
// these links on every page, and the tables would travel with them.
// No path aliases: next.config.ts loads it (through legacy-redirects.ts).

/** Off-site targets linked from the web app and the docs. */
export const EXTERNAL_LINKS = {
	/** The community Discord (the legacy `/discord` short link's invite). */
	discord: "https://discord.gg/VxPwYfXduh",
	/** Steam group. */
	steamGroup: "https://steamcommunity.com/groups/titantf",
} as const;
