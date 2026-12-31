"use client";

// The Contracts board and its address: the tab, the filters and the sort are
// written there, so a view can be shared and survives Back and a reload.
import { useEffect, useRef } from "react";

import { type ContractsTab, scopeView, TAB_HREF } from "./hub-tabs";
import { hasViewParams, viewFromQuery, viewHref } from "./hub-url";
import type { HubView } from "./types";

/** The key that marks an address this page wrote. */
const MARK = "titanContractsView";

const isMarked = (state: unknown): boolean =>
	typeof state === "object" && state !== null && MARK in state;

/**
 * What a tab does with the address it opened at: write its own (`href`), take
 * the view the address names (`view`), or nothing. Only on this tab's own
 * address: while a click to another tab loads, this page is still mounted, and
 * replacing the new address sent every tab link back here (#1336).
 */
export function openingStep({
	marked,
	pathname,
	search,
	tab,
	view,
}: {
	/** This page wrote the address, so it holds the view even with no filter. */
	marked: boolean;
	pathname: string;
	search: string;
	tab: ContractsTab;
	/** The view the page was made with. */
	view: HubView;
}): { href?: string; view?: HubView } {
	const href = viewHref(view, tab);
	const own = pathname === TAB_HREF[tab];
	const params = new URLSearchParams(search);
	if (own && (marked || hasViewParams(params))) {
		const asked = scopeView(viewFromQuery(params), tab);
		return viewHref(asked, tab) === href ? {} : { view: asked };
	}
	const bare = pathname === "/contracts" || (own && search === "");
	return bare && `${pathname}${search}` !== href ? { href } : {};
}

/**
 * Keeps the address of a tab the same as its view; answers with the function
 * that writes a changed view there.
 *
 * The history API, not the router: the router asked the server for the whole
 * page again on every filter change, and once more on each bare /contracts,
 * where a slow phone then drew the board twice (#1459). The shop does the same
 * (commerce/shop-address.ts).
 *
 * After Back from another page Next shows the page it kept, made with the view
 * of the first visit: `onView` then gets the view of the address on screen.
 * The same after a link to this tab with a filter, as a lock panel has: Next
 * keeps the page mounted and only sends it a new `initialView`.
 */
export function useHubAddress({
	initialView,
	off = false,
	onView,
	tab,
}: {
	initialView: HubView;
	/** The loading page has no address of its own. */
	off?: boolean;
	onView: (view: HubView) => void;
	tab: ContractsTab;
}): (view: HubView) => void {
	const opened = useRef(initialView);

	// biome-ignore lint/correctness/useExhaustiveDependencies: a new `initialView` means that a link changed the address.
	useEffect(() => {
		if (off) {
			return;
		}
		const step = () =>
			openingStep({
				marked: isMarked(window.history.state),
				pathname: window.location.pathname,
				search: window.location.search,
				tab,
				view: opened.current,
			});
		const { view } = step();
		if (view) {
			opened.current = view;
			onView(view);
			return;
		}
		// Next listens to the history API only after the first effects ran.
		const timer = window.setTimeout(() => {
			const { href } = step();
			if (href) {
				window.history.replaceState({ [MARK]: true }, "", href);
			}
		}, 0);
		return () => window.clearTimeout(timer);
	}, [initialView, off, onView, tab]);

	return (view) => {
		opened.current = view;
		window.history.replaceState({ [MARK]: true }, "", viewHref(view, tab));
	};
}
