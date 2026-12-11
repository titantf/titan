"use client";

// Where the Outpost is, kept in the page link next to the market's own
// `tab`: which list is open, the item search and its side, or one trade.
//
//   /market?tab=tf2&item=team+captain&side=want
//   /market?tab=tf2&trade=<id>

import type { ListingSide } from "@hype/contracts/tf2-trading";
import { LISTING_SIDES } from "@hype/contracts/tf2-trading";
import { useCallback, useEffect, useRef, useState } from "react";

export const OUTPOST_SHOWS = ["open", "bookmarks", "mine", "post"] as const;
export type OutpostShow = (typeof OUTPOST_SHOWS)[number];

export interface OutpostAddress {
	/** Words of an item name the lists are searched for. */
	item: string;
	show: OutpostShow;
	/** The side of a trade the search looks at; any by default. */
	side: ListingSide;
	/** One trade on its own, by id; empty for the lists. */
	trade: string;
}

const KEYS = ["show", "item", "side", "trade"] as const;
const TRADE_ID = /^[a-f\d]{24}$/iu;
/** The longest item search the board takes. */
export const MAX_ITEM_SEARCH = 60;

export const OUTPOST_HOME: OutpostAddress = {
	item: "",
	show: "open",
	side: "any",
	trade: "",
};

export function readOutpost(search: string): OutpostAddress {
	const query = new URLSearchParams(search);
	const show = query.get("show") ?? "";
	const side = query.get("side") ?? "";
	const trade = query.get("trade") ?? "";
	return {
		item: (query.get("item") ?? "").slice(0, MAX_ITEM_SEARCH),
		show: OUTPOST_SHOWS.find((known) => known === show) ?? "open",
		side: LISTING_SIDES.find((known) => known === side) ?? "any",
		trade: TRADE_ID.test(trade) ? trade : "",
	};
}

/** The query string of an address; what `search` holds beside it stays. */
export function writeOutpost(address: OutpostAddress, search = ""): string {
	const query = new URLSearchParams(search);
	for (const key of KEYS) {
		query.delete(key);
	}
	if (address.trade) {
		query.set("trade", address.trade);
		return query.toString();
	}
	if (address.show !== "open") {
		query.set("show", address.show);
	}
	if (address.item) {
		query.set("item", address.item);
	}
	if (address.side !== "any") {
		query.set("side", address.side);
	}
	return query.toString();
}

/** The link of one trade, for sharing and for the sign-in round trip. */
export function tradeHref(id: string): string {
	return `/market?tab=tf2&trade=${id}`;
}

export type GoTo = (
	patch: Partial<OutpostAddress>,
	mode?: "push" | "replace"
) => void;

/**
 * The Outpost's address as state. A change is written with the History API
 * (`replace` while typing, `push` for a step worth going back over). The
 * market page rewrites the link when its own tab changes, so the address is
 * read again after every render and on Back and Forward.
 */
export function useOutpostAddress(): [OutpostAddress, GoTo] {
	const [address, setAddress] = useState(() =>
		readOutpost(window.location.search)
	);
	const seen = useRef(window.location.search);

	useEffect(() => {
		const adopt = () => {
			if (window.location.search !== seen.current) {
				seen.current = window.location.search;
				setAddress(readOutpost(window.location.search));
			}
		};
		adopt();
		window.addEventListener("popstate", adopt);
		return () => window.removeEventListener("popstate", adopt);
	});

	const goTo = useCallback<GoTo>((patch, mode = "push") => {
		const next = { ...readOutpost(window.location.search), ...patch };
		const query = writeOutpost(next, window.location.search);
		const url = `${window.location.pathname}?${query}`;
		if (mode === "push") {
			window.history.pushState(null, "", url);
		} else {
			window.history.replaceState(null, "", url);
		}
		seen.current = window.location.search;
		setAddress(next);
	}, []);

	return [address, goTo];
}
