// Planners for the one-off item schema upgrade (apps/server/scripts/
// item-schema-upgrade.ts). Pure functions over plain rows, so the decisions
// are unit tested without a database:
// - link rarity variants: definitions of one type that share a name across
//   rarities get `parentId` = the lowest rarity one (TF2 style base item);
// - strip the type explanation the legacy shop pasted into every item's
//   description (the paragraphs in ./legacy-explanations.ts); the text now
//   lives once per type in @hype/contracts/item-schema.
import { itemTypeExplanation } from "@hype/contracts/item-schema";
import { ITEM_QUALITIES } from "@hype/contracts/items";
import { cleanItemName } from "@hype/db";

import {
	LEGACY_EMPTY_DESCRIPTION,
	LEGACY_TYPE_EXPLANATIONS,
} from "./legacy-explanations";

export interface VariantRow {
	_id: unknown;
	name: string;
	parentId?: unknown;
	quality?: string | null;
	type?: string | null;
}

export interface ParentLink {
	id: string;
	parentId: string;
}

export interface VariantPlan {
	/** "Type: name" skipped because two definitions share a rarity (needs staff). */
	ambiguous: string[];
	/** Families linked (one base item each). */
	families: number;
	links: ParentLink[];
}

const rank = (q: string | null | undefined) => {
	const i = ITEM_QUALITIES.indexOf((q ?? "") as never);
	return i < 0 ? ITEM_QUALITIES.length : i;
};

/**
 * Groups definitions by type and display name (colour codes and case
 * ignored), so a Chat Dye and a Name Dye of one name never become a family.
 * A group with two or more rarities and one definition per rarity becomes a
 * family; groups that already have a link are left alone (staff may have
 * linked them by hand).
 */
export function planVariantLinks(rows: VariantRow[]): VariantPlan {
	const groups = new Map<string, { label: string; rows: VariantRow[] }>();
	for (const row of rows) {
		const name = cleanItemName(row.name).trim();
		if (name) {
			const type = (row.type ?? "").trim();
			const key = `${type.toLowerCase()}\u0000${name.toLowerCase()}`;
			const group = groups.get(key) ?? {
				label: `${type}: ${name}`,
				rows: [],
			};
			group.rows.push(row);
			groups.set(key, group);
		}
	}
	const links: ParentLink[] = [];
	const ambiguous: string[] = [];
	let families = 0;
	for (const { label, rows: group } of groups.values()) {
		if (group.length < 2 || group.some((r) => r.parentId)) {
			continue;
		}
		const qualities = new Set(group.map((r) => r.quality ?? ""));
		if (qualities.size !== group.length) {
			ambiguous.push(label);
			continue;
		}
		const sorted = [...group].sort(
			(a, b) =>
				rank(a.quality) - rank(b.quality) ||
				String(a._id).localeCompare(String(b._id))
		);
		const base = sorted[0] as VariantRow;
		families += 1;
		for (const row of sorted.slice(1)) {
			links.push({ id: String(row._id), parentId: String(base._id) });
		}
	}
	return { ambiguous: ambiguous.sort(), families, links };
}

/* ------------------------------ paragraphs ------------------------------- */

/** Legacy descriptions use real or escaped (`\n`) line breaks. */
const LINE_BREAK = /\\r\\n|\\n|\r\n|\n/gu;

/** Comparison form of a paragraph: one line, single spaces, lower case. */
export const paragraphKey = (text: string): string =>
	text.replace(/\s+/gu, " ").trim().toLowerCase();

export interface Paragraph {
	/** End offset in the raw description (exclusive). */
	end: number;
	/** paragraphKey of the paragraph. */
	key: string;
	start: number;
}

/** The paragraphs of a raw description (separated by blank lines). */
export function paragraphs(raw: string): Paragraph[] {
	const lines: { end: number; start: number }[] = [];
	let start = 0;
	for (const m of raw.matchAll(LINE_BREAK)) {
		lines.push({ end: m.index, start });
		start = m.index + m[0].length;
	}
	lines.push({ end: raw.length, start });
	const out: Paragraph[] = [];
	let open: { end: number; start: number } | null = null;
	for (const line of lines) {
		if (raw.slice(line.start, line.end).trim()) {
			open = { end: line.end, start: open ? open.start : line.start };
			continue;
		}
		if (open) {
			out.push({ ...open, key: paragraphKeyAt(raw, open) });
			open = null;
		}
	}
	if (open) {
		out.push({ ...open, key: paragraphKeyAt(raw, open) });
	}
	return out;
}

const paragraphKeyAt = (raw: string, at: { end: number; start: number }) =>
	paragraphKey(raw.slice(at.start, at.end).replace(LINE_BREAK, " "));

