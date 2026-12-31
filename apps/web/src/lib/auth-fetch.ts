import {
	fetchWithTimeout,
	MUTATION_TIMEOUT_MS,
} from "@hype/contracts/http-client";
import { asLostConnection } from "@hype/contracts/lost-connection";

/**
 * `fetch` for the sign-in endpoints (`/api/auth/*`), which do not answer like
 * the API and so do not go through lib/api-client.ts. A request that gets no
 * answer ends with an error after the same time as there: the browser's own
 * `fetch` waits for ever, and with it the button that was pressed.
 */
export async function authFetch(
	input: string | URL | Request,
	init: RequestInit = {},
	ms = MUTATION_TIMEOUT_MS
): Promise<Response> {
	const url = input instanceof Request ? input.url : String(input);
	try {
		return await fetchWithTimeout(
			(address, options) => fetch(address, options),
			url,
			init,
			ms
		);
	} catch (error) {
		throw asLostConnection(error);
	}
}
