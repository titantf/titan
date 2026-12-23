// What the console box suggests for the line typed so far
// (titantf/titan#1477): names of commands and settings, then a value for the
// argument at the caret. Pure, so it is tested without a browser.
import {
	isDisruptiveRcon,
	isSecretRcon,
	RCON_SOURCE_LABELS,
	type RconCatalog,
	type RconContext,
	type RconEntry,
} from "@hype/contracts/staff-rcon";

import { type ArgValue, argValues, placeholdersOf } from "./suggest-args";

export interface Suggestion {
	/** The arguments after a command's name, "" for anything else. */
	args: string;
	/** The part of the line it replaces. */
	end: number;
	insert: string;
	key: string;
	kind: "name" | "recent" | "value";
	label: string;
	/** The chosen server does not run the plugin that has it. */
	missing: boolean;
	note: string;
	start: number;
	/** A word at the end of the row: where it is from, or "Default". */
	tag: string;
	/** It asks before it runs. */
	warns: boolean;
}

/** The help of the command being typed, and which argument the caret is in. */
export interface RconUsage {
	args: string[];
	at: number;
	description: string;
	name: string;
}

export interface Suggestions {
	items: Suggestion[];
	usage: RconUsage | null;
	/** The word at the caret, "" when nothing of it is typed yet. */
	word: string;
}

