"use client";

import { isFeedPlaceScope } from "@hype/contracts/feed-places";
import { useCallback, useEffect, useRef, useState } from "react";

import { watchDwell } from "./dwell";
import type { WatchRow } from "./feed-rows";
import { openVisit, type VisitView } from "./feed-visit";
import type { FeedScope } from "./news/types";

/**
 * Where the reader left off in this list, and the way to follow how far they
 * read now (#6991). Only lists in order of time have a place. `who`: the
 * reader's id, "" signed out, undefined while that is not known.
 */
export function useFeedPlaces(
	scope: FeedScope,
	who: string | undefined,
	on: boolean
) {
	const list = on && isFeedPlaceScope(scope) ? scope : null;
	const [view, setView] = useState<VisitView | null>(null);
	const visit = useRef<ReturnType<typeof openVisit> | null>(null);
	const dwell = useRef<ReturnType<typeof watchDwell> | null>(null);

	// Rows mount before this hook's effects run, so the first one starts it.
	const watch = useCallback<WatchRow>((row) => {
		dwell.current ??= watchDwell(({ dataset }) => {
			if (dataset.at) {
				visit.current?.read(dataset.at);
			}
		});
		return dwell.current.watch(row);
	}, []);
	useEffect(
		() => () => {
			dwell.current?.stop();
			dwell.current = null;
		},
		[]
	);

	useEffect(() => {
		if (!list || who === undefined) {
			return;
		}
		const opened = openVisit(list, who, setView);
		visit.current = opened;
		return () => {
			opened.close();
			visit.current = null;
			setView(null);
		};
	}, [list, who]);

	return {
		/** No button any more in this visit. */
		finish: () => visit.current?.finish(),
		view,
		watch: list ? watch : undefined,
	};
}
