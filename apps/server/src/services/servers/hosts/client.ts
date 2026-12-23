// One client for both panels that manage a game server's machine: Alchemy
// and titan's host agent answer the same `/api/servers/{id}/...` paths with
// the same JSON. The key stays here; an error never carries it, and the
// panel's own message is passed on only in short, plain text.
import { DomainError, HttpError } from "../../../lib/errors";
import type { HostTarget } from "./targets";

const TIMEOUT_MS = 15_000;
/** Uploads and downloads may take longer than a JSON call. */
const TRANSFER_TIMEOUT_MS = 120_000;
const MESSAGE_MAX = 200;

export const HOST_UNREACHABLE = {
	code: "HOST_UNREACHABLE",
	description: "The panel of the server's machine did not answer",
	status: 502,
};
export const HOST_REFUSED = {
	code: "HOST_REFUSED",
	description: "The panel of the server's machine refused the request",
	status: 409,
};

export interface CallOptions {
	/** A body sent as it is (an upload form). */
	body?: RequestInit["body"];
	/** A JSON body. */
	json?: unknown;
	query?: Record<string, string | number | undefined>;
	/** Return the response itself (a download) instead of its JSON. */
	raw?: boolean;
	/** Abort the call when the browser goes away. */
	signal?: AbortSignal;
}

function urlOf(
	target: HostTarget,
	path: string,
	query: CallOptions["query"]
): string {
	const url = new URL(
		`${target.baseUrl}/api/servers/${encodeURIComponent(target.remoteId)}${path}`
	);
	for (const [name, value] of Object.entries(query ?? {})) {
		if (value !== undefined) {
			url.searchParams.set(name, String(value));
		}
	}
	return url.toString();
}

/** The panel's own words, short and on one line, without anything like a key. */
function panelMessage(body: unknown, token: string): string {
	const error = (body as { error?: { message?: unknown } } | null)?.error;
	const text = typeof error?.message === "string" ? error.message : "";
	return text
		.replaceAll(token, "")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, MESSAGE_MAX);
}

async function failure(res: Response, target: HostTarget): Promise<HttpError> {
	const body = await res.json().catch(() => null);
	const said = panelMessage(body, target.token);
	if (res.status === 404) {
		return new HttpError(
			404,
			"HOST_NOT_FOUND",
			said || "Not found on the server's machine"
		);
	}
	if (res.status === 401 || res.status === 403) {
		// A refused key is our setup, not the staff member's request.
		return new HttpError(
			502,
			HOST_UNREACHABLE.code,
			"The server's panel refused the Titan server's key"
		);
	}
	if (res.status >= 500) {
		const detail = said ? `: ${said}` : "";
		return new HttpError(
			502,
			HOST_UNREACHABLE.code,
			`The server's panel failed${detail}`
		);
	}
	return new HttpError(
		409,
		HOST_REFUSED.code,
		said || "The server's panel refused this"
	);
}

/** Call the panel of `target`; JSON back, or the response with `raw`. */
export async function hostCall<T>(
	target: HostTarget,
	method: "DELETE" | "GET" | "POST" | "PUT",
	path: string,
	options: CallOptions = {}
): Promise<T> {
	const { json, query, raw, signal } = options;
	const headers = new Headers({ authorization: `Bearer ${target.token}` });
	let { body } = options;
	if (json !== undefined) {
		headers.set("content-type", "application/json");
		body = JSON.stringify(json);
	}
	const transfer = raw || options.body !== undefined;
	const timeout = AbortSignal.timeout(
		transfer ? TRANSFER_TIMEOUT_MS : TIMEOUT_MS
	);
	let res: Response;
	try {
		res = await fetch(urlOf(target, path, query), {
			body,
			headers,
			method,
			redirect: "error",
			signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
		});
	} catch (error) {
		// biome-ignore lint/style/useErrorCause: `cause` is the 5th constructor argument
		throw new DomainError(
			502,
			HOST_UNREACHABLE.code,
			"The panel of the server's machine did not answer",
			undefined,
			{ cause: error }
		);
	}
	if (!res.ok) {
		throw await failure(res, target);
	}
	if (raw) {
		return res as T;
	}
	try {
		return (await res.json()) as T;
	} catch (error) {
		// biome-ignore lint/style/useErrorCause: `cause` is the 5th constructor argument
		throw new DomainError(
			502,
			HOST_UNREACHABLE.code,
			"The server's panel sent an answer that is not JSON",
			undefined,
			{ cause: error }
		);
	}
}
