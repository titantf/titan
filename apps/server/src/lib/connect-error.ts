import { CONNECT_ERROR_PATH } from "@hype/auth/plugins/login-with-titan";

const AUTHORIZE_PATH = "/api/auth/oauth2/authorize";
/** Better Auth's own error page, which the site sends to the home page. */
const AUTH_ERROR_PATH = "/api/auth/error";

/**
 * A Login with Titan request that names no app we know, or an address the app
 * did not register, has nowhere to go back to. Better Auth sends the player to
 * its own error page, which ends on the home page without a word: show our
 * page about it instead. Only the code goes along, never the request's text.
 */
export function connectErrorPage(
	request: Request,
	response: Response
): Response {
	const location = response.headers.get("location");
	if (!location || new URL(request.url).pathname !== AUTHORIZE_PATH) {
		return response;
	}
	const target = new URL(location, request.url);
	if (target.pathname !== AUTH_ERROR_PATH) {
		return response;
	}
	const code = target.searchParams.get("error") ?? "";
	const headers = new Headers(response.headers);
	headers.set(
		"location",
		`${CONNECT_ERROR_PATH}?${new URLSearchParams({ error: code })}`
	);
	return new Response(null, { headers, status: response.status });
}