/**
 * The description without the paragraphs `drop` matches, the rest kept
 * verbatim and joined with the description's own paragraph separator.
 * Null when nothing matches.
 */
export function stripParagraphs(
	raw: string,
	drop: (key: string) => boolean
): { after: string; removed: string[] } | null {
	const all = paragraphs(raw);
	const kept = all.filter((p) => !drop(p.key));
	if (kept.length === all.length) {
		return null;
	}
	const removed = all.filter((p) => drop(p.key)).map((p) => p.key);
	const [first, second] = all;
	const separator =
		first && second ? raw.slice(first.end, second.start) : "\n\n";
	const after = kept
		.map((p) => raw.slice(p.start, p.end).trim())
		.join(separator);
	return { after, removed };
}

/* ------------------------------ explanations ------------------------------ */

export interface DescriptionRow {
	_id: unknown;
	description?: string | null;
	type?: string | null;
}

export interface DescriptionStrip {
	after: string;
	before: string;
	id: string;
	/** paragraphKey of every paragraph removed. */
	removed: string[];
	type: string;
}

export interface RepeatedParagraph {
	count: number;
	text: string;
	type: string;
}

export interface ExplanationPlan {
	/** Type to how many descriptions lose their embedded explanation. */
	perType: Record<string, number>;
	/** Descriptions that lose "No description." (their type has a shared text). */
	placeholders: number;
	/** Paragraphs still repeated within a type after the strip (kept, for staff). */
	repeatedKept: RepeatedParagraph[];
	strips: DescriptionStrip[];
}

const LEGACY_KEYS_LONGEST_FIRST = Object.keys(LEGACY_TYPE_EXPLANATIONS).sort(
	(a, b) => b.length - a.length
);
const EMPTY_KEY = paragraphKey(LEGACY_EMPTY_DESCRIPTION);

/** Keys of a type's legacy explanation paragraphs (same lookup as the shared text). */
export function legacyExplanationKeys(type: string): Set<string> {
	const key = Object.hasOwn(LEGACY_TYPE_EXPLANATIONS, type)
		? type
		: LEGACY_KEYS_LONGEST_FIRST.find((k) => type.includes(k));
	const texts = key ? (LEGACY_TYPE_EXPLANATIONS[key] ?? []) : [];
	return new Set(texts.map(paragraphKey));
}

function countParagraphs(
	repeats: Map<string, Map<string, number>>,
	type: string,
	text: string
) {
	const counts = repeats.get(type) ?? new Map<string, number>();
	for (const key of new Set(paragraphs(text).map((p) => p.key))) {
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	repeats.set(type, counts);
}

/**
 * Per item, removes the paragraphs that are its type's legacy explanation
 * (any position) and the "No description." placeholder, but only for types
 * that now have a shared explanation, so every item still shows text. Every
 * other paragraph stays exactly as written.
 */
export function planExplanationStrips(
	rows: DescriptionRow[],
	{ minRepeat = 3 } = {}
): ExplanationPlan {
	const strips: DescriptionStrip[] = [];
	const perType: Record<string, number> = {};
	let placeholders = 0;
	const repeats = new Map<string, Map<string, number>>();
	for (const row of rows) {
		const type = (row.type ?? "").trim();
		const before = row.description ?? "";
		const legacy = legacyExplanationKeys(type);
		const res = itemTypeExplanation(type)
			? stripParagraphs(before, (k) => legacy.has(k) || k === EMPTY_KEY)
			: null;
		if (res) {
			strips.push({ ...res, before, id: String(row._id), type });
			if (res.removed.some((k) => legacy.has(k))) {
				perType[type] = (perType[type] ?? 0) + 1;
			}
			if (res.removed.includes(EMPTY_KEY)) {
				placeholders += 1;
			}
		}
		countParagraphs(repeats, type, res ? res.after : before);
	}
	const repeatedKept = [...repeats].flatMap(([type, counts]) =>
		[...counts]
			.filter(([, count]) => count >= minRepeat)
			.map(([text, count]) => ({ count, text, type }))
	);
	repeatedKept.sort(
		(a, b) => b.count - a.count || a.type.localeCompare(b.type)
	);
	return { placeholders, perType, repeatedKept, strips };
}

/**
 * Paragraphs a strip removed that are neither the type's legacy explanation
 * nor the placeholder: the audit the dry run prints (always empty).
 */
export function lostText(strip: DescriptionStrip): string[] {
	const allowed = legacyExplanationKeys(strip.type);
	allowed.add(EMPTY_KEY);
	const removed = paragraphs(strip.before).map((p) => p.key);
	for (const key of paragraphs(strip.after).map((p) => p.key)) {
		const i = removed.indexOf(key);
		if (i >= 0) {
			removed.splice(i, 1);
		}
	}
	return removed.filter((key) => !allowed.has(key));
}
