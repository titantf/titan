"use client";

import { useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useEffect, useRef } from "react";

import { useMe } from "@/hooks/use-me";
import { browserLiveOptions } from "@/lib/live/browser";
import { createLiveCacheSync } from "@/lib/live/cache-sync";
import type { LiveClient } from "@/lib/live/client";
import { startLiveClient } from "@/lib/live/client";
import { INITIAL_LIVE_STATE, setLiveState } from "@/lib/live/status-store";

const isHidden = () => document.visibilityState === "hidden";

/**
 * Live updates for this tab: joins the browser's one live stream
 * (`GET /api/live`), turns its hints into query refetches and keeps the
 * live status that `livePoll` and `useLiveStatus` read. Reports the viewer,
 * so the stream reopens with the new session after a sign-in or sign-out
 * in any tab.
 */
export function LiveProvider({ children }: { children: ReactNode }) {
	const queryClient = useQueryClient();
	const { data: me } = useMe();
	// undefined while the viewer is still loading: nothing to report yet.
	const viewer = me === undefined ? undefined : (me?.user.id ?? null);
	const client = useRef<LiveClient | null>(null);
	const viewerRef = useRef(viewer);
	viewerRef.current = viewer;

	useEffect(() => {
		const sync = createLiveCacheSync(queryClient, isHidden);
		const live = startLiveClient(
			browserLiveOptions({
				hints: sync.hints,
				resync: sync.resync,
				state: (state) => {
					setLiveState(state);
					sync.state(state);
				},
			})
		);
		client.current = live;
		if (viewerRef.current !== undefined) {
			live.setViewer(viewerRef.current);
		}
		const onVisibility = () => {
			if (!isHidden()) {
				sync.shown();
			}
		};
		document.addEventListener("visibilitychange", onVisibility);
		return () => {
			document.removeEventListener("visibilitychange", onVisibility);
			live.stop();
			client.current = null;
			setLiveState(INITIAL_LIVE_STATE);
		};
	}, [queryClient]);

	useEffect(() => {
		if (viewer !== undefined) {
			client.current?.setViewer(viewer);
		}
	}, [viewer]);

	return children;
}
