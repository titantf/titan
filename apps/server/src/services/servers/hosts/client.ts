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
const PANEL_CODE_RE = /^[a-z_]{1,60}$/;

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
	/** How long the panel may take; only for changes that need minutes. */
	timeoutMs?: number;
}

/** Where a call goes: the panel's address and its key. */
type Panel = Pick<HostTarget, "baseUrl" | "token">;

function urlOf(
	panel: Panel,
	path: string,
	query: CallOptions["query"]
): string {
	const url = new URL(`${panel.baseUrl}/api${path}`);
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

/** The panel's own code of a refusal, when it is a plain word. */
export function panelCode(error: unknown): string {
	const details = (error as { details?: { panel?: unknown } } | null)?.details;
	return typeof details?.panel === "string" ? details.panel : "";
}

function codeOf(body: unknown): { panel: string } | undefined {
	const code = (body as { error?: { code?: unknown } } | null)?.error?.code;
	return typeof code === "string" && PANEL_CODE_RE.test(code)
		? { panel: code }
		: undefined;
}

async function failure(res: Response, target: Panel): Promise<HttpError> {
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
		said || "The server's panel refused this",
		codeOf(body)
	);
}

type Method = "DELETE" | "GET" | "PATCH" | "POST" | "PUT";

/** Call the panel of `target`'s server; JSON back, or the response with `raw`. */
export const hostCall = <T>(
	target: HostTarget,
	method: Method,
	path: string,
	options?: CallOptions
): Promise<T> =>
	panelCall<T>(
		target,
		method,
		`/servers/${encodeURIComponent(target.remoteId)}${path}`,
		options
	);

/** The same for a path under `/api` that is not one server's. */
export async function panelCall<T>(
	target: Panel,
	method: Method,
	path: string,
	options: CallOptions = {}
): Promise<T> {
	const { json, query, raw, signal, timeoutMs } = options;
	const headers = new Headers({ authorization: `Bearer ${target.token}` });
	let { body } = options;
	if (json !== undefined) {
		headers.set("content-type", "application/json");
		body = JSON.stringify(json);
	}
	const transfer = raw || options.body !== undefined;
	const timeout = AbortSignal.timeout(
		timeoutMs ?? (transfer ? TRANSFER_TIMEOUT_MS : TIMEOUT_MS)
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
