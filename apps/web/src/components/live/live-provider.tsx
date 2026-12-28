"use client";

import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { fetchMe, useMe } from "@/hooks/use-me";
import { watchAccount } from "@/lib/left-account";
import { browserLiveOptions } from "@/lib/live/browser";
import { createLiveCacheSync } from "@/lib/live/cache-sync";
import { type LiveClient, startLiveClient } from "@/lib/live/client";
import { INITIAL_LIVE_STATE, setLiveState } from "@/lib/live/status-store";

const isHidden = () => document.visibilityState === "hidden";

/**
 * Live updates for this tab: joins the browser's one live stream
 * (`GET /api/live`), turns its hints into query refetches and keeps the
 * live status that `livePoll` and `useLiveStatus` read. Reports the viewer,
 * so the stream reopens with the new session after a sign-in or sign-out
 * in any tab, and loads this tab again once it no longer belongs to the
 * account it showed. A tab that slept or lost its network catches up when it
 * is shown again or the network is back.
 */
export function LiveProvider({ children }: { children: ReactNode }) {
	const queryClient = useQueryClient();
	const { data: me } = useMe();
	// undefined while the viewer is still loading: nothing to report yet.
	const viewer = me === undefined ? undefined : (me?.user.id ?? null);
	const client = useRef<LiveClient | null>(null);
	const viewerRef = useRef(viewer);
	viewerRef.current = viewer;
	const [report] = useState(() =>
		watchAccount({
			ask: async () => (await fetchMe())?.user.id ?? null,
			leave: () => window.location.reload(),
		})
	);

	useEffect(() => {
		const sync = createLiveCacheSync(queryClient, isHidden);
		const live = startLiveClient(
			browserLiveOptions({
				hints: sync.hints,
				resync: sync.resync,
				started: sync.started,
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
				live.shown();
			}
		};
		document.addEventListener("visibilitychange", onVisibility);
		window.addEventListener("online", live.online);
		return () => {
			document.removeEventListener("visibilitychange", onVisibility);
			window.removeEventListener("online", live.online);
			live.stop();
			sync.stop();
			client.current = null;
			setLiveState(INITIAL_LIVE_STATE);
		};
	}, [queryClient]);

	useEffect(() => {
		if (viewer !== undefined) {
			client.current?.setViewer(viewer);
		}
		report(viewer);
	}, [report, viewer]);

	return children;
}
