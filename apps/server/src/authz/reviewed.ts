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
			"launcher",
			"favorite-servers",
			"sponsor-line",
		].map((p) => [
			`game GET /api/game/v1/players/:steamId64/${p}`,
			"player not present on the server (403 NOT_PRESENT)",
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
	"POST /api/coinflip/stake-items/quote":
		"read-only price quote of the caller's own inventory items",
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
	"DELETE /api/events/comments/:commentId": "author/staff only",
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
	"POST /api/workshop/submissions/:id/close": "owner/staff only",
	"DELETE /api/workshop/votes/:id": "owner/staff only",
	"PATCH /api/workshop/votes/:id": "owner/staff only",
	"POST /api/workshop/votes/:id/close": "owner/staff only",
};
