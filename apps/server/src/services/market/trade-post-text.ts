// Text of trade posts: the notes (plain text, no links to other sites) and the
// one-line summaries used by notifications and the in-game `!wts` broadcast.
// Pure functions, no database.
import { TRADE_POST_NOTES_MAX } from "@hype/contracts/trade-post-limits";
import { cutText } from "@hype/game-contract";

import { MarketError } from "./common";

/** Hosts a note may name: the site itself. */
const OWN_HOSTS = ["titan.tf"];

/**
 * Anything that reads as a web address: a scheme, `www.`, a bare host with a
 * common ending (`shop.example.com/x`, `discord.gg/abc`) or a server address
 * (`1.2.3.4:27015`). Written-out dots ("example (dot) com", "example dot
 * com") are caught by SPELLED_DOT_RE. A full stop followed by a space is a
 * sentence end, never a host.
 */
const SCHEME_RE = /\b[a-z][a-z0-9+.-]{1,15}:\/\/\S+/gi;
const WWW_RE = /\bwww\.\S+/gi;
const TLDS =
	"com|net|org|gg|tf|io|me|ru|co|cc|xyz|tv|ly|to|shop|store|trade|win|bet|market|link|site|online|app|dev|info|biz|us|uk|de|fr|eu|cn|pl|br|gl|vip|top|club|fun|pro|live";
const HOST_RE = new RegExp(
	`\\b((?:[a-z0-9-]+\\.)+(?:${TLDS}))\\b(?:[/:?#]\\S*)?`,
	"gi"
);
const IP_RE = /\b\d{1,3}(?:\.\d{1,3}){3}(?::\d{2,5})?\b/g;
const SPELLED_DOT_RE =
	/\b[a-z0-9-]{2,}\s*(?:\(dot\)|\[dot\]|\sdot\s)\s*(?:com|net|org|gg|tf|io|ru)\b/i;
const LEADING_SCHEME_RE = /^[a-z][a-z0-9+.-]*:\/\//i;
const LEADING_WWW_RE = /^www\./i;
const HOST_END_RE = /[/:?#]/;
// biome-ignore lint/suspicious/noControlCharactersInRegex: strips control and zero-width characters on purpose
const INVISIBLE_RE = /[\u0000-\u0008\u000B-\u001F\u007F​-‏⁠﻿]/g;
const BLANK_LINES_RE = /\n{3,}/g;
const SPACES_RE = /[ \t]{2,}/g;

const hostOf = (match: string): string =>
	(
		match
			.replace(LEADING_SCHEME_RE, "")
			.replace(LEADING_WWW_RE, "")
			.split(HOST_END_RE)[0] ?? ""
	).toLowerCase();

const isOwnHost = (host: string): boolean =>
	OWN_HOSTS.some((own) => host === own || host.endsWith(`.${own}`));

/** Web addresses in `text` that point somewhere other than the site. */
export function offSiteLinks(text: string): string[] {
	const found = new Set<string>();
	for (const re of [SCHEME_RE, WWW_RE, HOST_RE, IP_RE]) {
		for (const match of text.matchAll(re)) {
			const host = hostOf(match[0]);
			if (host && !isOwnHost(host)) {
				found.add(host);
			}
		}
	}
	return [...found];
}

/**
 * Notes as stored: NFC, no control or zero-width characters, at most two
 * line breaks in a row, trimmed, 500 characters. A note that names another
 * site is refused (400 `LINKS_NOT_ALLOWED`) instead of silently edited, so
 * the poster sees why.
 */
export function cleanPostNotes(input: string): string {
	const text = input
		.normalize("NFC")
		.replace(/\r\n?/g, "\n")
		.replace(INVISIBLE_RE, "")
		.replace(SPACES_RE, " ")
		.replace(BLANK_LINES_RE, "\n\n")
		.trim()
		.slice(0, TRADE_POST_NOTES_MAX);
	const links = offSiteLinks(text);
	if (links.length > 0 || SPELLED_DOT_RE.test(text)) {
		throw new MarketError(
			400,
			"LINKS_NOT_ALLOWED",
			"Notes cannot link to other sites. Remove the web address and try again.",
			links.length > 0 ? { hosts: links.slice(0, 5) } : undefined
		);
	}
	return text;
}

/* -------------------------------- summaries ------------------------------- */

export interface SummaryWant {
	amount?: number | null;
	kind: string;
	name?: string | null;
}

const KEEP = 3;

/** "A, B, C +2 more", cut to `max` characters, never in half an emoji. */
export function joinNames(names: string[], max: number): string {
	const shown = names.slice(0, KEEP);
	const rest = names.length - shown.length;
	let text = shown.join(", ");
	if (rest > 0) {
		text += ` +${rest} more`;
	}
	return text.length > max ? `${cutText(text, max - 3).trimEnd()}...` : text;
}

/** "$12.50" from cents: plain ASCII for game chat and notifications. */
export const plainCredits = (cents: number): string =>
	`$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;

export const plainGems = (gems: number): string =>
	`${gems.toLocaleString("en-US")} ${gems === 1 ? "gem" : "gems"}`;

/** Has side as one phrase: item names, then credits and gems. */
export function hasSummary(
	itemNames: string[],
	credits: number,
	gems: number,
	max = 60
): string {
	const parts = [...itemNames];
	if (credits > 0) {
		parts.push(plainCredits(credits));
	}
	if (gems > 0) {
		parts.push(plainGems(gems));
	}
	return joinNames(parts, max);
}

/** Wants side as one phrase ("offers" when the poster is open to anything). */
export function wantsSummary(wants: SummaryWant[], max = 40): string {
	const parts: string[] = [];
	for (const want of wants) {
		if (want.kind === "item" && want.name) {
			parts.push(want.name);
		} else if (want.kind === "credits" && want.amount) {
			parts.push(plainCredits(want.amount));
		} else if (want.kind === "gems" && want.amount) {
			parts.push(plainGems(want.amount));
		} else if (want.kind === "offers") {
			parts.push("offers");
		}
	}
	return parts.length > 0 ? joinNames(parts, max) : "offers";
}
