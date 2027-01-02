// The reviewed exceptions of the gate matrix (matrix.test.ts): mismatches
// that are understood and user-reachable mutations without a rate limit.
// Every entry needs its reason; anything new must be fixed or justified here.

/**
 * Mismatches that are understood. Key: `<persona> <METHOD> <path>`. Each one is
 * either a finding (authz-*) or a documented reason (handler-level checks).
 */
export const KNOWN: Record<string, string> = {
	// Handler-level checks on routes every signed-in user reaches.
	"userA PATCH /api/core/settings/plus": "Titan+ required (handler, 403)",
	"userB PATCH /api/core/settings/plus": "Titan+ required (handler, 403)",
	"native PATCH /api/core/settings/plus": "Titan+ required (handler, 403)",
	"motd PATCH /api/core/settings/plus": "Titan+ required (handler, 403)",
	...Object.fromEntries(
		[
			"inventory",
			"inventory/:inventoryId",
			"networth",
			"farm",
			"farm/perks",
			"launcher",
			"favorite-servers",
			"sponsor-line",
			"cart",
			"weapons",
			"pets",
			"pets/trips",
			"tf2-loadouts",
			"loadout/presets",
			"gifts",
			"offers",
			"guild",
			"guild-invites",
			"inbox",
			"messages",
			"messages/find",
			"messages/:partnerId",
			"new-settings",
			"party",
			"party/chat",
			"party/wants",
			"votes",
			"votes/:voteId",
			"challenge-cards",
		].map((p) => [
			`game GET /api/game/v1/players/:steamId64/${p}`,
			"player not present on the server (403 NOT_PRESENT)",
		])
	),
	"game POST /api/game/v1/players/:steamId64/auto-seed/stop":
		"player not present on the server (403 NOT_PRESENT)",
	// A banned player's own appeal: a ban token in the body stands in for the
	// session, so the body is read first and the empty one of the probe is
	// refused for that. Without a token and a session the handler answers 401
	// (routes/core/ban-appeal.routes.test.ts, "refused").
	...Object.fromEntries(
		["anon", "game"].flatMap((p) =>
			["appeal", "appeal/replies"].map((path) => [
				`${p} POST /api/core/bans/${path}`,
				"the body is checked before the ban token (400 VALIDATION_ERROR)",
			])
		)
	),
	// Moderators have no live console until an owner allows it (#1748):
	// routes/servers/admin/console.routes.test.ts and
	// console-messages.routes.test.ts (#2906) test who gets in.
	"mod GET /api/servers/admin/console/servers":
		"moderators need an owner's yes (handler, 403 CONSOLE_NOT_ALLOWED)",
	"mod GET /api/servers/admin/console/messages":
		"moderators need an owner's yes (handler, 403 CONSOLE_NOT_ALLOWED)",
	// Without Titan+ nobody puts an own profile theme (#1783), nameplate, avatar
	// frame or name style (#1630) on. Who can is tested in
	// routes/flair-designs.routes.test.ts and routes/flair-pieces.routes.test.ts.
	...Object.fromEntries(
		["userA", "userB", "mod", "admin", "root", "native"].flatMap((p) =>
			["designs", "pieces"].map((path) => [
				`${p} POST /api/flair/${path}/:id/wear`,
				"Titan+ required (handler, 403 PLUS_REQUIRED)",
			])
		)
	),
	// The probed player has no Steam trade link and takes no offers, so the
	// handler refuses everyone who got past requireUser (#1738). Who gets the
	// link is tested in routes/market/trade-offer-options.routes.test.ts.
	...Object.fromEntries(
		["userA", "userB", "mod", "admin", "root", "native"].map((p) => [
			`${p} GET /api/market/trades/steam/:steamId`,
			"the player takes no Steam offers from the caller (403 OFFERS_CLOSED)",
		])
	),
};

/**
 * User-reachable mutations without any rateLimit(): each reviewed (own-row
 * writes, idempotent toggles, owner-only actions). Anything new must be
 * limited or justified here.
 */
export const REVIEWED_UNLIMITED: Record<string, string> = {
	"DELETE /api/chat/emotes/:id":
		"owner/staff delete of own emote (creation is limited)",
	"POST /api/core/notifications/read": "own rows only, bounded (200 ids)",
	"POST /api/core/notifications/viewed": "own rows only",
	"DELETE /api/core/sessions/:id": "own sessions only",
	"PATCH /api/core/sessions/:id": "own device nickname",
	"POST /api/core/sessions/revoke-others": "own sessions only",
	"PATCH /api/core/settings/customization":
		"own profile settings (whitelisted values)",
	"PATCH /api/core/settings/game": "own in-game settings",
	"PATCH /api/core/settings/general":
		"own profile text (unique username index)",
	"PATCH /api/core/settings/plus": "own Titan+ cosmetics",
	"PATCH /api/core/settings/privacy": "own privacy flags",
	"POST /api/core/setup/complete": "own onboarding flag",
	"POST /api/events/:id/delete": "host/staff only; creation is limited",
	"DELETE /api/forum/comments/:id": "author/staff only",
	"DELETE /api/forum/threads/:id": "author/staff only",
	"POST /api/forum/threads/:id/view": "deduplicated per user and thread",
	"DELETE /api/social/comments/:id": "author/staff only",
	"DELETE /api/social/posts/:id": "author/staff only",
	"PUT /api/social/posts/:id/subscription":
		"explicit-state toggle of own subscription",
	"DELETE /api/social/profiles/comments/:id": "author/wall owner/staff only",
	"POST /api/support/startups/servers/:number/cancel":
		"owner only, state transition",
	"POST /api/support/startups/servers/:number/resume":
		"owner only, state transition",
	"POST /api/support/tickets/:number/close":
		"owner only; Discord alert only on change, reopening needs a (limited) reply",
	"POST /api/tradebot/orders/:id/cancel": "owner only",
	"POST /api/workshop/designer/assist":
		"off without its key, and says so before the limit; on: 10 an hour each and a daily total (assist.routes.test.ts)",
	"POST /api/workshop/submissions/:id/close": "owner/staff only",
	"DELETE /api/workshop/votes/:id": "owner/staff only",
	"PATCH /api/workshop/votes/:id": "owner/staff only",
	"POST /api/workshop/votes/:id/close": "owner/staff only",
};
