// Text of the public GitHub issue a bug ticket opens (#972): title, body,
// labels, and the "same bug again" test for the 24 h dedupe. Pure: no I/O.
// The issue is public, so player text loses Steam IDs, IP addresses, e-mail
// addresses, profile links and Discord ids, and its @mentions and #references
// can not ping or link anything on GitHub.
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

export const BASE_LABELS = ["type:bug", "needs-repro"] as const;

/** What the issue needs to know about the ticket. */
export interface IssueTicket {
	attachments?: { name: string; url: string }[];
	category: string;
	createdAt: Date;
	message: string;
	number: number;
	/** Absent = the website. */
	source?: string | null;
	subject: string;
}

/** `type:bug`, `needs-repro`, plus where the bug lives when that is known. */
export function issueLabels(t: Pick<IssueTicket, "category" | "source">) {
	const labels: string[] = [...BASE_LABELS];
	if (t.source === "game" || GAME_CATEGORIES.has(t.category)) {
		labels.push("area:game-server");
	} else if (WEB_CATEGORIES.has(t.category) || !t.source) {
		labels.push("area:web");
	}
	return labels;
}

const SCRUBS: readonly [RegExp, string][] = [
	// Links that name a player: Steam community profiles and ids.
	[
		/https?:\/\/(?:www\.)?steamcommunity\.com\/(?:profiles|id)\/[^\s)\]>]*/gi,
		"[steam profile]",
	],
	[/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]"],
	[/\b7656119\d{10}\b/g, "[steam id]"],
	[/\bSTEAM_[0-5]:[01]:\d+\b/gi, "[steam id]"],
	[/\[?\bU:[01]:\d+\]?/g, "[steam id]"],
	// IPv4 (with port), IPv6.
	[/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?\b/g, "[ip]"],
	[/\b(?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{1,4}\b/gi, "[ip]"],
	// Discord user / role mentions and other long numeric ids (snowflakes).
	[/<@[!&]?\d+>/g, "[user]"],
	[/\b\d{17,20}\b/g, "[id]"],
];

/** Player text without personal data (Steam IDs, IPs, e-mail, profile links). */
export function scrubPersonalData(text: string): string {
	let out = text;
	for (const [pattern, replacement] of SCRUBS) {
		out = out.replace(pattern, replacement);
	}
	return out;
}

const ZWSP = "\u200b";

/** No @mention pings, no #123 cross-links, no HTML from player text. */
const neutralize = (text: string): string =>
	text
		.replace(/@(?=[\w-])/g, `@${ZWSP}`)
		.replace(/#(?=\d)/g, `#${ZWSP}`)
		.replace(/</g, "&lt;");

/** Public form of player text: scrubbed, neutralized. */
export const publicText = (text: string): string =>
	neutralize(scrubPersonalData(text));

const PLACE = /\(([^()@]+?)(?: Wave (\d+))? @ ([^)]*)\)\s*$/;
const DETAILS = /\*\*Details\*\*\s*([\s\S]*)$/;
const NOT_WORD = /[^a-z0-9]+/;
const TEST_WORD = /\btest(s|ed|ing)?\b/i;

/** Map, wave and server address of an in-game subject ("Map Bug (map Wave 3 @ ip:port)"). */
export function subjectPlace(subject: string): {
	address: string | null;
	map: string | null;
	wave: number | null;
} {
	const where = PLACE.exec(subject);
	return {
		address: where?.[3]?.trim() || null,
		map: parseTicketMap(subject),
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
	const head = map ? `${t.category} on ${map}` : t.category;
	const summary = scrubPersonalData(reportText(t.message))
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
	/** Server display name for the subject's address; null = left out. */
	serverName?: string | null;
	/** Staff ticket page (absolute). */
	staffUrl: string;
}

function facts(t: IssueTicket, ctx: IssueContext): string[] {
	const place = subjectPlace(t.subject);
	const lines = [`**Category:** ${t.category}`];
	if (place.map) {
		const wave = place.wave ? ` (wave ${place.wave})` : "";
		lines.push(`**Map:** ${place.map}${wave}`);
	}
	if (ctx.serverName) {
		lines.push(`**Server:** ${publicText(ctx.serverName)}`);
	}
	const via = SOURCE_LABELS[t.source ?? ""] ?? "website";
	lines.push(`**Reported:** ${utc(t.createdAt)} via ${via}`);
	lines.push(`**Staff ticket:** [#${t.number}](${ctx.staffUrl}) (staff only)`);
	return lines;
}

function report(t: IssueTicket): string {
	const text = clip(publicText(t.message.trim()), MAX_TEXT);
	return text ? quote(text) : "_No text._";
}

function attachments(t: IssueTicket): string[] {
	if (!t.attachments?.length) {
		return [];
	}
	return [
		"",
		"### Attachments (staff only)",
		...t.attachments.map(
			(a) => `- [${publicText(a.name).replace(/[[\]]/g, "")}](${a.url})`
		),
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

const words = (text: string): Set<string> =>
	new Set(
		scrubPersonalData(reportText(text))
			.toLowerCase()
			.split(NOT_WORD)
			.filter((w) => w.length > 1)
	);

/** Share of words two reports have in common (Jaccard) at which they count as the same. */
export const SAME_TEXT = 0.8;

/** Near-identical report text (word overlap). */
export function sameText(a: string, b: string): boolean {
	const x = words(a);
	const y = words(b);
	if (x.size === 0 || y.size === 0) {
		return x.size === y.size;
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
