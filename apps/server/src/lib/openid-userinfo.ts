import { plainPlayerName } from "@hype/contracts/colour-codes";

const USERINFO_PATH = "/api/auth/oauth2/userinfo";

/**
 * The player as Login with Titan tells other sites, named as on titan.tf:
 * without the chat colour codes some players keep in their Steam name
 * (`<#ef8141>Name`). Better Auth builds the name and its two parts from the
 * stored name, and a claims setting can't take a part away again, so the
 * answer is corrected here. A name that is only a code stays as written.
 */
export async function plainUserinfo(
	request: Request,
	response: Response
): Promise<Response> {
	if (
		response.status !== 200 ||
		new URL(request.url).pathname !== USERINFO_PATH
	) {
		return response;
	}
	const claims = (await response.clone().json()) as Record<string, unknown>;
	const { family_name: _family, given_name: _given, ...rest } = claims;
	const name =
		typeof claims.name === "string" ? plainPlayerName(claims.name) : "";
	if (!name || name === claims.name) {
		return response;
	}
	const words = name.split(" ").filter(Boolean);
	const parts =
		words.length > 1
			? { family_name: words.at(-1), given_name: words.slice(0, -1).join(" ") }
			: {};
	const headers = new Headers(response.headers);
	// The length of the answer it replaces.
	headers.delete("content-length");
	return Response.json({ ...rest, ...parts, name }, { headers });
}
