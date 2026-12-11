// Plain-Markdown exports of the docs (`/docs/<page>.md`, `/llms-full.txt`).
// `getText("processed")` keeps the MDX components as raw JSX; this turns the
// ones the content uses into ordinary Markdown so readers (and LLMs) get
// working links and no tags. Unit-tested in markdown.test.ts.

import { figures, isFigureName } from "./figures";

const FENCE = /^\s*(?<marker>```|~~~)/u;
const ATTRIBUTE =
	/(?<name>\w+)=(?:"(?<double>[^"]*)"|'(?<single>[^']*)'|\{(?<expression>[^}]*)\})/gu;

const SITE_LINK =
	/<SiteLink\s+(?<attrs>[^>]*?)(?:\/>|>(?<text>[\s\S]*?)<\/SiteLink>)/gu;
const CARD_SELF_CLOSING = /^(?<indent>\s*)<Card\s+(?<attrs>[^>]*?)\/>\s*$/u;
const FIGURE = /^\s*<Figure\s+(?<attrs>[^>]*?)\/>\s*$/u;
const ALT_BRACKET = /[[\]]/gu;
const CALLOUT_OPEN = /^\s*<Callout(?<attrs>\s[^>]*)?>\s*$/u;
const CALLOUT_CLOSE = /^\s*<\/Callout>\s*$/u;
const TITLED_OPEN = /^\s*<(?<tag>Accordion|Card)\s+(?<attrs>[^>]*)>\s*$/u;
const TAB_OPEN = /^\s*<Tab\s+(?<attrs>[^>]*)>\s*$/u;
const DROPPED_LINE =
	/^\s*<\/?(?:Steps|Step|Tabs|Accordions|Cards)(?:\s[^>]*)?>\s*$|^\s*<\/(?:Tab|Accordion|Card)>\s*$/u;
const BLANK_RUNS = /\n{3,}/gu;
const LEADING_INDENT = /^\s*/u;

function attributes(source: string): Partial<Record<string, string>> {
	const out: Partial<Record<string, string>> = {};
	for (const match of source.matchAll(ATTRIBUTE)) {
		const [, name, double, single, expression] = match;
		if (name) {
			out[name] = double ?? single ?? expression ?? "";
		}
	}
	return out;
}

const CALLOUT_LABELS: Record<string, string> = {
	error: "Error",
	warn: "Warning",
	warning: "Warning",
};

function calloutHeader(attrs: Partial<Record<string, string>>): string | null {
	const label = attrs.type ? CALLOUT_LABELS[attrs.type] : undefined;
	if (attrs.title) {
		return label ? `**${label}: ${attrs.title}**` : `**${attrs.title}**`;
	}
	return label ? `**${label}**` : null;
}

/** Smallest indentation of the non-empty lines. */
function minIndent(lines: string[]): number {
	let min = Number.POSITIVE_INFINITY;
	for (const line of lines) {
		if (line.trim() !== "") {
			min = Math.min(min, LEADING_INDENT.exec(line)?.[0].length ?? 0);
		}
	}
	return Number.isFinite(min) ? min : 0;
}

function rewriteSiteLinks(
	line: string,
	siteHref: (path: string) => string
): string {
	return line.replace(SITE_LINK, (_all, attrs: string, text?: string) => {
		const href = siteHref(attributes(attrs).href ?? "/");
		const label = text?.trim() || href;
		return `[${label}](${href})`;
	});
}

/** A finished callout as a block quote (title first, body dedented). */
function quoteCallout(header: string | null, lines: string[]): string[] {
	const indent = minIndent(lines);
	const body = lines.map((l) => l.slice(indent));
	while (body.length > 0 && body[0]?.trim() === "") {
		body.shift();
	}
	while (body.length > 0 && body.at(-1)?.trim() === "") {
		body.pop();
	}
	const quoted = [...(header ? [header, ""] : []), ...body].map((l) =>
		l === "" ? ">" : `> ${l}`
	);
	return ["", ...quoted, ""];
}

/** A figure as a Markdown image of its light file, with its alt text. */
function figureLine(attrs: Partial<Record<string, string>>): string[] {
	const { alt, name = "" } = attrs;
	const text = alt ?? (isFigureName(name) ? figures[name].alt : "");
	return [
		"",
		`![${text.replace(ALT_BRACKET, "")}](/figures/${name}.light.svg)`,
		"",
	];
}

/** Markdown for a component line (Figure, Card, Accordion, Tab, wrappers), or null. */
function componentLine(line: string): string[] | null {
	const figure = FIGURE.exec(line);
	if (figure) {
		return figureLine(attributes(figure[1] ?? ""));
	}
	const card = CARD_SELF_CLOSING.exec(line);
	if (card) {
		const { description, href, title = "" } = attributes(card[2] ?? "");
		const link = href ? `[${title}](${href})` : `**${title}**`;
		return [`- ${link}${description ? ` — ${description}` : ""}`];
	}
	const titled = TITLED_OPEN.exec(line);
	if (titled) {
		return ["", `**${attributes(titled[2] ?? "").title ?? ""}**`, ""];
	}
	const tab = TAB_OPEN.exec(line);
	if (tab) {
		return ["", `**${attributes(tab[1] ?? "").value ?? ""}**`, ""];
	}
	return DROPPED_LINE.test(line) ? [""] : null;
}

/** Split into lines, marking those inside fenced code blocks (fences included). */
function classifyLines(markdown: string): { code: boolean; text: string }[] {
	let fence: string | null = null;
	return markdown.split("\n").map((text) => {
		const [, marker] = FENCE.exec(text) ?? [];
		if (fence) {
			if (marker === fence) {
				fence = null;
			}
			return { code: true, text };
		}
		if (marker) {
			fence = marker;
			return { code: true, text };
		}
		return { code: false, text };
	});
}

/**
 * Rewrite the MDX components of one docs page into plain Markdown.
 * `siteHref` turns a main-site path (`<SiteLink href="/shop">`) into an
 * absolute URL. Fenced code blocks are left untouched.
 */
export function toPlainMarkdown(
	markdown: string,
	siteHref: (path: string) => string
): string {
	const out: string[] = [];
	let callout: { header: string | null; lines: string[] } | null = null;

	const emit = (...lines: string[]) => {
		(callout ? callout.lines : out).push(...lines);
	};

	for (const { code, text: raw } of classifyLines(markdown)) {
		if (code) {
			emit(raw);
			continue;
		}

		const line = rewriteSiteLinks(raw, siteHref);
		const calloutOpen = CALLOUT_OPEN.exec(line);
		if (calloutOpen && !callout) {
			callout = {
				header: calloutHeader(attributes(calloutOpen[1] ?? "")),
				lines: [],
			};
		} else if (callout && CALLOUT_CLOSE.test(line)) {
			out.push(...quoteCallout(callout.header, callout.lines));
			callout = null;
		} else {
			emit(...(componentLine(line) ?? [line]));
		}
	}

	return `${out.join("\n").replace(BLANK_RUNS, "\n\n").trim()}\n`;
}
