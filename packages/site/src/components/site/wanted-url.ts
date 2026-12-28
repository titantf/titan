"use client";

// The address that the next choice of a list changes (#4338). A list that the
// server draws keeps its search, sort and filters in the address, and the
// address changes only when the new list is here. A second choice before that
// has to change the address the first one asked for: from the one on screen the
// first choice would be lost.
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useTransition } from "react";

/** The address a choice asked for, and the one that was on screen then. */
export interface AskedUrl {
	from: string;
	to: string;
}

/** Params that point at a place in the old list: a new view starts over. */
const POSITION_PARAMS = ["page", "cursor"];

const pathOf = (url: URL) => `${url.pathname}${url.search}`;

/** The address to change: the asked one while its page is still on the way. */
export const wantedOf = (last: AskedUrl | null, shown: URL): URL =>
	last?.from === pathOf(shown) ? new URL(last.to, shown) : shown;

/** The address with some params changed (nothing drops one), from its start. */
export function changedHref(
	url: URL,
	changes: Readonly<Record<string, string | null>>
): string {
	const query = new URLSearchParams(url.search);
	for (const [key, value] of Object.entries(changes)) {
		if (value) {
			query.set(key, value);
		} else {
			query.delete(key);
		}
	}
	for (const key of POSITION_PARAMS) {
		query.delete(key);
	}
	const qs = query.toString();
	return `${url.pathname}${qs ? `?${qs}` : ""}`;
}

/** One for the page: its search box and each of its selects ask by themselves. */
let asked: AskedUrl | null = null;

const shownUrl = () => new URL(window.location.href);

/** The address that a choice made now changes. */
export const wantedUrl = (): URL => wantedOf(asked, shownUrl());

/**
 * Goes to the address of a new choice: `hrefOf` gets the one to change.
 * `pending` is true until its page is here.
 */
export function useWantedUrl() {
	const router = useRouter();
	const [pending, startTransition] = useTransition();
	const mine = useRef<AskedUrl | null>(null);

	const go = useCallback(
		(
			hrefOf: (wanted: URL) => string,
			{
				push = false,
				scroll = false,
			}: { push?: boolean; scroll?: boolean } = {}
		) => {
			const from = pathOf(shownUrl());
			const to = hrefOf(wantedUrl());
			mine.current = { from, to };
			asked = mine.current;
			startTransition(() =>
				router[push ? "push" : "replace"](to as Route, { scroll })
			);
		},
		[router]
	);

	// The page is here, or did not come: the address on screen counts again,
	// also when Back leads to the old one.
	useEffect(() => {
		if (!pending && asked === mine.current) {
			asked = null;
		}
	}, [pending]);
	useEffect(
		() => () => {
			if (asked === mine.current) {
				asked = null;
			}
		},
		[]
	);

	return { go, pending };
}
