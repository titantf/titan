import type { LiveStatus } from "@hype/contracts/live-connection";
import { livePoll } from "@hype/contracts/live-connection";
import { useIsFocused } from "expo-router";
import { useEffect, useRef, useSyncExternalStore } from "react";
import type { AppStateStatus } from "react-native";
import { AppState } from "react-native";

import { liveConnection } from "@/lib/live";
import { pollInterval } from "@/lib/poll";

/** Status of the app's live stream. */
export const useLiveStatus = (): LiveStatus =>
	useSyncExternalStore(liveConnection.subscribe, liveConnection.getStatus);

export interface LiveRefresh {
	refetchInterval: number | false;
	/**
	 * False while the screen is not focused: a visited tab stays mounted, and
	 * without this every live hint would refetch it in the background. The
	 * query catches up when the screen is focused again.
	 */
	subscribed: boolean;
}

/**
 * `useApi` options for a screen the live stream keeps fresh: poll every `ms`
 * only while the stream is not open (fallback), and only while focused.
 */
export function useLiveRefresh(ms: number): LiveRefresh {
	const focused = useIsFocused();
	const status = useLiveStatus();
	return {
		refetchInterval: pollInterval(livePoll(ms, status), focused),
		subscribed: focused,
	};
}

/** Foreground (also `inactive` and `unknown`) keeps the stream; background closes it. */
function followAppState(state: AppStateStatus) {
	if (state === "background") {
		liveConnection.stop();
	} else {
		liveConnection.start();
	}
}

/**
 * Mount once (AppBridge): the stream runs while the app is in the
 * foreground, resumes from its last event on return, and reconnects when
 * the signed-in user changes (own-data hints follow the session).
 */
export function useLiveStream(userId: string | null) {
	useEffect(() => {
		followAppState(AppState.currentState);
		const sub = AppState.addEventListener("change", followAppState);
		return () => {
			sub.remove();
			liveConnection.stop();
		};
	}, []);

	const previous = useRef(userId);
	useEffect(() => {
		if (previous.current !== userId) {
			previous.current = userId;
			liveConnection.restart();
		}
	}, [userId]);
}
