/**
 * Sends a form with files to the API. `api.post` gives up after 20 seconds,
 * also while the files are still on their way: 8 MB needs a fast line for
 * that. A form with files gets the time a picture upload has.
 */
import { fetchWithTimeout } from "@hype/contracts/http-client";
import { IDEMPOTENCY_HEADER } from "@hype/contracts/idempotency";
import { asLostConnection } from "@hype/contracts/lost-connection";

import { newIdempotencyKey, parseApiResponse } from "./api-client";
import { siteFetch } from "./platform";
import { withTwoStep } from "./two-step-confirm";

/** 8 MB at 0.4 Mbit/s. */
export const FORM_TIMEOUT_MS = 180_000;

export interface SendFormOptions {
	/** False for a form that changes nothing (a check): no key is sent. */
	idempotencyKey?: false;
	signal?: AbortSignal;
}

/** The answer, or the errors of `api`. */
export function sendForm<T>(
	method: "POST" | "PUT",
	path: string,
	form: FormData,
	{ idempotencyKey, signal }: SendFormOptions = {}
): Promise<T> {
	const headers: Record<string, string> = { Accept: "application/json" };
	if (idempotencyKey !== false) {
		headers[IDEMPOTENCY_HEADER] = newIdempotencyKey();
	}
	const attempt = async () => {
		let res: Response;
		try {
			res = await fetchWithTimeout(
				siteFetch,
				path,
				{ body: form, credentials: "include", headers, method, signal },
				FORM_TIMEOUT_MS
			);
		} catch (error) {
			throw asLostConnection(error);
		}
		return await parseApiResponse<T>(res);
	};
	// Staff uploads can ask for the two-step check first, as in `api`.
	return withTwoStep(attempt, true);
}
