// The addresses and the title of the balance votes (#1706). The first list is
// the one an address without `list` is about.
import {
	BALANCE_LIST_IDS,
	type BalanceListId,
	isBalanceList,
	isTextList,
} from "@hype/contracts/balance/lists";
import type {
	BalanceSuggestionSort,
	BalanceSuggestionView,
} from "@hype/contracts/balance/suggestions";
import type { Route } from "next";

const [FIRST_LIST] = BALANCE_LIST_IDS;

/** The view and the order of the votes on the page. */
export interface VotesShown {
	sort: BalanceSuggestionSort;
	view: BalanceSuggestionView;
}

export const balanceListParam = (
	raw: string | string[] | undefined
): BalanceListId => (isBalanceList(raw) ? raw : FIRST_LIST);

/** The list as a param; nothing for the first one. */
export const listParams = (list: BalanceListId): { list?: BalanceListId } =>
	list === FIRST_LIST ? {} : { list };

function withParams(path: string, list: BalanceListId, weapon?: string) {
	const query = new URLSearchParams({
		...listParams(list),
		...(weapon ? { weapon } : {}),
	}).toString();
	return (query ? `${path}?${query}` : path) as Route;
}

/** What the page with the votes of a list is called. */
export const votesTitle = (list: BalanceListId) =>
	isTextList(list) ? "Subtitle votes" : "Weapon balance votes";

export const votesHref = (list: BalanceListId, weapon?: string) =>
	withParams("/workshop/balance", list, weapon);

const SUGGEST = "/workshop/balance/new";

/**
 * The form for a list or for one weapon in it. In the path, not as `?weapon=`:
 * Next loads a page that opens over another one twice when its address has a
 * query (#2015). The id of a subtitle has a "/" of its own.
 */
export const suggestHref = (list: BalanceListId, weapon?: string): Route =>
	`${SUGGEST}/${list}${weapon ? `/${weapon}` : ""}` as Route;

/** The list and the weapon of that address, from the parts after `new`. */
export function suggestPick(parts: readonly string[] = []): {
	list: string | undefined;
	weapon: string;
} {
	const [list, ...weapon] = parts.map(decodeURIComponent);
	return { list, weapon: weapon.join("/") };
}

/** Which votes the page shows, as params; nothing for what it starts with. */
export const viewParams = (
	{ sort, view }: VotesShown,
	defaultView: BalanceSuggestionView = "open"
): Record<string, string> => ({
	...(view === defaultView ? {} : { view }),
	...(sort === "new" ? {} : { sort }),
});

/** The same votes with the subtitles of this episode below them. */
export function episodeHref(
	list: BalanceListId,
	episode: string,
	shown: VotesShown
): Route {
	const query = new URLSearchParams({
		...listParams(list),
		...viewParams(shown),
		episode,
	});
	return `/workshop/balance?${query}` as Route;
}

/**
 * The open votes about a weapon: the vote itself when there is one, else the
 * list. A plain function: a choice between two typed links in one expression
 * is too much for TypeScript (TS2590).
 */
export function openVotesHref(
	list: BalanceListId,
	weapon: string,
	open: readonly string[]
): Route {
	if (open.length === 1) {
		return `/workshop/balance/${open[0]}` as Route;
	}
	return votesHref(list, weapon);
}

/** Everything about one weapon: its stats now and its votes (#1870). */
export const weaponHref = (list: BalanceListId, weapon: string): Route =>
	`/workshop/balance/weapon/${list}/${weapon}` as Route;

/** Where a card opens: a subtitle has no page, so its vote or a new one. */
export function overviewHref(
	list: BalanceListId,
	id: string,
	open: readonly string[]
): Route {
	if (!isTextList(list)) {
		return weaponHref(list, id);
	}
	if (open.length > 0) {
		return openVotesHref(list, id, open);
	}
	return suggestHref(list, id);
}

/** The votes about a weapon that are over. */
export const decidedHref = (list: BalanceListId, weapon: string): Route =>
	`${votesHref(list, weapon)}&view=decided` as Route;
