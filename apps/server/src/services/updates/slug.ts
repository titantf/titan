// Entry slugs: the title in lower-case ASCII words plus the UTC date
// (`season-of-horror-2022-08-20`). Set once, on insert, and never changed.

import { UPDATE_SLUG_MAX } from "@hype/contracts/updates-limits";
import { UpdateEntryModel } from "@hype/db";

const MARKS_RE = /[̀-ͯ]/g;
const NON_WORD_RE = /[^a-z0-9]+/g;
const EDGE_HYPHEN_RE = /^-+|-+$/g;

/** The slug base of a title and date, at most UPDATE_SLUG_MAX less room for "-NN". */
export function slugBase(title: string, date: Date): string {
	const day = date.toISOString().slice(0, 10);
	const words = title
		.normalize("NFKD")
		.replace(MARKS_RE, "")
		.toLowerCase()
		.replaceAll("&", " and ")
		.replace(NON_WORD_RE, "-")
		.replace(EDGE_HYPHEN_RE, "");
	const room = UPDATE_SLUG_MAX - day.length - 4;
	let head = words.slice(0, room);
	if (words.length > room) {
		const cut = head.lastIndexOf("-");
		head = cut > room / 2 ? head.slice(0, cut) : head;
	}
	head = head.replace(EDGE_HYPHEN_RE, "");
	return head ? `${head}-${day}` : `update-${day}`;
}

/**
 * A free slug for a new entry: the base, or the base with -2, -3 and so on
 * when another entry (same title, same day) has it.
 */
export async function freeSlug(title: string, date: Date): Promise<string> {
	const base = slugBase(title, date);
	const taken = new Set(
		(
			await UpdateEntryModel.find({ slug: { $regex: `^${base}(-\\d+)?$` } })
				.select("slug")
				.lean()
		).map((d) => d.slug)
	);
	if (!taken.has(base)) {
		return base;
	}
	let n = 2;
	while (taken.has(`${base}-${n}`)) {
		n += 1;
	}
	return `${base}-${n}`;
}
