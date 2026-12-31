/**
 * Better Auth endpoints browsers must not reach directly. Server code still
 * calls them through `auth.api.*` (no `ctx.request`), where the app's own
 * routes enforce the role hierarchy (`assertCanModerate`, root-only staff).
 * - `/admin/*`: the admin plugin only checks permission statements, not rank
 *   (an admin could make themselves root, a mod could ban root).
 * - `/update-user`: name/avatar come from Steam (`/api/core/settings`).
 * - `/delete-user`, `/change-email`, `/set-password`…: no such flows exist.
 */
const BLOCKED_HTTP_PATHS = [
	"/admin/",
	"/update-user",
	"/delete-user",
	"/change-email",
	"/change-password",
	"/set-password",
	// Devices are listed and signed out through /api/core/sessions.
	"/list-sessions",
	"/revoke-session",
	"/revoke-other-sessions",
	// @better-auth/expo's OAuth bounce: redirects to any https URL and plants
	// an attacker-chosen OAuth state cookie. Unused (the native app signs in
	// with Steam PKCE), so it is an open redirect from our origin only.
	"/expo-authorization-proxy",
	// Discord and GitHub are linked to a Steam account (/link-social), never
	// used to sign in: Steam (/sign-in/steam) is the only way in.
	"/sign-in/social",
	// Login with Titan (#539): apps and consents are managed by
	// /api/oauth-apps, which checks the owner and our own limits. Only
	// authorize, consent, token, userinfo, introspect and revoke stay open.
	"/oauth2/client/",
	"/oauth2/continue",
	"/oauth2/create-client",
	"/oauth2/delete-client",
	"/oauth2/delete-consent",
	"/oauth2/end-session",
	"/oauth2/get-client",
	"/oauth2/get-consent",
	"/oauth2/public-client",
	"/oauth2/register",
	"/oauth2/update-client",
	"/oauth2/update-consent",
	// The jwt plugin's session token: nothing of ours reads one.
	"/token",
];

/** Exported for tests. */
export const isBlockedAuthPath = (
	path: string,
	body?: unknown
): "not-found" | "forbidden" | null => {
	if (BLOCKED_HTTP_PATHS.some((p) => path === p || path.startsWith(p))) {
		return "not-found";
	}
	// Steam is the account; it can never be unlinked. Discord and GitHub are
	// unlinked through DELETE /api/core/settings/connections/:provider, which
	// also refreshes the in-game tag, so Better Auth's own route stays closed.
	if (path === "/unlink-account") {
		return (body as { providerId?: unknown } | undefined)?.providerId ===
			"steam"
			? "forbidden"
			: "not-found";
	}
	return null;
};
