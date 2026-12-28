// The staff pages that hold a player's records, already filtered to them
// (#1702). Pure (bun-tested in player-links.test.ts). A link shows only to
// staff who may open its page.
import { hasRole, type Role } from "@hype/auth/role-rank";

import type { PlayerTab } from "@/config/player-pages";
import { profileTabHref } from "@/config/profile-pages";
import { playerBansHref } from "@/lib/ban-board";

export interface PlayerLink {
	/** What the page lists, in a few words. */
	hint: string;
	href: string;
	label: string;
	minRole: Role;
	tab: Exclude<PlayerTab, "overview">;
}

const query = (path: string, params: Record<string, string>) =>
	`${path}?${new URLSearchParams(params)}`;

/** The player's ledger, on one currency when given. */
export const ledgerHref = (id: string, currency?: string) =>
	currency
		? query(`/admin/commerce/ledger/${id}`, { currency })
		: `/admin/commerce/ledger/${id}`;

/** What this staff member did, in the staff audit log. */
export const staffLogHref = (id: string) => query("/admin/logs", { actor: id });

const byId = (id: string): PlayerLink[] => [
	{
		hint: "Every balance change",
		href: ledgerHref(id),
		label: "Ledger",
		minRole: "admin",
		tab: "economy",
	},
	{
		hint: "Every item that came and went",
		href: `/admin/commerce/ledger/${id}/items`,
		label: "Item changes",
		minRole: "admin",
		tab: "economy",
	},
	{
		hint: "Exchange orders",
		href: `/admin/commerce/orders/${id}`,
		label: "Orders",
		minRole: "admin",
		tab: "economy",
	},
	{
		hint: "Reversed on Steam; the page has every other state",
		href: query("/admin/trade-bot/problem-trades", {
			user: id,
			view: "reversed",
		}),
		label: "Problem trades",
		minRole: "admin",
		tab: "economy",
	},
	{
		hint: "Everything they wrote to support",
		href: query("/admin/support/tickets", { status: "all", user: id }),
		label: "Support tickets",
		minRole: "mod",
		tab: "account",
	},
	{
		hint: "Players and content they reported",
		href: query("/admin/reports", { reporter: id, status: "all" }),
		label: "Reports they made",
		minRole: "mod",
		tab: "moderation",
	},
	{
		hint: "Bugs they reported",
		href: query("/admin/bug-reports", { reporter: id, status: "all" }),
		label: "Bug reports",
		minRole: "mod",
		tab: "account",
	},
	{
		hint: "Posts and comments",
		href: query("/admin/posts", { author: id }),
		label: "Posts",
		minRole: "mod",
		tab: "account",
	},
	{
		hint: "Forum threads they started",
		href: query("/admin/forum", { author: id }),
		label: "Forum threads",
		minRole: "mod",
		tab: "account",
	},
	{
		hint: "Everything they did as staff",
		href: staffLogHref(id),
		label: "Their staff actions",
		minRole: "admin",
		tab: "staff",
	},
];

const bySteamId = (steamId: string): PlayerLink[] => [
	{
		hint: "Items they have now",
		href: profileTabHref(steamId, "inventory"),
		label: "Inventory",
		minRole: "mod",
		tab: "economy",
	},
	{
		hint: "Keys and metal sent to the trade bot",
		href: query("/admin/trade-bot/received-items", { pq: steamId }),
		label: "Trades with the bot",
		minRole: "admin",
		tab: "economy",
	},
	{
		hint: "Orders waiting for the trade bot",
		href: query("/admin/trade-bot", { q: steamId }),
		label: "Trade bot orders",
		minRole: "admin",
		tab: "economy",
	},
	{
		hint: "Supply Store orders",
		href: query("/admin/supply/orders", { player: steamId }),
		label: "Supply Store",
		minRole: "admin",
		tab: "economy",
	},
	{
		hint: "Every ban on the public Ban Board",
		href: playerBansHref(steamId),
		label: "Bans",
		minRole: "mod",
		tab: "moderation",
	},
	{
		hint: "What they wrote against a ban",
		href: query("/admin/ban-appeals", { q: steamId }),
		label: "Ban appeals",
		minRole: "mod",
		tab: "moderation",
	},
	{
		hint: "Open staff votes about them",
		href: query("/admin/ban-reviews", { q: steamId }),
		label: "Ban votes",
		minRole: "mod",
		tab: "moderation",
	},
	{
		hint: "Audit log rows that name them",
		href: query("/admin/logs", { q: steamId }),
		label: "Staff actions on them",
		minRole: "admin",
		tab: "moderation",
	},
	{
		hint: "Servers they sponsor",
		href: query("/admin/support/servers", { q: steamId }),
		label: "Sponsored servers",
		minRole: "root",
		tab: "account",
	},
	{
		hint: "Their applications for the team",
		href: query("/admin/applications", { applicant: steamId }),
		label: "Staff applications",
		minRole: "mod",
		tab: "staff",
	},
];

/** Every page about this player that the viewer may open. */
export function playerLinks(
	{ id, steamId }: { id: string; steamId: string | null },
	viewerRole: string
): PlayerLink[] {
	return [...(steamId ? bySteamId(steamId) : []), ...byId(id)].filter((link) =>
		hasRole(viewerRole, link.minRole)
	);
}
