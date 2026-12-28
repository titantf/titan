import { SUPPORTED_PROMPTS } from "@hype/auth/plugins/login-with-titan";

/** Both answer the same document. */
const DISCOVERY_PATHS = new Set([
	"/api/auth/.well-known/oauth-authorization-server",
	"/api/auth/.well-known/openid-configuration",
]);

/**
 * The discovery document of Login with Titan, with only what titan.tf does.
 * Better Auth writes a fixed one that its settings can't change: it offers
 * prompts we refuse, a sign-out address we keep closed (lib/blocked-paths.ts in
 * @hype/auth) and sign-out calls no app can register for. An OpenID Connect
 * library reads this document and uses what it promises.
 */
export async function honestDiscovery(
	request: Request,
	response: Response
): Promise<Response> {
	if (
		request.method !== "GET" ||
		response.status !== 200 ||
		!DISCOVERY_PATHS.has(new URL(request.url).pathname)
	) {
		return response;
	}
	const headers = new Headers(response.headers);
	// The length of the document it replaces.
	headers.delete("content-length");
	const { end_session_endpoint: _closed, ...document } =
		(await response.json()) as Record<string, unknown>;
	return Response.json(
		{
			...document,
			backchannel_logout_session_supported: false,
			backchannel_logout_supported: false,
			prompt_values_supported: SUPPORTED_PROMPTS,
		},
		{ headers }
	);
}
