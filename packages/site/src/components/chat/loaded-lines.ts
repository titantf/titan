// Which lines of a loaded channel are gone: live updates that were away can't
// tell what was deleted meanwhile, so the loaded part is read again (#6209 in
// the launcher, #6238 on the website).
import type { MessagesResponse } from "@hype/contracts/chat";

const OBJECT_ID = /^[0-9a-f]{24}$/iu;

/** The id right before `id`, so that a read after it starts with `id`. */
export function idBefore(id: string): string {
	const value = OBJECT_ID.test(id) ? BigInt(`0x${id}`) : BigInt(0);
	return value > BigInt(0)
		? (value - BigInt(1)).toString(16).padStart(24, "0")
		: id;
}

/**
 * Lines of `shown` that titan.tf no longer has, by one page read after `after`.
 * Nothing is said about lines past the end of the page, and `shown` has to be
 * from before the page was asked for: a line may come in while it is read.
 */
export function goneLines(
	shown: readonly string[],
	after: string,
	{
		cursor,
		hasMore,
		items,
	}: Pick<MessagesResponse, "cursor" | "hasMore" | "items">
): ReadonlySet<string> {
	if (hasMore && !cursor.after) {
		return new Set();
	}
	const end = hasMore ? cursor.after : null;
	const there = new Set(items.map((item) => item.id));
	return new Set(
		shown.filter(
			(id) => id > after && (end === null || id <= end) && !there.has(id)
		)
	);
}
