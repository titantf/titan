/*
 * Quoting a reply (#1233): its words as a Markdown quote block that names its
 * author and links back to it, for the reply box. It is made from the reply's
 * HTML, since only its author gets its Markdown. Plain functions
 * (unit-tested).
 */
import { plainPlayerName } from "@hype/contracts/colour-codes";
import { htmlToPlainText } from "@hype/contracts/html-text";
import { mentionName, mentionToken } from "@hype/contracts/mention-token";
import { replyHref } from "./reply-href";

/** Characters of a reply that a quote keeps. */
export const QUOTE_MAX = 1000;

/** Private characters: `KEEP<n>KEPT` holds ready Markdown, `LINE` ends a line. */
const KEEP = "\uE000";
const KEPT = "\uE001";
const LINE = "\uE002";
const OWN_MARKS_RE = /[\uE000-\uE002]/gu;
const KEPT_RE = /\uE000(\d+)\uE001/gu;

/** A quote with no other quote in it. */
const QUOTE_RE =
	/<blockquote\b[^>]*>(?:(?!<blockquote\b)[\s\S])*?<\/blockquote>/giu;
const PROFILE_LINK_RE =
	/<a\b[^>]*\bhref="\/(?:u|profiles)\/(7656\d{13})"[^>]*>([\s\S]*?)<\/a>/giu;
const IMAGE_RE = /<img\b[^>]*>/giu;
const EMOTE_ALT_RE = /\balt="(:\w{1,32}:)"/u;
const CODE_RE = /<pre\b[^>]*>[\s\S]*?<\/pre>/giu;
const NEWLINE_RE = /\n/gu;
const LINE_END_RE = /<(?:br|hr)\b[^>]*>|<\/(?:h[1-6]|li|p|pre|tr)>/giu;

const LAST_WORD_RE = /[\s\uE002][^\s\uE002]*$/u;
/** Half an emoji, or half a kept piece. */
const BROKEN_END_RE = /(?:[\uD800-\uDBFF]|\uE000\d*)$/u;

const MARKUP_RE = /[\\`*_[\]<>~&]/gu;
/** An address links itself: its characters stay. */
const TEXT_RE = /https?:\/\/\S+|[\\`*_[\]<>~&]/gu;
const BLOCK_START_RE = /^([#+=-])/u;
const NUMBERED_RE = /^(\d{1,9})([.)])/u;

/** The editor drops it; without it the caret would start inside the quote. */
const EMPTY_LINE = "\u200B";

const cut = (text: string): string => {
	if (text.length <= QUOTE_MAX) {
		return text;
	}
	const head = text.slice(0, QUOTE_MAX);
	const end = head.search(LAST_WORD_RE);
	return `${end > 0 ? head.slice(0, end) : head.replace(BROKEN_END_RE, "")}…`;
};

/** Text as Markdown that reads the same. */
const plainMarkdown = (line: string): string =>
	line
		.replace(TEXT_RE, (match) => (match.length > 1 ? match : `\\${match}`))
		.replace(BLOCK_START_RE, "\\$1")
		.replace(NUMBERED_RE, "$1\\$2");

/** What stands for a reply with no words of its own. */
function wordless(html: string): string {
	if (html.includes("<img")) {
		return "(picture)";
	}
	return html.includes("<iframe") ? "(video)" : "…";
}

/**
 * The lines of a reply as Markdown: its words, @mentions and emotes. Quotes
 * in it are left out, as are pictures; spoilers stay hidden.
 */
export function quotedLines(html: string): string[] {
	const kept: string[] = [];
	const keep = (markdown: string) => `${KEEP}${kept.push(markdown) - 1}${KEPT}`;
	let rest = html.replace(OWN_MARKS_RE, "");
	let before: string;
	do {
		before = rest;
		rest = rest.replace(QUOTE_RE, LINE);
	} while (rest !== before);
	const own = rest;
	const text = htmlToPlainText(
		own
			.replace(PROFILE_LINK_RE, (link, steamId: string, inner: string) => {
				const name = htmlToPlainText(inner);
				return name.startsWith("@")
					? keep(mentionToken(name.slice(1), steamId))
					: link;
			})
			.replace(IMAGE_RE, (image) => {
				const emote = EMOTE_ALT_RE.exec(image)?.[1];
				return emote ? keep(emote) : " ";
			})
			.replace(CODE_RE, (code) => code.replace(NEWLINE_RE, LINE))
			.replace(LINE_END_RE, LINE)
	);
	const lines = cut(text)
		.split(LINE)
		.map((line) => line.trim())
		.filter(Boolean)
		.map((line) =>
			plainMarkdown(line).replace(
				KEPT_RE,
				(_all, index: string) => kept[Number(index)] ?? ""
			)
		);
	return lines.length > 0 ? lines : [wordless(own)];
}

/** Reply `id` (or the part of it in `html`) as a quote block. */
export function quoteMarkdown({
	html,
	id,
	name,
	threadId,
}: {
	html: string;
	id: string;
	/** Who wrote it. */
	name: string;
	threadId: string;
}): string {
	const author = mentionName(plainPlayerName(name)) || "Player";
	const link = `[${author.replace(MARKUP_RE, "\\$&")}](${replyHref(threadId, id)})`;
	return [`${link} wrote:`, ...quotedLines(html)]
		.map((line) => `> ${line}`)
		.join("\n");
}

/** The draft with the quote after it and an empty line to go on writing. */
export function addQuote(draft: string, quote: string): string {
	const written = draft.replaceAll(EMPTY_LINE, "").trimEnd();
	return `${written ? `${written}\n\n` : ""}${quote}\n\n${EMPTY_LINE}`;
}

/**
 * Who the reply box answers once a reply is `picked`. With a quote on its way
 * in, the reply that the draft answers already (`drafted`) stays: a draft that
 * came back after a reload knows it, the page does not.
 */
export const answeredAfter = ({
	drafted,
	picked,
	quoted,
}: {
	drafted: string | null;
	picked: string | null;
	quoted: string | null;
}): string | null => (quoted === null ? picked : (drafted ?? picked));
