import type { SecurityScheme } from "./route-meta";

const http = (scheme: "basic" | "bearer", description: string) => ({
	description,
	scheme,
	type: "http",
});

/**
 * How a caller shows who they are: `components.securitySchemes` of the OpenAPI
 * document. The two that only Better Auth's own addresses use (`appClient`,
 * `player`) are named in ./openapi-auth.ts.
 */
export const SECURITY_SCHEMES = {
	app: http(
		"bearer",
		"A registered app's own token (`Authorization: Bearer titan_token_…`), from `POST /api/auth/oauth2/token` with `grant_type=client_credentials`."
	),
	appClient: http(
		"basic",
		"A registered app's client ID and client secret, as HTTP Basic."
	),
	bearer: http(
		"bearer",
		"Machine token (`Authorization: Bearer …`): JOBS_SECRET, CI_PATCH_SECRET, DISCORD_API_KEY, SUPPORT_RSS_TOKEN or the trade bot's signed token, depending on the route."
	),
	gameServer: http(
		"bearer",
		"Game API v1 server token (`Authorization: Bearer gs_…`), issued per game server in /admin/servers."
	),
	github: {
		description:
			"GitHub's signature of the webhook body: the HMAC-SHA256 with the shared secret.",
		in: "header",
		name: "X-Hub-Signature-256",
		type: "apiKey",
	},
	partner: http(
		"bearer",
		"A partner server (`Authorization: Bearer tpk_<partner id>`). The headers `x-titan-timestamp` and `x-titan-signature` go with it, as the route describes."
	),
	player: http(
		"bearer",
		"The token of a player who signed in with Login with Titan (`Authorization: Bearer titan_token_…`), from `POST /api/auth/oauth2/token` with `grant_type=authorization_code`."
	),
	session: {
		description:
			"Better Auth session cookie (`hype.session_token`), set by Steam sign-in.",
		in: "cookie",
		name: "hype.session_token",
		type: "apiKey",
	},
} satisfies Record<
	SecurityScheme | "appClient" | "player",
	Record<string, string>
>;
