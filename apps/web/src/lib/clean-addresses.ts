// Old addresses that chose a page or a tab in their query, and the address of
// its own that page has now (#1637): /market?tab=tf2 is /outpost. The proxy
// sends each old link on in one step (proxy.ts), with its other filters; the
// browser keeps the # part itself. internal-links.test.ts fails when a link of
// ours still uses an old one. next.config.ts cannot do this: its redirects
// carry the old query along.
import {
	OUTPOST_HREF,
	OUTPOST_PAGES,
	type OutpostShow,
	outpostTradeHref,
} from "@/config/outpost-pages";
import { ACCOUNT_ADDRESSES } from "./addresses/account";
import { COMMUNITY_ADDRESSES } from "./addresses/community";
import { LOADOUT_ADDRESSES } from "./addresses/loadout";
import { MARKET_ADDRESSES } from "./addresses/market";
import { PROFILE_ADDRESSES } from "./addresses/profile";
import type { AddressRule } from "./addresses/rule";

const TRADE_ID = /^[a-f\d]{24}$/i;

export const isTradeId = (id: string): boolean => TRADE_ID.test(id);

/** `/market?tab=tf2`, with `trade=<id>` or `show=mine|post|bookmarks`. */
function outpostOf(query: URLSearchParams): string | null {
	if (query.get("tab") !== "tf2") {
		return null;
	}
	const trade = query.get("trade") ?? "";
	if (isTradeId(trade)) {
		return outpostTradeHref(trade);
	}
	const show = query.get("show") ?? "";
	return Object.hasOwn(OUTPOST_PAGES, show)
		? OUTPOST_PAGES[show as OutpostShow].path
		: OUTPOST_HREF;
}

const matches = (from: string | RegExp, pathname: string) =>
	typeof from === "string" ? from === pathname : from.test(pathname);

const RULES: readonly AddressRule[] = [
	{ from: "/market", keys: ["tab", "show", "trade"], to: outpostOf },
	...MARKET_ADDRESSES,
	...LOADOUT_ADDRESSES,
	...PROFILE_ADDRESSES,
	...COMMUNITY_ADDRESSES,
	...ACCOUNT_ADDRESSES,
];

/**
 * Where an old address leads now (path, query and anchor), or null when it is not an
 * old one.
 */
export function cleanAddress(pathname: string, search: string): string | null {
	const query = new URLSearchParams(search);
	for (const rule of RULES) {
		const path = matches(rule.from, pathname) ? rule.to(query, pathname) : null;
		if (path) {
			for (const key of rule.keys) {
				query.delete(key);
			}
			const next = new URL(path, "https://titan.tf");
			for (const [key, value] of query) {
				next.searchParams.append(key, value);
			}
			return `${next.pathname}${next.search}${next.hash}`;
		}
	}
	return null;
}
