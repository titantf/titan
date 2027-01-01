/**
 * The tabs of a player's staff page (#1702), each with its own address:
 * /admin/users/:id is the overview, the others are pages under it. The one
 * list behind the tabs and their titles; the console search leaves them out,
 * as they need a player.
 */
export const PLAYER_TABS = [
	"overview",
	"economy",
	"moderation",
	"account",
	"staff",
] as const;

export type PlayerTab = (typeof PLAYER_TABS)[number];

export const PLAYER_TAB_LABEL: Record<PlayerTab, string> = {
	account: "Account",
	economy: "Economy",
	moderation: "Moderation",
	overview: "Overview",
	staff: "Staff",
};

/** The address of one tab of a player's staff page. */
export const playerTabPath = (id: string, tab: PlayerTab) =>
	tab === "overview" ? `/admin/users/${id}` : `/admin/users/${id}/${tab}`;

/** The staff page of a Steam account, also without a titan.tf account (#6454). */
export const steamAccountPath = (steamId: string) =>
	`/admin/users/steam/${steamId}`;

const pageOf = (id: string, tab: PlayerTab) => ({
	path: playerTabPath(id, tab),
	title: tab === "overview" ? "Player" : `${PLAYER_TAB_LABEL[tab]} · Player`,
});

/** The pages of one player, as `usePageTab` wants them. */
export const playerPages = (id: string) => ({
	account: pageOf(id, "account"),
	economy: pageOf(id, "economy"),
	moderation: pageOf(id, "moderation"),
	overview: pageOf(id, "overview"),
	staff: pageOf(id, "staff"),
});
