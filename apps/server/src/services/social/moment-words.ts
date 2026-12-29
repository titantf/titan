// What the headlines of a player's moments share (./moment-describe.ts and
// ./moment-describe-site.ts).
import { plainText } from "@hype/contracts/colour-codes";

import { countOf, type FoundItem, POST_ITEMS_KEPT } from "./item-refs";
import { fmt, listed, sentence } from "./post-words";
import type { DescribeContext, Reader } from "./system-post-describe";

/** Names a line spells out before it says "and 3 more". */
const NAMES_MAX = 4;

export const who = (ctx: DescribeContext) => ctx.actorName ?? "Someone";

/** The rows of a payload list; anything else reads as none. */
export const rowsOf = <T>({ p }: Reader, key: string): Partial<T>[] =>
	Array.isArray(p[key]) ? (p[key] as Partial<T>[]) : [];

/** "Ana, Bo and Cy", or "Ana, Bo, Cy, Di and 3 more" of `total` names. */
export function someOf(
	names: readonly string[],
	total: number = names.length
): string {
	const shown = names.slice(0, NAMES_MAX);
	const more = total - shown.length;
	return listed(more > 0 ? [...shown, `${fmt(more)} more`] : shown);
}

/** "3x Name Tag, Pan and 2 more" of `total` finds. */
export function findNames(
	items: readonly Partial<FoundItem>[],
	total: number
): string {
	const counts = new Map<string, number>();
	for (const item of items) {
		const name = plainText(item.name);
		if (name) {
			counts.set(name, (counts.get(name) ?? 0) + countOf(item));
		}
	}
	const shown = [...counts].slice(0, NAMES_MAX);
	const more = total - shown.reduce((sum, [, times]) => sum + times, 0);
	const words = shown.map(([name, times]) =>
		times > 1 ? `${fmt(times)}x ${name}` : name
	);
	return listed(more > 0 ? [...words, `${fmt(more)} more`] : words);
}

/**
 * The line under a headline of many finds; empty when the tiles tell it. The
 * finds of an older post are looked up by name: when one is missing from a row
 * with room left, the words name it.
 */
export function manyFinds(
	items: readonly Partial<FoundItem>[],
	total: number,
	{ items: tiles }: DescribeContext
): string {
	const told =
		tiles &&
		(tiles.more === 0 ||
			tiles.list.length >= POST_ITEMS_KEPT ||
			items.every((item) => item.itemId));
	return told ? "" : sentence(findNames(items, total));
}
