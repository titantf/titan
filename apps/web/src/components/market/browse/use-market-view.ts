"use client";

import { usePathname } from "next/navigation";
import type { Dispatch, RefObject, SetStateAction } from "react";
import { useEffect, useRef, useState } from "react";
import type { MarketView } from "./filters";
import { marketViewQuery, parseMarketView, searchToParams } from "./filters";

const LEADING_QUESTION = /^\?/u;

/**
 * Take over what the address bar says when this view did not write it: Back
 * and Forward, a link to `/market?...` while the page is open, and a page
 * restored from history with the props of an older address.
 */
function adoptAddress(
	pathname: string,
	written: RefObject<string | null>,
	setView: Dispatch<SetStateAction<MarketView>>
) {
	if (window.location.pathname !== pathname) {
		return;
	}
	const here = window.location.search.replace(LEADING_QUESTION, "");
	if (here === written.current) {
		return;
	}
	written.current = here;
	const next = parseMarketView(searchToParams(here));
	setView((prev) =>
		marketViewQuery(prev) === marketViewQuery(next) ? prev : next
	);
}

/**
 * The market page's tab, filters and sell deep link, kept in the page link.
 *
 * The server page parses the link once (`initial`) for the first HTML. From
 * then on a change is written with the History API, with no server round
 * trip: `replace` while typing, `push` for a step the viewer may want to go
 * back over (a tab, a page, a filter). The page passes the parsed link
 * instead of this hook reading `useSearchParams()`, which needs a Suspense
 * boundary that React reveals late.
 */
export function useMarketView(initial: MarketView) {
	const pathname = usePathname();
	const [view, setView] = useState(initial);
	/** The query string this view last wrote or adopted. */
	const written = useRef<string | null>(null);
	const latest = useRef(view);

	useEffect(() => {
		latest.current = view;
	}, [view]);

	// After every render: a navigation re-renders this page, and the address
	// may no longer be the one this view wrote.
	useEffect(() => {
		adoptAddress(pathname, written, setView);
	});

	useEffect(() => {
		const onPop = () => adoptAddress(pathname, written, setView);
		window.addEventListener("popstate", onPop);
		return () => window.removeEventListener("popstate", onPop);
	}, [pathname]);

	const update = (
		change: (prev: MarketView) => MarketView,
		mode: "push" | "replace" = "push"
	) => {
		const next = change(latest.current);
		latest.current = next;
		setView(next);
		const qs = marketViewQuery(next);
		if (qs === written.current) {
			return;
		}
		written.current = qs;
		const url = `${pathname}${qs ? `?${qs}` : ""}`;
		if (mode === "push") {
			window.history.pushState(null, "", url);
		} else {
			window.history.replaceState(null, "", url);
		}
	};

	return { update, view };
}
