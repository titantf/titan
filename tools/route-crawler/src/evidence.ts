/**
 * What a failing answer leaves for whoever reads the server logs: its
 * `x-request-id`, the API error code and the head of the body (for a page,
 * of its visible text), plus the site links in a page's HTML.
 */
import { errorCodeOf, isFailure, mainText } from "./classify";
import type { Timed } from "./http";

/** Characters of a failing body kept in a result. */
export const BODY_HEAD_CHARS = 300;

export interface Evidence {
	bodyHead: string;
	errorCode?: string;
	requestId?: string;
}

const HTML = /text\/html/i;

/** Evidence of a non-2xx or failing answer; undefined for a healthy one. */
export function evidenceOf(
	answer: Timed,
	flags: string[]
): Evidence | undefined {
	const ok = answer.status >= 200 && answer.status < 300;
	if (ok && !isFailure(flags)) {
		return;
	}
	const text = HTML.test(answer.contentType)
		? mainText(answer.body)
		: answer.body;
	const evidence: Evidence = {
		bodyHead:
			(answer.error ? `(${answer.error}) ` : "") +
			text.slice(0, BODY_HEAD_CHARS),
	};
	const code = errorCodeOf(answer.body);
	if (code) {
		evidence.errorCode = code;
	}
	if (answer.requestId) {
		evidence.requestId = answer.requestId;
	}
	return evidence;
}

const HREF = /\bhref="([^"]+)"/g;
const LOC = /<loc>([^<]+)<\/loc>/g;
const CUT = /[?#].*$/;
const TRAILING_SLASH = /(.)\/$/;

/**
 * Site paths linked from a page (`href="/x"`) or listed in a sitemap
 * (`<loc>https://site/x</loc>`, when `base` is the site's origin), without
 * query or fragment.
 */
export function linksOf(text: string, base?: string): string[] {
	const found = new Set<string>();
	const add = (raw: string) => {
		let path = raw.replaceAll("&amp;", "&");
		if (base && path.startsWith(base)) {
			path = path.slice(base.length) || "/";
		}
		if (!path.startsWith("/") || path.startsWith("//")) {
			return;
		}
		found.add(path.replace(CUT, "").replace(TRAILING_SLASH, "$1"));
	};
	for (const match of text.matchAll(HREF)) {
		add(match[1] ?? "");
	}
	for (const match of text.matchAll(LOC)) {
		add((match[1] ?? "").trim());
	}
	return [...found];
}