const NOTHING: Suggestions = { items: [], usage: null, word: "" };
const LIMIT = 40;
const RECENT_MATCHES = 3;
/** Shorter words are in nearly every description. */
const DESCRIPTION_MIN = 3;
/** `sm plugins force_unload_all`: no name has more words than this. */
const NAME_WORDS = 4;
const TOKEN_RE = /"[^"]*"?|[^\s"]+/g;
/** What is left of the word after the caret; a quoted one goes to its quote. */
const WORD_REST_RE = /^[^\s;"]*/;
const QUOTED_REST_RE = /^[^";]*"?/;
const SPACE_RE = /\s/;
const LEADING_SPACE_RE = /^\s*/;

/** Where the command at the caret starts: after the last `;` not in quotes. */
function segmentStart(before: string): number {
	let start = 0;
	let inQuotes = false;
	for (let at = 0; at < before.length; at += 1) {
		const char = before[at];
		if (char === '"') {
			inQuotes = !inQuotes;
		} else if (char === ";" && !inQuotes) {
			start = at + 1;
		}
	}
	return start + (LEADING_SPACE_RE.exec(before.slice(start))?.[0].length ?? 0);
}

/** How well a name fits what is typed: lower is better, null is not at all. */
function rankName(entry: RconEntry, query: string): number | null {
	const name = entry.name.toLowerCase();
	if (name.startsWith(query)) {
		return 0;
	}
	if (name.includes(`_${query}`) || name.includes(` ${query}`)) {
		return 1;
	}
	if (name.includes(query)) {
		return 2;
	}
	return query.length >= DESCRIPTION_MIN &&
		entry.description.toLowerCase().includes(query)
		? 3
		: null;
}

function nameItems(
	catalog: RconCatalog,
	query: string,
	place: { end: number; start: number }
): Suggestion[] {
	return catalog.entries
		.flatMap((entry) => {
			const rank = rankName(entry, query);
			return rank === null ? [] : [{ entry, rank }];
		})
		.sort(
			(a, b) =>
				Number(a.entry.missing) - Number(b.entry.missing) ||
				a.rank - b.rank ||
				a.entry.name.localeCompare(b.entry.name)
		)
		.slice(0, LIMIT)
		.map(({ entry }) => ({
			...place,
			args: entry.args,
			insert:
				entry.args || entry.defaultValue !== null
					? `${entry.name} `
					: entry.name,
			key: `name:${entry.name}`,
			kind: "name",
			label: entry.name,
			missing: entry.missing,
			note: entry.description,
			tag: RCON_SOURCE_LABELS[entry.source],
			warns: isDisruptiveRcon(entry.name),
		}));
}

/** Earlier lines with these letters; those that start with them come first. */
function recentItems(
	recent: string[],
	query: string,
	place: { end: number; start: number }
): Suggestion[] {
	const found = recent.filter(
		(line) => !isSecretRcon(line) && line.toLowerCase().includes(query)
	);
	const first = (line: string) => Number(!line.toLowerCase().startsWith(query));
	return found
		.sort((a, b) => first(a) - first(b))
		.slice(0, query ? RECENT_MATCHES : LIMIT)
		.map((line) => ({
			...place,
			args: "",
			insert: line,
			key: `recent:${line}`,
			kind: "recent",
			label: line,
			missing: false,
			note: "",
			tag: "Recent",
			warns: false,
		}));
}

/** The command a segment starts with, once a space follows its name. */
function commandOf(segment: string, catalog: RconCatalog): RconEntry | null {
	const words = segment.toLowerCase().split(" ");
	for (
		let count = Math.min(NAME_WORDS, words.length - 1);
		count > 0;
		count -= 1
	) {
		const name = words.slice(0, count).join(" ");
		const entry = catalog.entries.find(
			(row) => row.name.toLowerCase() === name
		);
		if (entry) {
			return entry;
		}
	}
	return null;
}

function valueItems(
	values: ArgValue[],
	query: string,
	place: { end: number; start: number },
	more: boolean
): Suggestion[] {
	const rank = (value: ArgValue) => {
		const label = value.label.toLowerCase();
		if (label.startsWith(query) || value.insert.startsWith(query)) {
			return 0;
		}
		return label.includes(query) || value.note.toLowerCase().includes(query)
			? 1
			: 2;
	};
	return values
		.map((value) => ({ rank: rank(value), value }))
		.filter((row) => row.rank < 2)
		.sort((a, b) => a.rank - b.rank)
		.slice(0, LIMIT)
		.map(({ value }) => ({
			...place,
			args: "",
			insert: more ? `${value.insert} ` : value.insert,
			key: `value:${value.insert}`,
			kind: "value",
			label: value.label,
			missing: false,
			note: value.note,
			tag: value.tag ?? "",
			warns: false,
		}));
}

/** What to offer for `line` with the caret at `caret`. */
export function suggestRcon(
	line: string,
	caret: number,
	catalog: RconCatalog,
	context: RconContext
): Suggestions {
	const before = line.slice(0, caret);
	const start = segmentStart(before);
	const segment = before.slice(start);
	const wordEnd =
		caret + (WORD_REST_RE.exec(line.slice(caret))?.[0].length ?? 0);
	const query = segment.toLowerCase();
	const wholeLine = line.slice(0, start).trim() === "";

	if (!segment) {
		return wholeLine && !line.slice(caret).trim()
			? {
					...NOTHING,
					items: recentItems(context.recent, "", { end: line.length, start }),
				}
			: NOTHING;
	}

	const entry = commandOf(segment, catalog);
	if (!entry) {
		// After a space only a longer name can still match (`sm plugins list`).
		const names = nameItems(catalog, query, { end: wordEnd, start }).filter(
			(item) =>
				!SPACE_RE.test(segment) || item.label.toLowerCase().startsWith(query)
		);
		const recent = wholeLine
			? recentItems(context.recent, query, { end: line.length, start })
			: [];
		return { items: [...recent, ...names], usage: null, word: segment };
	}

	const rest = segment.slice(entry.name.length);
	const tokens = [...rest.matchAll(TOKEN_RE)];
	const last = tokens.at(-1);
	// The last word is still being typed until a space (or a quote) ends it.
	const word =
		last !== undefined && last.index + last[0].length === rest.length
			? last[0]
			: "";
	const done = tokens
		.slice(0, word ? -1 : undefined)
		.map((token) => token[0].replaceAll('"', ""));
	const args =
		entry.defaultValue === null ? placeholdersOf(entry.args) : ["[value]"];
	const values = argValues(entry, done.length, done, catalog, context);
	const place = {
		end: word.startsWith('"')
			? caret + (QUOTED_REST_RE.exec(line.slice(caret))?.[0].length ?? 0)
			: wordEnd,
		start: caret - word.length,
	};
	const longer = nameItems(catalog, query, { end: wordEnd, start }).filter(
		(item) => item.label.toLowerCase().startsWith(query)
	);
	return {
		items: [
			...longer,
			...valueItems(
				values,
				word.replaceAll('"', "").toLowerCase(),
				place,
				done.length < args.length - 1
			),
		],
		usage: {
			args,
			at: Math.min(done.length, args.length - 1),
			description: entry.description,
			name: entry.name,
		},
		word,
	};
}

/** The line with a suggestion put in, and where the caret goes. */
export function applySuggestion(
	line: string,
	item: Suggestion
): { caret: number; line: string } {
	const after = line.slice(item.end);
	// No second space in front of one that is already there.
	const insert =
		item.insert.endsWith(" ") && after.startsWith(" ")
			? item.insert.slice(0, -1)
			: item.insert;
	return {
		caret: item.start + item.insert.length,
		line: line.slice(0, item.start) + insert + after,
	};
}
