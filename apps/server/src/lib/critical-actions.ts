// Which staff actions ask "confirm it's you" (#484). Read by the guard in
// lib/staff-gate.ts for every staff route:
// - ALWAYS: asks every time, no quiet time.
// - ROUTINE: daily work on one post, ticket or player that another staff
//   member can undo. Never asks.
// - every other staff mutation is critical: asks, then stays quiet for 30
//   minutes on that session. A route nobody thought about is critical too.
// critical-actions.test.ts walks the route table: a new staff mutation must
// be in ROUTINE or under a CRITICAL_AREAS entry, and no entry may be stale.

export type ActionClass = "always" | "critical" | "routine";

export const ALWAYS_ASK: ReadonlySet<string> = new Set([
	"DELETE /api/admin/staff/:id",
	"POST /api/admin/staff/:id/two-step/reset",
	"PUT /api/admin/staff/:id",
]);

/** Staff reads that hand out player data or server files. */
export const CRITICAL_READS: ReadonlySet<string> = new Set([
	"GET /api/legends/admin/ledger/:slot",
	"GET /api/servers/admin/hosts/:id/files/content",
	"GET /api/servers/admin/hosts/:id/files/download",
]);

export const ROUTINE: ReadonlySet<string> = new Set([
	// The staff desk: applications, reviews, notes, previews.
	"PATCH /api/admin/applications/:id",
	"PATCH /api/admin/sponsorships/:id",
	"POST /api/admin/activity/:id/followup",
	"POST /api/admin/activity/:id/review",
	"POST /api/admin/applications",
	"POST /api/admin/ban-reviews/:id/decide",
	"POST /api/admin/ban-reviews/:id/vote",
	"POST /api/admin/feeds/picture",
	"POST /api/admin/preview",
	"POST /api/admin/sponsorships",
	// One player at a time.
	"DELETE /api/admin/users/:id/creator/:platform",
	"PATCH /api/admin/users/:id/creator",
	"POST /api/admin/strikes/:id/confirm",
	"POST /api/admin/strikes/:id/remove",
	"POST /api/admin/users/:id/ban",
	"POST /api/admin/users/:id/revoke-sessions",
	"POST /api/admin/users/:id/season-excluded",
	"POST /api/admin/users/:id/strikes",
	"POST /api/admin/users/:id/unban",
	"POST /api/birthday-gifts/admin/gifts/:id/return",
	// Recounting and checking: changes no balance.
	"POST /api/admin/economy/snapshot",
	"POST /api/admin/ledger-check/run",
	"POST /api/servers/admin/mission-pools/check",
	"POST /api/stats/statistics/refresh",
	// Chat, forum and social posts, one at a time.
	"DELETE /api/chat/messages/:id",
	"PATCH /api/forum/categories/:id",
	"PATCH /api/forum/staff/threads/:id",
	"PATCH /api/forum/threads/:id/moderation",
	"POST /api/forum/categories",
	"POST /api/forum/staff/categories/reorder",
	"POST /api/forum/staff/replies/:id/remove",
	"POST /api/forum/staff/replies/:id/restore",
	"POST /api/forum/staff/threads/:id/remove",
	"POST /api/forum/staff/threads/:id/restore",
	"POST /api/market/posts/admin/:id/close",
	"POST /api/social/staff/content/:kind/:id/remove",
	"POST /api/social/staff/content/:kind/:id/restore",
	"POST /api/tf2/trading/moderation/comments/:id/delete",
	"PUT /api/social/staff/posts/:id/pin",
	"PUT /api/tf2/trading/moderation/comments/:id/visibility",
	"PUT /api/tf2/trading/moderation/posts/:id/visibility",
	// Guilds, factions and player contracts.
	"PATCH /api/factions/admin/:id",
	"PATCH /api/guilds/admin/:id",
	"POST /api/player-contracts/admin/:id/approve",
	"POST /api/player-contracts/admin/:id/reject",
	"POST /api/player-contracts/admin/:id/takedown",
	// News, patch notes, events and help pages.
	"PATCH /api/events/calendar/:id",
	"PATCH /api/servers/admin/map-requests/:id",
	"PATCH /api/servers/admin/news/:id",
	"PATCH /api/social/blog/:id",
	"PATCH /api/social/patches/:number",
	"PATCH /api/social/staff/blog/:id/state",
	"PATCH /api/social/staff/patches/:number/state",
	"PATCH /api/support/admin/help/categories/:id",
	"PATCH /api/support/help/articles/:number",
	"POST /api/admin/seasonal-events",
	"POST /api/admin/sponsor-lines",
	"POST /api/admin/sponsor-lines/:id/remove",
	"POST /api/events/:id/approve",
	"POST /api/events/:id/restore",
	"POST /api/events/calendar",
	"POST /api/servers/admin/news",
	"POST /api/servers/admin/news/:id/end",
	"POST /api/social/blog",
	"POST /api/social/patches",
	"POST /api/support/admin/help/categories",
	"POST /api/support/help/articles/:number/moderate",
	"PUT /api/admin/seasonal-events/:id",
	"PUT /api/admin/sponsor-lines/:id",
	"DELETE /api/servers/admin/news/:id",
	// Support tickets and bug reports.
	"PATCH /api/support/admin/bug-reports/:number",
	"POST /api/support/admin/bug-reports",
	"POST /api/support/admin/tickets/:number/card-designer/accept",
	"POST /api/support/admin/tickets/:number/close",
	"POST /api/support/admin/tickets/:number/github",
	"POST /api/support/admin/tickets/:number/replies",
	"POST /api/support/admin/tickets/:number/report/approve",
	"POST /api/support/admin/tickets/:number/report/restore",
	"POST /api/support/admin/tickets/:number/report/reverse",
	"POST /api/support/admin/tickets/:number/sponsorship/approve",
	// Deleting asks: the handler calls `confirmQuiet` for that one action.
	"POST /api/support/admin/tickets/bulk",
	// Gallery and workshop reviews.
	"DELETE /api/gallery/submissions/admin/bans/:userId",
	"DELETE /api/workshop/filters/:id",
	"POST /api/gallery/submissions/admin/:id/accept",
	"POST /api/gallery/submissions/admin/:id/reject",
	"POST /api/servers/admin/mission-submissions/:id/changes",
	"POST /api/servers/admin/mission-submissions/:id/decline",
	"POST /api/workshop/collections/:id/takedown",
	"POST /api/workshop/filters",
	"POST /api/workshop/submissions/:id/accept",
	"POST /api/workshop/submissions/:id/publish/retry",
	"POST /api/workshop/votes/:id/accept",
	"PUT /api/gallery/submissions/admin/bans/:userId",
	"PUT /api/workshop/collections/:id/featured",
	// Challenge drafts and event settings without prizes in them.
	"PATCH /api/challenges/factory/sets/:id",
	"PATCH /api/secret-santa/admin/minimum",
	"PATCH /api/secret-santa/admin/schedule",
	"POST /api/challenges/factory/challenges",
	"POST /api/challenges/factory/sets",
]);

