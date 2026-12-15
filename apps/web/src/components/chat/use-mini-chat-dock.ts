"use client";

import { useCallback } from "react";

import { useStoredValue } from "@/hooks/use-stored-value";

import {
	CHANNEL_KEY,
	DOCK_KEY,
	type DockAction,
	nextDock,
	parseChannel,
	parseDock,
} from "./mini-chat-dock";

/**
 * Where the mini chat is (side panel, popped-out panel, pill) and which
 * channel it shows, both remembered in localStorage.
 */
export function useMiniChatDock() {
	const [storedDock, setStoredDock] = useStoredValue(DOCK_KEY);
	const [storedChannel, setStoredChannel] = useStoredValue(CHANNEL_KEY);
	const dock = parseDock(storedDock);
	const act = useCallback(
		(action: DockAction) => setStoredDock(nextDock(dock, action)),
		[dock, setStoredDock]
	);
	return {
		act,
		channelId: parseChannel(storedChannel),
		dock,
		setChannelId: setStoredChannel,
	};
}
