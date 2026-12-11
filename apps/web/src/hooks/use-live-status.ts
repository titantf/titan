"use client";

import { useSyncExternalStore } from "react";
import type { LiveState } from "@/lib/live/status-store";
import {
	getLiveState,
	INITIAL_LIVE_STATE,
	subscribeLiveState,
} from "@/lib/live/status-store";

const serverState = () => INITIAL_LIVE_STATE;

/** This tab's live stream state (`connecting` during the server render). */
export function useLiveStatus(): LiveState {
	return useSyncExternalStore(subscribeLiveState, getLiveState, serverState);
}
