"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { TRADING_PAGES } from "@/config/trading-pages";

const OFFER_HASH = /^#trade-([a-f0-9]{24})$/u;
const OFFER_ID = /^[a-f0-9]{24}$/u;

/** The offer that the address names, or null. */
function linkedOfferId(): string | null {
	const [, linked] = OFFER_HASH.exec(window.location.hash) ?? [];
	if (linked) {
		return linked;
	}
	const asked = new URLSearchParams(window.location.search).get("offer");
	return asked && OFFER_ID.test(asked) ? asked : null;
}

/** Reading on for an offer ends here: a long history is not loaded whole. */
export const MAX_OFFERS_READ = 500;

interface Pages {
	fetchNextPage: () => unknown;
	hasNextPage: boolean;
	/** The last read failed, of the list or of its next page. */
	isError: boolean;
	/** The list is being read, also when an older one is shown. */
	isFetching: boolean;
	refetch: (options: { cancelRefetch: false }) => unknown;
}

/**
 * What to do for the linked offer now. `reload`: the list on screen may be
 * older than the offer, so it is read again, once. `wait`: the list is on its
 * way, or a read failed, which says nothing about the offer: the next read
 * that works decides.
 */
export function linkedOfferStep(
	id: string,
	ids: readonly string[],
	{
		answered,
		hasNextPage,
		isError,
		isFetching,
		reloaded,
	}: Omit<Pages, "fetchNextPage" | "refetch"> & {
		answered: boolean;
		reloaded: boolean;
	}
): "history" | "load" | "reload" | "show" | "stop" | "wait" {
	if (ids.includes(id)) {
		return "show";
	}
	if (isFetching) {
		return "wait";
	}
	if (!reloaded) {
		return "reload";
	}
	if (isError) {
		return "wait";
	}
	if (!hasNextPage) {
		return answered ? "history" : "stop";
	}
	if (ids.length >= MAX_OFFERS_READ) {
		return "stop";
	}
	return "load";
}

/**
 * Brings the offer of the address into view once the list is there (#2030),
 * loading page after page until it is in the list (#3322): `#trade-<id>` from
 * its notification, `?offer=<id>` from `!offers` in game, whose links cannot
 * carry a hash (#1935). A link followed on the open page counts too. With
 * `answered`, an offer that is on no page was answered meanwhile: the address
 * moves on to the history.
 */
export function useLinkedOffer(
	ids: readonly string[],
	{ answered, loaded }: { answered: boolean; loaded: boolean },
	{ fetchNextPage, hasNextPage, isError, isFetching, refetch }: Pages
) {
	const router = useRouter();
	const [linked, setLinked] = useState<{ id: string | null }>({ id: null });
	const asked = useRef<object | null>(null);
	const done = useRef<object | null>(null);
	useEffect(() => {
		const look = () => setLinked({ id: linkedOfferId() });
		look();
		window.addEventListener("hashchange", look);
		return () => window.removeEventListener("hashchange", look);
	}, []);
	useEffect(() => {
		const { id } = linked;
		if (!(id && loaded) || done.current === linked) {
			return;
		}
		const step = linkedOfferStep(id, ids, {
			answered,
			hasNextPage,
			isError,
			isFetching,
			reloaded: asked.current === linked,
		});
		if (step === "wait") {
			return;
		}
		if (step === "reload") {
			asked.current = linked;
			refetch({ cancelRefetch: false });
			return;
		}
		if (step === "load") {
			fetchNextPage();
			return;
		}
		done.current = linked;
		const anchor = `trade-${id}`;
		if (step === "show") {
			document.getElementById(anchor)?.scrollIntoView({ block: "center" });
		} else if (step === "history") {
			router.replace(`${TRADING_PAGES.history.path}#${anchor}` as Route);
		}
	}, [
		answered,
		fetchNextPage,
		hasNextPage,
		ids,
		isError,
		isFetching,
		linked,
		loaded,
		refetch,
		router,
	]);
}
