"use client";

// The memory of a list that keeps its sort and filters in the address
// (#1623). An address that says something about the list wins; a plain one
// gets the choices this browser saved.
import { defineList, type ListMemory, word } from "@hype/ui/lib/list-memory";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { changedHref, wantedUrl } from "./wanted-url";

type Texts = Record<string, string>;

/** Params that point at a place in the old list: a new order starts over. */
const POSITION_PARAMS = ["page", "cursor"];

/** The list shows after this long, even when the saved view did not load. */
const RESTORE_MAX_MS = 1500;

/** Before the first paint in a browser; the server has no layout. */
const useBeforePaint =
	typeof window === "undefined" ? useEffect : useLayoutEffect;

/** The memory of a list whose choices are plain address params. */
export const addressList = (
	name: string,
	defaults: Readonly<Texts>,
	linkedBy: readonly string[],
	/** For this visit only, never saved: a param, or one value of it (`a=b`). */
	notKept: readonly string[] = []
): ListMemory<Texts> => {
	const list = defineList<Texts>(
		name,
		Object.fromEntries(
			Object.entries(defaults).map(([key, fallback]) => [
				key,
				word(undefined, fallback),
			])
		),
		{ linkedBy: [...linkedBy, ...POSITION_PARAMS], notKept }
	);
	const kept = (values: Partial<Texts>): Partial<Texts> =>
		Object.fromEntries(
			Object.entries(values).filter(
				([key, value]) => !notKept.includes(`${key}=${value}`)
			)
		);
	return {
		...list,
		read: (store) => kept(list.read(store)),
		save: (change, store) => list.save(kept(change), store),
	};
};

/** Every choice of the list: `chosen`, and the default for the rest. */
const withDefaults = (
	{ defaults }: ListMemory<Texts>,
	chosen: Partial<Texts> | null
): Texts => {
	const all: Texts = { ...defaults };
	for (const [key, value] of Object.entries(chosen ?? {})) {
		if (value !== undefined) {
			all[key] = value;
		}
	}
	return all;
};

/** The address of this page with some params changed (null drops one). */
const hrefWith = (changes: Readonly<Record<string, string | null>>) =>
	`${changedHref(wantedUrl(), changes)}${window.location.hash}`;

/**
 * Restores and saves `list`. The first address is a link when it names any of
 * the list's params: it stays as it is and is not saved. A change after that
 * is the viewer's own, however it was made (a select, a chip that is a link,
 * a clear button), and is saved. `go` replaces the address. A page that shows
 * something else in the list's place under another path gives the list's own
 * path as `at`: anywhere else nothing is restored or saved.
 */
export function useAddressMemory(
	list: ListMemory<Texts>,
	go: (href: string) => void,
	at?: string
) {
	const pathname = usePathname();
	const params = useSearchParams();
	const link = list.fromLink(params);
	const values = withDefaults(list, link);
	const now = JSON.stringify(values);
	const linked = link !== null;
	const isAway = at !== undefined && pathname !== at;
	const seen = useRef<string | null>(null);
	/** The address with the saved choices, until the page goes there. */
	const saved = useRef<string | null>(null);
	const [state, setState] = useState<"arriving" | "ready" | "restoring">(
		linked || isAway ? "ready" : "arriving"
	);
	const [restored, setRestored] = useState(false);

	// Runs when the address changed; the rest comes from the same render.
	useBeforePaint(() => {
		// While a click to another page loads, this one is still mounted.
		if (window.location.pathname !== pathname) {
			return;
		}
		if (isAway) {
			seen.current = null;
			setState("ready");
			return;
		}
		const before = seen.current;
		seen.current = now;
		if (before === null) {
			const choices = withDefaults(list, list.read());
			if (linked || list.isDefault(choices)) {
				setState("ready");
				return;
			}
			saved.current = hrefWith(list.toParams(choices));
			setState("restoring");
			return;
		}
		if (before === now) {
			return;
		}
		if (list.isDefault(values)) {
			list.reset();
		} else {
			const old = JSON.parse(before) as Texts;
			list.save(
				Object.fromEntries(
					Object.entries(values).filter(([key, value]) => old[key] !== value)
				)
			);
		}
		// The first change after "restoring" is the saved view that came back.
		setRestored(state === "restoring");
		setState("ready");
	}, [now, isAway]);

	// One render later, still before the first paint: Next follows
	// history.replaceState only once its own effects ran, which is after the
	// layout effects of the page's first render.
	useBeforePaint(() => {
		const href = saved.current;
		if (state === "restoring" && href !== null) {
			saved.current = null;
			go(href);
		}
	}, [state]);

	useEffect(() => {
		if (state !== "restoring") {
			return;
		}
		const timer = window.setTimeout(() => setState("ready"), RESTORE_MAX_MS);
		return () => window.clearTimeout(timer);
	}, [state]);

	return {
		/** True when a choice differs from its default. */
		changed: !list.isDefault(values),
		reset: () => {
			list.reset();
			go(hrefWith(list.toParams(list.defaults)));
		},
		/** True while the view is the saved one: nobody chose it on this visit. */
		restored,
		state,
	};
}
