"use client";

// Where the Outpost is (#1637): the list, form or trade that is open is the
// path (config/outpost-pages.ts), and the query holds the search: which kind of
// items (#1356: titan trade posts live here too), the item with its quality,
// skin, wear, unusual effect and side.
//
//   /outpost?item=team+captain&side=want
//   /outpost?kind=tf2&itemQuality=unusual&itemEffect=13
//   /outpost?kind=tf2&itemSkin=14&itemWear=1
//   /outpost/mine?kind=titan
//   /outpost/mine?closed=1
//   /outpost/<id>

import { WEARS, type Wear } from "@hype/contracts/tf2-items/skin";
import {
	LISTING_SIDES,
	type ListingSide,
	type Quality,
} from "@hype/contracts/tf2-trading";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";

import {
	OUTPOST_HREF,
	OUTPOST_PAGES,
	type OutpostShow,
	outpostTradeHref,
} from "@/config/outpost-pages";
import { isTradeId } from "@/lib/clean-addresses";

import { qualityOf } from "./qualities";

const SHOWS = Object.keys(OUTPOST_PAGES) as OutpostShow[];

/** Which items the lists show: both kinds (the default), titan or TF2. */
export const OUTPOST_KINDS = ["both", "titan", "tf2"] as const;
export type OutpostKind = (typeof OUTPOST_KINDS)[number];

/**
 * The titan board's own filters (posts-board), kept in the link while titan
 * items are shown and dropped when the kind changes. Its `item` (one item on
 * either side, from an item page) shares the search's key, which a kind
 * change clears.
 */
const BOARD_KEYS = [
	"q",
	"quality",
	"sort",
	"fulfil",
	"itemName",
	"has",
	"hasName",
	"wants",
	"wantsName",
	"user",
	"userName",
] as const;

export interface OutpostAddress {
	/** Your own TF2 trades: the closed ones instead of the open ones. */
	closed: boolean;
	/** The unusual effect TF2 trades are searched for, by id; null for any. */
	effect: number | null;
	/** Words of an item name the lists are searched for. */
	item: string;
	kind: OutpostKind;
	/** The quality TF2 trades are searched for; empty for any. */
	quality: Quality | "";
	show: OutpostShow;
	/** The side of a trade the search looks at; any by default. */
	side: ListingSide;
	/** The weapon skin TF2 trades are searched for, by id; null for any. */
	skin: number | null;
	/** One trade on its own, by id; empty for the lists. */
	trade: string;
	/** The wear TF2 trades are searched for; null for any. */
	wear: Wear | null;
}

const KEYS = [
	"closed",
	"kind",
	"item",
	"itemQuality",
	"itemEffect",
	"itemSkin",
	"itemWear",
	"side",
] as const;
const EFFECT_ID = /^[1-9]\d{0,5}$/;
const SKIN_ID = /^\d{1,6}$/;
/** The longest item search the board takes. */
export const MAX_ITEM_SEARCH = 60;

/** The filters only TF2 trades have, unset. */
export const ANY_LOOK = {
	effect: null,
	quality: "",
	skin: null,
	wear: null,
} as const;
export type LookFilter = Pick<OutpostAddress, keyof typeof ANY_LOOK>;

/** Whether any of the filters only TF2 trades have is set. */
export const hasLook = ({ effect, quality, skin, wear }: LookFilter): boolean =>
	quality !== "" || effect !== null || skin !== null || wear !== null;

export const OUTPOST_HOME: OutpostAddress = {
	...ANY_LOOK,
	closed: false,
	item: "",
	kind: "both",
	show: "open",
	side: "any",
	trade: "",
};

export function readOutpost(pathname: string, search: string): OutpostAddress {
	const query = new URLSearchParams(search);
	const kind = query.get("kind") ?? "";
	const side = query.get("side") ?? "";
	const trade = pathname.slice(OUTPOST_HREF.length + 1);
	const effect = query.get("itemEffect") ?? "";
	const skin = query.get("itemSkin") ?? "";
	const wear = query.get("itemWear");
	const show =
		SHOWS.find((one) => OUTPOST_PAGES[one].path === pathname) ?? "open";
	return {
		closed: show === "mine" && query.get("closed") === "1",
		effect: EFFECT_ID.test(effect) ? Number(effect) : null,
		item: (query.get("item") ?? "").slice(0, MAX_ITEM_SEARCH),
		kind: OUTPOST_KINDS.find((known) => known === kind) ?? "both",
		quality: qualityOf(query.get("itemQuality")),
		show,
		side: LISTING_SIDES.find((known) => known === side) ?? "any",
		skin: SKIN_ID.test(skin) ? Number(skin) : null,
		trade: isTradeId(trade) ? trade : "",
		wear: WEARS.find((known) => String(known) === wear) ?? null,
	};
}

/** The page address of a view; what `search` holds beside it stays. */
export function writeOutpost(address: OutpostAddress, search = ""): string {
	const path = address.trade
		? outpostTradeHref(address.trade)
		: OUTPOST_PAGES[address.show].path;
	const query = outpostQuery(address, search);
	return query ? `${path}?${query}` : path;
}

function outpostQuery(address: OutpostAddress, search: string): string {
	const query = new URLSearchParams(search);
	for (const key of KEYS) {
		query.delete(key);
	}
	if (address.kind !== "titan" || address.trade) {
		for (const key of BOARD_KEYS) {
			query.delete(key);
		}
	}
	if (address.trade) {
		return query.toString();
	}
	if (address.closed && address.show === "mine") {
		query.set("closed", "1");
	}
	if (address.kind !== "both") {
		query.set("kind", address.kind);
	}
	if (address.item) {
		query.set("item", address.item);
	}
	if (address.quality) {
		query.set("itemQuality", address.quality);
	}
	if (address.effect !== null) {
		query.set("itemEffect", String(address.effect));
	}
	if (address.skin !== null) {
		query.set("itemSkin", String(address.skin));
	}
	if (address.wear !== null) {
		query.set("itemWear", String(address.wear));
	}
	if (address.side !== "any") {
		query.set("side", address.side);
	}
	return query.toString();
}

export type GoTo = (
	patch: Partial<OutpostAddress>,
	mode?: "push" | "replace"
) => void;

/**
 * The Outpost's address as state. A change is written with the History API
 * (`replace` while typing, `push` for a step worth going back over): the page
 * stays as it is, and Next tells `usePathname` and `useSearchParams` of every
 * change, Back and Forward included.
 */
export function useOutpostAddress(): [OutpostAddress, GoTo] {
	const pathname = usePathname();
	const search = useSearchParams().toString();
	const address = useMemo(
		() => readOutpost(pathname, search),
		[pathname, search]
	);

	const goTo = useCallback<GoTo>((patch, mode = "push") => {
		const here = window.location;
		const next = { ...readOutpost(here.pathname, here.search), ...patch };
		const url = writeOutpost(next, here.search);
		if (mode === "push") {
			window.history.pushState(null, "", url);
		} else {
			window.history.replaceState(null, "", url);
		}
	}, []);

	return [address, goTo];
}
