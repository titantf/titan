"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { Look } from "@/lib/accent";
import {
	DEFAULT_LOOK,
	LOOK_COOKIE,
	LOOK_COOKIE_MAX_AGE,
	lookAttributes,
	parseAccent,
	serializeLook,
} from "@/lib/accent";
import {
	NAVBAR_PROPERTIES,
	navbarProperties,
	parseNavbarValue,
} from "@/lib/navbar";

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

// One string per state, so useSyncExternalStore sees a stable snapshot.
const readKey = () => {
	const { dataset } = document.documentElement;
	return `${parseAccent(dataset.accent)}|${dataset.depth === "dim" ? "dim" : "black"}|${"boxed" in dataset ? 1 : 0}|${"quiet" in dataset ? 1 : 0}|${dataset.flairOthers === "off" ? 0 : 1}|${dataset.navbar ?? ""}|${"navbarInverse" in dataset ? 1 : 0}`;
};
// The default look has no nav colour: the last two parts are empty and 0.
const serverKey = () =>
	`${DEFAULT_LOOK.accent}|${DEFAULT_LOOK.depth}|${DEFAULT_LOOK.boxed ? 1 : 0}|${DEFAULT_LOOK.quiet ? 1 : 0}|${DEFAULT_LOOK.flairOthers ? 1 : 0}||0`;

function fromKey(key: string): Look {
	const [accent, depth, boxed, quiet, flairOthers, navbar, navbarInverse] =
		key.split("|");
	return {
		accent: parseAccent(accent),
		boxed: boxed === "1",
		depth: depth === "dim" ? "dim" : "black",
		flairOthers: flairOthers !== "0",
		navbar: parseNavbarValue(navbar, navbarInverse === "1"),
		quiet: quiet === "1",
	};
}

/** Writes a look to <html> and to the cookie, and tells every subscriber. */
export function applyLook(next: Look) {
	const root = document.documentElement;
	for (const [name, value] of Object.entries(lookAttributes(next))) {
		if (value === undefined) {
			root.removeAttribute(name);
		} else {
			root.setAttribute(name, value);
		}
	}
	const properties = navbarProperties(next.navbar);
	for (const name of NAVBAR_PROPERTIES) {
		const value = properties[name];
		if (value === undefined) {
			root.style.removeProperty(name);
		} else {
			root.style.setProperty(name, value);
		}
	}
	// biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is not in every supported browser yet.
	document.cookie = `${LOOK_COOKIE}=${encodeURIComponent(serializeLook(next))}; path=/; max-age=${LOOK_COOKIE_MAX_AGE}; samesite=lax`;
	for (const listener of listeners) {
		listener();
	}
}

/**
 * The viewer's look and a setter for part of it. The attributes on <html>
 * are the source of truth (the server sets them from the cookie); the setter
 * changes them at once and writes the cookie for the next page load. Saving
 * to the account is the caller's job (useSaveLook).
 */
export function useLook() {
	const key = useSyncExternalStore(subscribe, readKey, serverKey);
	const look = fromKey(key);
	const setLook = useCallback((patch: Partial<Look>) => {
		applyLook({ ...fromKey(readKey()), ...patch });
	}, []);
	return { look, setLook };
}