/**
 * Where the critical actions are, by reason (`METHOD path`, `*` for any
 * method; a trailing `*` covers everything below). Documentation and the
 * test's checklist: the guard itself treats whatever is not ROUTINE as
 * critical.
 */
export const CRITICAL_AREAS: Readonly<Record<string, readonly string[]>> = {
	"bans that hit many players": [
		"POST /api/admin/ip-bans",
		"POST /api/admin/ip-bans/*",
		"PUT /api/admin/ban-reviews/settings",
		"PUT /api/admin/strikes/settings",
	],
	"deleting content": [
		"DELETE /api/admin/applications/:id",
		"DELETE /api/admin/seasonal-events/:id",
		"DELETE /api/admin/sponsorships/:id",
		"DELETE /api/factions/admin/:id",
		"DELETE /api/forum/categories/:id",
		"DELETE /api/guilds/admin/:id",
		"DELETE /api/support/admin/bug-reports/:number",
		"DELETE /api/support/admin/help/categories/:id",
		"DELETE /api/workshop/submissions/:id",
		"DELETE /api/workshop/uploads/:id",
		"POST /api/forum/staff/bulk",
		"POST /api/social/staff/content/bulk",
	],
	"giving or removing items, credits and titles": [
		"* /api/inventory/admin/*",
		"DELETE /api/admin/users/:id/levels/:role",
		"POST /api/admin/tickets/users/:id/adjust",
		"POST /api/admin/users/:id/balance",
		"POST /api/chemistry/admin/grants",
		"POST /api/titles/admin/:id/revoke",
		"PUT /api/admin/users/:id/levels/:role",
	],
	"keys, mailboxes and webhooks": [
		"* /api/admin/email/*",
		"* /api/admin/feeds",
		"* /api/admin/feeds/*",
		"* /api/admin/partner-servers",
		"* /api/admin/partner-servers/*",
		"POST /api/admin/discord/announce",
		"POST /api/game/v1/admin/*",
	],
	"prices, prizes, payments and refunds": [
		"* /api/advent/admin/*",
		"* /api/commerce/admin/*",
		"* /api/legends/admin/*",
		"* /api/progression/admin/*",
		"* /api/support/admin/startups/*",
		"* /api/tradebot/admin/*",
		// Moving the end of a season pays its prizes when that moment passes.
		"PATCH /api/admin/event-dates/:key",
		"POST /api/secret-santa/admin/cancel",
		"PUT /api/admin/tickets/settings",
	],
	"server commands, files and restarts": ["* /api/servers/admin/*"],
	"site settings and jobs": [
		"* /api/content/packs",
		"* /api/content/packs/*",
		"POST /api/admin/sponsor-lines/:id/approve",
		"POST /api/jobs/*",
		"PUT /api/admin/alerts/:key",
		"PUT /api/admin/flags/:key",
		"PUT /api/admin/promos/:key",
	],
};

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/** How one staff route asks. `pattern` is the registered route path. */
export function actionClassOf(
	method: string,
	pattern: string | null
): ActionClass {
	const key = `${method} ${pattern ?? ""}`;
	if (SAFE.has(method)) {
		return CRITICAL_READS.has(method === "HEAD" ? `GET ${pattern ?? ""}` : key)
			? "critical"
			: "routine";
	}
	if (ALWAYS_ASK.has(key)) {
		return "always";
	}
	return ROUTINE.has(key) ? "routine" : "critical";
}

/** True when `area` (an entry of CRITICAL_AREAS) covers `METHOD pattern`. */
export function areaCovers(area: string, route: string): boolean {
	const [areaMethod, areaPath = ""] = area.split(" ");
	const [method, path = ""] = route.split(" ");
	if (areaMethod !== "*" && areaMethod !== method) {
		return false;
	}
	return areaPath.endsWith("/*")
		? path.startsWith(areaPath.slice(0, -1))
		: path === areaPath;
}
