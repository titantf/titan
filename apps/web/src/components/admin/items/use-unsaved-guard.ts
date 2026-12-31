"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { askOnBack } from "./back-guard";

/**
 * Guard unsaved changes of the Item Editor. While `dirty`:
 * - closing or reloading the tab asks the browser's own question;
 * - a click on a link inside the site is held back, and `pending` is set to
 *   where it led, so the editor can ask "Leave without saving?";
 * - Back and Forward to another page are held back too: `pending` is then the
 *   number of steps.
 * `leave()` goes there; `stay()` forgets it. `allowNext()` lets the editor
 * navigate itself after a save.
 */
export function useUnsavedGuard(dirty: boolean) {
	const router = useRouter();
	const [pending, setPending] = useState<string | number | null>(null);
	const [bypass, setBypass] = useState(false);
	const active = dirty && !bypass;

	useEffect(() => {
		if (!active) {
			return;
		}
		const beforeUnload = (event: BeforeUnloadEvent) => {
			event.preventDefault();
		};
		const onClick = (event: MouseEvent) => {
			if (
				event.defaultPrevented ||
				event.button !== 0 ||
				event.metaKey ||
				event.ctrlKey ||
				event.shiftKey ||
				event.altKey
			) {
				return;
			}
			const anchor = (event.target as Element | null)?.closest?.("a[href]");
			if (
				!(anchor instanceof HTMLAnchorElement) ||
				anchor.target === "_blank"
			) {
				return;
			}
			const url = new URL(anchor.href, window.location.href);
			const samePage =
				url.pathname === window.location.pathname &&
				url.search === window.location.search;
			if (url.origin !== window.location.origin || samePage) {
				return;
			}
			event.preventDefault();
			event.stopPropagation();
			setPending(`${url.pathname}${url.search}${url.hash}`);
		};
		window.addEventListener("beforeunload", beforeUnload);
		document.addEventListener("click", onClick, true);
		const stopAsking = askOnBack(window, setPending);
		return () => {
			window.removeEventListener("beforeunload", beforeUnload);
			document.removeEventListener("click", onClick, true);
			stopAsking();
		};
	}, [active]);

	const leave = useCallback(() => {
		if (pending !== null) {
			setBypass(true);
		}
		if (typeof pending === "number") {
			window.history.go(pending);
		} else if (pending) {
			router.push(pending as Route);
		}
		setPending(null);
	}, [pending, router]);
	const stay = useCallback(() => setPending(null), []);
	const allowNext = useCallback(() => setBypass(true), []);

	return { allowNext, leave, pending, stay };
}
