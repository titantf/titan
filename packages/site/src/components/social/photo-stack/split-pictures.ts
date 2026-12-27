/*
 * Post pictures arrive inside the post's HTML: an upload is written as a
 * Markdown picture on its own line, so the server sends `<p><img></p>`.
 * splitPictures cuts the HTML into text parts and picture runs, so each run
 * of picture-only paragraphs shows as one card stack (photo-stack.tsx) where
 * it stood, and the text around it stays as it was.
 *
 * Only top-level paragraphs that hold nothing but pictures count. Emotes,
 * icons, linked pictures, pictures in a spoiler, a quote or a list, and
 * pictures next to text stay in the HTML. Works on the server too (no DOM).
 */

import { uploadSrc } from "@/lib/art-src";

import type { StackPhoto } from "./stack-geometry";

export type PostPart =
	| { html: string; kind: "html" }
	| { kind: "pictures"; photos: StackPhoto[] };

const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*?(\/?)>/g;
const VOID = new Set([
	"area",
	"br",
	"col",
	"embed",
	"hr",
	"img",
	"input",
	"source",
	"track",
	"wbr",
]);
/** A paragraph of nothing but pictures, line breaks and spaces. */
const PICTURES_ONLY = /^(?:\s|&nbsp;|<br\s*\/?>|<img\b[^>]*>)*$/i;
const IMG = /<img\b[^>]*>/gi;
const ATTR = /([a-zA-Z-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
/** Emote classes of both formatters. */
const EMOTE = /(?:^|\s)(?:emote|fm-emote)(?:\s|$)/;
/** Smaller than this on both sides is an icon, not a picture. */
const ICON = 64;
/** The old editor's stock text, and file names: they name nothing. */
const STOCK_TEXT =
	/^(?:image(?: description| title)?|picture|photo|screenshot|img)$/i;
const FILE_NAME = /\.(?:avif|gif|jpe?g|png|webp)$/i;

const ENTITIES: Record<string, string> = {
	"&#39;": "'",
	"&amp;": "&",
	"&gt;": ">",
	"&lt;": "<",
	"&quot;": '"',
};

const decode = (text: string) =>
	text.replace(/&(?:amp|lt|gt|quot|#39);/g, (e) => ENTITIES[e] ?? e);

function attributes(tag: string): Partial<Record<string, string>> {
	const out: Partial<Record<string, string>> = {};
	for (const match of tag.matchAll(ATTR)) {
		const name = match[1]?.toLowerCase();
		if (name) {
			out[name] = decode(match[2] ?? match[3] ?? "");
		}
	}
	return out;
}

const size = (value: string | undefined) => {
	const n = Number.parseInt(value ?? "", 10);
	return Number.isFinite(n) && n > 0 ? n : 0;
};

/** The pictures of a picture-only paragraph, or null when it must stay. */
function picturesOf(inner: string, at: number): StackPhoto[] | null {
	if (!PICTURES_ONLY.test(inner)) {
		return null;
	}
	const photos: StackPhoto[] = [];
	for (const tag of inner.match(IMG) ?? []) {
		const a = attributes(tag);
		const width = size(a.width);
		const height = size(a.height);
		if (
			!a.src?.startsWith("https://") ||
			EMOTE.test(a.class ?? "") ||
			(width > 0 && height > 0 && width < ICON && height < ICON)
		) {
			return null;
		}
		const alt = (a.alt ?? "").trim();
		photos.push({
			alt: STOCK_TEXT.test(alt) || FILE_NAME.test(alt) ? "" : alt,
			height,
			id: `${at}-${photos.length}-${a.src}`,
			thumb: uploadSrc(a.src) ?? undefined,
			url: a.src,
			width,
		});
	}
	return photos.length > 0 ? photos : null;
}

interface Paragraph {
	end: number;
	inner: string;
	start: number;
}

/** The paragraphs at the top level of the HTML, not inside another block. */
function topParagraphs(html: string): Paragraph[] {
	const out: Paragraph[] = [];
	let depth = 0;
	let start = -1;
	let innerFrom = 0;
	for (const match of html.matchAll(TAG)) {
		const [whole, closing, rawName, selfClosing] = match;
		const name = rawName?.toLowerCase() ?? "";
		const at = match.index;
		if (VOID.has(name) || selfClosing) {
			continue;
		}
		if (!closing) {
			if (depth === 0 && name === "p") {
				start = at;
				innerFrom = at + whole.length;
			}
			depth += 1;
			continue;
		}
		depth = Math.max(0, depth - 1);
		if (depth === 0 && name === "p" && start >= 0) {
			out.push({
				end: at + whole.length,
				inner: html.slice(innerFrom, at),
				start,
			});
			start = -1;
		}
	}
	return out;
}

/** The HTML as text parts and picture runs, in order. */
export function splitPictures(html: string): PostPart[] {
	const parts: PostPart[] = [];
	let textFrom = 0;
	let run: StackPhoto[] = [];
	const flush = () => {
		if (run.length > 0) {
			parts.push({ kind: "pictures", photos: run });
			run = [];
		}
	};
	const pushText = (to: number) => {
		const text = html.slice(textFrom, to);
		if (text.trim()) {
			flush();
			parts.push({ html: text, kind: "html" });
		}
	};
	for (const paragraph of topParagraphs(html)) {
		const photos = picturesOf(paragraph.inner, paragraph.start);
		if (photos) {
			pushText(paragraph.start);
			run = [...run, ...photos];
			textFrom = paragraph.end;
		}
	}
	pushText(html.length);
	flush();
	return parts;
}
