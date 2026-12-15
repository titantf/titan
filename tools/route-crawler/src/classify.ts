/**
 * What a response says about a route. Failure flags (`5xx`, `error-boundary`,
 * `digest:<n>`, `404`, `empty-main`, `network`, `maintenance`) fail the
 * route; notes (`auth-redirect`, `gated-404`, `staff-404` and `query-404`
 * for a 404 by design, `gated:<code>` for a feature switched off by design,
 * `stream`, `empty-state`, `empty-data`, `slow`) are reported for a person
 * to judge.
 */

import type { PageGateKind } from "./pages";

export const FAILURE_FLAGS = new Set([
	"5xx",
	"error-boundary",
	"404",
	"empty-main",
	"network",
	"maintenance",
	// a page of a switched-off feature that a live page or the sitemap links to
	"linked-off-feature",
	// a page that is 404 by design (staff, query, production gate) that a live
	// page or the sitemap links to
	"linked-gated-page",
]);

/** Server render errors Next sends with a numeric digest (`ref` on the page). */
const DIGEST = /(?:data-dgst=\\?"|\\?"digest\\?":\\?")(\d{5,})/g;
const ERROR_TEXT = "Something went wrong";
/**
 * The maintenance switch's page and the API-down page
 * (apps/web/src/lib/maintenance.ts, api-down-copy.ts); "Under Maintenance"
 * for images before the importing screen.
 */
const MAINTENANCE_TEXT =
	/Under Maintenance|titan\.tf is (?:updating|importing data|closed for maintenance)/;
/** The route whose content is the maintenance text, by design. */
export const MAINTENANCE_ROUTE = "/maintenance";
const MAIN_OPEN = /<main\b[^>]*>/i;
const MAIN_CLOSE = "</main>";
/**
 * Streamed content (React Suspense): Next sends it after the shell, in
 * hidden `S:<n>` segments it moves into place, so a page's `<main>` can be
 * nearly empty in the HTML and full in the browser.
 */
