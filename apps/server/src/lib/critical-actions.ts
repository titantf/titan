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
	// Which role may use a staff feature (#498).
	"PUT /api/admin/access/:key",
	// Everything a player owns, to another Steam account (#246).
	"POST /api/admin/users/:id/move",
	"PUT /api/admin/staff/:id",
]);

/** Staff reads that hand out player data, server files or a sponsor's upload. */
export const CRITICAL_READS: ReadonlySet<string> = new Set([
	"GET /api/legends/admin/ledger/:slot",
	"GET /api/servers/admin/hosts/:id/files/content",
	"GET /api/servers/admin/hosts/:id/files/download",
	"GET /api/servers/admin/sponsored-maps/:id/files/:name",
	"GET /api/servers/admin/sponsored-plugins/:id/files/:index",
]);

export const ROUTINE: ReadonlySet<string> = new Set([
	// The staff desk: applications, reviews, notes, previews.
	"PATCH /api/admin/applications/:id",
	"PATCH /api/admin/ban-appeals/:number",
	"PATCH /api/admin/sponsorships/:id",
	"POST /api/admin/activity/:id/followup",
	"POST /api/admin/activity/:id/review",
	"POST /api/admin/applications",
	"POST /api/admin/ban-appeals",
	"POST /api/admin/ban-appeals/:number/decide",
	"POST /api/admin/ban-appeals/:number/notes",
	"POST /api/admin/ban-appeals/:number/replies",
	"POST /api/admin/ban-reviews/:id/decide",
	"POST /api/admin/ban-reviews/:id/vote",
	// The staff board: a status or a label, and the same route puts it back.
	"POST /api/admin/board/move",
	"POST /api/admin/feeds/picture",
	"POST /api/admin/preview",
	"POST /api/admin/sponsorships",
	// One part of a map file; the add itself asks (titantf/titan#1489).
	"POST /api/servers/admin/map-uploads/part",
	// One MvM run on or off the records (#1831): the same route puts it back.
	"POST /api/admin/mission-runs/:id/valid",
	// The staff vote on the Workshop, and what is put to it: nothing goes live
	// before the vote accepts it (#1824).
	"POST /api/admin/workshop-reviews/:id/decide",
	"POST /api/admin/workshop-reviews/:id/vote",
	"POST /api/servers/admin/balance/:list",
	"POST /api/workshop/submissions/:id/review",
	"PUT /api/inventory/admin/items/from-submission/:submissionId",
	"PUT /api/servers/admin/balance/suggestions/:id/proposal",
	"PUT /api/servers/admin/mission-submissions/:id/proposal",
	// One player at a time.
	"DELETE /api/admin/users/:id/creator/:platform",
	"PATCH /api/admin/users/:id/creator",
	"POST /api/admin/shadow-bans/:id/lift",
	"POST /api/admin/strikes/:id/confirm",
	"POST /api/admin/strikes/:id/remove",
	"POST /api/admin/trade-bans/:id/appeal",
	"POST /api/admin/trade-bans/:id/lift",
	"POST /api/admin/trade-ratings/:id/remove",
	"POST /api/admin/users/:id/ban",
	"POST /api/admin/users/:id/revoke-sessions",
	"POST /api/admin/users/:id/season-excluded",
	"POST /api/admin/users/:id/shadow-bans",
	"POST /api/admin/users/:id/strikes",
	"POST /api/admin/users/:id/trade-bans",
	"POST /api/admin/users/:id/unban",
	"POST /api/birthday-gifts/admin/gifts/:id/return",
	// One member's boost off one server (#429).
	"POST /api/servers/boosts/:id/remove",
	// A figure copied from an ad network's report (#953): it pays nobody, and
	// the staff log keeps the old numbers, so anyone can type them in again.
	"DELETE /api/admin/ad-earnings/figures/:id",
	"PUT /api/admin/ad-earnings/figures",
	// Recounting and checking: changes no balance.
	"POST /api/admin/economy/snapshot",
	"POST /api/admin/ledger-check/run",
	"POST /api/progression/admin/quests/preview",
	"POST /api/servers/admin/mission-pools/check",
	"POST /api/stats/statistics/refresh",
	// Chat, forum and social posts, one at a time.
	"DELETE /api/chat/messages/:id",
	"PATCH /api/forum/categories/:id",
	"PATCH /api/forum/staff/threads/:id",
	"PATCH /api/forum/threads/:id/moderation",
	"POST /api/chat/emotes/:id/approve",
	"POST /api/chat/emotes/:id/reject",
	"POST /api/forum/categories",
	"POST /api/forum/staff/categories/reorder",
	"POST /api/forum/staff/replies/:id/remove",
	"POST /api/forum/staff/replies/:id/restore",
	"POST /api/forum/staff/threads/:id/remove",
	"POST /api/forum/staff/threads/:id/restore",
	"POST /api/market/posts/admin/:id/close",
	"POST /api/social/staff/content/:kind/:id/remove",
	"POST /api/social/staff/content/:kind/:id/restore",
	"DELETE /api/social/staff/posts/:id/highlight",
	"PUT /api/social/staff/posts/:id/pin",
	"PUT /api/tf2/trading/moderation/posts/:id/visibility",
	// Guilds, factions, player contracts and hire jobs.
	"PATCH /api/factions/admin/:id",
	"PATCH /api/guilds/admin/:id",
	"POST /api/challenge-cards/admin/:id/remove",
	"POST /api/hire/admin/jobs/:id/end",
	"POST /api/player-contracts/admin/:id/approve",
	"POST /api/player-contracts/admin/:id/reject",
	"POST /api/player-contracts/admin/:id/takedown",
	"POST /api/sponsored-quests/admin/:id/approve",
	"POST /api/sponsored-quests/admin/:id/reject",
	"POST /api/sponsored-quests/admin/:id/takedown",
	// Updates, blog posts and events.
	"PATCH /api/events/calendar/:id",
	"PATCH /api/servers/admin/map-requests/:id",
	"PATCH /api/social/blog/:id",
	"PATCH /api/social/patches/:number",
	"PATCH /api/social/staff/blog/:id/state",
	"PATCH /api/social/staff/patches/:number/state",
	"POST /api/admin/chat-replace",
	"POST /api/admin/daily-quotes",
	"POST /api/admin/seasonal-events",
	"POST /api/admin/sponsor-lines",
	"POST /api/admin/sponsor-lines/:id/remove",
	"POST /api/events/:id/approve",
	"POST /api/events/:id/feedback/:feedbackId/remove",
	"POST /api/events/:id/restore",
	"POST /api/events/calendar",
	"POST /api/social/blog",
	"POST /api/social/patches",
	"POST /api/social/staff/blog-drafts/:id/publish",
	"POST /api/social/staff/blog-drafts/:id/reject",
	"POST /api/updates/admin",
	"POST /api/updates/admin/:id/end",
	"POST /api/updates/admin/:id/hide",
	"PUT /api/admin/chat-replace/:id",
	"PUT /api/admin/daily-quotes/:id",
	"PUT /api/admin/seasonal-events/:id",
	"PUT /api/admin/sponsor-lines/:id",
	"PUT /api/updates/admin/:id",
	"DELETE /api/admin/chat-replace/:id",
	"DELETE /api/admin/daily-quotes/:id",
	"PUT /api/social/staff/blog-writers/:userId",
	"DELETE /api/social/staff/blog-writers/:userId",
	"DELETE /api/updates/admin/:id",
	// Support tickets, public topics, bug reports and player reports.
	"PATCH /api/support/admin/bug-reports/:number",
	"PATCH /api/support/admin/reports/:number",
	"PATCH /api/support/admin/topics/:number",
	"POST /api/support/admin/bug-reports",
	"POST /api/support/admin/reports",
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
	"DELETE /api/contests/admin/:id",
	"DELETE /api/gallery/submissions/admin/bans/:userId",
	"DELETE /api/gallery/submissions/admin/map-pictures/:key/thumbnail",
	"DELETE /api/workshop/filters/:id",
	"POST /api/contests/admin",
	"POST /api/contests/admin/entries/:id/remove",
	"POST /api/gallery/submissions/admin/:id/accept",
	"POST /api/gallery/submissions/admin/:id/reject",
	"POST /api/gallery/submissions/admin/:id/take-down",
	"POST /api/gallery/submissions/admin/pictures/:set/:key/take-down",
	"POST /api/servers/admin/mission-submissions/:id/changes",
	"POST /api/workshop/collections/:id/takedown",
	// A name or description a player wrote on an item (#1358).
	"POST /api/inventory/items/:id/custom-description/takedown",
	"POST /api/inventory/items/:id/custom-name/takedown",
	"POST /api/workshop/filters",
	"POST /api/workshop/submissions/:id/publish/retry",
	"POST /api/workshop/votes/:id/accept",
	"PUT /api/contests/admin/:id",
	"PUT /api/gallery/submissions/admin/bans/:userId",
	"PUT /api/gallery/submissions/admin/map-pictures/:key/thumbnail",
	"PUT /api/workshop/collections/:id/featured",
	"PUT /api/workshop/votes/:id/bets",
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
		"DELETE /api/admin/ban-appeals/:number",
		"DELETE /api/admin/seasonal-events/:id",
		"DELETE /api/admin/sponsorships/:id",
		"DELETE /api/factions/admin/:id",
		"DELETE /api/forum/categories/:id",
		"DELETE /api/guilds/admin/:id",
		"DELETE /api/support/admin/bug-reports/:number",
		"DELETE /api/support/admin/reports/:number",
		"DELETE /api/workshop/submissions/:id",
		"DELETE /api/workshop/uploads/:id",
		"POST /api/forum/staff/bulk",
		"POST /api/social/staff/content/bulk",
	],
	"giving or removing items, credits and titles": [
		// The winner of a Titan auction gets a new copy of its item (#244).
		"* /api/admin/auctions",
		"* /api/admin/auctions/*",
		"* /api/inventory/admin/*",
		"DELETE /api/admin/users/:id/community-titles/:title",
		"DELETE /api/admin/users/:id/levels/:role",
		"POST /api/admin/community-titles",
		"POST /api/admin/users/:id/balance",
		"POST /api/admin/users/:id/move",
		"POST /api/admin/users/:id/move/resume",
		"POST /api/chemistry/admin/grants",
		// A guild, with its land and its place on the boards (#3030).
		"POST /api/guilds/admin/:id/owner",
		"POST /api/titles/admin/:id/revoke",
		"PUT /api/admin/users/:id/community-titles/:title",
		"PUT /api/admin/users/:id/levels/:role",
		"PUT /api/titles/admin/maniacs",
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
		"* /api/admin/hunts",
		"* /api/admin/hunts/*",
		"* /api/advent/admin/*",
		// A goal that is lowered can be met at once, which pays its chests.
		"* /api/challenges/community/admin/*",
		"* /api/commerce/admin/*",
		"* /api/legends/admin/*",
		"* /api/progression/admin/*",
		"* /api/support/admin/startups/*",
		// The rewards per place, and when they are given (#108).
		"* /api/tournaments/admin",
		"* /api/tournaments/admin/*",
		"* /api/tradebot/admin/*",
		// Ending Black vs White gives the leading side its reward (#380).
		"* /api/tug-of-war/admin/*",
		// Moving the end of a season pays its prizes when that moment passes.
		"PATCH /api/admin/event-dates/:key",
		// Paid to whoever cracks the safe (#382).
		"POST /api/casino/admin/safe/bonus",
		"POST /api/secret-santa/admin/cancel",
		"PUT /api/admin/tickets/settings",
		// What every player trade costs (#147).
		"PUT /api/admin/trade-tax",
		"PUT /api/admin/withdrawals/settings",
		"PUT /api/admin/workshop-reviews/settings",
		"PUT /api/challenges/factory/reward-limits",
		// The steps and prizes of a campaign players may be on (#2089).
		"PUT /api/challenges/factory/sets/:id/content",
		"PUT /api/events/admin/fee",
		"PUT /api/hire/admin/settings",
	],
	"server commands, files and restarts": ["* /api/servers/admin/*"],
	"site settings and jobs": [
		"* /api/content/packs",
		"* /api/content/packs/*",
		// Puts six events on the calendar, or takes them off (#385).
		"* /api/admin/family-photo",
		"* /api/admin/family-photo/*",
		// Every server at once gives more XP (#1973).
		"* /api/admin/storms/*",
		// Takes back a flag or an address ban, which ask too.
		"POST /api/admin/logs/:id/undo",
		"POST /api/admin/sponsor-lines/:id/approve",
		"POST /api/contests/admin/:id/confirm",
		"POST /api/jobs/*",
		"PUT /api/admin/alerts/:key",
		"PUT /api/admin/flags/:key",
		"PUT /api/admin/promos/:key",
		"PUT /api/forum/staff/settings",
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
