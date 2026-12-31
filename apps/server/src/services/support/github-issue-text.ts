// Text of the public GitHub issue a bug ticket opens (#972): title, body,
// labels, and the "same bug again" test for the 24 h dedupe. Pure: no I/O.
// The issue is public, so player text loses the author's name, Steam IDs, IP
// addresses, e-mail addresses, links to people and Discord ids, and it can not
// ping anyone, link issues or people, or show pictures on GitHub. A plain web
// link (a screenshot, a clip) stays as the player typed it.
import { escapeRegex } from "@hype/db/lib/text";

import { categoryGroup } from "./categories";
import { parseTicketMap } from "./ticket-maps";

/** Categories of the "Bugs" and "Map bugs" groups (./categories.ts). */
export const isBugCategory = (category: string): boolean => {
	const group = categoryGroup(category);
	return group === "bugs" || group === "map-bugs";
};

/** Bugs that happen on a game server (in-game `!report` menu and the form). */
const GAME_CATEGORIES = new Set([
	"Gamemode Bug",
	"Item Bug",
	"Item/Loot Bug",
	"Mann vs Machine Bug",
	"Map Bug",
	"Quest Bug",
	"Server Bug",
]);
const WEB_CATEGORIES = new Set(["Forum Bug", "Website Bug"]);

const BASE_LABELS = ["type:bug", "needs-repro"] as const;

/** What the issue needs to know about the ticket. */
export interface IssueTicket {
	attachments?: { name: string; url: string }[];
	category: string;
	createdAt: Date;
	message: string;
	number: number;
	/** The author's name, taken out of their text; null = unknown. */
	playerName?: string | null;
	/** Absent = the website. */
	source?: string | null;
	subject: string;
}

/** `type:bug`, `needs-repro`, plus where the bug lives when that is known. */
export function issueLabels(t: Pick<IssueTicket, "category" | "source">) {
	const labels: string[] = [...BASE_LABELS];
	const web = WEB_CATEGORIES.has(t.category);
	if (GAME_CATEGORIES.has(t.category) || (t.source === "game" && !web)) {
		labels.push("area:game-server");
	} else if (web || !t.source) {
		labels.push("area:web");
	}
	return labels;
}

const SCRUBS: readonly [RegExp, string][] = [
	// Links that name a person: Steam profiles and trade links, Discord,
	// Titan profiles, GitHub (which also links back from the other side).
	[
		/(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/(?:profiles|id|user|tradeoffer)\/[^\s)\]>]*/gi,
		"[steam profile]",
	],
	[/(?:https?:\/\/)?\bs\.team\/[^\s)\]>]*/gi, "[steam profile]"],
	[
		/(?:https?:\/\/)?(?:www\.)?\b(?:discord\.gg|discord(?:app)?\.com\/(?:channels|invite|users))\/[^\s)\]>]*/gi,
		"[discord link]",
	],
	[
		/(?:https?:\/\/)?(?:www\.)?\btitan\.tf\/(?:profiles|u)\/[^\s)\]>]*/gi,
		"[profile link]",
	],
	[/(?:https?:\/\/)?(?:[\w-]+\.)*\bgithub\.com\/[^\s)\]>]*/gi, "[github link]"],
	[/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]"],
	[/\b7656119\d{10}\b/g, "[steam id]"],
	[/\bSTEAM_[0-5]:[01]:\d+\b/gi, "[steam id]"],
	[/\[?\bU:[01]:\d+\]?/g, "[steam id]"],
	// IPv4 (with port), IPv6.
	[/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?\b/g, "[ip]"],
	[/\b(?:[0-9a-f]{1,4}:){1,6}(?::[0-9a-f]{1,4}){1,6}\b/gi, "[ip]"],
	[/\b(?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{1,4}\b/gi, "[ip]"],
	// Discord user / role mentions and other long numeric ids (snowflakes).
	[/<@[!&]?\d+>/g, "[user]"],
	[/\b\d{17,20}\b/g, "[id]"],
];

