// The staff console's one search (#1126): GET /api/admin/search?q= finds
// players, their orders, items, game servers, support tickets, reports, bug
// issues, staff applications, sponsorship requests, server orders, Titanium
// requests, map requests, ban appeals, ban reviews and invoices, each group
// only for the roles that may open it. The console adds its own pages and
// settings on the client (admin-search-index.ts).

/** Result groups in the order the search shows them. */
export const ADMIN_SEARCH_KINDS = [
	"players",
	"orders",
	"items",
	"servers",
	"tickets",
	"reports",
	"issues",
	"applications",
	"sponsorships",
	"serverOrders",
	"titanium",
	"mapRequests",
	"appeals",
	"reviews",
	"invoices",
] as const;

export type AdminSearchKind = (typeof ADMIN_SEARCH_KINDS)[number];

/** Group names, as the search lists them. */
export const ADMIN_SEARCH_TITLES: Record<AdminSearchKind, string> = {
	appeals: "Ban appeals",
	applications: "Staff applications",
	invoices: "Server invoices",
	issues: "Issues",
	items: "Items",
	mapRequests: "Map requests",
	orders: "Shop orders",
	players: "Players",
	reports: "Player reports",
	reviews: "Ban votes",
	serverOrders: "Server orders",
	servers: "Game servers",
	sponsorships: "Creator videos",
	tickets: "Support tickets",
	titanium: "Titanium requests",
};

/** A query needs this many characters; a ticket or invoice number less. */
export const ADMIN_SEARCH_MIN = 2;
export const ADMIN_SEARCH_MAX = 64;
/** Most results per group. */
export const ADMIN_SEARCH_GROUP_LIMIT = 5;

export interface AdminSearchHit {
	/** The staff page it opens (a deep link, with #anchor where it has one). */
	href: string;
	id: string;
	/** An avatar or item picture. */
	image?: string;
	/** The player a result is about: their flair and level are read by it. */
	steamId?: string;
	/** A second line: a SteamID, a status, an address. */
	sub?: string;
	title: string;
}

export interface AdminSearchGroup {
	items: AdminSearchHit[];
	kind: AdminSearchKind;
	title: string;
}

export interface AdminSearchResult {
	/** Only groups with results, in ADMIN_SEARCH_KINDS order. */
	groups: AdminSearchGroup[];
	q: string;
}

/** The id of a server's row on /admin/servers, for the search to jump to. */
export const adminServerAnchor = (id: string): string => `server-${id}`;

const RECORD_NUMBER = /^#?(\d{1,9})$/;

/** A bare ticket or invoice number ("#123" or "123"), else null. */
export function recordNumberOf(q: string): number | null {
	const match = RECORD_NUMBER.exec(q.trim());
	return match ? Number(match[1]) : null;
}
