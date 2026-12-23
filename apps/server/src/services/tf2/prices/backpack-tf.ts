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

const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_SERVER_ERROR = 500;

export type ListingsAnswer =
	| { listings: unknown[]; outcome: "listings" }
	/** Too many requests: leave backpack.tf alone for this long. */
	| { outcome: "limited"; retryMs: number }
	/** `refused`: the token. `unknown`: no such item. `failed`: try again. */
	| { outcome: "failed" | "refused" | "unknown" };

export interface ListingsRequest {
	fetch?: typeof fetch;
	/** The item's name as backpack.tf writes it. */
	name: string;
	timeoutMs?: number;
	token: string;
}

type SnapshotBody = { listings?: unknown } | null | undefined;

function refusal(response: Response): ListingsAnswer {
	const { status } = response;
	if (status === HTTP_TOO_MANY_REQUESTS) {
		return { outcome: "limited", retryMs: retryDelay(response) };
	}
	if (status === HTTP_UNAUTHORIZED || status === HTTP_FORBIDDEN) {
		return { outcome: "refused" };
	}
	return { outcome: status >= HTTP_SERVER_ERROR ? "failed" : "unknown" };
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
		const body = parseJson(text ?? "") as SnapshotBody;
		return Array.isArray(body?.listings)
			? { listings: body.listings, outcome: "listings" }
			: { outcome: "failed" };
	} catch {
		// The error is not kept: its text can hold the address with the token.
		return { outcome: "failed" };
	}
}