/** A shorter name is too often an ordinary word ("me", "it"). */
const NAME_MIN = 3;

/** Text without this player's name, where it stands as a word of its own. */
function withoutName(text: string, name: string | null | undefined): string {
	const known = name?.trim() ?? "";
	if (known.length < NAME_MIN) {
		return text;
	}
	const whole = `(?<![\\p{L}\\p{N}])${escapeRegex(known)}(?![\\p{L}\\p{N}])`;
	return text.replace(new RegExp(whole, "giu"), "[player]");
}

/**
 * Player text without personal data: Steam IDs, IPs, e-mail, links to people
 * and, when given, the author's name.
 */
export function scrubPersonalData(text: string, name?: string | null): string {
	let out = text;
	for (const [pattern, replacement] of SCRUBS) {
		out = out.replace(pattern, replacement);
	}
	return withoutName(out, name);
}

const ZWSP = "\u200b";

/**
 * No @mention pings, no #123 or GH-123 cross-links, and no HTML, Markdown
 * links or pictures from player text, also not written as "&#64;" entities.
 */
const neutralize = (text: string): string =>
	text
		.replace(/\r\n?/g, "\n")
		.replace(/\\/g, "\\\\")
		.replace(/&(?=#|[a-z][a-z0-9]*;)/gi, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/[[\]]/g, "\\$&")
		.replace(/@(?=[\w-])/g, `@${ZWSP}`)
		.replace(/#(?=\d)/g, `#${ZWSP}`)
		.replace(/\bGH-(?=\d)/gi, `$&${ZWSP}`);

/** Public form of player text: scrubbed, neutralized. */
export const publicText = (text: string, name?: string | null): string =>
	neutralize(scrubPersonalData(text, name));

const PLACE = /\(([^()@]+?)(?: Wave (\d+))? @ ([^)]*)\)\s*$/;
const DETAILS = /\*\*Details\*\*\s*([\s\S]*)$/;
/** Between two words of any language; a mark is part of its letter. */
const NOT_WORD = /[^\p{L}\p{M}\p{N}]+/u;
/** "a" or "2" says nothing alone, one Chinese character is a word. */
const ONE_SIGN = /^[a-z0-9]?$/;
/** Extension of a stored file name. */
const FILE_TYPE = /\.([a-z0-9]{1,5})$/i;
const TEST_WORD = /\btest(s|ed|ing)?\b/i;

/**
 * Map, wave and server (its name, or the address of one without a name) of an
 * in-game subject: "Map Bug (map Wave 3 @ titan.tf HK | x1000)".
 */
export function subjectPlace(subject: string): {
	map: string | null;
	server: string | null;
	wave: number | null;
} {
	const where = PLACE.exec(subject);
	return {
		map: parseTicketMap(subject),
		server: where?.[3]?.trim() || null,
		wave: where?.[2] ? Number(where[2]) : null,
	};
}

/** The player's own words: the "Details" part of a bug report form, else all of it. */
function reportText(message: string): string {
	const details = DETAILS.exec(message)?.[1]?.trim();
	return details || message.trim();
}

const MAX_TITLE = 100;
const MAX_TEXT = 6000;

const clip = (text: string, max: number): string =>
	text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;

export function issueTitle(t: IssueTicket): string {
	const { map } = subjectPlace(t.subject);
	const head = map ? `${t.category} on ${scrubPersonalData(map)}` : t.category;
	const summary = scrubPersonalData(reportText(t.message), t.playerName)
		.replace(/[*_`#>[\]]/g, "")
		.replace(/\s+/g, " ")
		.trim();
	return clip(summary ? `${head}: ${summary}` : head, MAX_TITLE);
}

const SOURCE_LABELS: Record<string, string> = {
	discord: "Discord",
	game: "in-game report",
	steam: "Steam chat",
};

const quote = (text: string): string =>
	text
		.split("\n")
		.map((line) => `> ${line}`)
		.join("\n");

const utc = (d: Date): string =>
	`${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;

/** Hidden marker: which ticket an issue or comment came from. */
export const ticketMarker = (number: number): string =>
	`<!-- titan-ticket:${number} -->`;

export interface IssueContext {
	/** Server display name, already public text; null = left out. */
	serverName?: string | null;
	/** Staff ticket page (absolute). */
	staffUrl: string;
}

function facts(t: IssueTicket, ctx: IssueContext): string[] {
	const place = subjectPlace(t.subject);
	const lines = [`**Category:** ${t.category}`];
	if (place.map) {
		const wave = place.wave ? ` (wave ${place.wave})` : "";
		lines.push(`**Map:** ${publicText(place.map)}${wave}`);
	}
	if (ctx.serverName) {
		lines.push(`**Server:** ${ctx.serverName}`);
	}
	const via = SOURCE_LABELS[t.source ?? ""] ?? "website";
	lines.push(`**Reported:** ${utc(t.createdAt)} via ${via}`);
	lines.push(`**Staff ticket:** [#${t.number}](${ctx.staffUrl}) (staff only)`);
	return lines;
}

function report(t: IssueTicket): string {
	const text = clip(publicText(t.message.trim(), t.playerName), MAX_TEXT);
	return text ? quote(text) : "_No text._";
}

/**
 * Links to the ticket's files, which only its author and staff can open. File
 * names stay on the ticket: they are the player's own words.
 */
function attachments(t: IssueTicket): string[] {
	if (!t.attachments?.length) {
		return [];
	}
	return [
		"",
		"### Attachments (staff only)",
		...t.attachments.map((a, i) => {
			const type = FILE_TYPE.exec(a.name)?.[1] ?? "file";
			return `- [File ${i + 1} (${type})](${a.url})`;
		}),
	];
}

export function issueBody(t: IssueTicket, ctx: IssueContext): string {
	return [
		...facts(t, ctx),
		"",
		"### Report",
		report(t),
		...attachments(t),
		"",
		`<sub>Opened automatically from support ticket #${t.number}. Steam IDs, IP addresses and other personal data are removed; staff replies stay in the ticket.</sub>`,
		ticketMarker(t.number),
	].join("\n");
}

/** Comment on the open issue when the same bug comes in again within 24 h. */
export function duplicateComment(t: IssueTicket, ctx: IssueContext): string {
	return [
		`Reported again in support ticket [#${t.number}](${ctx.staffUrl}) (staff only), ${utc(t.createdAt)}.`,
		"",
		report(t),
		...attachments(t),
		ticketMarker(t.number),
	].join("\n");
}

/* ------------------------------ dedupe ----------------------------------- */

const comparable = (text: string): string =>
	scrubPersonalData(reportText(text)).toLowerCase().trim();

const words = (text: string): Set<string> =>
	new Set(
		comparable(text)
			.split(NOT_WORD)
			.filter((w) => !ONE_SIGN.test(w))
	);

/** Share of words two reports have in common (Jaccard) at which they count as the same. */
export const SAME_TEXT = 0.8;

/** Near-identical report text (word overlap). */
export function sameText(a: string, b: string): boolean {
	const x = words(a);
	const y = words(b);
	if (x.size === 0 || y.size === 0) {
		// No words to count: only the very same text is the same bug.
		return comparable(a) === comparable(b);
	}
	let shared = 0;
	for (const w of x) {
		if (y.has(w)) {
			shared += 1;
		}
	}
	return shared / (x.size + y.size - shared) >= SAME_TEXT;
}

/** Same bug: same category, same map (or both without one), near-identical text. */
export function sameBug(
	a: Pick<IssueTicket, "category" | "message" | "subject">,
	b: Pick<IssueTicket, "category" | "message" | "subject">
): boolean {
	return (
		a.category === b.category &&
		parseTicketMap(a.subject) === parseTicketMap(b.subject) &&
		sameText(a.message, b.message)
	);
}

/** Staff testing the flow (tickets #860, #861): staff author and "test" in the text. */
export const looksLikeTest = (t: Pick<IssueTicket, "message" | "subject">) =>
	TEST_WORD.test(`${t.subject}\n${t.message}`);