const STREAMED_SEGMENT = /<div hidden id="S:[^"]*">/i;
const NOT_TEXT = /<(script|style|template|svg|noscript)\b[\s\S]*?<\/\1>/gi;
const TAG = /<[^>]+>/g;
const ENTITY = /&[#\w]+;/g;
const SPACE = /\s+/g;
const EMPTY_STATE =
	/\b(?:No [a-z][a-z ]{2,40} (?:yet|found|to show)|Nothing (?:here|to show) yet|There are no [a-z ]{2,40})\b/i;
/** Below this many characters of text, the page's main area counts as empty. */
export const EMPTY_MAIN_CHARS = 40;
export const SLOW_MS = 500;
const LOGIN_REDIRECT = /\/login\b/;

/**
 * Visible text of the page's `<main>` (whole body when there is none) plus
 * every streamed segment after it.
 */
export function mainText(html: string): string {
	const open = MAIN_OPEN.exec(html);
	let inner = html;
	if (open) {
		const start = open.index + open[0].length;
		const close = html.lastIndexOf(MAIN_CLOSE);
		const end = close > start ? close : html.length;
		inner = html.slice(start, end);
		const streamed = STREAMED_SEGMENT.exec(html.slice(end));
		if (streamed) {
			inner += ` ${html.slice(end + streamed.index)}`;
		}
	}
	return inner
		.replace(NOT_TEXT, " ")
		.replace(TAG, " ")
		.replace(ENTITY, " ")
		.replace(SPACE, " ")
		.trim();
}

export const digestsOf = (html: string) => [
	...new Set([...html.matchAll(DIGEST)].map((match) => match[1] ?? "")),
];

/** The flag of a 404: by design for a gated page, else a failure. */
function notFoundFlag(input: {
	gate?: PageGateKind;
	prodGated: boolean;
	signedIn?: boolean;
}): string {
	if (input.prodGated) {
		return "gated-404";
	}
	if (input.gate === "query") {
		return "query-404";
	}
	if (input.gate === "staff" && !input.signedIn) {
		return "staff-404";
	}
	return "404";
}

export function classifyPage(input: {
	body: string;
	/** A 404 by design for this page (pages.ts GATED_PAGES). */
	gate?: PageGateKind;
	location?: string;
	prodGated: boolean;
	/** The route pattern; `/maintenance` may show the maintenance text. */
	route?: string;
	/** The crawl sends a session (a staff page may then answer). */
	signedIn?: boolean;
	status: number;
}): string[] {
	const { body, status } = input;
	const flags: string[] = [];
	if (status === 0) {
		return ["network"];
	}
	if (status >= 500) {
		flags.push("5xx");
	}
	if (status >= 300 && status < 400) {
		return LOGIN_REDIRECT.test(input.location ?? "")
			? ["auth-redirect"]
			: [`redirect:${input.location ?? ""}`];
	}
	if (status === 404) {
		flags.push(notFoundFlag(input));
	}
	if (input.route !== MAINTENANCE_ROUTE && MAINTENANCE_TEXT.test(body)) {
		flags.push("maintenance");
	}
	if (body.includes(ERROR_TEXT)) {
		flags.push("error-boundary");
	}
	for (const digest of digestsOf(body)) {
		flags.push(`digest:${digest}`);
	}
	if (status === 200) {
		const text = mainText(body);
		if (text.length < EMPTY_MAIN_CHARS) {
			flags.push("empty-main");
		}
		const empty = EMPTY_STATE.exec(text);
		if (empty) {
			flags.push(`empty-state:${empty[0]}`);
		}
	}
	return flags;
}

/** True when a JSON answer's main list is empty (`items: []` or `[]`). */
export function isEmptyData(json: unknown): boolean {
	if (Array.isArray(json)) {
		return json.length === 0;
	}
	if (json && typeof json === "object") {
		const record = json as Record<string, unknown>;
		const list = record.items ?? record.rows ?? record.data;
		return Array.isArray(list) && list.length === 0;
	}
	return false;
}

/**
 * Error codes of features switched off on purpose (feature switches, the
 * trade bot's API key unset): a route answering one is gated, not broken.
 */
export const GATED_CODES = new Set([
	"BOT_API_DISABLED",
	"DAILY_SALES_OFF",
	"FEATURE_OFF",
	"OFFERS_DISABLED",
	"TRADEBOT_DISABLED",
]);

/** `error.code` of an API error body (`{ error: { code } }`), if any. */
export function errorCodeOf(body: string): string | undefined {
	try {
		const code = (JSON.parse(body) as { error?: { code?: unknown } }).error
			?.code;
		return typeof code === "string" ? code : undefined;
	} catch {
		// not JSON: no code
	}
}

export function classifyApi(input: {
	body: string;
	ms: number;
	status: number;
	stream?: boolean;
}): string[] {
	const flags: string[] = [];
	if (input.status === 0) {
		return ["network"];
	}
	const code = input.status >= 400 ? errorCodeOf(input.body) : undefined;
	if (code && GATED_CODES.has(code) && [403, 404, 503].includes(input.status)) {
		return [`gated:${code}`];
	}
	if (input.status >= 500) {
		flags.push("5xx");
	}
	if (input.status === 404) {
		flags.push("404");
	}
	if (input.status === 401 || input.status === 403) {
		flags.push("auth-required");
	}
	if (input.status === 200 && input.stream) {
		// A live stream: reading its first event is the whole check.
		return [input.body.trim() ? "stream" : "stream-silent"];
	}
	if (input.status === 200) {
		try {
			if (isEmptyData(JSON.parse(input.body))) {
				flags.push("empty-data");
			}
		} catch {
			flags.push("not-json");
		}
	}
	if (input.ms > SLOW_MS) {
		flags.push("slow");
	}
	return flags;
}

export const isFailure = (flags: string[]) =>
	flags.some((flag) => FAILURE_FLAGS.has(flag) || flag.startsWith("digest:"));
