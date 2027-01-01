// The one backpack.tf call of the item prices: the current buy and sell
// listings of one item name. The access token rides in the query string, so
// no address, fetch error or answer text leaves this module: every failure is
// one of the outcomes below.

import { parseJson, readCapped, retryDelay } from "../steam/web-api";

const SNAPSHOT_URL = "https://backpack.tf/api/classifieds/listings/snapshot";
const TF2_APP_ID = "440";
const DEFAULT_TIMEOUT_MS = 15_000;
/** Some hundred listings are well under 1 MB of JSON. */
const MAX_BYTES = 8 * 1024 * 1024;

/** What a wrong token gets. */
export const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;
const HTTP_TOO_MANY_REQUESTS = 429;

export type ListingsAnswer =
	| { listings: unknown[]; outcome: "listings" }
	/** Too many requests: leave backpack.tf alone for this long. */
	| { outcome: "limited"; retryMs: number }
	/** 401: the token is not valid. 403: turned away for another reason. */
	| { outcome: "refused"; status: number }
	/** `unknown`: no such item. `failed`: try again. */
	| { outcome: "failed" | "unknown" };

export interface ListingsRequest {
	fetch?: typeof fetch;
	/** The item's name as backpack.tf writes it. */
	name: string;
	timeoutMs?: number;
	token: string;
}

type SnapshotBody = { listings?: unknown; sku?: unknown } | null | undefined;

/**
 * A name backpack.tf has no listings under comes back alone, without a list:
 * the item may have another name, so that is no failure.
 */
function readBody(body: SnapshotBody): ListingsAnswer {
	if (Array.isArray(body?.listings)) {
		return { listings: body.listings, outcome: "listings" };
	}
	const nameOnly =
		typeof body?.sku === "string" &&
		(body.listings === undefined || body.listings === null);
	return { outcome: nameOnly ? "unknown" : "failed" };
}

function refusal(response: Response): ListingsAnswer {
	const { status } = response;
	if (status === HTTP_TOO_MANY_REQUESTS) {
		return { outcome: "limited", retryMs: retryDelay(response) };
	}
	if (status === HTTP_UNAUTHORIZED || status === HTTP_FORBIDDEN) {
		return { outcome: "refused", status };
	}
	// Anything but a 404 says nothing about the item.
	return { outcome: status === HTTP_NOT_FOUND ? "unknown" : "failed" };
}

/** Everybody's current listings of one item name. Never throws. */
export async function readListings({
	fetch: fetchImpl = fetch,
	name,
	timeoutMs = DEFAULT_TIMEOUT_MS,
	token,
}: ListingsRequest): Promise<ListingsAnswer> {
	const url = new URL(SNAPSHOT_URL);
	url.search = new URLSearchParams({
		appid: TF2_APP_ID,
		sku: name,
		token,
	}).toString();
	try {
		const response = await fetchImpl(url, {
			headers: { accept: "application/json" },
			redirect: "error",
			signal: AbortSignal.timeout(timeoutMs),
		});
		if (!response.ok) {
			await response.body?.cancel();
			return refusal(response);
		}
		const text = await readCapped(response, MAX_BYTES);
		return readBody(parseJson(text ?? "") as SnapshotBody);
	} catch {
		// The error is not kept: its text can hold the address with the token.
		return { outcome: "failed" };
	}
}
