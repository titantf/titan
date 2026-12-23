"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

import { preloadChunk, useOpenedOnce } from "@/components/core/lazy-dialog";

import {
	type BadgeWindowRequest,
	onBadgeWindowOpen,
} from "./badge-window-store";

const loadWindow = () => import("./badge-window");
/** Mounted at the first open, so pages carry none of its code. */
const BadgeWindow = dynamic(() => loadWindow().then((m) => m.BadgeWindow), {
	ssr: false,
});
const preloadWindow = preloadChunk(loadWindow);

/** The history entry the open window adds, so Back closes it (#1546). */
const STATE_KEY = "titanBadgeWindow";

const isOurs = (state: unknown) =>
	typeof state === "object" && state !== null && STATE_KEY in state;

/** While `open`, Back closes the window instead of leaving the page. */
function useBackCloses(open: boolean, close: () => void) {
	const closeRef = useRef(close);
	closeRef.current = close;
	useEffect(() => {
		if (!open) {
			return;
		}
		window.history.pushState({ [STATE_KEY]: true }, "");
		const onPop = () => closeRef.current();
		window.addEventListener("popstate", onPop);
		return () => {
			window.removeEventListener("popstate", onPop);
			// Closed another way: take the entry out. A followed link has its own.
			if (isOurs(window.history.state)) {
				window.history.back();
			}
		};
	}, [open]);
}

/**
 * The one badge window (#773). Mount once, inside the query client; every
 * badge that opens it calls openBadgeWindow (badge-window-store.ts).
 */
export function BadgeWindowHost() {
	const [open, setOpen] = useState(false);
	const [request, setRequest] = useState<BadgeWindowRequest | null>(null);
	const mounted = useOpenedOnce(open);
	useBackCloses(open, () => setOpen(false));
	useEffect(
		() =>
			onBadgeWindowOpen((next) => {
				setRequest(next);
				setOpen(true);
			}, preloadWindow),
		[]
	);
	return mounted && request ? (
		<BadgeWindow onOpenChange={setOpen} open={open} request={request} />
	) : null;
}
