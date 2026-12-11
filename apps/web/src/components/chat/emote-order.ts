// Order of the emote gallery (`?sort=`), applied in the browser: the page
// loads the whole catalogue (the emote picker needs every emote).
import type { EmoteItem } from "@hype/contracts/chat";
import type { EmoteSort } from "@hype/contracts/chat-lists";
import type { Compare } from "@hype/contracts/list-options";
import { byText, byValue, sortRows } from "@hype/contracts/list-options";

const createdAt = (e: EmoteItem) => new Date(e.createdAt);

/** null keeps the server's order (most favourited, then oldest). */
const COMPARATORS: Record<EmoteSort, Compare<EmoteItem> | null> = {
	name: byText((e) => e.name),
	newest: byValue(createdAt),
	oldest: byValue(createdAt, true),
	popular: null,
};

/** The emotes in the order of `sort`. */
export function orderEmotes(
	items: readonly EmoteItem[],
	sort: EmoteSort
): EmoteItem[] {
	const compare = COMPARATORS[sort];
	return compare ? sortRows(items, "by", { by: compare }) : [...items];
}
